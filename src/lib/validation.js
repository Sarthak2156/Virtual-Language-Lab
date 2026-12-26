export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function normalizeEnrollment(value) {
  return String(value ?? '').trim().toUpperCase();
}

export function validateStrongPassword(password, forbiddenIdentifiers = []) {
  const pwd = String(password ?? '');
  if (pwd.length < 8 || pwd.length > 128) {
    return 'Password must be between 8 and 128 characters.';
  }
  if (!/[A-Z]/.test(pwd) || !/[a-z]/.test(pwd) || !/[0-9]/.test(pwd) || !/[^A-Za-z0-9]/.test(pwd)) {
    return 'Password must include uppercase, lowercase, number, and special character.';
  }
  const normalizedPwd = pwd.trim().toLowerCase();
  for (const id of forbiddenIdentifiers) {
    if (id && String(id).trim() && normalizedPwd === String(id).trim().toLowerCase()) {
      return 'Password cannot be the same as your enrollment number or email.';
    }
  }
  return null;
}

export function validateMarksRange(marks, maxMarks) {
  const m = Number(marks);
  const max = Number(maxMarks);
  if (!Number.isFinite(m) || !Number.isFinite(max) || max <= 0) {
    return 'Marks must be a valid number.';
  }
  if (m < 0 || m > max) {
    return `Marks must be between 0 and ${max}.`;
  }
  return null;
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatPracticalDisplayTitle(rawTitle) {
  return String(rawTitle ?? '').replace(/FianlCheckUp/gi, 'Final Check-Up');
}

export function formatAttemptStatusLabel(status) {
  const normalized = String(status ?? '').trim().toLowerCase();
  if (normalized === 'in_progress') return 'In Progress';
  if (normalized === 'submitted') return 'Submitted';
  if (normalized === 'evaluated') return 'Evaluated';
  if (!normalized) return '';
  return normalized
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function formatFileSize(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export async function extractEdgeFunctionError(error, functionName) {
  if (!error) return 'Unexpected error.';
  try {
    if (error.context && typeof error.context.json === 'function') {
      const payload = await error.context.json();
      if (payload?.error) return payload.error;
    }
  } catch {
    // Ignore parse error and fall back
  }
  const name = String(error.name ?? '');
  if (name === 'FunctionsFetchError') {
    return `Unable to reach the ${functionName} service. Verify VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, and that ${functionName} is deployed with ALLOWED_ORIGIN including this site.`;
  }
  if (name === 'FunctionsRelayError') {
    return `Relay error calling ${functionName}. Please try again shortly.`;
  }
  return error.message || `Request to ${functionName} failed.`;
}

export function generateTempPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const special = '@#$!%*?&';
  const all = upper + lower + digits + special;
  const pick = (str) => str[Math.floor(Math.random() * str.length)];
  const arr = [pick(upper), pick(lower), pick(digits), pick(special)];
  for (let i = 4; i < 12; i += 1) arr.push(pick(all));
  return arr.join('');
}
