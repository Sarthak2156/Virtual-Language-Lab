import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  jsonResponse,
  parseAllowedOrigins,
  resolveAllowedOrigin,
} from '../_shared/http.ts';
import {
  type DriveOAuthConfig,
  createDriveResumableUploadSession,
  getDriveConfigFromEnv,
} from '../_shared/googleDrive.ts';
import {
  MEDIA_SIZE_LIMITS,
  type MediaKind,
  sanitizeOriginalFilename,
} from '../_shared/mediaValidation.ts';

export interface MediaUploadInitDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
  getDriveConfig: () => DriveOAuthConfig | null;
  fetchFn?: typeof fetch;
}

const VALID_SCOPES = new Set(['question_inline', 'question_attachment', 'student_response']);
const VALID_KINDS = new Set(['image', 'audio', 'video']);

export function createMediaUploadInitHandler(deps: MediaUploadInitDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);

  return async function handleMediaUploadInit(req: Request): Promise<Response> {
    const resolvedOrigin = resolveAllowedOrigin(req, allowedOrigins);
    if (!resolvedOrigin) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, buildCorsHeaders(allowedOrigins[0]));
    }
    const corsHeaders = buildCorsHeaders(resolvedOrigin);

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, corsHeaders);
    if (!deps.isConfigured()) return jsonResponse({ error: 'Media service is not configured.' }, 503, corsHeaders);

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);

    try {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const scope = typeof body.scope === 'string' ? body.scope.trim() : '';
      const mediaKind = typeof body.mediaKind === 'string' ? body.mediaKind.trim() : '';
      const fileName = sanitizeOriginalFilename(typeof body.fileName === 'string' ? body.fileName : 'upload');
      const byteSize = Number(body.byteSize);
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';
      const versionId = typeof body.versionId === 'string' ? body.versionId.trim() : null;
      const activityId = typeof body.activityId === 'string' ? body.activityId.trim() : null;
      const attemptId = typeof body.attemptId === 'string' ? body.attemptId.trim() : null;

      if (!VALID_SCOPES.has(scope)) return jsonResponse({ error: 'Invalid media scope.' }, 400, corsHeaders);
      if (!VALID_KINDS.has(mediaKind)) return jsonResponse({ error: 'Invalid media kind.' }, 400, corsHeaders);

      const maxBytes = MEDIA_SIZE_LIMITS[mediaKind as MediaKind];
      if (!Number.isFinite(byteSize) || byteSize <= 0 || byteSize > maxBytes) {
        return jsonResponse(
          { error: `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.` },
          400,
          corsHeaders,
        );
      }

      const callerClient = deps.createCallerClient(`Bearer ${token}`);
      const { data: userData, error: userErr } = await callerClient.auth.getUser(token);
      if (userErr || !userData?.user?.id) {
        return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
      }
      const callerId = userData.user.id;

      const adminClient = deps.createAdminClient();
      const { data: profile, error: profErr } = await adminClient
        .from('profiles')
        .select('id, role, is_active, must_change_password')
        .eq('id', callerId)
        .maybeSingle();

      if (profErr || !profile || !profile.is_active) {
        return jsonResponse({ error: 'Forbidden: active account required.' }, 403, corsHeaders);
      }

      let resolvedVersionId: string | null = null;
      let resolvedAttemptId: string | null = null;
      let resolvedActivityId: string | null = activityId || null;

      if (scope === 'question_inline' || scope === 'question_attachment') {
        if (profile.role !== 'admin') {
          return jsonResponse({ error: 'Forbidden: only active administrators can upload question media.' }, 403, corsHeaders);
        }
        if (!versionId) {
          return jsonResponse({ error: 'Draft practical versionId is required.' }, 400, corsHeaders);
        }

        const { data: version, error: verErr } = await adminClient
          .from('practical_versions')
          .select('id, status')
          .eq('id', versionId)
          .maybeSingle();

        if (verErr || !version) {
          return jsonResponse({ error: 'Practical version not found.' }, 404, corsHeaders);
        }
        if (version.status !== 'draft') {
          return jsonResponse(
            { error: 'Published or archived practical versions are immutable. Clone to a draft first.' },
            403,
            corsHeaders,
          );
        }

        resolvedVersionId = version.id;
      } else {
        if (profile.role !== 'student' || profile.must_change_password) {
          return jsonResponse({ error: 'Forbidden: active student with updated password required.' }, 403, corsHeaders);
        }
        if (!attemptId || !activityId) {
          return jsonResponse({ error: 'attemptId and activityId are required.' }, 400, corsHeaders);
        }

        const { data: allowedRate } = await adminClient.rpc('check_and_bump_rate_limit', {
          p_bucket_key: `media_upload:${callerId}`,
          p_max: 30,
          p_window_seconds: 3600,
        });
        if (allowedRate === false) {
          return jsonResponse({ error: 'Upload rate limit exceeded. Please try again later.' }, 429, corsHeaders);
        }

        const { data: attempt } = await adminClient
          .from('student_attempts')
          .select('id, student_id, status, practical_version_id, practical_assignment_id')
          .eq('id', attemptId)
          .maybeSingle();

        if (!attempt || attempt.student_id !== callerId) {
          return jsonResponse({ error: 'Forbidden: you can only upload media for your own attempt.' }, 403, corsHeaders);
        }
        if (attempt.status !== 'in_progress') {
          return jsonResponse({ error: 'Cannot upload media after attempt submission.' }, 403, corsHeaders);
        }

        const { data: assignment } = await adminClient
          .from('practical_assignments')
          .select('id, is_open, practicals(is_active)')
          .eq('id', attempt.practical_assignment_id)
          .maybeSingle();

        if (!assignment?.is_open || assignment.practicals?.is_active === false) {
          return jsonResponse({ error: 'This practical is closed or archived.' }, 403, corsHeaders);
        }

        const { data: activity } = await adminClient
          .from('practical_activities')
          .select('id, practical_version_id, activity_type')
          .eq('id', activityId)
          .maybeSingle();

        if (!activity || activity.practical_version_id !== attempt.practical_version_id) {
          return jsonResponse({ error: 'Activity does not belong to this attempt.' }, 400, corsHeaders);
        }

        const expectedActivityType = `${mediaKind}_upload`;
        if (activity.activity_type !== expectedActivityType) {
          return jsonResponse(
            { error: `Activity type ${activity.activity_type} does not accept ${mediaKind} uploads.` },
            400,
            corsHeaders,
          );
        }

        resolvedVersionId = attempt.practical_version_id;
        resolvedAttemptId = attempt.id;
        resolvedActivityId = activity.id;
      }

      const driveConfig = deps.getDriveConfig();
      if (!driveConfig) {
        return jsonResponse({ error: 'Google Drive upload service is not configured.' }, 503, corsHeaders);
      }

      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      const { data: inserted, error: insErr } = await adminClient
        .from('media_assets')
        .insert({
          scope,
          media_kind: mediaKind,
          owner_id: callerId,
          practical_version_id: resolvedVersionId,
          activity_id: resolvedActivityId,
          attempt_id: resolvedAttemptId,
          upload_status: 'initiated',
          storage_path: null,
          storage_state: 'drive_primary',
          backup_status: 'pending',
          original_filename: fileName,
          expires_at: expiresAt,
        })
        .select('id')
        .single();

      if (insErr || !inserted?.id) {
        return jsonResponse({ error: 'Unable to initialize media upload.' }, 500, corsHeaders);
      }

      const subfolderName = scope === 'student_response' ? '02-Student-Submissions' : '01-Questions';
      const driveFileName = `${inserted.id}_${fileName}`;
      const sessionRes = await createDriveResumableUploadSession(
        driveConfig,
        {
          subfolderName,
          fileName: driveFileName,
          byteSize,
          mimeType: mimeType || undefined,
          origin: resolvedOrigin,
        },
        deps.fetchFn,
      );

      if (!sessionRes.ok) {
        await adminClient.from('media_assets').delete().eq('id', inserted.id);
        return jsonResponse(
          { error: 'Unable to create Google Drive upload session.', errorCategory: sessionRes.errorCategory },
          503,
          corsHeaders,
        );
      }

      const { error: folderUpdateErr } = await adminClient
        .from('media_assets')
        .update({ drive_folder_id: sessionRes.folderId })
        .eq('id', inserted.id);

      if (folderUpdateErr) {
        await adminClient.from('media_assets').delete().eq('id', inserted.id);
        return jsonResponse({ error: 'Unable to persist upload folder metadata.' }, 500, corsHeaders);
      }

      return jsonResponse(
        {
          mediaId: inserted.id,
          uploadTarget: 'drive',
          resumableUploadUrl: sessionRes.resumableUploadUrl,
          signedUploadUrl: sessionRes.resumableUploadUrl,
          maxBytes,
        },
        200,
        corsHeaders,
      );
    } catch {
      return jsonResponse({ error: 'Unable to initialize media upload.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createMediaUploadInitHandler({
      allowedOrigin,
      isConfigured: () => Boolean(supabaseUrl && anonKey && serviceRoleKey),
      createCallerClient: (authHeader) =>
        createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false, autoRefreshToken: false },
        }),
      createAdminClient: () =>
        createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        }),
      getDriveConfig: getDriveConfigFromEnv,
    }),
  );
}
