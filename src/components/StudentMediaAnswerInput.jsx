import React, { useEffect, useState } from 'react';
import {
  deleteStudentResponseMedia,
  resolveMediaAccessUrls,
  studentSaveResponse,
  uploadMediaFile,
} from '../lib/api.js';

const MEDIA_SPECS = {
  image_upload: {
    mediaKind: 'image',
    label: 'Upload Image Answer',
    accept: 'image/jpeg,image/png,image/webp',
    hint: 'Accepted: PNG, JPEG, WebP (≤ 5 MB)',
  },
  audio_upload: {
    mediaKind: 'audio',
    label: 'Upload Audio Answer',
    accept: 'audio/mpeg,audio/mp4,audio/wav,audio/webm,audio/ogg',
    hint: 'Accepted: MP3, M4A, WAV, WebM, OGG (≤ 20 MB)',
  },
  video_upload: {
    mediaKind: 'video',
    label: 'Upload Video Answer',
    accept: 'video/mp4,video/webm,video/quicktime',
    hint: 'Accepted: MP4, WebM, MOV (≤ 50 MB)',
  },
};

export default function StudentMediaAnswerInput({
  activityType,
  activityId,
  attemptId = null,
  value = {},
  disabled = false,
  onChange,
  onUploadingChange = null,
}) {
  const spec = MEDIA_SPECS[activityType];
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const onUploadingChangeRef = React.useRef(onUploadingChange);
  onUploadingChangeRef.current = onUploadingChange;

  const currentMediaId = String(value?.fileId || value?.mediaId || '').trim().toLowerCase();
  const isLocked = Boolean(disabled || uploading || !attemptId);

  useEffect(() => {
    return () => {
      onUploadingChangeRef.current?.(false);
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!currentMediaId) {
      setPreviewUrl('');
      return () => {
        active = false;
      };
    }

    resolveMediaAccessUrls([currentMediaId])
      .then((urls) => {
        if (!active) return;
        setPreviewUrl(urls?.[currentMediaId]?.url ?? '');
      })
      .catch(() => {
        if (active) setPreviewUrl('');
      });

    return () => {
      active = false;
    };
  }, [currentMediaId]);

  if (!spec) return null;

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isLocked) return;

    const previousMediaId = currentMediaId;
    setError('');
    setStatusMsg('');
    setUploading(true);
    onUploadingChangeRef.current?.(true);

    try {
      const uploaded = await uploadMediaFile({
        file,
        scope: 'student_response',
        mediaKind: spec.mediaKind,
        attemptId,
        activityId,
      });

      const nextResponse = {
        fileId: uploaded.mediaId,
        mediaId: uploaded.mediaId,
        mediaKind: uploaded.mediaKind || spec.mediaKind,
        mimeType: uploaded.verifiedMime || file.type || '',
        fileName: file.name || 'upload',
      };

      await studentSaveResponse({
        attemptId,
        activityId,
        responseJson: nextResponse,
      });

      onChange?.(nextResponse);
      setStatusMsg('Media uploaded and saved.');

      if (previousMediaId && previousMediaId !== String(uploaded.mediaId).toLowerCase()) {
        deleteStudentResponseMedia({ mediaId: previousMediaId }).catch(() => {});
      }
    } catch (err) {
      setError(err.message || 'Unable to upload media answer.');
    } finally {
      setUploading(false);
      onUploadingChangeRef.current?.(false);
    }
  }

  async function handleRemove() {
    if (!currentMediaId || isLocked) return;
    const previousMediaId = currentMediaId;
    setError('');
    setStatusMsg('');
    setUploading(true);
    onUploadingChangeRef.current?.(true);

    try {
      const emptyResponse = {
        fileId: '',
        mediaId: '',
        mediaKind: spec.mediaKind,
        fileName: '',
        mimeType: '',
      };
      await studentSaveResponse({
        attemptId,
        activityId,
        responseJson: emptyResponse,
      });
      onChange?.(emptyResponse);
      setPreviewUrl('');
      setStatusMsg('Uploaded media removed.');
      deleteStudentResponseMedia({ mediaId: previousMediaId }).catch(() => {});
    } catch (err) {
      setError(err.message || 'Unable to remove uploaded media.');
    } finally {
      setUploading(false);
      onUploadingChangeRef.current?.(false);
    }
  }

  return (
    <div className="vll-grid" style={{ gap: '0.65rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div>
          <label htmlFor={`media-${activityId}`} style={{ fontWeight: 600, display: 'block' }}>
            {spec.label}
          </label>
          <span className="vll-hint">{spec.hint}</span>
        </div>

        {!disabled && (
          <div className="vll-actions" style={{ gap: '0.45rem', alignItems: 'center' }}>
            <label
              className={`vll-btn ${currentMediaId ? 'vll-btn-secondary' : 'vll-btn-primary'} vll-btn-sm`}
              style={{ cursor: isLocked ? 'not-allowed' : 'pointer', margin: 0, opacity: isLocked ? 0.65 : 1 }}
            >
              {uploading ? 'Uploading…' : currentMediaId ? 'Replace File' : 'Choose File'}
              <input
                id={`media-${activityId}`}
                type="file"
                accept={spec.accept}
                disabled={isLocked}
                style={{ display: 'none' }}
                onChange={handleFileSelect}
              />
            </label>

            {currentMediaId && (
              <button
                type="button"
                className="vll-btn vll-btn-danger vll-btn-sm"
                disabled={isLocked}
                onClick={handleRemove}
              >
                Remove
              </button>
            )}
          </div>
        )}
      </div>

      {uploading && (
        <div className="vll-hint" role="status">
          Uploading and verifying your {spec.mediaKind}…
        </div>
      )}
      {error && (
        <div className="vll-hint" role="alert" style={{ color: 'var(--color-error-text)' }}>
          {error}
        </div>
      )}
      {statusMsg && !error && (
        <div className="vll-hint" role="status" style={{ color: 'var(--color-success-text)' }}>
          {statusMsg}
        </div>
      )}

      {currentMediaId && (
        <div
          style={{
            padding: '0.65rem',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--color-bg-subtle)',
            display: 'grid',
            gap: '0.45rem',
          }}
        >
          {value?.fileName && (
            <div className="vll-hint" style={{ fontWeight: 500 }}>
              Uploaded file: {value.fileName}
            </div>
          )}

          {!previewUrl ? (
            <div className="vll-hint">Loading {spec.mediaKind} preview…</div>
          ) : spec.mediaKind === 'image' ? (
            <img
              src={previewUrl}
              alt={value?.fileName || 'Student uploaded image answer'}
              style={{
                display: 'block',
                maxWidth: '100%',
                maxHeight: '360px',
                height: 'auto',
                borderRadius: 'var(--radius-sm)',
              }}
            />
          ) : spec.mediaKind === 'audio' ? (
            <audio controls preload="metadata" src={previewUrl} style={{ width: '100%' }}>
              Your browser does not support audio playback.
            </audio>
          ) : (
            <video
              controls
              playsInline
              preload="metadata"
              src={previewUrl}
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
      )}
    </div>
  );
}
