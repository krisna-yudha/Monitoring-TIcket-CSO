import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { AuthProvider, useOptionalAuth } from './context/AuthContext';
import { SpreadsheetProvider } from './context/SpreadsheetContext';
import { ToastProvider } from './context/ToastContext';
import { AgentDashboardPage } from './pages/AgentDashboardPage';
import { AdminCxMonitoringPage } from './pages/cx/AdminCxMonitoringPage';
import { CsoMonitorPage } from './pages/CsoMonitorPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { SettingsPage } from './pages/SettingsPage';
import { ViewerPage } from './pages/ViewerPage';

function AdminShellRoutes() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/cx-monitoring" element={<AdminCxMonitoringPage />} />
        <Route path="/integrations" element={<SettingsPage defaultTab="spreadsheet" />} />
        <Route path="/viewer" element={<ViewerPage />} />
        <Route path="/users" element={<SettingsPage defaultTab="users" />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export function AppRoutes() {
  const auth = useOptionalAuth();

  if (auth === null) {
    return <AdminShellRoutes />;
  }

  if (auth.isLoadingAuth) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-medium text-text-secondary">
            Memverifikasi sesi pengguna...
          </p>
        </div>
      </div>
    );
  }

  if (!auth.user) {
    return <LoginPage />;
  }

  if (auth.user.role === 'cso') {
    return (
      <Routes>
        <Route path="/" element={<CsoMonitorPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  if (auth.user.role === 'agent' || auth.user.role === 'team_leader') {
    return (
      <Routes>
        <Route path="/*" element={<AgentDashboardPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/cso" element={<CsoMonitorPage />} />
      <Route path="/agent/*" element={<AgentDashboardPage basePath="/agent" />} />
      <Route path="/*" element={<AdminShellRoutes />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <SpreadsheetProvider>
            <AppRoutes />
          </SpreadsheetProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
