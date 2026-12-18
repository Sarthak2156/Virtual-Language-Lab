const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const EMPTY_EMAIL_DRAFT = {
  recipient: '',
  subject: '',
  greeting: '',
  body: '',
  closing: '',
};

export const VALIDATION_DISCLAIMER =
  'Automatic validation checks field completeness and email format only. It does not evaluate writing quality, tone, or etiquette — your teacher will review and award marks.';

/**
 * Perform basic automatic field validation on a single formal email draft.
 * Does NOT claim to grade writing quality or communication effectiveness.
 * @param {object} draft
 * @returns {{ isValid: boolean, errors: Record<string, string>, checkedFields: number, passedFields: number }}
 */
export function validateEmailDraft(draft) {
  const safe = draft && typeof draft === 'object' ? draft : EMPTY_EMAIL_DRAFT;
  const errors = {};

  const recipient = String(safe.recipient ?? '').trim();
  const subject = String(safe.subject ?? '').trim();
  const greeting = String(safe.greeting ?? '').trim();
  const body = String(safe.body ?? '').trim();
  const closing = String(safe.closing ?? '').trim();

  if (!recipient) {
    errors.recipient = 'Recipient email address is required.';
  } else if (!EMAIL_REGEX.test(recipient)) {
    errors.recipient = 'Enter a valid email address (for example, name@company.com).';
  }

  if (!subject) {
    errors.subject = 'Subject line is required.';
  } else if (subject.length < 5) {
    errors.subject = 'Subject line should be descriptive (at least 5 characters).';
  }

  if (!greeting) {
    errors.greeting = 'Formal greeting is required (for example, Dear Sir/Madam,).';
  } else if (greeting.length < 4) {
    errors.greeting = 'Please write a complete formal greeting.';
  }

  if (!body) {
    errors.body = 'Email body is required.';
  } else if (body.length < 30) {
    errors.body = 'Please write a complete formal message (at least 30 characters).';
  }

  if (!closing) {
    errors.closing = 'Formal closing and sign-off are required (for example, Yours sincerely, Name).';
  } else if (closing.length < 5) {
    errors.closing = 'Please include both closing phrase and your name.';
  }

  const checkedFields = 5;
  const passedFields = checkedFields - Object.keys(errors).length;

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    checkedFields,
    passedFields,
  };
}

/**
 * Sum rubric marks awarded across criteria cleanly and cap within configured max.
 * @param {Array<{ id: string, label: string, maxScore: number }>} rubricCriteria
 * @param {Record<string, number>} scoresByCriterion
 * @returns {{ totalAwarded: number, totalMax: number }}
 */
export function calculateRubricTotal(rubricCriteria, scoresByCriterion) {
  const criteria = Array.isArray(rubricCriteria) ? rubricCriteria : [];
  const scores = scoresByCriterion && typeof scoresByCriterion === 'object' ? scoresByCriterion : {};

  let totalAwarded = 0;
  let totalMax = 0;

  for (const item of criteria) {
    const maxScore = Math.max(0, Number(item.maxScore) || 0);
    const raw = Number(scores[item.id]);
    const clamped = Number.isFinite(raw) ? Math.min(maxScore, Math.max(0, raw)) : 0;
    totalAwarded += clamped;
    totalMax += maxScore;
  }

  return {
    totalAwarded: Math.round(totalAwarded * 100) / 100,
    totalMax: Math.round(totalMax * 100) / 100,
  };
}
