import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import type { ServerConfig } from '../config/env.js';
import type { SpreadsheetRepository } from '../repositories/spreadsheetRepository.js';
import type { UserRepository } from '../repositories/userRepository.js';
import { hashPassword } from '../services/authService.js';
import { WorksheetCacheService } from '../services/cacheService.js';
import { SpreadsheetSyncService } from '../services/spreadsheetSyncService.js';
import type {
  DashboardMonitoringConfig,
  ParsedSpreadsheetData,
  SpreadsheetConnection,
  SyncLogEntry,
  UserRecord,
} from '../types/domain.js';

function createTestEnv() {
  const config: ServerConfig = {
    port: 3001,
    corsOrigins: ['http://localhost:5173'],
    db: { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'eskal_sheets' },
    authSecret: 'test-secret-key-for-vitest-123456',
    tokenTtlHours: 12,
    seedAdminPassword: 'admin123',
    seedCsoPassword: 'cso123',
    seedAgentPassword: 'agent123',
    syncCacheTtlMs: 10000,
    schedulerEnabled: false,
  };

  const users = new Map<string, { user: UserRecord; passwordHash: string }>();
  const now = new Date().toISOString();
  users.set('admin', {
    user: {
      id: 'usr_admin',
      name: 'Admin',
      username: 'admin',
      role: 'admin',
      subRole: null,
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    },
    passwordHash: hashPassword('admin123'),
  });
  users.set('cso', {
    user: {
      id: 'usr_cso',
      name: 'Petugas CSO',
      username: 'cso',
      role: 'cso',
      subRole: null,
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    },
    passwordHash: hashPassword('cso123'),
  });

  const userRepo = {
    async findByUsernameWithSecret(username: string) {
      return users.get(username.toLowerCase()) ?? null;
    },
    async findById(id: string) {
      for (const item of users.values()) {
        if (item.user.id === id) return item.user;
      }
      return null;
    },
    async listUsers() {
      return Array.from(users.values()).map((i) => i.user);
    },
    async createUser(input: {
      name: string;
      username: string;
      password: string;
      role: 'admin' | 'cso' | 'agent' | 'team_leader';
      subRole?: string | null;
    }) {
      const u: UserRecord = {
        id: `usr_${input.username}`,
        name: input.name,
        username: input.username,
        role: input.role,
        subRole: input.subRole ?? null,
        isActive: true,
        isOnDuty: false,
        createdAt: now,
        updatedAt: now,
      };
      users.set(input.username.toLowerCase(), { user: u, passwordHash: hashPassword(input.password) });
      return u;
    },
    async updateUser(
      id: string,
      updates: {
        name?: string;
        role?: 'admin' | 'cso' | 'agent' | 'team_leader';
        subRole?: string | null;
        isActive?: boolean;
        password?: string;
      },
    ) {
      for (const [k, item] of users.entries()) {
        if (item.user.id === id) {
          const updated: UserRecord = {
            ...item.user,
            name: updates.name ?? item.user.name,
            role: updates.role ?? item.user.role,
            subRole: updates.subRole !== undefined ? updates.subRole : item.user.subRole,
            isActive: updates.isActive ?? item.user.isActive,
          };
          users.set(k, {
            user: updated,
            passwordHash: updates.password ? hashPassword(updates.password) : item.passwordHash,
          });
          return updated;
        }
      }
      return null;
    },
    async deleteUser(id: string) {
      for (const [k, item] of users.entries()) {
        if (item.user.id === id) {
          users.delete(k);
          return true;
        }
      }
      return false;
    },
  } as unknown as UserRepository;

  const sheets = new Map<string, SpreadsheetConnection>();
  const snapshots = new Map<
    string,
    { data: ParsedSpreadsheetData; sourceUrl: string; usedFallback: boolean; fetchedAt: string }
  >();
  const logs: SyncLogEntry[] = [];
  let dashConfig: DashboardMonitoringConfig = {
    title: 'MONITORING TIKET ESKALASI DAN MUTASI - 2026',
    subtitle: 'Live monitor',
    layoutMode: 'split',
    panels: [
      { id: 'left', title: 'TIKET ESKALASI', connectionId: null, worksheetId: null, pageSize: 10 },
      { id: 'right', title: 'TIKET MUTASI', connectionId: null, worksheetId: null, pageSize: 10 },
    ],
  };

  const spreadsheetRepo = {
    async listSpreadsheets() {
      return Array.from(sheets.values());
    },
    async getSpreadsheetById(id: string) {
      return sheets.get(id) ?? null;
    },
    async findByGoogleSpreadsheetId(gid: string) {
      return Array.from(sheets.values()).find((s) => s.spreadsheetId === gid) ?? null;
    },
    async upsertSpreadsheet(conn: SpreadsheetConnection) {
      sheets.set(conn.id, conn);
      return conn;
    },
    async updateSpreadsheetSettings(id: string, updates: Partial<SpreadsheetConnection>) {
      const existing = sheets.get(id);
      if (!existing) return null;
      const next = { ...existing, ...updates };
      sheets.set(id, next);
      return next;
    },
    async updateSyncStatus(id: string, params: Partial<SpreadsheetConnection>) {
      const existing = sheets.get(id);
      if (existing) sheets.set(id, { ...existing, ...params });
    },
    async addOrUpdateWorksheet(id: string, tab: SpreadsheetConnection['worksheets'][number]) {
      const existing = sheets.get(id);
      if (!existing) return;
      const list = existing.worksheets.filter((w) => w.id !== tab.id);
      list.push(tab);
      sheets.set(id, { ...existing, worksheets: list });
    },
    async removeWorksheet() {},
    async deleteSpreadsheet(id: string) {
      return sheets.delete(id);
    },
    async saveWorksheetSnapshot(p: {
      spreadsheetRefId: string;
      worksheetKey: string;
      data: ParsedSpreadsheetData;
      sourceUrl: string;
      usedFallback: boolean;
      fetchedAt: string;
    }) {
      snapshots.set(`${p.spreadsheetRefId}::${p.worksheetKey}`, p);
    },
    async loadWorksheetSnapshot(id: string, key: string) {
      return snapshots.get(`${id}::${key}`) ?? null;
    },
    async appendSyncLog(entry: Omit<SyncLogEntry, 'id'>) {
      const full = { ...entry, id: `log_${logs.length + 1}` };
      logs.unshift(full);
      return full;
    },
    async listSyncLogs() {
      return logs;
    },
    async clearSyncLogs() {
      logs.length = 0;
    },
    async getDashboardConfig() {
      return dashConfig;
    },
    async saveDashboardConfig(cfg: DashboardMonitoringConfig) {
      dashConfig = cfg;
      return cfg;
    },
  } as unknown as SpreadsheetRepository;

  const cache = new WorksheetCacheService(10000);
  const syncService = new SpreadsheetSyncService(spreadsheetRepo, cache);
  const app = createApp({ config, userRepo, spreadsheetRepo, syncService, cache });

  return { app };
}

