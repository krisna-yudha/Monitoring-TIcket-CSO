export type CsvTransportMode = 'export' | 'gviz';

export type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'syncing'
  | 'error'
  | 'disconnected';

export type SpreadsheetErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_HOST'
  | 'MISSING_SPREADSHEET_ID'
  | 'SPREADSHEET_NOT_FOUND'
  | 'SPREADSHEET_INACCESSIBLE'
  | 'WORKSHEET_NOT_FOUND'
  | 'CORS_OR_NETWORK_ERROR'
  | 'CSV_PARSE_ERROR'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'HTTP_ERROR';

export interface SpreadsheetErrorDetails {
  code: SpreadsheetErrorCode;
  message: string;
  details: string;
  corsSuspected: boolean;
  httpStatus?: number;
  retryable: boolean;
  timestamp: string;
}

export interface WorksheetTab {
  id: string;
  gid?: string;
  sheetName?: string;
  title: string;
  source: 'discovered' | 'url' | 'manual';
}

export interface SpreadsheetColumn {
  key: string;
  label: string;
  rawLabel: string;
  index: number;
  isUnnamed: boolean;
}

export interface SpreadsheetRow {
  __rowId: string;
  __rowNumber: number;
  cells: Record<string, string>;
}

export interface ParsedSpreadsheetData {
  columns: SpreadsheetColumn[];
  rows: SpreadsheetRow[];
  warnings: string[];
  rawRowCount: number;
}

