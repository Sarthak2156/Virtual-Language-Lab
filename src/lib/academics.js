export const DEPARTMENTS = [
  'Automobile Engineering',
  'Civil Engineering',
  'Computer Engineering',
  'Dress Designing and Garment Manufacturing',
  'Electrical Engineering',
  'Electronic and Telecommunication Engineering',
  'Information Technology',
  'Mechanical Engineering',
  'Artificial Intelligence & Machine Learning',
  'Science and Humanities',
  'Applied Mechanics',
  'Workshop',
];

export const BRANCHES = [
  'Automobile Engineering',
  'Civil Engineering',
  'Computer Engineering',
  'Dress Designing and Garment Manufacturing',
  'Electrical Engineering',
  'Electronic and Telecommunication Engineering',
  'Information Technology',
  'Mechanical Engineering',
  'Artificial Intelligence & Machine Learning',
  'First Year / Common',
];

export function composeFullName({ firstName = '', middleName = '', surname = '' }) {
  return [firstName, middleName, surname]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(' ');
}

export function splitFullName(fullName = '', enrollmentNumber = '') {
  const clean = String(fullName ?? '').trim();
  const roll = String(enrollmentNumber ?? '').trim();
  if (!clean || (roll && clean.toUpperCase() === roll.toUpperCase())) {
    return { firstName: '', middleName: '', surname: '' };
  }
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return { firstName: parts[0], middleName: '', surname: '' };
  }
  if (parts.length === 2) {
    return { firstName: parts[0], middleName: '', surname: parts[1] };
  }
  return {
    firstName: parts[0],
    middleName: parts.slice(1, -1).join(' '),
    surname: parts[parts.length - 1],
  };
}

export function isProfileComplete(profile) {
  if (!profile) return false;
  if (typeof profile.profile_completed === 'boolean') {
    return profile.profile_completed;
  }
  const hasFirst = Boolean(String(profile.first_name ?? '').trim());
  const hasSurname = Boolean(String(profile.surname ?? '').trim());
  const hasDept = profile.role === 'student' || Boolean(String(profile.department ?? '').trim());
  const hasBranch = Boolean(String(profile.branch ?? '').trim());
  const hasStaffEmail = profile.role === 'student' || Boolean(String(profile.email ?? '').trim());
  return hasFirst && hasSurname && hasDept && hasBranch && hasStaffEmail;
}