describe('Express API Auth, RBAC, and Spreadsheet Endpoints', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces auth and separates admin vs cso permissions', async () => {
    const { app } = createTestEnv();

    // Unauthenticated request rejected
    const unauthRes = await request(app).get('/api/spreadsheets');
    expect(unauthRes.status).toBe(401);

    // CSO login succeeds
    const csoLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'cso', password: 'cso123' });
    expect(csoLogin.status).toBe(200);
    expect(csoLogin.body.user.role).toBe('cso');
    const csoToken = csoLogin.body.token as string;

    // CSO cannot register spreadsheet or manage users
    const csoPostSheet = await request(app)
      .post('/api/spreadsheets')
      .set('Authorization', `Bearer ${csoToken}`)
      .send({ url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0' });
    expect(csoPostSheet.status).toBe(403);

    const csoUsers = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${csoToken}`);
    expect(csoUsers.status).toBe(403);

    // Admin login succeeds and can register spreadsheet
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'admin123' });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.token as string;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/htmlview')) {
        return new Response(
          '<title>CTK E&M - Google Drive</title><script>items.push({name:"ESKALASI",pageUrl:"",gid:"0"});</script>',
          { status: 200 },
        );
      }
      return new Response(
        'Timestamp,Nama CSO,No Tiket\n11/30/2026 0:07:10,Hakim,R2JV9DNB\n12/11/2026 16:45:11,Fridayana,RPHKX7UP\n',
        { status: 200 },
      );
    });

    const createSheet = await request(app)
      .post('/api/spreadsheets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
      });
    expect(createSheet.status).toBe(201);
    const sheetId = createSheet.body.spreadsheet.id as string;

    // CSO CAN read sorted data (newest-first!) and search via API
    const csoData = await request(app)
      .get(`/api/spreadsheets/${sheetId}/data?q=&page=1&pageSize=10`)
      .set('Authorization', `Bearer ${csoToken}`);
    expect(csoData.status).toBe(200);
    expect(csoData.body.rows).toHaveLength(2);
    expect(csoData.body.rows[0].cells.col_1).toBe('Fridayana');
    expect(csoData.body.rows[1].cells.col_1).toBe('Hakim');

    // CSO search operator 'equals'
    const csoSearch = await request(app)
      .get(`/api/spreadsheets/${sheetId}/data?q=R2JV9DNB&operator=equals`)
      .set('Authorization', `Bearer ${csoToken}`);
    expect(csoSearch.status).toBe(200);
    expect(csoSearch.body.rows).toHaveLength(1);
    expect(csoSearch.body.rows[0].cells.col_1).toBe('Hakim');

    // CSO cannot access admin sync-logs
    const csoLogs = await request(app)
      .get('/api/sync-logs')
      .set('Authorization', `Bearer ${csoToken}`);
    expect(csoLogs.status).toBe(403);

    // CORS origin rejection returns 403, not 500
    const badCors = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(badCors.status).toBe(403);

    // Disabling user immediately blocks existing bearer token
    const disableRes = await request(app)
      .patch('/api/users/usr_cso')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(disableRes.status).toBe(200);

    const blockedCso = await request(app)
      .get(`/api/spreadsheets/${sheetId}/data`)
      .set('Authorization', `Bearer ${csoToken}`);
    expect(blockedCso.status).toBe(403);

    // Validation rejects invalid username or short password on PATCH
    const badUser = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Bad', username: 'bad user!', password: 'password1', role: 'cso' });
    expect(badUser.status).toBe(400);

    const shortPw = await request(app)
      .patch('/api/users/usr_cso')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ password: '12' });
    expect(shortPw.status).toBe(400);

    // Deleting spreadsheet cleans dashboard_config panel refs
    await request(app)
      .put('/api/dashboard/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        panels: [
          { id: 'left', title: 'TIKET ESKALASI', connectionId: sheetId, worksheetId: 'gid:0', pageSize: 10 },
          { id: 'right', title: 'TIKET MUTASI', connectionId: null, worksheetId: null, pageSize: 10 },
        ],
      });
    const delSheet = await request(app)
      .delete(`/api/spreadsheets/${sheetId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delSheet.status).toBe(200);
    const dashAfterDel = await request(app)
      .get('/api/dashboard/config')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dashAfterDel.body.config.panels[0].connectionId).toBeNull();
  });

  it('supports reading sheet 1 and sheet 2 independently via discovery and manual tab name', async () => {
    const { app } = createTestEnv();

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'admin123' });
    const adminToken = adminLogin.body.token as string;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/htmlview')) {
        return new Response(
          [
            '<title>ESKAL &amp; MUTASI - Google Sheets</title>',
            '<ul id="sheet-menu">',
            '<li id="sheet-button-0"><a href="#">DATABASE ESKAL</a></li>',
            '<li id="sheet-button-192837465"><a href="#">DATABASE MUTATION</a></li>',
            '</ul>',
          ].join(''),
          { status: 200 },
        );
      }
      if (url.includes('gid=192837465') || url.includes('sheet=DATABASE+MUTATION')) {
        return new Response(
          'Timestamp,SITE,Nama CSO,No Tiket\n12/12/2026 09:00:00,Semarang,Petugas Mutasi,MUT-002\n',
          { status: 200 },
        );
      }
      return new Response(
        'Timestamp,SITE,Nama CSO,No Tiket\n12/12/2026 08:00:00,Jakarta,Petugas Eskal,ESK-001\n',
        { status: 200 },
      );
    });

    const createSheet = await request(app)
      .post('/api/spreadsheets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
      });
    expect(createSheet.status).toBe(201);
    const sheetId = createSheet.body.spreadsheet.id as string;
    const worksheets = createSheet.body.spreadsheet.worksheets as Array<{ id: string; title: string }>;
    expect(worksheets.map((w) => w.title)).toEqual(['DATABASE ESKAL', 'DATABASE MUTATION']);

    // Also test adding a sheet manually by tab name (no GID)
    const addByName = await request(app)
      .post(`/api/spreadsheets/${sheetId}/worksheets`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mode: 'name', sheetName: 'DATABASE MUTATION' });
    expect(addByName.status).toBe(201);

    const eskalData = await request(app)
      .get(`/api/spreadsheets/${sheetId}/data?worksheetId=gid:0&q=&page=1&pageSize=10`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(eskalData.status).toBe(200);
    expect(eskalData.body.rows[0].cells.col_3).toBe('ESK-001');

    const mutasiGidData = await request(app)
      .get(`/api/spreadsheets/${sheetId}/data?worksheetId=gid:192837465&q=&page=1&pageSize=10`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(mutasiGidData.status).toBe(200);
    expect(mutasiGidData.body.rows[0].cells.col_3).toBe('MUT-002');

    const mutasiNameData = await request(app)
      .get(
        `/api/spreadsheets/${sheetId}/data?worksheetId=${encodeURIComponent('sheet:DATABASE MUTATION')}&q=&page=1&pageSize=10`,
      )
      .set('Authorization', `Bearer ${adminToken}`);
    expect(mutasiNameData.status).toBe(200);
    expect(mutasiNameData.body.rows[0].cells.col_3).toBe('MUT-002');
  });

  it('supports agent role with subRole and enforces RBAC on admin endpoints', async () => {
    const { app } = createTestEnv();

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'admin123' });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.token as string;

    // Creating an agent without subRole defaults to Agent Customer Experience
    const createDefaultAgent = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Sari CX',
        username: 'agent_cx',
        password: 'password123',
        role: 'agent',
      });
    expect(createDefaultAgent.status).toBe(201);
    expect(createDefaultAgent.body.user.role).toBe('agent');
    expect(createDefaultAgent.body.user.subRole).toBe('Agent Customer Experience');

    // Rejects overly long subRole
    const invalidSubRole = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Invalid',
        username: 'agent_invalid',
        password: 'password123',
        role: 'agent',
        subRole: 'x'.repeat(121),
      });
    expect(invalidSubRole.status).toBe(400);

    // Agent logs in and sees role + subRole in login & /me
    const agentLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent_cx', password: 'password123' });
    expect(agentLogin.status).toBe(200);
    expect(agentLogin.body.user.role).toBe('agent');
    expect(agentLogin.body.user.subRole).toBe('Agent Customer Experience');
    const agentToken = agentLogin.body.token as string;

    const agentMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${agentToken}`);
    expect(agentMe.status).toBe(200);
    expect(agentMe.body.user.role).toBe('agent');
    expect(agentMe.body.user.subRole).toBe('Agent Customer Experience');

    // Agent cannot access admin endpoints
    const agentUsers = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${agentToken}`);
    expect(agentUsers.status).toBe(403);

    const agentPostSheet = await request(app)
      .post('/api/spreadsheets')
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0' });
    expect(agentPostSheet.status).toBe(403);

    const agentLogs = await request(app)
      .get('/api/sync-logs')
      .set('Authorization', `Bearer ${agentToken}`);
    expect(agentLogs.status).toBe(403);

    // Admin cannot demote self to agent
    const selfDemote = await request(app)
      .patch('/api/users/usr_admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'agent' });
    expect(selfDemote.status).toBe(400);
    expect(selfDemote.body.error.code).toBe('SELF_LOCKOUT');

    // Admin creates Team Leader CX account (defaults subRole cleanly) & TL cannot hit admin-only endpoints
    const createTl = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Andi TL CX',
        username: 'tl_cx',
        password: 'password123',
        role: 'team_leader',
      });
    expect(createTl.status).toBe(201);
    expect(createTl.body.user.role).toBe('team_leader');
    expect(createTl.body.user.subRole).toBe('Team Leader Customer Experience');

    const tlLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'tl_cx', password: 'password123' });
    expect(tlLogin.status).toBe(200);
    expect(tlLogin.body.user.role).toBe('team_leader');
    const tlToken = tlLogin.body.token as string;

    const tlUsersBlocked = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(tlUsersBlocked.status).toBe(403);

    const tlSheetsBlocked = await request(app)
      .post('/api/spreadsheets')
      .set('Authorization', `Bearer ${tlToken}`)
      .send({
        url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
      });
    expect(tlSheetsBlocked.status).toBe(403);
  });
});
