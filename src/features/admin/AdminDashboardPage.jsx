import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  adminCheckDriveHealth,
  adminFetchMediaBackupHealth,
  adminFetchOverview,
  adminRetryFailedMediaBackups,
} from '../../lib/api.js';
import { Alert, Badge, LoadingState, PageHeader, StatCard } from '../../components/UI.jsx';

export default function AdminDashboardPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [driveChecking, setDriveChecking] = useState(false);
  const [driveResult, setDriveResult] = useState(null);
  const [driveError, setDriveError] = useState('');
  const [backupHealth, setBackupHealth] = useState(null);
  const [retryingBackups, setRetryingBackups] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');

  useEffect(() => {
    Promise.all([
      adminFetchOverview(),
      adminFetchMediaBackupHealth().catch(() => null),
    ])
      .then(([overview, health]) => {
        setData(overview);
        setBackupHealth(health);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  async function handleRetryBackups() {
    setRetryingBackups(true);
    setBackupNotice('');
    setDriveError('');
    try {
      const res = await adminRetryFailedMediaBackups();
      setBackupNotice(`Backup retry completed: ${res.backedUp ?? 0} backed up, ${res.failed ?? 0} failed.`);
      const health = await adminFetchMediaBackupHealth().catch(() => null);
      if (health) setBackupHealth(health);
    } catch (err) {
      setDriveError(err.message || 'Unable to retry failed backups.');
    } finally {
      setRetryingBackups(false);
    }
  }

  async function handleTestDriveConnection() {
    setDriveChecking(true);
    setDriveError('');
    try {
      const res = await adminCheckDriveHealth();
      setDriveResult(res);
    } catch (err) {
      setDriveResult(null);
      setDriveError(err.message || 'Unable to check Google Drive connection.');
    } finally {
      setDriveChecking(false);
    }
  }

  if (loading) return <LoadingState message="Loading admin dashboard…" />;

  const profiles = data?.profiles ?? [];
  const students = profiles.filter((p) => p.role === 'student' && p.is_active).length;
  const teachers = profiles.filter((p) => p.role === 'teacher' && p.is_active).length;
  const batches = (data?.batches ?? []).filter((b) => b.is_active).length;
  const subjects = (data?.subjects ?? []).filter((s) => s.is_active).length;
  const practicals = (data?.practicals ?? []).filter((p) => p.is_active).length;
  const allocations = (data?.assignments ?? []).filter((a) => a.is_active).length;
  const pendingResets = (data?.resets ?? []).filter((r) => r.status === 'pending').length;
  const attempts = data?.attempts ?? [];
  const pendingReviews = attempts.filter((a) => a.status === 'submitted').length;
  const lateSubmissions = attempts.filter((a) => a.is_late).length;

  return (
    <div>
      <PageHeader
        title="Admin Dashboard"
        subtitle="Manage accounts, academic structure, practical versions, and platform oversight."
      />
      <Alert variant="error">{error}</Alert>

      <div className="vll-grid vll-grid-4" style={{ marginBottom: '1.25rem' }}>
        <StatCard label="Active Students" value={students} />
        <StatCard label="Active Teachers" value={teachers} />
        <StatCard label="Active Batches" value={batches} />
        <StatCard label="Active Subjects" value={subjects} />
        <StatCard label="Teacher Allocations" value={allocations} />
        <StatCard label="Practicals" value={practicals} />
        <StatCard label="Pending Evaluations" value={pendingReviews} />
        <StatCard label="Pending Reset Requests" value={pendingResets} />
      </div>

      <div className="vll-grid vll-grid-2">
        <div className="vll-card">
          <h2 style={{ marginTop: 0, fontSize: '1.1rem', color: 'var(--color-navy)' }}>Quick Actions</h2>
          <div className="vll-actions">
            <Link className="vll-btn vll-btn-primary vll-btn-sm" to="/admin/users">Manage Users & Resets</Link>
            <Link className="vll-btn vll-btn-secondary vll-btn-sm" to="/admin/academics">Batches & Allocations</Link>
            <Link className="vll-btn vll-btn-secondary vll-btn-sm" to="/admin/practicals">Practical & Assignment Management</Link>
            <Link className="vll-btn vll-btn-secondary vll-btn-sm" to="/admin/progress">Academic Progress</Link>
          </div>
        </div>
        <div className="vll-card">
          <h2 style={{ marginTop: 0, fontSize: '1.1rem', color: 'var(--color-navy)' }}>Submission Summary</h2>
          <p className="vll-hint" style={{ margin: '0.25rem 0' }}>Total attempts: <strong>{attempts.length}</strong></p>
          <p className="vll-hint" style={{ margin: '0.25rem 0' }}>Evaluated: <strong>{attempts.filter((a) => a.status === 'evaluated').length}</strong></p>
          <p className="vll-hint" style={{ margin: '0.25rem 0' }}>Late submissions flagged: <strong>{lateSubmissions}</strong></p>
        </div>
      </div>

      <div className="vll-card" style={{ marginTop: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--color-navy)' }}>
              Google Drive Backup Connection (Staging Test)
            </h2>
            <p className="vll-hint" style={{ margin: '0.25rem 0 0' }}>
              Temporary Admin-only check against the deployed <code>drive-health-check</code> Edge Function.
            </p>
          </div>
          <button
            type="button"
            className="vll-btn vll-btn-primary vll-btn-sm"
            disabled={driveChecking}
            onClick={handleTestDriveConnection}
          >
            {driveChecking ? 'Checking…' : 'Test Google Drive Connection'}
          </button>
        </div>

        {backupHealth && (
          <div style={{ marginTop: '0.75rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
            <Badge variant="neutral">Verified Media: {backupHealth.totalVerified ?? 0}</Badge>
            <Badge variant="success">Backed Up: {backupHealth.backedUp ?? 0}</Badge>
            <Badge variant="warning">Pending: {backupHealth.pending ?? 0}</Badge>
            <Badge variant={(backupHealth.failed ?? 0) > 0 ? 'danger' : 'neutral'}>
              Failed: {backupHealth.failed ?? 0}
            </Badge>
            {((backupHealth.pending ?? 0) > 0 || (backupHealth.failed ?? 0) > 0) && (
              <button
                type="button"
                className="vll-btn vll-btn-secondary vll-btn-sm"
                disabled={retryingBackups}
                onClick={handleRetryBackups}
              >
                {retryingBackups ? 'Retrying…' : 'Retry Failed Backups'}
              </button>
            )}
          </div>
        )}
        <Alert variant="success">{backupNotice}</Alert>

        <Alert variant="error">{driveError}</Alert>

        {driveResult && (
          <div style={{ marginTop: '0.85rem', display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
            <Badge variant={driveResult.httpStatus === 200 ? 'success' : 'danger'}>
              HTTP {driveResult.httpStatus}
            </Badge>
            <Badge variant={driveResult.connected ? 'success' : 'danger'}>
              Connected: {driveResult.connected ? 'Yes' : 'No'}
            </Badge>
            <Badge variant={driveResult.folderAccessible ? 'success' : 'danger'}>
              Folder Accessible: {driveResult.folderAccessible ? 'Yes' : 'No'}
            </Badge>
            {driveResult.errorCategory && (
              <Badge variant="warning">Error Category: {driveResult.errorCategory}</Badge>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
