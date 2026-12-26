export interface DriveOAuthConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  folderId: string;
}

export type DriveErrorCategory =
  | 'MISSING_DRIVE_SECRETS'
  | 'OAUTH_TOKEN_EXPIRED_OR_REVOKED'
  | 'OAUTH_CONFIG_INVALID'
  | 'FOLDER_NOT_FOUND_OR_INACCESSIBLE'
  | 'DRIVE_API_UNREACHABLE'
  | 'DRIVE_HEALTH_CHECK_FAILED';

export interface DriveHealthResult {
  connected: boolean;
  folderAccessible: boolean;
  folderName?: string;
  errorCategory?: DriveErrorCategory;
}

export function getDriveConfigFromEnv(): DriveOAuthConfig | null {
  if (typeof Deno === 'undefined' || !Deno?.env) return null;
  const clientId = (Deno.env.get('GOOGLE_CLIENT_ID') ?? '').trim();
  const clientSecret = (Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '').trim();
  const refreshToken = (Deno.env.get('GOOGLE_REFRESH_TOKEN') ?? '').trim();
  const folderId = (Deno.env.get('GOOGLE_DRIVE_FOLDER_ID') ?? '').trim();
  if (!clientId || !clientSecret || !refreshToken || !folderId) {
    return null;
  }
  return { clientId, clientSecret, refreshToken, folderId };
}

function mapOAuthErrorCode(code: string): DriveErrorCategory {
  const normalized = code.trim().toLowerCase();
  if (normalized === 'invalid_grant' || normalized === 'access_denied') {
    return 'OAUTH_TOKEN_EXPIRED_OR_REVOKED';
  }
  if (normalized === 'invalid_client' || normalized === 'unauthorized_client' || normalized === 'invalid_request') {
    return 'OAUTH_CONFIG_INVALID';
  }
  return 'DRIVE_HEALTH_CHECK_FAILED';
}

const tokenCache = new Map<string, { accessToken: string; expiresAtMs: number }>();

function getTokenCacheKey(config: DriveOAuthConfig): string {
  return `${config.clientId.trim()}::${config.folderId.trim()}`;
}

export function clearDriveTokenCache(): void {
  tokenCache.clear();
}

export function invalidateDriveAccessToken(config: DriveOAuthConfig): void {
  tokenCache.delete(getTokenCacheKey(config));
}

export async function refreshDriveAccessToken(
  config: DriveOAuthConfig,
  fetchFn: typeof fetch = fetch,
  options: { forceRefresh?: boolean } = {},
): Promise<{ ok: true; accessToken: string } | { ok: false; errorCategory: DriveErrorCategory }> {
  const cacheKey = getTokenCacheKey(config);
  if (!options.forceRefresh && fetchFn === fetch) {
    const cached = tokenCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAtMs) {
      return { ok: true, accessToken: cached.accessToken };
    }
  }

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: config.refreshToken,
    grant_type: 'refresh_token',
  });

  let res: Response;
  try {
    res = await fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined,
    });
  } catch {
    tokenCache.delete(cacheKey);
    return { ok: false, errorCategory: 'DRIVE_API_UNREACHABLE' };
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }

  if (!res.ok) {
    tokenCache.delete(cacheKey);
    const errCode = typeof payload.error === 'string' ? payload.error : '';
    return { ok: false, errorCategory: mapOAuthErrorCode(errCode) };
  }

  const accessToken = typeof payload.access_token === 'string' ? payload.access_token.trim() : '';
  if (!accessToken) {
    tokenCache.delete(cacheKey);
    return { ok: false, errorCategory: 'DRIVE_HEALTH_CHECK_FAILED' };
  }

  if (fetchFn === fetch) {
    const rawExpiresIn = Number(payload.expires_in);
    const ttlSeconds = Number.isFinite(rawExpiresIn) && rawExpiresIn > 120 ? rawExpiresIn - 120 : 3000;
    const ttlMs = Math.min(ttlSeconds * 1000, 50 * 60 * 1000);
    tokenCache.set(cacheKey, { accessToken, expiresAtMs: Date.now() + ttlMs });
  }
  return { ok: true, accessToken };
}

