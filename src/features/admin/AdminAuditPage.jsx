import React, { useEffect, useState } from 'react';
import { adminFetchAuditLogs } from '../../lib/api.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader } from '../../components/UI.jsx';

function formatAuditActor(log) {
  if (log.profiles) return `${log.profiles.full_name} (${log.profiles.role})`;
  return log.actor_id ? 'Deleted User' : 'System';
}

export default function AdminAuditPage() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    adminFetchAuditLogs()
      .then(setLogs)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState message="Loading audit logs…" />;

  return (
    <div>
      <PageHeader
        title="Audit Logs"
        subtitle="Tamper-resistant record of privileged administrative, submission, and evaluation events."
      />
      <Alert variant="error">{error}</Alert>

      <div className="vll-card">
        {logs.length === 0 ? (
          <EmptyState message="No audit records yet." />
        ) : (
          <>
            <div className="vll-desktop-table vll-table-wrap">
              <table className="vll-table">
                <thead><tr><th>Timestamp</th><th>Action</th><th>Actor</th><th>Target</th><th>Metadata</th></tr></thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td className="vll-hint">{formatDateTime(log.created_at)}</td>
                      <td><Badge variant="info">{log.action}</Badge></td>
                      <td>{formatAuditActor(log)}</td>
                      <td>{log.target_type}</td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', wordBreak: 'break-word' }}>{JSON.stringify(log.metadata_json)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="vll-mobile-cards">
              {logs.map((log) => (
                <div key={log.id} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <Badge variant="info">{log.action}</Badge>
                    <span className="vll-hint">{formatDateTime(log.created_at)}</span>
                  </div>
                  <div style={{ fontSize: '0.86rem', margin: '0.35rem 0' }}>
                    <strong>{formatAuditActor(log)}</strong> · {log.target_type}
                  </div>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', wordBreak: 'break-word', color: 'var(--color-text-secondary)' }}>
                    {JSON.stringify(log.metadata_json)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
