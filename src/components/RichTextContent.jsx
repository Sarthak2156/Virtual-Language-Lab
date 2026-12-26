import React, { useEffect, useMemo, useState } from 'react';
import { extractVllMediaIds, isRichTextHtml, sanitizeRichText } from '../lib/richText.js';
import { resolveMediaAccessUrls } from '../lib/api.js';

export default function RichTextContent({ content, className = '', style }) {
  const [resolvedUrls, setResolvedUrls] = useState({});

  const raw = content == null ? '' : String(content);
  const isHtml = useMemo(() => isRichTextHtml(raw), [raw]);
  const cleanHtml = useMemo(() => (isHtml ? sanitizeRichText(raw) : ''), [isHtml, raw]);
  const mediaIds = useMemo(() => (isHtml ? extractVllMediaIds(cleanHtml) : []), [isHtml, cleanHtml]);
  const mediaKey = mediaIds.join(',');

  useEffect(() => {
    let active = true;
    if (mediaIds.length === 0) {
      setResolvedUrls({});
      return () => {
        active = false;
      };
    }

    resolveMediaAccessUrls(mediaIds)
      .then((urls) => {
        if (active) setResolvedUrls(urls ?? {});
      })
      .catch(() => {
        if (active) setResolvedUrls({});
      });

    return () => {
      active = false;
    };
  }, [mediaKey]);

  if (raw.trim() === '') {
    return null;
  }

  if (!isHtml) {
    return (
      <div
        className={`vll-rich-content vll-rich-plain ${className}`.trim()}
        style={{ whiteSpace: 'pre-wrap', ...style }}
      >
        {raw}
      </div>
    );
  }

  const finalHtml =
    mediaIds.length === 0
      ? cleanHtml
      : cleanHtml.replace(
          /vll-media:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi,
          (_match, id) => resolvedUrls[id.toLowerCase()]?.url ?? '',
        );

  return (
    <div
      className={`vll-rich-content ${className}`.trim()}
      style={style}
      dangerouslySetInnerHTML={{ __html: finalHtml }}
    />
  );
}