export async function checkDriveBackupFolderHealth(
  config: DriveOAuthConfig | null,
  fetchFn: typeof fetch = fetch,
): Promise<DriveHealthResult> {
  if (
    !config ||
    !config.clientId.trim() ||
    !config.clientSecret.trim() ||
    !config.refreshToken.trim() ||
    !config.folderId.trim()
  ) {
    return {
      connected: false,
      folderAccessible: false,
      errorCategory: 'MISSING_DRIVE_SECRETS',
    };
  }

  const tokenResult = await refreshDriveAccessToken(config, fetchFn);
  if (!tokenResult.ok) {
    return {
      connected: false,
      folderAccessible: false,
      errorCategory: tokenResult.errorCategory,
    };
  }

  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    config.folderId,
  )}?fields=id,name,mimeType,trashed`;

  let folderRes: Response;
  try {
    folderRes = await fetchFn(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenResult.accessToken}` },
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined,
    });
  } catch {
    return {
      connected: false,
      folderAccessible: false,
      errorCategory: 'DRIVE_API_UNREACHABLE',
    };
  }

  if (!folderRes.ok) {
    const errorCategory: DriveErrorCategory =
      folderRes.status === 401
        ? 'OAUTH_TOKEN_EXPIRED_OR_REVOKED'
        : folderRes.status === 403 || folderRes.status === 404
          ? 'FOLDER_NOT_FOUND_OR_INACCESSIBLE'
          : 'DRIVE_HEALTH_CHECK_FAILED';
    return {
      connected: false,
      folderAccessible: false,
      errorCategory,
    };
  }

  let folder: Record<string, unknown> = {};
  try {
    folder = (await folderRes.json()) as Record<string, unknown>;
  } catch {
    return {
      connected: false,
      folderAccessible: false,
      errorCategory: 'DRIVE_HEALTH_CHECK_FAILED',
    };
  }

  if (
    folder.trashed === true ||
    folder.mimeType !== 'application/vnd.google-apps.folder' ||
    typeof folder.id !== 'string'
  ) {
    return {
      connected: false,
      folderAccessible: false,
      errorCategory: 'FOLDER_NOT_FOUND_OR_INACCESSIBLE',
    };
  }

  return {
    connected: true,
    folderAccessible: true,
    folderName: typeof folder.name === 'string' && folder.name.trim() ? folder.name.trim() : 'VLL-V2-Media-Backup',
  };
}

export async function ensureDriveSubfolder(
  accessToken: string,
  parentFolderId: string,
  folderName: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; folderId: string } | { ok: false; errorCategory: DriveErrorCategory }> {
  const safeName = folderName.replace(/'/g, "\\'");
  const query = `name = '${safeName}' and '${parentFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=1`;

  try {
    const searchRes = await fetchFn(searchUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined,
    });
    if (searchRes.status === 401) {
      return { ok: false, errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' };
    }
    if (searchRes.ok) {
      const data = (await searchRes.json()) as { files?: Array<{ id?: string }> };
      const existingId = data.files?.[0]?.id;
      if (existingId) return { ok: true, folderId: existingId };
    }

    const createRes = await fetchFn('https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentFolderId],
      }),
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined,
    });
    if (!createRes.ok) {
      return {
        ok: false,
        errorCategory: createRes.status === 401 ? 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' : 'FOLDER_NOT_FOUND_OR_INACCESSIBLE',
      };
    }
    const created = (await createRes.json()) as { id?: string };
    if (!created.id) return { ok: false, errorCategory: 'DRIVE_HEALTH_CHECK_FAILED' };
    return { ok: true, folderId: created.id };
  } catch {
    return { ok: false, errorCategory: 'DRIVE_API_UNREACHABLE' };
  }
}

export async function uploadBytesToDrive(
  accessToken: string,
  parentFolderId: string,
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; fileId: string } | { ok: false; errorCategory: DriveErrorCategory }> {
  try {
    // Initiate resumable upload session so large files don't require base64/multipart string duplication in memory
    const initRes = await fetchFn(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': mimeType,
          'X-Upload-Content-Length': String(bytes.byteLength),
        },
        body: JSON.stringify({
          name: fileName,
          parents: [parentFolderId],
        }),
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined,
      },
    );

    if (!initRes.ok) {
      return {
        ok: false,
        errorCategory: initRes.status === 401 ? 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' : 'DRIVE_HEALTH_CHECK_FAILED',
      };
    }

    const sessionUri = initRes.headers.get('Location');
    if (!sessionUri) {
      return { ok: false, errorCategory: 'DRIVE_HEALTH_CHECK_FAILED' };
    }

    const uploadBody = new Blob([bytes], { type: mimeType });
    const putRes = await fetchFn(sessionUri, {
      method: 'PUT',
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(bytes.byteLength),
      },
      body: uploadBody,
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(60000) : undefined,
    });

    if (!putRes.ok) {
      return { ok: false, errorCategory: 'DRIVE_HEALTH_CHECK_FAILED' };
    }
    const data = (await putRes.json()) as { id?: string };
    if (!data.id) return { ok: false, errorCategory: 'DRIVE_HEALTH_CHECK_FAILED' };
    return { ok: true, fileId: data.id };
  } catch {
    return { ok: false, errorCategory: 'DRIVE_API_UNREACHABLE' };
  }
}

