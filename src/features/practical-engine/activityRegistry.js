/**
 * Isolated Activity-Type Extension Registry for VLL V2.
 * Supports Phase 1 question types (single_choice, multiple_choice, short_answer, long_answer)
 * plus extensible plugin registration without hardcoding practicals or demo scenarios.
 */

import { extractPlainText } from '../../lib/richText.js';

const registry = new Map();

export function registerActivityType(definition) {
  if (!definition?.type) {
    throw new Error('Activity type definition must include a unique `type` string.');
  }
  registry.set(definition.type, definition);
}

export function getActivityType(type) {
  return registry.get(type) ?? null;
}

export function listActivityTypes() {
  return Array.from(registry.values());
}

export function nextAvailableOptionId(options = []) {
  const used = new Set(
    (Array.isArray(options) ? options : [])
      .map((o) => String(o?.id ?? '').trim().toLowerCase())
      .filter(Boolean),
  );
  for (let code = 97; code <= 122; code += 1) {
    const candidate = String.fromCharCode(code);
    if (!used.has(candidate)) return candidate;
  }
  let idx = 1;
  while (used.has(`opt${idx}`)) {
    idx += 1;
  }
  return `opt${idx}`;
}

export function listBuilderActivityTypes() {
  return Array.from(registry.values()).filter((def) => def.builderEnabled !== false);
}

export function isResponseProvided(activity, responseJson) {
  if (!responseJson || typeof responseJson !== 'object') return false;
  const type = activity?.activity_type;
  if (type === 'single_choice') {
    return Boolean(String(responseJson.selectedOptionId ?? responseJson.selected_option_id ?? '').trim());
  }
  if (type === 'multiple_choice') {
    return (
      Array.isArray(responseJson.selectedOptionIds) &&
      responseJson.selectedOptionIds.some((id) => String(id ?? '').trim() !== '')
    );
  }
  if (type === 'short_answer' || type === 'long_answer' || type === 'command_text') {
    return Boolean(String(responseJson.text ?? '').trim());
  }
  if (type === 'email_draft') {
    return Boolean(String(responseJson.body ?? '').trim());
  }
  if (type === 'image_upload' || type === 'audio_upload' || type === 'video_upload') {
    return Boolean(String(responseJson.fileId ?? '').trim());
  }
  return Boolean(String(responseJson.fileId ?? responseJson.url ?? '').trim());
}

export function validateActivityForPublish(activity) {
  const def = getActivityType(activity?.activity_type);
  if (!def) {
    return `Unsupported activity type: ${activity?.activity_type}`;
  }
  if (!extractPlainText(activity?.prompt)) {
    return `Question #${activity?.sort_order ?? '?'}: prompt is required.`;
  }
  const marks = Number(activity?.max_marks);
  if (!Number.isFinite(marks) || marks < 0) {
    return `Question #${activity?.sort_order ?? '?'}: marks must be 0 or greater.`;
  }
  if (activity.grading_mode === 'auto' && !def.supportsAutoGrading) {
    return `Question #${activity?.sort_order ?? '?'}: ${def.label} does not support auto-grading.`;
  }

  if (activity.grading_mode === 'manual' && Array.isArray(activity.config_json?.rubric)) {
    let rubricSum = 0;
    for (const crit of activity.config_json.rubric) {
      const m = Number(crit?.maxMarks ?? 0);
      if (!Number.isFinite(m) || m < 0) {
        return `Question #${activity?.sort_order ?? '?'}: rubric criterion maxMarks must be 0 or greater.`;
      }
      rubricSum += m;
    }
    if (rubricSum > marks + 0.001) {
      return `Question #${activity?.sort_order ?? '?'}: rubric criteria total (${rubricSum}) exceeds question max marks (${marks}).`;
    }
  }

  return def.validateConfig?.(activity.config_json ?? {}, activity.grading_mode, activity.answer_key_json) ?? null;
}

