import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { SpreadsheetProvider } from '../context/SpreadsheetContext';
import { ToastProvider } from '../context/ToastContext';
import { SpreadsheetClientError, type SpreadsheetDataSource } from '../services/spreadsheet';

function createMockDataSource() {
  let syncCount = 0;
  let failNextFetch = false;

  const sheet0Rows = () => [
    {
      __rowId: 'row_1',
      __rowNumber: 1,
      cells: { col_0: 'Alexandra', col_1: 'Senior', col_2: 'English' },
    },
    {
      __rowId: 'row_2',
      __rowNumber: 2,
      cells: { col_0: 'Andrew', col_1: 'Freshman', col_2: 'Math' },
    },
  ];

  const dataSource: SpreadsheetDataSource = {
    mode: 'direct-csv',
    async connectSpreadsheet({ url }) {
      const now = new Date().toISOString();
      if (url.includes('999999999999999999999')) {
        throw new SpreadsheetClientError({
          code: 'SPREADSHEET_INACCESSIBLE',
          message: 'Spreadsheet #2 bersifat privat',
          details: 'Setel berbagi ke Anyone with the link -> Viewer.',
          corsSuspected: true,
          httpStatus: 403,
        });
      }
      if (url.includes('222222222222222222222')) {
        return {
          connection: {
            id: 'conn_test_2',
            spreadsheetId: '222222222222222222222',
            isPublished: false,
            title: 'Eskalasi Site Jakarta',
            originalUrl:
              'https://docs.google.com/spreadsheets/d/222222222222222222222/edit#gid=0',
            activeWorksheetId: 'gid:0',
            worksheets: [{ id: 'gid:0', gid: '0', title: 'Form Responses 1', source: 'url' }],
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
            columns: [
              { key: 'col_0', label: 'Nama CSO', rawLabel: 'Nama CSO', index: 0, isUnnamed: false },
              { key: 'col_1', label: 'No Tiket', rawLabel: 'No Tiket', index: 1, isUnnamed: false },
            ],
            rows: [{ __rowId: 'row_jkt_1', __rowNumber: 1, cells: { col_0: 'JakartaAgent', col_1: 'JKT-001' } }],
            warnings: [],
            rawRowCount: 1,
          },
          sourceUrl: 'https://docs.google.com/spreadsheets/d/222222222222222222222/export?format=csv&gid=0',
          usedFallback: false,
          durationMs: 22,
        };
      }
      return {
        connection: {
          id: 'conn_test_1',
          spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
          isPublished: false,
          title: 'Example Spreadsheet',
          originalUrl:
            'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
          activeWorksheetId: 'gid:0',
          worksheets: [
            { id: 'gid:0', gid: '0', title: 'Class Data', source: 'discovered' },
            { id: 'gid:99', gid: '99', title: 'Summary', source: 'discovered' },
          ],
          syncIntervalSeconds: 15,
          autoSyncEnabled: true,
          status: 'connected',
          lastSyncedAt: now,
          lastAttemptAt: now,
          lastRecordCount: 2,
          lastError: null,
          metadataCorsRestricted: false,
          createdAt: now,
          updatedAt: now,
        },
        data: {
          columns: [
            { key: 'col_0', label: 'Student Name', rawLabel: 'Student Name', index: 0, isUnnamed: false },
            { key: 'col_1', label: 'Class Level', rawLabel: 'Class Level', index: 1, isUnnamed: false },
            { key: 'col_2', label: 'Major', rawLabel: 'Major', index: 2, isUnnamed: false },
          ],
          rows: sheet0Rows(),
          warnings: [],
          rawRowCount: 2,
        },
        sourceUrl: 'https://docs.google.com/spreadsheets/d/test/export?format=csv&gid=0',
        usedFallback: false,
        durationMs: 25,
      };
    },
    async fetchWorksheetData({ connection, worksheet }) {
      syncCount += 1;
      if (failNextFetch) {
        throw new SpreadsheetClientError({
          code: 'CORS_OR_NETWORK_ERROR',
          message: 'Network temporarily unreachable',
          details: 'Simulated error',
          corsSuspected: true,
          retryable: true,
        });
      }
      if (connection.spreadsheetId === '222222222222222222222') {
        return {
          data: {
            columns: [
              { key: 'col_0', label: 'Nama CSO', rawLabel: 'Nama CSO', index: 0, isUnnamed: false },
              { key: 'col_1', label: 'No Tiket', rawLabel: 'No Tiket', index: 1, isUnnamed: false },
            ],
            rows: [{ __rowId: 'row_jkt_1', __rowNumber: 1, cells: { col_0: 'JakartaAgent', col_1: 'JKT-001' } }],
            warnings: [],
            rawRowCount: 1,
          },
          sourceUrl: 'https://docs.google.com/spreadsheets/d/222222222222222222222/export?format=csv&gid=0',
          usedFallback: false,
          durationMs: 18,
        };
      }
      if (worksheet.gid === '99') {
        return {
          data: {
            columns: [
              { key: 'col_0', label: 'Department', rawLabel: 'Department', index: 0, isUnnamed: false },
              { key: 'col_1', label: 'Total', rawLabel: 'Total', index: 1, isUnnamed: false },
            ],
            rows: [
              { __rowId: 'row_1', __rowNumber: 1, cells: { col_0: 'Math', col_1: '12' } },
            ],
            warnings: [],
            rawRowCount: 1,
          },
          sourceUrl: 'https://docs.google.com/spreadsheets/d/test/export?format=csv&gid=99',
          usedFallback: false,
          durationMs: 18,
        };
      }
      return {
        data: {
          columns: [
            { key: 'col_0', label: 'Student Name', rawLabel: 'Student Name', index: 0, isUnnamed: false },
            { key: 'col_1', label: 'Class Level', rawLabel: 'Class Level', index: 1, isUnnamed: false },
            { key: 'col_2', label: 'Major', rawLabel: 'Major', index: 2, isUnnamed: false },
          ],
          rows: [
            ...sheet0Rows(),
            {
              __rowId: 'row_3',
              __rowNumber: 3,
              cells: { col_0: `SyncedUser_${syncCount}`, col_1: 'Junior', col_2: 'Physics' },
            },
          ],
          warnings: [],
          rawRowCount: 3,
        },
        sourceUrl: 'https://docs.google.com/spreadsheets/d/test/export?format=csv&gid=0',
        usedFallback: false,
        durationMs: 20,
      };
    },
    async discoverWorksheets() {
      return { title: 'Example Spreadsheet', worksheets: [], corsRestricted: false };
    },
  };

  return {
    dataSource,
    getSyncCount: () => syncCount,
    setFailNextFetch: (val: boolean) => {
      failNextFetch = val;
    },
  };
}

