import { describe, expect, it } from 'vitest';
import { buildCredentialsCsv, parseBulkStudentText } from '../../src/lib/bulkStudentParser.js';

describe('Bulk Student Pre-Enrollment Parser (Enrollment Numbers Only)', () => {
  const batches = [
    { id: 'b-s1', name: 'S1', is_active: true },
    { id: 'b-old', name: 'OLD', is_active: false },
  ];
  const existingProfiles = [
    { id: 'p1', enrollment_number: 'CO24001', email: 'existing@college.edu' },
  ];

  it('detects single-column enrollment numbers, ignores blanks, detects duplicates/existing, and assigns Default Target Batch', () => {
    const input = [
      '  co24002  ',
      '',
      'CO24003',
      'CO24001',
      'CO24002',
      'bad@email',
    ].join('\n');

    const res = parseBulkStudentText(input, {
      batches,
      defaultBatchId: 'b-s1',
      existingProfiles,
    });

    expect(res.validCount).toBe(2);
    expect(res.invalidCount).toBe(3);
    expect(res.rows[0]).toMatchObject({
      enrollmentNumber: 'CO24002',
      defaultPassword: 'CO24002',
      batchId: 'b-s1',
      batchLabel: 'S1',
      status: 'valid',
    });
    expect(res.rows[1]).toMatchObject({
      enrollmentNumber: 'CO24003',
      defaultPassword: 'CO24003',
      batchId: 'b-s1',
      status: 'valid',
    });
    expect(res.rows[2].errors).toContain('Account already exists');
    expect(res.rows[3].errors).toContain('Duplicate enrollment number');
    expect(res.rows[4].errors[0]).toMatch(/Invalid enrollment number/i);
  });

  it('supports comma-separated single-line and headered CSV/Excel paste', () => {
    const singleLine = parseBulkStudentText('CO24010, CO24011, CO24012', {
      batches,
      defaultBatchId: 'b-s1',
      existingProfiles: [],
    });
    expect(singleLine.validCount).toBe(3);

    const headeredCsv = parseBulkStudentText('enrollment_number\nCO24020\nCO24021', {
      batches,
      defaultBatchId: 'b-s1',
      existingProfiles: [],
    });
    expect(headeredCsv.validCount).toBe(2);

    const noBatch = parseBulkStudentText('CO24030', {
      batches,
      defaultBatchId: '',
      existingProfiles: [],
    });
    expect(noBatch.invalidCount).toBe(1);
    expect(noBatch.rows[0].errors).toContain('Select a Default Target Batch');
  });

  it('builds summary CSV with enrollment number and initial password', () => {
    const csv = buildCredentialsCsv([
      { enrollmentNumber: 'CO24002', batchName: 'S1', status: 'created' },
    ]);
    expect(csv).toContain('enrollment_number,initial_password,batch,status,error');
    expect(csv).toContain('"CO24002","CO24002","S1","created",""');
  });
});
