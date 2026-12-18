import practical3 from './practicals/practical-3.json';
import practical8 from './practicals/practical-8.json';

/**
 * Central catalogue of syllabus practicals.
 * Add future 7G502 / 7G602 practical JSON modules here.
 */
const PRACTICALS = [practical3, practical8];

/**
 * Return all registered practical definitions.
 * @returns {Array<object>}
 */
export function getAllPracticals() {
  return PRACTICALS;
}

/**
 * Look up a practical definition by its unique ID.
 * @param {string} practicalId
 * @returns {object | null}
 */
export function getPracticalById(practicalId) {
  return PRACTICALS.find((item) => item.id === practicalId) ?? null;
}
