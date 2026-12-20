import { validateAnswer } from '../engine/validation.js';

export const INITIAL_LAB_STATE = {
  attemptId: null,
  attemptNumber: 1,
  activePracticalId: null,
  stage: 'landing',
  currentQuestionIndex: 0,
  answersByQuestionId: {},
  isCompleted: false,
};

/**
 * Pure reducer governing Virtual Language Lab navigation, answer submission,
 * duplicate-submission prevention, and full attempt reset.
 * @param {object} state
 * @param {object} action
 * @returns {object}
 */
export function labReducer(state, action) {
  switch (action.type) {
    case 'START_PRACTICAL': {
      return {
        ...INITIAL_LAB_STATE,
        activePracticalId: action.practicalId,
        attemptId: action.attemptId ?? null,
        attemptNumber: action.attemptNumber ?? 1,
        stage: 'intro',
      };
    }

    case 'RESUME_PRACTICAL': {
      if (!action.savedState || !action.savedState.activePracticalId) {
        return state;
      }
      const total = Math.max(0, action.totalQuestions ?? 0);
      const maxIndex = total > 0 ? total - 1 : 0;
      const safeIndex = Math.min(
        Math.max(0, action.savedState.currentQuestionIndex ?? 0),
        maxIndex,
      );
      return {
        ...INITIAL_LAB_STATE,
        ...action.savedState,
        currentQuestionIndex: safeIndex,
      };
    }

    case 'GO_TO_STAGE': {
      return {
        ...state,
        stage: action.stage,
        isCompleted: action.stage === 'result' ? true : state.isCompleted,
      };
    }

    case 'SUBMIT_ANSWER': {
      const { question, answer } = action;
      if (!question || state.answersByQuestionId[question.id]) {
        // Guard against duplicate submissions on the same question (PRD NFR-06)
        return state;
      }
      const validation = validateAnswer(question, answer);
      if (!validation.isValidInput) {
        return state;
      }
      return {
        ...state,
        answersByQuestionId: {
          ...state.answersByQuestionId,
          [question.id]: {
            questionId: question.id,
            rawInput: validation.rawInput ?? String(answer ?? '').trim(),
            submittedValue: validation.submittedValue,
            isCorrect: validation.isCorrect,
            correctAnswer: validation.correctAnswer,
            resultingWord: validation.resultingWord ?? '',
            resultingMeaning: validation.resultingMeaning ?? '',
            explanation: validation.explanation,
          },
        },
      };
    }

    case 'PREVIOUS_QUESTION': {
      return {
        ...state,
        currentQuestionIndex: Math.max(0, state.currentQuestionIndex - 1),
      };
    }

    case 'NEXT_QUESTION': {
      const total = Math.max(0, action.totalQuestions ?? 0);
      const nextIndex = state.currentQuestionIndex + 1;
      if (nextIndex >= total) {
        return {
          ...state,
          stage: 'assignment',
        };
      }
      return {
        ...state,
        currentQuestionIndex: nextIndex,
      };
    }

    case 'COMPLETE_PRACTICAL': {
      return {
        ...state,
        stage: 'result',
        isCompleted: true,
      };
    }

    case 'RESTART_PRACTICAL': {
      const targetStage = action.returnToIntro ? 'intro' : 'landing';
      return {
        ...INITIAL_LAB_STATE,
        activePracticalId: action.returnToIntro ? state.activePracticalId : null,
        attemptId: action.attemptId ?? null,
        attemptNumber: action.attemptNumber ?? state.attemptNumber ?? 1,
        stage: targetStage,
      };
    }

    default:
      return state;
  }
}
