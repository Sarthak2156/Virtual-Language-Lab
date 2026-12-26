import React, { Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../features/auth/AuthContext.jsx';
import { RequireAuth, RequireRole, RootRedirect } from './RouteGuards.jsx';
import PortalLayout from '../components/PortalLayout.jsx';
import { LoadingState } from '../components/UI.jsx';

import LoginPage from '../features/auth/LoginPage.jsx';
import ForcePasswordChangePage from '../features/auth/ForcePasswordChangePage.jsx';

import AdminDashboardPage from '../features/admin/AdminDashboardPage.jsx';
import AdminUsersPage from '../features/admin/AdminUsersPage.jsx';
import AdminAcademicsPage from '../features/admin/AdminAcademicsPage.jsx';
import AdminPracticalManagementPage from '../features/admin/AdminPracticalManagementPage.jsx';
const AdminPracticalBuilderPage = React.lazy(() => import('../features/admin/AdminPracticalBuilderPage.jsx'));
import AdminProgressPage from '../features/admin/AdminProgressPage.jsx';
import AdminProgressDetailPage from '../features/admin/AdminProgressDetailPage.jsx';
import AdminReportsPage from '../features/admin/AdminReportsPage.jsx';
import AdminAuditPage from '../features/admin/AdminAuditPage.jsx';

import TeacherDashboardPage from '../features/teacher/TeacherDashboardPage.jsx';
import TeacherBatchPage from '../features/teacher/TeacherBatchPage.jsx';
import TeacherAssignmentPage from '../features/teacher/TeacherAssignmentPage.jsx';
import TeacherReviewPage from '../features/teacher/TeacherReviewPage.jsx';
import TeacherReportsPage from '../features/teacher/TeacherReportsPage.jsx';

import StudentDashboardPage from '../features/student/StudentDashboardPage.jsx';
import StudentPracticalRunnerPage from '../features/student/StudentPracticalRunnerPage.jsx';
import StudentSubmissionStatusPage from '../features/student/StudentSubmissionStatusPage.jsx';
import StudentResultsPage from '../features/student/StudentResultsPage.jsx';
import ProfilePage from '../features/student/ProfilePage.jsx';

import NotificationsPage from '../features/notifications/NotificationsPage.jsx';

export default function AppRouter() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/change-password"
            element={
              <RequireAuth allowPasswordChange>
                <ForcePasswordChangePage />
              </RequireAuth>
            }
          />

          {/* Admin Routes */}
          <Route
            path="/admin"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout><AdminDashboardPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/admin/users"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout><AdminUsersPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/admin/academics"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout><AdminAcademicsPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/admin/practicals"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout><AdminPracticalManagementPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/admin/builder"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout>
                  <Suspense fallback={<LoadingState message="Loading Practical Builder…" />}>
                    <AdminPracticalBuilderPage />
                  </Suspense>
                </PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/admin/builder/:practicalId"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout>
                  <Suspense fallback={<LoadingState message="Loading Practical Builder…" />}>
                    <AdminPracticalBuilderPage />
                  </Suspense>
                </PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/admin/progress"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout><AdminProgressPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/admin/progress/:assignmentId"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout><AdminProgressDetailPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/admin/reports"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout><AdminReportsPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/admin/audit"
            element={
              <RequireRole roles={['admin']}>
                <PortalLayout><AdminAuditPage /></PortalLayout>
              </RequireRole>
            }
          />

          {/* Teacher Routes */}
          <Route
            path="/teacher"
            element={
              <RequireRole roles={['teacher']}>
                <PortalLayout><TeacherDashboardPage section="overview" /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/teacher/batches"
            element={
              <RequireRole roles={['teacher']}>
                <PortalLayout><TeacherDashboardPage section="batches" /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/teacher/batches/:batchId"
            element={
              <RequireRole roles={['teacher']}>
                <PortalLayout><TeacherBatchPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/teacher/assignments"
            element={
              <RequireRole roles={['teacher']}>
                <PortalLayout><TeacherDashboardPage section="assignments" /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/teacher/assignments/:assignmentId"
            element={
              <RequireRole roles={['teacher']}>
                <PortalLayout><TeacherAssignmentPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/teacher/evaluations"
            element={
              <RequireRole roles={['teacher']}>
                <PortalLayout><TeacherDashboardPage section="evaluations" /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/teacher/reports"
            element={
              <RequireRole roles={['teacher']}>
                <PortalLayout><TeacherReportsPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/teacher/attempts/:attemptId"
            element={
              <RequireRole roles={['teacher', 'admin']}>
                <PortalLayout><TeacherReviewPage /></PortalLayout>
              </RequireRole>
            }
          />

          {/* Student Routes */}
          <Route
            path="/student"
            element={
              <RequireRole roles={['student']}>
                <PortalLayout><StudentDashboardPage section="home" /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/student/tasks"
            element={
              <RequireRole roles={['student']}>
                <PortalLayout><StudentDashboardPage section="tasks" /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/student/practicals/:assignmentId"
            element={
              <RequireRole roles={['student']}>
                <PortalLayout><StudentPracticalRunnerPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/student/practicals/:assignmentId/status"
            element={
              <RequireRole roles={['student']}>
                <PortalLayout><StudentSubmissionStatusPage /></PortalLayout>
              </RequireRole>
            }
          />
          <Route
            path="/student/results"
            element={
              <RequireRole roles={['student']}>
                <PortalLayout><StudentResultsPage /></PortalLayout>
              </RequireRole>
            }
          />

          {/* Shared Authenticated Routes */}
          <Route
            path="/notifications"
            element={
              <RequireAuth>
                <PortalLayout><NotificationsPage /></PortalLayout>
              </RequireAuth>
            }
          />
          <Route
            path="/profile"
            element={
              <RequireAuth allowIncompleteProfile>
                <PortalLayout><ProfilePage /></PortalLayout>
              </RequireAuth>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