export interface SpreadsheetConnection {
  id: string;
  spreadsheetId: string;
  isPublished: boolean;
  title: string;
  originalUrl: string;
  activeWorksheetId: string;
  worksheets: WorksheetTab[];
  syncIntervalSeconds: number;
  autoSyncEnabled: boolean;
  status: ConnectionStatus;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  lastRecordCount: number;
  lastError: SpreadsheetErrorDetails | null;
  metadataCorsRestricted: boolean;
  metadataNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncLogEntry {
  id: string;
  connectionId: string;
  spreadsheetTitle: string;
  worksheetTitle: string;
  status: 'success' | 'error';
  recordsCount: number;
  trigger: 'initial' | 'auto' | 'manual' | 'worksheet_change';
  durationMs: number;
  errorCode?: SpreadsheetErrorCode;
  errorMessage?: string;
  synchronizedAt: string;
}

export type TableDensity = 'comfortable' | 'compact';

export interface AppSettings {
  defaultSyncIntervalSeconds: number;
  autoSyncByDefault: boolean;
  defaultPageSize: number;
  tableDensity: TableDensity;
  showRowNumbers: boolean;
  wrapCellText: boolean;
  preferredTransport: CsvTransportMode;
  confirmBeforeDisconnect: boolean;
}

export interface ParsedGoogleSheetUrl {
  normalizedUrl: string;
  spreadsheetId: string;
  isPublished: boolean;
  gid: string;
  sheetName?: string;
  csvExportUrl: string;
  gvizCsvUrl: string;
  metadataUrl: string | null;
}

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastNotification {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

export type FilterOperator = 'contains' | 'equals' | 'starts_with' | 'not_contains';

export type UserRole = 'admin' | 'cso' | 'agent' | 'team_leader';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  subRole: string | null;
  isActive: boolean;
  isOnDuty?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MonitoringPanelConfig {
  id: 'left' | 'right';
  title: string;
  connectionId: string | null;
  worksheetId: string | null;
  pageSize: number;
}

export interface DashboardMonitoringConfig {
  title: string;
  subtitle: string;
  layoutMode: 'split' | 'single';
  panels: [MonitoringPanelConfig, MonitoringPanelConfig];
}

// --- Customer Experience (CX) Module Frontend Types ---

export interface CxColumnMapping {
  ticketNoKey?: string | null;
  customerNameKey?: string | null;
  customerPhoneKey?: string | null;
  categoryKey?: string | null;
  dateKey?: string | null;
}

export type CxEliminationOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'in_list'
  | 'not_in_list'
  | 'is_empty'
  | 'is_not_empty';

export interface CxEliminationFilterRule {
  id: string;
  columnKey: string;
  operator: CxEliminationOperator;
  values: string[];
  reason?: string;
}

export interface CxSamplingConfig {
  enabled: boolean;
  sbuColumnKey?: string | null;
  seed?: string;
  aktivasiTargets: Record<string, number>;
  gangguanTargets: Record<string, number>;
}

export interface CxEliminationConfig {
  dedupeByKeys: string[];
  requiredNonEmptyKeys: string[];
  filterMode: 'eliminate_matching' | 'keep_only_matching';
  filterRules: CxEliminationFilterRule[];
  samplingConfig?: CxSamplingConfig;
}

export interface CxSamplingRowSummary {
  sbu: string;
  gangguanAvailable: number;
  gangguanTarget: number;
  gangguanSelected: number;
  aktivasiAvailable: number;
  aktivasiTarget: number;
  aktivasiSelected: number;
  totalAvailable: number;
  totalTarget: number;
  totalSelected: number;
}

export interface CxSamplingSummary {
  enabled: boolean;
  sbuColumnKey: string | null;
  sbuColumnLabel: string | null;
  rows: CxSamplingRowSummary[];
  totals: Omit<CxSamplingRowSummary, 'sbu'>;
}

export interface CxSbuTargetRowConfig {
  sbu: string;
  hcCount: number;
  aktivasiTargetSampling: number;
  gangguanTargetSampling: number;
  aktivasiTargetSuccessCall: number;
  gangguanTargetSuccessCall: number;
  combinedTargetSuccessCall: number;
}

export interface CxSbuTargetConfig {
  myIconBaselineConnected: number;
  rows: CxSbuTargetRowConfig[];
  updatedAt?: string;
}

export interface CxDashboardSbuRow {
  sbu: string;
  hcCount: number;
  hcPct: number;
  targetSampling: number;
  pencapaianCall: number;
  targetSuccessCall: number;
  pencapaianSuccessCall: number;
  successCallPct: number;
}

export interface CxDashboardSbuSection {
  targetHarian: number;
  targetSuccessCall: number;
  totalHc: number;
  rows: CxDashboardSbuRow[];
  totals: Omit<CxDashboardSbuRow, 'sbu'>;
}

export interface CxMyIconDailyPoint {
  dateKey: string;
  label: string;
  dailyConnected: number;
  dailyMyIconAdded?: number;
  cumulativeConnected: number;
  myIconSatisfied?: number;
  myIconUnsatisfied?: number;
  voipSatisfied?: number;
  voipUnsatisfied?: number;
  ratingSurveyConnected?: number;
}

export interface CxMyIconTrendSummary {
  baselineConnected: number;
  totalNewConnected: number;
  totalCallConnected?: number;
  totalSatisfied?: number;
  totalUnsatisfied?: number;
  voipTotalRespondensi?: number;
  voipSatisfiedTotal?: number;
  voipUnsatisfiedTotal?: number;
  ratingSurveyTotal?: number;
  currentAccumulation: number;
  points: CxMyIconDailyPoint[];
}

export interface CxBatchRecord {
  id: string;
  batchName: string;
  fileName: string;
  sheetName: string;
  uploadedByUserId: string;
  uploadedByName?: string;
  columns: SpreadsheetColumn[];
  columnMapping: CxColumnMapping;
  eliminationConfig: CxEliminationConfig;
  totalRows: number;
  eligibleCount: number;
  eliminatedCount: number;
  distributedCount: number;
  createdAt: string;
  updatedAt: string;
}

export type CxDistributionStatus = 'unassigned' | 'assigned';
export type CxDistributionMode = 'round_robin' | 'global_quota' | 'per_agent_quota';
export type CxReassignMode = 'manual' | 'random_on_duty' | 'unassigned';
export type CxCallStatus = 'pending' | 'callback' | 'completed' | 'disconnected';
export type CxServiceType = 'keluhan' | 'new_activation';
export type CxCallOutcome =
  | 'tersambung'
  | 'tidak_diangkat'
  | 'sibuk'
  | 'nomor_salah'
  | 'minta_callback';
export type CxConformityStatus = 'sesuai' | 'tidak_sesuai' | 'belum_terkonfirmasi';
export type CxNsFollowupFilter =
  | 'outbound_call'
  | 'wa_myicon'
  | 'perlu_ns'
  | 'tidak_perlu'
  | 'none';

export interface CxNsFollowupCounts {
  total: number;
  outboundCall: number;
  waMyIcon: number;
  perluNs: number;
  tidakPerlu: number;
  belumDiisi: number;
}

export interface CxGangguanFormAnswers {
  formVersion?: 'gangguan_v1' | 'aktivasi_v1';
  cutOffFromSection?: string;
  namaOnlineCso?: string;
  namaPelanggan?: string;
  noTelepon?: string;
  idPelanggan?: string;
  idTiket?: string;
  idPermohonan?: string;
  sbu?: string;
  berhasilTerhubung?: 'Ya' | 'Tidak';
  greetingStatus?: 'Benar' | 'Salah';
  kondisiInternet?: 'Normal' | 'Normal tapi kendala' | 'Belum normal';
  layananBisaDigunakan?: 'Bisa' | 'Bisa namun kendala' | 'Tidak bisa';
  lanjutSurveiKendala?: 'Lanjut survei' | 'Tidak';
  namaResponderLain?: string;
  mengetahuiProses?: 'Ya, mengetahui' | 'Tidak mengetahui';
  bersediaKontakLain?: 'Ya' | 'Tidak';
  kontakAlternatif?: string;
  bersediaSurvei?: 'Bersedia' | 'Tidak bersedia';
  bersediaDihubungiLain?: 'Ya' | 'Tidak';
  waktuDihubungi?: string;
  adaPetugasDatang?: 'Ada petugas yang datang' | 'Tidak ada petugas yang datang';
  petugasMenghubungiSebelumDatang?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  petugasSesuaiJadwal?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  petugasCepatDatang?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  lamaPetugasDatang?: '1 hari' | '2 hari' | '3 hari' | '>= 4 hari' | 'Tidak terjawab';
  petugasPakaiSeragamApd?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  petugasRamahSopan?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  petugasSelesaikanKendala?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  petugasMintaBiayaTip?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  mudahMendaftar?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  mediaPendaftaran?:
    | 'PLN Mobile'
    | 'Sales ICONNET'
    | 'Contact Center'
    | 'MyICON+'
    | 'Tidak Terjawab';
  petugasCepatSurveiInstalasi?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  penjelasanKetentuanBerlangganan?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  realisasiPemasangan?: '1 - 3 hari' | '4 - 6 hari' | '7 - 9 hari' | '>= 10 hari';
  pemasanganPerangkatRapi?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  kecepatanSesuaiPaket?: 'Ya' | 'Tidak' | 'Tidak mengetahui' | 'Tidak terjawab';
  pernahHubungiCc?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  pilihanKontak?: 'Contact Center' | 'Sales ICONNET' | 'Petugas Gangguan';
  kanalCc?:
    | 'Telepon'
    | 'Whatsapp'
    | 'Website Chat'
    | 'Instagram'
    | 'Email'
    | 'PLN Mobile'
    | 'MyICON+';
  ccMudahTerhubung?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  ccCepatRespon?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  ccMemberiSolusi?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  icrmSudahHubungkanMyIcon?: 'Sudah' | 'Belum';
  puasMyIcon?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  fiturBermanfaatMyIcon?: string;
  kendalaMyIcon?: 'Ya' | 'Tidak' | 'Tidak terjawab';
  detailKendalaMyIcon?: string;
  saranMyIcon?: string;
  downloadMyIcon?: 'Sudah' | 'Belum' | 'Tidak tahu' | 'Tidak terjawab';
  penggunaanMyIcon?: 'Sudah' | 'Belum' | 'Tidak tahu' | 'Tidak terjawab';
  statusHubungkanAkun?:
    | 'Berhasil'
    | 'Tidak berhasil'
    | 'Tidak dipandu / Hanya edukasi cara pemakaian MyICON+'
    | 'Tidak terjawab';
  csatScore?: number;
  npsScore?: number;
  saranIconnet?: string;
  statusKelengkapan?: 'Lengkap' | 'Tidak lengkap';
  keteranganTambahan?: string;
  tindakLanjutNs?: string[];
}

export interface CxTicketRecord {
  id: string;
  batchId: string;
  batchName?: string;
  rowNumber: number;
  cells: Record<string, string>;
  ticketNo: string | null;
  customerName: string | null;
  customerPhone: string | null;
  sourceCategory: string | null;
  sourceDate: string | null;
  isEliminated: boolean;
  eliminationReason: string | null;
  distributionStatus: CxDistributionStatus;
  assignedToUserId: string | null;
  assignedToName?: string | null;
  assignedByUserId: string | null;
  assignedAt: string | null;
  callStatus: CxCallStatus;
  serviceType: CxServiceType | null;
  callOutcome: CxCallOutcome | null;
  conformityStatus: CxConformityStatus | null;
  discrepancyReason: string | null;
  agentNotes: string | null;
  callbackAt: string | null;
  formAnswers?: CxGangguanFormAnswers | null;
  formSubmittedAt: string | null;
  formUpdatedAt: string | null;
  formUpdatedByUserId: string | null;
  formUpdatedByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CxEliminationPreset {
  id: string;
  name: string;
  config: CxEliminationConfig;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CxAgentStatus {
  id: string;
  name: string;
  username: string;
  subRole: string | null;
  isOnDuty: boolean;
  pendingCount: number;
  callbackCount: number;
  completedCount: number;
  disconnectedCount: number;
  sesuaiCount: number;
  tidakSesuaiCount: number;
  totalAssignedCount: number;
}

export interface CxDashboardSummary {
  totalUploaded: number;
  totalEligible: number;
  totalEliminated: number;
  totalUnassigned: number;
  totalDistributed: number;
  pendingCount: number;
  callbackCount: number;
  completedCount: number;
  disconnectedCount: number;
  sesuaiCount: number;
  tidakSesuaiCount: number;
  keluhanStats: {
    total: number;
    completed: number;
    sesuai: number;
    tidakSesuai: number;
  };
  newActivationStats: {
    total: number;
    completed: number;
    sesuai: number;
    tidakSesuai: number;
  };
  agents: CxAgentStatus[];
  sbuTargets?: CxSbuTargetConfig;
  sbuReport?: {
    aktivasi: CxDashboardSbuSection;
    gangguan: CxDashboardSbuSection;
    combined: CxDashboardSbuSection;
  };
  myIconTrend?: CxMyIconTrendSummary;
}

export type CxAgentActivityEventType = 'login' | 'on_duty' | 'end_shift' | 'logout';

export interface CxAgentActivityLog {
  id: string;
  agentUserId: string;
  agentName: string;
  agentUsername: string;
  eventType: CxAgentActivityEventType;
  actorUserId: string | null;
  actorName: string | null;
  note: string | null;
  createdAt: string;
}

export interface CxAgentActivityTodayStats {
  loginCount: number;
  onDutyCount: number;
  endShiftCount: number;
  logoutCount: number;
}

export interface CxAgentShiftSession {
  id: string;
  agentUserId: string;
  agentName: string;
  agentUsername: string;
  isCurrentlyOnDuty: boolean;
  status: 'on_duty' | 'ended' | 'logged_in' | 'logged_out';
  loginAt: string | null;
  onDutyAt: string | null;
  endShiftAt: string | null;
  logoutAt: string | null;
  durationSeconds: number | null;
  actorName: string | null;
  note: string | null;
}

export type CxShiftReportScope = 'team' | 'agent';
export type CxMyIconContactedMetricSource = 'connected_calls' | 'myicon_users';

export interface CxShiftReportTemplateConfig {
  teamLabel: string;
  includeExistingSurvey: boolean;
  includeVoipSurvey: boolean;
  includeMyIconLinkage: boolean;
  includeMyIconSatisfaction: boolean;
  includeVoipDailySatisfaction: boolean;
  includeNotes: boolean;
  trendDays: number;
  myIconContactedSource: CxMyIconContactedMetricSource;
  voipSinceDateLabel: string;
  voipCumulativeSuccess: number;
  voipCumulativeTotal: number;
  defaultNotes: string[];
  updatedAt?: string;
}

export interface CxShiftReportDailyPoint {
  dateKey: string;
  label: string;
  myIconLinkedCount: number;
  connectedCallCount: number;
  myIconUserCount: number;
  myIconSatisfiedCount: number;
  myIconUnsatisfiedCount: number;
  voipSatisfiedCount?: number;
  voipUnsatisfiedCount?: number;
}

export interface CxShiftReportData {
  reportDate: string;
  reportDateLabel: string;
  trendStartDate: string;
  trendEndDate: string;
  scope: CxShiftReportScope;
  agentId: string | null;
  agentName: string | null;
  batchId: string | null;
  existingSurvey: {
    aktivasiSuccess: number;
    aktivasiRespondensi: number;
    gangguanSuccess: number;
    gangguanRespondensi: number;
    totalSuccess: number;
    totalRespondensi: number;
  };
  voipSurvey?: {
    dailySuccess: number;
    dailyTotal: number;
    cumulativeSuccess: number;
    cumulativeTotal: number;
  };
  officerCount: number;
  officerNames: string[];
  dailyPoints: CxShiftReportDailyPoint[];
  templateConfig: CxShiftReportTemplateConfig;
}

export type CxMyIconVoipSatisfactionStatus = 'puas' | 'tidak_puas';

export interface CxMyIconVoipFormAnswers {
  formVersion?: 'myicon_voip_v1';
  cutOffFromSection?: string;
  namaOnlineCso?: string;
  namaPelanggan?: string;
  noTelepon?: string;
  idPelanggan?: string;
  idPermohonan?: string;
  sbu?: string;
  berhasilTerhubung?: 'Ya' | 'Tidak';
  greetingStatus?: 'Benar' | 'Salah';
  bersediaSurvei?: 'Bersedia' | 'Tidak bersedia' | 'Call terputus';
  bersediaDihubungiLain?: 'Ya' | 'Tidak' | 'Call terputus';
  waktuDihubungi?: string;
  kepuasanMyIcon?: 'Puas' | 'Tidak puas' | 'Call terputus';
  kendalaMyIconTidakPuas?: 'Ya' | 'Tidak' | 'Call terputus';
  jenisSmartphone?: 'Android' | 'IOS' | 'Call terputus';
  fiturBermanfaatMyIcon?: string;
  fiturBermanfaatMyIconLainnya?: string;
  pernahGunakanVoip?: 'Ya' | 'Tidak' | 'Call terputus';
  frekuensiVoip?:
    | 'Setiap Hari'
    | 'Sering (>= 3 kali/minggu)'
    | 'Jarang (< 3 kali/minggu)'
    | 'Call terputus';
  puasKualitasSuaraVoip?: 'Ya' | 'Tidak' | 'Call terputus';
  voipHematBiaya?: 'Ya' | 'Tidak' | 'Call terputus';
  kendalaVoip?: 'Ya' | 'Tidak' | 'Call terputus';
  detailKendala?: string;
  saranVoip?: string;
  saranMyIcon?: string;
  statusKelengkapan?: 'Lengkap' | 'Tidak lengkap';
  keteranganTambahan?: string;
  tindakLanjutAdvanceSolver?: string[];
}

export interface CxMyIconVoipSurveyRecord {
  id: string;
  agentUserId: string;
  agentName: string | null;
  customerName: string;
  customerPhone: string;
  idPelanggan: string;
  idPermohonan: string;
  sbu: string;
  callStatus: CxCallStatus;
  callOutcome: CxCallOutcome | null;
  myIconSatisfaction: CxMyIconVoipSatisfactionStatus | null;
  usedVoip: 'ya' | 'tidak' | null;
  voipSatisfaction: CxMyIconVoipSatisfactionStatus | null;
  statusKelengkapan: 'Lengkap' | 'Tidak lengkap' | null;
  agentNotes: string | null;
  callbackAt: string | null;
  formAnswers: CxMyIconVoipFormAnswers;
  formSubmittedAt: string;
  formUpdatedAt: string;
  formUpdatedByUserId: string | null;
  formUpdatedByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CxMyIconVoipSurveyStats {
  total: number;
  completed: number;
  callback: number;
  disconnected: number;
  connected: number;
  puasMyIcon: number;
  tidakPuasMyIcon: number;
  voipUsed: number;
  voipPuas: number;
  voipTidakPuas: number;
}

