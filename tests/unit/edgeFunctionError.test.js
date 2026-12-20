import { describe, expect, it } from 'vitest';
import { formatEdgeFunctionError } from '../../src/utils/edgeFunctionError.js';

describe('formatEdgeFunctionError', () => {
  it('extracts JSON error and status for FunctionsHttpError', async () => {
    const err = {
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: {
        status: 409,
        json: async () => ({ error: 'An account with this email already exists.' }),
      },
    };
    await expect(formatEdgeFunctionError(err, 'admin-provision-teacher')).resolves.toBe(
      'An account with this email already exists. (HTTP 409)',
    );
  });

  it('reports gateway message for FunctionsRelayError', async () => {
    const err = { name: 'FunctionsRelayError', message: 'Invalid JWT' };
    await expect(formatEdgeFunctionError(err, 'student-onboarding')).resolves.toMatch(
      /Supabase gateway rejected "student-onboarding": Invalid JWT/i,
    );
  });

  it('reports network/CORS deployment diagnostic for FunctionsFetchError', async () => {
    const err = {
      name: 'FunctionsFetchError',
      message: 'Failed to send a request to the Edge Function',
    };
    await expect(formatEdgeFunctionError(err, 'student-onboarding')).resolves.toMatch(
      /Network\/CORS error reaching "student-onboarding"/i,
    );
  });
});
