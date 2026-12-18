import ProgressHeader from './ProgressHeader.jsx';
import styles from './AppShell.module.css';

export default function AppShell({
  title = 'Virtual Language Lab',
  stage = 'landing',
  progress = null,
  isAuthenticated = false,
  userLabel = '',
  onOpenProfile,
  onSignOut,
  onRequestRestart,
  onReturnHome,
  children,
}) {
  const showProgress = isAuthenticated && stage !== 'landing' && Boolean(progress);

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.topAccent} aria-hidden="true" />
        <div className={styles.headerInner}>
          <div className={styles.brandRow}>
            <img
              src="/college-logo.png"
              alt="Government Polytechnic, Chhatrapati Sambhajinagar Logo"
              className={styles.collegeLogo}
            />
            <div className={styles.brandText}>
              <span className={styles.collegeName}>
                Government Polytechnic, Chhatrapati Sambhajinagar
              </span>
              <span className={styles.brandTitle}>{title}</span>
            </div>
          </div>

          {(showProgress || isAuthenticated) && (
            <div className={styles.headerActions}>
              {showProgress && (
                <>
                  {stage !== 'result' && onReturnHome && (
                    <button
                      type="button"
                      className={styles.ghostButton}
                      onClick={onReturnHome}
                    >
                      Home
                    </button>
                  )}
                  {onRequestRestart && (
                    <button
                      type="button"
                      className={styles.restartButton}
                      onClick={onRequestRestart}
                    >
                      Restart
                    </button>
                  )}
                </>
              )}

              {isAuthenticated && onOpenProfile && (
                <button
                  type="button"
                  className={styles.profileButton}
                  onClick={onOpenProfile}
                  aria-label="My Profile"
                >
                  {userLabel || 'Profile'}
                </button>
              )}

              {isAuthenticated && onSignOut && (
                <button
                  type="button"
                  className={styles.signOutButton}
                  onClick={onSignOut}
                >
                  Sign Out
                </button>
              )}
            </div>
          )}
        </div>

        {showProgress && (
          <ProgressHeader
            stageLabel={progress.stageLabel}
            questionLabel={progress.questionLabel}
            percentage={progress.percentage}
          />
        )}
      </header>

      <main className={styles.main}>
        <div className={styles.container}>{children}</div>
      </main>

      <footer className={styles.footer}>
        <div className={styles.container}>
          <p className={styles.footerText}>
            Government Polytechnic, Chhatrapati Sambhajinagar · Virtual Language Lab
          </p>
        </div>
      </footer>
    </div>
  );
}
