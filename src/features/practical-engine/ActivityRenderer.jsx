import React, { useState } from 'react';
import { getActivityType } from './activityRegistry.js';
import { Badge } from '../../components/UI.jsx';

export default function ActivityRenderer({ activity, value, onChange, disabled = false, scenario = null }) {
  const def = getActivityType(activity.activity_type);
  const config = activity.config_json ?? {};
  const response = value ?? def?.createEmptyResponse?.() ?? {};
  const [pasteNotice, setPasteNotice] = useState('');

  function blockPaste(e) {
    if (disabled) return;
    e.preventDefault();
    setPasteNotice('Please write your email yourself. Pasting content is disabled for this activity.');
  }

  function handleBodyKeyDown(e) {
    if (disabled) return;
    const isPasteShortcut =
      ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') ||
      (e.shiftKey && e.key === 'Insert');
    if (isPasteShortcut) {
      e.preventDefault();
      setPasteNotice('Please write your email yourself. Pasting content is disabled for this activity.');
    }
  }

  function update(patch) {
    if (disabled) return;
    const base =
      activity.activity_type === 'email_draft' && !config.noPrefill && !response.to && scenario?.hrEmail
        ? { ...response, to: scenario.hrEmail }
        : response;
    onChange?.({ ...base, ...patch });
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
          {(config.options ?? []).map((opt) => {
            const normOptId = String(opt.id ?? '').trim().toLowerCase();
            const normSelId = String(response.selectedOptionId ?? response.selected_option_id ?? '').trim().toLowerCase();
            const isChecked = Boolean(normOptId) && normSelId === normOptId;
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
                  background: isChecked ? 'var(--color-primary-soft)' : '#fff',
                }}
              >
                <input
                  type="radio"
                  name={`act-${activity.id}`}
                  value={opt.id}
                  checked={isChecked}
                  disabled={disabled}
                  onChange={() => update({ selectedOptionId: normOptId || opt.id })}
                />
                <span>{opt.text}</span>
              </label>
            );
          })}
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
              value={response.to ? response.to : (!config.noPrefill ? (scenario?.hrEmail ?? '') : '')}
              disabled={disabled}
              placeholder={config.noPrefill ? 'Enter the HR manager email from your scenario' : 'hr@company.demo.vll'}
              onChange={(e) => update({ to: e.target.value })}
            />
            {!config.noPrefill && scenario?.hrManager && (
              <span className="vll-hint">Simulated HR recipient: {scenario.hrManager}</span>
            )}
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
            <label htmlFor={`email-body-${activity.id}`}>Email Body</label>
            <textarea
              id={`email-body-${activity.id}`}
              className="vll-textarea"
              style={{ minHeight: '180px' }}
              value={response.body ?? ''}
              disabled={disabled}
              placeholder="Professional greeting, self-introduction, internship request, skills/project, challenge response, and polite closing…"
              onPaste={blockPaste}
              onDrop={blockPaste}
              onKeyDown={handleBodyKeyDown}
              onChange={(e) => {
                if (pasteNotice) setPasteNotice('');
                update({ body: e.target.value });
              }}
            />
            {pasteNotice && (
              <div className="vll-alert vll-alert-warning" role="status" style={{ marginTop: '0.35rem', marginBottom: 0 }}>
                {pasteNotice}
              </div>
            )}
            {config.suggestedWords && (
              <span className="vll-hint">
                Word count: {String(response.body ?? '').trim() ? String(response.body ?? '').trim().split(/\s+/).length : 0} (suggested: {config.suggestedWords} words)
              </span>
            )}
          </div>
          {(config.fields?.includes('signature') || response.signature !== undefined) && (
            <div className="vll-field">
              <label htmlFor={`email-sig-${activity.id}`}>Signature</label>
              <textarea
                id={`email-sig-${activity.id}`}
                className="vll-textarea"
                style={{ minHeight: '72px' }}
                value={response.signature ?? ''}
                disabled={disabled}
                placeholder="Sincerely,&#10;Your Full Name&#10;Diploma Computer Engineering&#10;Phone / Email"
                onChange={(e) => update({ signature: e.target.value })}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
