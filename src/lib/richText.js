import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'h2',
  'h3',
  'h4',
  'span',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'img',
  'iframe',
  'div',
];

const ALLOWED_ATTR = [
  'href',
  'target',
  'rel',
  'src',
  'alt',
  'width',
  'height',
  'title',
  'style',
  'colspan',
  'rowspan',
  'allowfullscreen',
  'frameborder',
  'data-youtube-video',
];

const ALLOWED_EMBED_PREFIXES = [
  'https://www.youtube.com/embed/',
  'https://www.youtube-nocookie.com/embed/',
  'https://player.vimeo.com/video/',
];

const SAFE_STYLE_PROPS = new Set(['color', 'background-color', 'font-size', 'text-align']);

const KNOWN_HTML_TAG_RE = new RegExp(`</?(?:${ALLOWED_TAGS.join('|')})\\b[^>]*>`, 'i');

export function isRichTextHtml(value) {
  if (typeof value !== 'string') return false;
  return KNOWN_HTML_TAG_RE.test(value);
}

export function isSafeLinkUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return false;
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

const VLL_MEDIA_URL_RE = /^vll-media:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function isVllMediaUrl(rawUrl) {
  return VLL_MEDIA_URL_RE.test(String(rawUrl ?? '').trim());
}

export function extractVllMediaIds(html) {
  if (typeof html !== 'string' || !html) return [];
  const matches = html.matchAll(/vll-media:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi);
  return Array.from(new Set(Array.from(matches, (m) => m[1].toLowerCase())));
}

export function extractEmbeddedImages(html) {
  if (typeof html !== 'string' || !html.trim() || typeof DOMParser === 'undefined') return [];
  const clean = sanitizeRichText(html);
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  const imgs = Array.from(doc.body.querySelectorAll('img'));
  return imgs.map((img, index) => {
    const src = img.getAttribute('src') ?? '';
    const match = src.match(VLL_MEDIA_URL_RE);
    return {
      index,
      src,
      alt: img.getAttribute('alt') ?? '',
      mediaId: match ? match[1].toLowerCase() : null,
    };
  });
}

export function removeEmbeddedImageAtIndex(html, targetIndex) {
  if (typeof html !== 'string' || !html.trim() || typeof DOMParser === 'undefined') return html ?? '';
  const clean = sanitizeRichText(html);
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  const imgs = Array.from(doc.body.querySelectorAll('img'));
  if (targetIndex >= 0 && targetIndex < imgs.length) {
    imgs[targetIndex].remove();
  }
  return sanitizeRichText(doc.body.innerHTML);
}

export function isSafeHttpsImageUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return false;
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeImageSrc(rawUrl) {
  return isVllMediaUrl(rawUrl) || isSafeHttpsImageUrl(rawUrl);
}

export function isApprovedEmbedSrc(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_EMBED_PREFIXES.some((prefix) => parsed.href.startsWith(prefix));
  } catch {
    return false;
  }
}

export function parseApprovedVideoEmbedUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;

    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
    }

    if (host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') {
      if (parsed.pathname === '/watch') {
        const id = parsed.searchParams.get('v');
        return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
      }
      if (parsed.pathname.startsWith('/embed/')) {
        const id = parsed.pathname.slice('/embed/'.length).split('/')[0];
        return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
      }
    }

    if (host === 'www.youtube-nocookie.com' && parsed.pathname.startsWith('/embed/')) {
      const id = parsed.pathname.slice('/embed/'.length).split('/')[0];
      return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
    }

    if (host === 'vimeo.com') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      return /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}` : null;
    }

    if (host === 'player.vimeo.com' && parsed.pathname.startsWith('/video/')) {
      const id = parsed.pathname.slice('/video/'.length).split('/')[0];
      return /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}` : null;
    }

    return null;
  } catch {
    return null;
  }
}

function sanitizeInlineStyle(styleValue) {
  if (!styleValue || typeof styleValue !== 'string') return '';
  const safeParts = [];
  for (const decl of styleValue.split(';')) {
    if (/url\s*\(|expression\s*\(|javascript:|@import/i.test(decl)) continue;
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!SAFE_STYLE_PROPS.has(prop) || !val) continue;
    if (prop === 'font-size' && !/^\d{1,2}(\.\d+)?(px|rem|em)$/.test(val)) continue;
    if (prop === 'text-align' && !/^(left|center|right|justify)$/.test(val)) continue;
    if ((prop === 'color' || prop === 'background-color') && !/^(#[0-9a-f]{3,8}|rgb\([0-9,\s]+\)|rgba\([0-9.,\s]+\)|[a-z]{3,20})$/i.test(val)) {
      continue;
    }
    safeParts.push(`${prop}: ${val}`);
  }
  return safeParts.join('; ');
}

let hooksRegistered = false;
function ensureHooks() {
  if (hooksRegistered) return;
  hooksRegistered = true;

  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    const tag = node.tagName ? node.tagName.toLowerCase() : '';

    if (node.hasAttribute && node.hasAttribute('style')) {
      const cleanStyle = sanitizeInlineStyle(node.getAttribute('style'));
      if (cleanStyle) node.setAttribute('style', cleanStyle);
      else node.removeAttribute('style');
    }

    if (tag === 'a') {
      const href = node.getAttribute('href') || '';
      if (!isSafeLinkUrl(href)) {
        node.removeAttribute('href');
        node.removeAttribute('target');
        node.removeAttribute('rel');
      } else if (/^https?:/i.test(href)) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      } else {
        node.removeAttribute('target');
        node.removeAttribute('rel');
      }
    }

    if (tag === 'img') {
      const src = node.getAttribute('src') || '';
      if (!isSafeImageSrc(src)) {
        node.remove();
      }
    }

    if (tag === 'iframe') {
      const src = node.getAttribute('src') || '';
      if (!isApprovedEmbedSrc(src)) {
        node.remove();
      } else {
        node.setAttribute('frameborder', '0');
        node.setAttribute('allowfullscreen', 'true');
      }
    }
  });
}

export function sanitizeRichText(html) {
  if (html == null) return '';
  const raw = String(html);
  if (!raw.trim()) return '';
  ensureHooks();
  return DOMPurify.sanitize(raw, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|vll-media):)/i,
    FORBID_TAGS: ['script', 'style', 'object', 'embed', 'form', 'input', 'textarea', 'select', 'button', 'svg', 'math'],
    ALLOW_DATA_ATTR: false,
  });
}

export function extractPlainText(html) {
  if (html == null) return '';
  const raw = String(html);
  if (!raw.trim()) return '';
  if (!isRichTextHtml(raw)) {
    return raw.trim();
  }
  const clean = sanitizeRichText(raw);
  return clean
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#0*160;|&#x0*a0;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
