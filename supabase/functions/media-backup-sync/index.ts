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
  downloadDriveFileRange,
  downloadFileFromDrive,
  ensureDriveSubfolder,
  findDriveFileInFolder,
  getDriveConfigFromEnv,
  getDriveFileMetadata,
  invalidateDriveAccessToken,
  refreshDriveAccessToken,
} from '../_shared/googleDrive.ts';
import {
  type MediaKind,
  computeSha256Hex,
  detectVerifiedMimeFromBytes,
} from '../_shared/mediaValidation.ts';
import { backupAssetToDrive, computeNextBackupRetryAt } from '../_shared/mediaBackup.ts';

export interface MediaBackupSyncDeps {
  allowedOrigin: string;
  isConfigured: () => boolean;
  createCallerClient: (authHeader: string) => any;
  createAdminClient: () => any;
  getDriveConfig: () => DriveOAuthConfig | null;
  fetchFn?: typeof fetch;
}

export function createMediaBackupSyncHandler(deps: MediaBackupSyncDeps) {
  const allowedOrigins = parseAllowedOrigins(deps.allowedOrigin);

  return async function handleMediaBackupSync(req: Request): Promise<Response> {
    const resolvedOrigin = resolveAllowedOrigin(req, allowedOrigins);
    if (!resolvedOrigin) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, buildCorsHeaders(allowedOrigins[0]));
    }
    const corsHeaders = buildCorsHeaders(resolvedOrigin);

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, corsHeaders);
    if (!deps.isConfigured()) return jsonResponse({ error: 'Media backup sync is not configured.' }, 503, corsHeaders);

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);

    try {
      const callerClient = deps.createCallerClient(`Bearer ${token}`);
      const { data: userData, error: userErr } = await callerClient.auth.getUser(token);
      if (userErr || !userData?.user?.id) {
        return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
      }
      const callerId = userData.user.id;

      const adminClient = deps.createAdminClient();
      const { data: profile } = await adminClient
        .from('profiles')
        .select('id, role, is_active')
        .eq('id', callerId)
        .maybeSingle();

      if (!profile || profile.role !== 'admin' || !profile.is_active) {
        return jsonResponse({ error: 'Forbidden: active administrator account required.' }, 403, corsHeaders);
      }

      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const action = typeof body.action === 'string' ? body.action.trim() : 'sync';
      const driveConfig = deps.getDriveConfig();

      if (action === 'verify_legacy_drive') {
        if (!driveConfig) {
          return jsonResponse({ error: 'Google Drive is not configured.' }, 503, corsHeaders);
        }

        const rawLimit = Number(body.limit);
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(50, Math.floor(rawLimit)) : 20;

        const { data: candidates, error: candErr } = await adminClient
          .from('media_assets')
          .select('id, media_kind, storage_path, storage_state, drive_file_id, byte_size, sha256, verified_mime')
          .eq('upload_status', 'verified')
          .eq('backup_status', 'backed_up')
          .in('storage_state', ['cached', 'hydrating'])
          .not('storage_path', 'is', null)
          .not('drive_file_id', 'is', null)
          .order('created_at', { ascending: true })
          .limit(limit);

        if (candErr) {
          return jsonResponse({ error: 'Unable to query legacy media candidates.' }, 500, corsHeaders);
        }

        let checked = 0;
        let verified = 0;
        let failed = 0;
        const failures: Array<{ id: string; reason: string }> = [];

        for (const item of candidates ?? []) {
          checked += 1;
          let itemReason = '';

          let activeToken = '';
          let fileMeta = null;

          for (let tokenTry = 0; tokenTry < 2; tokenTry += 1) {
            const tok = await refreshDriveAccessToken(driveConfig, deps.fetchFn, {
              forceRefresh: tokenTry > 0,
            });
            if (!tok.ok) {
              itemReason = tok.errorCategory;
              break;
            }
            activeToken = tok.accessToken;

            const metaRes = await getDriveFileMetadata(activeToken, item.drive_file_id, deps.fetchFn);
            if (!metaRes.ok) {
              if (metaRes.errorCategory === 'OAUTH_TOKEN_EXPIRED_OR_REVOKED') {
                invalidateDriveAccessToken(driveConfig);
                if (tokenTry === 0) continue;
              }
              itemReason = metaRes.errorCategory;
              break;
            }
            fileMeta = metaRes.file;
            break;
          }

          if (!fileMeta) {
            failed += 1;
            failures.push({ id: item.id, reason: itemReason || 'DRIVE_FILE_MISSING_OR_INACCESSIBLE' });
            continue;
          }

          if (fileMeta.trashed) {
            failed += 1;
            failures.push({ id: item.id, reason: 'DRIVE_FILE_TRASHED' });
            continue;
          }

          if (fileMeta.size <= 0 || (item.byte_size != null && Number(item.byte_size) !== fileMeta.size)) {
            failed += 1;
            failures.push({ id: item.id, reason: 'INTEGRITY_SIZE_MISMATCH' });
            continue;
          }

          if (!item.sha256) {
            failed += 1;
            failures.push({ id: item.id, reason: 'EXPECTED_SHA256_MISSING' });
            continue;
          }

          let downloadedBytes: Uint8Array | null = null;
          if (fileMeta.sha256Checksum) {
            if (fileMeta.sha256Checksum !== item.sha256) {
              failed += 1;
              failures.push({ id: item.id, reason: 'INTEGRITY_CHECKSUM_MISMATCH' });
              continue;
            }
          } else {
            const dl = await downloadFileFromDrive(activeToken, item.drive_file_id, deps.fetchFn);
            if (!dl.ok) {
              failed += 1;
              failures.push({ id: item.id, reason: dl.errorCategory });
              continue;
            }
            downloadedBytes = dl.bytes;
            const computedHash = await computeSha256Hex(downloadedBytes);
            if (computedHash !== item.sha256) {
              failed += 1;
              failures.push({ id: item.id, reason: 'INTEGRITY_CHECKSUM_MISMATCH' });
              continue;
            }
          }

          let headerBytes = downloadedBytes;
          if (!headerBytes) {
            const rangeRes = await downloadDriveFileRange(activeToken, item.drive_file_id, 0, 511, deps.fetchFn);
            if (!rangeRes.ok) {
              failed += 1;
              failures.push({ id: item.id, reason: rangeRes.errorCategory });
              continue;
            }
            headerBytes = rangeRes.bytes;
          }

          const detectedMime = detectVerifiedMimeFromBytes(headerBytes, item.media_kind as MediaKind);
          if (!detectedMime || (item.verified_mime && detectedMime !== item.verified_mime)) {
            failed += 1;
            failures.push({ id: item.id, reason: 'INTEGRITY_MIME_MISMATCH' });
            continue;
          }

          verified += 1;
        }

        return jsonResponse(
          { action: 'verify_legacy_drive', checked, verified, failed, failures },
          200,
          corsHeaders,
        );
      }

      if (action === 'evict_legacy_storage') {
        if (!driveConfig) {
          return jsonResponse({ error: 'Google Drive is not configured.' }, 503, corsHeaders);
        }

        const rawLimit = Number(body.limit);
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(50, Math.floor(rawLimit)) : 20;

        const { data: candidates, error: candErr } = await adminClient
          .from('media_assets')
          .select('id, storage_path, storage_state, drive_file_id, byte_size, sha256')
          .eq('upload_status', 'verified')
          .eq('backup_status', 'backed_up')
          .in('storage_state', ['cached', 'hydrating'])
          .not('storage_path', 'is', null)
          .not('drive_file_id', 'is', null)
          .order('created_at', { ascending: true })
          .limit(limit);

        if (candErr) {
          return jsonResponse({ error: 'Unable to query legacy storage candidates.' }, 500, corsHeaders);
        }

        let checked = 0;
        let evicted = 0;
        let failed = 0;

        for (const item of candidates ?? []) {
          checked += 1;
          let verified = false;

          for (let tokenTry = 0; tokenTry < 2; tokenTry += 1) {
            const tok = await refreshDriveAccessToken(driveConfig, deps.fetchFn, {
              forceRefresh: tokenTry > 0,
            });
            if (!tok.ok) break;

            const metaRes = await getDriveFileMetadata(tok.accessToken, item.drive_file_id, deps.fetchFn);
            if (!metaRes.ok) {
              if (metaRes.errorCategory === 'OAUTH_TOKEN_EXPIRED_OR_REVOKED') {
                invalidateDriveAccessToken(driveConfig);
                if (tokenTry === 0) continue;
              }
              break;
            }

            const f = metaRes.file;
            const sizeOk = f.size > 0 && (item.byte_size == null || Number(item.byte_size) === f.size);
            const hashOk = !item.sha256 || !f.sha256Checksum || item.sha256 === f.sha256Checksum;
            if (!f.trashed && sizeOk && hashOk) {
              verified = true;
            }
            break;
          }

          if (!verified) {
            failed += 1;
            continue;
          }

          const { error: rmErr } = await adminClient.storage.from('vll-media').remove([item.storage_path]);
          if (rmErr) {
            failed += 1;
            continue;
          }

          const nowIso = new Date().toISOString();
          await adminClient
            .from('media_assets')
            .update({
              storage_state: 'evicted',
              storage_evicted_at: nowIso,
            })
            .eq('id', item.id);

          await adminClient.from('audit_logs').insert({
            actor_id: callerId,
            action: 'media.storage_evicted',
            target_type: 'media_asset',
            target_id: item.id,
            metadata_json: { drive_file_id: item.drive_file_id },
          });

          evicted += 1;
        }

        return jsonResponse({ action: 'evict_legacy_storage', checked, evicted, failed }, 200, corsHeaders);
      }

      const forceRetry = body.force === true;
      const nowIso = new Date().toISOString();

      let pendingQuery = adminClient
        .from('media_assets')
        .select('id, scope, storage_path, original_filename, verified_mime, byte_size, sha256, backup_attempts, drive_file_id, drive_folder_id, backup_next_retry_at')
        .eq('upload_status', 'verified')
        .in('backup_status', ['pending', 'failed'])
        .is('drive_file_id', null);

      if (!forceRetry) {
        pendingQuery = pendingQuery.or(`backup_next_retry_at.is.null,backup_next_retry_at.lte.${nowIso}`);
      }

      const { data: pendingAssets, error: fetchErr } = await pendingQuery
        .order('created_at', { ascending: true })
        .limit(20);

      if (fetchErr) {
        return jsonResponse({ error: 'Unable to query pending backups.' }, 500, corsHeaders);
      }

      let processed = 0;
      let backedUp = 0;
      let failed = 0;
      let skippedBackoff = 0;
      const nowMs = Date.now();

      for (const asset of pendingAssets ?? []) {
        if (!forceRetry && asset.backup_next_retry_at) {
          const retryAtMs = new Date(asset.backup_next_retry_at).getTime();
          if (Number.isFinite(retryAtMs) && retryAtMs > nowMs) {
            skippedBackoff += 1;
            continue;
          }
        }

        // Atomically claim the row so concurrent finalize or sync workers cannot upload duplicates
        const { data: claimed, error: claimErr } = await adminClient
          .from('media_assets')
          .update({ backup_status: 'backing_up' })
          .eq('id', asset.id)
          .in('backup_status', ['pending', 'failed'])
          .is('drive_file_id', null)
          .select('id, scope, storage_path, original_filename, verified_mime, byte_size, sha256, backup_attempts, drive_file_id, drive_folder_id')
          .maybeSingle();

        if (claimErr || !claimed) {
          continue;
        }

        processed += 1;

        // Deduplicate: if an interrupted transfer already uploaded this exact file to Drive, link it instead of uploading a duplicate
        if (driveConfig) {
          const tok = await refreshDriveAccessToken(driveConfig, deps.fetchFn);
          if (tok.ok) {
            const subfolderName = claimed.scope === 'student_response' ? '02-Student-Submissions' : '01-Questions';
            const folderRes = claimed.drive_folder_id
              ? { ok: true as const, folderId: claimed.drive_folder_id as string }
              : await ensureDriveSubfolder(tok.accessToken, driveConfig.folderId, subfolderName, deps.fetchFn);
            if (folderRes.ok) {
              const existing = await findDriveFileInFolder(
                tok.accessToken,
                folderRes.folderId,
                `${claimed.id}_${claimed.original_filename}`,
                deps.fetchFn,
              );
              if (
                existing.ok &&
                existing.file &&
                !existing.file.trashed &&
                existing.file.size > 0 &&
                (claimed.byte_size == null || Number(claimed.byte_size) === existing.file.size)
              ) {
                let integrityVerified = true;
                let integrityError = 'INTEGRITY_CHECKSUM_MISMATCH';

                if (claimed.sha256) {
                  if (existing.file.sha256Checksum) {
                    integrityVerified = existing.file.sha256Checksum === claimed.sha256;
                  } else {
                    const dl = await downloadFileFromDrive(tok.accessToken, existing.file.id, deps.fetchFn);
                    if (!dl.ok) {
                      integrityVerified = false;
                      integrityError = dl.errorCategory;
                    } else {
                      const actualHash = await computeSha256Hex(dl.bytes);
                      integrityVerified = actualHash === claimed.sha256;
                    }
                  }
                }

                if (!integrityVerified) {
                  failed += 1;
                  const nextAttempts = (claimed.backup_attempts ?? 0) + 1;
                  await adminClient
                    .from('media_assets')
                    .update({
                      backup_status: 'failed',
                      backup_attempts: nextAttempts,
                      last_backup_error: integrityError,
                      backup_next_retry_at: computeNextBackupRetryAt(nextAttempts),
                    })
                    .eq('id', claimed.id);
                  continue;
                }

                await adminClient
                  .from('media_assets')
                  .update({
                    backup_status: 'backed_up',
                    drive_file_id: existing.file.id,
                    drive_folder_id: folderRes.folderId,
                    last_backup_error: null,
                    last_backup_at: new Date().toISOString(),
                    backup_next_retry_at: null,
                  })
                  .eq('id', claimed.id);
                backedUp += 1;
                continue;
              }
            }
          }
        }

        if (!claimed.storage_path) {
          failed += 1;
          const nextAttempts = (claimed.backup_attempts ?? 0) + 1;
          await adminClient
            .from('media_assets')
            .update({
              backup_status: 'failed',
              backup_attempts: nextAttempts,
              last_backup_error: 'STORAGE_OBJECT_MISSING',
              backup_next_retry_at: computeNextBackupRetryAt(nextAttempts),
            })
            .eq('id', claimed.id);
          continue;
        }

        const { data: blob, error: dlErr } = await adminClient.storage
          .from('vll-media')
          .download(claimed.storage_path);

        if (dlErr || !blob) {
          failed += 1;
          const nextAttempts = (claimed.backup_attempts ?? 0) + 1;
          await adminClient
            .from('media_assets')
            .update({
              backup_status: 'failed',
              backup_attempts: nextAttempts,
              last_backup_error: 'STORAGE_OBJECT_MISSING',
              backup_next_retry_at: computeNextBackupRetryAt(nextAttempts),
            })
            .eq('id', claimed.id);
          continue;
        }

        const rawBuf =
          typeof blob.arrayBuffer === 'function'
            ? await blob.arrayBuffer()
            : await new Response(blob).arrayBuffer();
        const bytes = new Uint8Array(rawBuf);

        if (claimed.byte_size != null && bytes.byteLength !== Number(claimed.byte_size)) {
          failed += 1;
          const nextAttempts = (claimed.backup_attempts ?? 0) + 1;
          await adminClient
            .from('media_assets')
            .update({
              backup_status: 'failed',
              backup_attempts: nextAttempts,
              last_backup_error: 'INTEGRITY_SIZE_MISMATCH',
              backup_next_retry_at: computeNextBackupRetryAt(nextAttempts),
            })
            .eq('id', claimed.id);
          continue;
        }

        const res = await backupAssetToDrive(adminClient, claimed, bytes, driveConfig, deps.fetchFn);
        if (res.backupStatus === 'backed_up') backedUp += 1;
        else failed += 1;
      }

      return jsonResponse(
        skippedBackoff > 0 ? { processed, backedUp, failed, skippedBackoff } : { processed, backedUp, failed },
        200,
        corsHeaders,
      );
    } catch {
      return jsonResponse({ error: 'Unable to synchronize media backups.' }, 500, corsHeaders);
    }
  };
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(',');

  Deno.serve(
    createMediaBackupSyncHandler({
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
