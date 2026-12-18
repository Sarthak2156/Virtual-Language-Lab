export const STORAGE_KEY = 'vll_progress_v1';
export const P8_DRAFT_STORAGE_KEY = 'vll_p8_drafts_v1';
export const STORAGE_VERSION = 1;

const VALID_STAGES = new Set([
  'landing',
  'intro',
  'root-words',
  'activities',
  'assignment',
  'result',
]);

/**
 * Safely read and validate saved student progress from localStorage.
 * Returns null if no valid saved state exists or storage is unavailable.
 * @returns {object | null}
 */
export function loadProgress() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      parsed.version !== STORAGE_VERSION ||
      !VALID_STAGES.has(parsed.stage) ||
      !Number.isInteger(parsed.currentQuestionIndex) ||
      parsed.currentQuestionIndex < 0 ||
      !parsed.answersByQuestionId ||
      typeof parsed.answersByQuestionId !== 'object' ||
      Array.isArray(parsed.answersByQuestionId)
    ) {
      return null;
    }

    return {
      attemptId: typeof parsed.attemptId === 'string' ? parsed.attemptId : null,
      attemptNumber:
        Number.isInteger(parsed.attemptNumber) && parsed.attemptNumber >= 1
          ? parsed.attemptNumber
          : 1,
      activePracticalId:
        typeof parsed.activePracticalId === 'string' ? parsed.activePracticalId : null,
      stage: parsed.stage,
      currentQuestionIndex: parsed.currentQuestionIndex,
      answersByQuestionId: parsed.answersByQuestionId,
      isCompleted: Boolean(parsed.isCompleted),
    };
  } catch {
    return null;
  }
}

/**
 * Safely persist current student progress to localStorage.
 * @param {object} state
 * @returns {boolean}
 */
export function saveProgress(state) {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !state) {
      return false;
    }
    const payload = {
      version: STORAGE_VERSION,
      attemptId: state.attemptId ?? null,
      attemptNumber: state.attemptNumber ?? 1,
      activePracticalId: state.activePracticalId ?? null,
      stage: state.stage,
      currentQuestionIndex: state.currentQuestionIndex ?? 0,
      answersByQuestionId: state.answersByQuestionId ?? {},
      isCompleted: Boolean(state.isCompleted),
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * Safely remove saved progress from localStorage (used on confirmed restart).
 * @returns {boolean}
 */
export function clearProgress() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return false;
    }
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(P8_DRAFT_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function loadEmailDrafts(studentId) {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !studentId) {
      return null;
    }
    const raw = window.localStorage.getItem(P8_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.studentId !== studentId || typeof parsed.drafts !== 'object') {
      return null;
    }
    return parsed.drafts;
  } catch {
    return null;
  }
}

export function saveEmailDrafts(studentId, drafts) {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !studentId) {
      return false;
    }
    window.localStorage.setItem(
      P8_DRAFT_STORAGE_KEY,
      JSON.stringify({ studentId, drafts, updatedAt: new Date().toISOString() }),
    );
    return true;
  } catch {
    return false;
  }
}
