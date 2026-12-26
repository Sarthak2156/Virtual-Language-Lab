import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { studentFetchAcademicReport } from '../../lib/api.js';
import { formatMarks, formatPercentage, formatReportDate } from '../../lib/reporting.js';
import {
  Alert,
  Badge,
  EmptyState,
  LoadingState,
  PageHeader,
  StatCard,
} from '../../components/UI.jsx';

const PAGE_SIZE = 25;

export default function StudentResultsPage() {
  const [page, setPage] = useState(1);
  const [report, setReport] = useState({ summary: {}, rows: [], total_count: 0, page: 1, page_size: PAGE_SIZE });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadResults = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await studentFetchAcademicReport({
        filters: { status: 'published' },
        sortBy: 'published_at',
        sortDir: 'desc',
        page,
        pageSize: PAGE_SIZE,
      });
      setReport(res ?? { summary: {}, rows: [], total_count: 0, page: 1, page_size: PAGE_SIZE });
    } catch (err) {
      setError(err.message || 'Unable to load published results.');
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  const rawRows = Array.isArray(report.rows) ? report.rows : [];
  const publishedRows = rawRows.filter((row) => row.evaluation_status === 'published');
  const summary = report.summary ?? {};
  const totalCount = Number(report.total_count ?? publishedRows.length);
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="vll-student-home">
      <PageHeader
        title="Published Results"
        subtitle="Only finalized results published by your teacher are shown here."
      />

      <Alert variant="error">{error}</Alert>

      <div className="vll-student-stats-2">
        <StatCard label="🏆 Published Results" value={summary.published_count ?? publishedRows.length} />
        <StatCard label="📊 Overall Percentage" value={formatPercentage(summary.overall_percentage)} />
      </div>

      <div className="vll-card vll-student-card">
        {loading ? (
          <LoadingState message="Loading published results…" />
        ) : publishedRows.length === 0 ? (
          <EmptyState message="No results published yet. Your results will appear here when your teacher publishes them." />
        ) : (
          <div className="vll-grid" style={{ gap: '0.85rem' }}>
            {publishedRows.map((row, idx) => (
              <div
                key={row.assignment_id ?? `${row.practical_id}-${idx}`}
                className="vll-student-mobile-card"
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong style={{ fontSize: '1.02rem', color: 'var(--color-navy-dark)' }}>
                      {row.practical_number != null ? `#${row.practical_number}: ` : ''}
                      {row.practical_title || 'Practical'}
                    </strong>
                    <div className="vll-hint" style={{ marginTop: '0.2rem' }}>
                      {row.subject_code ? `${row.subject_code} — ` : ''}
                      {row.subject_name || 'Subject'}
                      {row.published_at ? ` · Published ${formatReportDate(row.published_at)}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <Badge variant="success">Published</Badge>
                    <Badge variant="info">{formatMarks(row.total_marks, row.max_marks)}</Badge>
                    {row.percentage != null && (
                      <Badge variant="neutral">{formatPercentage(row.percentage)}</Badge>
                    )}
                  </div>
                </div>

                {row.feedback && (
                  <p style={{ margin: '0.6rem 0 0', fontSize: '0.92rem', whiteSpace: 'pre-wrap' }}>
                    {row.feedback}
                  </p>
                )}

                {row.assignment_id && (
                  <div style={{ marginTop: '0.75rem' }}>
                    <Link
                      className="vll-btn vll-btn-secondary vll-btn-sm"
                      to={`/student/practicals/${row.assignment_id}/status`}
                    >
                      View Details
                    </Link>
                  </div>
                )}
              </div>
            ))}

            {totalPages > 1 && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.75rem',
                  marginTop: '0.5rem',
                  flexWrap: 'wrap',
                }}
              >
                <span className="vll-hint">
                  Showing page {page} of {totalPages}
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
            )}
          </div>
        )}
      </div>
    </div>
  );
}
