import React, { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { studentFetchDashboard } from '../../lib/api.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader } from '../../components/UI.jsx';

export default function StudentResultsPage() {
  const { profile } = useAuth();
  const [data, setData] = useState({ evaluations: [], assignments: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    studentFetchDashboard(profile.id)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [profile.id]);

  if (loading) return <LoadingState message="Loading published results…" />;

  return (
    <div>
      <PageHeader title="Published Results" subtitle="Only finalized results published by your teacher are displayed here." />
      <Alert variant="error">{error}</Alert>

      <div className="vll-card">
        {data.evaluations.length === 0 ? (
          <EmptyState message="No results have been published yet." />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead><tr><th>Practical</th><th>Attempt</th><th>Marks</th><th>Feedback</th><th>Published</th></tr></thead>
                <tbody>
                  {data.evaluations.map((ev) => {
                    const assign = data.assignments.find((a) => a.id === ev.student_attempts?.practical_assignment_id);
                    return (
                      <tr key={ev.id}>
                        <td>
                          <strong>{assign ? `#${assign.practicals?.number}: ${assign.practicals?.title}` : 'Practical'}</strong>
                          {assign && <div className="vll-hint">{assign.subjects?.code}</div>}
                        </td>
                        <td>
                          #{ev.student_attempts?.attempt_number ?? 1}{' '}
                          {ev.student_attempts?.is_late && <Badge variant="danger">Late</Badge>}
                        </td>
                        <td><Badge variant="success">{ev.total_marks} / {ev.max_marks}</Badge></td>
                        <td style={{ whiteSpace: 'pre-wrap' }}>{ev.feedback || '—'}</td>
                        <td className="vll-hint">{formatDateTime(ev.published_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {data.evaluations.map((ev) => {
                const assign = data.assignments.find((a) => a.id === ev.student_attempts?.practical_assignment_id);
                return (
                  <div key={ev.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.9rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                      <strong>{assign ? `#${assign.practicals?.number}: ${assign.practicals?.title}` : 'Practical'}</strong>
                      <Badge variant="success">{ev.total_marks} / {ev.max_marks}</Badge>
                    </div>
                    <div className="vll-hint" style={{ margin: '0.25rem 0 0.45rem' }}>
                      {assign?.subjects?.code ? `${assign.subjects.code} · ` : ''}Attempt #{ev.student_attempts?.attempt_number ?? 1}
                      {ev.student_attempts?.is_late ? ' · Late' : ''} · {formatDateTime(ev.published_at)}
                    </div>
                    {ev.feedback && <p style={{ margin: 0, fontSize: '0.9rem', whiteSpace: 'pre-wrap' }}>{ev.feedback}</p>}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
