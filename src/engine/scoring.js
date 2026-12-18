/**
 * Map a percentage score (0-100) to the PRD FR-12 performance tier label.
 * @param {number} percentage
 * @returns {'Excellent' | 'Very Good' | 'Good' | 'Needs More Practice'}
 */
export function getPerformanceTier(percentage) {
  if (percentage >= 90) return 'Excellent';
  if (percentage >= 75) return 'Very Good';
  if (percentage >= 60) return 'Good';
  return 'Needs More Practice';
}

/**
 * Calculate the assessment score summary strictly from scored questions.
 * Unscored stages (intro, root words, 20-word assignment) never affect the score.
 * @param {Array<object>} questions
 * @param {Record<string, object>} answersByQuestionId
 * @param {boolean} isCompleted
 * @returns {object}
 */
export function calculateResult(questions, answersByQuestionId, isCompleted = false) {
  const safeQuestions = Array.isArray(questions) ? questions : [];
  const safeAnswers = answersByQuestionId && typeof answersByQuestionId === 'object' ? answersByQuestionId : {};

  let correctCount = 0;
  let incorrectCount = 0;
  let attemptedCount = 0;
  const incorrectItems = [];

  for (const question of safeQuestions) {
    const record = safeAnswers[question.id];
    if (!record) {
      continue;
    }
    attemptedCount += 1;
    if (record.isCorrect) {
      correctCount += 1;
    } else {
      incorrectCount += 1;
      incorrectItems.push({ question, record });
    }
  }

  const totalQuestions = safeQuestions.length;
  const score = correctCount; // 1 point per correct answer, 0 for incorrect/unanswered
  const percentage = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  return {
    totalQuestions,
    attemptedCount,
    correctCount,
    incorrectCount,
    score,
    percentage,
    performanceLabel: getPerformanceTier(percentage),
    isCompleted: Boolean(isCompleted),
    incorrectItems,
  };
}
