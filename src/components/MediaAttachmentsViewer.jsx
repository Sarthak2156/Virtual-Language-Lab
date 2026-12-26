import React, { useEffect, useMemo, useState } from 'react';
import { resolveMediaAccessUrls } from '../lib/api.js';

export default function MediaAttachmentsViewer({ attachments = [] }) {
  const [urls, setUrls] = useState({});
  const [error, setError] = useState('');

  const items = Array.isArray(attachments) ? attachments.filter((a) => a?.mediaId) : [];
  const mediaIds = useMemo(() => items.map((a) => a.mediaId), [items]);
  const key = mediaIds.join(',');

  useEffect(() => {
    let active = true;
    if (mediaIds.length === 0) {
      setUrls({});
      return () => {
        active = false;
      };
    }

    setError('');
    resolveMediaAccessUrls(mediaIds)
      .then((res) => {
        if (active) setUrls(res ?? {});
      })
      .catch((err) => {
        if (!active) return;
        const msg = String(err?.message ?? '');
        if (/session has expired|sign in again|unauthorized|valid session/i.test(msg)) {
          setError(msg || 'Your session has expired. Please sign out and sign in again.');
        } else {
          setError('Unable to load one or more media attachments.');
        }
      });

    return () => {
      active = false;
    };
  }, [key]);

  if (items.length === 0) return null;

  return (
    <div className="vll-grid" style={{ gap: '0.65rem', marginBottom: '0.85rem' }}>
      {error && <div className="vll-hint" style={{ color: 'var(--color-error-text)' }}>{error}</div>}
      {items.map((att, idx) => {
        const resolved = urls[String(att.mediaId).toLowerCase()];
        const src = resolved?.url ?? '';
        const kind = att.kind || resolved?.mediaKind || 'image';

        return (
          <figure
            key={`${att.mediaId}-${idx}`}
            style={{
              margin: 0,
              padding: '0.6rem',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--color-bg-subtle)',
            }}
          >
            {!src ? (
              <div className="vll-hint">Loading {kind}…</div>
            ) : kind === 'image' ? (
              <img
                src={src}
                alt={att.caption || `Question image ${idx + 1}`}
                style={{
                  display: 'block',
                  maxWidth: '100%',
                  height: 'auto',
                  borderRadius: 'var(--radius-sm)',
                }}
              />
            ) : kind === 'audio' ? (
              <audio controls preload="metadata" src={src} style={{ width: '100%' }}>
                Your browser does not support audio playback.
              </audio>
            ) : (
              <video
                controls
                playsInline
                preload="metadata"
                src={src}
                style={{
                  display: 'block',
                  width: '100%',
                  maxHeight: '360px',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                Your browser does not support video playback.
              </video>
            )}
            {att.caption && (
              <figcaption className="vll-hint" style={{ marginTop: '0.35rem' }}>
                {att.caption}
              </figcaption>
            )}
          </figure>
        );
      })}
    </div>
  );
}
