import React, { useCallback, useEffect, useState } from 'react';
import {
  adminFetchAcademicReport,
  adminFetchAcademics,
  adminFetchPracticals,
} from '../../lib/api.js';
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

const REPORT_TABS = [
  { id: 'practical_results', rpcType: 'practical_results', label: 'Practical Results', preset: 'admin_practical_results', defaultSortBy: 'default', defaultSortDir: 'desc' },
  { id: 'student_performance', rpcType: 'practical_results', label: 'Student Performance', preset: 'admin_practical_results', defaultSortBy: 'enrollment_number', defaultSortDir: 'asc' },
  { id: 'batch_performance', rpcType: 'batch_performance', label: 'Batch-wise Report', preset: 'admin_batch_performance', defaultSortBy: 'default', defaultSortDir: 'desc' },
  { id: 'subject_performance', rpcType: 'subject_performance', label: 'Subject-wise Report', preset: 'admin_subject_performance', defaultSortBy: 'default', defaultSortDir: 'desc' },
  { id: 'pending_evaluation', rpcType: 'pending_evaluation', label: 'Pending Evaluation', preset: 'admin_practical_results', defaultSortBy: 'submitted_at', defaultSortDir: 'asc' },
];

const PAGE_SIZE = 25;

const INITIAL_FILTERS = {
  batch_id: '',
  subject_id: '',
  practical_id: '',
  status: '',
  search: '',
};

