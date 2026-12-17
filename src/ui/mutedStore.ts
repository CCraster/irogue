import { loadMigrated, type StoragePort } from '../storageMigration';
export const MUTED_KEY = 'irogue.muted.v1';
export function loadMuted(storage?: StoragePort): boolean {
  try { return loadMigrated(storage ?? localStorage, MUTED_KEY, 'deck-rogue.muted', value => typeof value === 'boolean' ? value : undefined) ?? false; } catch { return false; }
}
export function saveMuted(value: boolean, storage?: StoragePort): boolean {
  try { (storage ?? localStorage).setItem(MUTED_KEY, JSON.stringify(value)); return true; } catch { return false; }
}
