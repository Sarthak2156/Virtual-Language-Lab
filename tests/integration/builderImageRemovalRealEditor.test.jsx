import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AdminPracticalBuilderPage from '../../src/features/admin/AdminPracticalBuilderPage.jsx';
import * as api from '../../src/lib/api.js';

const mockUseAuth = vi.fn();

vi.mock('../../src/features/auth/AuthContext.jsx', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../src/lib/api.js', async () => {
  const actual = await vi.importActual('../../src/lib/api.js');
  return {
    ...actual,
    adminFetchPracticals: vi.fn(),
    adminFetchVersionActivities: vi.fn(),
    adminSaveActivity: vi.fn(),
    uploadMediaFile: vi.fn(),
    resolveMediaAccessUrls: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [];
  Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
}
if (typeof Element !== 'undefined' && !Element.prototype.getClientRects) {
  Element.prototype.getClientRects = () => [];
}

describe('Real Unmocked RichTextEditor + AdminPracticalBuilderPage Image Removal', () => {
  it('uploads image in new question, saves, reopens with real RichTextEditor, removes original image, saves, and confirms absent on reopen', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      logout: vi.fn(),
      profile: {
        id: 'adm-1',
        role: 'admin',
        full_name: 'Admin User',
        is_active: true,
        must_change_password: false,
        profile_completed: true,
      },
    });

    const mediaId = '66666666-6666-4666-8666-666666666666';
    const signedUrl1 = 'https://pwripfseoultxxayzzaa.supabase.co/storage/v1/object/sign/vll-media/q1?token=abc123';
    const signedUrl2 = 'https://pwripfseoultxxayzzaa.supabase.co/storage/v1/object/sign/vll-media/q1?token=def456';

    let savedActivities = [
      {
        id: 'q-real-1',
        practical_version_id: 'ver-1',
        sort_order: 1,
        activity_type: 'short_answer',
        grading_mode: 'manual',
        prompt: `<p>Analyze this diagram:</p><img src="vll-media://${mediaId}" alt="original.png" />`,
        instructions: '',
        max_marks: 1,
        is_required: true,
        config_json: {},
        answer_key_json: {},
        rubric_json: [],
      },
    ];
    api.adminFetchPracticals.mockResolvedValue({
      practicals: [
        {
          id: 'prac-1',
          subject_id: 'sub-1',
          number: 1,
          title: 'Real Editor Image Lab',
          is_active: true,
          subjects: { code: 'TC101', name: 'Technical Communication' },
        },
      ],
      versions: [
        {
          id: 'ver-1',
          practical_id: 'prac-1',
          version_number: 1,
          status: 'draft',
          title: 'Real Editor Image Lab',
          practical_type: 'written',
          max_marks: 5,
          description: '',
          instructions: '',
        },
      ],
      subjects: [{ id: 'sub-1', code: 'TC101', name: 'Technical Communication', is_active: true }],
      assignments: [],
    });
    api.adminFetchVersionActivities.mockImplementation(async () => savedActivities);
    api.adminSaveActivity.mockImplementation(async (act) => {
      const stored = { ...act, id: act.id || 'q-real-1' };
      savedActivities = [stored];
      return stored;
    });
    api.uploadMediaFile.mockResolvedValue({
      mediaId,
      mediaKind: 'image',
      verifiedMime: 'image/png',
      uploadStatus: 'verified',
      backupStatus: 'backed_up',
    });
    api.resolveMediaAccessUrls.mockResolvedValue({
      [mediaId]: { url: signedUrl1, mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 },
    });

    const { container } = render(
      <React.StrictMode>
        <MemoryRouter initialEntries={['/admin/builder/prac-1']}>
          <Routes>
            <Route path="/admin/builder/:practicalId" element={<AdminPracticalBuilderPage />} />
          </Routes>
        </MemoryRouter>
      </React.StrictMode>,
    );

    await screen.findByText(/Questions \(1\)/i);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    // Wait for lazy RichTextEditor to mount
    await screen.findAllByRole('toolbar', { name: /Formatting toolbar/i }, { timeout: 15000 });

    // Confirm RichTextEditor toolbar no longer offers image/video insertion, while Attachments section provides media upload
    expect(screen.queryByRole('button', { name: 'Insert image URL' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Embed video' })).not.toBeInTheDocument();
    expect(screen.getByText(/Question Media Attachments \(Optional\)/i)).toBeInTheDocument();
    expect(screen.getByText('+ Image')).toBeInTheDocument();
    expect(screen.getByText('+ Audio')).toBeInTheDocument();
    expect(screen.getByText('+ Video')).toBeInTheDocument();

    await screen.findByText('Embedded Question Images (1)');
    await waitFor(() => {
      const img = container.querySelector('.vll-rte-prosemirror img');
      expect(img).toBeTruthy();
      expect(img.getAttribute('src')).toBe(signedUrl1);
    });

    // Remove the original image
    fireEvent.click(screen.getByRole('button', { name: 'Remove Embedded Question Images #1' }));
    expect(screen.queryByText(/Embedded Question Images/i)).not.toBeInTheDocument();

    await waitFor(() => {
      expect(container.querySelector('.vll-rte-prosemirror img')).toBeNull();
    });

    // Save and reopen -> confirm image is gone
    fireEvent.click(screen.getByRole('button', { name: 'Save Question' }));
    await screen.findByText('Question #1 saved.');
    expect(savedActivities[0].prompt).not.toContain(mediaId);
    expect(savedActivities[0].prompt).not.toContain('<img');

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await screen.findAllByRole('toolbar', { name: /Formatting toolbar/i }, { timeout: 15000 });
    expect(screen.queryByText(/Embedded Question Images/i)).not.toBeInTheDocument();
    expect(container.querySelector('.vll-rte-prosemirror img')).toBeNull();
  }, 25000);
});
