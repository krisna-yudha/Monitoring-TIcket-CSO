import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  FileSpreadsheet,
  LogOut,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { CsoTicketPanel } from '../components/dashboard/CsoTicketPanel';
import { EmptyState } from '../components/ui/EmptyState';
import { useAuth } from '../context/AuthContext';
import { useSpreadsheet } from '../context/SpreadsheetContext';

export function CsoMonitorPage() {
  const { user, logout } = useAuth();
  const {
    connections,
    dashboardConfig,
    isSyncing,
    nextSyncInSeconds,
    resolvePanelTarget,
    syncAllDashboardTargets,
  } = useSpreadsheet();

  const [dateFilter, setDateFilter] = useState<'all' | 'today'>('all');
  const [resetSignal, setResetSignal] = useState(0);

  const leftTarget = resolvePanelTarget(0);
  const rightTarget = resolvePanelTarget(1);

  return (
    <div className="min-h-screen bg-background text-text-primary">
      {/* Slim CSO-Only Top Header (Zero Admin Clutter) */}
      <header className="sticky top-0 z-30 border-b border-border bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white shadow-xs">
              <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold tracking-tight text-text-primary sm:text-base">
                {dashboardConfig.title}
              </h1>
              <div className="flex items-center gap-2 text-[11px] text-text-secondary">
                <span className="inline-flex items-center gap-1 font-medium text-success">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                  Live
                </span>
                {nextSyncInSeconds !== null ? (
                  <span className="tabular-nums">• Sync otomatis {nextSyncInSeconds}d</span>
                ) : null}
                <span>• Klik baris untuk lihat detail tiket</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Date Filter */}
            <div
              className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5"
              role="group"
              aria-label="Filter tanggal cepat"
            >
              <button
                type="button"
                onClick={() => setDateFilter('all')}
                className={`inline-flex min-h-8 items-center rounded-md px-2.5 text-xs font-medium transition-colors ${
                  dateFilter === 'all'
                    ? 'bg-white text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                Semua
              </button>
              <button
                type="button"
                onClick={() => setDateFilter('today')}
                className={`inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  dateFilter === 'today'
                    ? 'bg-white text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hari Ini</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setDateFilter('all');
                setResetSignal((c) => c + 1);
              }}
              className="inline-flex min-h-8.5 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={() => void syncAllDashboardTargets('manual')}
              disabled={isSyncing}
              className="inline-flex min-h-8.5 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {user?.role === 'admin' ? (
              <Link
                to="/"
                className="inline-flex min-h-8.5 items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2.5 text-xs font-medium text-primary hover:bg-primary/10"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Panel Admin</span>
              </Link>
            ) : null}

            <div className="flex items-center gap-2 border-l border-border pl-2">
              <div className="hidden text-right sm:block">
                <p className="text-xs font-semibold text-text-primary">{user?.name}</p>
                <p className="text-[10px] uppercase text-text-secondary">{user?.role}</p>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                aria-label="Keluar"
                title="Keluar"
                className="inline-flex min-h-8.5 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-danger"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Keluar</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main CSO Search Area */}
      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {connections.length === 0 ? (
          <EmptyState
            icon={FileSpreadsheet}
            title="Spreadsheet belum dikonfigurasi oleh Admin"
            description="Hubungi Admin untuk menghubungkan Google Spreadsheet pada Panel Admin agar daftar tiket muncul di sini."
          />
        ) : (
          <div
            className={`grid grid-cols-1 gap-5 ${
              dashboardConfig.layoutMode === 'split' ? 'xl:grid-cols-2' : ''
            }`}
          >
            <CsoTicketPanel
              target={leftTarget}
              dateFilter={dateFilter}
              resetSignal={resetSignal}
            />
            {dashboardConfig.layoutMode === 'split' ? (
              <CsoTicketPanel
                target={rightTarget}
                dateFilter={dateFilter}
                resetSignal={resetSignal}
              />
            ) : null}
          </div>
        )}
      </main>
    </div>
  );
}
