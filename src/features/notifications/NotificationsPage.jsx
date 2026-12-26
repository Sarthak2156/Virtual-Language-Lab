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
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem' }}>
                  <span
                    aria-hidden="true"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '30px',
                      height: '30px',
                      borderRadius: '10px',
                      background: n.is_read ? '#f1f5f9' : '#e0ecff',
                      color: n.is_read ? '#64748b' : '#1e3a8a',
                      flexShrink: 0,
                      marginTop: '0.1rem',
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                  </span>
                  <div>
                    <div className="vll-actions" style={{ alignItems: 'center', marginBottom: '0.2rem' }}>
                      <strong>{n.title}</strong>
                      {!n.is_read && <Badge variant="info">New</Badge>}
                    </div>
                    <div style={{ fontSize: '0.9rem' }}>{n.message}</div>
                    <div className="vll-hint">{formatDateTime(n.created_at)}</div>
                  </div>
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
