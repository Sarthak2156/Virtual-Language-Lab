import styles from './ProgressHeader.module.css';

export default function ProgressHeader({ stageLabel, questionLabel, percentage }) {
  const safePercent = Math.min(100, Math.max(0, percentage ?? 0));

  return (
    <div className={styles.wrapper}>
      <div className={styles.metaRow}>
        <span className={styles.stageLabel}>{stageLabel}</span>
        <span className={styles.rightMeta}>
          {questionLabel ? `${questionLabel} · ` : ''}
          {safePercent}%
        </span>
      </div>
      <div
        className={styles.track}
        role="progressbar"
        aria-label="Practical progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={safePercent}
      >
        <div className={styles.fill} style={{ width: `${safePercent}%` }} />
      </div>
    </div>
  );
}
