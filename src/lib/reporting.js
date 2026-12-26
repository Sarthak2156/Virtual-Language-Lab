import { formatDateTime } from './validation.js';

const STATUS_LABELS = {
  not_submitted: 'Not Submitted',
  in_progress: 'In Progress',
  submitted: 'Submitted',
  evaluated: 'Evaluated',
  pending_evaluation: 'Pending Evaluation',
  draft_saved: 'Draft Saved',
  published: 'Published',
};

export function formatMarks(obtained, max = null) {
  if (obtained === null || obtained === undefined || obtained === '') return '—';
  const num = Number(obtained);
  if (!Number.isFinite(num)) return '—';
  if (max === null || max === undefined || max === '') return String(num);
  const maxNum = Number(max);
  return Number.isFinite(maxNum) ? `${num} / ${maxNum}` : String(num);
}

export function formatPercentage(pct) {
  if (pct === null || pct === undefined || pct === '') return '—';
  const num = Number(pct);
  if (!Number.isFinite(num)) return '—';
  return `${Number(num.toFixed(2))}%`;
}

export function formatReportStatus(status) {
  if (!status) return '—';
  const key = String(status).trim().toLowerCase();
  if (STATUS_LABELS[key]) return STATUS_LABELS[key];
  return key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatReportDate(value) {
  return formatDateTime(value);
}

export function sanitizeReportFilename(prefix, extension, date = new Date()) {
  const cleanPrefix = String(prefix ?? 'vll-report')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'vll-report';
  const cleanExt = String(extension ?? 'csv')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '') || 'csv';
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${cleanPrefix}-${stamp}.${cleanExt}`;
}

export function prepareReportTableData({ columns = [], rows = [] } = {}) {
  const safeCols = Array.isArray(columns) ? columns.filter((c) => c && c.key && c.label) : [];
  const safeRows = Array.isArray(rows) ? rows.filter((r) => r && typeof r === 'object') : [];

  const headers = safeCols.map((c) => String(c.label));
  const body = safeRows.map((row) =>
    safeCols.map((col) => {
      const raw = row[col.key];
      if (typeof col.format === 'function') {
        const formatted = col.format(raw, row);
        return formatted === null || formatted === undefined || formatted === '' ? '—' : formatted;
      }
      if (raw === null || raw === undefined || raw === '') return '—';
      return raw;
    }),
  );

  return { columns: safeCols, headers, body };
}

export const REPORT_COLUMN_PRESETS = {
  admin_batch_performance: [
    { key: 'academic_year_label', label: 'Academic Year' },
    { key: 'batch_name', label: 'Batch' },
    { key: 'batch_department', label: 'Department' },
    { key: 'batch_semester', label: 'Semester' },
    { key: 'student_count', label: 'Students' },
    { key: 'assignment_count', label: 'Assignments' },
    { key: 'submitted_count', label: 'Submitted' },
    { key: 'evaluated_count', label: 'Evaluated' },
    { key: 'pending_evaluation_count', label: 'Pending Eval' },
    { key: 'avg_percentage', label: 'Avg %', format: (v) => formatPercentage(v) },
  ],
  admin_subject_performance: [
    { key: 'subject_code', label: 'Subject Code' },
    { key: 'subject_name', label: 'Subject Name' },
    { key: 'batch_count', label: 'Batches' },
    { key: 'practical_count', label: 'Practicals' },
    { key: 'submitted_count', label: 'Submitted' },
    { key: 'evaluated_count', label: 'Evaluated' },
    { key: 'pending_evaluation_count', label: 'Pending Eval' },
    { key: 'avg_percentage', label: 'Avg %', format: (v) => formatPercentage(v) },
  ],
  admin_practical_results: [
    { key: 'enrollment_number', label: 'Enrollment No.' },
    { key: 'student_name', label: 'Student Name' },
    { key: 'batch_name', label: 'Batch' },
    { key: 'subject_code', label: 'Subject' },
    { key: 'practical_number', label: 'Practical #', format: (v) => (v != null ? `#${v}` : '—') },
    { key: 'practical_title', label: 'Practical Title' },
    { key: 'submission_status', label: 'Submission', format: (v) => formatReportStatus(v) },
    { key: 'evaluation_status', label: 'Evaluation', format: (v) => formatReportStatus(v) },
    { key: 'total_marks', label: 'Marks', format: (v, r) => formatMarks(v, r.max_marks) },
    { key: 'percentage', label: 'Percentage', format: (v) => formatPercentage(v) },
    { key: 'submitted_at', label: 'Submitted At', format: (v) => formatReportDate(v) },
  ],
  teacher_batch_subject_performance: [
    { key: 'batch_name', label: 'Batch' },
    { key: 'subject_code', label: 'Subject Code' },
    { key: 'subject_name', label: 'Subject Name' },
    { key: 'practical_number', label: 'Practical #', format: (v) => (v != null ? `#${v}` : '—') },
    { key: 'practical_title', label: 'Practical Title' },
    { key: 'student_count', label: 'Students' },
    { key: 'submitted_count', label: 'Submitted' },
    { key: 'evaluated_count', label: 'Evaluated' },
    { key: 'pending_evaluation_count', label: 'Pending Eval' },
    { key: 'avg_percentage', label: 'Avg %', format: (v) => formatPercentage(v) },
  ],
  teacher_student_results: [
    { key: 'enrollment_number', label: 'Enrollment No.' },
    { key: 'student_name', label: 'Student Name' },
    { key: 'batch_name', label: 'Batch' },
    { key: 'subject_code', label: 'Subject' },
    { key: 'practical_number', label: 'Practical #', format: (v) => (v != null ? `#${v}` : '—') },
    { key: 'practical_title', label: 'Practical Title' },
    { key: 'submission_status', label: 'Submission', format: (v) => formatReportStatus(v) },
    { key: 'evaluation_status', label: 'Evaluation', format: (v) => formatReportStatus(v) },
    { key: 'total_marks', label: 'Marks', format: (v, r) => formatMarks(v, r.max_marks) },
    { key: 'percentage', label: 'Percentage', format: (v) => formatPercentage(v) },
    { key: 'feedback', label: 'Feedback' },
  ],
  student_personal_report: [
    { key: 'subject_code', label: 'Subject' },
    { key: 'practical_number', label: 'Practical #', format: (v) => (v != null ? `#${v}` : '—') },
    { key: 'practical_title', label: 'Practical Title' },
    { key: 'submission_status', label: 'Submission', format: (v) => formatReportStatus(v) },
    { key: 'evaluation_status', label: 'Evaluation', format: (v) => formatReportStatus(v) },
    { key: 'total_marks', label: 'Marks', format: (v, r) => formatMarks(v, r.max_marks) },
    { key: 'percentage', label: 'Percentage', format: (v) => formatPercentage(v) },
    { key: 'feedback', label: 'Teacher Feedback' },
    { key: 'published_at', label: 'Published At', format: (v) => formatReportDate(v) },
  ],
};
