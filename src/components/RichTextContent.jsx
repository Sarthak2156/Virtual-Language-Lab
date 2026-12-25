import React from 'react';
import { isRichTextHtml, sanitizeRichText } from '../lib/richText.js';

export default function RichTextContent({ content, className = '', style }) {
  if (content == null || String(content).trim() === '') {
    return null;
  }

  const raw = String(content);
  if (!isRichTextHtml(raw)) {
    return (
      <div
        className={`vll-rich-content vll-rich-plain ${className}`.trim()}
        style={{ whiteSpace: 'pre-wrap', ...style }}
      >
        {raw}
      </div>
    );
  }

  const cleanHtml = sanitizeRichText(raw);
  return (
    <div
      className={`vll-rich-content ${className}`.trim()}
      style={style}
      dangerouslySetInnerHTML={{ __html: cleanHtml }}
    />
  );
}
