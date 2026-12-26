import { describe, expect, it } from 'vitest';
import {
  getActivityType,
  gradeObjectiveActivity,
  isResponseProvided,
  listActivityTypes,
  listBuilderActivityTypes,
  nextAvailableOptionId,
  registerActivityType,
  validatePracticalVersionForPublish,
} from '../../src/features/practical-engine/activityRegistry.js';

describe('Data-Driven Practical Engine & Activity Registry', () => {
  it('registers Phase 1 builder types and built-in activity types', () => {
    const builderTypes = listBuilderActivityTypes().map((t) => t.type);
    expect(builderTypes).toEqual([
      'single_choice',
      'multiple_choice',
      'short_answer',
      'long_answer',
      'image_upload',
      'audio_upload',
      'video_upload',
    ]);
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
      'Add at least one question before publishing.',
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

    // practical_type alignment and rubric criteria validation
    expect(
      validatePracticalVersionForPublish({ title: 'Obj', practical_type: 'objective', max_marks: 5 }, [valid[1]]).join(' '),
    ).toMatch(/cannot contain manual-graded/i);
    expect(
      validatePracticalVersionForPublish({ title: 'Rub', practical_type: 'written', max_marks: 5 }, [
        {
          sort_order: 1,
          activity_type: 'long_answer',
          grading_mode: 'manual',
          prompt: 'Essay',
          max_marks: 5,
          config_json: { rubric: [{ id: 'c1', label: 'Clarity', maxMarks: 6 }] },
          answer_key_json: null,
        },
      ]).join(' '),
    ).toMatch(/exceeds question max marks/i);

    // isResponseProvided checks for required vs optional validation
    expect(isResponseProvided({ activity_type: 'single_choice' }, { selectedOptionId: 'a' })).toBe(true);
    expect(isResponseProvided({ activity_type: 'single_choice' }, { selectedOptionId: '' })).toBe(false);
    expect(isResponseProvided({ activity_type: 'multiple_choice' }, { selectedOptionIds: ['a', 'b'] })).toBe(true);
    expect(isResponseProvided({ activity_type: 'multiple_choice' }, { selectedOptionIds: [] })).toBe(false);
    expect(isResponseProvided({ activity_type: 'short_answer' }, { text: 'Answer' })).toBe(true);
    expect(isResponseProvided({ activity_type: 'long_answer' }, { text: '   ' })).toBe(false);

    // Blank MCQ options, duplicate option IDs, missing IDs, and invalid answer-key references
    expect(
      validatePracticalVersionForPublish({ title: 'Blank Opt', max_marks: 2 }, [
        {
          sort_order: 1,
          activity_type: 'single_choice',
          grading_mode: 'auto',
          prompt: 'Q1',
          max_marks: 2,
          config_json: { options: [{ id: 'a', text: 'Valid' }, { id: 'b', text: '   ' }] },
          answer_key_json: { correctOptionId: 'a' },
        },
      ]).join(' '),
    ).toMatch(/cannot have blank option text/i);

    expect(
      validatePracticalVersionForPublish({ title: 'Dup ID', max_marks: 2 }, [
        {
          sort_order: 1,
          activity_type: 'multiple_choice',
          grading_mode: 'auto',
          prompt: 'Q1',
          max_marks: 2,
          config_json: { options: [{ id: 'a', text: 'One' }, { id: 'A', text: 'Two' }] },
          answer_key_json: { correctOptionIds: ['a'] },
        },
      ]).join(' '),
    ).toMatch(/duplicate option IDs/i);

    expect(
      validatePracticalVersionForPublish({ title: 'Bad Key', max_marks: 2 }, [
        {
          sort_order: 1,
          activity_type: 'multiple_choice',
          grading_mode: 'auto',
          prompt: 'Q1',
          max_marks: 2,
          config_json: { options: [{ id: 'a', text: 'One' }, { id: 'b', text: 'Two' }] },
          answer_key_json: { correctOptionIds: ['z'] },
        },
      ]).join(' '),
    ).toMatch(/unknown option/i);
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

  it('allocates unique option IDs without collisions when options are removed and added', () => {
    expect(nextAvailableOptionId([{ id: 'a' }, { id: 'b' }, { id: 'c' }])).toBe('d');
    // Removing 'b' leaves ['a', 'c']; next ID must NOT collide with 'c'
    expect(nextAvailableOptionId([{ id: 'a' }, { id: 'c' }])).toBe('b');
    // If a..z are all used, falls back to opt1, opt2, ...
    const alphabet = Array.from({ length: 26 }, (_, i) => ({ id: String.fromCharCode(97 + i) }));
    expect(nextAvailableOptionId(alphabet)).toBe('opt1');
    expect(nextAvailableOptionId([...alphabet, { id: 'opt1' }])).toBe('opt2');
  });

  it('registers student media answer types with manual grading and fileId response validation', () => {
    for (const [type, expectedKind] of [
      ['image_upload', 'image'],
      ['audio_upload', 'audio'],
      ['video_upload', 'video'],
    ]) {
      const def = getActivityType(type);
      expect(def).toBeTruthy();
      expect(def.defaultGradingMode).toBe('manual');
      expect(def.supportsAutoGrading).toBe(false);
      expect(def.builderEnabled).toBe(true);
      expect(def.createEmptyResponse()).toEqual({
        fileId: '',
        mediaId: '',
        mediaKind: expectedKind,
        fileName: '',
        mimeType: '',
      });

      // Empty or missing fileId is unanswered
      expect(isResponseProvided({ activity_type: type }, null)).toBe(false);
      expect(isResponseProvided({ activity_type: type }, {})).toBe(false);
      expect(isResponseProvided({ activity_type: type }, def.createEmptyResponse())).toBe(false);
      expect(isResponseProvided({ activity_type: type }, { fileId: '   ' })).toBe(false);

      // Response with fileId is answered
      expect(
        isResponseProvided(
          { activity_type: type },
          { fileId: '11111111-1111-4111-8111-111111111111', mediaId: '11111111-1111-4111-8111-111111111111' },
        ),
      ).toBe(true);

      // Auto-grading is rejected at publish validation
      const autoErrors = validatePracticalVersionForPublish(
        { title: 'Media Auto Test', practical_type: 'mixed', max_marks: 5 },
        [
          {
            sort_order: 1,
            activity_type: type,
            grading_mode: 'auto',
            prompt: 'Upload your response',
            max_marks: 5,
            config_json: def.createDefaultConfig(),
            answer_key_json: null,
          },
        ],
      );
      expect(autoErrors.join(' ')).toMatch(/does not support auto-grading/i);

      // Manual grading passes publish validation
      const manualErrors = validatePracticalVersionForPublish(
        { title: 'Media Manual Test', practical_type: 'written', max_marks: 5 },
        [
          {
            sort_order: 1,
            activity_type: type,
            grading_mode: 'manual',
            prompt: 'Upload your response',
            max_marks: 5,
            config_json: def.createDefaultConfig(),
            answer_key_json: null,
          },
        ],
      );
      expect(manualErrors).toEqual([]);
      expect(gradeObjectiveActivity({ activity_type: type, grading_mode: 'manual', max_marks: 5 }, { fileId: 'abc' })).toEqual({
        isCorrect: null,
        autoMarks: null,
      });
    }
  });
});
