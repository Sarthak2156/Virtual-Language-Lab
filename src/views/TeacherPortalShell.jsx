import { useEffect, useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import { fetchTeacherFoundationSummary } from '../services/authService.js';
import styles from './TeacherPortalShell.module.css';

export default function TeacherPortalShell({ profile }) {
  const [summary, setSummary] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let isMounted = true;
    fetchTeacherFoundationSummary()
      .then((res) => {
        if (isMounted) setSummary(res);
      })
      .catch((err) => {
        if (isMounted) setErrorMsg(err.message || 'Unable to verify teacher access.');
      });
    return () => {
      isMounted = false;
    };
  }, []);

  return (
    <div className={styles.page}>
      <section className={styles.card}>
        <StatusBadge tone="success">✓ Teacher Session Verified</StatusBadge>
        <h1 className={styles.title}>
          Welcome, {profile?.full_name || profile?.email}
        </h1>
        <p className={styles.subtitle}>
          Supabase authentication and Teacher Row Level Security are active. The
          full Teacher Dashboard and Practical 8 evaluation workflows will be
          implemented in the next phase.
        </p>

        {errorMsg && (
          <div className={styles.errorBanner} role="alert">
            <strong>✕ Authorization Check Failed:</strong> {errorMsg}
          </div>
        )}

        {summary && (
          <div className={styles.statsGrid}>
            <div className={styles.statTile}>
              <span className={styles.statLabel}>Registered Students</span>
              <strong className={styles.statValue}>{summary.studentCount}</strong>
            </div>
            <div className={styles.statTile}>
              <span className={styles.statLabel}>Configured Practicals</span>
              <strong className={styles.statValue}>{summary.practicalCount}</strong>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
