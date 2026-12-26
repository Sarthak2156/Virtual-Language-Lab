import {
  type DriveOAuthConfig,
  ensureDriveSubfolder,
  invalidateDriveAccessToken,
  refreshDriveAccessToken,
  uploadBytesToDrive,
} from './googleDrive.ts';

export function computeNextBackupRetryAt(attempts: number, nowMs: number = Date.now()): string {
  const backoffMs = Math.min(60 * 60 * 1000, 60 * 1000 * 2 ** Math.max(0, attempts - 1));
  return new Date(nowMs + backoffMs).toISOString();
}

export async function backupAssetToDrive(
  adminClient: any,
  asset: {
    id: string;
    scope: string;
    original_filename: string;
    verified_mime: string;
    backup_attempts?: number;
  },
  bytes: Uint8Array,
  driveConfig: DriveOAuthConfig | null,
  fetchFn: typeof fetch = fetch,
): Promise<{ backupStatus: 'backed_up' | 'failed'; errorCategory: string | null }> {
  const attempts = (asset.backup_attempts ?? 0) + 1;
  if (!driveConfig) {
    await adminClient
      .from('media_assets')
      .update({
        backup_status: 'failed',
        backup_attempts: attempts,
        last_backup_error: 'MISSING_DRIVE_SECRETS',
        backup_next_retry_at: computeNextBackupRetryAt(attempts),
      })
      .eq('id', asset.id);
    return { backupStatus: 'failed', errorCategory: 'MISSING_DRIVE_SECRETS' };
  }

  const subfolderName = asset.scope === 'student_response' ? '02-Student-Submissions' : '01-Questions';
  const driveName = `${asset.id}_${asset.original_filename}`;

  for (let tokenTry = 0; tokenTry < 2; tokenTry += 1) {
    const tokenRes = await refreshDriveAccessToken(driveConfig, fetchFn, {
      forceRefresh: tokenTry > 0,
    });
    if (!tokenRes.ok) {
      await adminClient
        .from('media_assets')
        .update({
          backup_status: 'failed',
          backup_attempts: attempts,
          last_backup_error: tokenRes.errorCategory,
          backup_next_retry_at: computeNextBackupRetryAt(attempts),
        })
        .eq('id', asset.id);
      return { backupStatus: 'failed', errorCategory: tokenRes.errorCategory };
    }

    const folderRes = await ensureDriveSubfolder(tokenRes.accessToken, driveConfig.folderId, subfolderName, fetchFn);
    if (!folderRes.ok) {
      if (folderRes.errorCategory === 'OAUTH_TOKEN_EXPIRED_OR_REVOKED') {
        invalidateDriveAccessToken(driveConfig);
        if (tokenTry === 0) continue;
      }
      await adminClient
        .from('media_assets')
        .update({
          backup_status: 'failed',
          backup_attempts: attempts,
          last_backup_error: folderRes.errorCategory,
          backup_next_retry_at: computeNextBackupRetryAt(attempts),
        })
        .eq('id', asset.id);
      return { backupStatus: 'failed', errorCategory: folderRes.errorCategory };
    }

    const upRes = await uploadBytesToDrive(
      tokenRes.accessToken,
      folderRes.folderId,
      driveName,
      asset.verified_mime,
      bytes,
      fetchFn,
    );
    if (!upRes.ok) {
      if (upRes.errorCategory === 'OAUTH_TOKEN_EXPIRED_OR_REVOKED') {
        invalidateDriveAccessToken(driveConfig);
        if (tokenTry === 0) continue;
      }
      await adminClient
        .from('media_assets')
        .update({
          backup_status: 'failed',
          backup_attempts: attempts,
          last_backup_error: upRes.errorCategory,
          backup_next_retry_at: computeNextBackupRetryAt(attempts),
        })
        .eq('id', asset.id);
      return { backupStatus: 'failed', errorCategory: upRes.errorCategory };
    }

    await adminClient
      .from('media_assets')
      .update({
        backup_status: 'backed_up',
        drive_file_id: upRes.fileId,
        drive_folder_id: folderRes.folderId,
        backup_attempts: attempts,
        last_backup_error: null,
        last_backup_at: new Date().toISOString(),
        backup_next_retry_at: null,
      })
      .eq('id', asset.id);

    return { backupStatus: 'backed_up', errorCategory: null };
  }

  return { backupStatus: 'failed', errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' };
}
