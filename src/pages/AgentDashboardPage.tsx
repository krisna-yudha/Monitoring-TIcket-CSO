import { useState } from 'react';
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import {
  ArrowLeft,
  ClipboardList,
  Clock,
  FileText,
  Headphones,
  Inbox,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Power,
  Send,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { CxAgentActivityLogsPanel } from '../components/cx/CxAgentActivityLogsPanel';
import { CxOffDutyReportModal } from '../components/cx/CxOffDutyReportModal';
import { CxOverviewPanel } from '../components/cx/CxOverviewPanel';
import { useOptionalAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiClient, ApiClientError } from '../services/api/apiClient';
import { CxBucketPage } from './cx/CxBucketPage';
import { CxDistributionPage } from './cx/CxDistributionPage';
import { CxMyIconVoipCallPage } from './cx/CxMyIconVoipCallPage';
import { CxMyIconVoipResultsPage } from './cx/CxMyIconVoipResultsPage';
import { CxResultsPage } from './cx/CxResultsPage';
import { CxUploadEliminationPage } from './cx/CxUploadEliminationPage';

interface CxNavItem {
  subPath: string;
  label: string;
  mobileLabel: string;
  icon: typeof LayoutDashboard;
  description: string;
}

const CX_NAV_DASHBOARD: CxNavItem = {
  subPath: '',
  label: 'Dashboard CX',
  mobileLabel: 'Dashboard',
  icon: LayoutDashboard,
  description: 'Ringkasan pipeline & progres call tim CX',
};

const CX_NAV_UPLOAD: CxNavItem = {
  subPath: '/upload',
  label: 'Upload & Eliminasi',
  mobileLabel: 'Upload',
  icon: Upload,
  description: 'Upload tarikan data Excel & eliminasi',
};

const CX_NAV_DISTRIBUTION: CxNavItem = {
  subPath: '/distribution',
  label: 'Distribution',
  mobileLabel: 'Distribusi',
  icon: Send,
  description: 'Aktifkan akun Off-Duty & bagi rata tiket',
};

const CX_NAV_BUCKET: CxNavItem = {
  subPath: '/bucket',
  label: 'Bucket Saya',
  mobileLabel: 'Bucket',
  icon: Inbox,
  description: 'Antrean call & form verifikasi',
};

const CX_NAV_RESULTS: CxNavItem = {
  subPath: '/results',
  label: 'Hasil Pengisian',
  mobileLabel: 'Hasil',
  icon: ClipboardList,
  description: 'Rekap hasil kerja tim & ekspor laporan',
};

const CX_NAV_MYICON_VOIP_CALL: CxNavItem = {
  subPath: '/rating-myicon',
  label: 'Call Ratting Myicon+ dan Voip',
  mobileLabel: 'Rating',
  icon: Smartphone,
  description: 'Isi survei kepuasan MyICON+ dan kualitas suara VoIP',
};

const CX_NAV_MYICON_VOIP_RESULTS: CxNavItem = {
  subPath: '/rating-myicon-results',
  label: 'Rating MyICON+ & VoIP',
  mobileLabel: 'Rating',
  icon: Smartphone,
  description: 'Pantau, filter & ekspor jawaban survei MyICON+ dan VoIP',
};

const CX_NAV_LOGS: CxNavItem = {
  subPath: '/logs',
  label: 'Monitoring Shift',
  mobileLabel: 'Shift',
  icon: Clock,
  description: 'Log login, On-Duty, & aktivitas Agent CX',
};

const AGENT_NAV_ITEMS: CxNavItem[] = [
  CX_NAV_DASHBOARD,
  CX_NAV_BUCKET,
  CX_NAV_RESULTS,
  CX_NAV_MYICON_VOIP_CALL,
];

const TEAM_LEADER_NAV_ITEMS: CxNavItem[] = [
  { ...CX_NAV_DASHBOARD, description: 'Pantau KPI, performa & aktivasi Agent CX' },
  CX_NAV_UPLOAD,
  CX_NAV_DISTRIBUTION,
  { ...CX_NAV_RESULTS, description: 'Pantau & tarik ekspor hasil survei tim CX' },
  CX_NAV_MYICON_VOIP_RESULTS,
  CX_NAV_LOGS,
];

const ADMIN_CX_NAV_ITEMS: CxNavItem[] = [
  CX_NAV_DASHBOARD,
  CX_NAV_UPLOAD,
  CX_NAV_DISTRIBUTION,
  CX_NAV_BUCKET,
  CX_NAV_RESULTS,
  CX_NAV_MYICON_VOIP_RESULTS,
];

const MOBILE_NAV_GRID_CLASS: Record<number, string> = {
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
};

function CxReadyGate({
  onActivate,
  loading,
}: {
  onActivate: () => void;
  loading: boolean;
}) {
  return (
    <section
      role="region"
      aria-label="Validasi status Ready Akun"
      className="flex flex-col items-center justify-center rounded-xl border border-amber-200 bg-white px-6 py-12 text-center shadow-xs"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
        <Lock className="h-6 w-6" aria-hidden="true" />
      </div>
      <h2 className="mt-4 text-base font-bold text-text-primary">
        Akun Anda Belum Ready (Belum On-Duty)
      </h2>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-text-secondary sm:text-sm">
        Aktifkan status <strong className="text-text-primary">Ready Akun</strong> terlebih dahulu
        sebelum mengerjakan Bucket Saya maupun Hasil Pengisian.
      </p>
      <button
        type="button"
        onClick={onActivate}
        disabled={loading}
        className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-600 px-5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:opacity-60 sm:text-sm"
      >
        <Power className="h-4 w-4" aria-hidden="true" />
        <span>{loading ? 'Mengaktifkan…' : 'Aktifkan Ready Akun Sekarang'}</span>
      </button>
    </section>
  );
}

export function AgentDashboardPage({ basePath = '' }: { basePath?: string }) {
  const { pathname } = useLocation();
  const auth = useOptionalAuth();
  const { showToast } = useToast();
  const user = auth?.user ?? null;

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [togglingDuty, setTogglingDuty] = useState(false);
  const [reportModal, setReportModal] = useState<{
    open: boolean;
    triggeredByOffDuty: boolean;
  }>({ open: false, triggeredByOffDuty: false });

  const toRoute = (subPath: string) => {
    if (!subPath) return basePath || '/';
    return `${basePath}${subPath}`;
  };

  const isTeamLeader = user?.role === 'team_leader';
  const navItems = isTeamLeader
    ? TEAM_LEADER_NAV_ITEMS
    : user?.role === 'admin'
      ? ADMIN_CX_NAV_ITEMS
      : AGENT_NAV_ITEMS;

  const currentNav =
    navItems.find((item) => {
      const full = toRoute(item.subPath);
      if (!item.subPath) {
        return pathname === full || pathname === `${full}/`;
      }
      return pathname.startsWith(full);
    }) ?? navItems[0];

  const subRoleLabel =
    user?.subRole?.trim() ||
    (isTeamLeader ? 'Team Leader Customer Experience' : 'Agent Customer Experience');
  const isAgentNotReady = user?.role === 'agent' && !user.isOnDuty;
  const canSuperviseCx = isTeamLeader || user?.role === 'admin';

  const handleToggleDuty = async () => {
    if (!user || user.role !== 'agent') return;
    setTogglingDuty(true);
    try {
      const nextDuty = !user.isOnDuty;
      const res = await apiClient.cxToggleDuty(nextDuty);
      auth?.updateCurrentUser((prev) =>
        prev ? { ...prev, isOnDuty: res.user.isOnDuty } : prev,
      );
      showToast({
        title: res.user.isOnDuty ? 'Status akun Anda Ready' : 'Status akun Anda Belum Ready',
        description: res.user.isOnDuty
          ? 'Akun Anda aktif menerima distribusi tiket baru.'
          : 'Shift selesai. Template Laporan Off-Duty siap disalin atau diunduh.',
        tone: res.user.isOnDuty ? 'success' : 'info',
      });
      if (!res.user.isOnDuty) {
        setReportModal({ open: true, triggeredByOffDuty: true });
      }
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal mengubah status Duty.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    } finally {
      setTogglingDuty(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-background text-text-primary">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Navigasi Customer Experience"
        className={`hidden lg:flex lg:shrink-0 lg:flex-col lg:border-r lg:border-border lg:bg-white transition-all duration-200 ${
          sidebarCollapsed ? 'lg:w-19' : 'lg:w-64'
        }`}
      >
        <div
          className={`flex h-16 items-center border-b border-border ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!sidebarCollapsed ? (
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white shadow-xs">
                <Headphones className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-tight text-text-primary">
                  Menu CX
                </p>
                <p className="truncate text-[11px] text-text-secondary">{subRoleLabel}</p>
              </div>
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            aria-label={sidebarCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            title={sidebarCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            className={`inline-flex shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-slate-100 hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary ${
              sidebarCollapsed ? 'h-10 w-10' : 'p-1.5'
            }`}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4.5 w-4.5" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const target = toRoute(item.subPath);
            return (
              <NavLink
                key={target}
                to={target}
                end={!item.subPath}
                title={sidebarCollapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex min-h-10.5 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-primary/10 text-blue-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-text-primary'
                  } ${sidebarCollapsed ? 'justify-center px-2' : ''}`
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                {!sidebarCollapsed ? (
                  <>
                    <span className="flex-1 truncate">{item.label}</span>
                    {isAgentNotReady && item.subPath !== '' ? (
                      <Lock
                        className="h-3.5 w-3.5 shrink-0 text-amber-500"
                        aria-hidden="true"
                      />
                    ) : null}
                  </>
                ) : null}
              </NavLink>
            );
          })}
        </nav>

        {!sidebarCollapsed && user ? (
          <div className="border-t border-border p-3.5">
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                {isTeamLeader ? 'Team Leader Aktif' : 'Agent Aktif'}
              </p>
              <p className="mt-1 truncate text-xs font-semibold text-text-primary">{user.name}</p>
              <p className="truncate text-[11px] text-text-secondary">{subRoleLabel}</p>
            </div>
          </div>
        ) : null}
      </aside>

      {/* Mobile Drawer */}
      {mobileDrawerOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi CX"
        >
          <div
            className="fixed inset-0 bg-slate-900/45"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-border bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-border px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white">
                  <Headphones className="h-4.5 w-4.5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-text-primary">Menu CX</p>
                  <p className="truncate text-[11px] text-text-secondary">{subRoleLabel}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Tutup menu"
                className="rounded-lg p-1.5 text-text-secondary hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {navItems.map((item) => {
                const Icon = item.icon;
                const target = toRoute(item.subPath);
                return (
                  <NavLink
                    key={target}
                    to={target}
                    end={!item.subPath}
                    onClick={() => setMobileDrawerOpen(false)}
                    className={({ isActive }) =>
                      `flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                        isActive
                          ? 'bg-primary/10 text-blue-700'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-text-primary'
                      }`
                    }
                  >
                    <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                    <span className="flex-1">{item.label}</span>
                    {isAgentNotReady && item.subPath !== '' ? (
                      <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                    ) : null}
                  </NavLink>
                );
              })}
            </nav>
            {user ? (
              <div className="space-y-2 border-t border-border p-3">
                {user.role === 'admin' ? (
                  <Link
                    to="/"
                    onClick={() => setMobileDrawerOpen(false)}
                    className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/10"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Kembali ke Panel Admin</span>
                  </Link>
                ) : null}
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-text-primary">{user.name}</p>
                    <p className="truncate text-[11px] text-text-secondary">{subRoleLabel}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      void auth?.logout();
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-white px-2.5 py-1 text-xs font-medium text-danger hover:bg-danger/5"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Keluar</span>
                  </button>
                </div>
              </div>
            ) : null}
          </aside>
        </div>
      ) : null}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-white/95 backdrop-blur-xs">
          <div className="flex h-14 items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Buka menu navigasi"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-slate-600 hover:bg-slate-50 lg:hidden"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>

              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-text-primary sm:text-base">
                  {currentNav.label}
                </p>
                <p className="hidden truncate text-[11px] text-text-secondary sm:block">
                  Customer Experience • {subRoleLabel}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {user?.role === 'agent' ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setReportModal({ open: true, triggeredByOffDuty: false })
                    }
                    aria-label="Laporan Off-Duty Shift"
                    title="Template Laporan Off-Duty"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-text-primary transition-colors hover:bg-slate-50"
                  >
                    <FileText className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span className="hidden sm:inline">Laporan Shift</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleDuty()}
                    disabled={togglingDuty}
                    aria-pressed={Boolean(user.isOnDuty)}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                      user.isOnDuty
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-border bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Power
                      className={`h-3.5 w-3.5 ${user.isOnDuty ? 'text-success' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span>{user.isOnDuty ? 'Ready Akun' : 'Belum Ready'}</span>
                  </button>
                </>
              ) : null}

              {user?.role === 'admin' ? (
                <Link
                  to="/"
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2.5 text-xs font-medium text-primary hover:bg-primary/10"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Panel Admin</span>
                </Link>
              ) : null}

              {user ? (
                <div className="flex items-center gap-2 border-l border-border pl-2">
                  <div className="hidden text-right md:block">
                    <p className="text-xs font-semibold text-text-primary">{user.name}</p>
                    <p className="text-[10px] text-text-secondary">
                      <span className="uppercase">{user.role}</span>
                      {user.subRole ? ` • ${user.subRole}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void auth?.logout()}
                    aria-label="Keluar"
                    title="Keluar"
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-danger"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Keluar</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-24 sm:px-6 md:py-6 md:pb-8">
          <div className="mb-4 flex items-baseline justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-text-primary sm:text-2xl">
                {currentNav.label}
              </h1>
              <p className="text-xs text-text-secondary sm:text-sm">{currentNav.description}</p>
            </div>
          </div>

          <Routes>
            <Route
              index
              element={
                <div className="space-y-4">
                  {isAgentNotReady ? (
                    <div
                      role="status"
                      className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-start gap-2.5">
                        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                        <div className="text-xs text-amber-900">
                          <p className="font-bold">Akun Anda Belum Ready (Belum On-Duty)</p>
                          <p className="text-amber-800">
                            Aktifkan Ready Akun terlebih dahulu agar dapat membuka Bucket Saya, Hasil Pengisian, dan menerima distribusi tiket.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setReportModal({ open: true, triggeredByOffDuty: false })
                          }
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100/60"
                        >
                          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Buat Laporan Off-Duty</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleDuty()}
                          disabled={togglingDuty}
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
                        >
                          <Power className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{togglingDuty ? 'Mengaktifkan…' : 'Aktifkan Ready Akun'}</span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                  <CxOverviewPanel allowToggleAgentDuty={canSuperviseCx} />
                </div>
              }
            />
            <Route
              path="upload"
              element={
                !canSuperviseCx ? (
                  <Navigate to={basePath || '/'} replace />
                ) : (
                  <CxUploadEliminationPage basePath={basePath} />
                )
              }
            />
            <Route
              path="distribution"
              element={
                !canSuperviseCx ? (
                  <Navigate to={basePath || '/'} replace />
                ) : (
                  <CxDistributionPage basePath={basePath} />
                )
              }
            />
            <Route
              path="bucket"
              element={
                isTeamLeader ? (
                  <Navigate to={basePath || '/'} replace />
                ) : isAgentNotReady ? (
                  <CxReadyGate onActivate={() => void handleToggleDuty()} loading={togglingDuty} />
                ) : (
                  <CxBucketPage />
                )
              }
            />
            <Route
              path="results"
              element={
                isAgentNotReady ? (
                  <CxReadyGate onActivate={() => void handleToggleDuty()} loading={togglingDuty} />
                ) : (
                  <CxResultsPage />
                )
              }
            />
            <Route
              path="rating-myicon"
              element={
                isTeamLeader ? (
                  <Navigate to={basePath || '/'} replace />
                ) : isAgentNotReady ? (
                  <CxReadyGate onActivate={() => void handleToggleDuty()} loading={togglingDuty} />
                ) : (
                  <CxMyIconVoipCallPage />
                )
              }
            />
            <Route
              path="rating-myicon-results"
              element={
                canSuperviseCx ? (
                  <CxMyIconVoipResultsPage />
                ) : (
                  <Navigate to={toRoute('/rating-myicon')} replace />
                )
              }
            />
            <Route
              path="logs"
              element={
                canSuperviseCx ? (
                  <CxAgentActivityLogsPanel />
                ) : (
                  <Navigate to={basePath || '/'} replace />
                )
              }
            />
            <Route path="*" element={<Navigate to={basePath || '/'} replace />} />
          </Routes>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi mobile CX"
        className={`fixed right-0 bottom-0 left-0 z-40 grid border-t border-border bg-white/95 backdrop-blur-xs md:hidden ${
          MOBILE_NAV_GRID_CLASS[navItems.length] ?? 'grid-cols-4'
        }`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const target = toRoute(item.subPath);
          return (
            <NavLink
              key={target}
              to={target}
              end={!item.subPath}
              className={({ isActive }) =>
                `flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium ${
                  isActive ? 'text-primary' : 'text-text-secondary'
                }`
              }
            >
              <Icon className="h-4.5 w-4.5" aria-hidden="true" />
              <span className="truncate">{item.mobileLabel}</span>
            </NavLink>
          );
        })}
      </nav>

      <CxOffDutyReportModal
        open={reportModal.open}
        triggeredByOffDuty={reportModal.triggeredByOffDuty}
        onClose={() => setReportModal({ open: false, triggeredByOffDuty: false })}
      />
    </div>
  );
}
