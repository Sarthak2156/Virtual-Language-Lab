import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

const { mockResolveMedia } = vi.hoisted(() => ({
  mockResolveMedia: vi.fn().mockResolvedValue({}),
}));

vi.mock('../../src/lib/api.js', async () => {
  const actual = await vi.importActual('../../src/lib/api.js');
  return {
    ...actual,
    resolveMediaAccessUrls: mockResolveMedia,
  };
});

import RichTextContent from '../../src/components/RichTextContent.jsx';
import RichTextEditor from '../../src/components/RichTextEditor.jsx';
import {
  extractEmbeddedImages,
  extractPlainText,
  isRichTextHtml,
  isSafeHttpsImageUrl,
  isSafeLinkUrl,
  parseApprovedVideoEmbedUrl,
  removeEmbeddedImageAtIndex,
  sanitizeRichText,
} from '../../src/lib/richText.js';
import { validateActivityForPublish } from '../../src/features/practical-engine/activityRegistry.js';
import ActivityRenderer from '../../src/features/practical-engine/ActivityRenderer.jsx';
import ActivityReviewRenderer from '../../src/features/practical-engine/ActivityReviewRenderer.jsx';

describe('Rich-Text Sanitization, Validation & Safe Rendering', () => {
  it('strips scripts, event handlers, javascript URLs, unsafe tags, and unsafe CSS', () => {
    const dirty = [
      '<p onclick="alert(1)" style="color: #1b2b48; position: fixed; background-image: url(https://evil.com/x)">Hello</p>',
      '<script>alert("xss")</script>',
      '<img src="x" onerror="alert(1)" />',
      '<svg onload="alert(1)"></svg>',
      '<a href="javascript:alert(2)">Bad Link</a>',
      '<object data="https://evil.com/a.swf"></object>',
    ].join('');

    const clean = sanitizeRichText(dirty);
    expect(clean).not.toMatch(/<script/i);
    expect(clean).not.toMatch(/onerror|onclick|onload/i);
    expect(clean).not.toMatch(/javascript:/i);
    expect(clean).not.toMatch(/<svg|<object/i);
    expect(clean).not.toMatch(/position:\s*fixed|url\(/i);
    expect(clean).toContain('color: #1b2b48');
    expect(clean).toContain('Hello');
  });

  it('enforces safe external links with rel="noopener noreferrer"', () => {
    const clean = sanitizeRichText('<p><a href="https://example.com/docs">Docs</a> <a href="mailto:lab@gpcs.edu">Email</a></p>');
    expect(clean).toContain('href="https://example.com/docs"');
    expect(clean).toContain('rel="noopener noreferrer"');
    expect(clean).toContain('target="_blank"');
    expect(clean).toContain('href="mailto:lab@gpcs.edu"');
  });

  it('rejects unapproved iframe origins and allows approved YouTube/Vimeo embeds', () => {
    expect(parseApprovedVideoEmbedUrl('https://evil.example.com/embed/123')).toBeNull();
    expect(parseApprovedVideoEmbedUrl('http://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseApprovedVideoEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    );
    expect(parseApprovedVideoEmbedUrl('https://vimeo.com/123456')).toBe(
      'https://player.vimeo.com/video/123456',
    );

    const html = [
      '<iframe src="https://evil.example.com/embed/1"></iframe>',
      '<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"></iframe>',
      '<iframe src="https://player.vimeo.com/video/123456"></iframe>',
    ].join('');
    const clean = sanitizeRichText(html);
    expect(clean).not.toContain('evil.example.com');
    expect(clean).toContain('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(clean).toContain('https://player.vimeo.com/video/123456');
  });

  it('allows only external https:// images and blocks data:/http: image URLs', () => {
    expect(isSafeHttpsImageUrl('https://cdn.example.com/img.png')).toBe(true);
    expect(isSafeHttpsImageUrl('http://cdn.example.com/img.png')).toBe(false);
    expect(isSafeHttpsImageUrl('data:image/png;base64,AAAA')).toBe(false);

    const clean = sanitizeRichText(
      '<img src="https://cdn.example.com/ok.png" alt="ok"><img src="data:image/png;base64,AAAA" alt="bad">',
    );
    expect(clean).toContain('https://cdn.example.com/ok.png');
    expect(clean).not.toContain('data:image/png');
  });

  it('preserves legacy plain-text line breaks and renders sanitized rich HTML', () => {
    const { rerender } = render(<RichTextContent content={'Line 1\nLine 2'} />);
    const plainEl = screen.getByText(/Line 1/);
    expect(plainEl).toHaveStyle({ whiteSpace: 'pre-wrap' });

    rerender(
      <RichTextContent content={'<p><strong>Formatted</strong> item</p><table><tbody><tr><td>Cell A</td></tr></tbody></table>'} />,
    );
    expect(screen.getByText('Formatted').tagName).toBe('STRONG');
    expect(screen.getByText('Cell A').tagName).toBe('TD');
  });

  it('rejects visually empty HTML-only prompts in validateActivityForPublish', () => {
    for (const emptyHtml of ['<p></p>', '<p><br></p>', '<p>&nbsp;</p>', '   <p>  <br/> </p>  ']) {
      expect(extractPlainText(emptyHtml)).toBe('');
      expect(
        validateActivityForPublish({
          sort_order: 1,
          activity_type: 'short_answer',
          grading_mode: 'manual',
          prompt: emptyHtml,
          max_marks: 5,
          config_json: {},
        }),
      ).toMatch(/prompt is required/i);
    }
  });

  it('renders rich text safely in student ActivityRenderer and teacher ActivityReviewRenderer without exposing answer keys', () => {
    const activity = {
      id: 'act-1',
      sort_order: 1,
      activity_type: 'single_choice',
      grading_mode: 'auto',
      is_required: true,
      max_marks: 2,
      prompt: '<p>Read <strong>carefully</strong><script>alert(1)</script></p>',
      config_json: {
        instructions: '<p><em>Pick one</em></p>',
        options: [
          { id: 'a', text: 'Option A' },
          { id: 'b', text: 'Option B' },
        ],
      },
    };

    const { container } = render(<ActivityRenderer activity={activity} value={{ selectedOptionId: 'a' }} />);
    expect(screen.getByText('carefully').tagName).toBe('STRONG');
    expect(screen.getByText('Pick one').tagName).toBe('EM');
    expect(container.innerHTML).not.toMatch(/<script/i);
    expect(container.innerHTML).not.toMatch(/correctOptionId/i);

    render(
      <ActivityReviewRenderer
        activity={activity}
        responseRow={{ response_json: { selectedOptionId: 'a' }, is_correct: true, auto_marks: 2 }}
      />,
    );
    expect(screen.getAllByText('carefully').length).toBe(2);
  });

  it('mounts RichTextEditor with accessible toolbar in draft mode and hides toolbar in read-only published mode', () => {
    const { rerender } = render(
      <RichTextEditor id="rte-test" value="<p>Draft content</p>" disabled={false} ariaLabel="Draft editor" />,
    );
    expect(screen.getByRole('toolbar', { name: /Formatting toolbar/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bold' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Insert table' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Insert hyperlink' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Insert image URL' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Embed video' })).not.toBeInTheDocument();

    rerender(
      <RichTextEditor id="rte-test" value="<p>Published content</p>" disabled={true} ariaLabel="Published editor" />,
    );
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  });

  it('preserves plain-text angle-bracket placeholders literally without mistaking them for HTML', () => {
    const text = 'Send <filename> to <recipient@college.edu> with <roll number>.';
    expect(isRichTextHtml(text)).toBe(false);
    expect(extractPlainText(text)).toBe(text);

    render(<RichTextContent content={text} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('decodes numeric NBSP entities and rejects whitespace-only HTML prompts', () => {
    for (const emptyHtml of [
      '<p>&#160;</p>',
      '<p>&#0160;</p>',
      '<p>&#xA0;</p>',
      '<p>&#x00A0;</p>',
    ]) {
      expect(extractPlainText(emptyHtml)).toBe('');
      expect(
        validateActivityForPublish({
          sort_order: 1,
          activity_type: 'short_answer',
          grading_mode: 'manual',
          prompt: emptyHtml,
          max_marks: 5,
          config_json: {},
        }),
      ).toMatch(/prompt is required/i);
    }
  });

  it('rejects link and image URLs containing username or password credentials', () => {
    expect(isSafeLinkUrl('https://user:pass@example.com/path')).toBe(false);
    expect(isSafeLinkUrl('https://user@example.com/path')).toBe(false);
    expect(isSafeHttpsImageUrl('https://user:pass@cdn.example.com/img.png')).toBe(false);

    const clean = sanitizeRichText(
      '<p><a href="https://user:pass@example.com">Creds</a><img src="https://user:pass@cdn.example.com/a.png" /></p>',
    );
    expect(clean).not.toContain('user:pass@');
    expect(clean).not.toContain('<img');
  });

  it('allows valid vll-media://<uuid> inline images and resolves them safely in RichTextContent', async () => {
    const mediaId = '11111111-1111-4111-8111-111111111111';
    const html = `<p>Inspect this diagram:</p><img src="vll-media://${mediaId}" alt="Diagram" /><img src="vll-media://not-a-uuid" alt="Bad" />`;
    const clean = sanitizeRichText(html);
    expect(clean).toContain(`vll-media://${mediaId}`);
    expect(clean).not.toContain('vll-media://not-a-uuid');

    mockResolveMedia.mockResolvedValue({
      [mediaId]: { url: 'https://signed.example/diagram.png', mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 },
    });

    render(<RichTextContent content={clean} />);
    await waitFor(() => {
      expect(screen.getByAltText('Diagram')).toHaveAttribute('src', 'https://signed.example/diagram.png');
    });
  });

  it('renders RichTextEditor without nested form elements and resolves vll-media:// to signed URLs in the editor DOM', async () => {
    const mediaId = '33333333-3333-4333-8333-333333333333';
    mockResolveMedia.mockResolvedValue({
      [mediaId]: { url: 'https://signed.example/editor-img.png', mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 },
    });

    const onChange = vi.fn();
    const { container } = render(
      <form onSubmit={(e) => e.preventDefault()}>
        <RichTextEditor
          id="nested-check"
          value={`<p>Look:</p><img src="vll-media://${mediaId}" alt="EditorDiagram" />`}
          onChange={onChange}
        />
      </form>,
    );

    // Clicking Link button opens URL panel without creating a nested <form>
    fireEvent.click(screen.getByRole('button', { name: 'Insert hyperlink' }));
    expect(container.querySelectorAll('form').length).toBe(1);

    // Legacy vll-media:// content still renders the resolved HTTPS signed URL, never vll-media://
    await waitFor(() => {
      const img = container.querySelector('.vll-rte-prosemirror img');
      expect(img).toBeTruthy();
      expect(img.getAttribute('src')).toBe('https://signed.example/editor-img.png');
    });
  });

  it('hydrates legacy vll-media://<uuid> content on mount, unmounts on close, and re-hydrates image on reopen', async () => {
    const mediaId = '44444444-4444-4444-8444-444444444444';
    mockResolveMedia.mockResolvedValue({
      [mediaId]: { url: 'https://signed.example/first-open.png', mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 },
    });

    const persistedValue = `<p>Initial text</p><img src="vll-media://${mediaId}" alt="diagram.png" />`;

    const { container, unmount } = render(
      <RichTextEditor
        id="reopen-test"
        value={persistedValue}
        onChange={vi.fn()}
      />,
    );

    await waitFor(() => {
      const img = container.querySelector('.vll-rte-prosemirror img');
      expect(img).toBeTruthy();
      expect(img.getAttribute('src')).toBe('https://signed.example/first-open.png');
    });

    // Simulate Close modal (unmount)
    unmount();

    // Simulate Reopen with fresh signed URL from media-access
    mockResolveMedia.mockResolvedValue({
      [mediaId]: { url: 'https://signed.example/reopened.png', mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 },
    });

    const reopened = render(
      <React.StrictMode>
        <RichTextEditor
          id="reopen-test"
          value={persistedValue}
          onChange={vi.fn()}
        />
      </React.StrictMode>,
    );

    await waitFor(() => {
      const img = reopened.container.querySelector('.vll-rte-prosemirror img');
      expect(img).toBeTruthy();
      expect(img.getAttribute('src')).toBe('https://signed.example/reopened.png');
    });
  });

  it('extracts and removes individual embedded images while preserving formatting and remaining images', () => {
    const id1 = '11111111-1111-4111-8111-111111111111';
    const id2 = '22222222-2222-4222-8222-222222222222';
    const html = `<p>Read <strong>carefully</strong>:</p><img src="vll-media://${id1}" alt="First.png" /><p>Compare with:</p><img src="vll-media://${id2}" alt="Second.png" />`;

    const extracted = extractEmbeddedImages(html);
    expect(extracted).toHaveLength(2);
    expect(extracted[0].mediaId).toBe(id1);
    expect(extracted[1].mediaId).toBe(id2);

    // Remove first image only
    const afterOne = removeEmbeddedImageAtIndex(html, 0);
    expect(afterOne).not.toContain(id1);
    expect(afterOne).toContain(id2);
    expect(afterOne).toContain('<strong>carefully</strong>');
    expect(afterOne).toContain('Compare with:');

    // Remove remaining image
    const afterAll = removeEmbeddedImageAtIndex(afterOne, 0);
    expect(extractEmbeddedImages(afterAll)).toEqual([]);
    expect(afterAll).toContain('<strong>carefully</strong>');
    expect(afterAll).toContain('Compare with:');
  });
});
