import { beforeEach, describe, expect, it } from 'vitest';
import practical3 from '../../src/content/practicals/practical-3.json';
import { getAllPracticals, getPracticalById } from '../../src/content/registry.js';
import {
  buildWordFromAffix,
  normalizeAnswer,
  validateAnswer,
} from '../../src/engine/validation.js';
import { calculateResult, getPerformanceTier } from '../../src/engine/scoring.js';
import { getStageProgress } from '../../src/engine/progress.js';
import {
  STORAGE_KEY,
  clearProgress,
  loadProgress,
  saveProgress,
} from '../../src/engine/storage.js';
import { INITIAL_LAB_STATE, labReducer } from '../../src/state/labReducer.js';

describe('Practical 3 Syllabus Data Integrity', () => {
  it('registers Practical 3 and Practical 8 in the catalogue', () => {
    const all = getAllPracticals();
    expect(all).toHaveLength(2);
    expect(all.map((p) => p.id)).toEqual(['practical-3', 'practical-8']);
    expect(getPracticalById('practical-3').subjectCode).toBe('7G502');
    expect(getPracticalById('practical-8').subjectCode).toBe('7G602');
    expect(getPracticalById('nonexistent')).toBeNull();
  });

  it('contains exactly 20 valid assignment words with meanings and examples', () => {
    expect(practical3.assignment).toHaveLength(20);
    const serials = practical3.assignment.map((w) => w.serialNo);
    expect(serials).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    for (const entry of practical3.assignment) {
      expect(entry.rootWord.trim().length).toBeGreaterThan(0);
      expect(entry.rootMeaning.trim().length).toBeGreaterThan(0);
      expect(entry.affix.trim().length).toBeGreaterThan(0);
      expect(entry.formedWord.trim().length).toBeGreaterThan(0);
      expect(entry.formedMeaning.trim().length).toBeGreaterThan(0);
      expect(entry.exampleSentence.trim().length).toBeGreaterThan(0);
    }
  });

  it('includes all four required interactive activity types', () => {
    const types = new Set(practical3.assessment.map((q) => q.type));
    expect(types.has('word-builder')).toBe(true);
    expect(types.has('mcq')).toBe(true);
    expect(types.has('fill-in-blank')).toBe(true);
    expect(types.has('sentence-completion')).toBe(true);
  });
});

describe('Validation Engine & Invalid Inputs', () => {
  it('builds words cleanly from prefixes and suffixes', () => {
    expect(buildWordFromAffix('possible', 'im-', 'prefix')).toBe('impossible');
    expect(buildWordFromAffix('develop', '-ment', 'suffix')).toBe('development');
    expect(buildWordFromAffix('happy', '', 'prefix')).toBe('');
    expect(buildWordFromAffix('', 'un-', 'prefix')).toBe('');
  });

  it('normalizes whitespace and case for comparisons', () => {
    expect(normalizeAnswer('  UnHappy  ')).toBe('unhappy');
    expect(normalizeAnswer('before   the   root')).toBe('before the root');
    expect(normalizeAnswer(null)).toBe('');
  });

  it('validates all 4 question types and rejects null/empty inputs', () => {
    const wb = practical3.assessment.find((q) => q.type === 'word-builder');
    const mcq = practical3.assessment.find((q) => q.type === 'mcq');
    const fib = practical3.assessment.find((q) => q.type === 'fill-in-blank');
    const sc = practical3.assessment.find((q) => q.type === 'sentence-completion');

    const wbRes = validateAnswer(wb, wb.correctAffix);
    expect(wbRes.isValidInput).toBe(true);
    expect(wbRes.isCorrect).toBe(true);
    expect(wbRes.resultingWord).toBe(wb.expectedWord);
    expect(wbRes.rawInput).toBe(wb.correctAffix);

    expect(validateAnswer(mcq, mcq.correctAnswer).isCorrect).toBe(true);
    expect(validateAnswer(mcq, 'wrong option').isCorrect).toBe(false);

    const fibRes = validateAnswer(fib, `  ${fib.expectedAnswer.toUpperCase()}  `);
    expect(fibRes.isCorrect).toBe(true);
    expect(validateAnswer(fib, 'wrongword').isCorrect).toBe(false);

    expect(validateAnswer(sc, sc.correctAnswer).isCorrect).toBe(true);
    expect(validateAnswer(sc, 'wrongword').isCorrect).toBe(false);

    expect(validateAnswer(fib, '   ').isValidInput).toBe(false);
    expect(validateAnswer(null, 'test').isValidInput).toBe(false);
  });
});

