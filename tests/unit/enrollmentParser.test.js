import { describe, expect, it } from 'vitest';
import {
  ENROLLMENT_TEMPLATE_EXAMPLE,
  parseEnrollmentText,
} from '../../src/utils/enrollmentParser.js';

const SAMPLE_BATCHES = [
  { id: 'fb388e68-6308-4cc8-aa89-ad7ccfdd6658', name: 'CO-A', is_active: true },
  { id: 'b-cob', name: 'CO-B', is_active: true },
  { id: 'b-old', name: 'CO-OLD', is_active: false },
];

describe('enrollmentParser (minimal enrollment_number + batch)', () => {
  it('parses the template CSV example with header detection and resolves active batch names', () => {
    const result = parseEnrollmentText(ENROLLMENT_TEMPLATE_EXAMPLE, {
      batches: SAMPLE_BATCHES,
    });

    expect(result.summary).toEqual({
      total: 3,
      valid: 3,
      invalid: 0,
      duplicates: 0,
    });
    expect(result.rows[0]).toMatchObject({
      enrollmentNumber: '246099',
      batchId: 'fb388e68-6308-4cc8-aa89-ad7ccfdd6658',
      batchName: 'CO-A',
      isValid: true,
    });
    expect(result.rows[2].batchId).toBe('b-cob');
  });

  it('supports UUID batch_id and tab-separated rows', () => {
    const raw = 'enrollment_number,batch_id\n246099\tfb388e68-6308-4cc8-aa89-ad7ccfdd6658';
    const result = parseEnrollmentText(raw, { batches: SAMPLE_BATCHES });

    expect(result.summary.valid).toBe(1);
    expect(result.rows[0]).toMatchObject({
      enrollmentNumber: '246099',
      batchId: 'fb388e68-6308-4cc8-aa89-ad7ccfdd6658',
      batchName: 'CO-A',
      isValid: true,
    });
  });

  it('detects missing fields, inactive/unknown batches, intra-file duplicates, and DB duplicates', () => {
    const raw = [
      'enrollment_number,batch_id',
      '246099,CO-A',
      '246099,CO-A',
      '246100,CO-Z',
      '246101,CO-OLD',
      ',CO-A',
      '246102,',
    ].join('\n');

    const result = parseEnrollmentText(raw, {
      batches: SAMPLE_BATCHES,
      existingEnrollments: [{ enrollment_number: '246099' }],
      existingProfiles: [],
    });

    expect(result.summary.total).toBe(6);
    expect(result.summary.valid).toBe(0);
    expect(result.summary.invalid).toBe(6);
    expect(result.summary.duplicates).toBe(2);

    expect(result.rows[0].errors).toContain('Enrollment number already exists in database');
    expect(result.rows[1].errors).toContain('Duplicate enrollment number in import');
    expect(result.rows[2].errors).toContain('Unknown batch "CO-Z"');
    expect(result.rows[3].errors).toContain('Batch "CO-OLD" is inactive');
    expect(result.rows[4].errors).toContain('Missing enrollment number');
    expect(result.rows[5].errors).toContain('Missing batch assignment');
  });

  it('applies defaultBatchId when row contains only enrollment_number', () => {
    const raw = '246200\n246201';
    const result = parseEnrollmentText(raw, {
      batches: SAMPLE_BATCHES,
      defaultBatchId: 'b-cob',
    });

    expect(result.summary.valid).toBe(2);
    expect(result.rows[0].batchId).toBe('b-cob');
    expect(result.rows[0].batchName).toBe('CO-B');
  });
});
