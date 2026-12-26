import React, { useEffect, useRef, useState } from 'react';
import {
  deleteStudentResponseMedia,
  resolveMediaAccessUrls,
  studentSaveResponse,
  uploadMediaFile,
} from '../lib/api.js';
import { formatFileSize } from '../lib/validation.js';

const MEDIA_SPECS = {
  image_upload: {
    mediaKind: 'image',
    label: 'Upload Image',
    helper: 'Choose an image from your device.',
    accept: 'image/jpeg,image/png,image/webp',
    hint: 'PNG, JPEG, WebP · Max 5 MB',
  },
  audio_upload: {
    mediaKind: 'audio',
    label: 'Upload Audio',
    helper: 'Upload or record your spoken response.',
    accept: 'audio/mpeg,audio/mp4,audio/wav,audio/webm,audio/ogg',
    hint: 'MP3, M4A, WAV, WebM, OGG · Max 20 MB',
  },
  video_upload: {
    mediaKind: 'video',
    label: 'Upload Video',
    helper: 'Upload a video of your activity.',
    accept: 'video/mp4,video/webm',
    hint: 'MP4, WebM · Max 50 MB',
  },
};

function MediaKindIcon({ kind }) {
  if (kind === 'image') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="M21 15l-5-5L5 21" />
      </svg>
    );
  }
  if (kind === 'audio') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </svg>
    );
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="23 7 16 12 23 17 23 7" />
      <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

function ReplaceIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  );
}