describe('Scoring, Progress & Empty States', () => {
  it('maps performance tiers accurately at all boundaries', () => {
    expect(getPerformanceTier(100)).toBe('Excellent');
    expect(getPerformanceTier(90)).toBe('Excellent');
    expect(getPerformanceTier(89)).toBe('Very Good');
    expect(getPerformanceTier(75)).toBe('Very Good');
    expect(getPerformanceTier(74)).toBe('Good');
    expect(getPerformanceTier(60)).toBe('Good');
    expect(getPerformanceTier(59)).toBe('Needs More Practice');
    expect(getPerformanceTier(0)).toBe('Needs More Practice');
  });

  it('calculates scores cleanly including empty and all-zero attempts', () => {
    const emptyRes = calculateResult([], {}, false);
    expect(emptyRes.totalQuestions).toBe(0);
    expect(emptyRes.score).toBe(0);
    expect(emptyRes.percentage).toBe(0);
    expect(emptyRes.incorrectItems).toEqual([]);

    const q1 = practical3.assessment[0];
    const q2 = practical3.assessment[1];
    const answers = {
      [q1.id]: {
        questionId: q1.id,
        submittedValue: 'im- (impossible)',
        isCorrect: true,
        correctAnswer: 'im- (impossible)',
      },
      [q2.id]: {
        questionId: q2.id,
        submittedValue: 'dis- (diswrite)',
        isCorrect: false,
        correctAnswer: 're- (rewrite)',
      },
      'stale-deleted-question': {
        questionId: 'stale-deleted-question',
        isCorrect: true,
      },
    };

    const result = calculateResult([q1, q2], answers, true);
    expect(result.score).toBe(1);
    expect(result.attemptedCount).toBe(2);
    expect(result.correctCount).toBe(1);
    expect(result.incorrectCount).toBe(1);
    expect(result.percentage).toBe(50);
    expect(result.performanceLabel).toBe('Needs More Practice');
    expect(result.incorrectItems).toHaveLength(1);
    expect(result.incorrectItems[0].question.id).toBe(q2.id);
  });

  it('computes bounded progress across all stages', () => {
    expect(getStageProgress('landing', 0, 16, 0).percentage).toBe(0);
    expect(getStageProgress('intro', 0, 16, 0)).toMatchObject({
      questionLabel: null,
      percentage: 10,
    });
    expect(getStageProgress('root-words', 0, 16, 0)).toMatchObject({
      questionLabel: null,
      percentage: 20,
    });
    expect(getStageProgress('activities', 0, 16, 0)).toMatchObject({
      questionLabel: 'Question 1 of 16',
      percentage: 20,
    });
    expect(getStageProgress('activities', 99, 16, 99)).toMatchObject({
      questionLabel: 'Question 16 of 16',
      percentage: 85,
    });
    expect(getStageProgress('activities', 0, 0, 0).questionLabel).toBeNull();
    expect(getStageProgress('assignment', 0, 16, 16).percentage).toBe(92);
    expect(getStageProgress('result', 0, 16, 16).percentage).toBe(100);
  });
});

describe('State Reducer & localStorage Validation', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('prevents duplicate and empty submissions and handles full restart', () => {
    const question = practical3.assessment[0];
    let state = labReducer(INITIAL_LAB_STATE, {
      type: 'START_PRACTICAL',
      practicalId: 'practical-3',
    });

    // Empty submission ignored
    const afterEmpty = labReducer(state, {
      type: 'SUBMIT_ANSWER',
      question,
      answer: '   ',
    });
    expect(afterEmpty.answersByQuestionId).toEqual({});

    state = labReducer(state, {
      type: 'SUBMIT_ANSWER',
      question,
      answer: question.correctAffix,
    });
    const firstAnswers = state.answersByQuestionId;

    // Duplicate submission ignored
    const nextState = labReducer(state, {
      type: 'SUBMIT_ANSWER',
      question,
      answer: 'un-',
    });
    expect(nextState.answersByQuestionId).toBe(firstAnswers);

    // Restart resets everything
    const restarted = labReducer(state, {
      type: 'RESTART_PRACTICAL',
      returnToIntro: true,
    });
    expect(restarted).toEqual({
      ...INITIAL_LAB_STATE,
      activePracticalId: 'practical-3',
      stage: 'intro',
    });
  });

  it('rejects corrupt, array, float, and invalid localStorage payloads safely', () => {
    expect(loadProgress()).toBeNull();

    saveProgress({
      activePracticalId: 'practical-3',
      stage: 'activities',
      currentQuestionIndex: 4,
      answersByQuestionId: { 'q-wb-1': { isCorrect: true } },
      isCompleted: false,
    });
    expect(loadProgress()).toMatchObject({
      activePracticalId: 'practical-3',
      stage: 'activities',
      currentQuestionIndex: 4,
    });

    // Corrupt JSON
    window.localStorage.setItem(STORAGE_KEY, '{not-valid-json');
    expect(loadProgress()).toBeNull();

    // Wrong version
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 99,
        stage: 'activities',
        currentQuestionIndex: 0,
        answersByQuestionId: {},
      }),
    );
    expect(loadProgress()).toBeNull();

    // Float index
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        stage: 'activities',
        currentQuestionIndex: 1.5,
        answersByQuestionId: {},
      }),
    );
    expect(loadProgress()).toBeNull();

    // Array instead of object for answersByQuestionId
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        stage: 'activities',
        currentQuestionIndex: 0,
        answersByQuestionId: [],
      }),
    );
    expect(loadProgress()).toBeNull();

    clearProgress();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
