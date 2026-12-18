const STAGE_LABELS = {
  landing: 'Home',
  intro: 'Step 1 of 4: Introduction',
  'root-words': 'Step 2 of 4: Root Words',
  activities: 'Step 3 of 4: Interactive Practice',
  assignment: 'Step 4 of 4: 20-Word Assignment',
  result: 'Practical Completed',
};

/**
 * Compute stage and question-level progress for the header indicator.
 * Keeps question count bounded within configured limits and avoids counting
 * reading sections as scored questions.
 * @param {string} stage
 * @param {number} currentQuestionIndex
 * @param {number} totalQuestions
 * @param {number} answeredCount
 * @returns {{ stageLabel: string, questionLabel: string | null, percentage: number }}
 */
export function getStageProgress(stage, currentQuestionIndex, totalQuestions, answeredCount) {
  const stageLabel = STAGE_LABELS[stage] ?? 'Practical 3';

  if (stage === 'intro') {
    return { stageLabel, questionLabel: null, percentage: 10 };
  }

  if (stage === 'root-words') {
    return { stageLabel, questionLabel: null, percentage: 20 };
  }

  if (stage === 'activities') {
    const safeTotal = Math.max(0, totalQuestions);
    const boundedIndex = safeTotal > 0 ? Math.min(currentQuestionIndex + 1, safeTotal) : 0;
    const boundedAnswered = safeTotal > 0 ? Math.min(Math.max(0, answeredCount), safeTotal) : 0;
    const activityProgress = safeTotal > 0 ? Math.round((boundedAnswered / safeTotal) * 65) : 0;
    return {
      stageLabel,
      questionLabel: safeTotal > 0 ? `Question ${boundedIndex} of ${safeTotal}` : null,
      percentage: Math.min(85, 20 + activityProgress),
    };
  }

  if (stage === 'assignment') {
    return { stageLabel, questionLabel: '20 Mandatory Words', percentage: 92 };
  }

  if (stage === 'result') {
    return { stageLabel, questionLabel: null, percentage: 100 };
  }

  return { stageLabel, questionLabel: null, percentage: 0 };
}
