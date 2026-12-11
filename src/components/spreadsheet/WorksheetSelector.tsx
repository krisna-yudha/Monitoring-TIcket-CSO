import { useId, useState, type SubmitEvent } from 'react';
import { Info, Layers, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useSpreadsheet, type AddWorksheetInput } from '../../context/SpreadsheetContext';
import type { SpreadsheetConnection } from '../../types/spreadsheet';

interface WorksheetSelectorProps {
  connection: SpreadsheetConnection;
  compact?: boolean;
}

export function WorksheetSelector({ connection, compact = false }: WorksheetSelectorProps) {
  const {
    selectWorksheet,
    addWorksheet,
    removeWorksheet,
    refreshWorksheetDiscovery,
    isSyncing,
  } = useSpreadsheet();

  const selectId = useId();
  const [showAddForm, setShowAddForm] = useState(false);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [addMode, setAddMode] = useState<AddWorksheetInput['mode']>('gid');
  const [gidInput, setGidInput] = useState('');
  const [sheetNameInput, setSheetNameInput] = useState('');
  const [tabUrlInput, setTabUrlInput] = useState('');
  const [labelInput, setLabelInput] = useState('');

  const activeWorksheet =
    connection.worksheets.find((w) => w.id === connection.activeWorksheetId) ??
    connection.worksheets[0];

  const handleDiscover = async () => {
    setIsDiscovering(true);
    try {
      await refreshWorksheetDiscovery(connection.id);
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleAddSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const ok = await addWorksheet(connection.id, {
      mode: addMode,
      gid: gidInput,
      sheetName: sheetNameInput,
      tabUrl: tabUrlInput,
      title: labelInput,
    });
    if (ok) {
      setGidInput('');
      setSheetNameInput('');
      setTabUrlInput('');
      setLabelInput('');
      setShowAddForm(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className={`flex flex-col gap-2 ${compact ? 'sm:flex-row sm:items-center' : ''}`}>
        <div className="min-w-0 flex-1">
          {!compact ? (
            <label
              htmlFor={selectId}
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-text-secondary"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Worksheet Selector ({connection.worksheets.length} tab)</span>
            </label>
          ) : (
            <label htmlFor={selectId} className="sr-only">
              Pilih Worksheet
            </label>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <select
              id={selectId}
              value={connection.activeWorksheetId}
              disabled={isSyncing}
              onChange={(e) => {
                void selectWorksheet(connection.id, e.target.value);
              }}
              className="min-h-10 min-w-45 flex-1 rounded-lg border border-border bg-white px-3 py-2 text-sm font-medium text-text-primary shadow-xs transition-colors focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
            >
              {connection.worksheets.map((tab) => (
                <option key={tab.id} value={tab.id}>
                  {tab.title}
                  {tab.gid !== undefined ? ` (GID: ${tab.gid})` : tab.sheetName ? ` (Tab: ${tab.sheetName})` : ''}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleDiscover}
              disabled={isDiscovering || isSyncing}
              title="Deteksi ulang daftar tab worksheet dari Google Sheets"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-2 text-xs font-medium text-text-primary transition-colors hover:bg-slate-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-primary"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-text-secondary ${isDiscovering ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className={compact ? 'hidden sm:inline' : ''}>Deteksi Tab</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              aria-expanded={showAddForm}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary"
            >
              {showAddForm ? (
                <>
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tutup</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tambah Worksheet</span>
                </>
              )}
            </button>

            {!compact &&
            activeWorksheet &&
            activeWorksheet.source === 'manual' &&
            connection.worksheets.length > 1 ? (
              <button
                type="button"
                onClick={() => removeWorksheet(connection.id, activeWorksheet.id)}
                title="Hapus tab worksheet manual ini"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-danger transition-colors hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-danger"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hapus Tab</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {!compact && connection.metadataCorsRestricted && connection.metadataNote ? (
        <div className="flex items-start gap-2 rounded-lg border border-border bg-slate-50 px-3 py-2 text-xs text-text-secondary">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span>{connection.metadataNote}</span>
        </div>
      ) : null}

      {showAddForm ? (
        <form
          onSubmit={handleAddSubmit}
          className="rounded-xl border border-border bg-slate-50/80 p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-text-primary">Tambah Worksheet ke Selector</p>
            <div className="inline-flex rounded-lg border border-border bg-white p-0.5">
              {(
                [
                  { id: 'gid', label: 'Via GID' },
                  { id: 'name', label: 'Nama Tab' },
                  { id: 'url', label: 'URL Tab' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAddMode(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    addMode === opt.id
                      ? 'bg-primary text-white'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {addMode === 'gid' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Worksheet GID *
                </label>
                <input
                  type="text"
                  required
                  value={gidInput}
                  onChange={(e) => setGidInput(e.target.value)}
                  placeholder="Contoh: 0 atau 123456789"
                  className="min-h-9.5 w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                />
              </div>
            ) : null}

            {addMode === 'name' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Nama Tab Worksheet *
                </label>
                <input
                  type="text"
                  required
                  value={sheetNameInput}
                  onChange={(e) => setSheetNameInput(e.target.value)}
                  placeholder="Contoh: Sales 2026"
                  className="min-h-9.5 w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                />
              </div>
            ) : null}

            {addMode === 'url' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  URL Tab Google Sheets *
                </label>
                <input
                  type="url"
                  required
                  value={tabUrlInput}
                  onChange={(e) => setTabUrlInput(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/...#gid=..."
                  className="min-h-9.5 w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                />
              </div>
            ) : null}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Label Tampilan (Opsional)
              </label>
              <input
                type="text"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder="Contoh: Data Penjualan"
                className="min-h-9.5 w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-text-secondary">
              {addMode === 'gid'
                ? 'GID terlihat di akhir URL Google Sheets Anda (#gid=12345).'
                : addMode === 'name'
                  ? 'Mode Nama Tab menggunakan endpoint GViz CSV (?tqx=out:csv&sheet=...).'
                  : 'Tempel tautan tab dari spreadsheet yang sama.'}
            </p>
            <button
              type="submit"
              disabled={isSyncing}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tambahkan & Muat</span>
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
