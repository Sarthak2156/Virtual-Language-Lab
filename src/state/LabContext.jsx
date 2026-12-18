import { createContext, useCallback, useContext, useEffect, useReducer, useState } from 'react';
import { getPracticalById } from '../content/registry.js';
import { calculateResult } from '../engine/scoring.js';
import { clearProgress, loadProgress, saveProgress } from '../engine/storage.js';
import { isSupabaseConfigured } from '../lib/supabaseClient.js';
import {
  completePracticalAttempt,
  createPracticalAttempt,
  fetchStudentDashboardData,
  mapAttemptToLabState,
  saveObjectiveSubmission,
  updatePracticalAttemptProgress,
} from '../services/practicalService.js';
import { INITIAL_LAB_STATE, labReducer } from './labReducer.js';

const LabContext = createContext(null);

function initState() {
  const saved = loadProgress();
  const practical = saved?.activePracticalId
    ? getPracticalById(saved.activePracticalId)
    : null;

  if (saved && practical) {
    const total = practical.assessment?.length ?? 0;
    const maxIndex = total > 0 ? total - 1 : 0;
    const safeIndex = Math.min(Math.max(0, saved.currentQuestionIndex ?? 0), maxIndex);

    return {
      ...INITIAL_LAB_STATE,
      ...saved,
      currentQuestionIndex: safeIndex,
    };
  }
  return INITIAL_LAB_STATE;
}

