import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRpc } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
}));

vi.mock('../../src/lib/supabaseClient.js', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: mockRpc,
  },
}));

import {
  adminFetchAcademicReport,
  studentFetchAcademicReport,
  teacherFetchAcademicReport,
} from '../../src/lib/api.js';

describe('V6 Phase A: Academic Reporting RPC Wrappers & SQL Contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('adminFetchAcademicReport calls admin_get_academic_report with pagination and filters beyond 1000 rows', async () => {
    const payload = {
      report_type: 'practical_results',
      summary: { total_records: 2400, avg_percentage: 78.5 },
      rows: [{ student_id: 's1', total_marks: 16, max_marks: 20, percentage: 80 }],
      total_count: 2400,
      page: 25,
      page_size: 100,
    };
    mockRpc.mockResolvedValueOnce({ data: payload, error: null });

    const res = await adminFetchAcademicReport({
      reportType: 'practical_results',
      filters: { batch_id: 'b-1', status: 'evaluated' },
      sortBy: 'percentage',
      sortDir: 'desc',
      page: 25,
      pageSize: 100,
    });

    expect(mockRpc).toHaveBeenCalledWith('admin_get_academic_report', {
      p_report_type: 'practical_results',
      p_filters: { batch_id: 'b-1', status: 'evaluated' },
      p_sort_by: 'percentage',
      p_sort_dir: 'desc',
      p_page: 25,
      p_page_size: 100,
    });
    expect(res.total_count).toBe(2400);
    expect(res.page).toBe(25);
  });

  it('teacherFetchAcademicReport calls teacher_get_academic_report and surfaces allocation errors', async () => {
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'Forbidden: you are not allocated to this batch and subject.' },
    });

    await expect(
      teacherFetchAcademicReport({
        reportType: 'student_results',
        filters: { batch_id: 'b-other', subject_id: 's-other' },
      }),
    ).rejects.toThrow(/not allocated/i);

    expect(mockRpc).toHaveBeenCalledWith('teacher_get_academic_report', {
      p_report_type: 'student_results',
      p_filters: { batch_id: 'b-other', subject_id: 's-other' },
      p_sort_by: 'default',
      p_sort_dir: 'desc',
      p_page: 1,
      p_page_size: 50,
    });
  });

  it('studentFetchAcademicReport calls student_get_academic_report and handles zero/null max marks safely', async () => {
    const payload = {
      summary: {
        total_assigned: 2,
        submitted_count: 1,
        published_count: 0,
        pending_count: 2,
        total_obtained_marks: 0,
        total_published_max_marks: 0,
        overall_percentage: null,
      },
      rows: [
        { assignment_id: 'a1', submission_status: 'not_submitted', total_marks: null, percentage: null },
        { assignment_id: 'a2', submission_status: 'evaluated', evaluation_status: 'pending_evaluation', total_marks: null, percentage: null },
      ],
      total_count: 2,
      page: 1,
      page_size: 50,
    };
    mockRpc.mockResolvedValueOnce({ data: payload, error: null });

    const res = await studentFetchAcademicReport({ filters: { status: 'pending' } });
    expect(mockRpc).toHaveBeenCalledWith('student_get_academic_report', {
      p_filters: { status: 'pending' },
      p_sort_by: 'default',
      p_sort_dir: 'asc',
      p_page: 1,
      p_page_size: 50,
    });
    expect(res.summary.overall_percentage).toBeNull();
    expect(res.rows[0].total_marks).toBeNull();
  });

  it('Migration 034 enforces zero-division guards, latest attempt ordering, and no secret columns', () => {
    const sql = fs.readFileSync(
      path.resolve('supabase/migrations/20261226030000_v2_academic_reporting_rpcs.sql'),
      'utf8',
    );
    expect(sql).toMatch(/order by sa\.practical_assignment_id, sa\.student_id, sa\.attempt_number desc/i);
    expect(sql).toMatch(/coalesce\(ev\.max_marks, pv\.max_marks, 0\) > 0/i);
    expect(sql).toMatch(/when la\.id is null then 'not_submitted'/i);
    expect(sql).toMatch(/and ev\.is_published = true/i);
    expect(sql).toMatch(/pg_temp\._vll_admin_roster_tmp/i);
    expect(sql).toMatch(/pg_temp\._vll_teacher_roster_tmp/i);
    expect(sql).toMatch(/pg_temp\._vll_student_report_tmp/i);
    expect(sql).toMatch(/Forbidden: you are not allocated to this subject\./i);
    expect(sql).toMatch(/v_status in \('pending_evaluation', 'draft_saved', 'published'\) and evaluation_status = v_status/i);
    expect(sql).toMatch(/is_published = true and total_marks is not null and max_marks > 0/i);
    expect(sql).toMatch(/escape '\\'/i);
    expect(sql).not.toMatch(/must_change_password|password_changed_at|storage_path|drive_file_id|refresh_token/i);
  });

  it('supports status filters for published/draft_saved/pending_evaluation and preserves overall scope summary', async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        report_type: 'practical_results',
        summary: { total_records: 50, published_count: 20, pending_evaluation_count: 10, avg_percentage: 82.5 },
        rows: [{ student_id: 's1', evaluation_status: 'draft_saved', is_published: false, total_marks: 15 }],
        total_count: 5,
        page: 1,
        page_size: 50,
      },
      error: null,
    });

    const res = await adminFetchAcademicReport({
      reportType: 'practical_results',
      filters: { status: 'draft_saved', search: '100%_test' },
    });
    expect(res.summary.total_records).toBe(50);
    expect(res.total_count).toBe(5);
    expect(res.rows[0].evaluation_status).toBe('draft_saved');
  });
});