export async function downloadFileFromDrive(
  accessToken: string,
  driveFileId: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; errorCategory: DriveErrorCategory }> {
  try {
    const res = await fetchFn(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(30000) : undefined,
      },
    );
    if (!res.ok) {
      return { ok: false, errorCategory: 'FOLDER_NOT_FOUND_OR_INACCESSIBLE' };
    }
    const arr = await res.arrayBuffer();
    return { ok: true, bytes: new Uint8Array(arr) };
  } catch {
    return { ok: false, errorCategory: 'DRIVE_API_UNREACHABLE' };
  }
}

export interface DriveFileMetadata {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  parents: string[];
  trashed: boolean;
  sha256Checksum: string | null;
}

export async function createDriveResumableUploadSession(
  config: DriveOAuthConfig,
  params: {
    subfolderName: string;
    fileName: string;
    byteSize: number;
    mimeType?: string;
    origin?: string;
  },
  fetchFn: typeof fetch = fetch,
): Promise<
  | { ok: true; resumableUploadUrl: string; folderId: string }
  | { ok: false; errorCategory: DriveErrorCategory }
> {
  for (let tokenTry = 0; tokenTry < 2; tokenTry += 1) {
    const tokenRes = await refreshDriveAccessToken(config, fetchFn, {
      forceRefresh: tokenTry > 0,
    });
    if (!tokenRes.ok) {
      return { ok: false, errorCategory: tokenRes.errorCategory };
    }

    const folderRes = await ensureDriveSubfolder(
      tokenRes.accessToken,
      config.folderId,
      params.subfolderName,
      fetchFn,
    );
    if (!folderRes.ok) {
      if (folderRes.errorCategory === 'OAUTH_TOKEN_EXPIRED_OR_REVOKED') {
        invalidateDriveAccessToken(config);
        if (tokenTry === 0) continue;
      }
      return { ok: false, errorCategory: folderRes.errorCategory };
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${tokenRes.accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(params.byteSize),
    };
    if (params.mimeType) {
      headers['X-Upload-Content-Type'] = params.mimeType;
    }
    if (params.origin) {
      headers.Origin = params.origin;
    }

    try {
      const initRes = await fetchFn(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,mimeType,sha256Checksum',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: params.fileName,
            parents: [folderRes.folderId],
          }),
          signal:
            typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
              ? AbortSignal.timeout(15000)
              : undefined,
        },
      );

      if (initRes.status === 401) {
        invalidateDriveAccessToken(config);
        if (tokenTry === 0) continue;
        return { ok: false, errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' };
      }

      if (!initRes.ok) {
        return {
          ok: false,
          errorCategory:
            initRes.status === 403 || initRes.status === 404
              ? 'FOLDER_NOT_FOUND_OR_INACCESSIBLE'
              : 'DRIVE_HEALTH_CHECK_FAILED',
        };
      }

      const sessionUri = initRes.headers.get('Location');
      if (!sessionUri) {
        return { ok: false, errorCategory: 'DRIVE_HEALTH_CHECK_FAILED' };
      }

      return { ok: true, resumableUploadUrl: sessionUri, folderId: folderRes.folderId };
    } catch {
      return { ok: false, errorCategory: 'DRIVE_API_UNREACHABLE' };
    }
  }

  return { ok: false, errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' };
}

function parseDriveFileMetadata(raw: Record<string, unknown>): DriveFileMetadata | null {
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  const sizeNum = Number(raw.size);
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : '',
    size: Number.isFinite(sizeNum) ? sizeNum : 0,
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : '',
    parents: Array.isArray(raw.parents) ? raw.parents.filter((p): p is string => typeof p === 'string') : [],
    trashed: raw.trashed === true,
    sha256Checksum: typeof raw.sha256Checksum === 'string' && raw.sha256Checksum.trim() ? raw.sha256Checksum.trim() : null,
  };
}

