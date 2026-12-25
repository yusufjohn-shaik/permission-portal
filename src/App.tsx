import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/context/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { AppShell } from '@/components/layout/AppShell';
import { RequireAuth, RequireRole, HomeRedirect } from '@/components/layout/guards';
import { ConfigMissingScreen } from '@/pages/ConfigMissingScreen';
import { LoginPage } from '@/pages/auth/LoginPage';
import { RegisterPage } from '@/pages/auth/RegisterPage';
import { AuthCallbackPage } from '@/pages/auth/AuthCallbackPage';
import { VerifyEmailPage } from '@/pages/auth/VerifyEmailPage';
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '@/pages/auth/ResetPasswordPage';
import { StudentDashboardPage } from '@/pages/student/StudentDashboardPage';
import { MyRequestsPage } from '@/pages/student/MyRequestsPage';
import { RequestFormPage } from '@/pages/student/RequestFormPage';
import { RequestDetailPage } from '@/pages/requests/RequestDetailPage';
import { AllRequestsPage } from '@/pages/requests/AllRequestsPage';
import { ReviewQueuePage } from '@/pages/review/ReviewQueuePage';
import { FacultyDashboardPage } from '@/pages/faculty/FacultyDashboardPage';
import { AdminOverviewPage } from '@/pages/admin/AdminOverviewPage';
import { AdminCategoriesPage } from '@/pages/admin/AdminCategoriesPage';
import { AdminRosterPage } from '@/pages/admin/AdminRosterPage';
import { AdminUsersPage } from '@/pages/admin/AdminUsersPage';
import { AdminAcademicsPage } from '@/pages/admin/AdminAcademicsPage';
import { AdminCoursesPage } from '@/pages/admin/AdminCoursesPage';
import { AdminOfferingDetailPage } from '@/pages/admin/AdminOfferingDetailPage';
import { AdminEvidencePage } from '@/pages/admin/AdminEvidencePage';
import { AdminNotificationsPage } from '@/pages/admin/AdminNotificationsPage';
import { AdminAttendancePage } from '@/pages/admin/AdminAttendancePage';
import { AdminAuditPage } from '@/pages/admin/AdminAuditPage';
import { AdminSettingsPage } from '@/pages/admin/AdminSettingsPage';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { ForbiddenPage } from '@/pages/ForbiddenPage';
import { NotFoundPage } from '@/pages/NotFoundPage';

export default function App() {
  if (!isSupabaseConfigured) return <ConfigMissingScreen />;

  return (
    <AuthProvider>
      <Routes>
        {/* Public auth routes */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        {/* Authenticated application shell */}
        <Route element={<RequireAuth />}>
          <Route element={<AppShell />}>
            <Route index element={<HomeRedirect />} />
            <Route path="no-access" element={<ForbiddenPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="requests/:id" element={<RequestDetailPage />} />
            <Route path="requests" element={<RequireRole roles={['coordinator', 'dy_hod', 'super_admin']}><AllRequestsPage /></RequireRole>} />

            <Route path="student" element={<RequireRole roles={['student']}><StudentDashboardPage /></RequireRole>} />
            <Route path="student/requests" element={<RequireRole roles={['student']}><MyRequestsPage /></RequireRole>} />
            <Route path="student/requests/new" element={<RequireRole roles={['student']}><RequestFormPage mode="new" /></RequireRole>} />
            <Route path="student/requests/:id/edit" element={<RequireRole roles={['student']}><RequestFormPage mode="edit" /></RequireRole>} />

            <Route path="review" element={<RequireRole roles={['coordinator', 'dy_hod', 'super_admin']}><ReviewQueuePage /></RequireRole>} />
            <Route path="faculty" element={<RequireRole roles={['faculty']}><FacultyDashboardPage /></RequireRole>} />

            <Route path="admin" element={<RequireRole roles={['super_admin']}><AdminOverviewPage /></RequireRole>} />
            <Route path="admin/requests" element={<RequireRole roles={['super_admin']}><AllRequestsPage adminMode /></RequireRole>} />
            <Route path="admin/categories" element={<RequireRole roles={['super_admin']}><AdminCategoriesPage /></RequireRole>} />
            <Route path="admin/roster" element={<RequireRole roles={['super_admin']}><AdminRosterPage /></RequireRole>} />
            <Route path="admin/users" element={<RequireRole roles={['super_admin']}><AdminUsersPage /></RequireRole>} />
            <Route path="admin/academics" element={<RequireRole roles={['super_admin']}><AdminAcademicsPage /></RequireRole>} />
            <Route path="admin/courses" element={<RequireRole roles={['super_admin']}><AdminCoursesPage /></RequireRole>} />
            <Route path="admin/courses/:offeringId" element={<RequireRole roles={['super_admin']}><AdminOfferingDetailPage /></RequireRole>} />
            <Route path="admin/evidence" element={<RequireRole roles={['super_admin']}><AdminEvidencePage /></RequireRole>} />
            <Route path="admin/notifications" element={<RequireRole roles={['super_admin']}><AdminNotificationsPage /></RequireRole>} />
            <Route path="admin/attendance" element={<RequireRole roles={['super_admin']}><AdminAttendancePage /></RequireRole>} />
            <Route path="admin/audit" element={<RequireRole roles={['super_admin']}><AdminAuditPage /></RequireRole>} />
            <Route path="admin/settings" element={<RequireRole roles={['super_admin']}><AdminSettingsPage /></RequireRole>} />

            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
