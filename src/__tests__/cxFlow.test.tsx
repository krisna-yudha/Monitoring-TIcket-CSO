import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { SpreadsheetProvider } from '../context/SpreadsheetContext';
import { ToastProvider } from '../context/ToastContext';
import { apiClient } from '../services/api/apiClient';
import type { SpreadsheetDataSource } from '../services/spreadsheet';
import type { AuthUser, CxBatchRecord, CxTicketRecord } from '../types/spreadsheet';

const now = new Date().toISOString();

const agentUser: AuthUser = {
  id: 'usr_agent_1',
  name: 'Rina CX',
  username: 'rina_cx',
  role: 'agent',
  subRole: 'Agent Customer Experience',
  isActive: true,
  isOnDuty: false,
  createdAt: now,
  updatedAt: now,
};

const sampleBatch: CxBatchRecord = {
  id: 'cxb_1',
  batchName: 'Batch Harian',
  fileName: 'tiket.xlsx',
  sheetName: 'Sheet1',
  uploadedByUserId: 'usr_agent_1',
  columns: [
    { key: 'col_0', label: 'No Tiket', rawLabel: 'No Tiket', index: 0, isUnnamed: false },
    { key: 'col_1', label: 'Nama Customer', rawLabel: 'Nama Customer', index: 1, isUnnamed: false },
    { key: 'col_2', label: 'No HP', rawLabel: 'No HP', index: 2, isUnnamed: false },
    { key: 'col_3', label: 'Kategori', rawLabel: 'Kategori', index: 3, isUnnamed: false },
  ],
  columnMapping: {
    ticketNoKey: 'col_0',
    customerNameKey: 'col_1',
    customerPhoneKey: 'col_2',
    categoryKey: 'col_3',
  },
  eliminationConfig: {
    dedupeByKeys: ['col_0'],
    requiredNonEmptyKeys: [],
    filterMode: 'eliminate_matching',
    filterRules: [],
  },
  totalRows: 2,
  eligibleCount: 2,
  eliminatedCount: 0,
  distributedCount: 1,
  createdAt: now,
  updatedAt: now,
};

const sampleTicket: CxTicketRecord = {
  id: 'cxt_1',
  batchId: 'cxb_1',
  batchName: 'Batch Harian',
  rowNumber: 1,
  cells: {
    col_0: 'TKT-100',
    col_1: 'Bapak Ahmad',
    col_2: '08123456789',
    col_3: 'New Activation',
  },
  ticketNo: 'TKT-100',
  customerName: 'Bapak Ahmad',
  customerPhone: '08123456789',
  sourceCategory: 'New Activation',
  sourceDate: null,
  isEliminated: false,
  eliminationReason: null,
  distributionStatus: 'assigned',
  assignedToUserId: 'usr_agent_1',
  assignedToName: 'Rina CX',
  assignedByUserId: 'usr_agent_1',
  assignedAt: now,
  callStatus: 'pending',
  serviceType: null,
  callOutcome: null,
  conformityStatus: null,
  discrepancyReason: null,
  agentNotes: null,
  callbackAt: null,
  formSubmittedAt: null,
  formUpdatedAt: null,
  formUpdatedByUserId: null,
  createdAt: now,
  updatedAt: now,
};

function renderAgentAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <AuthProvider initialUser={agentUser}>
          <SpreadsheetProvider>
            <AppRoutes />
          </SpreadsheetProvider>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('Customer Experience (CX) Frontend Flows', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('toggles On-Duty status and navigates across CX menus including Bucket & Call Form submission', async () => {
    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxGetDashboard').mockResolvedValue({
      summary: {
        totalUploaded: 2,
        totalEligible: 2,
        totalEliminated: 0,
        totalUnassigned: 1,
        totalDistributed: 1,
        pendingCount: 1,
        callbackCount: 0,
        completedCount: 0,
        sesuaiCount: 0,
        tidakSesuaiCount: 0,
        keluhanStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        newActivationStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        agents: [
          {
            id: 'usr_agent_1',
            name: 'Rina CX',
            username: 'rina_cx',
            subRole: 'Agent Customer Experience',
            isOnDuty: true,
            pendingCount: 1,
            callbackCount: 0,
            completedCount: 0,
            sesuaiCount: 0,
            tidakSesuaiCount: 0,
            totalAssignedCount: 1,
          },
        ],
      },
    });
    const dutySpy = vi
      .spyOn(apiClient, 'cxToggleDuty')
      .mockResolvedValue({ user: { ...agentUser, isOnDuty: true } });

    const ticketList = [sampleTicket];
    vi.spyOn(apiClient, 'cxQueryTickets').mockImplementation(async () => ({
      items: ticketList,
      totalItems: ticketList.length,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    }));

    const submitSpy = vi.spyOn(apiClient, 'cxSubmitTicketForm').mockResolvedValue({
      ticket: {
        ...sampleTicket,
        callStatus: 'completed',
        serviceType: 'new_activation',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        agentNotes: 'Internet aktif normal',
        formSubmittedAt: now,
      },
    });

    renderAgentAt('/');

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard CX', level: 1 })).toBeInTheDocument();
      expect(screen.getByRole('img', { name: /Donut chart status CX/i })).toBeInTheDocument();
      expect(screen.getByText('Keluhan vs New Activation')).toBeInTheDocument();
      expect(screen.queryByText(/1\. Upload & Eliminasi/i)).not.toBeInTheDocument();
    });

    // Collapse & expand sidebar cleanly without overlap
    fireEvent.click(screen.getByRole('button', { name: /Ciutkan sidebar/i }));
    expect(screen.getByRole('button', { name: /Perluas sidebar/i })).toBeInTheDocument();
    expect(screen.queryByText(/^Menu CX$/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Perluas sidebar/i }));
    expect(screen.getAllByText(/^Menu CX$/i).length).toBeGreaterThan(0);

    // Switch Donut Chart mode between Status Alur & Kesesuaian
    fireEvent.click(screen.getByRole('button', { name: /^Kesesuaian$/i }));
    expect(screen.getByText('Belum Terkonfirmasi')).toBeInTheDocument();

    // Toggle On-Duty
    fireEvent.click(screen.getByRole('button', { name: /Off-Duty/i }));
    await waitFor(() => {
      expect(dutySpy).toHaveBeenCalledWith(true);
      expect(screen.getByRole('button', { name: /On-Duty/i })).toBeInTheDocument();
    });

    // Navigate to Bucket Saya
    const bucketLinks = screen.getAllByRole('link', { name: /Bucket/i });
    fireEvent.click(bucketLinks[0]);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bucket Saya', level: 1 })).toBeInTheDocument();
      expect(screen.getAllByText('TKT-100').length).toBeGreaterThan(0);
    });

    // Open Call Form Modal
    fireEvent.click(screen.getAllByRole('button', { name: /Isi Form/i })[0]);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    const serviceSelect = screen.getByLabelText(/Jenis Layanan/i) as HTMLSelectElement;
    expect(serviceSelect.value).toBe('new_activation'); // auto-detected from sourceCategory

    fireEvent.change(screen.getByLabelText(/Catatan Agent CX/i), {
      target: { value: 'Internet aktif normal' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Hasil Call/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith('cxt_1', {
        serviceType: 'new_activation',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        callStatus: 'completed',
        discrepancyReason: null,
        agentNotes: 'Internet aktif normal',
        callbackAt: null,
      });
    });
  });

  it('displays shared team results and export controls in Hasil Pengisian', async () => {
    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({
      agents: [
        {
          id: 'usr_agent_1',
          name: 'Rina CX',
          username: 'rina_cx',
          subRole: 'Agent Customer Experience',
          isOnDuty: true,
          pendingCount: 0,
          callbackCount: 0,
          completedCount: 1,
          sesuaiCount: 1,
          tidakSesuaiCount: 0,
          totalAssignedCount: 1,
        },
        {
          id: 'usr_agent_2',
          name: 'Doni CX',
          username: 'doni_cx',
          subRole: 'Agent Customer Experience',
          isOnDuty: true,
          pendingCount: 0,
          callbackCount: 0,
          completedCount: 1,
          sesuaiCount: 0,
          tidakSesuaiCount: 1,
          totalAssignedCount: 1,
        },
      ],
    });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [
        {
          ...sampleTicket,
          callStatus: 'completed',
          serviceType: 'new_activation',
          callOutcome: 'tersambung',
          conformityStatus: 'sesuai',
          formSubmittedAt: now,
        },
        {
          ...sampleTicket,
          id: 'cxt_2',
          ticketNo: 'TKT-200',
          customerName: 'Ibu Siti',
          assignedToUserId: 'usr_agent_2',
          assignedToName: 'Doni CX',
          callStatus: 'completed',
          serviceType: 'keluhan',
          callOutcome: 'tersambung',
          conformityStatus: 'tidak_sesuai',
          discrepancyReason: 'Masih putus-putus',
          formSubmittedAt: now,
        },
      ],
      totalItems: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });

    renderAgentAt('/results');

    await waitFor(() => {
      expect(screen.getByText('TKT-100')).toBeInTheDocument();
      expect(screen.getByText('TKT-200')).toBeInTheDocument();
      expect(screen.getByText('Masih putus-putus')).toBeInTheDocument();
    });

    // Own ticket has Edit, teammate ticket has Detail (read-only)
    expect(screen.getByRole('button', { name: /^Edit$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Detail$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ekspor \.xlsx/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ekspor \.csv/i })).toBeInTheDocument();
  });

  it('allows selecting 2 Excel files in Upload & Eliminasi and previews combined rows', async () => {
    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [] });
    vi.spyOn(apiClient, 'cxListPresets').mockResolvedValue({ presets: [] });
    const previewSpy = vi.spyOn(apiClient, 'cxPreviewUpload').mockResolvedValue({
      fileName: 'InstallationList.xls + ListTicketingRetail.xls',
      files: [
        {
          fileName: 'InstallationList.xls',
          sheetNames: ['Sheet1'],
          activeSheetName: 'Sheet1',
          rowCount: 235,
          columnCount: 43,
        },
        {
          fileName: 'ListTicketingRetail.xls',
          sheetNames: ['Sheet1'],
          activeSheetName: 'Sheet1',
          rowCount: 586,
          columnCount: 57,
        },
      ],
      sheetNames: ['Sheet1', 'Sheet1'],
      activeSheetName: 'Combined (2 Files)',
      columns: [
        { key: 'col_0', label: 'Sumber Data', rawLabel: 'Sumber Data', index: 0, isUnnamed: false },
        {
          key: 'col_1',
          label: 'No Tiket / Permohonan',
          rawLabel: 'No Tiket / Permohonan',
          index: 1,
          isUnnamed: false,
        },
      ],
      suggestedMapping: { ticketNoKey: 'col_1' },
      totalRows: 821,
      previewRows: [],
      uniqueValues: {},
    });

    renderAgentAt('/upload');

    await waitFor(() => {
      expect(screen.getByLabelText(/Pilih File #1/i)).toBeInTheDocument();
    });

    const f1 = new File(['a'], 'InstallationList.xls', { type: 'application/vnd.ms-excel' });
    const f2 = new File(['b'], 'ListTicketingRetail.xls', { type: 'application/vnd.ms-excel' });

    fireEvent.change(screen.getByLabelText(/Pilih File #1/i), { target: { files: [f1] } });
    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith([f1], undefined);
    });

    fireEvent.change(screen.getByLabelText(/Pilih File #2/i), { target: { files: [f2] } });
    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith([f1, f2], undefined);
      expect(screen.getByText(/^Gabungan 2 File Excel$/i)).toBeInTheDocument();
      expect(screen.getByText(/Total: 821 baris/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Aturan Eliminasi \(0\)/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Simpan Batch/i })).toBeInTheDocument();
    });
  });

  it('pauses automatic spreadsheet sync in Menu CX (/agent/* and /cx-monitoring) and resumes on main workspace', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const adminUser: AuthUser = {
      id: 'usr_admin_cx',
      name: 'Administrator',
      username: 'admin',
      role: 'admin',
      subRole: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    let fetchCount = 0;
    const mockDataSource: SpreadsheetDataSource = {
      mode: 'direct-csv',
      async connectSpreadsheet() {
        return {
          connection: {
            id: 'conn_cx_isolation',
            spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
            isPublished: false,
            title: 'Live Ops Sheet',
            originalUrl:
              'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
            activeWorksheetId: 'gid:0',
            worksheets: [{ id: 'gid:0', gid: '0', title: 'Sheet1', source: 'url' }],
            syncIntervalSeconds: 15,
            autoSyncEnabled: true,
            status: 'connected',
            lastSyncedAt: now,
            lastAttemptAt: now,
            lastRecordCount: 1,
            lastError: null,
            metadataCorsRestricted: false,
            createdAt: now,
            updatedAt: now,
          },
          data: {
            columns: [{ key: 'col_0', label: 'No Tiket', rawLabel: 'No Tiket', index: 0, isUnnamed: false }],
            rows: [{ __rowId: 'r1', __rowNumber: 1, cells: { col_0: 'OPS-1' } }],
            warnings: [],
            rawRowCount: 1,
          },
          sourceUrl: 'https://docs.google.com/spreadsheets/d/test/export?format=csv&gid=0',
          usedFallback: false,
          durationMs: 10,
        };
      },
      async fetchWorksheetData() {
        fetchCount += 1;
        return {
          data: {
            columns: [{ key: 'col_0', label: 'No Tiket', rawLabel: 'No Tiket', index: 0, isUnnamed: false }],
            rows: [{ __rowId: 'r1', __rowNumber: 1, cells: { col_0: `OPS-${fetchCount}` } }],
            warnings: [],
            rawRowCount: 1,
          },
          sourceUrl: 'https://docs.google.com/spreadsheets/d/test/export?format=csv&gid=0',
          usedFallback: false,
          durationMs: 10,
        };
      },
      async discoverWorksheets() {
        return { title: 'Live Ops Sheet', worksheets: [], corsRestricted: false };
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [sampleTicket],
      totalItems: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    vi.spyOn(apiClient, 'cxGetDashboard').mockResolvedValue({
      summary: {
        totalUploaded: 2,
        totalEligible: 2,
        totalEliminated: 0,
        totalUnassigned: 1,
        totalDistributed: 1,
        pendingCount: 1,
        callbackCount: 0,
        completedCount: 0,
        sesuaiCount: 0,
        tidakSesuaiCount: 0,
        keluhanStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        newActivationStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        agents: [],
      },
    });

    render(
      <MemoryRouter initialEntries={['/integrations']}>
        <ToastProvider>
          <AuthProvider initialUser={adminUser}>
            <SpreadsheetProvider dataSource={mockDataSource}>
              <AppRoutes />
            </SpreadsheetProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/URL Google Spreadsheet Publik/i), {
      target: {
        value:
          'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Connect$/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Live Ops Sheet' })).toBeInTheDocument();
      expect(screen.getByText(/Auto-sync:/i)).toBeInTheDocument();
    });

    const baselineFetches = fetchCount;

    // Enter Mode Agent -> Menu CX -> Bucket Saya
    fireEvent.click(screen.getByRole('link', { name: /Mode Agent/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard CX', level: 1 })).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('link', { name: /Bucket/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bucket Saya', level: 1 })).toBeInTheDocument();
      expect(screen.getAllByText('TKT-100').length).toBeGreaterThan(0);
    });

    // Advance well past two 15s sync intervals while working on Bucket Saya -> zero syncs should fire
    await act(async () => {
      await vi.advanceTimersByTimeAsync(35000);
    });
    expect(fetchCount).toBe(baselineFetches);

    // Return to Panel Admin and visit /cx-monitoring -> Auto-sync badge hidden & still zero syncs
    fireEvent.click(screen.getByRole('link', { name: /Panel Admin/i }));
    await waitFor(() => {
      expect(screen.getByText(/Auto-sync:/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('link', { name: /Monitoring CX/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Monitoring CX', level: 1 })).toBeInTheDocument();
    });
    expect(screen.queryByText(/Auto-sync:/i)).not.toBeInTheDocument();

    const fetchesBeforeCxMonWait = fetchCount;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000);
    });
    expect(fetchCount).toBe(fetchesBeforeCxMonWait);

    // Navigate back to Data Viewer -> auto-sync resumes automatically
    fireEvent.click(screen.getAllByRole('link', { name: /Data Viewer/i })[0]);
    await waitFor(() => {
      expect(screen.getByText(/Auto-sync:/i)).toBeInTheDocument();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(16000);
    });
    expect(fetchCount).toBeGreaterThan(fetchesBeforeCxMonWait);
  });

  it('does not trigger spreadsheet bootstrap or background auto-sync polling in Backend mode when Admin opens /agent/bucket', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const adminUser: AuthUser = {
      id: 'usr_admin_cx_2',
      name: 'Administrator',
      username: 'admin',
      role: 'admin',
      subRole: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    const listSheetsSpy = vi.spyOn(apiClient, 'listSpreadsheets').mockResolvedValue({
      spreadsheets: [
        {
          id: 'conn_srv_1',
          spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
          isPublished: false,
          title: 'Server Ops Sheet',
          originalUrl:
            'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
          activeWorksheetId: 'gid:0',
          worksheets: [{ id: 'gid:0', gid: '0', title: 'Sheet1', source: 'url' }],
          syncIntervalSeconds: 15,
          autoSyncEnabled: true,
          status: 'connected',
          lastSyncedAt: now,
          lastAttemptAt: now,
          lastRecordCount: 10,
          lastError: null,
          metadataCorsRestricted: false,
          createdAt: now,
          updatedAt: now,
        },
      ],
    });
    const dashCfgSpy = vi.spyOn(apiClient, 'getDashboardConfig').mockResolvedValue({
      config: {
        title: 'Dashboard',
        subtitle: '',
        layoutMode: 'split',
        panels: [
          { id: 'left', title: 'Left', connectionId: null, worksheetId: null, pageSize: 10 },
          { id: 'right', title: 'Right', connectionId: null, worksheetId: null, pageSize: 10 },
        ],
      },
    });
    const syncLogsSpy = vi.spyOn(apiClient, 'listSyncLogs').mockResolvedValue({ logs: [] });

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [sampleTicket],
      totalItems: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });

    render(
      <MemoryRouter initialEntries={['/agent/bucket']}>
        <ToastProvider>
          <AuthProvider initialUser={adminUser}>
            <SpreadsheetProvider>
              <AppRoutes />
            </SpreadsheetProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bucket Saya', level: 1 })).toBeInTheDocument();
      expect(screen.getAllByText('TKT-100').length).toBeGreaterThan(0);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(35000);
    });

    expect(listSheetsSpy).not.toHaveBeenCalled();
    expect(dashCfgSpy).not.toHaveBeenCalled();
    expect(syncLogsSpy).not.toHaveBeenCalled();
  });
});
