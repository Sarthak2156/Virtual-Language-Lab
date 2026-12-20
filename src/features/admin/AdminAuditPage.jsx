import React, { useEffect, useState } from 'react';
import { adminFetchAuditLogs } from '../../lib/api.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader } from '../../components/UI.jsx';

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
          <div className="vll-table-wrap">
            <table className="vll-table">
              <thead><tr><th>Timestamp</th><th>Action</th><th>Actor</th><th>Target</th><th>Metadata</th></tr></thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="vll-hint">{formatDateTime(log.created_at)}</td>
                    <td><Badge variant="info">{log.action}</Badge></td>
                    <td>{log.profiles ? `${log.profiles.full_name} (${log.profiles.role})` : 'System'}</td>
                    <td>{log.target_type}</td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem' }}>{JSON.stringify(log.metadata_json)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
