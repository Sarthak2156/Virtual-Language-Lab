import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { isProfileComplete } from '../lib/academics.js';
import { fetchNotifications, studentFetchDashboard } from '../lib/api.js';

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
    { to: '/student', label: 'Home', end: true, icon: 'home' },
    { to: '/student/tasks', label: 'My Tasks', icon: 'tasks' },
    { to: '/student/results', label: 'Results', icon: 'results' },
    { to: '/notifications', label: 'Notifications', icon: 'bell' },
    { to: '/profile', label: 'Profile', icon: 'profile' },
  ],
};

const ROLE_PORTAL_LABEL = {
  admin: 'Administrator Portal',
  teacher: 'Teacher Academic Portal',
  student: 'Student Practical Portal',
};

function StudentNavIcon({ name }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };
  if (name === 'home') {
    return (
      <svg {...common}>
        <path d="M3 10.5L12 3l9 7.5" />
        <path d="M5 9.5V20h14V9.5" />
      </svg>
    );
  }
  if (name === 'tasks') {
    return (
      <svg {...common}>
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    );
  }
  if (name === 'results') {
    return (
      <svg {...common}>
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M4 22h16" />
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
      </svg>
    );
  }
  if (name === 'bell') {
    return (
      <svg {...common}>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

export default function PortalLayout({ children }) {
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [flashToast, setFlashToast] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [pendingTaskCount, setPendingTaskCount] = useState(0);

  useEffect(() => {
    if (location.state?.toast) {
      setFlashToast(location.state.toast);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.pathname, location.state, navigate]);

  const profileReady = isProfileComplete(profile);
  const isStudentApp = profile?.role === 'student' && profileReady;
  const isStudentAttemptPage = isStudentApp && /^\/student\/practicals\/[^/]+$/.test(location.pathname);
  const navItems = profileReady
    ? (NAV_BY_ROLE[profile?.role] ?? [])
    : [{ to: '/profile', label: 'Complete Profile' }];
  const currentItem = navItems.find((item) =>
    item.end ? location.pathname === item.to : location.pathname.startsWith(item.to),
  );

  useEffect(() => {
    let active = true;
    if (!isStudentApp) return () => { active = false; };
    Promise.resolve(fetchNotifications())
      .then((items) => {
        if (!active || !Array.isArray(items)) return;
        setUnreadCount(items.filter((n) => !n.is_read).length);
      })
      .catch(() => {});

    if (profile?.id) {
      Promise.resolve(studentFetchDashboard(profile.id))
        .then((res) => {
          if (!active || !res) return;
          const asgs = (res.assignments ?? []).filter((a) => a.practicals?.is_active !== false);
          const atts = res.attempts ?? [];
          const perms = res.activePermissions ?? [];
          const pending = asgs.filter((a) => {
            if (!a.is_open) return false;
            const latest = atts.find((at) => at.practical_assignment_id === a.id);
            const hasPerm = perms.some((p) => p.practical_assignment_id === a.id);
            if (!latest) return true;
            return latest.status === 'in_progress' || hasPerm;
          }).length;
          setPendingTaskCount(pending);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [isStudentApp, location.pathname, profile?.id]);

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
    <div className={`vll-shell ${isStudentApp ? 'vll-shell-student' : ''} ${isStudentAttemptPage ? 'vll-shell-student-attempt' : ''}`}>
      <header className={`vll-topbar ${isStudentApp ? 'vll-topbar-compact' : ''}`}>
        <div className="vll-brand">
          {!isStudentApp && (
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
          )}
          <img src="/college-logo.png" alt="Government Polytechnic, Chhatrapati Sambhajinagar logo" />
          <div className="vll-brand-text">
            {isStudentApp ? (
              <span className="vll-brand-title vll-student-college-title">
                Government Polytechnic, Chhatrapati Sambhajinagar
              </span>
            ) : (
              <>
                <span className="vll-brand-title">Virtual Language Lab</span>
                <span className="vll-brand-sub">Government Polytechnic, Chhatrapati Sambhajinagar</span>
              </>
            )}
          </div>
        </div>
        {isStudentApp ? (
          <Link
            to="/notifications"
            className="vll-bell-btn"
            aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
          >
            <StudentNavIcon name="bell" />
            {unreadCount > 0 && (
              <span className="vll-bell-badge">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </Link>
        ) : (
          <div className="vll-topbar-actions">
            <span className="vll-topbar-user">{profile?.full_name}</span>
            <button type="button" className="vll-btn vll-btn-ghost vll-btn-sm" onClick={handleLogout}>
              Sign Out
            </button>
          </div>
        )}
      </header>

      {!isStudentApp && (
        <div className="vll-portal-banner">
          <p className="vll-portal-banner-title">
            {ROLE_PORTAL_LABEL[profile?.role] ?? 'Virtual Language Lab'}
            {currentItem ? <span className="vll-portal-current"> · {currentItem.label}</span> : null}
          </p>
          <span className="vll-portal-banner-meta">
            Role: {String(profile?.role ?? '').toUpperCase()}
          </span>
        </div>
      )}

      {!isStudentApp && menuOpen && (
        <div
          className="vll-drawer-backdrop"
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="vll-body">
        {!isStudentApp && (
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
        )}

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

      {isStudentApp && !isStudentAttemptPage && (
        <nav className="vll-student-bottom-nav" aria-label="Student navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `vll-student-bottom-link ${isActive ? 'active' : ''}`}
            >
              <span className="vll-student-bottom-icon">
                <StudentNavIcon name={item.icon} />
                {item.icon === 'bell' && unreadCount > 0 && (
                  <span className="vll-student-bottom-badge" aria-label={`${unreadCount} unread`}>
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
                {item.icon === 'tasks' && pendingTaskCount > 0 && (
                  <span className="vll-student-bottom-dot" aria-hidden="true" />
                )}
              </span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
