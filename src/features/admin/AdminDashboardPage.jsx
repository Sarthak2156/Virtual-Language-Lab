import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminFetchOverview } from '../../lib/api.js';
import { Alert, LoadingState, PageHeader, StatCard } from '../../components/UI.jsx';

export default function AdminDashboardPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    adminFetchOverview()
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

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
    </div>
  );
}