const RECORDING_MIME_CANDIDATES = [
  { mime: 'audio/webm;codecs=opus', baseMime: 'audio/webm', ext: 'webm' },
  { mime: 'audio/webm', baseMime: 'audio/webm', ext: 'webm' },
  { mime: 'audio/ogg;codecs=opus', baseMime: 'audio/ogg', ext: 'ogg' },
  { mime: 'audio/ogg', baseMime: 'audio/ogg', ext: 'ogg' },
  { mime: 'audio/mp4', baseMime: 'audio/mp4', ext: 'm4a' },
];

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
  const [recording, setRecording] = useState(false);
  const [recordedPreview, setRecordedPreview] = useState(null);
  const [recordingUnsupportedMsg, setRecordingUnsupportedMsg] = useState('');
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const onUploadingChangeRef = useRef(onUploadingChange);
  onUploadingChangeRef.current = onUploadingChange;

  const currentMediaId = String(value?.fileId || value?.mediaId || '').trim().toLowerCase();
  const isLocked = Boolean(disabled || uploading || !attemptId);

  useEffect(() => {
    return () => {
      onUploadingChangeRef.current?.(false);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore cleanup error
        }
      }
      if (mediaStreamRef.current) {
        for (const track of mediaStreamRef.current.getTracks()) track.stop();
        mediaStreamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (recordedPreview?.url) URL.revokeObjectURL(recordedPreview.url);
    };
  }, [recordedPreview]);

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

  async function uploadAndSaveFile(file) {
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
        ...(Number.isFinite(file.size) && file.size > 0 ? { fileSize: file.size } : {}),
      };

      await studentSaveResponse({
        attemptId,
        activityId,
        responseJson: nextResponse,
      });

      onChange?.(nextResponse);
      setRecordedPreview(null);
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

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isLocked) return;
    await uploadAndSaveFile(file);
  }

  async function handleStartRecording() {
    if (isLocked || recording) return;
    setError('');
    setStatusMsg('');
    setRecordingUnsupportedMsg('');

    const hasRecorder = typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined';
    const hasMic = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
    if (!hasRecorder || !hasMic) {
      setRecordingUnsupportedMsg('Audio recording is not supported in this browser. Please use Upload Audio.');
      return;
    }

    const supported = RECORDING_MIME_CANDIDATES.find((c) => {
      if (typeof window.MediaRecorder.isTypeSupported !== 'function') return c.baseMime === 'audio/webm';
      return window.MediaRecorder.isTypeSupported(c.mime);
    });

    if (!supported) {
      setRecordingUnsupportedMsg('Your browser does not support a compatible audio recording format. Please use Upload Audio.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      recordedChunksRef.current = [];

      const recorder = new window.MediaRecorder(stream, { mimeType: supported.mime });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        if (mediaStreamRef.current) {
          for (const track of mediaStreamRef.current.getTracks()) track.stop();
          mediaStreamRef.current = null;
        }
        setRecording(false);
        const blob = new Blob(recordedChunksRef.current, { type: supported.baseMime });
        if (blob.size <= 0) {
          setError('No audio was captured. Please try again or upload an audio file.');
          return;
        }
        const file = new File([blob], `recording-${Date.now()}.${supported.ext}`, {
          type: supported.baseMime,
        });
        const url = URL.createObjectURL(blob);
        setRecordedPreview({ file, url });
      };

      recorder.onerror = () => {
        setRecording(false);
        setError('Recording failed. Please check microphone permissions or use Upload Audio.');
      };

      recorder.start();
      setRecording(true);
    } catch (err) {
      if (mediaStreamRef.current) {
        for (const track of mediaStreamRef.current.getTracks()) track.stop();
        mediaStreamRef.current = null;
      }
      setRecording(false);
      setError(err?.message || 'Microphone access was denied. Please allow microphone permission or upload an audio file.');
    }
  }

  function handleStopRecording() {
    if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') return;
    mediaRecorderRef.current.stop();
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

  const sizeLabel = formatFileSize(value?.fileSize);

  return (
    <div className="vll-grid" style={{ gap: '0.7rem' }}>
      <div className="vll-media-upload-zone">
        <div className="vll-media-upload-info">
          <div className="vll-media-upload-icon">
            <MediaKindIcon kind={spec.mediaKind} />
          </div>
          <div>
            <label htmlFor={`media-${activityId}`} className="vll-media-upload-title">
              {spec.label}
            </label>
            <div className="vll-hint" style={{ marginTop: '0.1rem' }}>{spec.helper}</div>
            <div className="vll-hint" style={{ marginTop: '0.15rem', fontSize: '0.78rem' }}>{spec.hint}</div>
          </div>
        </div>

        {!disabled && (
          <div className="vll-media-upload-actions">
            <label
              className={`vll-btn ${currentMediaId ? 'vll-btn-secondary' : 'vll-btn-primary'} vll-media-action-btn`}
              style={{ cursor: isLocked ? 'not-allowed' : 'pointer', margin: 0, opacity: isLocked ? 0.65 : 1 }}
            >
              <UploadIcon />
              <span>{uploading ? 'Uploading…' : currentMediaId ? 'Replace File' : 'Choose File'}</span>
              <input
                id={`media-${activityId}`}
                type="file"
                accept={spec.accept}
                disabled={isLocked}
                style={{ display: 'none' }}
                onChange={handleFileSelect}
              />
            </label>

            {activityType === 'audio_upload' && (
              recording ? (
                <button
                  type="button"
                  className="vll-btn vll-btn-danger vll-media-action-btn"
                  disabled={uploading || !attemptId}
                  onClick={handleStopRecording}
                >
                  <span>Stop Recording</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="vll-btn vll-btn-secondary vll-media-action-btn"
                  disabled={isLocked}
                  onClick={handleStartRecording}
                >
                  <MediaKindIcon kind="audio" />
                  <span>Record Audio</span>
                </button>
              )
            )}
          </div>
        )}
      </div>

      {recording && (
        <div className="vll-hint" role="status" style={{ color: 'var(--color-error-text)', fontWeight: 600 }}>
          Recording audio… Click Stop Recording when finished.
        </div>
      )}

      {recordingUnsupportedMsg && (
        <div className="vll-hint" role="status">
          {recordingUnsupportedMsg}
        </div>
      )}

      {recordedPreview && !disabled && (
        <div className="vll-media-preview-card">
          <div className="vll-hint" style={{ fontWeight: 600 }}>
            Recorded audio preview ({formatFileSize(recordedPreview.file.size)})
          </div>
          <audio controls preload="metadata" src={recordedPreview.url} style={{ width: '100%' }}>
            Your browser does not support audio playback.
          </audio>
          <div className="vll-actions" style={{ gap: '0.5rem' }}>
            <button
              type="button"
              className="vll-btn vll-btn-primary vll-media-action-btn"
              disabled={isLocked}
              onClick={() => uploadAndSaveFile(recordedPreview.file)}
            >
              <UploadIcon />
              <span>{uploading ? 'Saving…' : 'Save Recording'}</span>
            </button>
            <button
              type="button"
              className="vll-btn vll-btn-secondary vll-media-action-btn"
              disabled={uploading}
              onClick={() => setRecordedPreview(null)}
            >
              <span>Discard</span>
            </button>
          </div>
        </div>
      )}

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
        <div className="vll-media-preview-card">
          <div className="vll-media-preview-header">
            <div className="vll-hint" style={{ fontWeight: 600, margin: 0 }}>
              {value?.fileName ? `Uploaded file: ${value.fileName}` : `Uploaded ${spec.mediaKind}`}
              {sizeLabel ? ` (${sizeLabel})` : ''}
            </div>
            {!disabled && (
              <div className="vll-actions" style={{ gap: '0.45rem' }}>
                <label
                  className="vll-btn vll-btn-secondary vll-btn-sm"
                  style={{ cursor: isLocked ? 'not-allowed' : 'pointer', margin: 0, opacity: isLocked ? 0.65 : 1, gap: '0.35rem' }}
                >
                  <ReplaceIcon />
                  <span>Replace</span>
                  <input
                    type="file"
                    accept={spec.accept}
                    disabled={isLocked}
                    style={{ display: 'none' }}
                    onChange={handleFileSelect}
                  />
                </label>
                <button
                  type="button"
                  className="vll-btn vll-btn-danger vll-btn-sm"
                  style={{ gap: '0.35rem' }}
                  disabled={isLocked}
                  onClick={handleRemove}
                >
                  <TrashIcon />
                  <span>Remove</span>
                </button>
              </div>
            )}
          </div>

          {!previewUrl ? (
            <div className="vll-hint">Loading {spec.mediaKind} preview…</div>
          ) : spec.mediaKind === 'image' ? (
            <img
              src={previewUrl}
              alt={value?.fileName || 'Student uploaded image answer'}
              className="vll-media-preview-img"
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
              className="vll-media-preview-video"
            >
              Your browser does not support video playback.
            </video>
          )}
        </div>
      )}
    </div>
  );
}
