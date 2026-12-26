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
  checkDriveBackupFolderHealth,
  getDriveConfigFromEnv,
} from '../_shared/googleDrive.ts';

export interface DriveHealthCheckDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
  getDriveConfig: () => DriveOAuthConfig | null;
  fetchFn?: typeof fetch;
}

export function createDriveHealthCheckHandler(deps: DriveHealthCheckDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);

  return async function handleDriveHealthCheck(req: Request): Promise<Response> {
    const resolvedOrigin = resolveAllowedOrigin(req, allowedOrigins);
    if (!resolvedOrigin) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, buildCorsHeaders(allowedOrigins[0]));
    }
    const corsHeaders = buildCorsHeaders(resolvedOrigin);

    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, corsHeaders);
    }
    if (!deps.isConfigured()) {
      return jsonResponse({ error: 'Drive health-check service is not configured.' }, 503, corsHeaders);
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
    }

    try {
      const callerClient = deps.createCallerClient(`Bearer ${token}`);
      const { data: userData, error: userErr } = await callerClient.auth.getUser(token);
      if (userErr || !userData?.user?.id) {
        return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
      }

      const adminClient = deps.createAdminClient();
      const { data: callerProfile, error: profErr } = await adminClient
        .from('profiles')
        .select('id, role, is_active')
        .eq('id', userData.user.id)
        .maybeSingle();

      if (profErr) {
        return jsonResponse({ error: 'Unable to verify administrator privileges.' }, 503, corsHeaders);
      }

      if (!callerProfile || callerProfile.role !== 'admin' || !callerProfile.is_active) {
        return jsonResponse({ error: 'Forbidden: active administrator account required.' }, 403, corsHeaders);
      }

      const result = await checkDriveBackupFolderHealth(deps.getDriveConfig(), deps.fetchFn);
      const checkedAt = new Date().toISOString();

      if (!result.connected || !result.folderAccessible) {
        return jsonResponse(
          {
            connected: false,
            folderAccessible: false,
            errorCategory: result.errorCategory ?? 'DRIVE_HEALTH_CHECK_FAILED',
            checkedAt,
          },
          503,
          corsHeaders,
        );
      }

      return jsonResponse(
        {
          connected: true,
          folderAccessible: true,
          folderName: result.folderName,
          checkedAt,
        },
        200,
        corsHeaders,
      );
    } catch {
      return jsonResponse(
        {
          connected: false,
          folderAccessible: false,
          errorCategory: 'DRIVE_HEALTH_CHECK_FAILED',
          checkedAt: new Date().toISOString(),
        },
        503,
        corsHeaders,
      );
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createDriveHealthCheckHandler({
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
