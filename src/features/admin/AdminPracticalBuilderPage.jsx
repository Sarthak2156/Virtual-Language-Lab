import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  adminCloneVersion,
  adminCreatePracticalWithDraft,
  adminDeleteActivity,
  adminDeleteDraftVersion,
  adminDeleteUnassignedDraftPractical,
  adminFetchPracticals,
  adminFetchVersionActivities,
  adminPublishVersion,
  adminReorderActivities,
  adminSaveActivity,
  adminSetPracticalArchiveStatus,
  adminUpdateDraftVersion,
  deleteDraftMedia,
  uploadMediaFile,
} from '../../lib/api.js';
import {
  getActivityType,
  listBuilderActivityTypes,
  nextAvailableOptionId,
  validateActivityForPublish,
  validatePracticalVersionForPublish,
} from '../practical-engine/activityRegistry.js';
import ActivityRenderer from '../practical-engine/ActivityRenderer.jsx';
import MediaAttachmentsViewer from '../../components/MediaAttachmentsViewer.jsx';
import RichTextContent from '../../components/RichTextContent.jsx';
import RichTextEditorField from '../../components/RichTextEditorField.jsx';
import {
  extractEmbeddedImages,
  extractPlainText,
  removeEmbeddedImageAtIndex,
  sanitizeRichText,
} from '../../lib/richText.js';
import { formatDateTime } from '../../lib/validation.js';

function normalizeOptionalRichText(value) {
  const clean = sanitizeRichText(value);
  return extractPlainText(clean) ? clean : '';
}

function EmbeddedImagesControl({ label, html, disabled, onRemove }) {
  const embeddedImages = extractEmbeddedImages(html);
  if (embeddedImages.length === 0) return null;
  return (
    <div
      style={{
        marginTop: '0.5rem',
        padding: '0.6rem',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-sm)',
        background: 'var(--color-bg-subtle)',
        display: 'grid',
        gap: '0.45rem',
      }}
    >
      <strong style={{ fontSize: '0.85rem' }}>
        {label} ({embeddedImages.length})
      </strong>
      {embeddedImages.map((imgItem, idx) => (
        <div
          key={`${imgItem.src}-${idx}`}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.5rem',
            flexWrap: 'wrap',
          }}
        >
          <span className="vll-hint">
            Image #{idx + 1}{imgItem.alt ? `: ${imgItem.alt}` : ''}
          </span>
          <button
            type="button"
            className="vll-btn vll-btn-danger vll-btn-sm"
            disabled={disabled}
            aria-label={`Remove ${label} #${idx + 1}`}
            onClick={() => onRemove(idx)}
          >
            Remove Image
          </button>
        </div>
      ))}
    </div>
  );
}
import { Alert, Badge, EmptyState, LoadingState, Modal, PageHeader } from '../../components/UI.jsx';

const BUILDER_TYPES = listBuilderActivityTypes();

function emptyQuestionDraft(nextSortOrder) {
  const defaultType = BUILDER_TYPES[0]?.type ?? 'single_choice';
  const def = getActivityType(defaultType);
  return {
    id: null,
    sort_order: nextSortOrder,
    activity_type: defaultType,
    grading_mode: def?.defaultGradingMode ?? 'auto',
    is_required: true,
    prompt: '',
    instructions: '',
    placeholder: '',
    max_marks: '1',
    options: [
      { id: 'a', text: '' },
      { id: 'b', text: '' },
    ],
    correctOptionId: 'a',
    correctOptionIds: ['a'],
    rubric: [],
    mediaAttachments: [],
  };
}

function questionDraftFromActivity(act) {
  const cfg = act.config_json ?? {};
  const key = act.answer_key_json ?? {};
  return {
    id: act.id,
    sort_order: act.sort_order,
    activity_type: act.activity_type,
    grading_mode: act.grading_mode,
    is_required: act.is_required !== false,
    prompt: act.prompt ?? '',
    instructions: cfg.instructions ?? '',
    placeholder: cfg.placeholder ?? '',
    max_marks: String(act.max_marks ?? 0),
    options: Array.isArray(cfg.options) && cfg.options.length >= 2
      ? cfg.options.map((o, idx) => ({ id: o.id ?? String.fromCharCode(97 + idx), text: o.text ?? '' }))
      : [
          { id: 'a', text: '' },
          { id: 'b', text: '' },
        ],
    correctOptionId: String(key.correctOptionId ?? key.correct_option_id ?? 'a'),
    correctOptionIds: Array.isArray(key.correctOptionIds) ? key.correctOptionIds : [],
    rubric: Array.isArray(cfg.rubric)
      ? cfg.rubric.map((r, idx) => ({
          id: r.id ?? `c${idx + 1}`,
          label: r.label ?? '',
          description: r.description ?? '',
          maxMarks: String(r.maxMarks ?? 0),
        }))
      : [],
    mediaAttachments: Array.isArray(cfg.mediaAttachments)
      ? cfg.mediaAttachments.map((m) => ({
          mediaId: m.mediaId,
          kind: m.kind || 'image',
          caption: m.caption ?? '',
        }))
      : [],
  };
}

