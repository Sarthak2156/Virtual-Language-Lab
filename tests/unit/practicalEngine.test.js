import { describe, expect, it } from 'vitest';
import {
  getActivityType,
  gradeObjectiveActivity,
  listActivityTypes,
  registerActivityType,
  validatePracticalVersionForPublish,
} from '../../src/features/practical-engine/activityRegistry.js';

describe('Data-Driven Practical Engine & Activity Registry', () => {
  it('registers all 6 built-in activity types', () => {
    const types = listActivityTypes().map((t) => t.type);
    expect(types).toEqual(
      expect.arrayContaining([
        'single_choice',
        'multiple_choice',
        'command_text',
        'short_answer',
        'long_answer',
        'email_draft',
      ]),
    );
  });

  it('validates publish-time rules (non-empty activities, answer keys, marks sum)', () => {
    const baseVersion = { title: 'Practical 99 — Linux Basics', max_marks: 10 };
    expect(validatePracticalVersionForPublish(baseVersion, [])).toContain(
      'Add at least one activity before publishing.',
    );

    const missingKey = [
      {
        sort_order: 1,
        activity_type: 'single_choice',
        grading_mode: 'auto',
        prompt: 'Pick one',
        max_marks: 10,
        config_json: { options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] },
        answer_key_json: null,
      },
    ];
    expect(validatePracticalVersionForPublish(baseVersion, missingKey).join(' ')).toMatch(/correctOptionId/i);

    const badSum = [
      {
        sort_order: 1,
        activity_type: 'short_answer',
        grading_mode: 'manual',
        prompt: 'Explain grep',
        max_marks: 4,
        config_json: {},
        answer_key_json: null,
      },
    ];
    expect(validatePracticalVersionForPublish(baseVersion, badSum).join(' ')).toMatch(/must equal practical max marks/i);

    const valid = [
      {
        sort_order: 1,
        activity_type: 'single_choice',
        grading_mode: 'auto',
        prompt: 'Which flag lists hidden files?',
        max_marks: 5,
        config_json: { options: [{ id: 'a', text: '-a' }, { id: 'b', text: '-x' }] },
        answer_key_json: { correctOptionId: 'a' },
      },
      {
        sort_order: 2,
        activity_type: 'long_answer',
        grading_mode: 'manual',
        prompt: 'Describe file permissions.',
        max_marks: 5,
        config_json: {},
        answer_key_json: null,
      },
    ];
    expect(validatePracticalVersionForPublish(baseVersion, valid)).toEqual([]);
  });

  it('deterministically auto-grades objective activities and skips manual ones', () => {
    const sc = {
      activity_type: 'single_choice',
      grading_mode: 'auto',
      max_marks: 2,
      answer_key_json: { correctOptionId: 'b' },
    };
    expect(gradeObjectiveActivity(sc, { selectedOptionId: 'b' })).toEqual({ isCorrect: true, autoMarks: 2 });
    expect(gradeObjectiveActivity(sc, { selectedOptionId: 'a' })).toEqual({ isCorrect: false, autoMarks: 0 });
    expect(gradeObjectiveActivity(sc, {})).toEqual({ isCorrect: false, autoMarks: 0 });
    expect(gradeObjectiveActivity(sc, { selectedOptionId: 123 })).toEqual({ isCorrect: false, autoMarks: 0 });

    const mc = {
      activity_type: 'multiple_choice',
      grading_mode: 'auto',
      max_marks: 4,
      answer_key_json: { correctOptionIds: ['a', 'c'] },
    };
    expect(gradeObjectiveActivity(mc, { selectedOptionIds: ['c', 'a'] })).toEqual({ isCorrect: true, autoMarks: 4 });
    expect(gradeObjectiveActivity(mc, { selectedOptionIds: ['a'] })).toEqual({ isCorrect: false, autoMarks: 0 });

    const cmd = {
      activity_type: 'command_text',
      grading_mode: 'auto',
      max_marks: 3,
      answer_key_json: { acceptedAnswers: ['ls -la', 'ls -al'], caseSensitive: false },
    };
    expect(gradeObjectiveActivity(cmd, { text: '  LS -LA ' })).toEqual({ isCorrect: true, autoMarks: 3 });
    expect(gradeObjectiveActivity(cmd, { text: 'rm -rf' })).toEqual({ isCorrect: false, autoMarks: 0 });

    const manual = { activity_type: 'short_answer', grading_mode: 'manual', max_marks: 5 };
    expect(gradeObjectiveActivity(manual, { text: 'Anything' })).toEqual({ isCorrect: null, autoMarks: null });
  });

  it('supports registering an isolated new activity type without breaking existing types', () => {
    registerActivityType({
      type: 'mock_numeric_range',
      label: 'Numeric Range (Test Extension)',
      defaultGradingMode: 'auto',
      supportsAutoGrading: true,
      validateConfig: () => null,
      grade: (key, resp) => Number(resp.value) >= Number(key.min) && Number(resp.value) <= Number(key.max),
    });

    expect(getActivityType('mock_numeric_range')).toBeTruthy();
    expect(
      gradeObjectiveActivity(
        { activity_type: 'mock_numeric_range', grading_mode: 'auto', max_marks: 2, answer_key_json: { min: 10, max: 20 } },
        { value: 15 },
      ),
    ).toEqual({ isCorrect: true, autoMarks: 2 });

    // Existing built-in activity still works identically
    expect(
      gradeObjectiveActivity(
        { activity_type: 'single_choice', grading_mode: 'auto', max_marks: 1, answer_key_json: { correctOptionId: 'a' } },
        { selectedOptionId: 'a' },
      ),
    ).toEqual({ isCorrect: true, autoMarks: 1 });
  });
});
