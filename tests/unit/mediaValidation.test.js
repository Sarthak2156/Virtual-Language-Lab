import { describe, expect, it } from 'vitest';
import {
  MEDIA_SIZE_LIMITS,
  computeSha256Hex,
  detectVerifiedMimeFromBytes,
  sanitizeOriginalFilename,
} from '../../supabase/functions/_shared/mediaValidation.ts';

describe('Media Signature, Size Limit & Filename Validation', () => {
  it('enforces exact approved size limits (5 MB image, 20 MB audio, 50 MB video)', () => {
    expect(MEDIA_SIZE_LIMITS.image).toBe(5 * 1024 * 1024);
    expect(MEDIA_SIZE_LIMITS.audio).toBe(20 * 1024 * 1024);
    expect(MEDIA_SIZE_LIMITS.video).toBe(50 * 1024 * 1024);
  });

  it('verifies image magic bytes and rejects SVG/HTML/script spoofing', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
    const webp = new TextEncoder().encode('RIFF\x00\x00\x00\x00WEBP');
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const html = new TextEncoder().encode('<!DOCTYPE html><html><script>alert(1)</script></html>');

    expect(detectVerifiedMimeFromBytes(png, 'image')).toBe('image/png');
    expect(detectVerifiedMimeFromBytes(jpg, 'image')).toBe('image/jpeg');
    expect(detectVerifiedMimeFromBytes(webp, 'image')).toBe('image/webp');
    expect(detectVerifiedMimeFromBytes(svg, 'image')).toBeNull();
    expect(detectVerifiedMimeFromBytes(html, 'image')).toBeNull();
    expect(detectVerifiedMimeFromBytes(png, 'video')).toBeNull();
  });

  it('verifies audio and video magic bytes', () => {
    const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00]); // ID3
    const wav = new TextEncoder().encode('RIFF\x00\x00\x00\x00WAVE');
    const ogg = new TextEncoder().encode('OggS\x00\x02');
    const mp4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f]);

    expect(detectVerifiedMimeFromBytes(mp3, 'audio')).toBe('audio/mpeg');
    expect(detectVerifiedMimeFromBytes(wav, 'audio')).toBe('audio/wav');
    expect(detectVerifiedMimeFromBytes(ogg, 'audio')).toBe('audio/ogg');
    expect(detectVerifiedMimeFromBytes(mp4, 'audio')).toBe('audio/mp4');
    expect(detectVerifiedMimeFromBytes(mp4, 'video')).toBe('video/mp4');
    expect(detectVerifiedMimeFromBytes(webm, 'video')).toBe('video/webm');
  });

  it('sanitizes filenames against path traversal and computes SHA-256 hex', async () => {
    expect(sanitizeOriginalFilename('../../evil/path name?.png')).toBe('.._.._evil_path_name_.png');
    const hash = await computeSha256Hex(new TextEncoder().encode('hello'));
    expect(hash).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  });
});