export default function AdminReportsPage() {
  const [activeTabId, setActiveTabId] = useState('practical_results');
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(INITIAL_FILTERS);
  const [page, setPage] = useState(1);

  const [meta, setMeta] = useState({ batches: [], subjects: [], practicals: [] });
  const [report, setReport] = useState({ summary: {}, rows: [], total_count: 0, page: 1, page_size: PAGE_SIZE });
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const activeTab = REPORT_TABS.find((t) => t.id === activeTabId) ?? REPORT_TABS[0];

  useEffect(() => {
    let active = true;
    Promise.all([adminFetchAcademics(), adminFetchPracticals()])
      .then(([acad, prac]) => {
        if (!active) return;
        setMeta({
          batches: acad?.batches ?? [],
          subjects: acad?.subjects ?? [],
          practicals: prac?.practicals ?? [],
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminFetchAcademicReport({
        reportType: activeTab.rpcType,
        filters: appliedFilters,
        sortBy: activeTab.defaultSortBy,
        sortDir: activeTab.defaultSortDir,
        page,
        pageSize: PAGE_SIZE,
      });
      setReport(res ?? { summary: {}, rows: [], total_count: 0, page: 1, page_size: PAGE_SIZE });
    } catch (err) {
      setError(err.message || 'Unable to load academic report.');
    } finally {
      setLoading(false);
    }
  }, [activeTab.rpcType, activeTab.defaultSortBy, activeTab.defaultSortDir, appliedFilters, page]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  function handleTabChange(tabId) {
    setActiveTabId(tabId);
    setPage(1);
    setSuccess('');
  }

  function handleApplyFilters(e) {
    e?.preventDefault?.();
    setPage(1);
    setAppliedFilters({ ...filters });
  }

  function handleResetFilters() {
    setFilters(INITIAL_FILTERS);
    setAppliedFilters(INITIAL_FILTERS);
    setPage(1);
    setSuccess('');
  }

  async function fetchAllFilteredRows() {
    const total = Number(report.total_count ?? 0);
    const currentRows = Array.isArray(report.rows) ? report.rows : [];
    if (total <= currentRows.length && page === 1) {
      return currentRows;
    }

    const allRows = [];
    const exportPageSize = 500;
    const maxPages = Math.max(1, Math.ceil(total / exportPageSize));
    for (let p = 1; p <= maxPages; p += 1) {
      const chunk = await adminFetchAcademicReport({
        reportType: activeTab.rpcType,
        filters: appliedFilters,
        sortBy: activeTab.defaultSortBy,
        sortDir: activeTab.defaultSortDir,
        page: p,
        pageSize: exportPageSize,
      });
      if (Array.isArray(chunk?.rows)) {
        allRows.push(...chunk.rows);
      }
      if (!chunk?.rows || chunk.rows.length < exportPageSize) break;
    }
    return allRows;
  }

  async function handleExport(format) {
    setError('');
    setSuccess('');
    setExporting(format);
    try {
      const exportRows = await fetchAllFilteredRows();
      const columns = REPORT_COLUMN_PRESETS[activeTab.preset];
      const basePrefix = `vll-admin-${activeTab.id}`;
      const filename = sanitizeReportFilename(basePrefix, format);
      const summary = report.summary ?? {};
      const summaryItems = [
        { label: 'Students', value: summary.unique_students ?? 0 },
        { label: 'Submitted', value: summary.submitted_count ?? 0 },
        { label: 'Published', value: summary.published_count ?? 0 },
        { label: 'Pending Eval', value: summary.pending_evaluation_count ?? 0 },
        { label: 'Avg %', value: formatPercentage(summary.avg_percentage) },
      ];

      if (format === 'csv') {
        exportReportToCsv({ filename, columns, rows: exportRows });
      } else if (format === 'pdf') {
        await exportReportToPdf({
          filename,
          title: `Admin Academic Report — ${activeTab.label}`,
          subtitle: `Records: ${exportRows.length}`,
          summaryItems,
          columns,
          rows: exportRows,
        });
      } else {
        await exportReportToXlsx({
          filename,
          sheetName: activeTab.label,
          title: `Admin Academic Report — ${activeTab.label}`,
          subtitle: `Records: ${exportRows.length}`,
          columns,
          rows: exportRows,
        });
      }
      setSuccess(`Exported ${exportRows.length} record(s) as ${format.toUpperCase()}.`);
    } catch (err) {
      setError(err.message || `Failed to export ${format.toUpperCase()}.`);
    } finally {
      setExporting('');
    }
  }

  const summary = report.summary ?? {};
  const rows = Array.isArray(report.rows) ? report.rows : [];
  const totalCount = Number(report.total_count ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const activeBatchesCount = meta.batches.filter((b) => b.is_active !== false).length;
  const activePracticalsCount = meta.practicals.filter((p) => p.is_active !== false).length;
  const columns = REPORT_COLUMN_PRESETS[activeTab.preset];

  return (
    <div>
      <PageHeader
        title="Academic Reports & Exports"
        subtitle="Role-verified batch, subject, practical, and student performance reports with CSV, PDF, and XLSX export."
        actions={
          <div className="vll-actions" style={{ gap: '0.45rem' }}>
            <button
              type="button"
              className="vll-btn vll-btn-secondary vll-btn-sm"
              disabled={loading || Boolean(exporting) || totalCount === 0}
              onClick={() => handleExport('csv')}
            >
              {exporting === 'csv' ? 'Exporting…' : 'Export CSV'}
            </button>
            <button
              type="button"
              className="vll-btn vll-btn-secondary vll-btn-sm"
              disabled={loading || Boolean(exporting) || totalCount === 0}
              onClick={() => handleExport('pdf')}
            >
              {exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}
            </button>
            <button
              type="button"
              className="vll-btn vll-btn-primary vll-btn-sm"
              disabled={loading || Boolean(exporting) || totalCount === 0}
              onClick={() => handleExport('xlsx')}
            >
              {exporting === 'xlsx' ? 'Exporting…' : 'Export XLSX'}
            </button>
          </div>
        }
      />

      <Alert variant="error">{error}</Alert>
      <Alert variant="success">{success}</Alert>

      <div className="vll-grid vll-grid-3" style={{ marginBottom: '1.15rem' }}>
        <StatCard label="Students in Scope" value={summary.unique_students ?? 0} />
        <StatCard label="Active Batches" value={activeBatchesCount} />
        <StatCard label="Active Practicals" value={activePracticalsCount} />
        <StatCard label="Published Evaluations" value={summary.published_count ?? 0} />
        <StatCard label="Pending Evaluations" value={summary.pending_evaluation_count ?? 0} />
        <StatCard label="Overall Average %" value={formatPercentage(summary.avg_percentage)} />
      </div>

      <div className="vll-card" style={{ marginBottom: '1rem' }}>
        <div className="vll-actions" role="tablist" aria-label="Report sections" style={{ gap: '0.45rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          {REPORT_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTabId === tab.id}
              className={`vll-btn vll-btn-sm ${activeTabId === tab.id ? 'vll-btn-primary' : 'vll-btn-secondary'}`}
              onClick={() => handleTabChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleApplyFilters} className="vll-form-grid" style={{ alignItems: 'end' }}>
          <div className="vll-field">
            <label htmlFor="rep-batch">Batch</label>
            <select
              id="rep-batch"
              className="vll-select"
              value={filters.batch_id}
              onChange={(e) => setFilters((f) => ({ ...f, batch_id: e.target.value }))}
            >
              <option value="">All Batches</option>
              {meta.batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}{b.is_active === false ? ' (Archived)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="vll-field">
            <label htmlFor="rep-subject">Subject</label>
            <select
              id="rep-subject"
              className="vll-select"
              value={filters.subject_id}
              onChange={(e) => setFilters((f) => ({ ...f, subject_id: e.target.value }))}
            >
              <option value="">All Subjects</option>
              {meta.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="vll-field">
            <label htmlFor="rep-practical">Practical</label>
            <select
              id="rep-practical"
              className="vll-select"
              value={filters.practical_id}
              onChange={(e) => setFilters((f) => ({ ...f, practical_id: e.target.value }))}
            >
              <option value="">All Practicals</option>
              {meta.practicals.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.number}: {p.title}
                </option>
              ))}
            </select>
          </div>

          <div className="vll-field">
            <label htmlFor="rep-status">Status</label>
            <select
              id="rep-status"
              className="vll-select"
              value={filters.status}
              disabled={activeTab.rpcType !== 'practical_results'}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
            >
              <option value="">All Statuses</option>
              <option value="published">Published</option>
              <option value="draft_saved">Draft Saved</option>
              <option value="pending_evaluation">Pending Evaluation</option>
              <option value="submitted">Submitted</option>
              <option value="in_progress">In Progress</option>
              <option value="not_submitted">Not Submitted</option>
            </select>
          </div>

          <div className="vll-field">
            <label htmlFor="rep-search">Search Student / Enrollment</label>
            <input
              id="rep-search"
              type="search"
              className="vll-input"
              placeholder="Name or enrollment no…"
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
            />
          </div>

          <div className="vll-actions" style={{ gap: '0.45rem' }}>
            <button type="submit" className="vll-btn vll-btn-primary vll-btn-sm" disabled={loading}>
              Apply Filters
            </button>
            <button type="button" className="vll-btn vll-btn-secondary vll-btn-sm" disabled={loading} onClick={handleResetFilters}>
              Reset
            </button>
          </div>
        </form>
      </div>

      <div className="vll-card">
        {loading ? (
          <LoadingState message="Loading academic report…" />
        ) : rows.length === 0 ? (
          <EmptyState message="No report records match the selected filters." />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead>
                  <tr>
                    {columns.map((col) => (
                      <th key={col.key}>{col.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, idx) => (
                    <tr key={`${row.assignment_id ?? row.batch_id ?? row.subject_id ?? idx}-${row.student_id ?? idx}`}>
                      {columns.map((col) => {
                        const val = col.format ? col.format(row[col.key], row) : row[col.key] ?? '—';
                        if (col.key === 'evaluation_status') {
                          return (
                            <td key={col.key}>
                              <Badge variant={row.is_published ? 'success' : row.evaluation_status === 'draft_saved' ? 'warning' : 'neutral'}>
                                {val}
                              </Badge>
                            </td>
                          );
                        }
                        if (col.key === 'submission_status') {
                          return (
                            <td key={col.key}>
                              <Badge variant={row.submission_status === 'evaluated' ? 'success' : row.submission_status === 'submitted' ? 'warning' : 'neutral'}>
                                {val}
                              </Badge>
                            </td>
                          );
                        }
                        return <td key={col.key}>{val}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {rows.map((row, idx) => (
                <div
                  key={`m-${row.assignment_id ?? row.batch_id ?? row.subject_id ?? idx}-${row.student_id ?? idx}`}
                  style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.85rem' }}
                >
                  {activeTab.preset === 'admin_practical_results' ? (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'flex-start' }}>
                        <strong>{row.student_name || row.enrollment_number || 'Student'}</strong>
                        <Badge variant={row.is_published ? 'success' : 'neutral'}>
                          {formatMarks(row.total_marks, row.max_marks)} ({formatPercentage(row.percentage)})
                        </Badge>
                      </div>
                      <div className="vll-hint" style={{ marginTop: '0.2rem' }}>
                        {row.enrollment_number} · {row.batch_name} · {row.subject_code} #{row.practical_number}
                      </div>
                      <div className="vll-hint" style={{ marginTop: '0.25rem' }}>
                        {formatReportStatus(row.submission_status)} · {formatReportStatus(row.evaluation_status)} · {formatReportDate(row.submitted_at)}
                      </div>
                    </>
                  ) : (
                    <>
                      <strong>{row.batch_name || row.subject_code || 'Summary'}</strong>
                      <div className="vll-hint" style={{ marginTop: '0.25rem' }}>
                        Submitted: {row.submitted_count ?? 0} · Evaluated: {row.evaluated_count ?? 0} · Avg: {formatPercentage(row.avg_percentage)}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginTop: '1rem' }}>
              <span className="vll-hint">
                Showing page {page} of {totalPages} ({totalCount} total record{totalCount === 1 ? '' : 's'})
              </span>
              <div className="vll-actions" style={{ gap: '0.45rem' }}>
                <button
                  type="button"
                  className="vll-btn vll-btn-secondary vll-btn-sm"
                  disabled={loading || page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="vll-btn vll-btn-secondary vll-btn-sm"
                  disabled={loading || page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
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
