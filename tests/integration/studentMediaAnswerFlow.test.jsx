import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PortalLayout from '../../src/components/PortalLayout.jsx';
import StudentPracticalRunnerPage from '../../src/features/student/StudentPracticalRunnerPage.jsx';
import ActivityRenderer from '../../src/features/practical-engine/ActivityRenderer.jsx';
import ActivityReviewRenderer from '../../src/features/practical-engine/ActivityReviewRenderer.jsx';
import MediaAttachmentsViewer from '../../src/components/MediaAttachmentsViewer.jsx';
import TeacherReviewPage from '../../src/features/teacher/TeacherReviewPage.jsx';
import * as api from '../../src/lib/api.js';

vi.mock('../../src/features/auth/AuthContext.jsx', () => ({
  useAuth: () => ({
    profile: {
      id: 'stu-1',
      role: 'student',
      full_name: 'Aarav Patil',
      first_name: 'Aarav',
      surname: 'Patil',
      enrollment_number: '246009',
      branch: 'CO',
      is_active: true,
      profile_completed: true,
    },
    logout: vi.fn(),
  }),
}));

vi.mock('../../src/lib/api.js', async () => {
  const actual = await vi.importActual('../../src/lib/api.js');
  return {
    ...actual,
    studentFetchPracticalWorkspace: vi.fn(),
    studentSaveResponse: vi.fn(),
    studentSubmitAttempt: vi.fn(),
    fetchNotifications: vi.fn(),
    uploadMediaFile: vi.fn(),
    resolveMediaAccessUrls: vi.fn(),
    deleteStudentResponseMedia: vi.fn(),
    teacherFetchAttemptReview: vi.fn(),
    teacherSaveEvaluation: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const mediaActivitiesFixture = [
  {
    id: 'act-img',
    sort_order: 1,
    activity_type: 'image_upload',
    grading_mode: 'manual',
    is_required: true,
    prompt: 'Upload a photo of your handwritten notes.',
    config_json: { mediaKind: 'image', maxSizeMb: 5 },
    max_marks: 5,
  },
  {
    id: 'act-aud',
    sort_order: 2,
    activity_type: 'audio_upload',
    grading_mode: 'manual',
    is_required: false,
    prompt: 'Upload your pronunciation recording.',
    config_json: { mediaKind: 'audio', maxSizeMb: 20 },
    max_marks: 5,
  },
  {
    id: 'act-vid',
    sort_order: 3,
    activity_type: 'video_upload',
    grading_mode: 'manual',
    is_required: false,
    prompt: 'Upload your presentation video.',
    config_json: { mediaKind: 'video', maxSizeMb: 50 },
    max_marks: 5,
  },
];

function buildWorkspace(overrides = {}) {
  return {
    assignment: {
      id: 'pa-media-1',
      is_open: true,
      due_at: null,
      practicals: { number: 3, title: 'Oral & Visual Communication' },
      subjects: { code: 'PC201', name: 'Communication Lab' },
      practical_versions: {
        version_number: 1,
        practical_type: 'written',
        max_marks: 15,
        description: 'Media submission practical.',
        instructions: 'Upload your responses.',
        config_json: {},
      },
    },
    activities: mediaActivitiesFixture,
    attempts: [{ id: 'att-media-1', attempt_number: 1, status: 'in_progress' }],
    activeAttempt: { id: 'att-media-1', attempt_number: 1, status: 'in_progress' },
    responses: [],
    evaluation: null,
    rubricScores: [],
    hasResubmissionPermission: false,
    ...overrides,
  };
}

describe('Phase 3B.2 Step 2: Student Media Answer Upload UI', () => {
  it('renders image, audio, and video file inputs, enforces required upload, and saves + previews uploaded media', async () => {
    const imgId = '11111111-1111-4111-8111-111111111111';
    const audId = '22222222-2222-4222-8222-222222222222';
    const vidId = '33333333-3333-4333-8333-333333333333';

    api.studentFetchPracticalWorkspace.mockResolvedValue(buildWorkspace());
    api.studentSaveResponse.mockResolvedValue({});
    api.studentSubmitAttempt.mockResolvedValue({ id: 'att-media-1', status: 'submitted' });
    api.resolveMediaAccessUrls.mockImplementation(async (ids) => {
      const out = {};
      for (const id of ids) {
        if (id === imgId) out[id] = { url: 'https://signed.example/note.png', mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 };
        if (id === audId) out[id] = { url: 'https://signed.example/speech.mp3', mediaKind: 'audio', mimeType: 'audio/mpeg', expiresIn: 300 };
        if (id === vidId) out[id] = { url: 'https://signed.example/talk.mp4', mediaKind: 'video', mimeType: 'video/mp4', expiresIn: 900 };
      }
      return out;
    });

    const { container } = render(
      <MemoryRouter initialEntries={['/student/practicals/pa-media-1']}>
        <Routes>
          <Route path="/student/practicals/:assignmentId" element={<StudentPracticalRunnerPage />} />
          <Route path="/student/practicals/:assignmentId/status" element={<div>Status Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Upload a photo of your handwritten notes/i);

    const imgInput = container.querySelector('#media-act-img');
    const audInput = container.querySelector('#media-act-aud');
    const vidInput = container.querySelector('#media-act-vid');
    expect(imgInput).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');
    expect(audInput).toHaveAttribute('accept', 'audio/mpeg,audio/mp4,audio/wav,audio/webm,audio/ogg');
    expect(vidInput).toHaveAttribute('accept', 'video/mp4,video/webm');

    // Required check blocks submit when image_upload is empty
    fireEvent.click(screen.getByRole('button', { name: 'Submit Practical' }));
    expect(screen.getByText('Please complete Question 1 before submitting.')).toBeInTheDocument();
    expect(container.querySelector('[data-activity-id="act-img"]')).toHaveClass('vll-question-card-error');
    expect(api.studentSubmitAttempt).not.toHaveBeenCalled();

    // Upload image
    api.uploadMediaFile.mockResolvedValueOnce({
      mediaId: imgId,
      mediaKind: 'image',
      verifiedMime: 'image/png',
    });
    const imgFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'notes.png', { type: 'image/png' });
    fireEvent.change(imgInput, { target: { files: [imgFile] } });

    await waitFor(() => {
      expect(api.uploadMediaFile).toHaveBeenCalledWith({
        file: imgFile,
        scope: 'student_response',
        mediaKind: 'image',
        attemptId: 'att-media-1',
        activityId: 'act-img',
      });
      expect(api.studentSaveResponse).toHaveBeenCalledWith({
        attemptId: 'att-media-1',
        activityId: 'act-img',
        responseJson: {
          fileId: imgId,
          mediaId: imgId,
          mediaKind: 'image',
          mimeType: 'image/png',
          fileName: 'notes.png',
          fileSize: 4,
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByAltText('notes.png')).toHaveAttribute('src', 'https://signed.example/note.png');
    });

    // Upload audio & video
    api.uploadMediaFile.mockResolvedValueOnce({ mediaId: audId, mediaKind: 'audio', verifiedMime: 'audio/mpeg' });
    fireEvent.change(audInput, { target: { files: [new File(['aud'], 'speech.mp3', { type: 'audio/mpeg' })] } });
    await waitFor(() => {
      expect(container.querySelector('audio')?.getAttribute('src')).toBe('https://signed.example/speech.mp3');
    });

    api.uploadMediaFile.mockResolvedValueOnce({ mediaId: vidId, mediaKind: 'video', verifiedMime: 'video/mp4' });
    fireEvent.change(vidInput, { target: { files: [new File(['vid'], 'talk.mp4', { type: 'video/mp4' })] } });
    await waitFor(() => {
      expect(container.querySelector('video')?.getAttribute('src')).toBe('https://signed.example/talk.mp4');
    });

    // Submit now succeeds
    fireEvent.click(screen.getByRole('button', { name: 'Submit Practical' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm & Submit' }));
    await screen.findByText('Status Page');
    expect(api.studentSubmitAttempt).toHaveBeenCalledWith('att-media-1');
  });

  it('handles upload failure safely, replaces only after save, and deletes on remove', async () => {
    const oldId = '44444444-4444-4444-8444-444444444444';
    const newId = '55555555-5555-4555-8555-555555555555';

    api.studentFetchPracticalWorkspace.mockResolvedValue(
      buildWorkspace({
        activities: [mediaActivitiesFixture[0]],
        responses: [
          {
            activity_id: 'act-img',
            response_json: {
              fileId: oldId,
              mediaId: oldId,
              mediaKind: 'image',
              mimeType: 'image/png',
              fileName: 'first.png',
            },
          },
        ],
      }),
    );
    api.resolveMediaAccessUrls.mockImplementation(async (ids) => {
      const out = {};
      for (const id of ids) {
        if (id === oldId) out[id] = { url: 'https://signed.example/first.png', mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 };
        if (id === newId) out[id] = { url: 'https://signed.example/second.png', mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 };
      }
      return out;
    });
    api.studentSaveResponse.mockResolvedValue({});
    api.deleteStudentResponseMedia.mockResolvedValue({ deleted: true });

    const { container } = render(
      <MemoryRouter initialEntries={['/student/practicals/pa-media-1']}>
        <Routes>
          <Route path="/student/practicals/:assignmentId" element={<StudentPracticalRunnerPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByAltText('first.png')).toHaveAttribute('src', 'https://signed.example/first.png');
    });

    // Failed replacement upload must NOT save or delete the existing answer
    api.uploadMediaFile.mockRejectedValueOnce(new Error('File exceeds 5 MB limit.'));
    fireEvent.change(container.querySelector('#media-act-img'), {
      target: { files: [new File(['bad'], 'huge.png', { type: 'image/png' })] },
    });

    await screen.findByText('File exceeds 5 MB limit.');
    expect(api.studentSaveResponse).not.toHaveBeenCalled();
    expect(api.deleteStudentResponseMedia).not.toHaveBeenCalled();
    expect(screen.getByAltText('first.png')).toHaveAttribute('src', 'https://signed.example/first.png');

    // Successful replacement saves new fileId and then deletes oldId
    api.uploadMediaFile.mockResolvedValueOnce({ mediaId: newId, mediaKind: 'image', verifiedMime: 'image/png' });
    fireEvent.change(container.querySelector('#media-act-img'), {
      target: { files: [new File(['ok'], 'second.png', { type: 'image/png' })] },
    });

    await waitFor(() => {
      expect(api.studentSaveResponse).toHaveBeenCalledWith({
        attemptId: 'att-media-1',
        activityId: 'act-img',
        responseJson: {
          fileId: newId,
          mediaId: newId,
          mediaKind: 'image',
          mimeType: 'image/png',
          fileName: 'second.png',
          fileSize: 2,
        },
      });
      expect(api.deleteStudentResponseMedia).toHaveBeenCalledWith({ mediaId: oldId });
      expect(screen.getByAltText('second.png')).toHaveAttribute('src', 'https://signed.example/second.png');
    });

    // Remove clears response and deletes newId
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(api.studentSaveResponse).toHaveBeenLastCalledWith({
        attemptId: 'att-media-1',
        activityId: 'act-img',
        responseJson: {
          fileId: '',
          mediaId: '',
          mediaKind: 'image',
          fileName: '',
          mimeType: '',
        },
      });
      expect(api.deleteStudentResponseMedia).toHaveBeenCalledWith({ mediaId: newId });
      expect(screen.queryByAltText('second.png')).not.toBeInTheDocument();
    });
  });

  it('disables upload, replace, and remove controls when attempt is locked/disabled', async () => {
    const imgId = '66666666-6666-4666-8666-666666666666';
    api.resolveMediaAccessUrls.mockResolvedValue({
      [imgId]: { url: 'https://signed.example/locked.png', mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 },
    });

    const { container } = render(
      <ActivityRenderer
        activity={mediaActivitiesFixture[0]}
        attemptId="att-locked"
        disabled={true}
        value={{ fileId: imgId, mediaId: imgId, mediaKind: 'image', fileName: 'locked.png', mimeType: 'image/png' }}
        onChange={vi.fn()}
      />,
    );

    expect(container.querySelector('#media-act-img')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByAltText('locked.png')).toHaveAttribute('src', 'https://signed.example/locked.png');
    });
  });

  it('blocks Submit Practical while an optional media upload is in progress and restores it on failure', async () => {
    api.studentFetchPracticalWorkspace.mockResolvedValue(
      buildWorkspace({
        activities: [mediaActivitiesFixture[1]], // optional audio_upload
        responses: [],
      }),
    );

    let rejectUpload;
    api.uploadMediaFile.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectUpload = reject;
        }),
    );

    const { container } = render(
      <MemoryRouter initialEntries={['/student/practicals/pa-media-1']}>
        <Routes>
          <Route path="/student/practicals/:assignmentId" element={<StudentPracticalRunnerPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Upload your pronunciation recording/i);
    const submitBtn = screen.getByRole('button', { name: 'Submit Practical' });
    const draftBtn = screen.getByRole('button', { name: 'Save Draft' });
    expect(submitBtn).not.toBeDisabled();

    fireEvent.change(container.querySelector('#media-act-aud'), {
      target: { files: [new File(['aud'], 'voice.mp3', { type: 'audio/mpeg' })] },
    });

    await waitFor(() => {
      expect(submitBtn).toBeDisabled();
      expect(draftBtn).toBeDisabled();
      expect(screen.getByText(/Media upload in progress/i)).toBeInTheDocument();
    });

    rejectUpload(new Error('Network timeout'));

    await screen.findByText('Network timeout');
    await waitFor(() => {
      expect(submitBtn).not.toBeDisabled();
      expect(draftBtn).not.toBeDisabled();
      expect(screen.queryByText(/Media upload in progress/i)).not.toBeInTheDocument();
    });
  });

  it('MediaAttachmentsViewer shows actionable session-expired message on auth failure and generic message otherwise', async () => {
    const id1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const id2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

    api.resolveMediaAccessUrls.mockRejectedValueOnce(
      new Error('Your session has expired. Please sign out and sign in again.'),
    );
    const { rerender } = render(
      <MediaAttachmentsViewer attachments={[{ mediaId: id1, kind: 'image' }]} />,
    );
    await screen.findByText('Your session has expired. Please sign out and sign in again.');

    api.resolveMediaAccessUrls.mockRejectedValueOnce(new Error('Storage service unavailable'));
    rerender(<MediaAttachmentsViewer attachments={[{ mediaId: id2, kind: 'image' }]} />);
    await screen.findByText('Unable to load one or more media attachments.');
  });
});

describe('Phase 3B.2 Step 3: Teacher Media Answer Review', () => {
  it('renders image, audio, and video student responses using resolved signed URLs', async () => {
    const imgId = '77777777-7777-4777-8777-777777777777';
    const audId = '88888888-8888-4888-8888-888888888888';
    const vidId = '99999999-9999-4999-8999-999999999999';

    api.resolveMediaAccessUrls.mockImplementation(async (ids) => {
      const out = {};
      for (const id of ids) {
        if (id === imgId) out[id] = { url: 'https://signed.example/review-img.png', mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 };
        if (id === audId) out[id] = { url: 'https://signed.example/review-aud.mp3', mediaKind: 'audio', mimeType: 'audio/mpeg', expiresIn: 300 };
        if (id === vidId) out[id] = { url: 'https://signed.example/review-vid.mp4', mediaKind: 'video', mimeType: 'video/mp4', expiresIn: 900 };
      }
      return out;
    });

    const { container } = render(
      <div>
        <ActivityReviewRenderer
          activity={mediaActivitiesFixture[0]}
          responseRow={{ response_json: { fileId: imgId, mediaId: imgId, mediaKind: 'image', fileName: 'diagram.png', mimeType: 'image/png' } }}
        />
        <ActivityReviewRenderer
          activity={mediaActivitiesFixture[1]}
          responseRow={{ response_json: { fileId: audId, mediaId: audId, mediaKind: 'audio', fileName: 'voice.mp3', mimeType: 'audio/mpeg' } }}
        />
        <ActivityReviewRenderer
          activity={mediaActivitiesFixture[2]}
          responseRow={{ response_json: { fileId: vidId, mediaId: vidId, mediaKind: 'video', fileName: 'demo.mp4', mimeType: 'video/mp4' } }}
        />
      </div>,
    );

    expect(screen.getByText('diagram.png (image/png)')).toBeInTheDocument();
    expect(screen.getByText('voice.mp3 (audio/mpeg)')).toBeInTheDocument();
    expect(screen.getByText('demo.mp4 (video/mp4)')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByAltText('diagram.png')).toHaveAttribute('src', 'https://signed.example/review-img.png');
      expect(container.querySelector('audio')).toHaveAttribute('src', 'https://signed.example/review-aud.mp3');
      const video = container.querySelector('video');
      expect(video).toHaveAttribute('src', 'https://signed.example/review-vid.mp4');
      expect(video).toHaveAttribute('playsinline');
    });
  });

  it('handles missing, inaccessible, or failed media resolution gracefully without breaking review', async () => {
    const missingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const errorId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    api.resolveMediaAccessUrls
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('Network failure'));

    render(
      <div>
        <ActivityReviewRenderer
          activity={mediaActivitiesFixture[0]}
          responseRow={{ response_json: { fileId: '', mediaId: '' } }}
        />
        <ActivityReviewRenderer
          activity={mediaActivitiesFixture[1]}
          responseRow={{ response_json: { fileId: missingId, mediaId: missingId, fileName: 'missing.mp3' } }}
        />
        <ActivityReviewRenderer
          activity={mediaActivitiesFixture[2]}
          responseRow={{ response_json: { fileId: errorId, mediaId: errorId, fileName: 'broken.mp4' } }}
        />
      </div>,
    );

    expect(screen.getByText('No media file submitted.')).toBeInTheDocument();
    await screen.findByText('Media file unavailable or not accessible.');
    await screen.findByText('Unable to load student media response.');
  });

  it('supports TeacherReviewPage evaluation of a student media answer', async () => {
    const imgId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    api.teacherFetchAttemptReview.mockResolvedValue({
      attempt: {
        id: 'att-rev-1',
        attempt_number: 1,
        status: 'submitted',
        submitted_at: '2026-12-20T10:00:00Z',
        is_late: false,
        auto_score: 0,
        profiles: { full_name: 'Riya Deshmukh', enrollment_number: '24001' },
        practical_versions: { version_number: 1, max_marks: 5 },
        practical_assignments: {
          practical_id: 'prac-1',
          practicals: { number: 3, title: 'Visual Lab' },
          subjects: { code: 'PC201', name: 'Communication Lab' },
          practical_versions: { version_number: 1, max_marks: 5 },
        },
      },
      activities: [mediaActivitiesFixture[0]],
      responses: [
        {
          id: 'resp-1',
          activity_id: 'act-img',
          response_json: { fileId: imgId, mediaId: imgId, mediaKind: 'image', fileName: 'notes.png', mimeType: 'image/png' },
        },
      ],
      evaluation: null,
      rubricScores: [],
      answerKeysByActivity: {},
      permissions: [],
    });
    api.resolveMediaAccessUrls.mockResolvedValue({
      [imgId]: { url: 'https://signed.example/teacher-view.png', mediaKind: 'image', mimeType: 'image/png', expiresIn: 300 },
    });
    api.teacherSaveEvaluation.mockResolvedValue({ id: 'eval-1', total_marks: 4, is_published: true });

    render(
      <MemoryRouter initialEntries={['/teacher/attempts/att-rev-1']}>
        <Routes>
          <Route path="/teacher/attempts/:attemptId" element={<TeacherReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/Riya Deshmukh/i);
    await waitFor(() => {
      expect(screen.getByAltText('notes.png')).toHaveAttribute('src', 'https://signed.example/teacher-view.png');
    });

    fireEvent.change(screen.getByLabelText(/Question #1 Marks/i), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish Marks & Feedback' }));

    await waitFor(() => {
      expect(api.teacherSaveEvaluation).toHaveBeenCalledWith(
        expect.objectContaining({
          attemptId: 'att-rev-1',
          publish: true,
          rubric: [{ activity_id: 'act-img', marks_awarded: 4, remarks: '' }],
        }),
      );
    });
  });

  it('hides bottom nav during active attempt, formats title/metadata, shows sticky progress, simplified headers, Record Audio fallback, and Save Draft toast', async () => {
    api.studentFetchPracticalWorkspace.mockResolvedValue(
      buildWorkspace({
        assignment: {
          id: 'pa-media-1',
          is_open: true,
          due_at: '2027-01-29T16:43:00Z',
          practicals: { number: 8, title: 'FianlCheckUp' },
          subjects: { code: 'ENG101', name: 'Communication Skills' },
          practical_versions: {
            version_number: 1,
            practical_type: 'mixed',
            max_marks: 15,
            description: '',
            instructions: '',
            config_json: {},
          },
        },
      }),
    );
    api.studentSaveResponse.mockResolvedValue({});
    api.fetchNotifications.mockResolvedValue(
      Array.from({ length: 11 }, (_, idx) => ({ id: `n-${idx}`, is_read: false })),
    );

    render(
      <MemoryRouter initialEntries={['/student/practicals/pa-media-1']}>
        <Routes>
          <Route path="/student/practicals/:assignmentId" element={<PortalLayout><StudentPracticalRunnerPage /></PortalLayout>} />
          <Route path="/student/tasks" element={<PortalLayout><div>Tasks Screen</div></PortalLayout>} />
          <Route path="/notifications" element={<PortalLayout><div>Notifications Screen</div></PortalLayout>} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText('#8: Final Check-Up');
    expect(screen.queryByRole('navigation', { name: 'Student navigation' })).not.toBeInTheDocument();
    const attemptBell = await screen.findByRole('link', { name: 'Notifications (11 unread)' });
    expect(attemptBell).toHaveTextContent('9+');
    expect(document.querySelector('.vll-topbar-compact')).toHaveTextContent('Government Polytechnic, Chhatrapati Sambhajinagar');
    expect(screen.getByText(/Attempt #1 · In Progress/i)).toBeInTheDocument();
    expect(screen.queryByText(/in_progress/)).not.toBeInTheDocument();

    expect(screen.getByText('Question 1')).toBeInTheDocument();
    expect(screen.getByText('5 marks · Required')).toBeInTheDocument();
    expect(screen.getByText('Image Upload · Teacher-graded')).toBeInTheDocument();
    expect(screen.getByText('Audio Upload / Recording · Teacher-graded')).toBeInTheDocument();
    expect(screen.getByText('Video Upload · Teacher-graded')).toBeInTheDocument();

    // Record Audio fallback when MediaRecorder is not available in test env
    fireEvent.click(screen.getByRole('button', { name: 'Record Audio' }));
    await screen.findByText(/Audio recording is not supported in this browser/i);

    // Save Draft shows toast only after save
    fireEvent.click(screen.getByRole('button', { name: 'Save Draft' }));
    await screen.findByText('Draft saved successfully');

    // Back restores student bottom nav on /student/tasks
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByText('Tasks Screen');
    expect(screen.getByRole('navigation', { name: 'Student navigation' })).toBeInTheDocument();

    // Clicking header bell navigates to Notifications
    fireEvent.click(screen.getByRole('link', { name: 'Notifications (11 unread)' }));
    await screen.findByText('Notifications Screen');
  });
});
