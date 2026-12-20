import React from 'react';

export function Alert({ variant = 'info', children, role }) {
  if (!children) return null;
  const computedRole = role ?? (variant === 'error' ? 'alert' : 'status');
  return (
    <div className={`vll-alert vll-alert-${variant}`} role={computedRole}>
      {children}
    </div>
  );
}

export function Badge({ variant = 'neutral', children }) {
  return <span className={`vll-badge vll-badge-${variant}`}>{children}</span>;
}

export function StatCard({ label, value }) {
  return (
    <div className="vll-stat">
      <div className="vll-stat-label">{label}</div>
      <div className="vll-stat-value">{value}</div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="vll-page-header">
      <div>
        <h1 className="vll-page-title">{title}</h1>
        {subtitle && <p className="vll-page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="vll-actions">{actions}</div>}
    </div>
  );
}

export function LoadingState({ message = 'Loading…' }) {
  return (
    <div className="vll-card vll-empty" role="status">
      {message}
    </div>
  );
}

export function EmptyState({ message = 'No records found.' }) {
  return <div className="vll-empty">{message}</div>;
}

export function Modal({ open, title, onClose, children }) {
  if (!open) return null;
  return (
    <div
      className="vll-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="vll-modal">
        <div className="vll-modal-header">
          <h2 className="vll-modal-title">{title}</h2>
          <button
            type="button"
            className="vll-btn vll-btn-secondary vll-btn-sm"
            onClick={onClose}
            aria-label="Close dialog"
          >
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
