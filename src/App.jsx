import { useState } from 'react';
import { getPracticalById } from './content/registry.js';
import { calculateResult } from './engine/scoring.js';
import { getStageProgress } from './engine/progress.js';
import { loadProgress } from './engine/storage.js';
import { AuthProvider, useAuth } from './state/AuthContext.jsx';
import { LabProvider, useLab } from './state/LabContext.jsx';
import AppShell from './components/layout/AppShell.jsx';
import ConfirmDialog from './components/common/ConfirmDialog.jsx';
import AuthView from './views/AuthView.jsx';
import FirstLoginPasswordView from './views/FirstLoginPasswordView.jsx';
import StudentProfileCompletionView from './views/StudentProfileCompletionView.jsx';
import ProfileView from './views/ProfileView.jsx';
import TeacherDashboardView from './views/TeacherDashboardView.jsx';
import AdminDashboardView from './views/AdminDashboardView.jsx';
import StudentDashboardView from './views/StudentDashboardView.jsx';
import EmailPracticalView from './views/EmailPracticalView.jsx';
import IntroView from './views/IntroView.jsx';
import RootWordsView from './views/RootWordsView.jsx';
import ActivityRunnerView from './views/ActivityRunnerView.jsx';
import AssignmentView from './views/AssignmentView.jsx';
import ResultView from './views/ResultView.jsx';

function getPathRoleMismatch(role) {
  if (typeof window === 'undefined') return '';
  const path = window.location.pathname.toLowerCase();
  if (role === 'student' && (path.startsWith('/teacher') || path.startsWith('/admin'))) {
    return 'Access denied: Student accounts cannot open the Teacher or Admin Dashboard.';
  }
  if (role === 'teacher' && (path.startsWith('/student') || path.startsWith('/admin'))) {
    return 'Access denied: Teacher accounts cannot open the Student or Admin Dashboard.';
  }
  if (role === 'admin' && path.startsWith('/student')) {
    return 'Access denied: Admin accounts cannot open the Student Dashboard.';
  }
  return '';
}