export default function AdminPracticalBuilderPage() {
  const { practicalId } = useParams();
  const navigate = useNavigate();

  const [state, setState] = useState({ practicals: [], versions: [], subjects: [], assignments: [] });
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [validationErrors, setValidationErrors] = useState([]);
  const [listFilters, setListFilters] = useState({
    search: '',
    subjectId: '',
    versionState: '',
    archiveStatus: 'active',
  });

  // Create Practical Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    subjectId: '',
    number: '1',
    title: '',
    practicalType: 'mixed',
    maxMarks: '20',
    description: '',
    instructions: '',
  });

  // Draft Version Metadata Form
  const [versionForm, setVersionForm] = useState({
    title: '',
    practical_type: 'mixed',
    max_marks: '20',
    description: '',
    instructions: '',
  });

  // Question Modal
  const [qModalOpen, setQModalOpen] = useState(false);
  const [qDraft, setQDraft] = useState(() => emptyQuestionDraft(1));

  // Student Preview toggle
  const [previewMode, setPreviewMode] = useState(false);
  const [previewResponses, setPreviewResponses] = useState({});

  async function loadAll(preferredVersionId = '') {
    try {
      setError('');
      const res = await adminFetchPracticals();
      setState({
        practicals: res.practicals ?? [],
        versions: res.versions ?? [],
        subjects: res.subjects ?? [],
        assignments: res.assignments ?? [],
      });

      if (practicalId) {
        const pracVersions = (res.versions ?? [])
          .filter((v) => v.practical_id === practicalId)
          .sort((a, b) => Number(b.version_number) - Number(a.version_number));
        const target =
          (preferredVersionId && pracVersions.find((v) => v.id === preferredVersionId)) ||
          pracVersions.find((v) => v.status === 'draft') ||
          pracVersions[0] ||
          null;
        if (target) {
          setSelectedVersionId(target.id);
          setVersionForm({
            title: target.title ?? '',
            practical_type: target.practical_type ?? 'mixed',
            max_marks: String(target.max_marks ?? 0),
            description: target.description ?? '',
            instructions: target.instructions ?? '',
          });
          const acts = await adminFetchVersionActivities(target.id);
          setActivities(acts);
        } else {
          setSelectedVersionId('');
          setActivities([]);
        }
      }
    } catch (err) {
      setError(err.message || 'Unable to load practical builder.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setLoading(true);
    setPreviewMode(false);
    setValidationErrors([]);
    loadAll();
  }, [practicalId]);

  const currentPractical = useMemo(
    () => state.practicals.find((p) => p.id === practicalId) ?? null,
    [state.practicals, practicalId],
  );

  const practicalVersions = useMemo(
    () =>
      state.versions
        .filter((v) => v.practical_id === practicalId)
        .sort((a, b) => Number(b.version_number) - Number(a.version_number)),
    [state.versions, practicalId],
  );

  const currentVersion = useMemo(
    () => practicalVersions.find((v) => v.id === selectedVersionId) ?? null,
    [practicalVersions, selectedVersionId],
  );

  const isDraft = currentVersion?.status === 'draft';

  const currentMarksSum = useMemo(
    () => activities.reduce((acc, a) => acc + (Number(a.max_marks) || 0), 0),
    [activities],
  );

  function suggestNextNumber(subjectId) {
    const nums = state.practicals
      .filter((p) => p.subject_id === subjectId)
      .map((p) => Number(p.number) || 0);
    return String((nums.length ? Math.max(...nums) : 0) + 1);
  }

  async function handleSelectVersion(versionId) {
    setSelectedVersionId(versionId);
    setValidationErrors([]);
    setPreviewMode(false);
    const v = practicalVersions.find((row) => row.id === versionId);
    if (v) {
      setVersionForm({
        title: v.title ?? '',
        practical_type: v.practical_type ?? 'mixed',
        max_marks: String(v.max_marks ?? 0),
        description: v.description ?? '',
        instructions: v.instructions ?? '',
      });
    }
    try {
      const acts = await adminFetchVersionActivities(versionId);
      setActivities(acts);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCreatePractical(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!createForm.subjectId || !createForm.title.trim()) {
      setError('Subject and practical title are required.');
      return;
    }
    const maxMarksNum = Number(createForm.maxMarks);
    if (!Number.isFinite(maxMarksNum) || maxMarksNum <= 0) {
      setError('Total marks must be greater than 0.');
      return;
    }

    setBusy(true);
    try {
      const { practical, version } = await adminCreatePracticalWithDraft({
        subjectId: createForm.subjectId,
        number: Number(createForm.number) || 1,
        title: createForm.title.trim(),
        description: normalizeOptionalRichText(createForm.description),
        instructions: normalizeOptionalRichText(createForm.instructions),
        practicalType: createForm.practicalType,
        maxMarks: maxMarksNum,
      });
      setCreateOpen(false);
      setCreateForm({
        subjectId: '',
        number: '1',
        title: '',
        practicalType: 'mixed',
        maxMarks: '20',
        description: '',
        instructions: '',
      });
      setSuccess(`Created draft v${version.version_number} for "${practical.title}".`);
      navigate(`/admin/builder/${practical.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePracticalArchive(practical) {
    const nextActive = practical.is_active === false;
    const actionLabel = nextActive ? 'Restore' : 'Archive';
    if (
      !window.confirm(
        `${actionLabel} Practical #${practical.number}: "${practical.title}"?`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminSetPracticalArchiveStatus(practical.id, nextActive);
      setSuccess(
        nextActive
          ? `Restored Practical #${practical.number}: ${practical.title}.`
          : `Archived Practical #${practical.number}: ${practical.title}.`,
      );
      await loadAll(selectedVersionId);
    } catch (err) {
      setError(err.message || `Could not ${actionLabel.toLowerCase()} practical.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUnassignedPractical(practical) {
    if (
      !window.confirm(
        `Permanently delete unassigned draft Practical #${practical.number}: "${practical.title}"? This cannot be undone.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteUnassignedDraftPractical(practical.id);
      setSuccess(`Deleted unassigned draft Practical #${practical.number}: ${practical.title}.`);
      if (practicalId === practical.id) {
        navigate('/admin/builder');
      } else {
        await loadAll();
      }
    } catch (err) {
      setError(err.message || 'Could not delete unassigned draft practical.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDraftVersion(version) {
    if (!version || version.status !== 'draft') return;
    if (
      !window.confirm(
        `Delete draft v${version.version_number}? Published versions and student history will not be affected.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteDraftVersion(version.id);
      setSuccess(`Deleted draft v${version.version_number}.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not delete draft version.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveVersionMetadata(e) {
    e.preventDefault();
    if (!currentVersion || !isDraft) return;
    setError('');
    setSuccess('');
    const maxMarksNum = Number(versionForm.max_marks);
    if (!versionForm.title.trim()) {
      setError('Practical title is required.');
      return;
    }
    if (!Number.isFinite(maxMarksNum) || maxMarksNum <= 0) {
      setError('Total marks must be greater than 0.');
      return;
    }

    setBusy(true);
    try {
      await adminUpdateDraftVersion(currentVersion.id, {
        title: versionForm.title.trim(),
        practical_type: versionForm.practical_type,
        max_marks: maxMarksNum,
        description: normalizeOptionalRichText(versionForm.description),
        instructions: normalizeOptionalRichText(versionForm.instructions),
      });
      setSuccess('Draft practical details saved.');
      await loadAll(currentVersion.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePracticalArchive(practical) {
    const nextActive = practical.is_active === false;
    const actionLabel = nextActive ? 'Restore' : 'Archive';
    if (
      !window.confirm(
        `${actionLabel} Practical #${practical.number}: "${practical.title}"?`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminSetPracticalArchiveStatus(practical.id, nextActive);
      setSuccess(
        nextActive
          ? `Restored Practical #${practical.number}: ${practical.title}.`
          : `Archived Practical #${practical.number}: ${practical.title}.`,
      );
      await loadAll(selectedVersionId);
    } catch (err) {
      setError(err.message || `Could not ${actionLabel.toLowerCase()} practical.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUnassignedPractical(practical) {
    if (
      !window.confirm(
        `Permanently delete unassigned draft Practical #${practical.number}: "${practical.title}"? This cannot be undone.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteUnassignedDraftPractical(practical.id);
      setSuccess(`Deleted unassigned draft Practical #${practical.number}: ${practical.title}.`);
      if (practicalId === practical.id) {
        navigate('/admin/builder');
      } else {
        await loadAll();
      }
    } catch (err) {
      setError(err.message || 'Could not delete unassigned draft practical.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDraftVersion(version) {
    if (!version || version.status !== 'draft') return;
    if (
      !window.confirm(
        `Delete draft v${version.version_number}? Published versions and student history will not be affected.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteDraftVersion(version.id);
      setSuccess(`Deleted draft v${version.version_number}.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not delete draft version.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCloneVersion(versionId) {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const cloned = await adminCloneVersion(versionId);
      setSuccess(`Cloned version into editable draft v${cloned.version_number}.`);
      if (practicalId) {
        await loadAll(cloned.id);
      } else {
        navigate(`/admin/builder/${cloned.practical_id}`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePracticalArchive(practical) {
    const nextActive = practical.is_active === false;
    const actionLabel = nextActive ? 'Restore' : 'Archive';
    if (
      !window.confirm(
        `${actionLabel} Practical #${practical.number}: "${practical.title}"?`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminSetPracticalArchiveStatus(practical.id, nextActive);
      setSuccess(
        nextActive
          ? `Restored Practical #${practical.number}: ${practical.title}.`
          : `Archived Practical #${practical.number}: ${practical.title}.`,
      );
      await loadAll(selectedVersionId);
    } catch (err) {
      setError(err.message || `Could not ${actionLabel.toLowerCase()} practical.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUnassignedPractical(practical) {
    if (
      !window.confirm(
        `Permanently delete unassigned draft Practical #${practical.number}: "${practical.title}"? This cannot be undone.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteUnassignedDraftPractical(practical.id);
      setSuccess(`Deleted unassigned draft Practical #${practical.number}: ${practical.title}.`);
      if (practicalId === practical.id) {
        navigate('/admin/builder');
      } else {
        await loadAll();
      }
    } catch (err) {
      setError(err.message || 'Could not delete unassigned draft practical.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDraftVersion(version) {
    if (!version || version.status !== 'draft') return;
    if (
      !window.confirm(
        `Delete draft v${version.version_number}? Published versions and student history will not be affected.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteDraftVersion(version.id);
      setSuccess(`Deleted draft v${version.version_number}.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not delete draft version.');
    } finally {
      setBusy(false);
    }
  }

  function openNewQuestionModal() {
    setError('');
    setQDraft(emptyQuestionDraft(activities.length + 1));
    setQModalOpen(true);
  }

  function openEditQuestionModal(act) {
    setError('');
    setQDraft(questionDraftFromActivity(act));
    setQModalOpen(true);
  }

  async function handleSaveQuestion(e) {
    e.preventDefault();
    if (!currentVersion || !isDraft) return;
    setError('');
    setSuccess('');

    const isObjective = qDraft.activity_type === 'single_choice' || qDraft.activity_type === 'multiple_choice';
    const gradingMode = isObjective ? 'auto' : 'manual';
    const marksNum = Number(qDraft.max_marks);

    const cleanedOptions = isObjective
      ? qDraft.options
          .map((o, idx) => ({
            id: String(o.id || String.fromCharCode(97 + idx)).trim().toLowerCase(),
            text: String(o.text ?? '').trim(),
          }))
          .filter((o) => o.text !== '')
      : [];

    const cleanedRubric = !isObjective
      ? qDraft.rubric
          .map((r, idx) => ({
            id: r.id || `c${idx + 1}`,
            label: String(r.label ?? '').trim(),
            description: String(r.description ?? '').trim(),
            maxMarks: Number(r.maxMarks ?? 0),
          }))
          .filter((r) => r.label !== '')
      : [];

    const cleanInstructions = normalizeOptionalRichText(qDraft.instructions);
    const cleanPrompt = sanitizeRichText(qDraft.prompt);

    const cleanAttachments = Array.isArray(qDraft.mediaAttachments)
      ? qDraft.mediaAttachments
          .filter((m) => m?.mediaId)
          .map((m) => ({
            mediaId: m.mediaId,
            kind: m.kind || 'image',
            ...(String(m.caption ?? '').trim() ? { caption: String(m.caption).trim() } : {}),
          }))
      : [];

    const configJson = {
      ...(cleanInstructions ? { instructions: cleanInstructions } : {}),
      ...(qDraft.placeholder.trim() ? { placeholder: qDraft.placeholder.trim() } : {}),
      ...(isObjective ? { options: cleanedOptions } : {}),
      ...(!isObjective && cleanedRubric.length > 0 ? { rubric: cleanedRubric } : {}),
      ...(cleanAttachments.length > 0 ? { mediaAttachments: cleanAttachments } : {}),
    };

    const answerKeyJson =
      qDraft.activity_type === 'single_choice'
        ? { correctOptionId: String(qDraft.correctOptionId ?? '').trim().toLowerCase() }
        : qDraft.activity_type === 'multiple_choice'
          ? { correctOptionIds: qDraft.correctOptionIds.map((x) => String(x).trim().toLowerCase()) }
          : null;

    const candidate = {
      id: qDraft.id,
      practical_version_id: currentVersion.id,
      sort_order: Number(qDraft.sort_order),
      activity_type: qDraft.activity_type,
      grading_mode: gradingMode,
      is_required: Boolean(qDraft.is_required),
      prompt: cleanPrompt,
      config_json: configJson,
      answer_key_json: answerKeyJson,
      max_marks: marksNum,
    };

    const errMsg = validateActivityForPublish(candidate);
    if (errMsg) {
      setError(errMsg);
      return;
    }

    setBusy(true);
    try {
      await adminSaveActivity(candidate);
      setQModalOpen(false);
      setSuccess(`Question #${candidate.sort_order} saved.`);
      await loadAll(currentVersion.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePracticalArchive(practical) {
    const nextActive = practical.is_active === false;
    const actionLabel = nextActive ? 'Restore' : 'Archive';
    if (
      !window.confirm(
        `${actionLabel} Practical #${practical.number}: "${practical.title}"?`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminSetPracticalArchiveStatus(practical.id, nextActive);
      setSuccess(
        nextActive
          ? `Restored Practical #${practical.number}: ${practical.title}.`
          : `Archived Practical #${practical.number}: ${practical.title}.`,
      );
      await loadAll(selectedVersionId);
    } catch (err) {
      setError(err.message || `Could not ${actionLabel.toLowerCase()} practical.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUnassignedPractical(practical) {
    if (
      !window.confirm(
        `Permanently delete unassigned draft Practical #${practical.number}: "${practical.title}"? This cannot be undone.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteUnassignedDraftPractical(practical.id);
      setSuccess(`Deleted unassigned draft Practical #${practical.number}: ${practical.title}.`);
      if (practicalId === practical.id) {
        navigate('/admin/builder');
      } else {
        await loadAll();
      }
    } catch (err) {
      setError(err.message || 'Could not delete unassigned draft practical.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDraftVersion(version) {
    if (!version || version.status !== 'draft') return;
    if (
      !window.confirm(
        `Delete draft v${version.version_number}? Published versions and student history will not be affected.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteDraftVersion(version.id);
      setSuccess(`Deleted draft v${version.version_number}.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not delete draft version.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteQuestion(act) {
    if (!currentVersion || !isDraft) return;
    if (!window.confirm(`Delete Question #${act.sort_order}? Remaining questions will be renumbered.`)) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteActivity(act.id);
      const remainingIds = activities.filter((a) => a.id !== act.id).map((a) => a.id);
      if (remainingIds.length > 0) {
        await adminReorderActivities(currentVersion.id, remainingIds);
      }
      setSuccess(`Question #${act.sort_order} deleted.`);
      await loadAll(currentVersion.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePracticalArchive(practical) {
    const nextActive = practical.is_active === false;
    const actionLabel = nextActive ? 'Restore' : 'Archive';
    if (
      !window.confirm(
        `${actionLabel} Practical #${practical.number}: "${practical.title}"?`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminSetPracticalArchiveStatus(practical.id, nextActive);
      setSuccess(
        nextActive
          ? `Restored Practical #${practical.number}: ${practical.title}.`
          : `Archived Practical #${practical.number}: ${practical.title}.`,
      );
      await loadAll(selectedVersionId);
    } catch (err) {
      setError(err.message || `Could not ${actionLabel.toLowerCase()} practical.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUnassignedPractical(practical) {
    if (
      !window.confirm(
        `Permanently delete unassigned draft Practical #${practical.number}: "${practical.title}"? This cannot be undone.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteUnassignedDraftPractical(practical.id);
      setSuccess(`Deleted unassigned draft Practical #${practical.number}: ${practical.title}.`);
      if (practicalId === practical.id) {
        navigate('/admin/builder');
      } else {
        await loadAll();
      }
    } catch (err) {
      setError(err.message || 'Could not delete unassigned draft practical.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDraftVersion(version) {
    if (!version || version.status !== 'draft') return;
    if (
      !window.confirm(
        `Delete draft v${version.version_number}? Published versions and student history will not be affected.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteDraftVersion(version.id);
      setSuccess(`Deleted draft v${version.version_number}.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not delete draft version.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveQuestion(index, delta) {
    if (!currentVersion || !isDraft) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= activities.length) return;
    const reordered = [...activities];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);

    setError('');
    setBusy(true);
    try {
      await adminReorderActivities(currentVersion.id, reordered.map((a) => a.id));
      await loadAll(currentVersion.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePracticalArchive(practical) {
    const nextActive = practical.is_active === false;
    const actionLabel = nextActive ? 'Restore' : 'Archive';
    if (
      !window.confirm(
        `${actionLabel} Practical #${practical.number}: "${practical.title}"?`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminSetPracticalArchiveStatus(practical.id, nextActive);
      setSuccess(
        nextActive
          ? `Restored Practical #${practical.number}: ${practical.title}.`
          : `Archived Practical #${practical.number}: ${practical.title}.`,
      );
      await loadAll(selectedVersionId);
    } catch (err) {
      setError(err.message || `Could not ${actionLabel.toLowerCase()} practical.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUnassignedPractical(practical) {
    if (
      !window.confirm(
        `Permanently delete unassigned draft Practical #${practical.number}: "${practical.title}"? This cannot be undone.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteUnassignedDraftPractical(practical.id);
      setSuccess(`Deleted unassigned draft Practical #${practical.number}: ${practical.title}.`);
      if (practicalId === practical.id) {
        navigate('/admin/builder');
      } else {
        await loadAll();
      }
    } catch (err) {
      setError(err.message || 'Could not delete unassigned draft practical.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDraftVersion(version) {
    if (!version || version.status !== 'draft') return;
    if (
      !window.confirm(
        `Delete draft v${version.version_number}? Published versions and student history will not be affected.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteDraftVersion(version.id);
      setSuccess(`Deleted draft v${version.version_number}.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not delete draft version.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishVersion() {
    if (!currentVersion || !isDraft) return;
    setError('');
    setSuccess('');

    const candidateVersion = {
      ...currentVersion,
      title: versionForm.title.trim(),
      practical_type: versionForm.practical_type,
      max_marks: Number(versionForm.max_marks),
    };
    const errs = validatePracticalVersionForPublish(candidateVersion, activities);
    if (errs.length > 0) {
      setValidationErrors(errs);
      setError('Resolve all validation errors before publishing.');
      return;
    }

    if (
      !window.confirm(
        `Publish "${candidateVersion.title}" (v${currentVersion.version_number})? Published versions are immutable; future edits will require cloning a new draft.`,
      )
    ) {
      return;
    }

    setValidationErrors([]);
    setBusy(true);
    try {
      await adminUpdateDraftVersion(currentVersion.id, {
        title: candidateVersion.title,
        practical_type: candidateVersion.practical_type,
        max_marks: candidateVersion.max_marks,
        description: normalizeOptionalRichText(versionForm.description),
        instructions: normalizeOptionalRichText(versionForm.instructions),
      });
      await adminPublishVersion(currentVersion.id);
      setSuccess(`Published v${currentVersion.version_number}. This version is now immutable and ready for batch assignment.`);
      await loadAll(currentVersion.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePracticalArchive(practical) {
    const nextActive = practical.is_active === false;
    const actionLabel = nextActive ? 'Restore' : 'Archive';
    if (
      !window.confirm(
        `${actionLabel} Practical #${practical.number}: "${practical.title}"?`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminSetPracticalArchiveStatus(practical.id, nextActive);
      setSuccess(
        nextActive
          ? `Restored Practical #${practical.number}: ${practical.title}.`
          : `Archived Practical #${practical.number}: ${practical.title}.`,
      );
      await loadAll(selectedVersionId);
    } catch (err) {
      setError(err.message || `Could not ${actionLabel.toLowerCase()} practical.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUnassignedPractical(practical) {
    if (
      !window.confirm(
        `Permanently delete unassigned draft Practical #${practical.number}: "${practical.title}"? This cannot be undone.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteUnassignedDraftPractical(practical.id);
      setSuccess(`Deleted unassigned draft Practical #${practical.number}: ${practical.title}.`);
      if (practicalId === practical.id) {
        navigate('/admin/builder');
      } else {
        await loadAll();
      }
    } catch (err) {
      setError(err.message || 'Could not delete unassigned draft practical.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDraftVersion(version) {
    if (!version || version.status !== 'draft') return;
    if (
      !window.confirm(
        `Delete draft v${version.version_number}? Published versions and student history will not be affected.`,
      )
    ) {
      return;
    }
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminDeleteDraftVersion(version.id);
      setSuccess(`Deleted draft v${version.version_number}.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not delete draft version.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingState message="Loading Practical Builder…" />;

  // --------------------------------------------------------------------------
  // DETAIL / EDITOR VIEW (/admin/builder/:practicalId)
  // --------------------------------------------------------------------------
  if (practicalId) {
    if (!currentPractical) {
      return (
        <div>
          <PageHeader
            title="Practical Builder"
            actions={<Link to="/admin/builder" className="vll-btn vll-btn-secondary vll-btn-sm">Back to Practicals</Link>}
          />
          <Alert variant="error">{error || 'Practical not found.'}</Alert>
        </div>
      );
    }

    const rubricCriteriaSum = qDraft.rubric.reduce((acc, r) => acc + (Number(r.maxMarks) || 0), 0);

    return (
      <div>
        <PageHeader
          title={`Practical #${currentPractical.number}: ${currentPractical.title}`}
          subtitle={`${currentPractical.subjects?.code ?? ''} — ${currentPractical.subjects?.name ?? ''} · ${currentVersion ? `Version v${currentVersion.version_number} (${currentVersion.status})` : 'No versions'}`}
          actions={
            <>
              <Link to="/admin/builder" className="vll-btn vll-btn-secondary vll-btn-sm">
                All Practicals
              </Link>
              <button
                type="button"
                className="vll-btn vll-btn-secondary vll-btn-sm"
                onClick={() => setPreviewMode((p) => !p)}
              >
                {previewMode ? 'Back to Editor' : 'Preview as Student'}
              </button>
              {currentVersion && !isDraft && !practicalVersions.some((v) => v.status === 'draft') && (
                <button
                  type="button"
                  className="vll-btn vll-btn-primary vll-btn-sm"
                  disabled={busy}
                  onClick={() => handleCloneVersion(currentVersion.id)}
                >
                  Clone to New Draft
                </button>
              )}
              {practicalVersions.some((v) => v.status === 'published') && (
                <Link to="/admin/practicals" className="vll-btn vll-btn-primary vll-btn-sm">
                  Assign to Batch
                </Link>
              )}
            </>
          }
        />

        <Alert variant="error">{error}</Alert>
        <Alert variant="success">{success}</Alert>

        {validationErrors.length > 0 && (
          <div className="vll-alert vll-alert-error" role="alert">
            <strong>Publish Validation Errors:</strong>
            <ul style={{ margin: '0.4rem 0 0 1.2rem', padding: 0 }}>
              {validationErrors.map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="vll-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div className="vll-field" style={{ minWidth: '240px' }}>
            <label htmlFor="pb-version-select">Version</label>
            <select
              id="pb-version-select"
              className="vll-select"
              value={selectedVersionId}
              onChange={(e) => handleSelectVersion(e.target.value)}
            >
              {practicalVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.version_number} — {v.status.toUpperCase()} ({v.max_marks} marks)
                </option>
              ))}
            </select>
          </div>
          <div className="vll-actions" style={{ alignItems: 'center' }}>
            <Badge variant={isDraft ? 'warning' : currentVersion?.status === 'published' ? 'success' : 'neutral'}>
              {currentVersion?.status ?? 'none'}
            </Badge>
            <span className="vll-hint">
              Question Marks Sum: <strong>{currentMarksSum}</strong> / {versionForm.max_marks || 0}
            </span>
          </div>
        </div>

        {currentVersion && !isDraft && (
          <Alert variant="info">
            This version is <strong>{currentVersion.status}</strong> and immutable. Existing student attempts stay pinned to this version. Click <strong>Clone to New Draft</strong> to create an editable next version.
          </Alert>
        )}

        {previewMode ? (
          <div>
            <div className="vll-card" style={{ borderColor: 'var(--color-navy)', background: 'var(--color-bg-subtle)' }}>
              <div className="vll-actions" style={{ marginBottom: '0.4rem' }}>
                <Badge variant="info">Student Preview (No Answer Keys Exposed)</Badge>
                <Badge variant="neutral">{versionForm.practical_type}</Badge>
                <Badge variant="neutral">{versionForm.max_marks} marks</Badge>
              </div>
              <h2 style={{ margin: '0.25rem 0', fontSize: '1.15rem', color: 'var(--color-navy)' }}>
                {versionForm.title || currentPractical.title}
              </h2>
              {versionForm.description && (
                <div style={{ margin: '0.35rem 0' }}>
                  <RichTextContent content={versionForm.description} />
                </div>
              )}
              {versionForm.instructions && (
                <div style={{ marginTop: '0.4rem', fontSize: '0.92rem' }}>
                  <strong>Instructions:</strong>
                  <RichTextContent content={versionForm.instructions} />
                </div>
              )}
            </div>

            {activities.length === 0 ? (
              <EmptyState message="No questions added yet." />
            ) : (
              activities.map((act) => {
                // Strip answer_key_json strictly before rendering student preview
                const { answer_key_json: _hiddenKey, ...studentSafeAct } = act;
                return (
                  <ActivityRenderer
                    key={act.id}
                    activity={studentSafeAct}
                    value={previewResponses[act.id]}
                    onChange={(val) => setPreviewResponses((prev) => ({ ...prev, [act.id]: val }))}
                  />
                );
              })
            )}
          </div>
        ) : (
          <>
            <div className="vll-card">
              <h2 style={{ marginTop: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>
                Version Details
              </h2>
              <form onSubmit={handleSaveVersionMetadata} className="vll-grid" style={{ gap: '0.85rem' }}>
                <div className="vll-form-grid">
                  <div className="vll-field">
                    <label htmlFor="pv-title">Practical Title *</label>
                    <input
                      id="pv-title"
                      className="vll-input"
                      value={versionForm.title}
                      disabled={!isDraft || busy}
                      onChange={(e) => setVersionForm({ ...versionForm, title: e.target.value })}
                      required
                    />
                  </div>
                  <div className="vll-field">
                    <label htmlFor="pv-type">Practical Type</label>
                    <select
                      id="pv-type"
                      className="vll-select"
                      value={versionForm.practical_type}
                      disabled={!isDraft || busy}
                      onChange={(e) => setVersionForm({ ...versionForm, practical_type: e.target.value })}
                    >
                      <option value="mixed">Mixed (Objective + Written)</option>
                      <option value="objective">Objective (Auto-graded only)</option>
                      <option value="written">Written (Manual only)</option>
                    </select>
                  </div>
                  <div className="vll-field">
                    <label htmlFor="pv-marks">Total Marks *</label>
                    <input
                      id="pv-marks"
                      type="number"
                      min="1"
                      step="0.5"
                      className="vll-input"
                      value={versionForm.max_marks}
                      disabled={!isDraft || busy}
                      onChange={(e) => setVersionForm({ ...versionForm, max_marks: e.target.value })}
                      required
                    />
                  </div>
                </div>
                <div className="vll-field">
                  <label htmlFor="pv-desc">Description</label>
                  <RichTextEditorField
                    id="pv-desc"
                    ariaLabel="Description"
                    minHeight="90px"
                    value={versionForm.description}
                    disabled={!isDraft || busy}
                    placeholder="Optional practical summary or learning objective…"
                    onChange={(val) => setVersionForm((prev) => ({ ...prev, description: val }))}
                  />
                </div>
                <div className="vll-field">
                  <label htmlFor="pv-inst">Student Instructions</label>
                  <RichTextEditorField
                    id="pv-inst"
                    ariaLabel="Student Instructions"
                    minHeight="130px"
                    value={versionForm.instructions}
                    disabled={!isDraft || busy}
                    placeholder="Instructions shown to students before starting…"
                    onChange={(val) => setVersionForm((prev) => ({ ...prev, instructions: val }))}
                  />
                </div>
                {isDraft && (
                  <div className="vll-actions">
                    <button type="submit" className="vll-btn vll-btn-secondary" disabled={busy}>
                      {busy ? 'Saving…' : 'Save Draft'}
                    </button>
                    <button
                      type="button"
                      className="vll-btn vll-btn-primary"
                      disabled={busy}
                      onClick={handlePublishVersion}
                    >
                      Publish Version
                    </button>
                    {practicalVersions.length > 1 && (
                      <button
                        type="button"
                        className="vll-btn vll-btn-danger"
                        disabled={busy}
                        onClick={() => handleDeleteDraftVersion(currentVersion)}
                      >
                        Delete Draft Version
                      </button>
                    )}
                  </div>
                )}
              </form>
            </div>

            <div className="vll-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>
                  Questions ({activities.length})
                </h2>
                {isDraft && (
                  <button type="button" className="vll-btn vll-btn-primary vll-btn-sm" onClick={openNewQuestionModal}>
                    + Add Question
                  </button>
                )}
              </div>

              {activities.length === 0 ? (
                <EmptyState message="No questions added yet. Click '+ Add Question' to build this practical." />
              ) : (
                <div className="vll-grid" style={{ gap: '0.75rem' }}>
                  {activities.map((act, idx) => {
                    const def = getActivityType(act.activity_type);
                    const rubricList = Array.isArray(act.config_json?.rubric) ? act.config_json.rubric : [];
                    return (
                      <div
                        key={act.id}
                        style={{
                          border: '1px solid var(--color-border)',
                          borderRadius: 'var(--radius-sm)',
                          padding: '0.85rem 1rem',
                          background: '#fff',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                          <div className="vll-actions" style={{ gap: '0.35rem', alignItems: 'center' }}>
                            <Badge variant="info">Q{act.sort_order}</Badge>
                            <Badge variant="neutral">{def?.label ?? act.activity_type}</Badge>
                            <Badge variant={act.grading_mode === 'auto' ? 'success' : 'warning'}>
                              {act.grading_mode === 'auto' ? 'Auto' : 'Manual'}
                            </Badge>
                            <Badge variant={act.is_required !== false ? 'danger' : 'neutral'}>
                              {act.is_required !== false ? 'Required' : 'Optional'}
                            </Badge>
                          </div>
                          <strong>{act.max_marks} mark{Number(act.max_marks) === 1 ? '' : 's'}</strong>
                        </div>

                        <div style={{ margin: '0.5rem 0 0.35rem', fontWeight: 600 }}>
                          <RichTextContent content={act.prompt} />
                        </div>
                        {act.config_json?.instructions && (
                          <div className="vll-hint" style={{ marginBottom: '0.35rem' }}>
                            <strong>Instructions:</strong>
                            <RichTextContent content={act.config_json.instructions} />
                          </div>
                        )}
                        <MediaAttachmentsViewer attachments={act.config_json?.mediaAttachments} />
                        {Array.isArray(act.config_json?.options) && (
                          <div className="vll-hint" style={{ marginBottom: '0.35rem' }}>
                            Options: {act.config_json.options.map((o) => `${o.id.toUpperCase()}) ${o.text}`).join(' · ')}
                          </div>
                        )}
                        {rubricList.length > 0 && (
                          <div className="vll-hint" style={{ marginBottom: '0.35rem' }}>
                            Rubric ({rubricList.reduce((s, r) => s + (Number(r.maxMarks) || 0), 0)}/{act.max_marks} marks):{' '}
                            {rubricList.map((r) => `${r.label} (${r.maxMarks})`).join(', ')}
                          </div>
                        )}

                        {isDraft && (
                          <div className="vll-actions" style={{ marginTop: '0.6rem', gap: '0.4rem' }}>
                            <button
                              type="button"
                              className="vll-btn vll-btn-secondary vll-btn-sm"
                              disabled={busy || idx === 0}
                              onClick={() => handleMoveQuestion(idx, -1)}
                            >
                              Move Up
                            </button>
                            <button
                              type="button"
                              className="vll-btn vll-btn-secondary vll-btn-sm"
                              disabled={busy || idx === activities.length - 1}
                              onClick={() => handleMoveQuestion(idx, 1)}
                            >
                              Move Down
                            </button>
                            <button
                              type="button"
                              className="vll-btn vll-btn-secondary vll-btn-sm"
                              disabled={busy}
                              onClick={() => openEditQuestionModal(act)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="vll-btn vll-btn-danger vll-btn-sm"
                              disabled={busy}
                              onClick={() => handleDeleteQuestion(act)}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* Question Editor Modal */}
        <Modal
          open={qModalOpen}
          title={qDraft.id ? `Edit Question #${qDraft.sort_order}` : `Add Question #${qDraft.sort_order}`}
          onClose={() => {
            if (!busy) {
              setError('');
              setQModalOpen(false);
            }
          }}
        >
          <Alert variant="error">{error}</Alert>
          <form onSubmit={handleSaveQuestion} className="vll-grid" style={{ gap: '0.85rem' }}>
            <div className="vll-form-grid">
              <div className="vll-field">
                <label htmlFor="qb-type">Question Type</label>
                <select
                  id="qb-type"
                  className="vll-select"
                  value={qDraft.activity_type}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    const def = getActivityType(nextType);
                    setQDraft((prev) => ({
                      ...prev,
                      activity_type: nextType,
                      grading_mode: def?.defaultGradingMode ?? 'manual',
                    }));
                  }}
                >
                  {BUILDER_TYPES.map((t) => (
                    <option key={t.type} value={t.type}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div className="vll-field">
                <label htmlFor="qb-marks">Marks *</label>
                <input
                  id="qb-marks"
                  type="number"
                  min="0"
                  step="0.5"
                  className="vll-input"
                  value={qDraft.max_marks}
                  onChange={(e) => setQDraft({ ...qDraft, max_marks: e.target.value })}
                  required
                />
              </div>
              <div className="vll-field" style={{ justifyContent: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', marginTop: '1.2rem' }}>
                  <input
                    type="checkbox"
                    checked={qDraft.is_required}
                    onChange={(e) => setQDraft({ ...qDraft, is_required: e.target.checked })}
                  />
                  <span>Required question</span>
                </label>
              </div>
            </div>

            <div className="vll-field">
              <label htmlFor="qb-prompt">Question Text *</label>
              <RichTextEditorField
                id="qb-prompt"
                ariaLabel="Question Text"
                minHeight="110px"
                value={qDraft.prompt}
                onChange={(val) => setQDraft((prev) => ({ ...prev, prompt: val }))}
                placeholder="Enter the question prompt…"
              />
              {isDraft && (
                <EmbeddedImagesControl
                  label="Embedded Question Images"
                  html={qDraft.prompt}
                  disabled={busy}
                  onRemove={(idx) =>
                    setQDraft((prev) => ({
                      ...prev,
                      prompt: removeEmbeddedImageAtIndex(prev.prompt, idx),
                    }))
                  }
                />
              )}
            </div>

            <div className="vll-field">
              <label htmlFor="qb-inst">Question Instructions (Optional)</label>
              <RichTextEditorField
                id="qb-inst"
                ariaLabel="Question Instructions"
                minHeight="80px"
                value={qDraft.instructions}
                onChange={(val) => setQDraft((prev) => ({ ...prev, instructions: val }))}
                placeholder="Optional guidance for students"
              />
              {isDraft && (
                <EmbeddedImagesControl
                  label="Embedded Instruction Images"
                  html={qDraft.instructions}
                  disabled={busy}
                  onRemove={(idx) =>
                    setQDraft((prev) => ({
                      ...prev,
                      instructions: removeEmbeddedImageAtIndex(prev.instructions, idx),
                    }))
                  }
                />
              )}
            </div>

            {isDraft && currentVersion?.id && (
              <div className="vll-grid" style={{ gap: '0.55rem', borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <strong>Question Media Attachments (Optional)</strong>
                    <div className="vll-hint">Images (≤ 5 MB), Audio (≤ 20 MB), Video (≤ 50 MB). Rendered inline for students.</div>
                  </div>
                  <div className="vll-actions" style={{ gap: '0.4rem' }}>
                    {[
                      { kind: 'image', label: '+ Image', accept: 'image/jpeg,image/png,image/webp' },
                      { kind: 'audio', label: '+ Audio', accept: 'audio/mpeg,audio/mp4,audio/wav,audio/webm,audio/ogg' },
                      { kind: 'video', label: '+ Video', accept: 'video/mp4,video/webm' },
                    ].map((item) => (
                      <label
                        key={item.kind}
                        className="vll-btn vll-btn-secondary vll-btn-sm"
                        style={{ cursor: busy ? 'wait' : 'pointer', margin: 0 }}
                      >
                        {item.label}
                        <input
                          type="file"
                          accept={item.accept}
                          style={{ display: 'none' }}
                          disabled={busy}
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            setError('');
                            setBusy(true);
                            try {
                              const uploaded = await uploadMediaFile({
                                file,
                                scope: 'question_attachment',
                                mediaKind: item.kind,
                                versionId: currentVersion.id,
                                activityId: qDraft.id,
                              });
                              setQDraft((prev) => ({
                                ...prev,
                                mediaAttachments: [
                                  ...(prev.mediaAttachments ?? []),
                                  { mediaId: uploaded.mediaId, kind: item.kind, caption: '' },
                                ],
                              }));
                            } catch (err) {
                              setError(err.message || `Could not upload ${item.kind}.`);
                            } finally {
                              setBusy(false);
                            }
                          }}
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {(qDraft.mediaAttachments ?? []).map((att, idx) => (
                  <div
                    key={`${att.mediaId}-${idx}`}
                    style={{
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '0.6rem',
                      display: 'grid',
                      gap: '0.45rem',
                    }}
                  >
                    <MediaAttachmentsViewer attachments={[att]} />
                    <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        className="vll-input"
                        style={{ flex: 1, minWidth: '180px' }}
                        placeholder="Optional caption…"
                        value={att.caption ?? ''}
                        onChange={(e) => {
                          const next = [...qDraft.mediaAttachments];
                          next[idx] = { ...next[idx], caption: e.target.value };
                          setQDraft({ ...qDraft, mediaAttachments: next });
                        }}
                      />
                      <button
                        type="button"
                        className="vll-btn vll-btn-secondary vll-btn-sm"
                        disabled={busy || idx === 0}
                        onClick={() => {
                          const next = [...qDraft.mediaAttachments];
                          [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                          setQDraft({ ...qDraft, mediaAttachments: next });
                        }}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="vll-btn vll-btn-secondary vll-btn-sm"
                        disabled={busy || idx === qDraft.mediaAttachments.length - 1}
                        onClick={() => {
                          const next = [...qDraft.mediaAttachments];
                          [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                          setQDraft({ ...qDraft, mediaAttachments: next });
                        }}
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        className="vll-btn vll-btn-danger vll-btn-sm"
                        disabled={busy}
                        onClick={async () => {
                          setError('');
                          try {
                            await deleteDraftMedia({ mediaId: att.mediaId, versionId: currentVersion.id });
                            setQDraft((prev) => ({
                              ...prev,
                              mediaAttachments: prev.mediaAttachments.filter((_, i) => i !== idx),
                            }));
                          } catch (err) {
                            setError(err.message || 'Could not remove media attachment.');
                          }
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(qDraft.activity_type === 'single_choice' || qDraft.activity_type === 'multiple_choice') && (
              <div className="vll-grid" style={{ gap: '0.5rem', borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Options &amp; Correct Answer</strong>
                  <button
                    type="button"
                    className="vll-btn vll-btn-secondary vll-btn-sm"
                    onClick={() => {
                      const nextId = nextAvailableOptionId(qDraft.options);
                      setQDraft((prev) => ({
                        ...prev,
                        options: [...prev.options, { id: nextId, text: '' }],
                      }));
                    }}
                  >
                    + Add Option
                  </button>
                </div>
                {qDraft.options.map((opt, idx) => {
                  const optId = String(opt.id || String.fromCharCode(97 + idx)).toLowerCase();
                  return (
                    <div key={optId} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      {qDraft.activity_type === 'single_choice' ? (
                        <input
                          type="radio"
                          name="qb-correct-single"
                          aria-label={`Mark option ${optId.toUpperCase()} correct`}
                          checked={qDraft.correctOptionId === optId}
                          onChange={() => setQDraft({ ...qDraft, correctOptionId: optId })}
                        />
                      ) : (
                        <input
                          type="checkbox"
                          aria-label={`Mark option ${optId.toUpperCase()} correct`}
                          checked={qDraft.correctOptionIds.includes(optId)}
                          onChange={(e) => {
                            const set = new Set(qDraft.correctOptionIds);
                            if (e.target.checked) set.add(optId);
                            else set.delete(optId);
                            setQDraft({ ...qDraft, correctOptionIds: Array.from(set) });
                          }}
                        />
                      )}
                      <span style={{ minWidth: '22px', fontWeight: 700 }}>{optId.toUpperCase()}.</span>
                      <input
                        className="vll-input"
                        style={{ flex: 1 }}
                        value={opt.text}
                        placeholder={`Option ${optId.toUpperCase()} text`}
                        onChange={(e) => {
                          const next = [...qDraft.options];
                          next[idx] = { ...next[idx], id: optId, text: e.target.value };
                          setQDraft({ ...qDraft, options: next });
                        }}
                      />
                      {qDraft.options.length > 2 && (
                        <button
                          type="button"
                          className="vll-btn vll-btn-danger vll-btn-sm"
                          onClick={() => {
                            const filtered = qDraft.options.filter((_, i) => i !== idx);
                            const nextCorrectIds = qDraft.correctOptionIds.filter((id) => id !== optId);
                            const removedSingleCorrect =
                              qDraft.activity_type === 'single_choice' && qDraft.correctOptionId === optId;
                            const removedLastMultiCorrect =
                              qDraft.activity_type === 'multiple_choice' &&
                              qDraft.correctOptionIds.includes(optId) &&
                              nextCorrectIds.length === 0;

                            if (removedSingleCorrect || removedLastMultiCorrect) {
                              setError('Selected correct answer was removed. Please choose a new correct option before saving.');
                            }
                            setQDraft({
                              ...qDraft,
                              options: filtered,
                              correctOptionId: removedSingleCorrect ? '' : qDraft.correctOptionId,
                              correctOptionIds: nextCorrectIds,
                            });
                          }}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {(qDraft.activity_type === 'short_answer' || qDraft.activity_type === 'long_answer') && (
              <div className="vll-grid" style={{ gap: '0.55rem', borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <strong>Evaluation Rubric (Optional)</strong>
                    <div className="vll-hint">
                      Rubric Total: <strong>{rubricCriteriaSum}</strong> / {qDraft.max_marks || 0} marks
                    </div>
                  </div>
                  <button
                    type="button"
                    className="vll-btn vll-btn-secondary vll-btn-sm"
                    onClick={() =>
                      setQDraft((prev) => ({
                        ...prev,
                        rubric: [
                          ...prev.rubric,
                          { id: `c${prev.rubric.length + 1}`, label: '', description: '', maxMarks: '1' },
                        ],
                      }))
                    }
                  >
                    + Add Criterion
                  </button>
                </div>

                {qDraft.rubric.map((crit, idx) => (
                  <div
                    key={crit.id || idx}
                    style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.6rem', display: 'grid', gap: '0.45rem' }}
                  >
                    <div className="vll-form-grid">
                      <input
                        className="vll-input"
                        placeholder="Criterion name (e.g., Clarity)"
                        value={crit.label}
                        onChange={(e) => {
                          const next = [...qDraft.rubric];
                          next[idx] = { ...next[idx], label: e.target.value };
                          setQDraft({ ...qDraft, rubric: next });
                        }}
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        className="vll-input"
                        placeholder="Max marks"
                        value={crit.maxMarks}
                        onChange={(e) => {
                          const next = [...qDraft.rubric];
                          next[idx] = { ...next[idx], maxMarks: e.target.value };
                          setQDraft({ ...qDraft, rubric: next });
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <input
                        className="vll-input"
                        style={{ flex: 1 }}
                        placeholder="Optional criterion description"
                        value={crit.description}
                        onChange={(e) => {
                          const next = [...qDraft.rubric];
                          next[idx] = { ...next[idx], description: e.target.value };
                          setQDraft({ ...qDraft, rubric: next });
                        }}
                      />
                      <button
                        type="button"
                        className="vll-btn vll-btn-danger vll-btn-sm"
                        onClick={() =>
                          setQDraft((prev) => ({
                            ...prev,
                            rubric: prev.rubric.filter((_, i) => i !== idx),
                          }))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="vll-actions" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="vll-btn vll-btn-secondary"
                onClick={() => {
                  setError('');
                  setQModalOpen(false);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="vll-btn vll-btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save Question'}
              </button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // PRACTICAL LIST VIEW (/admin/builder)
  // --------------------------------------------------------------------------
  const filteredPracticals = state.practicals.filter((p) => {
    if (listFilters.archiveStatus === 'active' && p.is_active === false) return false;
    if (listFilters.archiveStatus === 'archived' && p.is_active !== false) return false;
    if (listFilters.subjectId && p.subject_id !== listFilters.subjectId) return false;

    const pVersions = state.versions.filter((v) => v.practical_id === p.id);
    if (listFilters.versionState === 'draft' && !pVersions.some((v) => v.status === 'draft')) {
      return false;
    }
    if (listFilters.versionState === 'published' && !pVersions.some((v) => v.status === 'published')) {
      return false;
    }

    const q = listFilters.search.trim().toLowerCase();
    if (q) {
      const matchesTitle = String(p.title ?? '').toLowerCase().includes(q);
      const matchesNum = String(p.number ?? '').toLowerCase().includes(q) || `#${p.number}`.includes(q);
      if (!matchesTitle && !matchesNum) return false;
    }
    return true;
  });

  return (
    <div>
      <PageHeader
        title="Practical Builder"
        subtitle="Create and manage reusable practical templates, questions, answer keys, rubrics, drafts, and published versions."
        actions={
          <button
            type="button"
            className="vll-btn vll-btn-primary"
            onClick={() => {
              setError('');
              setCreateOpen(true);
            }}
          >
            + Create Practical
          </button>
        }
      />

      <Alert variant="error">{error}</Alert>
      <Alert variant="success">{success}</Alert>

      <div className="vll-card" style={{ marginBottom: '1rem' }}>
        <div className="vll-form-grid">
          <div className="vll-field">
            <label htmlFor="pb-search">Search Practical</label>
            <input
              id="pb-search"
              className="vll-input"
              placeholder="Title or #number…"
              value={listFilters.search}
              onChange={(e) => setListFilters((f) => ({ ...f, search: e.target.value }))}
            />
          </div>
          <div className="vll-field">
            <label htmlFor="pb-filter-subject">Subject</label>
            <select
              id="pb-filter-subject"
              className="vll-select"
              value={listFilters.subjectId}
              onChange={(e) => setListFilters((f) => ({ ...f, subjectId: e.target.value }))}
            >
              <option value="">All Subjects</option>
              {state.subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
              ))}
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="pb-filter-state">Version State</label>
            <select
              id="pb-filter-state"
              className="vll-select"
              value={listFilters.versionState}
              onChange={(e) => setListFilters((f) => ({ ...f, versionState: e.target.value }))}
            >
              <option value="">All States</option>
              <option value="draft">Has Draft</option>
              <option value="published">Published</option>
            </select>
          </div>
          <div className="vll-field">
            <label htmlFor="pb-filter-archive">Lifecycle View</label>
            <select
              id="pb-filter-archive"
              className="vll-select"
              value={listFilters.archiveStatus}
              onChange={(e) => setListFilters((f) => ({ ...f, archiveStatus: e.target.value }))}
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
              <option value="all">All</option>
            </select>
          </div>
        </div>
      </div>

      <div className="vll-card">
        {filteredPracticals.length === 0 ? (
          <EmptyState
            message={
              state.practicals.length === 0
                ? "No practical templates created yet. Click '+ Create Practical' to start."
                : 'No practicals match the selected filters.'
            }
          />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead>
                  <tr>
                    <th>Practical</th>
                    <th>Subject</th>
                    <th>Type</th>
                    <th>Current Version / Status</th>
                    <th>Last Updated</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPracticals.map((p) => {
                    const pVersions = state.versions
                      .filter((v) => v.practical_id === p.id)
                      .sort((a, b) => Number(b.version_number) - Number(a.version_number));
                    const draftVer = pVersions.find((v) => v.status === 'draft');
                    const pubVer = pVersions.find((v) => v.status === 'published');
                    const latestVer = draftVer ?? pubVer ?? pVersions[0] ?? null;
                    const hasAssignments = state.assignments.some((a) => a.practical_id === p.id);
                    const hasNonDraft = pVersions.some((v) => v.status !== 'draft');
                    const canDeleteDraftPractical = !hasAssignments && !hasNonDraft;

                    return (
                      <tr key={p.id}>
                        <td>
                          <strong>#{p.number}: {p.title}</strong>
                          {!p.is_active && <div className="vll-hint">Archived</div>}
                        </td>
                        <td>{p.subjects?.code} — {p.subjects?.name}</td>
                        <td><Badge variant="neutral">{latestVer?.practical_type ?? '—'}</Badge></td>
                        <td>
                          {latestVer ? (
                            <div className="vll-actions" style={{ gap: '0.35rem', alignItems: 'center' }}>
                              <Badge variant={latestVer.status === 'published' ? 'success' : latestVer.status === 'draft' ? 'warning' : 'neutral'}>
                                v{latestVer.version_number} · {latestVer.status}
                              </Badge>
                              <span className="vll-hint">{latestVer.max_marks} marks</span>
                            </div>
                          ) : '—'}
                        </td>
                        <td className="vll-hint">{formatDateTime(latestVer?.updated_at ?? p.updated_at)}</td>
                        <td>
                          <div className="vll-actions" style={{ gap: '0.4rem' }}>
                            <Link to={`/admin/builder/${p.id}`} className="vll-btn vll-btn-primary vll-btn-sm">
                              {draftVer ? 'Edit Draft' : 'View Published'}
                            </Link>
                            {!draftVer && pubVer && (
                              <button
                                type="button"
                                className="vll-btn vll-btn-secondary vll-btn-sm"
                                disabled={busy}
                                onClick={() => handleCloneVersion(pubVer.id)}
                              >
                                Clone to Draft
                              </button>
                            )}
                            <button
                              type="button"
                              className="vll-btn vll-btn-secondary vll-btn-sm"
                              disabled={busy}
                              onClick={() => handleTogglePracticalArchive(p)}
                            >
                              {p.is_active !== false ? 'Archive' : 'Restore'}
                            </button>
                            <button
                              type="button"
                              className="vll-btn vll-btn-danger vll-btn-sm"
                              disabled={busy || !canDeleteDraftPractical}
                              title={
                                canDeleteDraftPractical
                                  ? 'Delete unassigned draft practical'
                                  : 'Assigned or published practicals cannot be deleted; use Archive instead.'
                              }
                              onClick={() => handleDeleteUnassignedPractical(p)}
                            >
                              Delete Draft
                            </button>
                          </div>
                          {!canDeleteDraftPractical && (
                            <div className="vll-hint" style={{ fontSize: '0.76rem', marginTop: '0.25rem' }}>
                              Assigned or published practicals cannot be deleted; use Archive instead.
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {filteredPracticals.map((p) => {
                const pVersions = state.versions
                  .filter((v) => v.practical_id === p.id)
                  .sort((a, b) => Number(b.version_number) - Number(a.version_number));
                const draftVer = pVersions.find((v) => v.status === 'draft');
                const pubVer = pVersions.find((v) => v.status === 'published');
                const latestVer = draftVer ?? pubVer ?? pVersions[0] ?? null;
                const hasAssignments = state.assignments.some((a) => a.practical_id === p.id);
                const hasNonDraft = pVersions.some((v) => v.status !== 'draft');
                const canDeleteDraftPractical = !hasAssignments && !hasNonDraft;

                return (
                  <div key={p.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.9rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                      <strong>#{p.number}: {p.title}</strong>
                      {latestVer && (
                        <Badge variant={latestVer.status === 'published' ? 'success' : latestVer.status === 'draft' ? 'warning' : 'neutral'}>
                          v{latestVer.version_number} · {latestVer.status}
                        </Badge>
                      )}
                    </div>
                    <div className="vll-hint" style={{ margin: '0.3rem 0 0.6rem' }}>
                      {p.subjects?.code} — {p.subjects?.name} · {latestVer?.practical_type ?? '—'} · {latestVer?.max_marks ?? 0} marks
                      {p.is_active === false ? ' · Archived' : ''}
                    </div>
                    <div className="vll-actions" style={{ gap: '0.4rem' }}>
                      <Link to={`/admin/builder/${p.id}`} className="vll-btn vll-btn-primary vll-btn-sm">
                        {draftVer ? 'Edit Draft' : 'View Published'}
                      </Link>
                      {!draftVer && pubVer && (
                        <button
                          type="button"
                          className="vll-btn vll-btn-secondary vll-btn-sm"
                          disabled={busy}
                          onClick={() => handleCloneVersion(pubVer.id)}
                        >
                          Clone to Draft
                        </button>
                      )}
                      <button
                        type="button"
                        className="vll-btn vll-btn-secondary vll-btn-sm"
                        disabled={busy}
                        onClick={() => handleTogglePracticalArchive(p)}
                      >
                        {p.is_active !== false ? 'Archive' : 'Restore'}
                      </button>
                      <button
                        type="button"
                        className="vll-btn vll-btn-danger vll-btn-sm"
                        disabled={busy || !canDeleteDraftPractical}
                        onClick={() => handleDeleteUnassignedPractical(p)}
                      >
                        Delete Draft
                      </button>
                    </div>
                    {!canDeleteDraftPractical && (
                      <div className="vll-hint" style={{ fontSize: '0.76rem', marginTop: '0.3rem' }}>
                        Assigned or published practicals cannot be deleted; use Archive instead.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Create Practical Modal */}
      <Modal
        open={createOpen}
        title="Create Practical Template"
        onClose={() => {
          if (!busy) {
            setError('');
            setCreateOpen(false);
          }
        }}
      >
        <Alert variant="error">{error}</Alert>
        <form onSubmit={handleCreatePractical} className="vll-grid" style={{ gap: '0.85rem' }}>
          <div className="vll-field">
            <label htmlFor="cp-subj">Subject *</label>
            <select
              id="cp-subj"
              className="vll-select"
              value={createForm.subjectId}
              onChange={(e) => {
                const sid = e.target.value;
                setCreateForm({ ...createForm, subjectId: sid, number: suggestNextNumber(sid) });
              }}
              required
            >
              <option value="">Select active subject…</option>
              {state.subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
              ))}
            </select>
          </div>
          <div className="vll-form-grid">
            <div className="vll-field">
              <label htmlFor="cp-num">Practical Number *</label>
              <input
                id="cp-num"
                type="number"
                min="1"
                className="vll-input"
                value={createForm.number}
                onChange={(e) => setCreateForm({ ...createForm, number: e.target.value })}
                required
              />
            </div>
            <div className="vll-field">
              <label htmlFor="cp-type">Practical Type</label>
              <select
                id="cp-type"
                className="vll-select"
                value={createForm.practicalType}
                onChange={(e) => setCreateForm({ ...createForm, practicalType: e.target.value })}
              >
                <option value="mixed">Mixed (Objective + Written)</option>
                <option value="objective">Objective (Auto-graded only)</option>
                <option value="written">Written (Manual only)</option>
              </select>
            </div>
            <div className="vll-field">
              <label htmlFor="cp-marks">Total Marks *</label>
              <input
                id="cp-marks"
                type="number"
                min="1"
                step="0.5"
                className="vll-input"
                value={createForm.maxMarks}
                onChange={(e) => setCreateForm({ ...createForm, maxMarks: e.target.value })}
                required
              />
            </div>
          </div>
          <div className="vll-field">
            <label htmlFor="cp-title">Practical Title *</label>
            <input
              id="cp-title"
              className="vll-input"
              value={createForm.title}
              onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
              placeholder="e.g., Technical Report Writing"
              required
            />
          </div>
          <div className="vll-field">
            <label htmlFor="cp-desc">Description</label>
            <RichTextEditorField
              id="cp-desc"
              ariaLabel="Description"
              minHeight="85px"
              value={createForm.description}
              onChange={(val) => setCreateForm((prev) => ({ ...prev, description: val }))}
              placeholder="Optional practical description…"
            />
          </div>
          <div className="vll-field">
            <label htmlFor="cp-inst">Student Instructions</label>
            <RichTextEditorField
              id="cp-inst"
              ariaLabel="Student Instructions"
              minHeight="110px"
              value={createForm.instructions}
              onChange={(val) => setCreateForm((prev) => ({ ...prev, instructions: val }))}
              placeholder="Instructions for students…"
            />
          </div>
          <div className="vll-actions" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="vll-btn vll-btn-secondary"
              onClick={() => {
                setError('');
                setCreateOpen(false);
              }}
            >
              Cancel
            </button>
            <button type="submit" className="vll-btn vll-btn-primary" disabled={busy}>
              {busy ? 'Creating…' : 'Create Draft'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
