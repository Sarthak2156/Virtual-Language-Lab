import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';

const NAV_BY_ROLE = {
  admin: [
    { to: '/admin', label: 'Dashboard', end: true },
    { to: '/admin/users', label: 'Users & Resets' },
    { to: '/admin/academics', label: 'Batches & Subjects' },
    { to: '/admin/practicals', label: 'Practical & Assignment Management' },
    { to: '/admin/progress', label: 'Academic Progress' },
    { to: '/admin/audit', label: 'Audit Logs' },
    { to: '/notifications', label: 'Notifications' },
    { to: '/profile', label: 'Profile & Password' },
  ],
  teacher: [
    { to: '/teacher', label: 'Dashboard', end: true },
    { to: '/teacher/batches', label: 'My Batches' },
    { to: '/teacher/assignments', label: 'Assignments' },
    { to: '/teacher/evaluations', label: 'Evaluations' },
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
  const [menuOpen, setMenuOpen] = useState(false);

  const navItems = NAV_BY_ROLE[profile?.role] ?? [];

  async function handleLogout() {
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
          >
            Menu
          </button>
          <img src="/college-logo.png" alt="Government Polytechnic, Chhatrapati Sambhajinagar logo" />
          <div className="vll-brand-text">
            <span className="vll-brand-title">Virtual Language Lab</span>
            <span className="vll-brand-sub">Government Polytechnic, Chhatrapati Sambhajinagar</span>
          </div>
        </div>
        <div className="vll-actions" style={{ alignItems: 'center' }}>
          <span style={{ fontSize: '0.84rem', color: '#eef2fc' }}>
            {profile?.full_name}
          </span>
          <button type="button" className="vll-btn vll-btn-ghost vll-btn-sm" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </header>

      <div className="vll-portal-banner">
        <p className="vll-portal-banner-title">{ROLE_PORTAL_LABEL[profile?.role] ?? 'Virtual Language Lab'}</p>
        <span className="vll-portal-banner-meta">
          Role: {String(profile?.role ?? '').toUpperCase()}
        </span>
      </div>

      <div className="vll-body">
        <nav className={`vll-sidebar ${menuOpen ? 'open' : ''}`} aria-label="Primary navigation">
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
        </nav>

        <main className="vll-main">{children}</main>
      </div>
    </div>
  );
}
