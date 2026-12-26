export type MediaKind = 'image' | 'audio' | 'video';

export const MEDIA_SIZE_LIMITS: Record<MediaKind, number> = {
  image: 5 * 1024 * 1024, // 5 MB
  audio: 20 * 1024 * 1024, // 20 MB
  video: 50 * 1024 * 1024, // 50 MB
};

export const ALLOWED_MIMES_BY_KIND: Record<MediaKind, string[]> = {
  image: ['image/jpeg', 'image/png', 'image/webp'],
  audio: ['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/webm', 'audio/ogg'],
  video: ['video/mp4', 'video/webm'],
};

export function sanitizeOriginalFilename(raw: string): string {
  const base = String(raw ?? 'upload')
    .replace(/[/\\]/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 100);
  return base || 'upload';
}

function matchesBytes(buf: Uint8Array, offset: number, sig: number[]): boolean {
  if (buf.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (buf[offset + i] !== sig[i]) return false;
  }
  return true;
}

function matchesAscii(buf: Uint8Array, offset: number, text: string): boolean {
  if (buf.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (buf[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function looksLikeTextMarkup(buf: Uint8Array): boolean {
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(buf.subarray(0, Math.min(buf.length, 256)))
    .trimStart()
    .toLowerCase();
  return head.startsWith('<svg') || head.startsWith('<?xml') || head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<script');
}

export function detectVerifiedMimeFromBytes(buf: Uint8Array, expectedKind: MediaKind): string | null {
  if (!buf || buf.length < 4) return null;
  if (looksLikeTextMarkup(buf)) return null;

  if (expectedKind === 'image') {
    if (matchesBytes(buf, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
    if (matchesBytes(buf, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
    if (matchesAscii(buf, 0, 'RIFF') && matchesAscii(buf, 8, 'WEBP')) return 'image/webp';
    return null;
  }

  if (expectedKind === 'audio') {
    if (matchesAscii(buf, 0, 'ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
    if (matchesAscii(buf, 0, 'RIFF') && matchesAscii(buf, 8, 'WAVE')) return 'audio/wav';
    if (matchesAscii(buf, 0, 'OggS')) return 'audio/ogg';
    if (matchesAscii(buf, 4, 'ftyp')) return 'audio/mp4';
    if (matchesBytes(buf, 0, [0x1a, 0x45, 0xdf, 0xa3])) return 'audio/webm';
    return null;
  }

  if (expectedKind === 'video') {
    if (matchesAscii(buf, 4, 'ftyp')) return 'video/mp4';
    if (matchesBytes(buf, 0, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
    return null;
  }

  return null;
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
