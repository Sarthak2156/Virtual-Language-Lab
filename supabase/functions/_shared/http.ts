export const DEFAULT_ALLOWED_ORIGINS = [
  'https://virtual-language-lab.netlify.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

export function parseAllowedOrigins(raw: string): string[] {
  const list = raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_ALLOWED_ORIGINS;
}

export function resolveAllowedOrigin(req: Request, allowedOrigins: string[]): string | null {
  const origin = req.headers.get('Origin')?.trim() ?? '';
  if (!origin) return allowedOrigins[0] ?? DEFAULT_ALLOWED_ORIGINS[0];
  if (allowedOrigins.includes(origin)) return origin;
  if (
    allowedOrigins.includes('https://virtual-language-lab.netlify.app') &&
    /^https:\/\/[a-z0-9-]+--virtual-language-lab\.netlify\.app$/i.test(origin)
  ) {
    return origin;
  }
  return null;
}

export function buildCorsHeaders(allowedOrigin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function validateStrongPassword(pwd: string, forbiddenIdentifiers: Array<string | null | undefined> = []): string | null {
  if (typeof pwd !== 'string' || pwd.length < 8 || pwd.length > 128) {
    return 'Password must be between 8 and 128 characters.';
  }
  if (!/[A-Z]/.test(pwd) || !/[a-z]/.test(pwd) || !/[0-9]/.test(pwd) || !/[^A-Za-z0-9]/.test(pwd)) {
    return 'Password must include uppercase, lowercase, number, and special character.';
  }
  const normalizedPwd = pwd.trim().toLowerCase();
  for (const id of forbiddenIdentifiers) {
    if (id && id.trim() && normalizedPwd === id.trim().toLowerCase()) {
      return 'Password cannot be the same as your enrollment number or email.';
    }
  }
  return null;
}

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function toInternalStudentAuthEmail(enrollmentNumber: string): string {
  return `${enrollmentNumber.trim().toLowerCase()}@students.vll.internal`;
}

export function getClientIpHash(req: Request): string {
  const raw = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) | 0;
  }
  return `ip_${Math.abs(hash)}`;
}
