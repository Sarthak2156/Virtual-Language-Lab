import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { studentFetchAcademicReport, studentFetchDashboard } from '../../lib/api.js';
import {
  REPORT_COLUMN_PRESETS,
  formatMarks,
  formatPercentage,
  formatReportDate,
  formatReportStatus,
  sanitizeReportFilename,
} from '../../lib/reporting.js';
import {
  exportReportToCsv,
  exportReportToPdf,
  exportReportToXlsx,
} from '../../lib/exportUtils.js';
import {
  Alert,
  Badge,
  EmptyState,
  LoadingState,
  PageHeader,
  StatCard,
} from '../../components/UI.jsx';

const PAGE_SIZE = 25;

const INITIAL_FILTERS = {
  subject_id: '',
  practical_id: '',
  status: '',
};

function evaluationBadgeVariant(status) {
  if (status === 'published') return 'success';
  if (status === 'pending_evaluation') return 'warning';
  return 'default';
}

export default function StudentResultsPage() {
  const { profile } = useAuth();
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(INITIAL_FILTERS);
  const [page, setPage] = useState(1);

  const [dashboardMeta, setDashboardMeta] = useState({ subjects: [], practicals: [] });
  const [report, setReport] = useState({ summary: {}, rows: [], total_count: 0, page: 1, page_size: PAGE_SIZE });
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    if (!profile?.id) return () => { active = false; };
    studentFetchDashboard(profile.id)
      .then((res) => {
        if (!active) return;
        const subjectMap = new Map();
        const practicalMap = new Map();
        for (const asg of res?.assignments ?? []) {
          if (asg.subject_id && asg.subjects) {
            subjectMap.set(asg.subject_id, {
              id: asg.subject_id,
              code: asg.subjects.code,
              name: asg.subjects.name,
            });
          }
          if (asg.practical_id && asg.practicals) {
            practicalMap.set(asg.practical_id, {
              id: asg.practical_id,
              number: asg.practicals.number,
              title: asg.practicals.title,
            });
          }
        }
        setDashboardMeta({
          subjects: Array.from(subjectMap.values()),
          practicals: Array.from(practicalMap.values()),
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [profile?.id]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rpcFilters = {};
      if (appliedFilters.subject_id) rpcFilters.subject_id = appliedFilters.subject_id;
      if (appliedFilters.status) rpcFilters.status = appliedFilters.status;

      const requestPageSize = appliedFilters.practical_id ? 500 : PAGE_SIZE;
      const requestPage = appliedFilters.practical_id ? 1 : page;

      const res = await studentFetchAcademicReport({
        filters: rpcFilters,
        sortBy: 'default',
        sortDir: 'asc',
        page: requestPage,
        pageSize: requestPageSize,
      });
      setReport(res ?? { summary: {}, rows: [], total_count: 0, page: 1, page_size: PAGE_SIZE });
    } catch (err) {
      setError(err.message || 'Unable to load academic results.');
    } finally {
      setLoading(false);
    }
  }, [appliedFilters.practical_id, appliedFilters.status, appliedFilters.subject_id, page]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const rawRows = useMemo(() => (Array.isArray(report.rows) ? report.rows : []), [report.rows]);

  const filterOptions = useMemo(() => {
    const subjectMap = new Map(dashboardMeta.subjects.map((s) => [s.id, s]));
    const practicalMap = new Map(dashboardMeta.practicals.map((p) => [p.id, p]));
    for (const row of rawRows) {
      if (row.subject_id && !subjectMap.has(row.subject_id)) {
        subjectMap.set(row.subject_id, {
          id: row.subject_id,
          code: row.subject_code,
          name: row.subject_name,
        });
      }
      if (row.practical_id && !practicalMap.has(row.practical_id)) {
        practicalMap.set(row.practical_id, {
          id: row.practical_id,
          number: row.practical_number,
          title: row.practical_title,
        });
      }
    }
    return {
      subjects: Array.from(subjectMap.values()).sort((a, b) =>
        String(a.code ?? '').localeCompare(String(b.code ?? '')),
      ),
      practicals: Array.from(practicalMap.values()).sort(
        (a, b) => Number(a.number ?? 0) - Number(b.number ?? 0),
      ),
    };
  }, [dashboardMeta.practicals, dashboardMeta.subjects, rawRows]);

  const filteredRows = useMemo(() => {
    if (!appliedFilters.practical_id) return rawRows;
    return rawRows.filter((row) => row.practical_id === appliedFilters.practical_id);
  }, [appliedFilters.practical_id, rawRows]);

  const displayRows = useMemo(() => {
    if (!appliedFilters.practical_id) return filteredRows;
    const start = (page - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [appliedFilters.practical_id, filteredRows, page]);

  const summary = report.summary ?? {};
  const totalCount = appliedFilters.practical_id
    ? filteredRows.length
    : Number(report.total_count ?? rawRows.length);
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  function handleApplyFilters(e) {
    e?.preventDefault?.();
    setPage(1);
    setAppliedFilters({ ...filters });
    setSuccess('');
  }

  function handleResetFilters() {
    setFilters(INITIAL_FILTERS);
    setAppliedFilters(INITIAL_FILTERS);
    setPage(1);
    setSuccess('');
  }

  async function fetchAllPublishedRows() {
    const rpcFilters = { status: 'published' };
    if (appliedFilters.subject_id) rpcFilters.subject_id = appliedFilters.subject_id;

    const allRows = [];
    const exportPageSize = 500;
    let currentPage = 1;
    let total = Infinity;

    while (allRows.length < total) {
      const chunk = await studentFetchAcademicReport({
        filters: rpcFilters,
        sortBy: 'default',
        sortDir: 'asc',
        page: currentPage,
        pageSize: exportPageSize,
      });
      const chunkRows = Array.isArray(chunk?.rows) ? chunk.rows : [];
      total = Number(chunk?.total_count ?? chunkRows.length);
      allRows.push(...chunkRows);
      if (chunkRows.length < exportPageSize) break;
      currentPage += 1;
    }

    return allRows.filter((row) => {
      if (row.evaluation_status !== 'published') return false;
      if (appliedFilters.practical_id && row.practical_id !== appliedFilters.practical_id) return false;
      return true;
    });
  }

  async function handleExport(format) {
    setError('');
    setSuccess('');
    setExporting(format);
    try {
      const exportRows = await fetchAllPublishedRows();
      const columns = REPORT_COLUMN_PRESETS.student_personal_report;
      const filename = sanitizeReportFilename('vll-student-results', format);
      const summaryItems = [
        { label: 'Published', value: summary.published_count ?? exportRows.length },
        { label: 'Pending', value: summary.pending_count ?? 0 },
        { label: 'Completed', value: summary.submitted_count ?? 0 },
        { label: 'Overall %', value: formatPercentage(summary.overall_percentage) },
      ];

      if (format === 'csv') {
        exportReportToCsv({ filename, columns, rows: exportRows });
      } else if (format === 'pdf') {
        await exportReportToPdf({
          filename,
          title: 'Student Academic Results Report',
          subtitle: `Published Records: ${exportRows.length}`,
          summaryItems,
          columns,
          rows: exportRows,
        });
      } else {
        await exportReportToXlsx({
          filename,
          sheetName: 'Published Results',
          title: 'Student Academic Results Report',
          subtitle: `Published Records: ${exportRows.length}`,
          columns,
          rows: exportRows,
        });
      }
      setSuccess(`Exported ${exportRows.length} published result(s) as ${format.toUpperCase()}.`);
    } catch (err) {
      setError(err.message || `Failed to export ${format.toUpperCase()}.`);
    } finally {
      setExporting('');
    }
  }

  const hasPublishedResults =
    Number(summary.published_count ?? 0) > 0 ||
    rawRows.some((r) => r.evaluation_status === 'published');
  const hasActiveFilters = Boolean(
    appliedFilters.subject_id || appliedFilters.practical_id || appliedFilters.status,
  );

  const emptyMessage =
    appliedFilters.status === 'published'
      ? 'No results have been published yet.'
      : hasActiveFilters
        ? 'No results match your selected filters.'
        : 'No results have been published yet.';

  const publishedMarksDisplay =
    Number(summary.total_published_max_marks ?? 0) > 0
      ? formatMarks(summary.total_obtained_marks, summary.total_published_max_marks)
      : '—';

  return (
    <div>
      <PageHeader
        title="Published Results"
        subtitle="View your academic progress, finalized evaluation marks, and download official result reports."
        actions={(
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="vll-btn vll-btn-secondary vll-btn-sm"
              disabled={loading || !!exporting || !hasPublishedResults}
              onClick={() => handleExport('csv')}
            >
              {exporting === 'csv' ? 'Exporting…' : 'Download CSV'}
            </button>
            <button
              type="button"
              className="vll-btn vll-btn-secondary vll-btn-sm"
              disabled={loading || !!exporting || !hasPublishedResults}
              onClick={() => handleExport('pdf')}
            >
              {exporting === 'pdf' ? 'Exporting…' : 'Download PDF'}
            </button>
            <button
              type="button"
              className="vll-btn vll-btn-secondary vll-btn-sm"
              disabled={loading || !!exporting || !hasPublishedResults}
              onClick={() => handleExport('xlsx')}
            >
              {exporting === 'xlsx' ? 'Exporting…' : 'Download XLSX'}
            </button>
          </div>
        )}
      />

      <Alert variant="error">{error}</Alert>
      <Alert variant="success">{success}</Alert>

      <div className="vll-grid-stats" style={{ marginBottom: '1rem' }}>
        <StatCard label="Published Evaluations" value={summary.published_count ?? 0} />
        <StatCard label="Pending Evaluations" value={summary.pending_count ?? 0} />
        <StatCard label="Completed Practicals" value={summary.submitted_count ?? 0} />
        <StatCard label="Overall Percentage" value={formatPercentage(summary.overall_percentage)} />
        <StatCard label="Published Marks" value={publishedMarksDisplay} />
      </div>

      {!loading && !error && !hasPublishedResults && Number(summary.total_assigned ?? 0) > 0 && (
        <Alert variant="info">
          No results have been published yet. Submitted practicals will show marks once your teacher publishes the evaluation.
        </Alert>
      )}

      <form className="vll-card" onSubmit={handleApplyFilters} style={{ marginBottom: '1rem' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '0.75rem',
            alignItems: 'end',
          }}
        >
          <label className="vll-field">
            <span className="vll-label">Subject</span>
            <select
              aria-label="Filter by subject"
              className="vll-input"
              value={filters.subject_id}
              onChange={(e) => setFilters((f) => ({ ...f, subject_id: e.target.value }))}
            >
              <option value="">All Subjects</option>
              {filterOptions.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code ? `${s.code} — ${s.name}` : s.name}
                </option>
              ))}
            </select>
          </label>

          <label className="vll-field">
            <span className="vll-label">Practical</span>
            <select
              aria-label="Filter by practical"
              className="vll-input"
              value={filters.practical_id}
              onChange={(e) => setFilters((f) => ({ ...f, practical_id: e.target.value }))}
            >
              <option value="">All Practicals</option>
              {filterOptions.practicals.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.number}: {p.title}
                </option>
              ))}
            </select>
          </label>

          <label className="vll-field">
            <span className="vll-label">Evaluation Status</span>
            <select
              aria-label="Filter by status"
              className="vll-input"
              value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
            >
              <option value="">All Statuses</option>
              <option value="published">Published</option>
              <option value="pending">Pending Evaluation</option>
              <option value="submitted">Submitted</option>
              <option value="in_progress">In Progress</option>
              <option value="not_submitted">Not Submitted</option>
            </select>
          </label>

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="submit" className="vll-btn vll-btn-primary vll-btn-sm">
              Apply
            </button>
            <button
              type="button"
              className="vll-btn vll-btn-secondary vll-btn-sm"
              onClick={handleResetFilters}
            >
              Reset
            </button>
          </div>
        </div>
      </form>

      <div className="vll-card">
        {loading ? (
          <LoadingState message="Loading academic results…" />
        ) : displayRows.length === 0 ? (
          <EmptyState message={emptyMessage} />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Practical</th>
                    <th>Marks Obtained</th>
                    <th>Maximum Marks</th>
                    <th>Percentage</th>
                    <th>Evaluation Status</th>
                    <th>Published Date</th>
                    <th>Feedback</th>
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((row, idx) => {
                    const isPublished = row.evaluation_status === 'published';
                    return (
                      <tr key={row.assignment_id ?? `${row.practical_id}-${idx}`}>
                        <td>
                          <strong>{row.subject_code || '—'}</strong>
                          {row.subject_name && <div className="vll-hint">{row.subject_name}</div>}
                        </td>
                        <td>
                          <strong>
                            {row.practical_number != null ? `#${row.practical_number}: ` : ''}
                            {row.practical_title || 'Practical'}
                          </strong>
                          {row.attempt_number != null && (
                            <div className="vll-hint">
                              Attempt #{row.attempt_number}
                              {row.is_late ? ' · Late' : ''}
                            </div>
                          )}
                        </td>
                        <td>{isPublished && row.total_marks != null ? row.total_marks : '—'}</td>
                        <td>{row.max_marks ?? '—'}</td>
                        <td>{isPublished ? formatPercentage(row.percentage) : '—'}</td>
                        <td>
                          <Badge variant={evaluationBadgeVariant(row.evaluation_status)}>
                            {formatReportStatus(row.evaluation_status)}
                          </Badge>
                        </td>
                        <td className="vll-hint">
                          {isPublished ? formatReportDate(row.published_at) : '—'}
                        </td>
                        <td style={{ whiteSpace: 'pre-wrap' }}>
                          {isPublished ? (row.feedback || '—') : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {displayRows.map((row, idx) => {
                const isPublished = row.evaluation_status === 'published';
                return (
                  <div
                    key={row.assignment_id ?? `${row.practical_id}-${idx}`}
                    style={{
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '0.9rem',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: '0.5rem',
                      }}
                    >
                      <strong>
                        {row.practical_number != null ? `#${row.practical_number}: ` : ''}
                        {row.practical_title || 'Practical'}
                      </strong>
                      <Badge variant={evaluationBadgeVariant(row.evaluation_status)}>
                        {formatReportStatus(row.evaluation_status)}
                      </Badge>
                    </div>
                    <div className="vll-hint" style={{ margin: '0.25rem 0 0.45rem' }}>
                      {row.subject_code || '—'}
                      {row.attempt_number != null ? ` · Attempt #${row.attempt_number}` : ''}
                      {row.is_late ? ' · Late' : ''}
                      {isPublished && row.published_at ? ` · ${formatReportDate(row.published_at)}` : ''}
                    </div>
                    <div style={{ fontSize: '0.9rem', marginBottom: '0.35rem' }}>
                      Marks: <strong>{isPublished ? formatMarks(row.total_marks, row.max_marks) : '—'}</strong>
                      {' · '}
                      Percentage: <strong>{isPublished ? formatPercentage(row.percentage) : '—'}</strong>
                    </div>
                    {isPublished && row.feedback && (
                      <p style={{ margin: 0, fontSize: '0.9rem', whiteSpace: 'pre-wrap' }}>
                        {row.feedback}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
                marginTop: '1rem',
                flexWrap: 'wrap',
              }}
            >
              <span className="vll-hint">
                Showing page {page} of {totalPages} ({totalCount} record{totalCount === 1 ? '' : 's'})
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="vll-btn vll-btn-secondary vll-btn-sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="vll-btn vll-btn-secondary vll-btn-sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