export function validatePracticalVersionForPublish(version, activities) {
  const errors = [];
  if (!version) return ['Practical version is required.'];
  if (!String(version.title ?? '').trim()) errors.push('Practical title is required.');
  const maxMarks = Number(version.max_marks);
  if (!Number.isFinite(maxMarks) || maxMarks <= 0) errors.push('Practical max marks must be greater than 0.');
  if (!Array.isArray(activities) || activities.length === 0) {
    errors.push('Add at least one question before publishing.');
    return errors;
  }

  let sum = 0;
  for (const act of activities) {
    if (version.practical_type === 'objective' && act.grading_mode !== 'auto') {
      errors.push(`Objective practicals cannot contain manual-graded question #${act.sort_order ?? '?'}.`);
    }
    if (version.practical_type === 'written' && act.grading_mode !== 'manual') {
      errors.push(`Written practicals cannot contain auto-graded question #${act.sort_order ?? '?'}.`);
    }
    const err = validateActivityForPublish(act);
    if (err) errors.push(err);
    sum += Number(act.max_marks) || 0;
  }
  if (Math.abs(sum - maxMarks) > 0.001) {
    errors.push(`Sum of question marks (${sum}) must equal practical max marks (${maxMarks}).`);
  }
  return errors;
}

export function gradeObjectiveActivity(activity, responseJson) {
  const def = getActivityType(activity?.activity_type);
  if (!def || activity.grading_mode !== 'auto' || !def.grade) {
    return { isCorrect: null, autoMarks: null };
  }
  const isCorrect = Boolean(def.grade(activity.answer_key_json ?? {}, responseJson ?? {}));
  return { isCorrect, autoMarks: isCorrect ? Number(activity.max_marks) : 0 };
}

// ----------------------------------------------------------------------------
// Built-in Activity Type Plugins (Phase 1 Builder types + compatible legacy)
// ----------------------------------------------------------------------------

function validateChoiceOptions(config, label) {
  const opts = config?.options;
  if (!Array.isArray(opts) || opts.length < 2) {
    return `${label} requires at least 2 options.`;
  }
  const seen = new Set();
  for (const opt of opts) {
    const id = String(opt?.id ?? '').trim().toLowerCase();
    const text = String(opt?.text ?? '').trim();
    if (!id) return `${label} has an option with a missing ID.`;
    if (!text) return `${label} cannot have blank option text.`;
    if (seen.has(id)) return `${label} contains duplicate option IDs.`;
    seen.add(id);
  }
  return null;
}

registerActivityType({
  type: 'single_choice',
  label: 'Single Choice (MCQ)',
  defaultGradingMode: 'auto',
  supportsAutoGrading: true,
  builderEnabled: true,
  createDefaultConfig: () => ({
    options: [
      { id: 'a', text: 'Option A' },
      { id: 'b', text: 'Option B' },
    ],
  }),
  createDefaultAnswerKey: () => ({ correctOptionId: 'a' }),
  createEmptyResponse: () => ({ selectedOptionId: '' }),
  validateConfig: (config, gradingMode, answerKey) => {
    const optErr = validateChoiceOptions(config, 'Single-choice question');
    if (optErr) return optErr;
    if (gradingMode === 'auto') {
      const target = String(answerKey?.correctOptionId ?? '').trim().toLowerCase();
      if (!target || !config.options.some((o) => String(o.id ?? '').trim().toLowerCase() === target)) {
        return 'Single-choice auto-graded question requires a valid correctOptionId.';
      }
    }
    return null;
  },
  grade: (answerKey, response) => {
    if (!response || typeof response.selectedOptionId !== 'string') return false;
    const expected = String(answerKey?.correctOptionId ?? '').trim().toLowerCase();
    const actual = response.selectedOptionId.trim().toLowerCase();
    return Boolean(expected && actual === expected);
  },
});

registerActivityType({
  type: 'multiple_choice',
  label: 'Multiple Choice (Multi-Select)',
  defaultGradingMode: 'auto',
  supportsAutoGrading: true,
  builderEnabled: true,
  createDefaultConfig: () => ({
    options: [
      { id: 'a', text: 'Option A' },
      { id: 'b', text: 'Option B' },
      { id: 'c', text: 'Option C' },
    ],
  }),
  createDefaultAnswerKey: () => ({ correctOptionIds: ['a'] }),
  createEmptyResponse: () => ({ selectedOptionIds: [] }),
  validateConfig: (config, gradingMode, answerKey) => {
    const optErr = validateChoiceOptions(config, 'Multiple-select question');
    if (optErr) return optErr;
    if (gradingMode === 'auto') {
      const ids = answerKey?.correctOptionIds;
      if (!Array.isArray(ids) || ids.length === 0) {
        return 'Multiple-select auto-graded question requires at least one correctOptionIds entry.';
      }
      const validIds = new Set(config.options.map((o) => String(o.id ?? '').trim().toLowerCase()));
      if (ids.some((id) => !validIds.has(String(id ?? '').trim().toLowerCase()))) {
        return 'Multiple-select answer key references an unknown option.';
      }
    }
    return null;
  },
  grade: (answerKey, response) => {
    const norm = (arr) =>
      Array.isArray(arr)
        ? [...new Set(arr.map((x) => String(x ?? '').trim().toLowerCase()).filter(Boolean))].sort()
        : [];
    const expected = norm(answerKey?.correctOptionIds);
    const actual = norm(response?.selectedOptionIds);
    return expected.length > 0 && expected.length === actual.length && expected.every((v, i) => v === actual[i]);
  },
});