function renderWithRouter(initialPath: string, dataSource: SpreadsheetDataSource) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <ToastProvider>
        <SpreadsheetProvider dataSource={dataSource}>
          <AppRoutes />
        </SpreadsheetProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('Application Integration Flows', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('connects spreadsheet via URL, switches worksheets, auto-syncs every 15s, and preserves data on error', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const mock = createMockDataSource();

    renderWithRouter('/integrations', mock.dataSource);

    const urlInput = screen.getByLabelText(/URL Google Spreadsheet Publik/i);
    fireEvent.change(urlInput, {
      target: {
        value:
          'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Connect$/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Example Spreadsheet' })).toBeInTheDocument();
    });

    // Navigate to Data Viewer
    const viewerLinks = screen.getAllByRole('link', { name: /Data Viewer|Buka Data Viewer/i });
    fireEvent.click(viewerLinks[0]);

    await waitFor(() => {
      expect(screen.getAllByText('Alexandra').length).toBeGreaterThan(0);
    });

    // Advance 15 seconds -> auto-sync triggers and adds row 3
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });

    await waitFor(() => {
      expect(mock.getSyncCount()).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText(/SyncedUser_/).length).toBeGreaterThan(0);
    });

    // Fail next auto-sync -> must preserve last successfully retrieved rows!
    mock.setFailNextFetch(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /Data sinkronisasi terakhir yang berhasil tetap dipertahankan/i,
      );
      expect(screen.getAllByText(/SyncedUser_/).length).toBeGreaterThan(0);
    });

    // Restore network and switch worksheet to Summary (GID 99)
    mock.setFailNextFetch(false);
    const worksheetSelect = screen.getByLabelText(/Pilih Worksheet/i);
    fireEvent.change(worksheetSelect, { target: { value: 'gid:99' } });

    await waitFor(() => {
      expect(screen.getAllByText('Department').length).toBeGreaterThan(0);
      expect(screen.getAllByText('12').length).toBeGreaterThan(0);
    });
  });

  it('requires confirmation before disconnecting a spreadsheet when setting is enabled', async () => {
    const mock = createMockDataSource();
    renderWithRouter('/integrations', mock.dataSource);

    fireEvent.change(screen.getByLabelText(/URL Google Spreadsheet Publik/i), {
      target: {
        value:
          'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Connect$/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Disconnect/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Disconnect/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Ya, Disconnect/i }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Disconnect/i })).not.toBeInTheDocument();
    });
  });

  it('renders dual monitoring panels on Dashboard for multi-tab spreadsheets and filters by search query', async () => {
    const mock = createMockDataSource();
    renderWithRouter('/integrations', mock.dataSource);

    fireEvent.change(screen.getByLabelText(/URL Google Spreadsheet Publik/i), {
      target: {
        value:
          'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Connect$/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Example Spreadsheet' })).toBeInTheDocument();
    });

    // Navigate to Dashboard
    const dashLinks = screen.getAllByRole('link', { name: /Dashboard/i });
    fireEvent.click(dashLinks[0]);

    await waitFor(() => {
      expect(screen.getByText(/TIKET ESKALASI, CARI DISINI/i)).toBeInTheDocument();
      expect(screen.getByText(/TIKET MUTASI, CARI DISINI/i)).toBeInTheDocument();
      // Left panel shows Tab 1 (Alexandra) and Right panel auto-hydrates Tab 2 (Department: Math)
      expect(screen.getAllByText('Alexandra').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Department').length).toBeGreaterThan(0);
    });

    // Test search on Left Panel
    const leftInput = screen.getByLabelText(/Nilai pencarian TIKET ESKALASI/i);
    fireEvent.change(leftInput, { target: { value: 'Andrew' } });

    await waitFor(() => {
      expect(screen.queryByText('Alexandra')).not.toBeInTheDocument();
      expect(screen.getAllByText('Andrew').length).toBeGreaterThan(0);
    });

    // Global Reset button clears panel search
    fireEvent.click(screen.getByRole('button', { name: /^Reset$/i }));
    await waitFor(() => {
      expect(screen.getAllByText('Alexandra').length).toBeGreaterThan(0);
    });
  });

  it('connects 2 spreadsheet links at once via Multiple Connect and handles partial failures cleanly', async () => {
    const mock = createMockDataSource();
    renderWithRouter('/integrations', mock.dataSource);

    // Switch to Multiple Connect mode
    fireEvent.click(screen.getByRole('button', { name: /Multiple Connect/i }));

    const link1 = screen.getByLabelText(/URL Google Spreadsheet #1/i);
    const link2 = screen.getByLabelText(/URL Google Spreadsheet #2/i);

    // First test partial failure: Link #1 succeeds, Link #2 fails
    fireEvent.change(link1, {
      target: {
        value:
          'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
      },
    });
    fireEvent.change(link2, {
      target: {
        value:
          'https://docs.google.com/spreadsheets/d/999999999999999999999/edit#gid=0',
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Connect 2 Link/i }));

    await waitFor(() => {
      expect(screen.getByText(/Daftar Koneksi Tersimpan \(1\)/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Spreadsheet #2 bersifat privat/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/1 link berhasil terhubung/i).length).toBeGreaterThan(0);
    });

    // Now replace failed Link #1 slot (now containing the failed URL) and add Link #2
    fireEvent.change(screen.getByLabelText(/URL Google Spreadsheet #1/i), {
      target: {
        value:
          'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
      },
    });
    fireEvent.change(screen.getByLabelText(/URL Google Spreadsheet #2/i), {
      target: {
        value:
          'https://docs.google.com/spreadsheets/d/222222222222222222222/edit#gid=0',
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Connect 2 Link/i }));

    await waitFor(() => {
      expect(screen.getByText(/Daftar Koneksi Tersimpan \(2\)/i)).toBeInTheDocument();
      expect(screen.getAllByText('Eskalasi Site Jakarta').length).toBeGreaterThan(0);
    });

    // Verify Dashboard assigns Link #1 -> Left Panel and Link #2 -> Right Panel
    const dashLinks = screen.getAllByRole('link', { name: /Dashboard/i });
    fireEvent.click(dashLinks[0]);

    await waitFor(() => {
      expect(screen.getAllByText('Alexandra').length).toBeGreaterThan(0);
      expect(screen.getAllByText('JakartaAgent').length).toBeGreaterThan(0);
    });
  });
});
