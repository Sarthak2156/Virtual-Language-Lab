import React, { useEffect, useState } from 'react';
import { getActivityType } from './activityRegistry.js';
import { Badge } from '../../components/UI.jsx';
import RichTextContent from '../../components/RichTextContent.jsx';
import MediaAttachmentsViewer from '../../components/MediaAttachmentsViewer.jsx';
import { resolveMediaAccessUrls } from '../../lib/api.js';

const MEDIA_KIND_BY_ACTIVITY = {
  image_upload: 'image',
  audio_upload: 'audio',
  video_upload: 'video',
};

function StudentMediaReviewPreview({ activityType, response }) {
  const mediaId = String(response?.fileId ?? response?.mediaId ?? '').trim().toLowerCase();
  const [resolved, setResolved] = useState(null);
  const [loading, setLoading] = useState(Boolean(mediaId));
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    if (!mediaId) {
      setResolved(null);
      setLoading(false);
      setError('');
      return () => {
        active = false;
      };
    }

    setLoading(true);
    setError('');
    resolveMediaAccessUrls([mediaId])
      .then((urls) => {
        if (!active) return;
        setResolved(urls?.[mediaId] ?? null);
      })
      .catch(() => {
        if (active) {
          setResolved(null);
          setError('Unable to load student media response.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mediaId]);

  if (!mediaId) {
    return <span className="vll-hint">No media file submitted.</span>;
  }

  const kind = resolved?.mediaKind || response?.mediaKind || MEDIA_KIND_BY_ACTIVITY[activityType] || 'image';
  const mimeLabel = resolved?.mimeType || response?.mimeType || '';

  return (
    <div
      style={{
        background: 'var(--color-bg-subtle)',
        padding: '0.7rem',
        borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--color-border)',
        display: 'grid',
        gap: '0.45rem',
      }}
    >
      {(response?.fileName || mimeLabel) && (
        <div className="vll-hint" style={{ fontWeight: 500 }}>
          {response?.fileName || 'Uploaded media'}
          {mimeLabel ? ` (${mimeLabel})` : ''}
        </div>
      )}

      {loading ? (
        <div className="vll-hint">Loading {kind}…</div>
      ) : error ? (
        <div className="vll-hint" role="alert" style={{ color: 'var(--color-error-text)' }}>
          {error}
        </div>
      ) : !resolved?.url ? (
        <div className="vll-hint">Media file unavailable or not accessible.</div>
      ) : kind === 'image' ? (
        <img
          src={resolved.url}
          alt={response?.fileName || 'Student image response'}
          style={{
            display: 'block',
            maxWidth: '100%',
            maxHeight: '360px',
            height: 'auto',
            borderRadius: 'var(--radius-sm)',
          }}
        />
      ) : kind === 'audio' ? (
        <audio controls preload="metadata" src={resolved.url} style={{ width: '100%' }}>
          Your browser does not support audio playback.
        </audio>
      ) : (
        <video
          controls
          playsInline
          preload="metadata"
          src={resolved.url}
          style={{
            display: 'block',
            width: '100%',
            maxHeight: '360px',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          Your browser does not support video playback.
        </video>
      )}
    </div>
  );
}

export default function ActivityReviewRenderer({ activity, responseRow }) {
  const def = getActivityType(activity.activity_type);
  const config = activity.config_json ?? {};
  const response = responseRow?.response_json ?? {};

  function renderResponseValue() {
    if (!responseRow) return <span className="vll-hint">No response submitted.</span>;

    if (activity.activity_type === 'single_choice') {
      const sel = String(response.selectedOptionId ?? response.selected_option_id ?? '').trim().toLowerCase();
      const match = (config.options ?? []).find((o) => String(o.id ?? '').trim().toLowerCase() === sel);
      return <div>{match ? match.text : sel || '—'}</div>;
    }

    if (activity.activity_type === 'multiple_choice') {
      const ids = Array.isArray(response.selectedOptionIds) ? response.selectedOptionIds : [];
      if (ids.length === 0) return <span className="vll-hint">None selected.</span>;
      const labels = ids.map((id) => {
        const norm = String(id ?? '').trim().toLowerCase();
        if (activity.activity_type === 'image_upload' || activity.activity_type === 'audio_upload' || activity.activity_type === 'video_upload') {
      return <StudentMediaReviewPreview activityType={activity.activity_type} response={response} />;
    }

    return (config.options ?? []).find((o) => String(o.id ?? '').trim().toLowerCase() === norm)?.text ?? id;
      });
      return <div>{labels.join(', ')}</div>;
    }

    if (activity.activity_type === 'email_draft') {
      if (activity.activity_type === 'image_upload' || activity.activity_type === 'audio_upload' || activity.activity_type === 'video_upload') {
      return <StudentMediaReviewPreview activityType={activity.activity_type} response={response} />;
    }

    return (
        <div
          style={{
            background: 'var(--color-bg-subtle)',
            padding: '0.75rem',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--color-border)',
          }}
        >
          <div><strong>To:</strong> {response.to || '—'}</div>
          <div><strong>Subject:</strong> {response.subject || '—'}</div>
          <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', margin: '0.5rem 0' }} />
          <div style={{ whiteSpace: 'pre-wrap' }}>{response.body || '—'}</div>
          {response.signature && (
            <>
              <hr style={{ border: 'none', borderTop: '1px solid var(--color-border)', margin: '0.5rem 0' }} />
              <div style={{ whiteSpace: 'pre-wrap' }}>{response.signature}</div>
            </>
          )}
        </div>
      );
    }

    if (activity.activity_type === 'image_upload' || activity.activity_type === 'audio_upload' || activity.activity_type === 'video_upload') {
      return <StudentMediaReviewPreview activityType={activity.activity_type} response={response} />;
    }

    return (
      <div
        style={{
          whiteSpace: 'pre-wrap',
          fontFamily: activity.activity_type === 'command_text' ? 'var(--font-mono)' : 'inherit',
          background: 'var(--color-bg-subtle)',
          padding: '0.7rem',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--color-border)',
        }}
      >
        {response.text || '—'}
      </div>
    );
  }

  return (
    <div style={{ padding: '0.75rem 0', borderBottom: '1px solid var(--color-border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.35rem' }}>
        <div className="vll-actions" style={{ alignItems: 'center' }}>
          <Badge variant="info">#{activity.sort_order}</Badge>
          <Badge variant="neutral">{def?.label ?? activity.activity_type}</Badge>
          {activity.grading_mode === 'auto' && responseRow && (
            <Badge variant={responseRow.is_correct ? 'success' : 'danger'}>
              Auto: {responseRow.is_correct ? 'Correct' : 'Incorrect'} ({responseRow.auto_marks ?? 0}/{activity.max_marks})
            </Badge>
          )}
        </div>
        <span className="vll-hint">Max: {activity.max_marks}</span>
      </div>
      <div style={{ margin: '0.25rem 0 0.5rem', fontWeight: 600 }}>
        <RichTextContent content={activity.prompt} />
      </div>
      <MediaAttachmentsViewer attachments={config.mediaAttachments} />
      {renderResponseValue()}
    </div>
  );
}
