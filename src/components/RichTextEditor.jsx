import React, { useEffect, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import { Color, FontSize, TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Youtube from '@tiptap/extension-youtube';
import {
  extractVllMediaIds,
  isSafeLinkUrl,
  sanitizeRichText,
} from '../lib/richText.js';
import { resolveMediaAccessUrls } from '../lib/api.js';

const FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px'];

function hydrateHtmlMediaUrls(html, idToUrlMap) {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') {
    return html.replace(
      /vll-media:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi,
      (_m, id) => idToUrlMap[id.toLowerCase()]?.url ?? '',
    );
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const img of doc.body.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    const match = src.match(/^vll-media:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
    if (match) {
      const id = match[1].toLowerCase();
      img.setAttribute('data-vll-media-id', id);
      img.setAttribute('src', idToUrlMap[id]?.url ?? '');
    }
  }
  return doc.body.innerHTML;
}

function normalizeHtmlMediaUrls(html, urlToIdMap) {
  if (!html) return html;
  let out = html;
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(out, 'text/html');
    let changed = false;
    for (const img of doc.body.querySelectorAll('img[data-vll-media-id]')) {
      const id = (img.getAttribute('data-vll-media-id') ?? '').toLowerCase();
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
        img.setAttribute('src', `vll-media://${id}`);
        img.removeAttribute('data-vll-media-id');
        changed = true;
      }
    }
    if (changed) {
      out = doc.body.innerHTML;
    }
  }
  if (!urlToIdMap || urlToIdMap.size === 0) return out;
  for (const [signedUrl, mediaId] of urlToIdMap.entries()) {
    if (signedUrl && out.includes(signedUrl)) {
      out = out.split(signedUrl).join(`vll-media://${mediaId}`);
    }
    const escapedAmp = signedUrl.replace(/&/g, '&amp;');
    if (escapedAmp !== signedUrl && out.includes(escapedAmp)) {
      out = out.split(escapedAmp).join(`vll-media://${mediaId}`);
    }
  }
  return out;
}

