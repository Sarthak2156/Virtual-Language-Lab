import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { isProfileComplete } from '../lib/academics.js';

const NAV_BY_ROLE = {
  admin: [
    { to: '/admin', label: 'Dashboard', end: true },
    { to: '/admin/users', label: 'Users & Resets' },
    { to: '/admin/academics', label: 'Batches & Subjects' },
    { to: '/admin/practicals', label: 'Practical & Assignment Management' },
    { to: '/admin/builder', label: 'Practical Builder' },
    { to: '/admin/progress', label: 'Academic Progress' },
    { to: '/admin/reports', label: 'Academic Reports' },
    { to: '/admin/audit', label: 'Audit Logs' },
    { to: '/notifications', label: 'Notifications' },
    { to: '/profile', label: 'Profile & Password' },
  ],
  teacher: [
    { to: '/teacher', label: 'Dashboard', end: true },
    { to: '/teacher/batches', label: 'My Batches' },
    { to: '/teacher/assignments', label: 'Assignments' },
    { to: '/teacher/evaluations', label: 'Evaluations' },
    { to: '/teacher/reports', label: 'Academic Reports' },
    { to: '/notifications', label: 'Notifications' },
    { to: '/profile', label: 'Profile' },
  ],
  student: [
    { to: '/student', label: 'Dashboard', end: true },
    { to: '/student/results', label: 'Published Results' },
    { to: '/notifications', label: 'Notifications' },
    { to: '/profile', label: 'Profile' },
  ],
};

const ROLE_PORTAL_LABEL = {
  admin: 'Administrator Portal',
  teacher: 'Teacher Academic Portal',
  student: 'Student Practical Portal',
};

export default function PortalLayout({ children }) {
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [flashToast, setFlashToast] = useState('');

  useEffect(() => {
    if (location.state?.toast) {
      setFlashToast(location.state.toast);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.pathname, location.state, navigate]);

  const profileReady = isProfileComplete(profile);
  const navItems = profileReady
    ? (NAV_BY_ROLE[profile?.role] ?? [])
    : [{ to: '/profile', label: 'Complete Profile' }];
  const currentItem = navItems.find((item) =>
    item.end ? location.pathname === item.to : location.pathname.startsWith(item.to),
  );

  // Close drawer after navigation
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Prevent background page scrolling and allow Escape key to close drawer
  useEffect(() => {
    if (!menuOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  async function handleLogout() {
    setMenuOpen(false);
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="vll-shell">
      <header className="vll-topbar">
        <div className="vll-brand">
          <button
            type="button"
            className="vll-mobile-menu-btn"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
            aria-controls="vll-primary-nav"
          >
            {menuOpen ? 'Close' : 'Menu'}
          </button>
          <img src="/college-logo.png" alt="Government Polytechnic, Chhatrapati Sambhajinagar logo" />
          <div className="vll-brand-text">
            <span className="vll-brand-title">Virtual Language Lab</span>
            <span className="vll-brand-sub">Government Polytechnic, Chhatrapati Sambhajinagar</span>
          </div>
        </div>
        <div className="vll-topbar-actions">
          <span className="vll-topbar-user">{profile?.full_name}</span>
          <button type="button" className="vll-btn vll-btn-ghost vll-btn-sm" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </header>

      <div className="vll-portal-banner">
        <p className="vll-portal-banner-title">
          {profile?.role === 'student' ? (
            'Government Polytechnic, Chhatrapati Sambhajinagar'
          ) : (
            <>
              {ROLE_PORTAL_LABEL[profile?.role] ?? 'Virtual Language Lab'}
              {currentItem ? <span className="vll-portal-current"> · {currentItem.label}</span> : null}
            </>
          )}
        </p>
        <span className="vll-portal-banner-meta">
          Role: {String(profile?.role ?? '').toUpperCase()}
        </span>
      </div>

      {menuOpen && (
        <div
          className="vll-drawer-backdrop"
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="vll-body">
        <nav
          id="vll-primary-nav"
          className={`vll-sidebar ${menuOpen ? 'open' : ''}`}
          aria-label="Primary navigation"
        >
          <div className="vll-drawer-header">
            <div>
              <div className="vll-drawer-user">{profile?.full_name || 'User'}</div>
              <div className="vll-drawer-role">{ROLE_PORTAL_LABEL[profile?.role] ?? 'Portal'}</div>
            </div>
            <button
              type="button"
              className="vll-btn vll-btn-secondary vll-btn-sm"
              onClick={() => setMenuOpen(false)}
              aria-label="Close navigation menu"
            >
              Close
            </button>
          </div>

          <div className="vll-drawer-links">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `vll-nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setMenuOpen(false)}
              >
                {item.label}
              </NavLink>
            ))}
          </div>

          <div className="vll-drawer-footer">
            <button type="button" className="vll-btn vll-btn-secondary" style={{ width: '100%' }} onClick={handleLogout}>
              Sign Out
            </button>
          </div>
        </nav>

        <main className="vll-main">
          {flashToast && (
            <div
              role="status"
              aria-live="polite"
              style={{
                background: '#ecfdf5',
                border: '1px solid #16a34a',
                color: '#166534',
                padding: '0.85rem 1rem',
                borderRadius: 'var(--radius-sm)',
                marginBottom: '1rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
                fontWeight: 600,
              }}
            >
              <span>{flashToast}</span>
              <button
                type="button"
                className="vll-btn vll-btn-secondary vll-btn-sm"
                onClick={() => setFlashToast('')}
              >
                Dismiss
              </button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
