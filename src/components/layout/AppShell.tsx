import { useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  ChevronRight,
  Headphones,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorCheck,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  Table2,
  X,
} from 'lucide-react';
import { useOptionalAuth } from '../../context/AuthContext';
import { useSpreadsheet } from '../../context/SpreadsheetContext';
import { isCxMenuPath } from '../../utils/cxLabels';
import { StatusBadge } from '../ui/StatusBadge';

interface NavItem {
  to: string;
  label: string;
  mobileLabel: string;
  icon: typeof LayoutDashboard;
  description: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Dashboard',
    mobileLabel: 'Dashboard',
    icon: LayoutDashboard,
    description: 'Ringkasan metrik koneksi dan aktivitas sinkronisasi',
  },
  {
    to: '/cx-monitoring',
    label: 'Monitoring CX',
    mobileLabel: 'CX',
    icon: Headphones,
    description: 'Pantau KPI, hasil pengisian call, dan status Ready Akun tim Agent Customer Experience',
  },
  {
    to: '/viewer',
    label: 'Data Viewer',
    mobileLabel: 'Data',
    icon: Table2,
    description: 'Lihat, cari, filter, urutkan, dan ekspor data worksheet aktif',
  },
  {
    to: '/settings',
    label: 'Settings',
    mobileLabel: 'Pengaturan',
    icon: Settings,
    description: 'Kelola integrasi Google Spreadsheet, pengguna & akses, serta preferensi aplikasi',
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const auth = useOptionalAuth();
  const {
    connections,
    activeConnection,
    isBackendMode,
    isSyncing,
    nextSyncInSeconds,
    selectConnection,
    syncConnectionNow,
  } = useSpreadsheet();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const onCxRoute = isCxMenuPath(pathname);

  const currentNav =
    NAV_ITEMS.find((item) => {
      if (item.to === '/') return pathname === '/';
      if (item.to === '/settings') {
        return (
          pathname.startsWith('/settings') ||
          pathname.startsWith('/integrations') ||
          pathname.startsWith('/users')
        );
      }
      return pathname.startsWith(item.to);
    }) ?? NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen bg-background text-text-primary">
      {/* Desktop Collapsible Sidebar */}
      <aside
        aria-label="Navigasi utama"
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
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-white p-1 shadow-xs">
                <img
                  src="/iconnet_logo.png"
                  alt="Logo aplikasi"
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-tight text-text-primary">
                  Monitoring Ticket
                </p>
                <p className="truncate text-[11px] text-text-secondary">
                  Contact Center Iconnet
                </p>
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
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                title={sidebarCollapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex min-h-10.5 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive || currentNav.to === item.to
                      ? 'bg-primary/10 text-blue-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-text-primary'
                  } ${sidebarCollapsed ? 'justify-center px-2' : ''}`
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                {!sidebarCollapsed ? <span className="truncate">{item.label}</span> : null}
              </NavLink>
            );
          })}
        </nav>

        {!sidebarCollapsed ? (
          <div className="border-t border-border p-3.5">
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                Koneksi Aktif
              </p>
              {activeConnection ? (
                <div className="mt-1.5 space-y-1.5">
                  <p className="truncate text-xs font-semibold text-text-primary">
                    {activeConnection.title}
                  </p>
                  <StatusBadge status={activeConnection.status} compact />
                </div>
              ) : (
                <p className="mt-1 text-xs text-text-secondary">Belum ada spreadsheet terhubung</p>
              )}
            </div>
          </div>
        ) : null}
      </aside>

      {/* Tablet / Mobile Navigation Drawer */}
      {mobileDrawerOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi"
        >
          <div
            className="fixed inset-0 bg-slate-900/45"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-border bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-border px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-white p-1 shadow-xs">
                  <img
                    src="/iconnet_logo.png"
                    alt="Logo aplikasi"
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-text-primary">Monitoring Ticket</p>
                  <p className="truncate text-[11px] text-text-secondary">
                    Contact Center Iconnet
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Tutup menu"
                className="rounded-lg p-1.5 text-text-secondary hover:bg-slate-100 hover:text-text-primary"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileDrawerOpen(false)}
                    className={({ isActive }) =>
                      `flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                        isActive || currentNav.to === item.to
                          ? 'bg-primary/10 text-blue-700'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-text-primary'
                      }`
                    }
                  >
                    <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            {auth?.user ? (
              <div className="space-y-2 border-t border-border p-3">
                <NavLink
                  to="/cso"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-text-primary hover:bg-slate-100"
                >
                  <MonitorCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span>Buka Tampilan CSO</span>
                </NavLink>
                <NavLink
                  to="/agent"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-text-primary hover:bg-slate-100"
                >
                  <Headphones className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span>Buka Tampilan Agent</span>
                </NavLink>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-text-primary">
                      {auth.user.name}
                    </p>
                    <p className="truncate text-[11px] text-text-secondary">
                      <span className="uppercase">{auth.user.role}</span>
                      {auth.user.subRole ? ` • ${auth.user.subRole}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      void auth.logout();
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-danger hover:bg-danger/5"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Keluar
                  </button>
                </div>
              </div>
            ) : null}
          </aside>
        </div>
      ) : null}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Navigation Bar */}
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

              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
                <span className="hidden text-text-secondary sm:inline">Workspace</span>
                <ChevronRight
                  className="hidden h-4 w-4 shrink-0 text-slate-400 sm:inline"
                  aria-hidden="true"
                />
                <span className="truncate font-semibold text-text-primary">{currentNav.label}</span>
              </nav>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {!onCxRoute && connections.length > 1 ? (
                <select
                  aria-label="Pilih spreadsheet aktif"
                  value={activeConnection?.id ?? ''}
                  onChange={(e) => selectConnection(e.target.value)}
                  className="hidden max-w-50 truncate rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-medium text-text-primary sm:block"
                >
                  {connections.map((conn) => (
                    <option key={conn.id} value={conn.id}>
                      {conn.title}
                    </option>
                  ))}
                </select>
              ) : null}

              {!onCxRoute && activeConnection ? (
                <>
                  <div className="hidden items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs md:flex">
                    <span className="font-medium text-text-secondary">Auto-sync:</span>
                    {isSyncing ? (
                      <span className="font-semibold text-primary">Menyinkronkan…</span>
                    ) : activeConnection.autoSyncEnabled && nextSyncInSeconds !== null ? (
                      <span className="font-semibold text-text-primary tabular-nums">
                        {nextSyncInSeconds}d
                      </span>
                    ) : (
                      <span className="font-medium text-text-secondary">Dijeda</span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void syncConnectionNow()}
                    disabled={isSyncing}
                    aria-label="Sinkronkan sekarang"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-primary ${isSyncing ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="hidden sm:inline">Refresh</span>
                  </button>
                </>
              ) : null}

              {auth?.user ? (
                <div className="flex items-center gap-1.5 border-l border-border pl-2">
                  <NavLink
                    to="/cso"
                    title="Lihat tampilan ringkas khusus CSO"
                    className="hidden min-h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-text-primary transition-colors hover:bg-slate-100 sm:inline-flex"
                  >
                    <MonitorCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span>Mode CSO</span>
                  </NavLink>
                  <NavLink
                    to="/agent"
                    title="Lihat dashboard khusus Agent Customer Experience"
                    className="hidden min-h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-text-primary transition-colors hover:bg-slate-100 sm:inline-flex"
                  >
                    <Headphones className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span>Mode Agent</span>
                  </NavLink>
                  <button
                    type="button"
                    onClick={() => void auth.logout()}
                    aria-label="Keluar dari akun"
                    title={`Keluar (${auth.user.username})`}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-slate-50 hover:text-danger focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden md:inline">Keluar</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {/* Main Content Area */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-24 sm:px-6 md:py-6 md:pb-8">
          <div className="mb-6 flex flex-col gap-1">
            <h1 className="text-xl font-bold tracking-tight text-text-primary sm:text-2xl">
              {currentNav.label}
            </h1>
            <p className="text-sm text-text-secondary">{currentNav.description}</p>
          </div>

          {children}
        </main>

        {/* Subtle Footer */}
        <footer className="hidden border-t border-border bg-white px-6 py-3 text-xs text-text-secondary md:flex md:items-center md:justify-between">
          <span>
            {isBackendMode
              ? 'SheetSync • Backend Node.js + Express + MariaDB'
              : 'SheetSync • Integrasi Google Spreadsheet CSV (Client-Only Mode)'}
          </span>
          <span>
            {auth?.user
              ? `Masuk sebagai ${auth.user.name} (${auth.user.role.toUpperCase()}${auth.user.subRole ? ` • ${auth.user.subRole}` : ''})`
              : 'Siap kompatibel REST API'}
          </span>
        </footer>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi mobile"
        className="fixed right-0 bottom-0 left-0 z-40 grid grid-cols-4 border-t border-border bg-white/95 backdrop-blur-xs md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                  isActive || currentNav.to === item.to ? 'text-primary' : 'text-text-secondary'
                }`
              }
            >
              <Icon className="h-4.5 w-4.5" aria-hidden="true" />
              <span className="truncate">{item.mobileLabel}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
