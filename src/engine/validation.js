/**
 * Normalize text answers by trimming outer whitespace, collapsing internal
 * spaces, and converting to lowercase for reliable comparison.
 * @param {string} value
 * @returns {string}
 */
export function normalizeAnswer(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Strip hyphen markers from an affix (e.g. "un-" -> "un", "-ful" -> "ful")
 * and combine it with the root word.
 * @param {string} rootWord
 * @param {string} affix
 * @param {'prefix' | 'suffix'} affixType
 * @returns {string}
 */
export function buildWordFromAffix(rootWord, affix, affixType) {
  const cleanAffix = String(affix ?? '').replace(/^-+|-+$/g, '');
  if (!cleanAffix || !rootWord) {
    return '';
  }
  return affixType === 'prefix' ? `${cleanAffix}${rootWord}` : `${rootWord}${cleanAffix}`;
}

/**
 * Validate a student's submitted answer against a structured question item.
 * Pure function with no UI or state side effects.
 * @param {object} question
 * @param {string} rawAnswer
 * @returns {object}
 */
export function validateAnswer(question, rawAnswer) {
  if (!question) {
    return {
      isValidInput: false,
      isCorrect: false,
      submittedValue: '',
      correctAnswer: '',
      explanation: '',
    };
  }

  const trimmed = String(rawAnswer ?? '').trim();
  if (!trimmed) {
    return {
      isValidInput: false,
      isCorrect: false,
      submittedValue: '',
      correctAnswer: question.expectedWord ?? question.expectedAnswer ?? question.correctAnswer ?? '',
      explanation: question.explanation ?? '',
    };
  }

  if (question.type === 'word-builder') {
    const formedWord = buildWordFromAffix(question.rootWord, trimmed, question.affixType);
    const normalizedInput = normalizeAnswer(trimmed);
    const isCorrect =
      normalizedInput === normalizeAnswer(question.correctAffix) ||
      normalizedInput === normalizeAnswer(question.expectedWord);

    return {
      isValidInput: true,
      isCorrect,
      rawInput: trimmed,
      submittedValue: formedWord ? `${trimmed} (${formedWord})` : trimmed,
      correctAnswer: `${question.correctAffix} (${question.expectedWord})`,
      resultingWord: question.expectedWord,
      resultingMeaning: question.resultingMeaning ?? '',
      explanation: question.explanation ?? '',
    };
  }

  if (question.type === 'fill-in-blank') {
    const normalizedInput = normalizeAnswer(trimmed);
    const validTargets = [
      question.expectedAnswer,
      ...(Array.isArray(question.acceptableAnswers) ? question.acceptableAnswers : []),
    ].map(normalizeAnswer);

    return {
      isValidInput: true,
      isCorrect: validTargets.includes(normalizedInput),
      submittedValue: trimmed,
      correctAnswer: question.expectedAnswer,
      explanation: question.explanation ?? '',
    };
  }

  // Handles 'mcq' and 'sentence-completion'
  const isCorrect = normalizeAnswer(trimmed) === normalizeAnswer(question.correctAnswer);
  return {
    isValidInput: true,
    isCorrect,
    submittedValue: trimmed,
    correctAnswer: question.correctAnswer,
    explanation: question.explanation ?? '',
  };
}
