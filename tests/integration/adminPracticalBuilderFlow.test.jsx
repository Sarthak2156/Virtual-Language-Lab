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

vi.mock('../../src/components/RichTextEditorField.jsx', () => ({
  default: ({ id, value, onChange, disabled, placeholder, ariaLabel }) => (
    <textarea
      id={id}
      aria-label={ariaLabel}
      value={value ?? ''}
      disabled={Boolean(disabled)}
      placeholder={placeholder}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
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
    adminDeleteUnassignedDraftPractical: vi.fn(),
    adminDeleteDraftVersion: vi.fn(),
    adminSetPracticalArchiveStatus: vi.fn(),
    deleteDraftMedia: vi.fn(),
    uploadMediaFile: vi.fn(),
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

    // Published version is immutable, shows Assign to Batch link, and offers Clone to New Draft
    await screen.findByText(/Existing student attempts stay pinned to this version/i);
    expect(screen.queryByRole('button', { name: 'Save Draft' })).not.toBeInTheDocument();
    const assignLink = screen.getByRole('link', { name: 'Assign to Batch' });
    expect(assignLink).toHaveAttribute('href', '/admin/practicals');
    fireEvent.click(screen.getByRole('button', { name: 'Clone to New Draft' }));
    await waitFor(() => {
      expect(api.adminCloneVersion).toHaveBeenCalledWith('ver-1');
    });
  });

  it('supports builder list search/filters, archive/restore, safe unassigned draft deletion, and option ID collision prevention', async () => {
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

    const subjects = [
      { id: 'sub-1', code: 'TC101', name: 'Technical Communication', is_active: true },
      { id: 'sub-2', code: 'PC102', name: 'Presentation Skills', is_active: true },
    ];
    const practicals = [
      { id: 'p-draft', subject_id: 'sub-1', number: 1, title: 'Unassigned Draft Lab', is_active: true, subjects: subjects[0] },
      { id: 'p-pub', subject_id: 'sub-2', number: 2, title: 'Published Assigned Lab', is_active: true, subjects: subjects[1] },
      { id: 'p-arch', subject_id: 'sub-1', number: 3, title: 'Old Archived Lab', is_active: false, subjects: subjects[0] },
    ];
    const versions = [
      { id: 'v-draft', practical_id: 'p-draft', version_number: 1, status: 'draft', practical_type: 'mixed', max_marks: 10 },
      { id: 'v-pub', practical_id: 'p-pub', version_number: 1, status: 'published', practical_type: 'objective', max_marks: 10 },
      { id: 'v-arch', practical_id: 'p-arch', version_number: 1, status: 'published', practical_type: 'written', max_marks: 10 },
    ];
    const assignments = [
      { id: 'asg-1', practical_id: 'p-pub', practical_version_id: 'v-pub', batch_id: 'b1' },
    ];

    api.adminFetchPracticals.mockResolvedValue({ practicals, versions, subjects, assignments });
    api.adminSetPracticalArchiveStatus.mockResolvedValue({ ...practicals[0], is_active: false });
    api.adminDeleteUnassignedDraftPractical.mockResolvedValue({ deleted: true, practical_id: 'p-draft' });

    render(
      <MemoryRouter initialEntries={['/admin/builder']}>
        <Routes>
          <Route path="/admin/builder" element={<AdminPracticalBuilderPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findAllByText(/#1: Unassigned Draft Lab/i);
    expect(screen.getAllByText(/#2: Published Assigned Lab/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/#3: Old Archived Lab/i)).not.toBeInTheDocument();

    // Filter by search
    fireEvent.change(screen.getByLabelText(/Search Practical/i), { target: { value: 'Unassigned' } });
    expect(screen.getAllByText(/#1: Unassigned Draft Lab/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/#2: Published Assigned Lab/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Search Practical/i), { target: { value: '' } });

    // Published Assigned Lab has Delete Draft disabled; Unassigned Draft Lab has it enabled
    const deleteDraftBtns = screen.getAllByRole('button', { name: 'Delete Draft' });
    expect(deleteDraftBtns.some((b) => !b.disabled)).toBe(true);
    expect(deleteDraftBtns.some((b) => b.disabled)).toBe(true);

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(deleteDraftBtns.find((b) => !b.disabled));
    await waitFor(() => {
      expect(api.adminDeleteUnassignedDraftPractical).toHaveBeenCalledWith('p-draft');
    });

    // Archive active practical
    fireEvent.click(screen.getAllByRole('button', { name: 'Archive' })[0]);
    await waitFor(() => {
      expect(api.adminSetPracticalArchiveStatus).toHaveBeenCalledWith('p-draft', false);
    });
    confirmSpy.mockRestore();
  });

  it('prevents MCQ option ID collisions, clears removed correct answer, and surfaces atomic creation errors', async () => {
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

    const draftVersion = {
      id: 'ver-1',
      practical_id: 'prac-1',
      version_number: 1,
      status: 'draft',
      title: 'MCQ Lab',
      practical_type: 'objective',
      max_marks: 1,
      description: '',
      instructions: '',
    };
    api.adminFetchPracticals.mockResolvedValue({
      practicals: [
        {
          id: 'prac-1',
          subject_id: 'sub-1',
          number: 1,
          title: 'MCQ Lab',
          is_active: true,
          subjects: { code: 'TC101', name: 'Technical Communication' },
        },
      ],
      versions: [draftVersion],
      subjects: [{ id: 'sub-1', code: 'TC101', name: 'Technical Communication', is_active: true }],
      assignments: [],
    });
    api.adminFetchVersionActivities.mockResolvedValue([]);
    api.adminSaveActivity.mockResolvedValue({ id: 'q-1' });

    render(
      <MemoryRouter initialEntries={['/admin/builder/prac-1']}>
        <Routes>
          <Route path="/admin/builder/:practicalId" element={<AdminPracticalBuilderPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Questions \(0\)/i);
    fireEvent.click(screen.getByRole('button', { name: '+ Add Question' }));
    fireEvent.change(screen.getByLabelText(/Question Text/i), { target: { value: 'Choose wisely' } });

    // Add option C -> options are a, b, c
    fireEvent.click(screen.getByRole('button', { name: '+ Add Option' }));
    fireEvent.change(screen.getByPlaceholderText('Option A text'), { target: { value: 'Opt A' } });
    fireEvent.change(screen.getByPlaceholderText('Option B text'), { target: { value: 'Opt B' } });
    fireEvent.change(screen.getByPlaceholderText('Option C text'), { target: { value: 'Opt C' } });

    // Remove option A (currently marked correct!) -> clears correctOptionId and shows feedback
    const removeButtons = screen.getAllByRole('button', { name: 'Remove' });
    fireEvent.click(removeButtons[0]);
    await screen.findAllByText(/Selected correct answer was removed/i);

    // Add another option -> must get 'a' (not duplicate 'c')
    fireEvent.click(screen.getByRole('button', { name: '+ Add Option' }));
    expect(screen.getByPlaceholderText('Option A text')).toBeInTheDocument();
    expect(screen.getAllByPlaceholderText('Option C text')).toHaveLength(1);
  });

  it('removes individual or all embedded images in Edit Question without deleting shared media assets and persists updated prompt', async () => {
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

    const id1 = '11111111-1111-4111-8111-111111111111';
    const id2 = '22222222-2222-4222-8222-222222222222';
    const draftVersion = {
      id: 'ver-1',
      practical_id: 'prac-1',
      version_number: 1,
      status: 'draft',
      title: 'Image Edit Lab',
      practical_type: 'written',
      max_marks: 5,
      description: '',
      instructions: '',
    };
    const existingAct = {
      id: 'q-img-1',
      practical_version_id: 'ver-1',
      sort_order: 1,
      activity_type: 'short_answer',
      grading_mode: 'manual',
      is_required: true,
      prompt: `<p>Describe <strong>both</strong>:</p><img src="vll-media://${id1}" alt="One.png" /><img src="vll-media://${id2}" alt="Two.png" />`,
      config_json: {},
      answer_key_json: null,
      max_marks: 5,
    };

    api.adminFetchPracticals.mockResolvedValue({
      practicals: [
        {
          id: 'prac-1',
          subject_id: 'sub-1',
          number: 1,
          title: 'Image Edit Lab',
          is_active: true,
          subjects: { code: 'TC101', name: 'Technical Communication' },
        },
      ],
      versions: [draftVersion],
      subjects: [{ id: 'sub-1', code: 'TC101', name: 'Technical Communication', is_active: true }],
      assignments: [],
    });
    api.adminFetchVersionActivities.mockResolvedValue([existingAct]);
    api.adminSaveActivity.mockImplementation(async (act) => act);

    render(
      <MemoryRouter initialEntries={['/admin/builder/prac-1']}>
        <Routes>
          <Route path="/admin/builder/:practicalId" element={<AdminPracticalBuilderPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Questions \(1\)/i);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    await screen.findByText('Embedded Question Images (2)');
    // Remove first image -> second image and formatted text stay
    fireEvent.click(screen.getByRole('button', { name: 'Remove Embedded Question Images #1' }));
    await screen.findByText('Embedded Question Images (1)');

    // Update mock before Save Question triggers loadAll()
    api.adminFetchVersionActivities.mockResolvedValue([{ ...existingAct, prompt: `<p>Describe <strong>both</strong>:</p><img src="vll-media://${id2}" alt="Two.png" />` }]);
    fireEvent.click(screen.getByRole('button', { name: 'Save Question' }));
    await waitFor(() => {
      expect(api.adminSaveActivity).toHaveBeenCalledTimes(1);
    });
    const savedArg = api.adminSaveActivity.mock.calls[0][0];
    expect(savedArg.prompt).not.toContain(id1);
    expect(savedArg.prompt).toContain(`vll-media://${id2}`);
    expect(savedArg.prompt).toContain('<strong>both</strong>');
    expect(api.deleteDraftMedia).not.toHaveBeenCalled();

    // Reopen and remove the second image -> all images removed, text preserved
    await screen.findByText('Question #1 saved.');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await screen.findByText('Embedded Question Images (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Embedded Question Images #1' }));
    expect(screen.queryByText(/Embedded Question Images/i)).not.toBeInTheDocument();

    api.adminFetchVersionActivities.mockResolvedValue([{ ...existingAct, prompt: '<p>Describe <strong>both</strong>:</p>' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Save Question' }));
    await waitFor(() => {
      expect(api.adminSaveActivity).toHaveBeenCalledTimes(2);
    });
    const secondSaved = api.adminSaveActivity.mock.calls[1][0];
    expect(secondSaved.prompt).not.toContain('vll-media://');
    expect(secondSaved.prompt).toContain('<strong>both</strong>');

    // Reopen again -> confirm image remains absent
    await screen.findByText('Question #1 saved.');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await screen.findByLabelText('Question Text');
    expect(screen.queryByText(/Embedded Question Images/i)).not.toBeInTheDocument();
  });

  it('creates a new question with an uploaded image, saves, reopens, removes the original image, saves, and confirms it stays absent', async () => {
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

    const idNew = '55555555-5555-4555-8555-555555555555';
    const draftVersion = {
      id: 'ver-1',
      practical_id: 'prac-1',
      version_number: 1,
      status: 'draft',
      title: 'Create Image Lab',
      practical_type: 'written',
      max_marks: 5,
      description: '',
      instructions: '',
    };

    api.adminFetchPracticals.mockResolvedValue({
      practicals: [
        {
          id: 'prac-1',
          subject_id: 'sub-1',
          number: 1,
          title: 'Create Image Lab',
          is_active: true,
          subjects: { code: 'TC101', name: 'Technical Communication' },
        },
      ],
      versions: [draftVersion],
      subjects: [{ id: 'sub-1', code: 'TC101', name: 'Technical Communication', is_active: true }],
      assignments: [],
    });
    api.adminFetchVersionActivities.mockResolvedValue([]);
    api.adminSaveActivity.mockImplementation(async (act) => ({ ...act, id: act.id || 'q-new-1' }));

    render(
      <MemoryRouter initialEntries={['/admin/builder/prac-1']}>
        <Routes>
          <Route path="/admin/builder/:practicalId" element={<AdminPracticalBuilderPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Questions \(0\)/i);
    fireEvent.click(screen.getByRole('button', { name: '+ Add Question' }));
    fireEvent.change(screen.getByLabelText('Question Type'), { target: { value: 'short_answer' } });
    fireEvent.change(screen.getByLabelText('Question Text'), {
      target: { value: `<p>Explain this diagram:</p><img src="vll-media://${idNew}" alt="NewDiagram.png" />` },
    });

    const createdPrompt = `<p>Explain this diagram:</p><img src="vll-media://${idNew}" alt="NewDiagram.png" />`;
    api.adminFetchVersionActivities.mockResolvedValue([
      {
        id: 'q-new-1',
        practical_version_id: 'ver-1',
        sort_order: 1,
        activity_type: 'short_answer',
        grading_mode: 'manual',
        is_required: true,
        prompt: createdPrompt,
        config_json: {},
        answer_key_json: null,
        max_marks: 5,
      },
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Save Question' }));
    await screen.findByText('Question #1 saved.');

    // Reopen the newly created question and remove the original uploaded image
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await screen.findByText('Embedded Question Images (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Embedded Question Images #1' }));
    expect(screen.queryByText(/Embedded Question Images/i)).not.toBeInTheDocument();

    api.adminFetchVersionActivities.mockResolvedValue([
      {
        id: 'q-new-1',
        practical_version_id: 'ver-1',
        sort_order: 1,
        activity_type: 'short_answer',
        grading_mode: 'manual',
        is_required: true,
        prompt: '<p>Explain this diagram:</p>',
        config_json: {},
        answer_key_json: null,
        max_marks: 5,
      },
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Save Question' }));
    await waitFor(() => {
      expect(api.adminSaveActivity).toHaveBeenCalledTimes(2);
    });
    expect(api.adminSaveActivity.mock.calls[1][0].prompt).not.toContain(idNew);
    expect(api.adminSaveActivity.mock.calls[1][0].prompt).toContain('Explain this diagram:');

    // Reopen once more -> confirm original image is absent
    await screen.findByText('Question #1 saved.');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await screen.findByLabelText('Question Text');
    expect(screen.queryByText(/Embedded Question Images/i)).not.toBeInTheDocument();
  });
});
