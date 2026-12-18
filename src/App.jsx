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
import ProfileView from './views/ProfileView.jsx';
import TeacherDashboardView from './views/TeacherDashboardView.jsx';
import StudentDashboardView from './views/StudentDashboardView.jsx';
import EmailPracticalView from './views/EmailPracticalView.jsx';
import IntroView from './views/IntroView.jsx';
import RootWordsView from './views/RootWordsView.jsx';
import ActivityRunnerView from './views/ActivityRunnerView.jsx';
import AssignmentView from './views/AssignmentView.jsx';
import ResultView from './views/ResultView.jsx';

function StudentLabWorkspace({ profile, onSignOut, enableCloudSync }) {
  const {
    state,
    dispatch,
    activePractical,
    dashboardData,
    cloudSavedAttempt,
    isDashboardLoading,
    syncError,
    refreshDashboard,
    startPractical,
    resumePractical,
    goToStage,
    submitAnswer,
    nextQuestion,
    completePractical,
    restartPractical,
  } = useLab();
  const [isRestartDialogOpen, setIsRestartDialogOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const { saveProfile } = useAuth();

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

  async function handleOpenPractical8(existingAttempt) {
    if (existingAttempt) {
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

  function renderActiveView() {
    if (isProfileOpen) {
      return (
        <ProfileView
          profile={profile}
          onSave={saveProfile}
          onBack={() => setIsProfileOpen(false)}
        />
      );
    }

    if (state.stage === 'landing' || !activePractical) {
      return (
        <StudentDashboardView
          profile={profile}
          practicals={dashboardData.practicals}
          attempts={dashboardData.attempts}
          publishedEvaluations={dashboardData.publishedEvaluations}
          localSavedAttempt={localSavedAttempt}
          cloudSavedAttempt={cloudSavedAttempt}
          isLoading={isDashboardLoading}
          syncError={syncError}
          onOpenProfile={() => setIsProfileOpen(true)}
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
          onSubmitAnswer={(question, answer) => submitAnswer(question, answer)}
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
        onReviewAssignment={() => goToStage('assignment')}
        onRequestRestart={() => setIsRestartDialogOpen(true)}
      />
    );
  }

  const isPractical8Active = activePractical?.id === 'practical-8' && state.stage !== 'landing';

  return (
    <AppShell
      title="Virtual Language Lab"
      stage={isProfileOpen ? 'landing' : state.stage}
      progress={isProfileOpen || isPractical8Active ? null : progress}
      isAuthenticated
      userLabel={profile?.full_name || 'Profile'}
      onOpenProfile={() => setIsProfileOpen((open) => !open)}
      onSignOut={onSignOut}
      onRequestRestart={isPractical8Active ? null : () => setIsRestartDialogOpen(true)}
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
    isAuthenticated,
    isLoading,
    isConfigured,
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
        <AuthView
          isConfigured={isConfigured}
          onLoginStudent={loginStudent}
          onRegisterStudent={registerStudent}
          onLoginTeacher={loginTeacher}
        />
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

  return (
    <LabProvider
      key={user?.id || 'student'}
      studentId={user?.id ?? null}
      enableCloudSync={enableCloudSync}
    >
      <StudentLabWorkspace
        profile={profile}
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
