import { useId, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Link2, RotateCcw, SlidersHorizontal, Trash2, Users } from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useOptionalAuth } from '../context/AuthContext';
import { useSpreadsheet } from '../context/SpreadsheetContext';
import { useToast } from '../context/ToastContext';
import type { CsvTransportMode, TableDensity } from '../types/spreadsheet';
import { IntegrationPage } from './IntegrationPage';
import { UsersPage } from './UsersPage';

export type SettingsTabId = 'spreadsheet' | 'users' | 'preferences';

interface SettingsPageProps {
  defaultTab?: SettingsTabId;
}

export function SettingsPage({ defaultTab = 'spreadsheet' }: SettingsPageProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const auth = useOptionalAuth();
  const { isBackendMode, settings, syncLogs, connections, updateSettings, clearSyncLogs, resetWorkspace } =
    useSpreadsheet();
  const { showToast } = useToast();

  const rawParam = searchParams.get('tab');
  const activeTab: SettingsTabId =
    rawParam === 'spreadsheet' || rawParam === 'preferences' || (rawParam === 'users' && auth?.user)
      ? rawParam
      : defaultTab === 'users' && !auth?.user
        ? 'spreadsheet'
        : defaultTab;

  const tabs: Array<{ id: SettingsTabId; label: string; icon: typeof Link2 }> = [
    { id: 'spreadsheet', label: 'Spreadsheet Integration', icon: Link2 },
    ...(auth?.user ? [{ id: 'users' as const, label: 'Users & Akses', icon: Users }] : []),
    { id: 'preferences', label: 'Preferensi Aplikasi', icon: SlidersHorizontal },
  ];

  const intervalId = useId();
  const pageSizeId = useId();
  const transportId = useId();
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const handleIntervalChange = (nextSeconds: number) => {
    const safeVal = Math.max(5, Math.min(3600, nextSeconds || 15));
    updateSettings({ defaultSyncIntervalSeconds: safeVal });
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation Tabs inside Settings */}
      <div
        role="tablist"
        aria-label="Kategori pengaturan"
        className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-white p-1.5 shadow-xs"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => navigate(`/settings?tab=${tab.id}`)}
              className={`inline-flex min-h-9.5 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                isSelected
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-text-primary'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'spreadsheet' ? (
        <IntegrationPage />
      ) : activeTab === 'users' && auth?.user ? (
        <UsersPage />
      ) : (
        <>
      {/* Synchronization Preferences */}
      <section
        aria-label="Pengaturan sinkronisasi default"
        className="rounded-xl border border-border bg-white p-5 shadow-xs space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-text-primary">Sinkronisasi Default</h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            Berlaku untuk koneksi baru dan perilaku polling Google Sheets CSV.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor={intervalId} className="mb-1.5 block text-xs font-medium text-slate-600">
              Interval Auto-Sync Default (detik)
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id={intervalId}
                type="number"
                min={5}
                max={3600}
                value={settings.defaultSyncIntervalSeconds}
                onChange={(e) => handleIntervalChange(Number(e.target.value))}
                className="min-h-10 w-28 rounded-lg border border-border bg-white px-3 py-2 text-sm font-medium text-text-primary tabular-nums focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
              />
              {[10, 15, 30, 60].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    handleIntervalChange(sec);
                    showToast({
                      title: `Interval default diatur ke ${sec} detik`,
                      tone: 'info',
                    });
                  }}
                  className={`min-h-9 rounded-lg border px-3 py-1 text-xs font-medium tabular-nums ${
                    settings.defaultSyncIntervalSeconds === sec
                      ? 'border-primary bg-primary text-white'
                      : 'border-border bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {sec}d
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor={transportId} className="mb-1.5 block text-xs font-medium text-slate-600">
              Endpoint CSV Google Sheets
            </label>
            <select
              id={transportId}
              value={settings.preferredTransport}
              onChange={(e) =>
                updateSettings({ preferredTransport: e.target.value as CsvTransportMode })
              }
              className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
            >
              <option value="export">Standard CSV Export (/export?format=csv + GViz Fallback)</option>
              <option value="gviz">Google Visualization CSV (/gviz/tq?tqx=out:csv)</option>
            </select>
          </div>
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-border bg-background p-3.5">
          <div>
            <span className="block text-sm font-medium text-text-primary">
              Aktifkan Auto-Sync secara default saat menghubungkan sheet baru
            </span>
            <span className="block text-xs text-text-secondary">
              Spreadsheet baru akan langsung melakukan polling berkala sesuai interval default.
            </span>
          </div>
          <input
            type="checkbox"
            checked={settings.autoSyncByDefault}
            onChange={(e) => updateSettings({ autoSyncByDefault: e.target.checked })}
            className="h-4.5 w-4.5 rounded border-slate-300 text-primary focus:ring-primary"
          />
        </label>
      </section>

      {/* Table Display Preferences */}
      <section
        aria-label="Preferensi tampilan tabel"
        className="rounded-xl border border-border bg-white p-5 shadow-xs space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-text-primary">Tampilan Tabel Data</h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            Sesuaikan kepadatan, pagination awal, dan pembungkusan teks di Data Viewer.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor={pageSizeId} className="mb-1.5 block text-xs font-medium text-slate-600">
              Jumlah Baris per Halaman Default
            </label>
            <select
              id={pageSizeId}
              value={settings.defaultPageSize}
              onChange={(e) => updateSettings({ defaultPageSize: Number(e.target.value) })}
              className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
            >
              {[10, 25, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size} baris per halaman
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-600">
              Kepadatan Baris Tabel
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'comfortable', label: 'Comfortable' },
                  { id: 'compact', label: 'Compact' },
                ] as { id: TableDensity; label: string }[]
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => updateSettings({ tableDensity: option.id })}
                  className={`min-h-10 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    settings.tableDensity === option.id
                      ? 'border-primary bg-primary/10 text-blue-700'
                      : 'border-border bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-border bg-background p-3.5">
            <div>
              <span className="block text-sm font-medium text-text-primary">Tampilkan Nomor Baris</span>
              <span className="block text-xs text-text-secondary">
                Menambahkan kolom indeks baris (#) di sisi kiri tabel dan kartu mobile.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.showRowNumbers}
              onChange={(e) => updateSettings({ showRowNumbers: e.target.checked })}
              className="h-4.5 w-4.5 rounded border-slate-300 text-primary focus:ring-primary"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-border bg-background p-3.5">
            <div>
              <span className="block text-sm font-medium text-text-primary">Wrap Teks Sel Panjang</span>
              <span className="block text-xs text-text-secondary">
                Tampilkan seluruh isi sel multi-baris di tabel tanpa dipotong elipsis.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.wrapCellText}
              onChange={(e) => updateSettings({ wrapCellText: e.target.checked })}
              className="h-4.5 w-4.5 rounded border-slate-300 text-primary focus:ring-primary"
            />
          </label>
        </div>
      </section>

      {/* Application Preferences & Data Management */}
      <section
        aria-label="Preferensi aplikasi dan penyimpanan lokal"
        className="rounded-xl border border-border bg-white p-5 shadow-xs space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-text-primary">Preferensi Aplikasi</h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            Kontrol dialog konfirmasi dan pengelolaan penyimpanan lokal browser.
          </p>
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-border bg-background p-3.5">
          <div>
            <span className="block text-sm font-medium text-text-primary">
              Konfirmasi Sebelum Disconnect Spreadsheet
            </span>
            <span className="block text-xs text-text-secondary">
              Tampilkan dialog konfirmasi sebelum memutus koneksi atau menghapus spreadsheet.
            </span>
          </div>
          <input
            type="checkbox"
            checked={settings.confirmBeforeDisconnect}
            onChange={(e) => updateSettings({ confirmBeforeDisconnect: e.target.checked })}
            className="h-4.5 w-4.5 rounded border-slate-300 text-primary focus:ring-primary"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="text-xs text-text-secondary">
            Saat ini tersimpan{' '}
            <strong className="font-semibold text-text-primary">{connections.length}</strong> koneksi
            dan <strong className="font-semibold text-text-primary">{syncLogs.length}</strong> riwayat
            sinkronisasi.
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={clearSyncLogs}
              disabled={syncLogs.length === 0}
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg border border-border bg-white px-3.5 py-1.5 text-xs font-medium text-text-primary hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
              <span>Bersihkan Log</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-medium text-danger hover:bg-red-100"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isBackendMode ? 'Reset Preferensi Tampilan' : 'Reset Workspace'}</span>
            </button>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={confirmResetOpen}
        title={isBackendMode ? 'Reset preferensi tampilan browser?' : 'Reset seluruh workspace lokal?'}
        description={
          isBackendMode
            ? 'Pengaturan tampilan tabel dan preferensi lokal browser akan dikembalikan ke default. Koneksi spreadsheet dan log di database MariaDB tetap tersimpan.'
            : 'Semua koneksi spreadsheet tersimpan, riwayat sinkronisasi, dan pengaturan aplikasi akan dikembalikan ke awal.'
        }
        confirmLabel={isBackendMode ? 'Ya, Reset Preferensi' : 'Ya, Reset Semua'}
        tone="danger"
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          resetWorkspace();
          setConfirmResetOpen(false);
        }}
      />
        </>
      )}
    </div>
  );
}