function StudentLabWorkspace({ profile, allocation, onSignOut, enableCloudSync }) {
  const {
    state,
    dispatch,
    activePractical,
    dashboardData,
    cloudSavedAttempt,
    isDashboardLoading,
    isSaving,
    syncError,
    hasResubmissionPermission,
    isPracticalLocked,
    refreshDashboard,
    startPractical,
    resumePractical,
    goToStage,
    submitAnswer,
    previousQuestion,
    nextQuestion,
    completePractical,
    restartPractical,
  } = useLab();
  const [isRestartDialogOpen, setIsRestartDialogOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const { saveProfile, applyApprovedProfileUpdate } = useAuth();

  const localSavedAttempt = state.stage === 'landing' ? loadProgress() : null;

  const assessmentQuestions = activePractical?.assessment ?? [];
  const answeredCount = Object.keys(state.answersByQuestionId).length;

  const progress = getStageProgress(
    state.stage,
    state.currentQuestionIndex,
    assessmentQuestions.length,
    answeredCount,
  );

  const scoreSummary = calculateResult(
    assessmentQuestions,
    state.answersByQuestionId,
    state.isCompleted,
  );

  async function handleConfirmRestart() {
    setIsRestartDialogOpen(false);
    await restartPractical(true);
  }

  async function handleReturnHome() {
    setIsProfileOpen(false);
    await goToStage('landing');
  }

  async function handleOpenPractical8(existingAttempt, isResubmission = false) {
    if (existingAttempt && !isResubmission) {
      dispatch({
        type: 'START_PRACTICAL',
        practicalId: 'practical-8',
        attemptId: existingAttempt.id,
        attemptNumber: existingAttempt.attempt_number ?? 1,
      });
      return;
    }
    await startPractical('practical-8');
  }

  const isP3Locked =
    enableCloudSync &&
    activePractical?.id === 'practical-3' &&
    isPracticalLocked('practical-3');
  const p3ResubEnabled = hasResubmissionPermission('practical-3');

  function renderActiveView() {
    if (isProfileOpen) {
      return (
        <ProfileView
          profile={profile}
          allocation={allocation}
          onSave={saveProfile}
          onApplyApprovedUpdate={applyApprovedProfileUpdate}
          onBack={() => setIsProfileOpen(false)}
        />
      );
    }

    if (state.stage === 'landing' || !activePractical) {
      return (
        <StudentDashboardView
          profile={profile}
          allocation={allocation}
          practicals={dashboardData.practicals}
          attempts={dashboardData.attempts}
          publishedEvaluations={dashboardData.publishedEvaluations}
          resubmissionPermissions={dashboardData.resubmissionPermissions ?? []}
          localSavedAttempt={localSavedAttempt}
          cloudSavedAttempt={cloudSavedAttempt}
          isLoading={isDashboardLoading}
          syncError={syncError}
          onStartPractical={(id) => startPractical(id)}
          onResumePractical={(saved) => resumePractical(saved)}
          onOpenPractical8={handleOpenPractical8}
        />
      );
    }

    if (activePractical.id === 'practical-8') {
      const p8Attempt =
        dashboardData.attempts.find((a) => a.practical_id === 'practical-8') ??
        (state.attemptId ? { id: state.attemptId, status: 'in_progress' } : null);
      const p8Def = getPracticalById('practical-8');

      return (
        <EmailPracticalView
          practical={p8Def}
          studentId={profile.id}
          attempt={p8Attempt}
          savedSubmissions={dashboardData.latestP8Submissions ?? []}
          publishedEvaluations={dashboardData.publishedEvaluations ?? []}
          canSyncCloud={enableCloudSync}
          onSyncComplete={refreshDashboard}
          onBackToDashboard={handleReturnHome}
        />
      );
    }

    if (state.stage === 'intro') {
      return (
        <IntroView
          practical={activePractical}
          onContinue={() => goToStage('root-words')}
        />
      );
    }

    if (state.stage === 'root-words') {
      return (
        <RootWordsView
          rootWords={activePractical.rootWords}
          onBack={() => goToStage('intro')}
          onContinue={() => goToStage('activities')}
        />
      );
    }

    if (state.stage === 'activities') {
      return (
        <ActivityRunnerView
          questions={assessmentQuestions}
          currentIndex={state.currentQuestionIndex}
          answersByQuestionId={state.answersByQuestionId}
          scoreSummary={scoreSummary}
          isSaving={isSaving}
          onSubmitAnswer={(question, answer) => submitAnswer(question, answer)}
          onPreviousQuestion={() => previousQuestion()}
          onNextQuestion={() => nextQuestion()}
          onSkipToAssignment={() => goToStage('assignment')}
        />
      );
    }

    if (state.stage === 'assignment') {
      return (
        <AssignmentView
          assignment={activePractical.assignment}
          onComplete={() => completePractical()}
        />
      );
    }

    return (
      <ResultView
        practical={activePractical}
        result={scoreSummary}
        isSubmissionLocked={isP3Locked}
        resubmissionEnabled={p3ResubEnabled}
        onReviewAssignment={() => goToStage('assignment')}
        onRequestRestart={() => setIsRestartDialogOpen(true)}
        onBackToDashboard={handleReturnHome}
      />
    );
  }

  const isPractical8Active = activePractical?.id === 'practical-8' && state.stage !== 'landing';
  const showRestartButton = !isPractical8Active && !isP3Locked;

  return (
    <AppShell
      title="Virtual Language Lab"
      stage={isProfileOpen ? 'landing' : state.stage}
      progress={isProfileOpen || isPractical8Active ? null : progress}
      isAuthenticated
      userLabel={profile?.full_name || 'Profile'}
      onOpenProfile={() => setIsProfileOpen((open) => !open)}
      onSignOut={onSignOut}
      onRequestRestart={showRestartButton ? () => setIsRestartDialogOpen(true) : null}
      onReturnHome={handleReturnHome}
    >
      {renderActiveView()}

      <ConfirmDialog
        isOpen={isRestartDialogOpen}
        title="Restart Practical?"
        message="This will start a fresh attempt for Practical 3 from the beginning."
        confirmLabel="Yes, Restart"
        cancelLabel="Keep Progress"
        onConfirm={handleConfirmRestart}
        onCancel={() => setIsRestartDialogOpen(false)}
      />
    </AppShell>
  );
}

function AuthenticatedAppRouter({ enableCloudSync }) {
  const {
    user,
    profile,
    role,
    allocation,
    isAuthenticated,
    requiresPasswordChange,
    requiresProfileCompletion,
    isLoading,
    isConfigured,
    error,
    loginCommon,
    completePasswordSetup,
    completeProfileSetup,
    loginStudent,
    loginTeacher,
    registerStudent,
    logout,
    saveProfile,
  } = useAuth();
  const [isTeacherProfileOpen, setIsTeacherProfileOpen] = useState(false);

  if (isLoading) {
    return (
      <AppShell title="Virtual Language Lab">
        <p>Checking session...</p>
      </AppShell>
    );
  }

  if (!isAuthenticated) {
    return (
      <AppShell title="Virtual Language Lab">
        {error && (
          <div role="alert" style={{ marginBottom: '1rem', color: '#991b1b', fontWeight: 600 }}>
            {error}
          </div>
        )}
        <AuthView
          isConfigured={isConfigured}
          onLoginCommon={loginCommon}
          onLoginStudent={loginStudent}
          onLoginTeacher={loginTeacher}
        />
      </AppShell>
    );
  }

  const routeMismatchNotice = getPathRoleMismatch(role);

  if (role === 'admin') {
    return (
      <AppShell
        title="Virtual Language Lab"
        isAuthenticated
        userLabel={profile?.full_name || 'Admin Profile'}
        onOpenProfile={() => setIsTeacherProfileOpen((open) => !open)}
        onSignOut={logout}
      >
        {routeMismatchNotice && (
          <div
            role="alert"
            style={{
              margin: '0 auto 1rem',
              maxWidth: '1040px',
              padding: '0.75rem 1rem',
              borderRadius: '0.75rem',
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              fontSize: '0.875rem',
              fontWeight: 500,
            }}
          >
            {routeMismatchNotice}
          </div>
        )}
        {isTeacherProfileOpen ? (
          <ProfileView
            profile={profile}
            onSave={saveProfile}
            onBack={() => setIsTeacherProfileOpen(false)}
          />
        ) : (
          <AdminDashboardView
            profile={profile}
            onOpenProfile={() => setIsTeacherProfileOpen(true)}
          />
        )}
      </AppShell>
    );
  }

  if (role === 'teacher') {
    return (
      <AppShell
        title="Virtual Language Lab"
        isAuthenticated
        userLabel={profile?.full_name || 'Profile'}
        onOpenProfile={() => setIsTeacherProfileOpen((open) => !open)}
        onSignOut={logout}
      >
        {routeMismatchNotice && (
          <div
            role="alert"
            style={{
              marginBottom: '1rem',
              padding: '0.75rem 1rem',
              borderRadius: '10px',
              background: '#fffbeb',
              border: '1px solid #d97706',
              color: '#92400e',
              fontWeight: 600,
            }}
          >
            {routeMismatchNotice}
          </div>
        )}
        {isTeacherProfileOpen ? (
          <ProfileView
            profile={profile}
            onSave={saveProfile}
            onBack={() => setIsTeacherProfileOpen(false)}
          />
        ) : (
          <TeacherDashboardView profile={profile} />
        )}
      </AppShell>
    );
  }

  if (role === 'student' && requiresPasswordChange) {
    return (
      <AppShell
        title="Virtual Language Lab"
        isAuthenticated
        userLabel={profile?.roll_number || 'Student Setup'}
        onSignOut={logout}
      >
        <FirstLoginPasswordView
          profile={profile}
          onCompletePasswordSetup={completePasswordSetup}
        />
      </AppShell>
    );
  }

  if (role === 'student' && requiresProfileCompletion) {
    return (
      <AppShell
        title="Virtual Language Lab"
        isAuthenticated
        userLabel={profile?.roll_number || 'Complete Profile'}
        onSignOut={logout}
      >
        <StudentProfileCompletionView
          profile={profile}
          allocation={allocation}
          onCompleteProfileSetup={completeProfileSetup}
        />
      </AppShell>
    );
  }

  return (
    <LabProvider
      key={user?.id || 'student'}
      studentId={user?.id ?? null}
      enableCloudSync={enableCloudSync}
    >
      {routeMismatchNotice && (
        <div
          role="alert"
          style={{
            maxWidth: '860px',
            margin: '1rem auto 0',
            padding: '0.75rem 1rem',
            borderRadius: '10px',
            background: '#fffbeb',
            border: '1px solid #d97706',
            color: '#92400e',
            fontWeight: 600,
          }}
        >
          {routeMismatchNotice}
        </div>
      )}
      <StudentLabWorkspace
        profile={profile}
        allocation={allocation}
        onSignOut={logout}
        enableCloudSync={enableCloudSync}
      />
    </LabProvider>
  );
}

export default function App({ initialAuth = null, enableCloudSync = undefined }) {
  const cloudSyncFlag =
    enableCloudSync !== undefined ? enableCloudSync : !initialAuth;

  return (
    <AuthProvider initialAuth={initialAuth}>
      <AuthenticatedAppRouter enableCloudSync={cloudSyncFlag} />
    </AuthProvider>
  );
}