registerActivityType({
  type: 'short_answer',
  label: 'Short Text Answer',
  defaultGradingMode: 'manual',
  supportsAutoGrading: false,
  builderEnabled: true,
  createDefaultConfig: () => ({ placeholder: 'Write a concise response…' }),
  createDefaultAnswerKey: () => null,
  createEmptyResponse: () => ({ text: '' }),
  validateConfig: () => null,
});

registerActivityType({
  type: 'long_answer',
  label: 'Long Text Response',
  defaultGradingMode: 'manual',
  supportsAutoGrading: false,
  builderEnabled: true,
  createDefaultConfig: () => ({ placeholder: 'Write your detailed response…' }),
  createDefaultAnswerKey: () => null,
  createEmptyResponse: () => ({ text: '' }),
  validateConfig: () => null,
});

registerActivityType({
  type: 'command_text',
  label: 'Command / Structured Text',
  defaultGradingMode: 'auto',
  supportsAutoGrading: true,
  builderEnabled: false,
  createDefaultConfig: () => ({ placeholder: 'Enter command or exact expression' }),
  createDefaultAnswerKey: () => ({ acceptedAnswers: [], caseSensitive: false }),
  createEmptyResponse: () => ({ text: '' }),
  validateConfig: (_config, gradingMode, answerKey) => {
    if (gradingMode === 'auto') {
      const accepted = answerKey?.acceptedAnswers;
      if (!Array.isArray(accepted) || accepted.filter((a) => String(a).trim()).length === 0) {
        return 'Auto-graded command/text question requires at least one accepted answer.';
      }
    }
    return null;
  },
  grade: (answerKey, response) => {
    if (!response || typeof response.text !== 'string') return false;
    const cs = Boolean(answerKey?.caseSensitive);
    const norm = (v) => (cs ? String(v ?? '').trim() : String(v ?? '').trim().toLowerCase());
    const actual = norm(response.text);
    const accepted = Array.isArray(answerKey?.acceptedAnswers) ? answerKey.acceptedAnswers : [];
    return actual !== '' && accepted.some((a) => norm(a) === actual);
  },
});

registerActivityType({
  type: 'email_draft',
  label: 'Formal Email Draft',
  defaultGradingMode: 'manual',
  supportsAutoGrading: false,
  builderEnabled: false,
  createDefaultConfig: () => ({ placeholder: 'Draft a formal email.' }),
  createDefaultAnswerKey: () => null,
  createEmptyResponse: () => ({ to: '', subject: '', body: '' }),
  validateConfig: () => null,
});

registerActivityType({
  type: 'image_upload',
  label: 'Image Upload Answer',
  defaultGradingMode: 'manual',
  supportsAutoGrading: false,
  builderEnabled: true,
  createDefaultConfig: () => ({ mediaKind: 'image', maxSizeMb: 5 }),
  createDefaultAnswerKey: () => null,
  createEmptyResponse: () => ({ fileId: '', mediaId: '', mediaKind: 'image', fileName: '', mimeType: '' }),
  validateConfig: () => null,
});

registerActivityType({
  type: 'audio_upload',
  label: 'Audio Upload / Recording',
  defaultGradingMode: 'manual',
  supportsAutoGrading: false,
  builderEnabled: true,
  createDefaultConfig: () => ({ mediaKind: 'audio', maxSizeMb: 20 }),
  createDefaultAnswerKey: () => null,
  createEmptyResponse: () => ({ fileId: '', mediaId: '', mediaKind: 'audio', fileName: '', mimeType: '' }),
  validateConfig: () => null,
});

registerActivityType({
  type: 'video_upload',
  label: 'Video Upload / Recording',
  defaultGradingMode: 'manual',
  supportsAutoGrading: false,
  builderEnabled: true,
  createDefaultConfig: () => ({ mediaKind: 'video', maxSizeMb: 50 }),
  createDefaultAnswerKey: () => null,
  createEmptyResponse: () => ({ fileId: '', mediaId: '', mediaKind: 'video', fileName: '', mimeType: '' }),
  validateConfig: () => null,
});
