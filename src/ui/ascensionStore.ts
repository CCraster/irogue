import { loadMigrated } from '../storageMigration';
import { MAX_ASCENSION_LEVEL, type HeroClassId } from '../engine';

export const ASCENSION_KEY = 'irogue.ascension.v2';
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;

/** 本机解锁值属于外部数据；只有合法整数能作为可选难度。 */
export function loadAscension(storage?: StoragePort): number {
  try {
    const value: unknown = loadMigrated(storage ?? localStorage, ASCENSION_KEY, 'deck-rogue.ascension.v1', value => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_ASCENSION_LEVEL ? value : undefined);
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_ASCENSION_LEVEL ? value : 0;
  } catch { return 0; }
}
export function nextUnlockedLevel(highest: number, cleared: number): number {
  return Math.max(highest, Math.min(MAX_ASCENSION_LEVEL, cleared + 1));
}
export function saveAscension(highest: number, storage?: StoragePort): boolean {
  try { (storage ?? localStorage).setItem(ASCENSION_KEY, JSON.stringify(highest)); return true; } catch { return false; }
}

export const CLASS_RECORD_KEY = 'irogue.class-records.v1';
export type ClassRecords = Partial<Record<HeroClassId, number>>;
export function loadClassRecords(storage?: StoragePort): ClassRecords {
  try {
    const value: unknown = JSON.parse((storage ?? localStorage).getItem(CLASS_RECORD_KEY) ?? '{}');
    const next: ClassRecords = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return next;
    for (const id of ['concurrency', 'resilience', 'ops'] as const) {
      const n = (value as Record<string, unknown>)[id];
      if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_ASCENSION_LEVEL) next[id] = n;
    }
    return next;
  } catch { return {}; }
}
export function saveClassRecords(records: ClassRecords, storage?: StoragePort): boolean {
  try { (storage ?? localStorage).setItem(CLASS_RECORD_KEY, JSON.stringify(records)); return true; } catch { return false; }
}
export function recordClassClear(id: HeroClassId, level: number, storage?: StoragePort): boolean {
  const next = loadClassRecords(storage);
  next[id] = Math.max(next[id] ?? 0, level);
  return saveClassRecords(next, storage);
}
