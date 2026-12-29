import type {
  CxSbuTargetConfig,
  CxSbuTargetRowConfig,
} from '../types/domain.js';

export interface CxMandatorySbuSeed {
  sbu: string;
  hcCount: number;
  targetSampling: number;
  targetSuccessCall: number;
}

/**
 * Mandatory 10-SBU baselines matching the official CX monitoring reference tables:
 * Total HC = 522.741, Target Sampling = 200 per category (400 combined), Target Success Call = 27.
 */
export const CX_MANDATORY_SBU_SEEDS: readonly CxMandatorySbuSeed[] = [
  { sbu: 'Bali dan Nusa Tenggara', hcCount: 42609, targetSampling: 16, targetSuccessCall: 2 },
  { sbu: 'Indonesia Bagian Timur', hcCount: 37543, targetSampling: 15, targetSuccessCall: 2 },
  { sbu: 'Jakarta dan Banten', hcCount: 65123, targetSampling: 25, targetSuccessCall: 4 },
  { sbu: 'Jawa Barat', hcCount: 57631, targetSampling: 22, targetSuccessCall: 3 },
  { sbu: 'Jawa Tengah', hcCount: 44649, targetSampling: 17, targetSuccessCall: 2 },
  { sbu: 'Jawa Timur', hcCount: 75791, targetSampling: 29, targetSuccessCall: 4 },
  { sbu: 'Kalimantan', hcCount: 43123, targetSampling: 16, targetSuccessCall: 2 },
  { sbu: 'Sumatera Selatan', hcCount: 57951, targetSampling: 22, targetSuccessCall: 3 },
  { sbu: 'Sumatera Tengah', hcCount: 49958, targetSampling: 19, targetSuccessCall: 3 },
  { sbu: 'Sumatera Utara', hcCount: 48363, targetSampling: 19, targetSuccessCall: 2 },
] as const;

export const DEFAULT_MYICON_BASELINE_CONNECTED = 0;

/**
 * Maps raw Excel `namasbu` / `sbu` strings (e.g. `SULAWESI & INDONESIA TIMUR`,
 * `JAWA BAGIAN BARAT`) onto the 10 canonical SBU names.
 */
export function normalizeCxSbuName(rawSbu?: string | null): string | null {
  const val = (rawSbu ?? '').trim().toLowerCase();
  if (!val || val === '-') return null;

  if (val.includes('jakarta') || val.includes('banten')) return 'Jakarta dan Banten';
  if (val.includes('jawa barat') || val.includes('jawa bagian barat') || val === 'jabar') {
    return 'Jawa Barat';
  }
  if (val.includes('jawa tengah') || val.includes('jawa bagian tengah') || val === 'jateng') {
    return 'Jawa Tengah';
  }
  if (val.includes('jawa timur') || val.includes('jawa bagian timur') || val === 'jatim') {
    return 'Jawa Timur';
  }
  if (val.includes('bali') || val.includes('nusa')) return 'Bali dan Nusa Tenggara';
  if (
    val.includes('indonesia bagian timur') ||
    val.includes('indonesia timur') ||
    val.includes('sulawesi') ||
    val.includes('papua') ||
    val.includes('maluku') ||
    val.includes('timur')
  ) {
    return 'Indonesia Bagian Timur';
  }
  if (
    val.includes('sumatera utara') ||
    val.includes('sumatera bagian utara') ||
    val.includes('sumbagut')
  ) {
    return 'Sumatera Utara';
  }
  if (
    val.includes('sumatera tengah') ||
    val.includes('sumatera bagian tengah') ||
    val.includes('sumbagteng')
  ) {
    return 'Sumatera Tengah';
  }
  if (
    val.includes('sumatera selatan') ||
    val.includes('sumatera bagian selatan') ||
    val.includes('sumbagsel')
  ) {
    return 'Sumatera Selatan';
  }
  if (val.includes('kalimantan')) return 'Kalimantan';
  if (val.includes('barat')) return 'Jawa Barat';
  return null;
}

export function buildDefaultSbuTargetConfig(): CxSbuTargetConfig {
  return {
    myIconBaselineConnected: DEFAULT_MYICON_BASELINE_CONNECTED,
    rows: CX_MANDATORY_SBU_SEEDS.map((seed) => ({
      sbu: seed.sbu,
      hcCount: seed.hcCount,
      aktivasiTargetSampling: seed.targetSampling,
      gangguanTargetSampling: seed.targetSampling,
      aktivasiTargetSuccessCall: seed.targetSuccessCall,
      gangguanTargetSuccessCall: seed.targetSuccessCall,
      combinedTargetSuccessCall: seed.targetSuccessCall,
    })),
  };
}

function clampNonNegInt(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(10_000_000, Math.round(n));
}

/**
 * Normalizes custom SBU target settings while preserving all 10 mandatory SBU rows.
 */
export function normalizeSbuTargetConfig(raw: unknown): CxSbuTargetConfig {
  const defaults = buildDefaultSbuTargetConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;

  const rowMap = new Map<string, CxSbuTargetRowConfig>();
  if (Array.isArray(obj.rows)) {
    for (const item of obj.rows) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const canonical = normalizeCxSbuName(typeof r.sbu === 'string' ? r.sbu : '');
      if (canonical && !rowMap.has(canonical)) {
        const def = defaults.rows.find((d) => d.sbu === canonical)!;
        rowMap.set(canonical, {
          sbu: canonical,
          hcCount: clampNonNegInt(r.hcCount, def.hcCount),
          aktivasiTargetSampling: clampNonNegInt(
            r.aktivasiTargetSampling,
            def.aktivasiTargetSampling,
          ),
          gangguanTargetSampling: clampNonNegInt(
            r.gangguanTargetSampling,
            def.gangguanTargetSampling,
          ),
          aktivasiTargetSuccessCall: clampNonNegInt(
            r.aktivasiTargetSuccessCall,
            def.aktivasiTargetSuccessCall,
          ),
          gangguanTargetSuccessCall: clampNonNegInt(
            r.gangguanTargetSuccessCall,
            def.gangguanTargetSuccessCall,
          ),
          combinedTargetSuccessCall: clampNonNegInt(
            r.combinedTargetSuccessCall,
            def.combinedTargetSuccessCall,
          ),
        });
      }
    }
  }

  return {
    myIconBaselineConnected: clampNonNegInt(
      obj.myIconBaselineConnected,
      defaults.myIconBaselineConnected,
    ),
    rows: defaults.rows.map((def) => rowMap.get(def.sbu) ?? def),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
  };
}
