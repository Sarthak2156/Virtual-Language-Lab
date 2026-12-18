import styles from './StatusBadge.module.css';

export default function StatusBadge({ tone = 'info', children }) {
  const toneClass = styles[tone] ?? styles.info;
  return <span className={`${styles.badge} ${toneClass}`}>{children}</span>;
}