export default function RichTextEditor({
  id,
  value = '',
  onChange,
  disabled = false,
  placeholder = '',
  minHeight = '140px',
  ariaLabel = 'Rich text editor',
}) {
  const [toolPanel, setToolPanel] = useState(null); // 'link' | null
  const [urlInput, setUrlInput] = useState('');
  const [toolError, setToolError] = useState('');
  const [resolvedMediaUrls, setResolvedMediaUrls] = useState({});
  const signedToMediaIdRef = React.useRef(new Map());

  const mediaIds = React.useMemo(() => extractVllMediaIds(value), [value]);
  const mediaKey = mediaIds.join(',');

  useEffect(() => {
    let active = true;
    if (mediaIds.length === 0) return () => { active = false; };

    resolveMediaAccessUrls(mediaIds)
      .then((urls) => {
        if (!active || !urls) return;
        for (const [id, entry] of Object.entries(urls)) {
          if (entry?.url) signedToMediaIdRef.current.set(entry.url, id.toLowerCase());
        }
        setResolvedMediaUrls((prev) => ({ ...prev, ...urls }));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [mediaKey]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        link: false,
        underline: false,
      }),
      Underline,
      TextStyle,
      FontSize,
      Color,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          rel: 'noopener noreferrer',
          target: '_blank',
        },
        validate: (href) => isSafeLinkUrl(href),
      }),
      Image.extend({
        addAttributes() {
          return {
            ...this.parent?.(),
            'data-vll-media-id': {
              default: null,
              parseHTML: (element) => element.getAttribute('data-vll-media-id'),
              renderHTML: (attributes) =>
                attributes['data-vll-media-id']
                  ? { 'data-vll-media-id': attributes['data-vll-media-id'] }
                  : {},
            },
          };
        },
      }).configure({
        allowBase64: false,
      }),
      Youtube.configure({
        nocookie: true,
        controls: true,
      }),
    ],
    content: hydrateHtmlMediaUrls(sanitizeRichText(value), resolvedMediaUrls),
    editable: !disabled,
    editorProps: {
      attributes: {
        ...(id ? { id } : {}),
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': ariaLabel,
        class: 'vll-rte-prosemirror',
        style: `min-height: ${minHeight};`,
        ...(placeholder ? { 'data-placeholder': placeholder } : {}),
      },
    },
    onUpdate: ({ editor: ed }) => {
      const normalized = normalizeHtmlMediaUrls(ed.getHTML(), signedToMediaIdRef.current);
      onChange?.(sanitizeRichText(normalized));
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled);
  }, [editor, disabled]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const sanitizedIncoming = sanitizeRichText(value);
    const hydratedIncoming = hydrateHtmlMediaUrls(sanitizedIncoming, resolvedMediaUrls);
    const currentNormalized = sanitizeRichText(
      normalizeHtmlMediaUrls(editor.getHTML(), signedToMediaIdRef.current),
    );
    const needsHydration = mediaIds.some((id) => Boolean(resolvedMediaUrls[id]?.url)) && hydratedIncoming !== editor.getHTML();
    if (sanitizedIncoming !== currentNormalized || needsHydration) {
      editor.commands.setContent(hydratedIncoming, { emitUpdate: false });
    }
  }, [editor, value, resolvedMediaUrls, mediaIds]);

  if (!editor) return null;

  function openPanel(type) {
    setToolError('');
    setUrlInput(type === 'link' ? editor.getAttributes('link').href || '' : '');
    setToolPanel((prev) => (prev === type ? null : type));
  }

  function applyUrlPanel(e) {
    e?.preventDefault?.();
    setToolError('');
    const trimmed = urlInput.trim();

    if (toolPanel === 'link') {
      if (!trimmed) {
        editor.chain().focus().unsetLink().run();
        setToolPanel(null);
        return;
      }
      if (!isSafeLinkUrl(trimmed)) {
        setToolError('Enter a valid http://, https://, or mailto: URL.');
        return;
      }
      editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run();
      setToolPanel(null);
    }
  }

  return (
    <div className={`vll-rte ${disabled ? 'vll-rte-readonly' : ''}`}>
      {!disabled && (
        <div className="vll-rte-toolbar" role="toolbar" aria-label="Formatting toolbar">
          <button
            type="button"
            className="vll-rte-btn"
            aria-label="Undo"
            disabled={!editor.can().undo()}
            onClick={() => editor.chain().focus().undo().run()}
          >
            Undo
          </button>
          <button
            type="button"
            className="vll-rte-btn"
            aria-label="Redo"
            disabled={!editor.can().redo()}
            onClick={() => editor.chain().focus().redo().run()}
          >
            Redo
          </button>

          <span className="vll-rte-sep" aria-hidden="true" />

          <button
            type="button"
            className={`vll-rte-btn ${editor.isActive('bold') ? 'is-active' : ''}`}
            aria-label="Bold"
            aria-pressed={editor.isActive('bold')}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <strong>B</strong>
          </button>
          <button
            type="button"
            className={`vll-rte-btn ${editor.isActive('italic') ? 'is-active' : ''}`}
            aria-label="Italic"
            aria-pressed={editor.isActive('italic')}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <em>I</em>
          </button>
          <button
            type="button"
            className={`vll-rte-btn ${editor.isActive('underline') ? 'is-active' : ''}`}
            aria-label="Underline"
            aria-pressed={editor.isActive('underline')}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            <u>U</u>
          </button>
          <button
            type="button"
            className={`vll-rte-btn ${editor.isActive('strike') ? 'is-active' : ''}`}
            aria-label="Strikethrough"
            aria-pressed={editor.isActive('strike')}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <s>S</s>
          </button>

          <select
            className="vll-rte-select"
            aria-label="Font size"
            value={editor.getAttributes('textStyle').fontSize || ''}
            onChange={(e) => {
              const size = e.target.value;
              if (!size) editor.chain().focus().unsetFontSize().run();
              else editor.chain().focus().setFontSize(size).run();
            }}
          >
            <option value="">Size</option>
            {FONT_SIZES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <label className="vll-rte-color" title="Text color">
            <span>A</span>
            <input
              type="color"
              aria-label="Text color"
              value={editor.getAttributes('textStyle').color || '#1b2b48'}
              onChange={(e) => editor.chain().focus().setColor(e.target.value).run()}
            />
          </label>
          <label className="vll-rte-color" title="Highlight color">
            <span>HL</span>
            <input
              type="color"
              aria-label="Highlight color"
              value={editor.getAttributes('highlight').color || '#fef08a'}
              onChange={(e) => editor.chain().focus().toggleHighlight({ color: e.target.value }).run()}
            />
          </label>

          <span className="vll-rte-sep" aria-hidden="true" />

          <button
            type="button"
            className={`vll-rte-btn ${editor.isActive('bulletList') ? 'is-active' : ''}`}
            aria-label="Bulleted list"
            aria-pressed={editor.isActive('bulletList')}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            • List
          </button>
          <button
            type="button"
            className={`vll-rte-btn ${editor.isActive('orderedList') ? 'is-active' : ''}`}
            aria-label="Numbered list"
            aria-pressed={editor.isActive('orderedList')}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            1. List
          </button>

          <button
            type="button"
            className={`vll-rte-btn ${editor.isActive({ textAlign: 'left' }) ? 'is-active' : ''}`}
            aria-label="Align left"
            aria-pressed={editor.isActive({ textAlign: 'left' })}
            onClick={() => editor.chain().focus().setTextAlign('left').run()}
          >
            Left
          </button>
          <button
            type="button"
            className={`vll-rte-btn ${editor.isActive({ textAlign: 'center' }) ? 'is-active' : ''}`}
            aria-label="Align center"
            aria-pressed={editor.isActive({ textAlign: 'center' })}
            onClick={() => editor.chain().focus().setTextAlign('center').run()}
          >
            Center
          </button>
          <button
            type="button"
            className={`vll-rte-btn ${editor.isActive({ textAlign: 'right' }) ? 'is-active' : ''}`}
            aria-label="Align right"
            aria-pressed={editor.isActive({ textAlign: 'right' })}
            onClick={() => editor.chain().focus().setTextAlign('right').run()}
          >
            Right
          </button>

          <span className="vll-rte-sep" aria-hidden="true" />

          <button
            type="button"
            className="vll-rte-btn"
            aria-label="Insert table"
            onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          >
            Table
          </button>
          {editor.isActive('table') && (
            <>
              <button
                type="button"
                className="vll-rte-btn"
                aria-label="Add row"
                onClick={() => editor.chain().focus().addRowAfter().run()}
              >
                +Row
              </button>
              <button
                type="button"
                className="vll-rte-btn"
                aria-label="Delete row"
                onClick={() => editor.chain().focus().deleteRow().run()}
              >
                -Row
              </button>
              <button
                type="button"
                className="vll-rte-btn"
                aria-label="Add column"
                onClick={() => editor.chain().focus().addColumnAfter().run()}
              >
                +Col
              </button>
              <button
                type="button"
                className="vll-rte-btn"
                aria-label="Delete column"
                onClick={() => editor.chain().focus().deleteColumn().run()}
              >
                -Col
              </button>
              <button
                type="button"
                className="vll-rte-btn"
                aria-label="Delete table"
                onClick={() => editor.chain().focus().deleteTable().run()}
              >
                Del Table
              </button>
            </>
          )}

          <button
            type="button"
            className={`vll-rte-btn ${editor.isActive('link') ? 'is-active' : ''}`}
            aria-label="Insert hyperlink"
            aria-pressed={editor.isActive('link')}
            onClick={() => openPanel('link')}
          >
            Link
          </button>
          <button
            type="button"
            className="vll-rte-btn"
            aria-label="Clear formatting"
            onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
          >
            Clear
          </button>
        </div>
      )}

      {!disabled && toolPanel && (
        <div className="vll-rte-url-panel">
          <input
            type="url"
            className="vll-input"
            aria-label="link URL"
            placeholder="https://example.com or mailto:user@example.com"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyUrlPanel(e);
              }
            }}
          />
          <button type="button" className="vll-btn vll-btn-primary vll-btn-sm" onClick={applyUrlPanel}>
            Apply
          </button>
          <button
            type="button"
            className="vll-btn vll-btn-secondary vll-btn-sm"
            onClick={() => {
              setToolError('');
              setToolPanel(null);
            }}
          >
            Cancel
          </button>
          {toolError && <div className="vll-hint" style={{ color: 'var(--color-error-text)', width: '100%' }}>{toolError}</div>}
        </div>
      )}

      <EditorContent editor={editor} className="vll-rte-content" />
    </div>
  );
}