export function LabProvider({ children, studentId = null, enableCloudSync = isSupabaseConfigured }) {
  const [state, dispatch] = useReducer(labReducer, undefined, initState);
  const [dashboardData, setDashboardData] = useState({
    practicals: [],
    attempts: [],
    latestP3Submissions: [],
    latestP8Submissions: [],
    publishedEvaluations: [],
  });
  const [isDashboardLoading, setIsDashboardLoading] = useState(
    Boolean(enableCloudSync && studentId),
  );
  const [syncError, setSyncError] = useState('');

  const canSyncCloud = Boolean(enableCloudSync && studentId);

  const refreshDashboard = useCallback(async () => {
    if (!canSyncCloud) {
      setIsDashboardLoading(false);
      return null;
    }
    try {
      setIsDashboardLoading(true);
      setSyncError('');
      const data = await fetchStudentDashboardData(studentId);
      setDashboardData(data);
      return data;
    } catch (err) {
      setSyncError(err.message || 'Unable to sync progress with Supabase.');
      return null;
    } finally {
      setIsDashboardLoading(false);
    }
  }, [canSyncCloud, studentId]);

  useEffect(() => {
    refreshDashboard();
  }, [refreshDashboard]);

  useEffect(() => {
    if (!state.activePracticalId) {
      clearProgress();
      return;
    }
    if (state.stage !== 'landing' && state.activePracticalId === 'practical-3') {
      saveProgress(state);
    }
  }, [state]);

  const activePractical = state.activePracticalId
    ? getPracticalById(state.activePracticalId)
    : null;

  const latestCloudP3Attempt =
    dashboardData.attempts.find((a) => a.practical_id === 'practical-3') ?? null;

  const cloudSavedAttempt = mapAttemptToLabState(
    latestCloudP3Attempt,
    dashboardData.latestP3Submissions,
  );

  async function startPractical(practicalId) {
    const practical = getPracticalById(practicalId);
    const maxAttemptNum = dashboardData.attempts
      .filter((a) => a.practical_id === practicalId)
      .reduce((max, a) => Math.max(max, a.attempt_number ?? 0), 0);
    const nextAttemptNumber = maxAttemptNum + 1;

    let attemptId = null;
    if (canSyncCloud && practical) {
      const isPractical8 = practicalId === 'practical-8';
      try {
        setSyncError('');
        const created = await createPracticalAttempt({
          studentId,
          practicalId,
          attemptNumber: nextAttemptNumber,
          autoMaxScore: isPractical8 ? 0 : (practical.assessment?.length ?? 16),
          maxMarks: practical.maxMarks ?? (practical.assessment?.length ?? 16),
        });
        attemptId = created.id;
        await refreshDashboard();
      } catch (err) {
        setSyncError(err.message || 'Started locally; cloud save failed.');
      }
    }

    dispatch({
      type: 'START_PRACTICAL',
      practicalId,
      attemptId,
      attemptNumber: nextAttemptNumber,
    });
  }

  async function resumePractical(savedAttempt) {
    const target = savedAttempt ?? cloudSavedAttempt;
    if (!target || !target.activePracticalId) {
      return;
    }
    const practical = getPracticalById(target.activePracticalId);
    dispatch({
      type: 'RESUME_PRACTICAL',
      savedState: target,
      totalQuestions: practical?.assessment?.length ?? 0,
    });
  }

  async function goToStage(nextStage) {
    dispatch({ type: 'GO_TO_STAGE', stage: nextStage });
    if (nextStage === 'landing') {
      await refreshDashboard();
      return;
    }
    if (canSyncCloud && state.attemptId) {
      try {
        await updatePracticalAttemptProgress(state.attemptId, studentId, {
          currentStage: nextStage,
        });
      } catch (err) {
        setSyncError(err.message || 'Could not update stage progress.');
      }
    }
  }

  async function submitAnswer(question, answer) {
    const nextState = labReducer(state, { type: 'SUBMIT_ANSWER', question, answer });
    if (nextState === state) {
      return;
    }
    dispatch({ type: 'SUBMIT_ANSWER', question, answer });

    const record = nextState.answersByQuestionId[question.id];
    if (canSyncCloud && state.attemptId && record) {
      try {
        const questions = activePractical?.assessment ?? [];
        const summary = calculateResult(questions, nextState.answersByQuestionId, false);
        await saveObjectiveSubmission({
          attemptId: state.attemptId,
          studentId,
          practicalId: state.activePracticalId,
          activityId: question.id,
          record,
        });
        await updatePracticalAttemptProgress(state.attemptId, studentId, {
          autoScore: summary.score,
          percentage: summary.percentage,
        });
      } catch (err) {
        setSyncError(err.message || 'Answer saved locally; cloud sync failed.');
      }
    }
  }

  async function nextQuestion() {
    const total = activePractical?.assessment?.length ?? 0;
    const nextState = labReducer(state, { type: 'NEXT_QUESTION', totalQuestions: total });
    dispatch({ type: 'NEXT_QUESTION', totalQuestions: total });

    if (canSyncCloud && state.attemptId) {
      try {
        await updatePracticalAttemptProgress(state.attemptId, studentId, {
          currentStage: nextState.stage,
          currentQuestionIndex: nextState.currentQuestionIndex,
        });
      } catch (err) {
        setSyncError(err.message || 'Could not sync next question progress.');
      }
    }
  }

  async function completePractical() {
    const questions = activePractical?.assessment ?? [];
    const summary = calculateResult(questions, state.answersByQuestionId, true);
    dispatch({ type: 'COMPLETE_PRACTICAL' });

    if (canSyncCloud && state.attemptId) {
      try {
        await completePracticalAttempt({
          attemptId: state.attemptId,
          studentId,
          autoScore: summary.score,
          autoMaxScore: summary.totalQuestions,
          percentage: summary.percentage,
        });
        await refreshDashboard();
      } catch (err) {
        setSyncError(err.message || 'Completed locally; cloud result sync failed.');
      }
    }
  }

  async function restartPractical(returnToIntro = true) {
    clearProgress();
    if (!returnToIntro) {
      dispatch({ type: 'RESTART_PRACTICAL', returnToIntro: false });
      await refreshDashboard();
      return;
    }

    const practicalId = state.activePracticalId;
    const practical = practicalId ? getPracticalById(practicalId) : null;
    const maxAttemptNum = dashboardData.attempts
      .filter((a) => a.practical_id === practicalId)
      .reduce((max, a) => Math.max(max, a.attempt_number ?? 0), state.attemptNumber ?? 0);
    const nextAttemptNumber = maxAttemptNum + 1;

    let attemptId = null;
    if (canSyncCloud && practical) {
      try {
        const created = await createPracticalAttempt({
          studentId,
          practicalId,
          attemptNumber: nextAttemptNumber,
          autoMaxScore: practical.assessment?.length ?? 16,
          maxMarks: practical.assessment?.length ?? 16,
        });
        attemptId = created.id;
      } catch (err) {
        setSyncError(err.message || 'Restarted locally; cloud sync failed.');
      }
    }

    dispatch({
      type: 'RESTART_PRACTICAL',
      returnToIntro: true,
      attemptId,
      attemptNumber: nextAttemptNumber,
    });
  }

  return (
    <LabContext.Provider
      value={{
        state,
        dispatch,
        activePractical,
        dashboardData,
        cloudSavedAttempt,
        isDashboardLoading,
        syncError,
        refreshDashboard,
        startPractical,
        resumePractical,
        goToStage,
        submitAnswer,
        nextQuestion,
        completePractical,
        restartPractical,
      }}
    >
      {children}
    </LabContext.Provider>
  );
}

export function useLab() {
  const ctx = useContext(LabContext);
  if (!ctx) {
    throw new Error('useLab must be used within a LabProvider');
  }
  return ctx;
}
