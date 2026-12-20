import { describe, expect, it } from 'vitest';
import {
  generateTempPassword,
  normalizeEmail,
  normalizeEnrollment,
  validateMarksRange,
  validateStrongPassword,
} from '../../src/lib/validation.js';

describe('V2 validation helpers', () => {
  it('normalizes email and enrollment numbers consistently', () => {
    expect(normalizeEmail('  User@College.EDU ')).toBe('user@college.edu');
    expect(normalizeEnrollment('  246009a ')).toBe('246009A');
  });

  it('enforces strong password rules and forbids identifier reuse', () => {
    expect(validateStrongPassword('short')).toMatch(/8 and 128/i);
    expect(validateStrongPassword('alllowercase1!')).toMatch(/uppercase/i);
    expect(validateStrongPassword('ALLUPPERCASE1!')).toMatch(/lowercase/i);
    expect(validateStrongPassword('NoDigitsHere!')).toMatch(/number/i);
    expect(validateStrongPassword('NoSpecial1234')).toMatch(/special/i);
    expect(validateStrongPassword('246009Aa!', ['246009Aa!'])).toMatch(/enrollment number or email/i);
    expect(validateStrongPassword('Strong@2026', ['246009', 'user@college.edu'])).toBeNull();
  });

  it('validates marks range accurately', () => {
    expect(validateMarksRange(-1, 10)).toMatch(/between 0 and 10/i);
    expect(validateMarksRange(11, 10)).toMatch(/between 0 and 10/i);
    expect(validateMarksRange(0, 10)).toBeNull();
    expect(validateMarksRange(7.5, 10)).toBeNull();
  });

  it('generates temporary passwords that satisfy the strong password policy', () => {
    const temp = generateTempPassword();
    expect(validateStrongPassword(temp, [])).toBeNull();
  });
});
