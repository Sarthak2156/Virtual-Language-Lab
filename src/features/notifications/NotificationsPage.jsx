import React, { useEffect, useState } from 'react';
import { fetchNotifications, markNotificationRead } from '../../lib/api.js';
import { formatDateTime } from '../../lib/validation.js';
import { Alert, Badge, EmptyState, LoadingState, PageHeader } from '../../components/UI.jsx';

export default function NotificationsPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    try {
      setError('');
      setItems(await fetchNotifications());
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (loading) return <LoadingState message="Loading notifications…" />;

  return (
    <div>
      <PageHeader title="Notifications" subtitle="In-app updates about allocations, submissions, results, and resubmissions." />
      <Alert variant="error">{error}</Alert>

      <div className="vll-card">
        {items.length === 0 ? (
          <EmptyState message="You have no notifications yet." />
        ) : (
          <div className="vll-grid" style={{ gap: '0.75rem' }}>
            {items.map((n) => (
              <div
                key={n.id}
                style={{
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '0.85rem',
                  background: n.is_read ? '#fff' : 'var(--color-primary-soft)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                }}
              >
                <div>
                  <div className="vll-actions" style={{ alignItems: 'center', marginBottom: '0.2rem' }}>
                    <strong>{n.title}</strong>
                    {!n.is_read && <Badge variant="info">New</Badge>}
                  </div>
                  <div style={{ fontSize: '0.9rem' }}>{n.message}</div>
                  <div className="vll-hint">{formatDateTime(n.created_at)}</div>
                </div>
                {!n.is_read && (
                  <button
                    type="button"
                    className="vll-btn vll-btn-secondary vll-btn-sm"
                    onClick={async () => {
                      setError('');
                      try {
                        await markNotificationRead(n.id);
                        await load();
                      } catch (err) {
                        setError(err.message);
                      }
                    }}
                  >
                    Mark Read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
