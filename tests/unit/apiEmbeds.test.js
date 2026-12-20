import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('PostgREST Foreign-Key Relationship Disambiguation', () => {
  const apiSource = fs.readFileSync(path.resolve('src/lib/api.js'), 'utf8');

  it('explicitly specifies student_batch_memberships_student_id_fkey when embedding profiles from student_batch_memberships', () => {
    const sbmBlocks = apiSource.match(/\.from\('student_batch_memberships'\)[\s\S]*?\.select\([^)]*\)/g) ?? [];
    expect(sbmBlocks.length).toBeGreaterThanOrEqual(4);
    for (const block of sbmBlocks) {
      if (block.includes('profiles')) {
        expect(block).toContain('profiles!student_batch_memberships_student_id_fkey(');
        expect(block).not.toMatch(/\bprofiles\(/);
      }
    }
  });

  it('explicitly specifies teacher_subject_assignments_teacher_id_fkey when embedding profiles from teacher_subject_assignments', () => {
    const tsaBlocks = apiSource.match(/\.from\('teacher_subject_assignments'\)[\s\S]*?\.select\([^)]*\)/g) ?? [];
    expect(tsaBlocks.length).toBeGreaterThanOrEqual(2);
    for (const block of tsaBlocks) {
      if (block.includes('profiles')) {
        expect(block).toContain('profiles!teacher_subject_assignments_teacher_id_fkey(');
        expect(block).not.toMatch(/\bprofiles\(/);
      }
    }
  });
});
