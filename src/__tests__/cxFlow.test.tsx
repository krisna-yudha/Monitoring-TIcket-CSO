import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { SpreadsheetProvider } from '../context/SpreadsheetContext';
import { ToastProvider } from '../context/ToastContext';
import { UsersPage } from '../pages/UsersPage';
import { apiClient } from '../services/api/apiClient';
import type { SpreadsheetDataSource } from '../services/spreadsheet';
import type { AuthUser, CxBatchRecord, CxTicketRecord } from '../types/spreadsheet';
import { formatCxUploadDateLabel } from '../utils/cxLabels';
import {
  CX_MANDATORY_SBU_SEEDS,
  buildDefaultSbuTargetConfig,
} from '../utils/cxSbuTargets';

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

function renderAgentAt(path: string, initialUser: AuthUser = agentUser) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <AuthProvider initialUser={initialUser}>
          <SpreadsheetProvider>
            <AppRoutes />
          </SpreadsheetProvider>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

const readyAgentUser: AuthUser = {
  ...agentUser,
  isOnDuty: true,
};

const teamLeaderUser: AuthUser = {
  id: 'usr_tl_1',
  name: 'Sinta TL CX',
  username: 'tl_cx',
  role: 'team_leader',
  subRole: 'Team Leader Customer Experience',
  isActive: true,
  isOnDuty: false,
  createdAt: now,
  updatedAt: now,
};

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
        disconnectedCount: 0,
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
            disconnectedCount: 0,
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
    const querySpy = vi.spyOn(apiClient, 'cxQueryTickets').mockImplementation(async () => ({
      items: ticketList,
      totalItems: ticketList.length,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      statusCounts: {
        pending: 1,
        callback: 0,
        completed: 0,
        disconnected: 2,
      },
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
      expect(screen.getByText(/Akun Anda Belum Ready \(Belum On-Duty\)/i)).toBeInTheDocument();
      expect(screen.getByRole('img', { name: /Donut chart status CX/i })).toBeInTheDocument();
      expect(screen.getByText('Keluhan vs New Activation')).toBeInTheDocument();
      expect(
        screen.getByRole('img', { name: /Grafik batang vertikal aktivitas call agent CX/i }),
      ).toBeInTheDocument();
      expect(screen.getAllByTitle('Belum Call: 1').length).toBeGreaterThan(0);
      expect(screen.getByText(/Tersaring:/i)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Upload & Eliminasi/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Distribution/i })).not.toBeInTheDocument();
    });

    // While Belum Ready, navigating to Bucket Saya blocks workspace behind Ready gate
    const bucketLinksInitial = screen.getAllByRole('link', { name: /Bucket/i });
    fireEvent.click(bucketLinksInitial[0]);
    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Validasi status Ready Akun/i })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Call Terhubung$/i })).not.toBeInTheDocument();
    });

    // Activate Ready Akun from the gate button -> unlocks Bucket Saya right away
    fireEvent.click(screen.getByRole('button', { name: /Aktifkan Ready Akun Sekarang/i }));
    await waitFor(() => {
      expect(dutySpy).toHaveBeenCalledWith(true);
      expect(screen.getByRole('button', { name: /Ready Akun/i })).toBeInTheDocument();
      expect(screen.getAllByText('TKT-100').length).toBeGreaterThan(0);
    });

    // Return to Dashboard CX and verify sidebar collapse/expand & chart mode
    fireEvent.click(screen.getAllByRole('link', { name: /Dashboard CX/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard CX', level: 1 })).toBeInTheDocument();
      expect(screen.queryByText(/Akun Anda Belum Ready \(Belum On-Duty\)/i)).not.toBeInTheDocument();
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

    // Navigate to Bucket Saya again as Ready Akun
    const bucketLinks = screen.getAllByRole('link', { name: /Bucket/i });
    fireEvent.click(bucketLinks[0]);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bucket Saya', level: 1 })).toBeInTheDocument();
      expect(screen.getAllByText('TKT-100').length).toBeGreaterThan(0);
      expect(screen.getAllByText(/ID Permohonan \(Aktivasi\)/i).length).toBeGreaterThan(0);
    });

    // Bucket list hides customer name & phone, and shows only Call Terhubung / Tidak Terhubung actions (no Detail button)
    expect(screen.queryByText('Bapak Ahmad')).not.toBeInTheDocument();
    expect(screen.queryByText('08123456789')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Detail$/i })).not.toBeInTheDocument();

    // Clicking the ticket number opens dedicated Ticket Detail modal separately from Call Form
    fireEvent.click(screen.getAllByRole('button', { name: 'TKT-100' })[0]);
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /Detail Tiket/i })).toBeInTheDocument();
      expect(screen.getAllByText('08123456789').length).toBeGreaterThan(0);
    });
    // Ticket Detail modal closes normally on backdrop click
    fireEvent.click(screen.getByTestId('cx-ticket-detail-backdrop'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Test Branch B (Aktivasi): Click "Tidak Terhubung" -> opens Form Tidak Terhubung — Aktivasi WITHOUT Ticket Detail panel
    fireEvent.click(screen.getAllByRole('button', { name: /^Tidak Terhubung$/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText(/Form Tidak Terhubung — Aktivasi/i)).toBeInTheDocument();
      expect(screen.queryByLabelText(/Kategori Layanan/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /Basic Info Aktivasi/i })).not.toBeInTheDocument();
      expect(screen.queryByText('08123456789')).not.toBeInTheDocument();
    });
    // Backdrop click & Escape do NOT close Call Form modal
    fireEvent.click(screen.getByTestId('cx-call-form-backdrop'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^SBU \*/i), {
      target: { value: 'Jawa Tengah' },
    });
    await waitFor(() => {
      expect(screen.getByText(/Bagian 14: Status Survei/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Penyebab Tidak Terhubung/i), {
      target: { value: 'sibuk' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 15: Keterangan & Tindak Lanjut NS/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Kirim WA dulu, call ulang 1 jam lagi' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Tidak perlu tindak lanjut NS/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Form Konfirmasi/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_1',
        expect.objectContaining({
          serviceType: 'new_activation',
          callOutcome: 'sibuk',
          conformityStatus: 'belum_terkonfirmasi',
          callStatus: 'disconnected',
          discrepancyReason: null,
          agentNotes: 'Kirim WA dulu, call ulang 1 jam lagi • NS: Tidak perlu tindak lanjut NS',
          callbackAt: null,
          formAnswers: expect.objectContaining({
            formVersion: 'aktivasi_v1',
            sbu: 'Jawa Tengah',
            berhasilTerhubung: 'Tidak',
            statusKelengkapan: 'Tidak lengkap',
          }),
        }),
      );
    });

    // Recap tab "Tidak Terhubung" exists on Bucket Saya, renders count pill & queries callStatus=disconnected
    const discTab = screen.getByRole('tab', { name: /^Tidak Terhubung$/i });
    expect(discTab).toHaveTextContent('2');
    fireEvent.click(discTab);
    await waitFor(() => {
      expect(querySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: 'bucket',
          callStatus: 'disconnected',
        }),
      );
    });
    // Switch back to Semua tab & verify filter Reset button appears only when filtering
    fireEvent.click(screen.getByRole('tab', { name: /^Semua$/i }));
    expect(screen.queryByRole('button', { name: /^Reset$/i })).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Cari no tiket \/ ID permohonan/i), {
      target: { value: 'TKT-100' },
    });
    expect(screen.getByRole('button', { name: /^Reset$/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Reset$/i }));
    expect(screen.queryByRole('button', { name: /^Reset$/i })).not.toBeInTheDocument();

    // Test Branch A (Aktivasi): Click "Call Terhubung" -> opens dedicated Form Call Terhubung — Aktivasi GForm wizard
    fireEvent.click(screen.getAllByRole('button', { name: /^Call Terhubung$/i })[0]);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText(/Form Call Terhubung — Aktivasi/i)).toBeInTheDocument();
      expect(screen.getByText(/Bagian 3: Greeting/i)).toBeInTheDocument();
      expect(screen.queryByLabelText(/Kategori Layanan/i)).not.toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^SBU \*/i), {
      target: { value: 'Jawa Tengah' },
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Benar$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    fireEvent.click(screen.getByRole('radio', { name: /^Bersedia$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    fireEvent.click(screen.getByRole('radio', { name: /^Tidak bisa$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 14: Status Survei/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Tidak lengkap$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    fireEvent.change(screen.getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Layanan aktivasi belum aktif' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: /Perlu tindak lanjut NS \(Outbound call\)/i }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Simpan Form Konfirmasi/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_1',
        expect.objectContaining({
          serviceType: 'new_activation',
          callOutcome: 'tersambung',
          conformityStatus: 'tidak_sesuai',
          callStatus: 'completed',
          callbackAt: null,
          formAnswers: expect.objectContaining({
            formVersion: 'aktivasi_v1',
            idPermohonan: 'TKT-100',
            sbu: 'Jawa Tengah',
            layananBisaDigunakan: 'Tidak bisa',
          }),
        }),
      );
    });
  }, 15000);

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
          disconnectedCount: 0,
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
          disconnectedCount: 0,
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
          formAnswers: {
            formVersion: 'gangguan_v1',
            namaOnlineCso: 'Doni CX',
            sbu: 'Jawa Barat',
            berhasilTerhubung: 'Ya',
            kondisiInternet: 'Normal tapi kendala',
            csatScore: 3,
            npsScore: 7,
            statusKelengkapan: 'Lengkap',
            tindakLanjutNs: ['Perlu tindak lanjut NS (Outbound call)'],
          },
          formSubmittedAt: now,
        },
      ],
      totalItems: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });

    renderAgentAt('/results', readyAgentUser);

    await waitFor(() => {
      expect(screen.getByText('TKT-100')).toBeInTheDocument();
      expect(screen.getByText('TKT-200')).toBeInTheDocument();
      expect(screen.getByText('Masih putus-putus')).toBeInTheDocument();
      expect(screen.getByText('Jawa Barat')).toBeInTheDocument();
      expect(screen.getByText('Normal tapi kendala')).toBeInTheDocument();
      expect(screen.getByText(/CSAT 3 • NPS 7/i)).toBeInTheDocument();
      expect(
        within(screen.getByRole('table')).getByText(/Perlu tindak lanjut NS \(Outbound call\)/i),
      ).toBeInTheDocument();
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
      suggestedEliminationConfig: {
        dedupeByKeys: [],
        requiredNonEmptyKeys: [],
        filterMode: 'eliminate_matching',
        filterRules: [
          {
            id: 'frd_1',
            columnKey: 'col_0',
            operator: 'contains',
            values: ['Deaktivasi', 'Relokasi'],
            reason: 'Tipe activation: Deaktivasi / Relokasi',
          },
        ],
      },
      suggestedEliminationSummary: {
        totalRows: 821,
        eligibleCount: 691,
        eliminatedCount: 130,
      },
      totalRows: 821,
      previewRows: [],
      uniqueValues: {},
    });

    // Agent CX does not have Upload & Eliminasi; Team Leader CX opens it without Ready gate
    renderAgentAt('/upload', teamLeaderUser);

    await waitFor(() => {
      expect(screen.getByLabelText(/Pilih File #1/i)).toBeInTheDocument();
    });

    const f1 = new File(['a'], 'ListTicketingRetail.xls', { type: 'application/vnd.ms-excel' });
    const f2 = new File(['b'], 'InstallationList.xls', { type: 'application/vnd.ms-excel' });

    fireEvent.change(screen.getByLabelText(/Pilih File #1/i), { target: { files: [f1] } });
    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith([f1], undefined);
    });

    fireEvent.change(screen.getByLabelText(/Pilih File #2/i), { target: { files: [f2] } });
    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith([f1, f2], undefined);
      expect(screen.getByText(/^Gabungan 2 File Excel$/i)).toBeInTheDocument();
      expect(screen.getByText(/Total: 821 baris/i)).toBeInTheDocument();
      expect(screen.getByText(/Lolos: 691 • Eliminasi FRD: 130/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Aturan Eliminasi \(1\)/i })).toBeInTheDocument();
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
        disconnectedCount: 0,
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

  it('shows concise category-specific Basic Info without encrypted hex or cross-file columns in Call Form modal', async () => {
    const encryptedHex =
      '0X02000000B0E9B6B2B692AD4AF784F27667C4A0B6961FD4B65D6C8C72D3E6DBC75EDBC1A3';
    const combinedCols = [
      { key: 'col_0', label: 'Sumber Data', rawLabel: 'Sumber Data', index: 0, isUnnamed: false },
      { key: 'col_1', label: 'idpermohonan', rawLabel: 'idpermohonan', index: 1, isUnnamed: false },
      { key: 'col_2', label: 'idpermohonanproduk', rawLabel: 'idpermohonanproduk', index: 2, isUnnamed: false },
      { key: 'col_3', label: 'nama', rawLabel: 'nama', index: 3, isUnnamed: false },
      { key: 'col_4', label: 'teleponhp', rawLabel: 'teleponhp', index: 4, isUnnamed: false },
      { key: 'col_5', label: 'tipemutasi', rawLabel: 'tipemutasi', index: 5, isUnnamed: false },
      { key: 'col_6', label: 'namaproduk', rawLabel: 'namaproduk', index: 6, isUnnamed: false },
      { key: 'col_7', label: 'statuspermohonan', rawLabel: 'statuspermohonan', index: 7, isUnnamed: false },
      { key: 'col_8', label: 'statuspa', rawLabel: 'statuspa', index: 8, isUnnamed: false },
      { key: 'col_9', label: 'isiLaporan', rawLabel: 'isiLaporan', index: 9, isUnnamed: false },
      { key: 'col_10', label: 'idInsiden', rawLabel: 'idInsiden', index: 10, isUnnamed: false },
      {
        key: 'col_11',
        label: 'tanggaldisposisipersonil',
        rawLabel: 'tanggaldisposisipersonil',
        index: 11,
        isUnnamed: false,
      },
      {
        key: 'col_12',
        label: 'tanggalaktivasi',
        rawLabel: 'tanggalaktivasi',
        index: 12,
        isUnnamed: false,
      },
    ];
    const combinedBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_combined',
      batchName: 'Combined CX (2 Files)',
      columns: combinedCols,
    };
    const activationTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_act_1',
      batchId: 'cxb_combined',
      batchName: 'Combined CX (2 Files)',
      ticketNo: 'A12122612220018',
      customerName: encryptedHex,
      customerPhone: '+62020000007***',
      sourceCategory: 'AKTIVASI',
      sourceDate: '2026-12-29 11:39',
      cells: {
        col_0: 'Installation List',
        col_1: 'A12122612220018',
        col_2: 'A261222121004005881',
        col_3: encryptedHex,
        col_4: '+62020000007***',
        col_5: 'AKTIVASI',
        col_6: 'ICONNET - 50 MBPS',
        col_7: 'CLOSE WON',
        col_8: 'done',
        col_9: '',
        col_10: '',
        col_11: '2026-12-22 15:25:25',
        col_12: '2026-12-29 11:39',
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [combinedBatch] });
    const querySpy = vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [activationTicket],
      totalItems: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });

    renderAgentAt('/bucket', readyAgentUser);

    // Bucket row displays concise product & status snippet and prefers tanggaldisposisipersonil for Aktivasi
    await waitFor(() => {
      expect(screen.getAllByText('A12122612220018').length).toBeGreaterThan(0);
      expect(screen.getAllByText(/ICONNET - 50 MBPS • CLOSE WON • done/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/2026-12-22 15:25:25/i).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/2026-12-29 11:39/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/0X02000000/i)).not.toBeInTheDocument();

    // Category filter dropdown queries backend with kategori filter
    fireEvent.change(screen.getByLabelText(/Filter kategori bucket/i), {
      target: { value: 'aktivasi' },
    });
    await waitFor(() => {
      expect(querySpy).toHaveBeenCalledWith(
        expect.objectContaining({ category: 'aktivasi' }),
      );
    });

    // Clicking ticket ID opens concise Basic Info Aktivasi without encrypted hex or cross-file columns
    expect(screen.queryByRole('button', { name: /^Detail$/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'A12122612220018' })[0]);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /Basic Info Aktivasi/i })).toBeInTheDocument();
    });

    // Shows activation fields cleanly
    expect(screen.getByText('A261222121004005881')).toBeInTheDocument();
    expect(screen.getByText('ICONNET - 50 MBPS')).toBeInTheDocument();
    expect(screen.getByText(/Disposisi: 2026-12-22 15:25:25/i)).toBeInTheDocument();
    expect(screen.getByText(/\+62020000007\*\*\* \(tersamarkan\)/i)).toBeInTheDocument();

    // Does NOT display raw encrypted hex, empty Gangguan columns, full Excel dump, or broken Call link
    expect(screen.queryByText(/0X02000000/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Data Lengkap Dari Excel/i)).not.toBeInTheDocument();
    expect(screen.queryByText('isiLaporan')).not.toBeInTheDocument();
    expect(screen.queryByText('idInsiden')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Call$/i })).not.toBeInTheDocument();

    // Close Detail modal -> click "Call Terhubung" -> opens Form ONLY (without Basic Info panel)
    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /^Call Terhubung$/i })[0]);
    await waitFor(() => {
      expect(screen.getByText(/Form Call Terhubung — Aktivasi/i)).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: /Status sambungan panggilan/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /Basic Info Aktivasi/i })).not.toBeInTheDocument();
    });

    // Switching to Gangguan ticket routes directly to Gangguan forms without Basic Info panel
    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/i }));
    const gangguanTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_gangguan_1',
      batchId: 'cxb_combined',
      batchName: 'Combined CX (2 Files)',
      ticketNo: 'RPH79KJ3',
      customerName: 'FAIZAL AKBAR',
      customerPhone: null,
      sourceCategory: 'GANGGUAN',
      cells: {
        col_0: 'List Ticketing Retail',
        col_1: 'RPH79KJ3',
        col_9: 'LINK LOSS',
      },
    };
    querySpy.mockResolvedValue({
      items: [gangguanTicket],
      totalItems: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    fireEvent.change(screen.getByLabelText(/Filter kategori bucket/i), {
      target: { value: 'gangguan' },
    });
    await waitFor(() => {
      expect(screen.getAllByText('RPH79KJ3').length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByRole('button', { name: /^Call Terhubung$/i })[0]);
    await waitFor(() => {
      expect(screen.getByText(/Form Call Terhubung — Gangguan/i)).toBeInTheDocument();
      expect(screen.getByText(/Konfirmasi Identitas Responden/i)).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /Basic Info Gangguan/i })).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /^Tidak Terhubung$/i })[0]);
    await waitFor(() => {
      expect(screen.getByText(/Form Tidak Terhubung — Gangguan/i)).toBeInTheDocument();
      expect(screen.getByText(/Apakah survei ini lengkap\?/i)).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /Basic Info Gangguan/i })).not.toBeInTheDocument();
    });
  });

  it('walks through the full Gangguan GForm branching flow and submits formAnswers payload', async () => {
    const retailCols = [
      { key: 'col_0', label: 'Sumber Data', rawLabel: 'Sumber Data', index: 0, isUnnamed: false },
      { key: 'col_1', label: 'idTiket', rawLabel: 'idTiket', index: 1, isUnnamed: false },
      { key: 'col_2', label: 'idPelanggan', rawLabel: 'idPelanggan', index: 2, isUnnamed: false },
      { key: 'col_3', label: 'namaPelanggan', rawLabel: 'namaPelanggan', index: 3, isUnnamed: false },
      { key: 'col_4', label: 'teleponhp', rawLabel: 'teleponhp', index: 4, isUnnamed: false },
      { key: 'col_5', label: 'namaKelompok', rawLabel: 'namaKelompok', index: 5, isUnnamed: false },
      { key: 'col_8', label: 'namaSBU', rawLabel: 'namaSBU', index: 8, isUnnamed: false },
    ];
    const retailBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_retail',
      batchName: 'Retail Batch',
      columns: retailCols,
    };
    const retailTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_gangguan_flow',
      batchId: 'cxb_retail',
      batchName: 'Retail Batch',
      ticketNo: 'RPH79KJ3',
      customerName: 'FAIZAL AKBAR',
      customerPhone: '08123456789',
      sourceCategory: 'GANGGUAN',
      assignedToName: 'Rina CX',
      cells: {
        col_0: 'List Ticketing Retail',
        col_1: 'RPH79KJ3',
        col_2: '121000465307',
        col_3: 'FAIZAL AKBAR',
        col_4: '08123456789',
        col_5: 'GANGGUAN',
        col_8: 'JAWA BAGIAN BARAT',
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [retailBatch] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [retailTicket],
      totalItems: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    const submitSpy = vi.spyOn(apiClient, 'cxSubmitTicketForm').mockResolvedValue({
      ticket: {
        ...retailTicket,
        callStatus: 'completed',
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        formSubmittedAt: now,
      },
    });

    renderAgentAt('/bucket', readyAgentUser);

    await waitFor(() => {
      expect(screen.getAllByText('RPH79KJ3').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByRole('button', { name: /^Call Terhubung$/i })[0]);

    // Header & compact bar omit redundant Batch metadata & cryptic step chips, while SBU auto-maps to Jawa Barat
    await waitFor(() => {
      expect(screen.getByText(/Bagian 3: Greeting/i)).toBeInTheDocument();
      expect(screen.getByText('Jawa Barat')).toBeInTheDocument();
      expect(screen.queryByText(/Batch:/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^B3$/i })).not.toBeInTheDocument();
    });

    // sec_3: Greeting -> Benar
    fireEvent.click(screen.getByLabelText(/^Benar/i));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_4: Kondisi Internet -> Normal & verify readable slide trail shows visited & active slides
    await waitFor(() => {
      expect(screen.getByText(/Bagian 4: Nama Responder Benar/i)).toBeInTheDocument();
    });
    const gangTrail = screen.getByRole('navigation', { name: /Jejak slide form/i });
    expect(within(gangTrail).getByText(/Slide 2 dari 2/i)).toBeInTheDocument();
    expect(
      within(gangTrail).getByRole('button', { name: /Kembali ke slide Greeting/i }),
    ).toBeInTheDocument();

    // Clicking visited slide pill jumps back to Greeting, then Lanjut returns to Nama Responder Benar
    fireEvent.click(
      within(gangTrail).getByRole('button', { name: /Kembali ke slide Greeting/i }),
    );
    await waitFor(() => {
      expect(screen.getByText(/Bagian 3: Greeting/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Bagian 4: Nama Responder Benar/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('radio', { name: /^Normal$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_8: Kesediaan -> Bersedia
    fireEvent.click(screen.getByRole('radio', { name: /^Bersedia$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_11: Kunjungan petugas -> Ada petugas yang datang routes to Pertanyaan Gangguan (sec_11_petugas)
    fireEvent.click(screen.getByRole('radio', { name: /^Ada petugas yang datang$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 11a: Pertanyaan Gangguan/i)).toBeInTheDocument();
    });

    // Validates all 8 Pertanyaan Gangguan questions are required
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/8 pertanyaan.*wajib dijawab/i);

    fireEvent.click(
      within(screen.getByRole('group', { name: /Apakah petugas menghubungi/i })).getByRole('button', {
        name: /^Ya$/i,
      }),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: /Apakah waktu kedatangan petugas/i })).getByRole(
        'button',
        { name: /^Ya$/i },
      ),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: /Apakah petugas cepat datang/i })).getByRole(
        'button',
        { name: /^Ya$/i },
      ),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: /Berapa lama petugas datang/i })).getByRole(
        'button',
        { name: /^1 hari$/i },
      ),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: /menggunakan seragam/i })).getByRole('button', {
        name: /^Ya$/i,
      }),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: /Apakah petugas ramah dan sopan/i })).getByRole(
        'button',
        { name: /^Ya$/i },
      ),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: /dapat menyelesaikan kendala/i })).getByRole(
        'button',
        { name: /^Ya$/i },
      ),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: /tambahan biaya \/ tip/i })).getByRole('button', {
        name: /^Tidak$/i,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_12: Pilihan Kontak -> Sales ICONNET skips Kanal CC (sec_13 & sec_14) to Data ICRM (sec_15)
    fireEvent.click(screen.getByRole('radio', { name: /^Sales ICONNET$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 15: Data ICRM/i)).toBeInTheDocument();
    });

    // sec_15: Data ICRM -> Sudah
    fireEvent.click(screen.getByRole('radio', { name: /^Sudah$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_16: Puas -> Tidak -> skips sec_17 directly to Kendala MyICON+ (sec_18)
    fireEvent.click(screen.getByRole('radio', { name: /^Tidak$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_18: Kendala -> Ya -> Detail kendala (sec_19)
    fireEvent.click(screen.getByRole('radio', { name: /^Ya$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_19: Detail kendala
    fireEvent.change(screen.getByLabelText(/Mohon informasikan kendala yang pernah dialami/i), {
      target: { value: 'OTP kadang terlambat masuk' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_20: Saran MyICON+ (opsional)
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_25: CSAT, NPS, Saran ICONNET -> must preview and route to STATUS HUBUNGKAN AKUN MYICON+ (sec_24)
    const csatTrail = screen.getByRole('navigation', { name: /Jejak slide form/i });
    expect(within(csatTrail).getByText(/STATUS HUBUNGKAN AKUN MYICON\+/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^CSAT 4$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^NPS 9$/i }));
    fireEvent.change(screen.getByLabelText(/Silakan memberikan saran untuk meningkatkan layanan ICONNET/i), {
      target: { value: 'Pertahankan kecepatan teknisi' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_24: STATUS HUBUNGKAN AKUN MYICON+
    await waitFor(() => {
      expect(screen.getByText(/Bagian 24: STATUS HUBUNGKAN AKUN MYICON\+/i)).toBeInTheDocument();
    });
    fireEvent.click(
      screen.getByRole('radio', { name: /^Tidak dipandu \/ Hanya edukasi cara pemakaian MyICON\+$/i }),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_26: STATUS
    await waitFor(() => {
      expect(screen.getByText(/Bagian 26: STATUS/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Lengkap$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_27: KETERANGAN & Submit
    fireEvent.change(screen.getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Survei gangguan selesai lancar' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Tidak perlu tindak lanjut NS/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Form Konfirmasi/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_gangguan_flow',
        expect.objectContaining({
          serviceType: 'keluhan',
          callOutcome: 'tersambung',
          conformityStatus: 'sesuai',
          callStatus: 'completed',
          agentNotes: 'Survei gangguan selesai lancar',
          formAnswers: expect.objectContaining({
            sbu: 'Jawa Barat',
            greetingStatus: 'Benar',
            kondisiInternet: 'Normal',
            adaPetugasDatang: 'Ada petugas yang datang',
            petugasMenghubungiSebelumDatang: 'Ya',
            lamaPetugasDatang: '1 hari',
            petugasMintaBiayaTip: 'Tidak',
            pilihanKontak: 'Sales ICONNET',
            icrmSudahHubungkanMyIcon: 'Sudah',
            detailKendalaMyIcon: 'OTP kadang terlambat masuk',
            csatScore: 4,
            npsScore: 9,
            statusHubungkanAkun: 'Tidak dipandu / Hanya edukasi cara pemakaian MyICON+',
            statusKelengkapan: 'Lengkap',
            tindakLanjutNs: ['Tidak perlu tindak lanjut NS'],
          }),
        }),
      );
    });
  }, 15000);

  it('routes Data ICRM Belum -> Panduan -> CSAT dan NPS (with validation) -> Status Hubungkan Akun -> STATUS', async () => {
    const retailCols = [
      { key: 'col_0', label: 'Sumber Data', rawLabel: 'Sumber Data', index: 0, isUnnamed: false },
      { key: 'col_1', label: 'idTiket', rawLabel: 'idTiket', index: 1, isUnnamed: false },
      { key: 'col_2', label: 'idPelanggan', rawLabel: 'idPelanggan', index: 2, isUnnamed: false },
      { key: 'col_3', label: 'namaPelanggan', rawLabel: 'namaPelanggan', index: 3, isUnnamed: false },
      { key: 'col_8', label: 'namaSBU', rawLabel: 'namaSBU', index: 8, isUnnamed: false },
    ];
    const retailBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_belum_route',
      columns: retailCols,
    };
    const retailTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_belum_flow',
      batchId: 'cxb_belum_route',
      ticketNo: 'RPH88NEW',
      customerName: 'SITI AMINAH',
      customerPhone: '0812999888',
      sourceCategory: 'GANGGUAN',
      assignedToName: 'Rina CX',
      cells: {
        col_0: 'List Ticketing Retail',
        col_1: 'RPH88NEW',
        col_2: '121000999',
        col_3: 'SITI AMINAH',
        col_8: 'JAWA BAGIAN TENGAH',
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [retailBatch] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [retailTicket],
      totalItems: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    const submitSpy = vi.spyOn(apiClient, 'cxSubmitTicketForm').mockResolvedValue({
      ticket: { ...retailTicket, callStatus: 'completed', formSubmittedAt: now },
    });

    renderAgentAt('/bucket', readyAgentUser);

    await waitFor(() => {
      expect(screen.getAllByText('RPH88NEW').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByRole('button', { name: /^Call Terhubung$/i })[0]);
    fireEvent.click(screen.getByRole('radio', { name: /^Benar$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    fireEvent.click(screen.getByRole('radio', { name: /^Normal$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    fireEvent.click(screen.getByRole('radio', { name: /^Bersedia$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    fireEvent.click(screen.getByRole('radio', { name: /^Tidak ada petugas yang datang$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    fireEvent.click(screen.getByRole('radio', { name: /^Petugas Gangguan$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // Data ICRM -> Belum -> Download MyICON+ -> Penggunaan MyICON+ -> Panduan (sec_23)
    fireEvent.click(screen.getByRole('radio', { name: /^Belum$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    fireEvent.click(screen.getByRole('radio', { name: /^Belum$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    fireEvent.click(screen.getByRole('radio', { name: /^Belum$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Panduan Agent — Penggunaan Akun Aplikasi MyICON\+/i)).toBeInTheDocument();
    });

    // Panduan (sec_23) routes into CSAT dan NPS (sec_25)
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Bagian 25: CSAT dan NPS/i)).toBeInTheDocument();
    });

    // Validates CSAT, NPS, and Saran ICONNET before allowing advance
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Skala CSAT \(1-4\) wajib dipilih/i);

    fireEvent.click(screen.getByRole('button', { name: /^CSAT 3$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Skala NPS \(1-10\) wajib dipilih/i);

    fireEvent.click(screen.getByRole('button', { name: /^NPS 10$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Saran untuk meningkatkan layanan ICONNET wajib diisi/i);

    fireEvent.change(screen.getByLabelText(/Silakan memberikan saran untuk meningkatkan layanan ICONNET/i), {
      target: { value: 'Sudah terbantu panduan' },
    });

    // CSAT dan NPS routes to STATUS HUBUNGKAN AKUN MYICON+ (sec_24), then STATUS (sec_26), then KETERANGAN (sec_27)
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Bagian 24: STATUS HUBUNGKAN AKUN MYICON\+/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Berhasil$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    fireEvent.click(screen.getByRole('radio', { name: /^Lengkap$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    fireEvent.change(screen.getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Panduan MyICON+ berhasil dan CSAT/NPS terisi' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Tidak perlu tindak lanjut NS/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Form Konfirmasi/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_belum_flow',
        expect.objectContaining({
          formAnswers: expect.objectContaining({
            icrmSudahHubungkanMyIcon: 'Belum',
            downloadMyIcon: 'Belum',
            penggunaanMyIcon: 'Belum',
            csatScore: 3,
            npsScore: 10,
            saranIconnet: 'Sudah terbantu panduan',
            statusHubungkanAkun: 'Berhasil',
            statusKelengkapan: 'Lengkap',
          }),
        }),
      );
    });
  }, 15000);

  it('supports search and clear empty-pool status guidance in Distribution', async () => {
    const completedBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_done',
      batchName: 'Batch Penuh Terbagi',
      eligibleCount: 2,
      distributedCount: 2,
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [completedBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({
      agents: [
        {
          id: 'usr_agent_1',
          name: 'Rina CX',
          username: 'rina_cx',
          subRole: 'Agent Customer Experience',
          isOnDuty: true,
          pendingCount: 2,
          callbackCount: 0,
          completedCount: 0,
          disconnectedCount: 0,
          sesuaiCount: 0,
          tidakSesuaiCount: 0,
          totalAssignedCount: 2,
        },
      ],
    });
    const distQuerySpy = vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [sampleTicket],
      totalItems: 1,
      page: 1,
      pageSize: 15,
      totalPages: 1,
    });

    renderAgentAt('/distribution', teamLeaderUser);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Distribution', level: 1 })).toBeInTheDocument();
      expect(
        screen.getByText(/Semua tiket lolos pada batch ini sudah terdistribusi/i),
      ).toBeInTheDocument();
      expect(screen.getByText('TKT-100')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Cari tiket distribusi/i), {
      target: { value: 'TKT-100' },
    });

    await waitFor(() => {
      expect(distQuerySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          batchId: 'cxb_done',
          scope: 'assigned',
          q: 'TKT-100',
        }),
      );
    });
  });

  it('protects previous-day archived batches from re-elimination and removes redundant summary pills in Upload & Eliminasi', async () => {
    const expiredBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_yesterday',
      batchName: 'Batch Kemarin',
      totalRows: 691,
      eligibleCount: 691,
      eliminatedCount: 0,
      distributedCount: 691,
      createdAt: new Date(Date.now() - 48 * 3600_000).toISOString(),
    };
    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [expiredBatch] });
    vi.spyOn(apiClient, 'cxListPresets').mockResolvedValue({ presets: [] });
    vi.spyOn(apiClient, 'cxGetBatch').mockResolvedValue({
      batch: expiredBatch,
      uniqueValues: {},
    });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [sampleTicket],
      totalItems: 1,
      page: 1,
      pageSize: 15,
      totalPages: 1,
    });

    const expectedDateLabel = formatCxUploadDateLabel(expiredBatch.createdAt);

    renderAgentAt('/upload', teamLeaderUser);

    await waitFor(() => {
      expect(screen.getByText(/Hanya menyimpan tiket terdistribusi/i)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Aturan Eliminasi/i })).not.toBeInTheDocument();
      expect(screen.queryByText('Total 691')).not.toBeInTheDocument();
      expect(screen.queryByText('Arsip Harian')).not.toBeInTheDocument();
      const batchSelect = screen.getByLabelText(/Pilih batch upload/i) as HTMLSelectElement;
      expect(batchSelect.options[0]?.text).toBe(expectedDateLabel);
      expect(batchSelect.options[0]?.text).not.toContain('Batch Kemarin');
    });

    // Delete warning alerts user when distributed agent tickets are inside the batch
    fireEvent.click(screen.getByRole('button', { name: /Hapus batch/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/termasuk 691 tiket yang sudah terdistribusi ke agent/i),
      ).toBeInTheDocument();
    });
  });

  it('displays Agent CX Login, On-Duty, and End Shift logs in Admin Monitoring CX', async () => {
    const adminUser: AuthUser = {
      id: 'usr_admin_logs',
      name: 'Administrator',
      username: 'admin',
      role: 'admin',
      subRole: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({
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
          disconnectedCount: 0,
          sesuaiCount: 0,
          tidakSesuaiCount: 0,
          totalAssignedCount: 1,
        },
      ],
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
        disconnectedCount: 0,
        sesuaiCount: 0,
        tidakSesuaiCount: 0,
        keluhanStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        newActivationStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        agents: [],
      },
    });
    const logsSpy = vi.spyOn(apiClient, 'cxListAgentLogs').mockResolvedValue({
      items: [
        {
          id: 'cxl_2',
          agentUserId: 'usr_agent_1',
          agentName: 'Rina CX',
          agentUsername: 'rina_cx',
          eventType: 'on_duty',
          actorUserId: 'usr_agent_1',
          actorName: 'Rina CX',
          note: 'Mulai On-Duty (Ready Akun)',
          createdAt: '2026-12-25T01:00:00.000Z',
        },
        {
          id: 'cxl_1',
          agentUserId: 'usr_agent_1',
          agentName: 'Rina CX',
          agentUsername: 'rina_cx',
          eventType: 'end_shift',
          actorUserId: 'usr_agent_1',
          actorName: 'Rina CX',
          note: 'Mengakhiri shift (Off-Duty)',
          createdAt: '2026-12-25T03:15:00.000Z',
        },
      ],
      totalItems: 2,
      page: 1,
      pageSize: 25,
      totalPages: 1,
      todayStats: {
        loginCount: 1,
        onDutyCount: 1,
        endShiftCount: 1,
        logoutCount: 0,
      },
      shifts: [
        {
          id: 'shift_2',
          agentUserId: 'usr_agent_1',
          agentName: 'Rina CX',
          agentUsername: 'rina_cx',
          isCurrentlyOnDuty: true,
          status: 'on_duty',
          loginAt: '2026-12-25T04:00:00.000Z',
          onDutyAt: '2026-12-25T04:05:00.000Z',
          endShiftAt: null,
          logoutAt: null,
          durationSeconds: 3600,
          actorName: 'Rina CX',
          note: 'Mulai On-Duty (Ready Akun)',
        },
        {
          id: 'shift_1',
          agentUserId: 'usr_agent_1',
          agentName: 'Rina CX',
          agentUsername: 'rina_cx',
          isCurrentlyOnDuty: false,
          status: 'ended',
          loginAt: '2026-12-25T00:55:00.000Z',
          onDutyAt: '2026-12-25T01:00:00.000Z',
          endShiftAt: '2026-12-25T03:15:00.000Z',
          logoutAt: null,
          durationSeconds: 8100,
          actorName: 'Rina CX',
          note: 'Mengakhiri shift (Off-Duty)',
        },
      ],
      shiftsTotalItems: 2,
      shiftsTotalPages: 1,
    });

    renderAgentAt('/cx-monitoring', adminUser);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Log Login & Shift Agent/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Log Login & Shift Agent/i }));

    // Default Rekap Shift view shows Login, On-Duty, End Shift timestamps and durations side-by-side
    await waitFor(() => {
      expect(logsSpy).toHaveBeenCalled();
      expect(screen.getByText('Ready Akun Saat Ini')).toBeInTheDocument();
      expect(screen.getByText('08:00:00 WIB')).toBeInTheDocument();
      expect(screen.getByText('10:15:00 WIB')).toBeInTheDocument();
      expect(screen.getByText('2j 15m')).toBeInTheDocument();
      expect(screen.getByText('Masih On-Duty')).toBeInTheDocument();
    });

    // Switch to Log Detail view shows per-event raw audit rows
    fireEvent.click(screen.getByRole('button', { name: /Log Detail/i }));
    await waitFor(() => {
      expect(screen.getByText('Mengakhiri shift (Off-Duty)')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Filter jenis aktivitas/i), {
      target: { value: 'end_shift' },
    });
    await waitFor(() => {
      expect(logsSpy).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'end_shift' }),
      );
    });
  });

  it('walks through the full Aktivasi GForm branching flow and renders Aktivasi survey details in Hasil Pengisian', async () => {
    const installCols = [
      { key: 'col_0', label: 'Sumber Data', rawLabel: 'Sumber Data', index: 0, isUnnamed: false },
      { key: 'col_1', label: 'idpermohonan', rawLabel: 'idpermohonan', index: 1, isUnnamed: false },
      { key: 'col_2', label: 'idpelanggan', rawLabel: 'idpelanggan', index: 2, isUnnamed: false },
      { key: 'col_3', label: 'namapelanggan', rawLabel: 'namapelanggan', index: 3, isUnnamed: false },
      { key: 'col_4', label: 'teleponhp', rawLabel: 'teleponhp', index: 4, isUnnamed: false },
      { key: 'col_5', label: 'tipemutasi', rawLabel: 'tipemutasi', index: 5, isUnnamed: false },
      { key: 'col_6', label: 'namasbu', rawLabel: 'namasbu', index: 6, isUnnamed: false },
    ];
    const installBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_install',
      batchName: 'Batch Aktivasi',
      columns: installCols,
    };
    const installTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_aktivasi_flow',
      batchId: 'cxb_install',
      batchName: 'Batch Aktivasi',
      ticketNo: 'B260911',
      customerName: 'SITI AMINAH',
      customerPhone: '08139998887',
      sourceCategory: 'AKTIVASI',
      assignedToName: 'Rina CX',
      cells: {
        col_0: 'Installation List',
        col_1: 'B260911',
        col_2: '31120099887',
        col_3: 'SITI AMINAH',
        col_4: '08139998887',
        col_5: 'AKTIVASI',
        col_6: 'JAWA BAGIAN TENGAH',
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [installBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({ agents: [] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [installTicket],
      totalItems: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    const submitSpy = vi.spyOn(apiClient, 'cxSubmitTicketForm').mockResolvedValue({
      ticket: {
        ...installTicket,
        callStatus: 'completed',
        serviceType: 'new_activation',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        formSubmittedAt: now,
      },
    });

    const bucketRender = renderAgentAt('/bucket', readyAgentUser);

    await waitFor(() => {
      expect(screen.getAllByText('B260911').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByRole('button', { name: /^Call Terhubung$/i })[0]);

    // Auto-maps SBU Jawa Tengah & fills Data Responden Aktivasi cleanly
    await waitFor(() => {
      expect(screen.getByText(/Form Call Terhubung — Aktivasi/i)).toBeInTheDocument();
      expect(screen.getByText(/Bagian 3: Greeting/i)).toBeInTheDocument();
      expect(screen.getByText('Jawa Tengah')).toBeInTheDocument();
    });

    // sec_3 Greeting -> Benar
    fireEvent.click(screen.getByRole('radio', { name: /^Benar$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_7 Kesediaan -> Bersedia
    fireEvent.click(screen.getByRole('radio', { name: /^Bersedia$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_10 Kondisi Layanan -> Bisa -> Pertanyaan Pendaftaran & Aktivasi (sec_12)
    fireEvent.click(screen.getByRole('radio', { name: /^Bisa$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 12: Pertanyaan Pendaftaran dan Aktivasi/i)).toBeInTheDocument();
    });

    // Validation requires all 11 questions in sec_12
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    expect(screen.getByRole('alert')).toBeInTheDocument();

    const answerGroup = (pattern: RegExp, btnLabel: RegExp) => {
      const grp = screen.getByRole('group', { name: pattern });
      fireEvent.click(within(grp).getByRole('radio', { name: btnLabel }));
    };
    answerGroup(/mudah dalam mendaftar/i, /^Ya$/i);
    answerGroup(/Media apa yang digunakan/i, /^PLN Mobile$/i);
    answerGroup(/cepat melakukan survei ke lokasi dan instalasi/i, /^Ya$/i);
    answerGroup(/tambahan biaya \/ tip/i, /^Tidak$/i);
    answerGroup(/penjelasan terkait ketentuan berlangganan/i, /^Ya$/i);
    answerGroup(/Berapa lama realisasi pemasangan/i, /^1 - 3 hari$/i);
    answerGroup(/pemasangan perangkat dengan rapi/i, /^Ya$/i);
    answerGroup(/ramah dan sopan/i, /^Ya$/i);
    answerGroup(/seragam dan atribut perlindungan diri/i, /^Ya$/i);
    answerGroup(/kecepatan internet.*sesuai/i, /^Ya$/i);
    answerGroup(/pernah menghubungi Contact Center/i, /^Tidak$/i);
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // After sec_12, Aktivasi routes directly to CSAT & NPS (sec_13) without MyICON+ sections
    await waitFor(() => {
      expect(screen.getByText(/Bagian 13: CSAT dan NPS/i)).toBeInTheDocument();
    });
    const aktTrail = screen.getByRole('navigation', { name: /Jejak slide form/i });
    expect(within(aktTrail).getByText(/Slide 5 dari 7/i)).toBeInTheDocument();
    expect(
      within(aktTrail).getByRole('button', { name: /Kembali ke slide Greeting/i }),
    ).toBeInTheDocument();
    expect(
      within(aktTrail).getByRole('button', {
        name: /Kembali ke slide Pertanyaan Pendaftaran dan Aktivasi/i,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/sudah mengunduh aplikasi MyICON\+/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/pernah menggunakan aplikasi MyICON\+/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/menghubungkan akun/i)).not.toBeInTheDocument();

    // sec_13 CSAT & NPS
    fireEvent.click(screen.getByRole('button', { name: /^CSAT 4$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^NPS 10$/i }));
    fireEvent.change(
      screen.getByLabelText(/Silakan memberikan saran untuk meningkatkan layanan ICONNET/i),
      { target: { value: 'Instalasi cepat dan teknisi rapi' } },
    );
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_14 STATUS
    await waitFor(() => {
      expect(screen.getByText(/Bagian 14: Status Survei/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Lengkap$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    // sec_15 KETERANGAN & Submit
    await waitFor(() => {
      expect(screen.getByText(/Bagian 15: Keterangan & Tindak Lanjut NS/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Aktivasi berjalan sesuai harapan' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Tidak perlu tindak lanjut NS/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Form Konfirmasi/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_aktivasi_flow',
        expect.objectContaining({
          serviceType: 'new_activation',
          callOutcome: 'tersambung',
          conformityStatus: 'sesuai',
          callStatus: 'completed',
          discrepancyReason: null,
          formAnswers: expect.objectContaining({
            formVersion: 'aktivasi_v1',
            idPermohonan: 'B260911',
            idPelanggan: '31120099887',
            sbu: 'Jawa Tengah',
            layananBisaDigunakan: 'Bisa',
            mudahMendaftar: 'Ya',
            mediaPendaftaran: 'PLN Mobile',
            realisasiPemasangan: '1 - 3 hari',
            kecepatanSesuaiPaket: 'Ya',
            csatScore: 4,
            npsScore: 10,
            statusKelengkapan: 'Lengkap',
          }),
        }),
      );
    });

    bucketRender.unmount();

    // Verify Hasil Pengisian & Detail Tiket accurately display Aktivasi survey fields
    const submittedPayload = submitSpy.mock.calls[0]?.[1];
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [
        {
          ...installTicket,
          assignedToUserId: 'usr_agent_2',
          assignedToName: 'Doni CX',
          callStatus: 'completed',
          serviceType: 'new_activation',
          callOutcome: 'tersambung',
          conformityStatus: 'sesuai',
          formAnswers: submittedPayload?.formAnswers ?? null,
          formSubmittedAt: now,
        },
      ],
      totalItems: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });

    renderAgentAt('/results', readyAgentUser);

    await waitFor(() => {
      expect(screen.getByText('B260911')).toBeInTheDocument();
      expect(screen.getByText(/Bisa • 1 - 3 hari/i)).toBeInTheDocument();
      expect(screen.getByText(/CSAT 4 • NPS 10/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Detail$/i }));
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('Media Pendaftaran')).toBeInTheDocument();
      expect(screen.getByText('PLN Mobile')).toBeInTheDocument();
      expect(screen.getByText('Realisasi Pemasangan')).toBeInTheDocument();
      expect(screen.getByText('1 - 3 hari')).toBeInTheDocument();
      expect(screen.getByText('Kecepatan Sesuai Paket')).toBeInTheDocument();
    });
  }, 15000);

  it('auto-saves and restores form draft per ticket across modal closes, isolates tickets, supports Reset Draf, and clears draft upon submit', async () => {
    const sharedCols = [
      { key: 'col_0', label: 'Sumber Data', rawLabel: 'Sumber Data', index: 0, isUnnamed: false },
      { key: 'col_1', label: 'idpermohonan', rawLabel: 'idpermohonan', index: 1, isUnnamed: false },
      { key: 'col_2', label: 'idpelanggan', rawLabel: 'idpelanggan', index: 2, isUnnamed: false },
      { key: 'col_3', label: 'namapelanggan', rawLabel: 'namapelanggan', index: 3, isUnnamed: false },
      { key: 'col_4', label: 'teleponhp', rawLabel: 'teleponhp', index: 4, isUnnamed: false },
      { key: 'col_5', label: 'tipemutasi', rawLabel: 'tipemutasi', index: 5, isUnnamed: false },
      { key: 'col_6', label: 'namasbu', rawLabel: 'namasbu', index: 6, isUnnamed: false },
    ];
    const draftBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_draft_test',
      batchName: 'Batch Draf',
      columns: sharedCols,
    };
    const gangguanTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_draft_gangguan',
      batchId: 'cxb_draft_test',
      batchName: 'Batch Draf',
      ticketNo: 'RPH9001',
      customerName: 'BUDI DRAFT',
      customerPhone: '08111111111',
      sourceCategory: 'Gangguan',
      assignedToName: 'Rina CX',
      cells: {
        col_0: 'List Ticketing',
        col_1: 'RPH9001',
        col_2: '31100001',
        col_3: 'BUDI DRAFT',
        col_4: '08111111111',
        col_5: 'Gangguan',
        col_6: 'JAWA BAGIAN BARAT',
      },
    };
    const aktivasiTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_draft_aktivasi',
      batchId: 'cxb_draft_test',
      batchName: 'Batch Draf',
      rowNumber: 2,
      ticketNo: 'A99002',
      customerName: 'SITI DRAFT',
      customerPhone: '08222222222',
      sourceCategory: 'AKTIVASI',
      assignedToName: 'Rina CX',
      cells: {
        col_0: 'Installation List',
        col_1: 'A99002',
        col_2: '31100002',
        col_3: 'SITI DRAFT',
        col_4: '08222222222',
        col_5: 'AKTIVASI',
        col_6: 'JAWA BAGIAN TENGAH',
      },
    };

    let currentTickets = [gangguanTicket, aktivasiTicket];

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [draftBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({ agents: [] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockImplementation(async () => ({
      items: currentTickets,
      totalItems: currentTickets.length,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    }));
    const submitSpy = vi.spyOn(apiClient, 'cxSubmitTicketForm').mockImplementation(async (ticketId) => {
      const submittedAt = new Date().toISOString();
      currentTickets = currentTickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              callStatus: 'completed',
              serviceType: 'keluhan',
              callOutcome: 'tersambung',
              conformityStatus: 'sesuai',
              formSubmittedAt: submittedAt,
            }
          : t,
      );
      return {
        ticket: currentTickets.find((t) => t.id === ticketId)!,
      };
    });

    renderAgentAt('/bucket', readyAgentUser);

    await waitFor(() => {
      expect(screen.getByRole('row', { name: /RPH9001/i })).toBeInTheDocument();
      expect(screen.getByRole('row', { name: /A99002/i })).toBeInTheDocument();
    });
    expect(screen.queryByText(/Draf Tersimpan/i)).not.toBeInTheDocument();

    // 1. Buka tiket Gangguan (RPH9001), isi sebagian hingga slide Kesediaan Survei, lalu Tutup
    const rowGangguanBefore = screen.getByRole('row', { name: /RPH9001/i });
    fireEvent.click(within(rowGangguanBefore).getByRole('button', { name: /^Call Terhubung$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 3: Greeting/i)).toBeInTheDocument();
    });
    expect(within(screen.getByRole('dialog')).queryByText(/Draf tersimpan/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/^Benar/i));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 4: Nama Responder Benar/i)).toBeInTheDocument();
      expect(within(screen.getByRole('dialog')).getByText(/Draf tersimpan/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('radio', { name: /^Normal$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 8: Kesediaan mengikuti survei/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(
      within(screen.getByRole('row', { name: /RPH9001/i })).getByText(/Draf Tersimpan/i),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('row', { name: /A99002/i })).queryByText(/Draf Tersimpan/i),
    ).not.toBeInTheDocument();

    // 2. Buka tiket Aktivasi (A99002) -> isolasi bersih, isi sebagian, Tutup, buka lagi & Reset Draf
    fireEvent.click(
      within(screen.getByRole('row', { name: /A99002/i })).getByRole('button', {
        name: /^Call Terhubung$/i,
      }),
    );

    await waitFor(() => {
      expect(screen.getByText(/Form Call Terhubung — Aktivasi/i)).toBeInTheDocument();
      expect(screen.getByText(/Bagian 3: Greeting/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('radio', { name: /^Benar$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 7: Kesediaan mengikuti survei/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(
      within(screen.getByRole('row', { name: /A99002/i })).getByText(/Draf Tersimpan/i),
    ).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole('row', { name: /A99002/i })).getByRole('button', {
        name: /^Call Terhubung$/i,
      }),
    );
    await waitFor(() => {
      expect(screen.getByText(/Bagian 7: Kesediaan mengikuti survei/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Reset Draf$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Bagian 3: Greeting/i)).toBeInTheDocument();
      expect(
        within(screen.getByRole('dialog')).queryByText(/Draf tersimpan/i),
      ).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(
      within(screen.getByRole('row', { name: /A99002/i })).queryByText(/Draf Tersimpan/i),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('row', { name: /RPH9001/i })).getByText(/Draf Tersimpan/i),
    ).toBeInTheDocument();

    // 3. Buka lagi RPH9001 -> langsung lanjut di Bagian 8 dengan jejak lengkap & jawaban terjaga -> Submit menghapus draf
    fireEvent.click(
      within(screen.getByRole('row', { name: /RPH9001/i })).getByRole('button', {
        name: /^Call Terhubung$/i,
      }),
    );

    await waitFor(() => {
      expect(screen.getByText(/Bagian 8: Kesediaan mengikuti survei/i)).toBeInTheDocument();
    });
    const resumedTrail = screen.getByRole('navigation', { name: /Jejak slide form/i });
    expect(within(resumedTrail).getByText(/Slide 3 dari 3/i)).toBeInTheDocument();
    expect(
      within(resumedTrail).getByRole('button', { name: /Kembali ke slide Greeting/i }),
    ).toBeInTheDocument();
    expect(
      within(resumedTrail).getByRole('button', { name: /Kembali ke slide Nama Responder Benar/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Kembali$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Bagian 4: Nama Responder Benar/i)).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /^Normal$/i })).toBeChecked();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 8: Kesediaan mengikuti survei/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('radio', { name: /^Tidak bersedia$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 9: Tidak bersedia mengikuti survei/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Tidak$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 26: STATUS/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Lengkap$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 27: KETERANGAN/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Dilanjutkan dari draf tersimpan' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Tidak perlu tindak lanjut NS/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Form Konfirmasi/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_draft_gangguan',
        expect.objectContaining({
          serviceType: 'keluhan',
          callOutcome: 'tersambung',
          conformityStatus: 'sesuai',
          callStatus: 'completed',
          agentNotes: 'Dilanjutkan dari draf tersimpan',
          formAnswers: expect.objectContaining({
            greetingStatus: 'Benar',
            kondisiInternet: 'Normal',
            bersediaSurvei: 'Tidak bersedia',
            bersediaDihubungiLain: 'Tidak',
            statusKelengkapan: 'Lengkap',
          }),
        }),
      );
    });

    await waitFor(() => {
      expect(
        localStorage.getItem('eskal_cx_form_draft_v1:cxt_draft_gangguan:keluhan:connected'),
      ).toBeNull();
    });
  }, 15000);

  it('supports Reassign via Acak On-Duty, Ke Queue (Pool), and Manual Agent sorting in Distribution', async () => {
    const adminUser: AuthUser = {
      id: 'usr_admin_reassign',
      name: 'Admin CX',
      username: 'admin',
      role: 'admin',
      subRole: null,
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    };
    const assignedTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_reassign_1',
      ticketNo: 'RPHLYNGQ',
      customerName: 'DELYANTI SABAM ADELEYDA',
      assignedToUserId: 'usr_agent_1',
      assignedToName: 'SMG AGENT 1',
      distributionStatus: 'assigned',
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({
      agents: [
        {
          id: 'usr_agent_offline',
          name: 'SMG AGENT 2',
          username: 'agent2',
          subRole: 'Agent Customer Experience',
          isOnDuty: false,
          pendingCount: 0,
          callbackCount: 0,
          completedCount: 0,
          disconnectedCount: 0,
          sesuaiCount: 0,
          tidakSesuaiCount: 0,
          totalAssignedCount: 0,
        },
        {
          id: 'usr_agent_1',
          name: 'SMG AGENT 1',
          username: 'agent1',
          subRole: 'Agent Customer Experience',
          isOnDuty: true,
          pendingCount: 1,
          callbackCount: 0,
          completedCount: 0,
          disconnectedCount: 0,
          sesuaiCount: 0,
          tidakSesuaiCount: 0,
          totalAssignedCount: 1,
        },
        {
          id: 'usr_agent_3',
          name: 'SMG AGENT 3',
          username: 'agent3',
          subRole: 'Agent Customer Experience',
          isOnDuty: true,
          pendingCount: 0,
          callbackCount: 0,
          completedCount: 0,
          disconnectedCount: 0,
          sesuaiCount: 0,
          tidakSesuaiCount: 0,
          totalAssignedCount: 0,
        },
      ],
    });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [assignedTicket],
      totalItems: 1,
      page: 1,
      pageSize: 15,
      totalPages: 1,
    });
    const reassignSpy = vi
      .spyOn(apiClient, 'cxReassignTicket')
      .mockImplementation(async (_ticketId, payload) => {
        if (typeof payload !== 'string' && payload.mode === 'unassigned') {
          return {
            ticket: {
              ...assignedTicket,
              distributionStatus: 'unassigned',
              assignedToUserId: null,
              assignedToName: null,
            },
          };
        }
        return {
          ticket: {
            ...assignedTicket,
            distributionStatus: 'assigned',
            assignedToUserId: 'usr_agent_3',
            assignedToName: 'SMG AGENT 3',
          },
        };
      });

    renderAgentAt('/agent/distribution', adminUser);

    await waitFor(() => {
      expect(screen.getByText('RPHLYNGQ')).toBeInTheDocument();
    });

    // Open Reassign modal: defaults to Acak On-Duty listing eligible On-Duty agents (excluding current SMG AGENT 1 & offline SMG AGENT 2)
    fireEvent.click(screen.getByRole('button', { name: /^Reassign$/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Diacak otomatis ke salah satu dari/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/SMG AGENT 3 • 0 tiket/i)).toBeInTheDocument();
    expect(within(dialog).queryByText(/SMG AGENT 2/i)).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /Acak ke Agent On-Duty/i }));
    await waitFor(() => {
      expect(reassignSpy).toHaveBeenCalledWith('cxt_reassign_1', { mode: 'random_on_duty' });
    });

    // Re-open & switch to Ke Queue
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Reassign$/i }));
    const dialog2 = await screen.findByRole('dialog');
    fireEvent.click(within(dialog2).getByRole('radio', { name: /Ke Queue/i }));
    expect(within(dialog2).getByText(/Queue \(Pool\)/i)).toBeInTheDocument();
    fireEvent.click(within(dialog2).getByRole('button', { name: /Masukkan ke Queue/i }));
    await waitFor(() => {
      expect(reassignSpy).toHaveBeenCalledWith('cxt_reassign_1', { mode: 'unassigned' });
    });

    // Re-open & switch to Pilih Agent -> Ready Akun sorted before Belum Ready
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Reassign$/i }));
    const dialog3 = await screen.findByRole('dialog');
    fireEvent.click(within(dialog3).getByRole('radio', { name: /Pilih Agent/i }));
    const optionTexts = within(dialog3)
      .getAllByRole('option')
      .map((el) => el.textContent ?? '');
    expect(optionTexts[0]).toMatch(/Ready Akun/i);
    expect(optionTexts[optionTexts.length - 1]).toMatch(/Belum Ready/i);
  });

  it('supports Cut Off button in Jejak Slide Form jumping to STATUS then KETERANGAN with automatic Callback status for both Gangguan and Aktivasi', async () => {
    const cols = [
      { key: 'col_0', label: 'Sumber Data', rawLabel: 'Sumber Data', index: 0, isUnnamed: false },
      { key: 'col_1', label: 'idpermohonan', rawLabel: 'idpermohonan', index: 1, isUnnamed: false },
      { key: 'col_2', label: 'idpelanggan', rawLabel: 'idpelanggan', index: 2, isUnnamed: false },
      { key: 'col_3', label: 'namapelanggan', rawLabel: 'namapelanggan', index: 3, isUnnamed: false },
      { key: 'col_4', label: 'teleponhp', rawLabel: 'teleponhp', index: 4, isUnnamed: false },
      { key: 'col_5', label: 'tipemutasi', rawLabel: 'tipemutasi', index: 5, isUnnamed: false },
      { key: 'col_6', label: 'namasbu', rawLabel: 'namasbu', index: 6, isUnnamed: false },
    ];
    const cutoffBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_cutoff',
      batchName: 'Batch Cut Off',
      columns: cols,
    };
    const gangTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_cutoff_gang',
      batchId: 'cxb_cutoff',
      ticketNo: 'RPH787UY',
      customerName: 'HERI CAHYADI',
      sourceCategory: 'Gangguan',
      assignedToName: 'Rina CX',
      cells: {
        col_0: 'List Ticketing',
        col_1: 'RPH787UY',
        col_2: '31199001',
        col_3: 'HERI CAHYADI',
        col_4: '0812000111',
        col_5: 'Gangguan',
        col_6: 'SUMATERA TENGAH',
      },
    };
    const aktTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_cutoff_akt',
      batchId: 'cxb_cutoff',
      rowNumber: 2,
      ticketNo: 'A787UY02',
      customerName: 'DEWI AKTIVASI',
      sourceCategory: 'AKTIVASI',
      assignedToName: 'Rina CX',
      cells: {
        col_0: 'Installation List',
        col_1: 'A787UY02',
        col_2: '31199002',
        col_3: 'DEWI AKTIVASI',
        col_4: '0812000222',
        col_5: 'AKTIVASI',
        col_6: 'JAWA BAGIAN BARAT',
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [cutoffBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({ agents: [] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [gangTicket, aktTicket],
      totalItems: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    const submitSpy = vi.spyOn(apiClient, 'cxSubmitTicketForm').mockImplementation(async (id, payload) => ({
      ticket: {
        ...(id === gangTicket.id ? gangTicket : aktTicket),
        callStatus: payload.callStatus ?? 'callback',
        serviceType: payload.serviceType,
        formSubmittedAt: now,
      },
    }));

    renderAgentAt('/bucket', readyAgentUser);

    await waitFor(() => {
      expect(screen.getByRole('row', { name: /RPH787UY/i })).toBeInTheDocument();
      expect(screen.getByRole('row', { name: /A787UY02/i })).toBeInTheDocument();
    });

    // 1. Gangguan Cut Off mid-call at Slide 2 (sec_4) -> jumps to sec_26 (STATUS) -> sec_27 (KETERANGAN) -> callback
    fireEvent.click(
      within(screen.getByRole('row', { name: /RPH787UY/i })).getByRole('button', {
        name: /^Call Terhubung$/i,
      }),
    );

    await waitFor(() => {
      expect(screen.getByText(/Bagian 3: Greeting/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Benar/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 4: Nama Responder Benar/i)).toBeInTheDocument();
    });

    const trailHeader = screen.getByRole('navigation', { name: /Jejak slide form/i });
    fireEvent.click(within(trailHeader).getByRole('button', { name: /^Cut Off$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 26: STATUS/i)).toBeInTheDocument();
      expect(screen.getByText(/call \/ survei terputus/i)).toBeInTheDocument();
    });

    // Stepping Kembali returns cleanly to sec_4, then Cut Off again jumps back to sec_26
    fireEvent.click(screen.getByRole('button', { name: /^Kembali$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Bagian 4: Nama Responder Benar/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Cut Off$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Bagian 26: STATUS/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('radio', { name: /^Tidak lengkap$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 27: KETERANGAN/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Status Antrean Bucket/i)).toHaveValue('callback');
      expect(screen.queryByRole('button', { name: /^Cut Off$/i })).not.toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Call terputus saat tanya kondisi internet' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Tidak perlu tindak lanjut NS/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Form Konfirmasi/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_cutoff_gang',
        expect.objectContaining({
          serviceType: 'keluhan',
          callOutcome: 'tersambung',
          callStatus: 'callback',
          agentNotes: 'Call terputus saat tanya kondisi internet',
          formAnswers: expect.objectContaining({
            greetingStatus: 'Benar',
            cutOffFromSection: 'sec_4',
            statusKelengkapan: 'Tidak lengkap',
          }),
        }),
      );
    });

    // 2. Aktivasi Cut Off mid-call -> jumps to sec_14 (STATUS) -> sec_15 (KETERANGAN) -> callback
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    fireEvent.click(
      within(screen.getByRole('row', { name: /A787UY02/i })).getByRole('button', {
        name: /^Call Terhubung$/i,
      }),
    );

    await waitFor(() => {
      expect(screen.getByText(/Form Call Terhubung — Aktivasi/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Benar$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 7: Kesediaan mengikuti survei/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^Cut Off$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 14: Status Survei/i)).toBeInTheDocument();
      expect(screen.getByText(/call \/ survei terputus/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Tidak lengkap$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 15: Keterangan & Tindak Lanjut NS/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Status Antrean Bucket/i)).toHaveValue('callback');
    });

    fireEvent.change(screen.getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Pelanggan terputus sebelum selesai survei aktivasi' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Tidak perlu tindak lanjut NS/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Form Konfirmasi/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_cutoff_akt',
        expect.objectContaining({
          serviceType: 'new_activation',
          callOutcome: 'tersambung',
          callStatus: 'callback',
          formAnswers: expect.objectContaining({
            greetingStatus: 'Benar',
            cutOffFromSection: 'sec_7',
            statusKelengkapan: 'Tidak lengkap',
          }),
        }),
      );
    });
  }, 15000);

  it('allows Admin to create Team Leader CX role in UsersPage and renders full Team Leader CX supervisory workspace without Ready lock', async () => {
    const adminUser: AuthUser = {
      id: 'usr_admin_tl_test',
      name: 'Administrator',
      username: 'admin',
      role: 'admin',
      subRole: null,
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    };
    const tlUser: AuthUser = {
      id: 'usr_tl_cx_1',
      name: 'Dewi Team Leader CX',
      username: 'dewi_tl',
      role: 'team_leader',
      subRole: 'Team Leader Customer Experience',
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    };

    // Part 1: UsersPage supports Team Leader CX role creation, filter tab & badge
    vi.spyOn(apiClient, 'listUsers').mockResolvedValue({ users: [adminUser] });
    const createUserSpy = vi.spyOn(apiClient, 'createUser').mockResolvedValue({ user: tlUser });

    const usersView = render(
      <MemoryRouter>
        <ToastProvider>
          <AuthProvider initialUser={adminUser}>
            <UsersPage />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('Administrator').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('button', { name: /Tambah Akun/i }));
    const modal = await screen.findByRole('dialog');
    fireEvent.change(within(modal).getByLabelText(/^Role$/i), {
      target: { value: 'team_leader' },
    });
    expect(within(modal).getByLabelText(/Sub Role \/ Keterangan/i)).toHaveValue(
      'Team Leader Customer Experience',
    );
    fireEvent.change(within(modal).getByLabelText(/Nama Lengkap/i), {
      target: { value: 'Dewi Team Leader CX' },
    });
    fireEvent.change(within(modal).getByLabelText(/^Username/i), {
      target: { value: 'dewi_tl' },
    });
    fireEvent.change(within(modal).getByLabelText(/^Password/i), {
      target: { value: 'secret123' },
    });
    fireEvent.click(within(modal).getByRole('button', { name: /Simpan Akun/i }));

    await waitFor(() => {
      expect(createUserSpy).toHaveBeenCalledWith({
        name: 'Dewi Team Leader CX',
        username: 'dewi_tl',
        password: 'secret123',
        role: 'team_leader',
        subRole: 'Team Leader Customer Experience',
      });
    });

    expect(screen.getByRole('button', { name: /Team Leader CX \(1\)/i })).toBeInTheDocument();
    usersView.unmount();

    // Part 2: Logging in as Team Leader CX mounts Dashboard, Upload, Distribution, Results & Monitoring Shift without Bucket Saya or Ready lock
    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxGetDashboard').mockResolvedValue({
      summary: {
        totalUploaded: 2,
        totalEligible: 2,
        totalEliminated: 0,
        totalUnassigned: 2,
        totalDistributed: 0,
        pendingCount: 0,
        callbackCount: 0,
        completedCount: 0,
        disconnectedCount: 0,
        sesuaiCount: 0,
        tidakSesuaiCount: 0,
        keluhanStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        newActivationStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        agents: [
          {
            id: 'usr_agent_off',
            name: 'SMG ARDANI',
            username: 'ardani',
            subRole: 'Agent Customer Experience',
            isOnDuty: false,
            pendingCount: 0,
            callbackCount: 0,
            completedCount: 0,
            disconnectedCount: 0,
            sesuaiCount: 0,
            tidakSesuaiCount: 0,
            totalAssignedCount: 0,
          },
        ],
      },
    });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({
      agents: [
        {
          id: 'usr_agent_off',
          name: 'SMG ARDANI',
          username: 'ardani',
          subRole: 'Agent Customer Experience',
          isOnDuty: false,
          pendingCount: 0,
          callbackCount: 0,
          completedCount: 0,
          disconnectedCount: 0,
          sesuaiCount: 0,
          tidakSesuaiCount: 0,
          totalAssignedCount: 0,
        },
      ],
    });
    const setDutySpy = vi.spyOn(apiClient, 'cxSetAgentDuty').mockResolvedValue({
      user: {
        ...agentUser,
        id: 'usr_agent_off',
        name: 'SMG ARDANI',
        isOnDuty: true,
      },
    });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [],
      totalItems: 0,
      page: 1,
      pageSize: 15,
      totalPages: 1,
    });
    const logsSpy = vi.spyOn(apiClient, 'cxListAgentLogs').mockResolvedValue({
      items: [
        {
          id: 'cxl_tl_1',
          agentUserId: 'usr_agent_off',
          agentName: 'SMG ARDANI',
          agentUsername: 'ardani',
          eventType: 'on_duty',
          actorUserId: 'usr_tl_cx_1',
          actorName: 'Dewi Team Leader CX',
          note: 'On-Duty diaktifkan oleh Team Leader CX',
          createdAt: now,
        },
      ],
      totalItems: 1,
      page: 1,
      pageSize: 25,
      totalPages: 1,
      todayStats: { loginCount: 1, onDutyCount: 1, endShiftCount: 0, logoutCount: 0 },
      shifts: [],
      shiftsTotalItems: 0,
      shiftsTotalPages: 1,
    });

    renderAgentAt('/', tlUser);

    await waitFor(() => {
      expect(screen.getByText('Team Leader Aktif')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Monitoring Shift/i })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Bucket Saya/i })).not.toBeInTheDocument();
      expect(screen.queryByText(/Akun Anda Belum Ready/i)).not.toBeInTheDocument();
      // Dashboard table has clickable Duty toggle for Team Leader CX
      expect(screen.getByRole('button', { name: /Belum Ready/i })).toBeInTheDocument();
    });

    // Navigate to Distribution -> Team Leader CX can activate Off-Duty agent directly via Set Ready
    fireEvent.click(screen.getAllByRole('link', { name: /Distribution/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Aktifkan Semua Off-Duty \(1\)/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Set Ready/i }));
    await waitFor(() => {
      expect(setDutySpy).toHaveBeenCalledWith('usr_agent_off', true);
    });

    // Navigate to Monitoring Shift -> displays Agent activity logs
    fireEvent.click(screen.getAllByRole('link', { name: /Monitoring Shift/i })[0]);
    await waitFor(() => {
      expect(logsSpy).toHaveBeenCalled();
      expect(screen.getByText('Ready Akun Saat Ini')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Log Detail/i }));
    await waitFor(() => {
      expect(screen.getByText('On-Duty diaktifkan oleh Team Leader CX')).toBeInTheDocument();
    });
  });

  it('hides Upload & Distribution from Agent CX navigation and redirects direct /upload & /distribution access', async () => {
    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxGetDashboard').mockResolvedValue({
      summary: {
        totalUploaded: 2,
        totalEligible: 2,
        totalEliminated: 0,
        totalUnassigned: 0,
        totalDistributed: 2,
        pendingCount: 2,
        callbackCount: 0,
        completedCount: 0,
        disconnectedCount: 0,
        sesuaiCount: 0,
        tidakSesuaiCount: 0,
        keluhanStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        newActivationStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        agents: [],
      },
    });

    const uploadRedirectView = renderAgentAt('/upload', readyAgentUser);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard CX', level: 1 })).toBeInTheDocument();
      expect(screen.queryByLabelText(/Pilih File #1/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Upload & Eliminasi/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Distribution/i })).not.toBeInTheDocument();
      expect(screen.getAllByRole('link', { name: /Bucket Saya/i }).length).toBeGreaterThan(0);
      expect(screen.getAllByRole('link', { name: /Hasil Pengisian/i }).length).toBeGreaterThan(0);
    });
    uploadRedirectView.unmount();

    renderAgentAt('/distribution', readyAgentUser);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard CX', level: 1 })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Mulai Distribusi/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Distribution/i })).not.toBeInTheDocument();
    });
  });

  it('supports keyboard-typed callback schedule, quick presets, optional calendar date pick, and validation in KETERANGAN form', async () => {
    const cbBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_cb_ui',
      batchName: 'Batch Callback UI',
      columns: [
        { key: 'col_0', label: 'Sumber Data', rawLabel: 'Sumber Data', index: 0, isUnnamed: false },
        { key: 'col_1', label: 'idTiket', rawLabel: 'idTiket', index: 1, isUnnamed: false },
        { key: 'col_2', label: 'idPelanggan', rawLabel: 'idPelanggan', index: 2, isUnnamed: false },
        { key: 'col_3', label: 'namaPelanggan', rawLabel: 'namaPelanggan', index: 3, isUnnamed: false },
        { key: 'col_4', label: 'teleponhp', rawLabel: 'teleponhp', index: 4, isUnnamed: false },
        { key: 'col_5', label: 'namaKelompok', rawLabel: 'namaKelompok', index: 5, isUnnamed: false },
        { key: 'col_6', label: 'namasbu', rawLabel: 'namasbu', index: 6, isUnnamed: false },
      ],
    };
    const gangguanTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_cb_ui',
      batchId: 'cxb_cb_ui',
      ticketNo: 'RPHCB01',
      customerName: 'DELYANTI SABAM ADELEYDA',
      sourceCategory: 'GANGGUAN',
      assignedToName: 'Rina CX',
      cells: {
        col_0: 'List Ticketing',
        col_1: 'RPHCB01',
        col_2: '31199099',
        col_3: 'DELYANTI SABAM ADELEYDA',
        col_4: '08123456789',
        col_5: 'GANGGUAN',
        col_6: 'JAWA BAGIAN BARAT',
      },
      rowNumber: 1,
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [cbBatch] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [gangguanTicket],
      totalItems: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      statusCounts: { pending: 1, callback: 0, completed: 0, disconnected: 0 },
    });
    const submitSpy = vi.spyOn(apiClient, 'cxSubmitTicketForm').mockResolvedValue({
      ticket: {
        ...gangguanTicket,
        callStatus: 'callback',
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        callbackAt: '2026-12-30T14:30',
        formSubmittedAt: now,
      },
    });

    renderAgentAt('/bucket', readyAgentUser);

    await waitFor(() => {
      expect(screen.getAllByText('RPHCB01').length).toBeGreaterThan(0);
    });

    fireEvent.click(
      within(screen.getByRole('row', { name: /RPHCB01/i })).getByRole('button', {
        name: /^Call Terhubung$/i,
      }),
    );

    await waitFor(() => {
      expect(screen.getByText(/Form Call Terhubung — Gangguan/i)).toBeInTheDocument();
      expect(screen.getByText(/Bagian 3: Greeting/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('radio', { name: /^Benar/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Bagian 4: Nama Responder Benar/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Cut Off$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Bagian 26: STATUS/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('radio', { name: /^Tidak lengkap$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Lanjut$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bagian 27: KETERANGAN/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Status Antrean Bucket/i)).toHaveValue('callback');
    });

    const cbInput = screen.getByLabelText(/Jadwal Follow-Up \/ Callback/i) as HTMLInputElement;
    expect(cbInput.type).toBe('text');

    fireEvent.change(screen.getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Minta dihubungi ulang siang hari' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Tidak perlu tindak lanjut NS/i }));

    // Incomplete manual input blocks submit with clear Indonesian format hint
    fireEvent.change(cbInput, { target: { value: '29/12' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Form Konfirmasi/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/dd\/mm\/yyyy hh:mm/i);
    });
    expect(submitSpy).not.toHaveBeenCalled();

    // Quick preset fills readable schedule + Clear button removes it
    fireEvent.click(screen.getByRole('button', { name: /^Besok 14:00$/i }));
    expect(cbInput.value).toMatch(/^\d{2}\/\d{2}\/\d{4} 14:00$/);
    fireEvent.click(screen.getByRole('button', { name: /Hapus jadwal callback/i }));
    expect(cbInput.value).toBe('');

    // Calendar date picker updates date while retaining existing typed time or defaulting 09:00
    fireEvent.change(cbInput, { target: { value: '29/12/2026 14:30' } });
    fireEvent.change(screen.getByLabelText(/Kalender tanggal callback/i), {
      target: { value: '2026-12-30' },
    });
    expect(cbInput.value).toBe('30/12/2026 14:30');

    // Direct keyboard digits entry gets auto-formatted and normalized to YYYY-MM-DDTHH:mm on submit
    fireEvent.change(cbInput, { target: { value: '301220261545' } });
    expect(cbInput.value).toBe('30/12/2026 15:45');

    fireEvent.click(screen.getByRole('button', { name: /Simpan Form Konfirmasi/i }));
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_cb_ui',
        expect.objectContaining({
          callStatus: 'callback',
          callbackAt: '2026-12-30T15:45',
        }),
      );
    });
  });

  it('displays SBU target/achievement tables, customizable SBU targets, MyICON+ combo chart, and SBU sampling preview', async () => {
    const defaultCfg = buildDefaultSbuTargetConfig();
    const makeRows = (mode: 'aktivasi' | 'gangguan' | 'combined') =>
      CX_MANDATORY_SBU_SEEDS.map((s) => {
        const sampling = mode === 'combined' ? s.targetSampling * 2 : s.targetSampling;
        const call = s.sbu === 'Bali dan Nusa Tenggara' ? (mode === 'combined' ? 24 : mode === 'aktivasi' ? 14 : 10) : 0;
        const succ = s.sbu === 'Bali dan Nusa Tenggara' ? (mode === 'combined' ? 9 : mode === 'aktivasi' ? 8 : 1) : 0;
        return {
          sbu: s.sbu,
          hcCount: s.hcCount,
          hcPct: Math.round((s.hcCount / 522741) * 100),
          targetSampling: sampling,
          pencapaianCall: call,
          targetSuccessCall: s.targetSuccessCall,
          pencapaianSuccessCall: succ,
          successCallPct: call > 0 ? Math.round((succ / call) * 100) : 0,
        };
      });

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxGetDashboard').mockResolvedValue({
      summary: {
        totalUploaded: 400,
        totalEligible: 400,
        totalEliminated: 0,
        totalUnassigned: 0,
        totalDistributed: 400,
        pendingCount: 376,
        callbackCount: 0,
        completedCount: 24,
        disconnectedCount: 0,
        sesuaiCount: 9,
        tidakSesuaiCount: 0,
        keluhanStats: { total: 10, completed: 1, sesuai: 1, tidakSesuai: 0 },
        newActivationStats: { total: 14, completed: 8, sesuai: 8, tidakSesuai: 0 },
        agents: [],
        sbuTargets: defaultCfg,
        sbuReport: {
          combined: {
            targetHarian: 400,
            targetSuccessCall: 27,
            totalHc: 522741,
            rows: makeRows('combined'),
            totals: {
              hcCount: 522741,
              hcPct: 100,
              targetSampling: 400,
              pencapaianCall: 24,
              targetSuccessCall: 27,
              pencapaianSuccessCall: 9,
              successCallPct: 38,
            },
          },
          aktivasi: {
            targetHarian: 200,
            targetSuccessCall: 27,
            totalHc: 522741,
            rows: makeRows('aktivasi'),
            totals: {
              hcCount: 522741,
              hcPct: 100,
              targetSampling: 200,
              pencapaianCall: 14,
              targetSuccessCall: 27,
              pencapaianSuccessCall: 8,
              successCallPct: 57,
            },
          },
          gangguan: {
            targetHarian: 200,
            targetSuccessCall: 27,
            totalHc: 522741,
            rows: makeRows('gangguan'),
            totals: {
              hcCount: 522741,
              hcPct: 100,
              targetSampling: 200,
              pencapaianCall: 10,
              targetSuccessCall: 27,
              pencapaianSuccessCall: 1,
              successCallPct: 10,
            },
          },
        },
        myIconTrend: {
          baselineConnected: 0,
          totalCallConnected: 24,
          totalNewConnected: 6,
          totalSatisfied: 18,
          totalUnsatisfied: 2,
          currentAccumulation: 6,
          points: [
            { dateKey: '2026-12-23', label: '23/12/2026', dailyConnected: 10, dailyMyIconAdded: 1, cumulativeConnected: 1, myIconSatisfied: 8, myIconUnsatisfied: 1 },
            { dateKey: '2026-12-24', label: '24/12/2026', dailyConnected: 9, dailyMyIconAdded: 4, cumulativeConnected: 5, myIconSatisfied: 6, myIconUnsatisfied: 0 },
            { dateKey: '2026-12-27', label: '27/12/2026', dailyConnected: 5, dailyMyIconAdded: 1, cumulativeConnected: 6, myIconSatisfied: 4, myIconUnsatisfied: 1 },
          ],
        },
      },
    });
    const updateTargetsSpy = vi
      .spyOn(apiClient, 'cxUpdateSbuTargets')
      .mockResolvedValue({ config: { ...defaultCfg, myIconBaselineConnected: 2250 } });

    const dashView = renderAgentAt('/', teamLeaderUser);

    await waitFor(() => {
      expect(
        screen.getByText(/Rekap Target & Pencapaian SBU — AKTIVASI & GANGGUAN/i),
      ).toBeInTheDocument();
      expect(screen.getByText('Target Sampling: 400')).toBeInTheDocument();
      expect(screen.getByText('Target Success Call: 27')).toBeInTheDocument();
      expect(screen.getByText('Total HC: 522.741')).toBeInTheDocument();
      expect(screen.getAllByText('38%').length).toBeGreaterThan(0);
      expect(
        screen.getByRole('img', {
          name: /Grafik kombinasi harian dan akumulasi akun MyICON\+ terhubung/i,
        }),
      ).toBeInTheDocument();
      expect(screen.getByText('Jumlah Akun Pelanggan Terhubung')).toBeInTheDocument();
      expect(screen.getByText('Akumulasi Akun Pelanggan Terhubung')).toBeInTheDocument();
      expect(screen.getByText(/Total call terhubung:/i)).toBeInTheDocument();
      expect(screen.getByText(/Terhubung MyICON\+ \(form\):/i)).toBeInTheDocument();
      expect(
        screen.getByRole('img', {
          name: /Grafik batang berkelompok pelanggan terhubung, puas, dan tidak puas MyICON\+/i,
        }),
      ).toBeInTheDocument();
      expect(screen.getByText('Jumlah pelanggan yang terhubung')).toBeInTheDocument();
      expect(screen.getByText('Puas Menggunakan MyIcon+')).toBeInTheDocument();
      expect(screen.getByText('Tidak Puas Menggunakan MyIcon+')).toBeInTheDocument();
    });

    // Switch across Aktivasi & Gangguan SBU tabs cleanly
    fireEvent.click(screen.getByRole('button', { name: /^Aktivasi$/i }));
    expect(screen.getByText(/Rekap Target & Pencapaian SBU — AKTIVASI$/i)).toBeInTheDocument();
    expect(screen.getByText('Target Sampling: 200')).toBeInTheDocument();
    expect(screen.getAllByText('57%').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /^Gangguan$/i }));
    expect(screen.getByText(/Rekap Target & Pencapaian SBU — GANGGUAN$/i)).toBeInTheDocument();
    expect(screen.getAllByText('10%').length).toBeGreaterThan(0);

    // Customize SBU Targets & Baseline MyICON+
    fireEvent.click(screen.getByRole('button', { name: /Atur Target SBU/i }));
    const targetDialog = await screen.findByRole('dialog', {
      name: /Atur Target SBU dan Akumulasi MyICON\+/i,
    });
    fireEvent.change(
      within(targetDialog).getByLabelText(/Akumulasi Awal Akun Pelanggan Terhubung MyICON\+/i),
      { target: { value: '2250' } },
    );
    fireEvent.click(within(targetDialog).getByRole('button', { name: /Simpan Target SBU/i }));
    await waitFor(() => {
      expect(updateTargetsSpy).toHaveBeenCalledWith(
        expect.objectContaining({ myIconBaselineConnected: 2250 }),
      );
    });
    dashView.unmount();

    // Test Upload & Eliminasi SBU sampling breakdown, preview filtering & re-random
    vi.spyOn(apiClient, 'cxListPresets').mockResolvedValue({ presets: [] });
    const previewSamplingSpy = vi.spyOn(apiClient, 'cxPreviewUpload').mockResolvedValue({
      fileName: 'InstallationList.xls + ListTicketingRetail.xls',
      sheetNames: ['Sheet1', 'Sheet1'],
      activeSheetName: 'Combined (2 Files)',
      columns: [
        { key: 'col_0', label: 'Sumber Data', rawLabel: 'Sumber Data', index: 0, isUnnamed: false },
        { key: 'col_1', label: 'No Tiket / Permohonan', rawLabel: 'No Tiket / Permohonan', index: 1, isUnnamed: false },
        { key: 'col_8', label: 'SBU', rawLabel: 'SBU', index: 8, isUnnamed: false },
      ],
      suggestedMapping: { ticketNoKey: 'col_1' },
      suggestedEliminationConfig: {
        dedupeByKeys: [],
        requiredNonEmptyKeys: [],
        filterMode: 'eliminate_matching',
        filterRules: [],
        samplingConfig: {
          enabled: true,
          sbuColumnKey: 'col_8',
          seed: 'seed_initial',
          aktivasiTargets: Object.fromEntries(
            CX_MANDATORY_SBU_SEEDS.map((s) => [s.sbu, s.targetSampling]),
          ),
          gangguanTargets: Object.fromEntries(
            CX_MANDATORY_SBU_SEEDS.map((s) => [s.sbu, s.targetSampling]),
          ),
        },
      },
      suggestedEliminationSummary: { totalRows: 750, eligibleCount: 400, eliminatedCount: 350 },
      samplingSummary: {
        enabled: true,
        sbuColumnKey: 'col_8',
        sbuColumnLabel: 'SBU',
        rows: CX_MANDATORY_SBU_SEEDS.map((s) => ({
          sbu: s.sbu,
          gangguanAvailable: 35,
          gangguanTarget: s.targetSampling,
          gangguanSelected: s.targetSampling,
          aktivasiAvailable: 40,
          aktivasiTarget: s.targetSampling,
          aktivasiSelected: s.targetSampling,
          totalAvailable: 75,
          totalTarget: s.targetSampling * 2,
          totalSelected: s.targetSampling * 2,
        })),
        totals: {
          gangguanAvailable: 350,
          gangguanTarget: 200,
          gangguanSelected: 200,
          aktivasiAvailable: 400,
          aktivasiTarget: 200,
          aktivasiSelected: 200,
          totalAvailable: 750,
          totalTarget: 400,
          totalSelected: 400,
        },
      },
      totalRows: 750,
      previewRows: [
        {
          rowNumber: 1,
          cells: {
            col_0: 'List Ticketing Retail',
            col_1: 'RPH-BALI-01',
            col_8: 'BALI & NUSA TENGGARA',
          },
        },
        {
          rowNumber: 2,
          cells: {
            col_0: 'Installation List',
            col_1: 'A-JKT-01',
            col_8: 'JAKARTA & BANTEN',
          },
        },
      ],
      uniqueValues: {},
    });

    renderAgentAt('/upload', teamLeaderUser);
    const f1 = new File(['a'], 'ListTicketingRetail.xls', { type: 'application/vnd.ms-excel' });
    fireEvent.change(screen.getByLabelText(/Pilih File #1/i), { target: { files: [f1] } });

    await waitFor(() => {
      expect(screen.getByText(/Filter Sampling per SBU/i)).toBeInTheDocument();
      expect(screen.getByText('Total Sampel: 400 / 400')).toBeInTheDocument();
      expect(screen.getByText('RPH-BALI-01')).toBeInTheDocument();
      expect(screen.getByText('A-JKT-01')).toBeInTheDocument();
    });

    // Filter preview by Aktivasi -> only A-JKT-01 remains visible
    fireEvent.click(screen.getByRole('button', { name: /^Aktivasi \(200\)$/i }));
    expect(screen.queryByText('RPH-BALI-01')).not.toBeInTheDocument();
    expect(screen.getByText('A-JKT-01')).toBeInTheDocument();

    // Expand SBU quota detail & reroll sample
    fireEvent.click(screen.getByRole('button', { name: /Rincian & Target SBU/i }));
    expect(screen.getByLabelText(/Kuota sampling Gangguan Jakarta dan Banten/i)).toHaveValue(25);

    fireEvent.click(screen.getByRole('button', { name: /Acak Ulang Sampel/i }));
    await waitFor(() => {
      expect(previewSamplingSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('supports single-row and multi-select bulk ticket deletion in Bucket Saya with compact actions', async () => {
    const readyAgent: AuthUser = {
      ...agentUser,
      isOnDuty: true,
    };

    let currentTickets: CxTicketRecord[] = [
      { ...sampleTicket, id: 'cxt_del_1', ticketNo: 'TKT-DEL-101', cells: { ...sampleTicket.cells, col_0: 'TKT-DEL-101' } },
      { ...sampleTicket, id: 'cxt_del_2', rowNumber: 2, ticketNo: 'TKT-DEL-102', cells: { ...sampleTicket.cells, col_0: 'TKT-DEL-102' } },
      { ...sampleTicket, id: 'cxt_del_3', rowNumber: 3, ticketNo: 'TKT-DEL-103', cells: { ...sampleTicket.cells, col_0: 'TKT-DEL-103' } },
    ];

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockImplementation(async () => ({
      items: currentTickets,
      totalItems: currentTickets.length,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      statusCounts: {
        pending: currentTickets.length,
        callback: 0,
        completed: 0,
        disconnected: 0,
      },
    }));

    const deleteSingleSpy = vi
      .spyOn(apiClient, 'cxDeleteTicket')
      .mockImplementation(async (ticketId) => {
        currentTickets = currentTickets.filter((t) => t.id !== ticketId);
        return { deletedCount: 1, deletedIds: [ticketId] };
      });
    const deleteBulkSpy = vi
      .spyOn(apiClient, 'cxBulkDeleteTickets')
      .mockImplementation(async (ticketIds) => {
        currentTickets = currentTickets.filter((t) => !ticketIds.includes(t.id));
        return { deletedCount: ticketIds.length, deletedIds: ticketIds };
      });

    renderAgentAt('/bucket', readyAgent);

    const table = await screen.findByRole('table');
    expect(within(table).getByText('TKT-DEL-101')).toBeInTheDocument();
    expect(within(table).getAllByRole('button', { name: /^Call Terhubung$/i })).toHaveLength(3);

    // 1. Single delete via compact icon button without triggering detail modal
    fireEvent.click(within(table).getByRole('button', { name: 'Hapus tiket TKT-DEL-101' }));
    const singleDialog = await screen.findByRole('dialog');
    expect(within(singleDialog).getByText(/Hapus Tiket dari Bucket\?/i)).toBeInTheDocument();
    expect(screen.queryByText(/Informasi Dasar Tiket/i)).not.toBeInTheDocument();

    fireEvent.click(within(singleDialog).getByRole('button', { name: /^Hapus$/i }));
    await waitFor(() => {
      expect(deleteSingleSpy).toHaveBeenCalledWith('cxt_del_1');
    });
    await waitFor(() => {
      expect(within(screen.getByRole('table')).queryByText('TKT-DEL-101')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('1 tiket dihapus dari bucket')).toBeInTheDocument();

    // 2. Select all remaining tickets on page via checkbox -> contextual bulk toolbar
    const masterCheckbox = within(screen.getByRole('table')).getByRole('checkbox', {
      name: /Pilih semua tiket di halaman ini/i,
    });
    fireEvent.click(masterCheckbox);
    expect(screen.getByText('2 tiket dipilih')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Hapus Terpilih \(2\)/i }));
    const bulkDialog = await screen.findByRole('dialog');
    expect(within(bulkDialog).getByText(/Hapus 2 Tiket\?/i)).toBeInTheDocument();
    fireEvent.click(within(bulkDialog).getByRole('button', { name: /^Hapus$/i }));

    await waitFor(() => {
      expect(deleteBulkSpy).toHaveBeenCalledWith(['cxt_del_2', 'cxt_del_3']);
    });
    expect(await screen.findByText('2 tiket dihapus dari bucket')).toBeInTheDocument();
  });

  it('surfaces automatic redundancy elimination count in Distribution toast', async () => {
    const adminUser: AuthUser = {
      id: 'usr_admin_dist',
      name: 'Admin CX',
      username: 'admin',
      role: 'admin',
      subRole: null,
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    };
    const poolBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_dist_pool',
      totalRows: 5,
      eligibleCount: 5,
      eliminatedCount: 0,
      distributedCount: 0,
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [poolBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({
      agents: [
        {
          id: 'usr_agent_1',
          name: 'Rina CX',
          username: 'rina.cx',
          subRole: 'Agent Customer Experience',
          isOnDuty: true,
          pendingCount: 0,
          callbackCount: 0,
          completedCount: 0,
          disconnectedCount: 0,
          sesuaiCount: 0,
          tidakSesuaiCount: 0,
          totalAssignedCount: 0,
        },
      ],
    });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [],
      totalItems: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    const distSpy = vi.spyOn(apiClient, 'cxDistributeBatch').mockResolvedValue({
      batch: { ...poolBatch, eligibleCount: 3, eliminatedCount: 2, distributedCount: 3 },
      assignedCount: 3,
      remainingUnassignedCount: 0,
      autoEliminatedCount: 2,
      breakdown: [{ agentId: 'usr_agent_1', agentName: 'Rina CX', count: 3 }],
    });

    renderAgentAt('/agent/distribution', adminUser);

    const distBtn = await screen.findByRole('button', { name: /Distribusikan \(5\)/i });
    fireEvent.click(distBtn);

    await waitFor(() => {
      expect(distSpy).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByText(/2 tiket duplikat\/sudah dikerjakan otomatis tereliminasi/i),
    ).toBeInTheDocument();
  });

  it('auto-opens flexible Off-Duty report modal on End Shift with editable template, presets, and Excel export', async () => {
    const readyAgent: AuthUser = {
      ...agentUser,
      isOnDuty: true,
    };

    const mockReport = {
      reportDate: '2026-12-27',
      reportDateLabel: '27 Desember 2026',
      trendStartDate: '2026-12-21',
      trendEndDate: '2026-12-27',
      scope: 'team' as const,
      agentId: null,
      agentName: null,
      batchId: null,
      existingSurvey: {
        aktivasiSuccess: 20,
        aktivasiRespondensi: 61,
        gangguanSuccess: 16,
        gangguanRespondensi: 118,
        totalSuccess: 36,
        totalRespondensi: 179,
      },
      officerCount: 2,
      officerNames: ['Rina CX', 'Budi CX'],
      dailyPoints: [
        { dateKey: '2026-12-21', label: '21/12/2026', myIconLinkedCount: 0, connectedCallCount: 157, myIconUserCount: 30, myIconSatisfiedCount: 16, myIconUnsatisfiedCount: 0 },
        { dateKey: '2026-12-27', label: '27/12/2026', myIconLinkedCount: 1, connectedCallCount: 147, myIconUserCount: 32, myIconSatisfiedCount: 23, myIconUnsatisfiedCount: 0 },
      ],
      templateConfig: {
        teamLabel: 'Tim Customer Experience CC ICONNET',
        includeExistingSurvey: true,
        includeVoipSurvey: true,
        includeMyIconLinkage: true,
        includeMyIconSatisfaction: true,
        includeVoipDailySatisfaction: true,
        includeNotes: true,
        trendDays: 7,
        myIconContactedSource: 'connected_calls' as const,
        voipSinceDateLabel: '13 November 2024',
        voipCumulativeSuccess: 0,
        voipCumulativeTotal: 0,
        defaultNotes: [],
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({ agents: [] });
    vi.spyOn(apiClient, 'cxGetDashboard').mockResolvedValue({
      summary: {
        totalUploaded: 200,
        totalEligible: 179,
        totalEliminated: 21,
        totalUnassigned: 0,
        totalDistributed: 179,
        pendingCount: 0,
        callbackCount: 10,
        completedCount: 169,
        disconnectedCount: 0,
        sesuaiCount: 150,
        tidakSesuaiCount: 19,
        keluhanStats: { total: 118, completed: 108, sesuai: 95, tidakSesuai: 13 },
        newActivationStats: { total: 61, completed: 61, sesuai: 55, tidakSesuai: 6 },
        agents: [],
      },
    });
    const toggleDutySpy = vi
      .spyOn(apiClient, 'cxToggleDuty')
      .mockResolvedValue({ user: { ...readyAgent, isOnDuty: false } });
    const reportSpy = vi
      .spyOn(apiClient, 'cxGetShiftReport')
      .mockResolvedValue({ report: mockReport });
    const exportSpy = vi
      .spyOn(apiClient, 'cxExportShiftReport')
      .mockResolvedValue(new Blob(['xlsx-data'], { type: 'application/octet-stream' }));

    renderAgentAt('/', readyAgent);

    // Click Ready Akun button in header -> transitions Off-Duty & auto-opens Laporan Off-Duty modal
    const dutyBtn = await screen.findByRole('button', { name: /^Ready Akun$/i });
    fireEvent.click(dutyBtn);

    await waitFor(() => {
      expect(toggleDutySpy).toHaveBeenCalledWith(false);
    });

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Template Export Laporan Off-Duty CX/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/End Shift • Siap Laporan/i)).toBeInTheDocument();

    const previewBox = (await within(dialog).findByLabelText(
      /Pratinjau teks laporan Off-Duty/i,
    )) as HTMLTextAreaElement;
    await waitFor(() => {
      expect(reportSpy).toHaveBeenCalled();
      expect(previewBox.value).toContain('Success Call Aktivasi 20 dari 61 respondensi.');
      expect(previewBox.value).toContain('Success Call Gangguan 16 dari 118 Respondensi.');
      expect(previewBox.value).toContain('27 Desember 2026. Tim CX terdapat 2 Customer Service Officer.');
    });

    // Click quick preset note & hide VoIP summary section flexibly
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: /\+ Pencapaian tidak maksimal karena adanya perbantuan inbound/i,
      }),
    );
    fireEvent.click(within(dialog).getByLabelText(/Ringkasan Survei VoIP/i));

    expect(previewBox.value).toContain('Note : Pencapaian tidak maksimal karena adanya perbantuan inbound');
    expect(previewBox.value).not.toContain('Total Success Call VoIP sejak');

    // Manual edit + Reset to generated text
    fireEvent.change(previewBox, { target: { value: 'Teks custom manual' } });
    expect(previewBox.value).toBe('Teks custom manual');
    fireEvent.click(within(dialog).getByRole('button', { name: /Reset ke Data Otomatis/i }));
    expect(previewBox.value).toContain('Success Call Aktivasi 20 dari 61 respondensi.');

    // Export Excel uses updated notes and section settings
    fireEvent.click(within(dialog).getByRole('button', { name: /Export \.xlsx/i }));
    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          officerCount: 2,
          notes: ['Pencapaian tidak maksimal karena adanya perbantuan inbound'],
          voip: expect.objectContaining({ enabled: false }),
        }),
      );
    });
  });

  it('allows Team Leader CX to save default Off-Duty report template configuration from Dashboard', async () => {
    const tlUser: AuthUser = {
      id: 'usr_tl_rpt',
      name: 'Andi TL CX',
      username: 'tl_cx',
      role: 'team_leader',
      subRole: 'Team Leader Customer Experience',
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({ agents: [] });
    vi.spyOn(apiClient, 'cxGetDashboard').mockResolvedValue({
      summary: {
        totalUploaded: 0,
        totalEligible: 0,
        totalEliminated: 0,
        totalUnassigned: 0,
        totalDistributed: 0,
        pendingCount: 0,
        callbackCount: 0,
        completedCount: 0,
        disconnectedCount: 0,
        sesuaiCount: 0,
        tidakSesuaiCount: 0,
        keluhanStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        newActivationStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        agents: [],
      },
    });
    vi.spyOn(apiClient, 'cxGetShiftReport').mockResolvedValue({
      report: {
        reportDate: '2026-12-27',
        reportDateLabel: '27 Desember 2026',
        trendStartDate: '2026-12-21',
        trendEndDate: '2026-12-27',
        scope: 'team',
        agentId: null,
        agentName: null,
        batchId: null,
        existingSurvey: {
          aktivasiSuccess: 0,
          aktivasiRespondensi: 0,
          gangguanSuccess: 0,
          gangguanRespondensi: 0,
          totalSuccess: 0,
          totalRespondensi: 0,
        },
        officerCount: 0,
        officerNames: [],
        dailyPoints: [{ dateKey: '2026-12-27', label: '27/12/2026', myIconLinkedCount: 0, connectedCallCount: 0, myIconUserCount: 0, myIconSatisfiedCount: 0, myIconUnsatisfiedCount: 0 }],
        templateConfig: {
          teamLabel: 'Tim Customer Experience CC ICONNET',
          includeExistingSurvey: true,
          includeVoipSurvey: true,
          includeMyIconLinkage: true,
          includeMyIconSatisfaction: true,
          includeVoipDailySatisfaction: true,
          includeNotes: true,
          trendDays: 7,
          myIconContactedSource: 'connected_calls',
          voipSinceDateLabel: '13 November 2024',
          voipCumulativeSuccess: 0,
          voipCumulativeTotal: 0,
          defaultNotes: [],
        },
      },
    });
    const saveTemplateSpy = vi
      .spyOn(apiClient, 'cxUpdateReportTemplate')
      .mockImplementation(async (cfg) => ({ config: { ...cfg, updatedAt: now } }));

    renderAgentAt('/', tlUser);

    const openBtn = await screen.findByRole('button', { name: /Laporan Off-Duty/i });
    fireEvent.click(openBtn);

    const dialog = await screen.findByRole('dialog');
    const teamInput = (await within(dialog).findByLabelText(/Nama Tim/i)) as HTMLInputElement;
    fireEvent.change(teamInput, { target: { value: 'Tim CX CC SMG' } });

    fireEvent.click(
      within(dialog).getByRole('button', {
        name: /Simpan Pengaturan Sebagai Default Tim/i,
      }),
    );

    await waitFor(() => {
      expect(saveTemplateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          teamLabel: 'Tim CX CC SMG',
        }),
      );
    });
  });

  it('keeps wizard on sec_27 / sec_15 and stays on /bucket when selecting "Tidak perlu tindak lanjut NS" on Gangguan & Aktivasi', async () => {
    const readyAgent: AuthUser = { ...agentUser, isOnDuty: true };
    const nsBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_ns_1',
      columns: [
        ...sampleBatch.columns,
        { key: 'col_8', label: 'Nama SBU', rawLabel: 'Nama SBU', index: 8, isUnnamed: false },
      ],
    };
    const gangTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_ns_gang',
      batchId: 'cxb_ns_1',
      ticketNo: 'TKT-NS-1',
      customerName: 'Ibu Ningsih',
      sourceCategory: 'Keluhan',
      serviceType: 'keluhan',
      cells: {
        col_0: 'List Ticketing Retail',
        col_1: 'TKT-NS-1',
        col_2: 'PEL-NS-1',
        col_3: 'Keluhan',
        col_8: 'Jawa Tengah',
      },
    };
    const aktTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_ns_akt',
      batchId: 'cxb_ns_1',
      ticketNo: 'PRM-NS-2',
      customerName: 'Bapak Joko',
      sourceCategory: 'New Activation',
      serviceType: 'new_activation',
      cells: {
        col_0: 'Installation List',
        col_1: 'PRM-NS-2',
        col_2: 'PEL-NS-2',
        col_3: 'New Activation',
        col_8: 'Jawa Timur',
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [nsBatch] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [gangTicket, aktTicket],
      totalItems: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      statusCounts: { pending: 2, callback: 0, completed: 0, disconnected: 0 },
    });
    const submitSpy = vi.spyOn(apiClient, 'cxSubmitTicketForm').mockImplementation(async (id, p) => ({
      ticket: {
        ...(id === gangTicket.id ? gangTicket : aktTicket),
        callStatus: p.callStatus ?? 'completed',
        callOutcome: p.callOutcome,
        conformityStatus: p.conformityStatus,
        formAnswers: p.formAnswers,
        formSubmittedAt: now,
        formUpdatedAt: now,
      },
    }));

    renderAgentAt('/bucket', readyAgent);

    // 1. Gangguan Disconnected -> reaches sec_27 Keterangan & Tindak Lanjut NS -> click "Tidak perlu tindak lanjut NS"
    const tktMatches1 = await screen.findAllByText('TKT-NS-1');
    const row1 = tktMatches1.find((el) => el.closest('tr'))!.closest('tr')!;
    fireEvent.click(within(row1).getByRole('button', { name: /Tidak Terhubung/i }));
    const dialog1 = await screen.findByRole('dialog');
    fireEvent.click(within(dialog1).getByLabelText('Tidak lengkap'));
    fireEvent.click(within(dialog1).getByRole('button', { name: /Lanjut/i }));
    expect(await within(dialog1).findByText(/Bagian 27: KETERANGAN/i)).toBeInTheDocument();

    fireEvent.change(within(dialog1).getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Tidak diangkat setelah 2x percobaan' },
    });
    const nsNoBtn1 = within(dialog1).getByRole('checkbox', { name: /Tidak perlu tindak lanjut NS/i });
    fireEvent.click(nsNoBtn1);

    // Verify modal stays open on sec_27 (NOT thrown back to slide 1 or Dashboard CX)
    expect(within(dialog1).getByText(/Bagian 27: KETERANGAN/i)).toBeInTheDocument();
    expect(nsNoBtn1).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('heading', { name: /Bucket Saya/i })).toBeInTheDocument();

    fireEvent.click(within(dialog1).getByRole('button', { name: /Simpan Form Konfirmasi/i }));
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_ns_gang',
        expect.objectContaining({
          formAnswers: expect.objectContaining({
            tindakLanjutNs: ['Tidak perlu tindak lanjut NS'],
          }),
        }),
      );
    });
    // Still in Bucket Saya, NOT thrown to Dashboard CX
    expect(screen.getByRole('heading', { name: /Bucket Saya/i })).toBeInTheDocument();

    // 2. Aktivasi Connected via sec_11 ("Tidak") -> sec_14 -> sec_15 Keterangan & Tindak Lanjut NS
    const tktMatches2 = await screen.findAllByText('PRM-NS-2');
    const row2 = tktMatches2.find((el) => el.closest('tr'))!.closest('tr')!;
    fireEvent.click(within(row2).getByRole('button', { name: /Call Terhubung/i }));
    const dialog2 = await screen.findByRole('dialog');
    fireEvent.click(within(dialog2).getByLabelText('Benar'));
    fireEvent.click(within(dialog2).getByRole('button', { name: /Lanjut/i }));
    fireEvent.click(within(dialog2).getByLabelText('Bersedia'));
    fireEvent.click(within(dialog2).getByRole('button', { name: /Lanjut/i }));
    fireEvent.click(within(dialog2).getByLabelText('Bisa namun kendala'));
    fireEvent.click(within(dialog2).getByRole('button', { name: /Lanjut/i }));
    fireEvent.click(within(dialog2).getByLabelText('Tidak'));
    fireEvent.click(within(dialog2).getByRole('button', { name: /Lanjut/i }));
    fireEvent.click(within(dialog2).getByLabelText('Tidak lengkap'));
    fireEvent.click(within(dialog2).getByRole('button', { name: /Lanjut/i }));

    expect(
      await within(dialog2).findByText(/Bagian 15: Keterangan & Tindak Lanjut NS/i),
    ).toBeInTheDocument();
    fireEvent.change(within(dialog2).getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Kendala aktivasi dicatat untuk tim lapangan' },
    });
    const nsNoBtn2 = within(dialog2).getByRole('checkbox', { name: /Tidak perlu tindak lanjut NS/i });
    fireEvent.click(nsNoBtn2);
    expect(
      within(dialog2).getByText(/Bagian 15: Keterangan & Tindak Lanjut NS/i),
    ).toBeInTheDocument();
    expect(nsNoBtn2).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(within(dialog2).getByRole('button', { name: /Simpan Form Konfirmasi/i }));
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'cxt_ns_akt',
        expect.objectContaining({
          formAnswers: expect.objectContaining({
            tindakLanjutNs: ['Tidak perlu tindak lanjut NS'],
          }),
        }),
      );
    });
    expect(screen.getByRole('heading', { name: /Bucket Saya/i })).toBeInTheDocument();
  });

  it('adds "Call Ratting Myicon+ dan Voip" shortcut below Hasil Pengisian for Agent CX, enforces Ready gate, submits formmycon flow, and shows TL separate answers menu + Dashboard charts', async () => {
    const offDutyAgent: AuthUser = { ...agentUser, isOnDuty: false };
    const readyAgent: AuthUser = { ...agentUser, isOnDuty: true };
    const tlUser: AuthUser = {
      id: 'usr_tl_1',
      name: 'Budi TL CX',
      username: 'tl_cx',
      role: 'team_leader',
      subRole: 'Team Leader Customer Experience',
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    };

    const createdSurvey = {
      id: 'cxmv_1',
      agentUserId: readyAgent.id,
      agentName: readyAgent.name,
      customerName: 'Ibu Ratna MyICON',
      customerPhone: '08137778889',
      idPelanggan: 'PEL-MY-100',
      idPermohonan: 'PRM-MY-100',
      sbu: 'Jawa Tengah',
      callStatus: 'completed' as const,
      callOutcome: 'tersambung' as const,
      myIconSatisfaction: 'puas' as const,
      usedVoip: 'ya' as const,
      voipSatisfaction: 'puas' as const,
      statusKelengkapan: 'Lengkap' as const,
      agentNotes: 'Pelanggan puas VoIP jernih',
      callbackAt: null,
      formAnswers: {
        formVersion: 'myicon_voip_v1' as const,
        kepuasanMyIcon: 'Puas' as const,
        puasKualitasSuaraVoip: 'Ya' as const,
        statusKelengkapan: 'Lengkap' as const,
        tindakLanjutAdvanceSolver: ['Tidak perlu tindak lanjut Advance Solver'],
      },
      formSubmittedAt: now,
      formUpdatedAt: now,
      formUpdatedByUserId: readyAgent.id,
      createdAt: now,
      updatedAt: now,
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({ agents: [] });
    vi.spyOn(apiClient, 'cxGetDashboard').mockResolvedValue({
      summary: {
        totalUploaded: 0,
        totalEligible: 0,
        totalEliminated: 0,
        totalUnassigned: 0,
        totalDistributed: 0,
        pendingCount: 0,
        callbackCount: 0,
        completedCount: 0,
        disconnectedCount: 0,
        sesuaiCount: 0,
        tidakSesuaiCount: 0,
        keluhanStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        newActivationStats: { total: 0, completed: 0, sesuai: 0, tidakSesuai: 0 },
        agents: [],
        myIconTrend: {
          baselineConnected: 0,
          totalNewConnected: 0,
          totalCallConnected: 1,
          totalSatisfied: 1,
          totalUnsatisfied: 0,
          voipTotalRespondensi: 1,
          voipSatisfiedTotal: 1,
          voipUnsatisfiedTotal: 0,
          ratingSurveyTotal: 1,
          currentAccumulation: 0,
          points: [
            {
              dateKey: '2027-01-01',
              label: '01/01/2027',
              dailyConnected: 1,
              dailyMyIconAdded: 0,
              cumulativeConnected: 0,
              myIconSatisfied: 1,
              myIconUnsatisfied: 0,
              voipSatisfied: 1,
              voipUnsatisfied: 0,
              ratingSurveyConnected: 1,
            },
          ],
        },
      },
    });
    vi.spyOn(apiClient, 'cxListMyIconVoipSurveys').mockResolvedValue({
      items: [createdSurvey],
      totalItems: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      stats: {
        total: 1,
        completed: 1,
        callback: 0,
        disconnected: 0,
        connected: 1,
        puasMyIcon: 1,
        tidakPuasMyIcon: 0,
        voipUsed: 1,
        voipPuas: 1,
        voipTidakPuas: 0,
      },
    });
    const createSurveySpy = vi
      .spyOn(apiClient, 'cxCreateMyIconVoipSurvey')
      .mockResolvedValue({ survey: createdSurvey });

    // 1. Off-duty Agent sees shortcut right below Hasil Pengisian & hits Ready gate on /rating-myicon
    const firstRender = renderAgentAt('/rating-myicon', offDutyAgent);
    const desktopNav = screen.getByRole('complementary', {
      name: /Navigasi Customer Experience/i,
    });
    const navLinks = within(desktopNav).getAllByRole('link');
    expect(navLinks.map((a) => a.textContent?.trim())).toEqual([
      'Dashboard CX',
      'Bucket Saya',
      'Hasil Pengisian',
      'Call Ratting Myicon+ dan Voip',
    ]);
    expect(screen.getByText(/Akun Anda Belum Ready \(Belum On-Duty\)/i)).toBeInTheDocument();
    firstRender.unmount();

    // 2. Ready Agent opens Call Ratting Myicon+ dan Voip directly (no upload required) and completes formmycon popup
    const agentRender = renderAgentAt('/rating-myicon', readyAgent);
    const openCallBtn = await screen.findByRole('button', { name: /\+ Call Terhubung/i });
    fireEvent.click(openCallBtn);

    const dialog = await screen.findByRole('dialog');
    // Backdrop barrier check: clicking backdrop does NOT close dialog
    fireEvent.click(screen.getByTestId('mv-form-backdrop'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/Nama Pelanggan \*/i), {
      target: { value: 'Ibu Ratna MyICON' },
    });
    fireEvent.change(within(dialog).getByLabelText(/No telepon \*/i), {
      target: { value: '08137778889' },
    });
    fireEvent.change(within(dialog).getByLabelText(/ID Pelanggan \*/i), {
      target: { value: 'PEL-MY-100' },
    });
    fireEvent.change(within(dialog).getByLabelText(/ID Permohonan \*/i), {
      target: { value: 'PRM-MY-100' },
    });
    fireEvent.change(within(dialog).getByLabelText(/SBU \*/i), {
      target: { value: 'Jawa Tengah' },
    });

    // Greeting -> Benar
    fireEvent.click(within(dialog).getByLabelText('Benar'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // Kesediaan -> Bersedia
    fireEvent.click(within(dialog).getByLabelText('Bersedia'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // Kepuasan MyICON+ -> Puas
    fireEvent.click(within(dialog).getByLabelText('Puas'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // Puas terhadap MyICON+: Android + Call Center (VoIP)
    fireEvent.click(within(dialog).getByLabelText('Android'));
    fireEvent.click(within(dialog).getByLabelText('Call Center (VoIP)'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // Pernah Gunakan VoIP -> Ya
    fireEvent.click(within(dialog).getByLabelText('Ya'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // VoIP / Call Center -> Setiap Hari + Ya
    fireEvent.click(within(dialog).getByLabelText('Setiap Hari'));
    fireEvent.click(within(dialog).getByLabelText('Ya'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // Hemat Biaya VoIP -> Ya
    fireEvent.click(within(dialog).getByLabelText('Ya'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // Kendala VoIP -> Tidak
    fireEvent.click(within(dialog).getByLabelText('Tidak'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // Saran VoIP
    fireEvent.change(within(dialog).getByLabelText(/fitur telepon digital atau Call Center/i), {
      target: { value: 'Suara sudah jernih' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // Closing -> Lanjut
    expect(within(dialog).getByText(/Naskah Closing/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // STATUS -> Lengkap
    fireEvent.click(within(dialog).getByLabelText('Lengkap'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Lanjut/i }));
    // KETERANGAN + Advance Solver -> Tidak perlu
    fireEvent.change(within(dialog).getByLabelText(/Masukkan keterangan tambahan/i), {
      target: { value: 'Pelanggan puas VoIP jernih' },
    });
    fireEvent.click(
      within(dialog).getByRole('checkbox', {
        name: /Tidak perlu tindak lanjut Advance Solver/i,
      }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: /Simpan Form Rating/i }));

    await waitFor(() => {
      expect(createSurveySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          customerName: 'Ibu Ratna MyICON',
          idPermohonan: 'PRM-MY-100',
          callOutcome: 'tersambung',
          callStatus: 'completed',
          formAnswers: expect.objectContaining({
            kepuasanMyIcon: 'Puas',
            puasKualitasSuaraVoip: 'Ya',
            tindakLanjutAdvanceSolver: ['Tidak perlu tindak lanjut Advance Solver'],
          }),
        }),
      );
    });
    agentRender.unmount();

    // 3. Team Leader CX sees separate "Rating MyICON+ & VoIP" answers menu & Dashboard CX reflects satisfaction counts
    renderAgentAt('/', tlUser);
    expect(await screen.findByText(/Rating MyICON\+ & VoIP:/i)).toBeInTheDocument();
    expect(screen.getByText(/Pengguna VoIP:/i)).toBeInTheDocument();

    const tlNav = screen.getByRole('complementary', {
      name: /Navigasi Customer Experience/i,
    });
    fireEvent.click(within(tlNav).getByRole('link', { name: /Rating MyICON\+ & VoIP/i }));
    expect(
      await screen.findByRole('heading', { name: /Jawaban Rating MyICON\+ & VoIP/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Ibu Ratna MyICON')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export Excel \(\.xlsx\)/i })).toBeInTheDocument();
  });

  it('displays updated Responder Salah question wordings for Gangguan and Aktivasi forms', async () => {
    const readyAgent: AuthUser = { ...agentUser, isOnDuty: true };
    const revBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_rev_q',
      columns: [
        ...sampleBatch.columns,
        { key: 'col_8', label: 'Nama SBU', rawLabel: 'Nama SBU', index: 8, isUnnamed: false },
      ],
    };
    const gangTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_rev_g',
      batchId: 'cxb_rev_q',
      ticketNo: 'TKT-REV-1',
      customerName: 'Ibu Hana',
      sourceCategory: 'Keluhan',
      serviceType: 'keluhan',
      cells: {
        col_0: 'List Ticketing Retail',
        col_1: 'TKT-REV-1',
        col_2: 'PEL-REV-1',
        col_3: 'Keluhan',
        col_8: 'Jawa Tengah',
      },
    };
    const aktTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_rev_a',
      batchId: 'cxb_rev_q',
      ticketNo: 'PRM-REV-2',
      customerName: 'Bapak Adi',
      sourceCategory: 'New Activation',
      serviceType: 'new_activation',
      cells: {
        col_0: 'Installation List',
        col_1: 'PRM-REV-2',
        col_2: 'PEL-REV-2',
        col_3: 'New Activation',
        col_8: 'Jawa Barat',
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [revBatch] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [gangTicket, aktTicket],
      totalItems: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      statusCounts: { pending: 2, callback: 0, completed: 0, disconnected: 0 },
    });

    renderAgentAt('/bucket', readyAgent);

    // 1. Gangguan -> Greeting Salah -> revised question text
    const gangRow = (await screen.findAllByText('TKT-REV-1')).find((el) => el.closest('tr'))!.closest('tr')!;
    fireEvent.click(within(gangRow).getByRole('button', { name: /Call Terhubung/i }));
    const gDialog = await screen.findByRole('dialog');
    fireEvent.click(within(gDialog).getByLabelText('Salah'));
    fireEvent.click(within(gDialog).getByRole('button', { name: /Lanjut/i }));
    expect(
      await within(gDialog).findByText(
        /Apakah Bapak\/Ibu mengetahui proses penanganan gangguan ICONNET di rumah sejak pelaporan dilakukan hingga selesai\? \*/i,
      ),
    ).toBeInTheDocument();
    fireEvent.click(within(gDialog).getByRole('button', { name: /Tutup/i }));

    // 2. Aktivasi -> Greeting Salah -> revised question text
    const aktRow = (await screen.findAllByText('PRM-REV-2')).find((el) => el.closest('tr'))!.closest('tr')!;
    fireEvent.click(within(aktRow).getByRole('button', { name: /Call Terhubung/i }));
    const aDialog = await screen.findByRole('dialog');
    fireEvent.click(within(aDialog).getByLabelText('Salah'));
    fireEvent.click(within(aDialog).getByRole('button', { name: /Lanjut/i }));
    expect(
      await within(aDialog).findByText(
        /Apakah Bapak\/Ibu mengetahui proses pemasangan ICONNET di rumah sejak pendaftaran hingga aktivasi\? \*/i,
      ),
    ).toBeInTheDocument();
  });

  it('hops from STATUS to KETERANGAN without auto-submitting back to Hasil Pengisian when Team Leader edits pre-filled Gangguan or Aktivasi tickets', async () => {
    const tlUser: AuthUser = {
      id: 'usr_tl_edit',
      name: 'SMG TEAM LEADER CX',
      username: 'tl_cx',
      role: 'team_leader',
      subRole: 'Team Leader Customer Experience',
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    };
    const editBatch: CxBatchRecord = {
      ...sampleBatch,
      id: 'cxb_edit_1',
      columns: [
        ...sampleBatch.columns,
        { key: 'col_8', label: 'Nama SBU', rawLabel: 'Nama SBU', index: 8, isUnnamed: false },
      ],
    };
    const prefilledGangguanTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_tl_g',
      batchId: 'cxb_edit_1',
      ticketNo: 'RPHLKV72',
      customerName: 'FAUZIAH FAUZIAH FAUZIAH',
      customerPhone: '',
      sourceCategory: 'Keluhan',
      serviceType: 'keluhan',
      callOutcome: 'tersambung',
      callStatus: 'callback',
      conformityStatus: 'sesuai',
      callbackAt: '2027-01-02T15:00',
      agentNotes: 'Hubungi lagi jam 15 WIB',
      formSubmittedAt: now,
      formUpdatedAt: now,
      cells: {
        col_0: 'List Ticketing Retail',
        col_1: 'RPHLKV72',
        col_2: '111001193169',
        col_3: 'Keluhan',
        col_8: 'Jakarta dan Banten',
      },
      formAnswers: {
        formVersion: 'gangguan_v1',
        namaOnlineCso: 'Rina CX',
        namaPelanggan: 'FAUZIAH FAUZIAH FAUZIAH',
        idPelanggan: '111001193169',
        idTiket: 'RPHLKV72',
        sbu: 'Jakarta dan Banten',
        berhasilTerhubung: 'Ya',
        greetingStatus: 'Benar',
        kondisiInternet: 'Normal',
        bersediaSurvei: 'Tidak bersedia',
        bersediaDihubungiLain: 'Ya',
        waktuDihubungi: '02/01/2027 15:00',
        statusKelengkapan: 'Tidak lengkap',
        keteranganTambahan: 'Hubungi lagi jam 15 WIB',
        tindakLanjutNs: ['Tidak perlu tindak lanjut NS'],
      },
    };
    const prefilledAktivasiTicket: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_tl_a',
      batchId: 'cxb_edit_1',
      ticketNo: 'PRM-TL-99',
      customerName: 'FAJAR AKTIVASI',
      sourceCategory: 'New Activation',
      serviceType: 'new_activation',
      callOutcome: 'tersambung',
      callStatus: 'callback',
      conformityStatus: 'belum_terkonfirmasi',
      callbackAt: '2027-01-02T16:00',
      agentNotes: 'Callback aktivasi jam 16 WIB',
      formSubmittedAt: now,
      formUpdatedAt: now,
      cells: {
        col_0: 'Installation List',
        col_1: 'PRM-TL-99',
        col_2: '111001199999',
        col_3: 'New Activation',
        col_8: 'Jawa Tengah',
      },
      formAnswers: {
        formVersion: 'aktivasi_v1',
        namaOnlineCso: 'Rina CX',
        namaPelanggan: 'FAJAR AKTIVASI',
        idPelanggan: '111001199999',
        idPermohonan: 'PRM-TL-99',
        sbu: 'Jawa Tengah',
        berhasilTerhubung: 'Ya',
        greetingStatus: 'Benar',
        bersediaSurvei: 'Tidak bersedia',
        bersediaDihubungiLain: 'Ya',
        waktuDihubungi: '02/01/2027 16:00',
        statusKelengkapan: 'Tidak lengkap',
        keteranganTambahan: 'Callback aktivasi jam 16 WIB',
        tindakLanjutNs: ['Tidak perlu tindak lanjut NS'],
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [editBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({ agents: [] });
    vi.spyOn(apiClient, 'cxQueryTickets').mockResolvedValue({
      items: [prefilledGangguanTicket, prefilledAktivasiTicket],
      totalItems: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      statusCounts: { pending: 0, callback: 2, completed: 0, disconnected: 0 },
    });
    const submitSpy = vi.spyOn(apiClient, 'cxSubmitTicketForm').mockImplementation(async (id, p) => ({
      ticket: {
        ...(id === prefilledGangguanTicket.id ? prefilledGangguanTicket : prefilledAktivasiTicket),
        callStatus: p.callStatus ?? 'callback',
        callOutcome: p.callOutcome,
        conformityStatus: p.conformityStatus,
        formAnswers: p.formAnswers,
        formSubmittedAt: now,
        formUpdatedAt: now,
      },
    }));

    renderAgentAt('/results', tlUser);

    // 1. Edit Gangguan ticket RPHLKV72 -> step to 6. STATUS -> test BOTH Lengkap and Tidak lengkap -> Lanjut must land on Bagian 27: KETERANGAN without submitting
    const gangRow = (await screen.findByText('RPHLKV72')).closest('tr')!;
    fireEvent.click(within(gangRow).getByRole('button', { name: /Edit/i }));
    const gDialog = await screen.findByRole('dialog');

    fireEvent.click(within(gDialog).getByRole('button', { name: /Lanjut/i })); // sec_3 -> sec_4
    fireEvent.click(within(gDialog).getByRole('button', { name: /Lanjut/i })); // sec_4 -> sec_8
    fireEvent.click(within(gDialog).getByRole('button', { name: /Lanjut/i })); // sec_8 -> sec_9
    fireEvent.click(within(gDialog).getByRole('button', { name: /Lanjut/i })); // sec_9 -> sec_10
    fireEvent.click(within(gDialog).getByRole('button', { name: /Lanjut/i })); // sec_10 -> sec_26 (STATUS)

    expect(await within(gDialog).findByText(/Bagian 26: STATUS/i)).toBeInTheDocument();
    const gNextBtn = within(gDialog).getByRole('button', { name: /Lanjut/i });
    fireEvent.click(within(gDialog).getByLabelText('Lengkap'));
    fireEvent.click(gNextBtn);

    // Must hop to Bagian 27: KETERANGAN cleanly and NOT auto-submit back to Hasil Pengisian
    expect(await within(gDialog).findByText(/Bagian 27: KETERANGAN/i)).toBeInTheDocument();
    expect(submitSpy).not.toHaveBeenCalled();

    // Go back, pick Tidak lengkap, click Lanjut -> still hops cleanly to Bagian 27: KETERANGAN
    fireEvent.click(within(gDialog).getByRole('button', { name: 'Kembali' }));
    expect(await within(gDialog).findByText(/Bagian 26: STATUS/i)).toBeInTheDocument();
    fireEvent.click(within(gDialog).getByLabelText('Tidak lengkap'));
    fireEvent.click(within(gDialog).getByRole('button', { name: /Lanjut/i }));

    expect(await within(gDialog).findByText(/Bagian 27: KETERANGAN/i)).toBeInTheDocument();
    expect(submitSpy).not.toHaveBeenCalled();

    const gSaveBtn = within(gDialog).getByRole('button', { name: /Simpan Perubahan/i });
    expect(gSaveBtn).toHaveAttribute('type', 'button');
    fireEvent.click(gSaveBtn);
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });

    // 2. Edit Aktivasi ticket PRM-TL-99 -> step to STATUS -> Lanjut must land on Bagian 15: KETERANGAN without auto-submitting
    const aktRow = (await screen.findByText('PRM-TL-99')).closest('tr')!;
    fireEvent.click(within(aktRow).getByRole('button', { name: /Edit/i }));
    const aDialog = await screen.findByRole('dialog');

    fireEvent.click(within(aDialog).getByRole('button', { name: /Lanjut/i })); // sec_3 -> sec_7
    fireEvent.click(within(aDialog).getByRole('button', { name: /Lanjut/i })); // sec_7 -> sec_8
    fireEvent.click(within(aDialog).getByRole('button', { name: /Lanjut/i })); // sec_8 -> sec_9
    fireEvent.click(within(aDialog).getByRole('button', { name: /Lanjut/i })); // sec_9 -> sec_14 (STATUS)

    expect(await within(aDialog).findByText(/Bagian 14: STATUS/i)).toBeInTheDocument();
    fireEvent.click(within(aDialog).getByRole('button', { name: /Lanjut/i }));
    expect(
      await within(aDialog).findByText(/Bagian 15: Keterangan & Tindak Lanjut NS/i),
    ).toBeInTheDocument();
    expect(submitSpy).toHaveBeenCalledTimes(1);
    const aSaveBtn = within(aDialog).getByRole('button', { name: /Simpan Perubahan/i });
    expect(aSaveBtn).toHaveAttribute('type', 'button');
  });

  it('displays Tindak Lanjut Negative Solver result cards, table badges, filter, and export filtering in Hasil Pengisian', async () => {
    const tlUser: AuthUser = {
      id: 'usr_tl_ns',
      name: 'TL CX',
      username: 'tl_ns',
      role: 'team_leader',
      subRole: 'Team Leader Customer Experience',
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    };
    const tOutbound: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_ns_out',
      ticketNo: 'TKT-OUT-1',
      customerName: 'Pelanggan Outbound',
      callStatus: 'completed',
      conformityStatus: 'sesuai',
      formSubmittedAt: now,
      formUpdatedAt: now,
      formAnswers: {
        tindakLanjutNs: ['Perlu tindak lanjut NS (Outbound call)'],
      },
    };
    const tWa: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_ns_wa',
      ticketNo: 'TKT-WA-2',
      customerName: 'Pelanggan WA',
      callStatus: 'completed',
      conformityStatus: 'sesuai',
      formSubmittedAt: now,
      formUpdatedAt: now,
      formAnswers: {
        tindakLanjutNs: ['Perlu tindak lanjut NS (WA- Tindak lanjut MyICON+)'],
      },
    };
    const tNone: CxTicketRecord = {
      ...sampleTicket,
      id: 'cxt_ns_none',
      ticketNo: 'TKT-NO-3',
      customerName: 'Pelanggan Tanpa NS',
      callStatus: 'completed',
      conformityStatus: 'sesuai',
      formSubmittedAt: now,
      formUpdatedAt: now,
      formAnswers: {
        tindakLanjutNs: ['Tidak perlu tindak lanjut NS'],
      },
    };

    vi.spyOn(apiClient, 'cxListBatches').mockResolvedValue({ batches: [sampleBatch] });
    vi.spyOn(apiClient, 'cxGetAgents').mockResolvedValue({ agents: [] });
    const querySpy = vi.spyOn(apiClient, 'cxQueryTickets').mockImplementation(async (params) => {
      const all = [tOutbound, tWa, tNone];
      const filtered =
        params?.nsFollowup === 'outbound_call'
          ? [tOutbound]
          : params?.nsFollowup === 'wa_myicon'
            ? [tWa]
            : params?.nsFollowup === 'tidak_perlu'
              ? [tNone]
              : all;
      return {
        items: filtered,
        totalItems: filtered.length,
        page: 1,
        pageSize: 20,
        totalPages: 1,
        nsCounts: {
          total: 3,
          outboundCall: 1,
          waMyIcon: 1,
          perluNs: 2,
          tidakPerlu: 1,
          belumDiisi: 0,
        },
      };
    });
    const exportSpy = vi
      .spyOn(apiClient, 'cxExportResults')
      .mockResolvedValue(new Blob(['ok'], { type: 'text/csv' }));

    renderAgentAt('/results', tlUser);

    const summaryRegion = await screen.findByRole('region', {
      name: /Rekap hasil Tindak Lanjut Negative Solver/i,
    });
    expect(within(summaryRegion).getByText('Semua Hasil Survei')).toBeInTheDocument();
    expect(within(summaryRegion).getByText('Perlu tindak lanjut NS (Outbound call)')).toBeInTheDocument();
    expect(within(summaryRegion).getByText('Perlu tindak lanjut NS (WA- Tindak lanjut MyICON+)')).toBeInTheDocument();
    expect(within(summaryRegion).getByText('Tidak perlu tindak lanjut NS')).toBeInTheDocument();

    expect(screen.getByRole('columnheader', { name: /Tindak Lanjut NS/i })).toBeInTheDocument();
    expect(await screen.findByText('TKT-OUT-1')).toBeInTheDocument();
    expect(screen.getByText('TKT-WA-2')).toBeInTheDocument();
    expect(screen.getByText('TKT-NO-3')).toBeInTheDocument();

    // Click Outbound call summary card -> filters table and updates query
    fireEvent.click(
      within(summaryRegion).getByRole('button', { name: /Perlu tindak lanjut NS \(Outbound call\)/i }),
    );
    await waitFor(() => {
      expect(querySpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          scope: 'results',
          nsFollowup: 'outbound_call',
        }),
      );
      expect(screen.queryByText('TKT-WA-2')).not.toBeInTheDocument();
    });

    // Switch filter dropdown to WA- Tindak lanjut MyICON+ and export -> passes nsFollowup filter
    fireEvent.change(screen.getByLabelText('Filter Tindak Lanjut NS'), {
      target: { value: 'wa_myicon' },
    });
    await waitFor(() => {
      expect(screen.getByText('TKT-WA-2')).toBeInTheDocument();
      expect(screen.queryByText('TKT-OUT-1')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Ekspor \.xlsx/i }));
    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(
        'xlsx',
        expect.objectContaining({ nsFollowup: 'wa_myicon' }),
      );
    });
  });
});