export async function getDriveFileMetadata(
  accessToken: string,
  driveFileId: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; file: DriveFileMetadata } | { ok: false; errorCategory: DriveErrorCategory }> {
  try {
    const res = await fetchFn(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?fields=id,name,size,mimeType,parents,trashed,sha256Checksum`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined,
      },
    );
    if (res.status === 401) return { ok: false, errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' };
    if (!res.ok) return { ok: false, errorCategory: 'FOLDER_NOT_FOUND_OR_INACCESSIBLE' };
    const raw = (await res.json()) as Record<string, unknown>;
    const parsed = parseDriveFileMetadata(raw);
    if (!parsed) return { ok: false, errorCategory: 'FOLDER_NOT_FOUND_OR_INACCESSIBLE' };
    return { ok: true, file: parsed };
  } catch {
    return { ok: false, errorCategory: 'DRIVE_API_UNREACHABLE' };
  }
}

export async function findDriveFileInFolder(
  accessToken: string,
  parentFolderId: string,
  fileName: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; file: DriveFileMetadata | null } | { ok: false; errorCategory: DriveErrorCategory }> {
  const safeName = fileName.replace(/'/g, "\\'");
  const query = `name = '${safeName}' and '${parentFolderId}' in parents and trashed = false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,size,mimeType,parents,trashed,sha256Checksum)&pageSize=1`;

  try {
    const res = await fetchFn(searchUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined,
    });
    if (res.status === 401) return { ok: false, errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' };
    if (!res.ok) return { ok: false, errorCategory: 'FOLDER_NOT_FOUND_OR_INACCESSIBLE' };
    const data = (await res.json()) as { files?: Array<Record<string, unknown>> };
    const first = data.files?.[0];
    return { ok: true, file: first ? parseDriveFileMetadata(first) : null };
  } catch {
    return { ok: false, errorCategory: 'DRIVE_API_UNREACHABLE' };
  }
}

export async function downloadDriveFileRange(
  accessToken: string,
  driveFileId: string,
  startByte: number = 0,
  endByte: number = 511,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; errorCategory: DriveErrorCategory }> {
  try {
    const res = await fetchFn(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Range: `bytes=${startByte}-${endByte}`,
        },
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined,
      },
    );
    if (res.status === 401) return { ok: false, errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' };
    if (!res.ok) return { ok: false, errorCategory: 'FOLDER_NOT_FOUND_OR_INACCESSIBLE' };
    const arr = await res.arrayBuffer();
    return { ok: true, bytes: new Uint8Array(arr) };
  } catch {
    return { ok: false, errorCategory: 'DRIVE_API_UNREACHABLE' };
  }
}

export async function deleteDriveFile(
  accessToken: string,
  driveFileId: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchFn(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined,
      },
    );
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

export async function streamDriveFile(
  config: DriveOAuthConfig,
  driveFileId: string,
  rangeHeader: string | null = null,
  fetchFn: typeof fetch = fetch,
): Promise<
  | { ok: true; response: Response }
  | { ok: false; status: number; errorCategory: DriveErrorCategory }
> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`;

  for (let tokenTry = 0; tokenTry < 2; tokenTry += 1) {
    const tokenRes = await refreshDriveAccessToken(config, fetchFn, {
      forceRefresh: tokenTry > 0,
    });
    if (!tokenRes.ok) {
      return { ok: false, status: 503, errorCategory: tokenRes.errorCategory };
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${tokenRes.accessToken}`,
    };
    if (rangeHeader) {
      headers.Range = rangeHeader;
    }

    try {
      const res = await fetchFn(url, {
        method: 'GET',
        headers,
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(60000) : undefined,
      });

      if (res.status === 401) {
        invalidateDriveAccessToken(config);
        if (tokenTry === 0) continue;
        return { ok: false, status: 503, errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' };
      }

      if (res.status === 404 || res.status === 403) {
        return { ok: false, status: 404, errorCategory: 'FOLDER_NOT_FOUND_OR_INACCESSIBLE' };
      }

      if (!res.ok && res.status !== 206) {
        return { ok: false, status: 502, errorCategory: 'DRIVE_HEALTH_CHECK_FAILED' };
      }

      return { ok: true, response: res };
    } catch {
      return { ok: false, status: 503, errorCategory: 'DRIVE_API_UNREACHABLE' };
    }
  }

  return { ok: false, status: 503, errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED' };
}
