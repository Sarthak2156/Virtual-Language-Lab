import React from 'react';
import { getActivityType } from './activityRegistry.js';
import { Badge } from '../../components/UI.jsx';

export default function ActivityRenderer({ activity, value, onChange, disabled = false }) {
  const def = getActivityType(activity.activity_type);
  const config = activity.config_json ?? {};
  const response = value ?? def?.createEmptyResponse?.() ?? {};

  function update(patch) {
    if (disabled) return;
    onChange?.({ ...response, ...patch });
  }

  return (
    <div className="vll-card" data-activity-id={activity.id}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
        <div className="vll-actions" style={{ alignItems: 'center' }}>
          <Badge variant="info">Activity {activity.sort_order}</Badge>
          <Badge variant="neutral">{def?.label ?? activity.activity_type}</Badge>
          <Badge variant={activity.grading_mode === 'auto' ? 'success' : 'warning'}>
            {activity.grading_mode === 'auto' ? 'Auto-graded' : 'Teacher-graded'}
          </Badge>
        </div>
        <span className="vll-hint" style={{ fontWeight: 600 }}>
          {activity.max_marks} mark{Number(activity.max_marks) === 1 ? '' : 's'}
        </span>
      </div>

      <p style={{ margin: '0.4rem 0 0.9rem', fontWeight: 500, whiteSpace: 'pre-wrap' }}>
        {activity.prompt}
      </p>

      {activity.activity_type === 'single_choice' && (
        <div className="vll-grid" style={{ gap: '0.45rem' }}>
          {(config.options ?? []).map((opt) => (
            <label
              key={opt.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                padding: '0.55rem 0.75rem',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-sm)',
                cursor: disabled ? 'default' : 'pointer',
                background: response.selectedOptionId === opt.id ? 'var(--color-primary-soft)' : '#fff',
              }}
            >
              <input
                type="radio"
                name={`act-${activity.id}`}
                value={opt.id}
                checked={response.selectedOptionId === opt.id}
                disabled={disabled}
                onChange={() => update({ selectedOptionId: opt.id })}
              />
              <span>{opt.text}</span>
            </label>
          ))}
        </div>
      )}

      {activity.activity_type === 'multiple_choice' && (
        <div className="vll-grid" style={{ gap: '0.45rem' }}>
          {(config.options ?? []).map((opt) => {
            const selected = Array.isArray(response.selectedOptionIds) ? response.selectedOptionIds : [];
            const checked = selected.includes(opt.id);
            return (
              <label
                key={opt.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.6rem',
                  padding: '0.55rem 0.75rem',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-sm)',
                  cursor: disabled ? 'default' : 'pointer',
                  background: checked ? 'var(--color-primary-soft)' : '#fff',
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => {
                    const next = checked ? selected.filter((x) => x !== opt.id) : [...selected, opt.id];
                    update({ selectedOptionIds: next });
                  }}
                />
                <span>{opt.text}</span>
              </label>
            );
          })}
        </div>
      )}

      {activity.activity_type === 'command_text' && (
        <div className="vll-field">
          <label htmlFor={`cmd-${activity.id}`}>Your Command / Answer</label>
          <input
            id={`cmd-${activity.id}`}
            className="vll-input"
            style={{ fontFamily: 'var(--font-mono)' }}
            value={response.text ?? ''}
            disabled={disabled}
            placeholder={config.placeholder || 'Enter command or structured text'}
            onChange={(e) => update({ text: e.target.value })}
          />
        </div>
      )}

      {activity.activity_type === 'short_answer' && (
        <div className="vll-field">
          <label htmlFor={`short-${activity.id}`}>Short Answer</label>
          <textarea
            id={`short-${activity.id}`}
            className="vll-textarea"
            style={{ minHeight: '72px' }}
            value={response.text ?? ''}
            disabled={disabled}
            placeholder={config.placeholder || 'Write a concise response…'}
            onChange={(e) => update({ text: e.target.value })}
          />
        </div>
      )}

      {activity.activity_type === 'long_answer' && (
        <div className="vll-field">
          <label htmlFor={`long-${activity.id}`}>Written Response</label>
          <textarea
            id={`long-${activity.id}`}
            className="vll-textarea"
            style={{ minHeight: '150px' }}
            value={response.text ?? ''}
            disabled={disabled}
            placeholder={config.placeholder || 'Write your detailed response…'}
            onChange={(e) => update({ text: e.target.value })}
          />
        </div>
      )}

      {activity.activity_type === 'email_draft' && (
        <div className="vll-grid" style={{ gap: '0.65rem' }}>
          {config.scenarioHint && <p className="vll-hint" style={{ margin: 0 }}>{config.scenarioHint}</p>}
          <div className="vll-field">
            <label htmlFor={`email-to-${activity.id}`}>To</label>
            <input
              id={`email-to-${activity.id}`}
              className="vll-input"
              value={response.to ?? ''}
              disabled={disabled}
              placeholder="recipient@example.com"
              onChange={(e) => update({ to: e.target.value })}
            />
          </div>
          <div className="vll-field">
            <label htmlFor={`email-sub-${activity.id}`}>Subject</label>
            <input
              id={`email-sub-${activity.id}`}
              className="vll-input"
              value={response.subject ?? ''}
              disabled={disabled}
              placeholder="Formal email subject"
              onChange={(e) => update({ subject: e.target.value })}
            />
          </div>
          <div className="vll-field">
            <label htmlFor={`email-body-${activity.id}`}>Body</label>
            <textarea
              id={`email-body-${activity.id}`}
              className="vll-textarea"
              style={{ minHeight: '160px' }}
              value={response.body ?? ''}
              disabled={disabled}
              placeholder="Salutation, message body, and sign-off…"
              onChange={(e) => update({ body: e.target.value })}
            />
          </div>
        </div>
      )}
    </div>
  );
}
