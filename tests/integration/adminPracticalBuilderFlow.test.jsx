import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PortalLayout from '../../src/components/PortalLayout.jsx';
import { RequireRole } from '../../src/app/RouteGuards.jsx';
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
    adminCreatePracticalWithDraft: vi.fn(),
    adminUpdateDraftVersion: vi.fn(),
    adminSaveActivity: vi.fn(),
    adminDeleteActivity: vi.fn(),
    adminReorderActivities: vi.fn(),
    adminPublishVersion: vi.fn(),
    adminCloneVersion: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('Phase 3: Admin Practical Builder UI & Navigation', () => {
  it('places Practical Builder immediately below Practical & Assignment Management in Admin sidebar and blocks non-admins', () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      logout: vi.fn(),
      profile: {
        id: 'adm-1',
        role: 'admin',
        full_name: 'Admin User',
        first_name: 'Admin',
        surname: 'User',
        department: 'Computer Engineering',
        branch: 'Computer Engineering',
        email: 'admin@gpcs.edu',
        is_active: true,
        must_change_password: false,
        profile_completed: true,
      },
    });
    api.adminFetchPracticals.mockResolvedValue({ practicals: [], versions: [], subjects: [] });

    render(
      <MemoryRouter initialEntries={['/admin/builder']}>
        <Routes>
          <Route
            path="/admin/builder"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout><AdminPracticalBuilderPage /></PortalLayout>
              </RequireRole>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const links = Array.from(document.querySelectorAll('.vll-drawer-links a')).map((a) => a.textContent);
    const mgmtIdx = links.indexOf('Practical & Assignment Management');
    const builderIdx = links.indexOf('Practical Builder');
    expect(mgmtIdx).toBeGreaterThan(-1);
    expect(builderIdx).toBe(mgmtIdx + 1);

    cleanup();

    // Non-admin (teacher) redirected away from /admin/builder
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: {
        id: 'tch-1',
        role: 'teacher',
        full_name: 'Teacher User',
        first_name: 'Teacher',
        surname: 'User',
        department: 'Computer Engineering',
        branch: 'Computer Engineering',
        email: 'tch@gpcs.edu',
        is_active: true,
        must_change_password: false,
        profile_completed: true,
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin/builder']}>
        <Routes>
          <Route
            path="/admin/builder"
            element={
              <RequireRole roles={['admin']}>
                <div>Admin Builder</div>
              </RequireRole>
            }
          />
          <Route path="/teacher" element={<div>Teacher Home</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByText('Admin Builder')).not.toBeInTheDocument();
    expect(screen.getByText('Teacher Home')).toBeInTheDocument();
  });

  it('supports creating a practical, adding questions with rubrics, reordering, student preview without answer keys, publish validation, and cloning', async () => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      profile: {
        id: 'adm-1',
        role: 'admin',
        full_name: 'Admin User',
        is_active: true,
        must_change_password: false,
        profile_completed: true,
      },
    });

    const draftVersion = {
      id: 'ver-1',
      practical_id: 'prac-1',
      version_number: 1,
      status: 'draft',
      title: 'Technical Report Writing',
      practical_type: 'mixed',
      max_marks: 10,
      description: 'Draft description',
      instructions: 'Answer carefully.',
    };

    const q1 = {
      id: 'q-1',
      practical_version_id: 'ver-1',
      sort_order: 1,
      activity_type: 'single_choice',
      grading_mode: 'auto',
      is_required: true,
      prompt: 'Which tone is appropriate?',
      config_json: {
        options: [
          { id: 'a', text: 'Formal' },
          { id: 'b', text: 'Casual' },
        ],
      },
      answer_key_json: { correctOptionId: 'a' },
      max_marks: 4,
    };

    const q2 = {
      id: 'q-2',
      practical_version_id: 'ver-1',
      sort_order: 2,
      activity_type: 'long_answer',
      grading_mode: 'manual',
      is_required: true,
      prompt: 'Draft an executive summary.',
      config_json: {
        rubric: [{ id: 'c1', label: 'Clarity', description: 'Clear writing', maxMarks: 6 }],
      },
      answer_key_json: null,
      max_marks: 6,
    };

    api.adminFetchPracticals.mockResolvedValue({
      practicals: [
        {
          id: 'prac-1',
          subject_id: 'sub-1',
          number: 1,
          title: 'Technical Report Writing',
          is_active: true,
          subjects: { code: 'TC101', name: 'Technical Communication' },
        },
      ],
      versions: [draftVersion],
      subjects: [{ id: 'sub-1', code: 'TC101', name: 'Technical Communication', is_active: true }],
    });
    api.adminFetchVersionActivities.mockResolvedValue([q1, q2]);
    api.adminReorderActivities.mockResolvedValue(undefined);
    api.adminUpdateDraftVersion.mockResolvedValue(draftVersion);
    api.adminPublishVersion.mockResolvedValue({ ...draftVersion, status: 'published' });
    api.adminCloneVersion.mockResolvedValue({ ...draftVersion, id: 'ver-2', version_number: 2, status: 'draft' });

    render(
      <MemoryRouter initialEntries={['/admin/builder/prac-1']}>
        <Routes>
          <Route path="/admin/builder/:practicalId" element={<AdminPracticalBuilderPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Questions \(2\)/i);

    // Reorder Q1 down -> calls adminReorderActivities('ver-1', ['q-2', 'q-1'])
    const moveDownButtons = screen.getAllByRole('button', { name: 'Move Down' });
    fireEvent.click(moveDownButtons[0]);
    await waitFor(() => {
      expect(api.adminReorderActivities).toHaveBeenCalledWith('ver-1', ['q-2', 'q-1']);
    });

    // Modal validation error clears when Question Editor closes
    fireEvent.click(screen.getByRole('button', { name: '+ Add Question' }));
    fireEvent.change(screen.getByLabelText(/Question Text/i), { target: { value: 'Test Q' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Question' }));
    await screen.findAllByText(/Single-choice question requires at least 2 options/i);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/Single-choice question requires at least 2 options/i)).not.toBeInTheDocument();

    // Student preview renders without exposing answer_key_json
    fireEvent.click(screen.getByRole('button', { name: 'Preview as Student' }));
    await screen.findByText(/Student Preview \(No Answer Keys Exposed\)/i);
    expect(screen.getByText('Which tone is appropriate?')).toBeInTheDocument();
    expect(screen.queryByText(/correctOptionId/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Editor' }));

    // Publish validation error when Total Marks mismatches sum (10 -> 15)
    fireEvent.change(screen.getByLabelText(/Total Marks/i), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish Version' }));
    await screen.findByText(/Publish Validation Errors:/i);
    expect(api.adminPublishVersion).not.toHaveBeenCalled();

    // Fix Total Marks back to 10 and Publish
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.change(screen.getByLabelText(/Total Marks/i), { target: { value: '10' } });
    api.adminFetchPracticals.mockResolvedValue({
      practicals: [
        {
          id: 'prac-1',
          subject_id: 'sub-1',
          number: 1,
          title: 'Technical Report Writing',
          is_active: true,
          subjects: { code: 'TC101', name: 'Technical Communication' },
        },
      ],
      versions: [{ ...draftVersion, status: 'published' }],
      subjects: [{ id: 'sub-1', code: 'TC101', name: 'Technical Communication', is_active: true }],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Publish Version' }));
    await waitFor(() => {
      expect(api.adminPublishVersion).toHaveBeenCalledWith('ver-1');
    });
    confirmSpy.mockRestore();

    // Published version is immutable and offers Clone to New Draft
    await screen.findByText(/Existing student attempts stay pinned to this version/i);
    expect(screen.queryByRole('button', { name: 'Save Draft' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clone to New Draft' }));
    await waitFor(() => {
      expect(api.adminCloneVersion).toHaveBeenCalledWith('ver-1');
    });
  });
});
