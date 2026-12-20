/**
 * Isolated Activity-Type Extension Registry for VLL V2.
 * Adding a new activity type requires registering one isolated plugin object
 * without rewriting existing activity types, dashboards, or the Practical Engine.
 */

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

export function validateActivityForPublish(activity) {
  const def = getActivityType(activity?.activity_type);
  if (!def) {
    return `Unsupported activity type: ${activity?.activity_type}`;
  }
  if (!String(activity?.prompt ?? '').trim()) {
    return `Activity #${activity?.sort_order ?? '?'}: prompt is required.`;
  }
  const marks = Number(activity?.max_marks);
  if (!Number.isFinite(marks) || marks < 0) {
    return `Activity #${activity?.sort_order ?? '?'}: marks must be 0 or greater.`;
  }
  if (activity.grading_mode === 'auto' && !def.supportsAutoGrading) {
    return `Activity #${activity?.sort_order ?? '?'}: ${def.label} does not support auto-grading.`;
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
    errors.push('Add at least one activity before publishing.');
    return errors;
  }

  let sum = 0;
  for (const act of activities) {
    const err = validateActivityForPublish(act);
    if (err) errors.push(err);
    sum += Number(act.max_marks) || 0;
  }
  if (Math.abs(sum - maxMarks) > 0.001) {
    errors.push(`Sum of activity marks (${sum}) must equal practical max marks (${maxMarks}).`);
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
// Built-in Activity Type Plugins (6 types)
// ----------------------------------------------------------------------------

registerActivityType({
  type: 'single_choice',
  label: 'Single Choice (MCQ)',
  defaultGradingMode: 'auto',
  supportsAutoGrading: true,
  createDefaultConfig: () => ({
    options: [
      { id: 'a', text: 'Option A' },
      { id: 'b', text: 'Option B' },
    ],
  }),
  createDefaultAnswerKey: () => ({ correctOptionId: 'a' }),
  createEmptyResponse: () => ({ selectedOptionId: '' }),
  validateConfig: (config, gradingMode, answerKey) => {
    const opts = config?.options;
    if (!Array.isArray(opts) || opts.length < 2) {
      return 'Single-choice activity requires at least 2 options.';
    }
    if (gradingMode === 'auto') {
      const target = String(answerKey?.correctOptionId ?? '').trim();
      if (!target || !opts.some((o) => String(o.id) === target)) {
        return 'Single-choice auto-graded activity requires a valid correctOptionId.';
      }
    }
    return null;
  },
  grade: (answerKey, response) => {
    const expected = String(answerKey?.correctOptionId ?? '').trim().toLowerCase();
    const actual = String(response?.selectedOptionId ?? '').trim().toLowerCase();
    return Boolean(expected && actual === expected);
  },
});

registerActivityType({
  type: 'multiple_choice',
  label: 'Multiple Choice (Multi-Select)',
  defaultGradingMode: 'auto',
  supportsAutoGrading: true,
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
    const opts = config?.options;
    if (!Array.isArray(opts) || opts.length < 2) {
      return 'Multiple-choice activity requires at least 2 options.';
    }
    if (gradingMode === 'auto') {
      const ids = answerKey?.correctOptionIds;
      if (!Array.isArray(ids) || ids.length === 0) {
        return 'Multiple-choice auto-graded activity requires at least one correctOptionIds entry.';
      }
    }
    return null;
  },
  grade: (answerKey, response) => {
    const norm = (arr) =>
      Array.isArray(arr) ? [...new Set(arr.map((x) => String(x).trim().toLowerCase()))].sort() : [];
    const expected = norm(answerKey?.correctOptionIds);
    const actual = norm(response?.selectedOptionIds);
    return expected.length > 0 && expected.length === actual.length && expected.every((v, i) => v === actual[i]);
  },
});

registerActivityType({
  type: 'command_text',
  label: 'Command / Structured Text',
  defaultGradingMode: 'auto',
  supportsAutoGrading: true,
  createDefaultConfig: () => ({ placeholder: 'Enter command or exact expression' }),
  createDefaultAnswerKey: () => ({ acceptedAnswers: [], caseSensitive: false }),
  createEmptyResponse: () => ({ text: '' }),
  validateConfig: (_config, gradingMode, answerKey) => {
    if (gradingMode === 'auto') {
      const accepted = answerKey?.acceptedAnswers;
      if (!Array.isArray(accepted) || accepted.filter((a) => String(a).trim()).length === 0) {
        return 'Auto-graded command/text activity requires at least one accepted answer.';
      }
    }
    return null;
  },
  grade: (answerKey, response) => {
    const cs = Boolean(answerKey?.caseSensitive);
    const norm = (v) => (cs ? String(v ?? '').trim() : String(v ?? '').trim().toLowerCase());
    const actual = norm(response?.text);
    const accepted = Array.isArray(answerKey?.acceptedAnswers) ? answerKey.acceptedAnswers : [];
    return actual !== '' && accepted.some((a) => norm(a) === actual);
  },
});

registerActivityType({
  type: 'short_answer',
  label: 'Short Written Answer',
  defaultGradingMode: 'manual',
  supportsAutoGrading: false,
  createDefaultConfig: () => ({ placeholder: 'Write a concise response…' }),
  createDefaultAnswerKey: () => null,
  createEmptyResponse: () => ({ text: '' }),
  validateConfig: () => null,
});

registerActivityType({
  type: 'long_answer',
  label: 'Long Written Response',
  defaultGradingMode: 'manual',
  supportsAutoGrading: false,
  createDefaultConfig: () => ({ placeholder: 'Write your detailed answer…' }),
  createDefaultAnswerKey: () => null,
  createEmptyResponse: () => ({ text: '' }),
  validateConfig: () => null,
});

registerActivityType({
  type: 'email_draft',
  label: 'Formal Email Draft',
  defaultGradingMode: 'manual',
  supportsAutoGrading: false,
  createDefaultConfig: () => ({ scenarioHint: 'Draft a professional formal email.' }),
  createDefaultAnswerKey: () => null,
  createEmptyResponse: () => ({ to: '', subject: '', body: '' }),
  validateConfig: () => null,
});
