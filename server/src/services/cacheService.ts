import type { ParsedSpreadsheetData } from '../types/domain.js';

export interface CachedWorksheetEntry {
  data: ParsedSpreadsheetData;
  sourceUrl: string;
  usedFallback: boolean;
  fetchedAt: string;
  expiresAt: number;
}

export class WorksheetCacheService {
  private readonly store = new Map<string, CachedWorksheetEntry>();
  private readonly ttlMs: number;

  constructor(ttlMs = 10000) {
    this.ttlMs = ttlMs;
  }

  private key(connectionId: string, worksheetId: string): string {
    return `${connectionId}::${worksheetId}`;
  }

  get(connectionId: string, worksheetId: string): CachedWorksheetEntry | null {
    const entry = this.store.get(this.key(connectionId, worksheetId));
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      return null;
    }
    return entry;
  }

  getStale(connectionId: string, worksheetId: string): CachedWorksheetEntry | null {
    return this.store.get(this.key(connectionId, worksheetId)) ?? null;
  }

  set(
    connectionId: string,
    worksheetId: string,
    payload: {
      data: ParsedSpreadsheetData;
      sourceUrl: string;
      usedFallback: boolean;
      fetchedAt: string;
    },
  ): void {
    this.store.set(this.key(connectionId, worksheetId), {
      ...payload,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  invalidateConnection(connectionId: string): void {
    for (const k of this.store.keys()) {
      if (k.startsWith(`${connectionId}::`)) {
        this.store.delete(k);
      }
    }
  }

  invalidateWorksheet(connectionId: string, worksheetId: string): void {
    this.store.delete(this.key(connectionId, worksheetId));
  }
}
