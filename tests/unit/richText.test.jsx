import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import RichTextContent from '../../src/components/RichTextContent.jsx';
import RichTextEditor from '../../src/components/RichTextEditor.jsx';
import {
  extractPlainText,
  isRichTextHtml,
  isSafeHttpsImageUrl,
  isSafeLinkUrl,
  parseApprovedVideoEmbedUrl,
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
    expect(screen.getByRole('button', { name: 'Embed video' })).toBeInTheDocument();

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
});
