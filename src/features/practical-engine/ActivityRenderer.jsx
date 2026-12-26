import React from 'react';
import { getActivityType } from './activityRegistry.js';
import RichTextContent from '../../components/RichTextContent.jsx';
import MediaAttachmentsViewer from '../../components/MediaAttachmentsViewer.jsx';
import StudentMediaAnswerInput from '../../components/StudentMediaAnswerInput.jsx';

const MEDIA_TYPE_LABELS = {
  image_upload: 'Image Upload',
  audio_upload: 'Audio Upload / Recording',
  video_upload: 'Video Upload',
};

export default function ActivityRenderer({
  activity,
  value,
  onChange,
  disabled = false,
  attemptId = null,
  onMediaUploadingChange = null,
  hasError = false,
}) {
  const def = getActivityType(activity.activity_type);
  const config = activity.config_json ?? {};
  const response = value ?? def?.createEmptyResponse?.() ?? {};
  const isRequired = activity.is_required !== false;
  const typeLabel = MEDIA_TYPE_LABELS[activity.activity_type] ?? def?.label ?? activity.activity_type;
  const gradingLabel = activity.grading_mode === 'auto' ? 'Auto-graded' : 'Teacher-graded';

  function update(patch) {
    if (disabled) return;
    onChange?.({ ...response, ...patch });
  }

  return (
    <div className={`vll-card vll-student-card ${hasError ? 'vll-question-card-error' : ''}`} data-activity-id={activity.id}>
      <div className="vll-question-header">
        <span className="vll-question-title">Question {activity.sort_order}</span>
        <span className="vll-question-meta">
          {activity.max_marks} mark{Number(activity.max_marks) === 1 ? '' : 's'}
          {isRequired ? ' · Required' : ''}
        </span>
      </div>
      <div className="vll-question-subtitle">
        {typeLabel} · {gradingLabel}
      </div>
      {hasError && (
        <div className="vll-question-error-hint" role="status">
          Please answer this required question before submitting.
        </div>
      )}

      <div style={{ margin: '0.4rem 0 0.5rem', fontWeight: 500 }}>
        <RichTextContent content={activity.prompt} />
      </div>
      {config.instructions && (
        <div className="vll-hint" style={{ margin: '0 0 0.85rem' }}>
          <RichTextContent content={config.instructions} />
        </div>
      )}
      <MediaAttachmentsViewer attachments={config.mediaAttachments} />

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
            const normOptId = String(opt.id ?? '').trim().toLowerCase();
            const selected = Array.isArray(response.selectedOptionIds)
              ? response.selectedOptionIds.map((x) => String(x ?? '').trim().toLowerCase()).filter(Boolean)
              : [];
            const checked = Boolean(normOptId) && selected.includes(normOptId);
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
                    const set = new Set(selected);
                    if (checked) set.delete(normOptId);
                    else if (normOptId) set.add(normOptId);
                    update({ selectedOptionIds: Array.from(set) });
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
          <div className="vll-field">
            <label htmlFor={`email-to-${activity.id}`}>To</label>
            <input
              id={`email-to-${activity.id}`}
              className="vll-input"
              value={response.to ?? ''}
              disabled={disabled}
              placeholder="Recipient email"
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
            <label htmlFor={`email-body-${activity.id}`}>Email Body</label>
            <textarea
              id={`email-body-${activity.id}`}
              className="vll-textarea"
              style={{ minHeight: '180px' }}
              value={response.body ?? ''}
              disabled={disabled}
              placeholder="Write your email response…"
              onChange={(e) => update({ body: e.target.value })}
          />
        </div>
      </div>
      )}

      {(activity.activity_type === 'image_upload' ||
        activity.activity_type === 'audio_upload' ||
        activity.activity_type === 'video_upload') && (
        <StudentMediaAnswerInput
          activityType={activity.activity_type}
          activityId={activity.id}
          attemptId={attemptId}
          value={response}
          disabled={disabled}
          onChange={(next) => onChange?.(next)}
          onUploadingChange={(isUp) => onMediaUploadingChange?.(activity.id, isUp)}
        />
      )}
    </div>
  );
}
