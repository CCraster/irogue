import { CAMPAIGNS, isCampaignId, isCampaignUnlocked, type CampaignId, type RunState } from '../engine';
import type { StoragePort } from '../storageMigration';
export const CAMPAIGN_PROGRESS_KEY = 'irogue.campaigns.v1';
/** 旧版中途征程缺少完整回合数，通关计数正常累计，最快回合留待新征程建立。 */
export interface CampaignRecord { clears: number; fastestTurns?: number; highestAscension: number; completedRunSeeds: number[] }
export type CampaignProgress = Partial<Record<CampaignId, CampaignRecord>>;
const integer = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
export function loadCampaignProgress(storage?: StoragePort): CampaignProgress {
  try {
    const value: unknown = JSON.parse((storage ?? localStorage).getItem(CAMPAIGN_PROGRESS_KEY) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const result: CampaignProgress = {};
    for (const [id, record] of Object.entries(value)) {
      // 按章节独立校验：未来若下线或重构单个章节，其余合法章节通关记录完整保留。
      if (!isCampaignId(id) || !record || typeof record !== 'object' || Array.isArray(record)) continue;
      const r = record as Record<string, unknown>;
      if (!integer(r.clears, 1, 1000000) || (r.fastestTurns !== undefined && !integer(r.fastestTurns, 1, 1000000)) || !integer(r.highestAscension, 0, 5) ||
        !Array.isArray(r.completedRunSeeds) || !r.completedRunSeeds.every(seed => integer(seed, 0, 0xffffffff)) ||
        new Set(r.completedRunSeeds).size !== r.completedRunSeeds.length || r.clears !== r.completedRunSeeds.length) continue;
      result[id] = { clears: r.clears, ...(r.fastestTurns !== undefined ? { fastestTurns: r.fastestTurns as number } : {}), highestAscension: r.highestAscension, completedRunSeeds: r.completedRunSeeds };
    }
    return result;
  } catch { return {}; }
}
export function saveCampaignProgress(progress: CampaignProgress, storage?: StoragePort): boolean {
  try { (storage ?? localStorage).setItem(CAMPAIGN_PROGRESS_KEY, JSON.stringify(progress)); return true; } catch { return false; }
}
export function clearedCampaignIds(progress: CampaignProgress): CampaignId[] { return CAMPAIGNS.filter(c => (progress[c.id]?.clears ?? 0) > 0).map(c => c.id); }
export function campaignUnlocked(id: CampaignId, progress: CampaignProgress, debug = false): boolean { return isCampaignUnlocked(id, clearedCampaignIds(progress), debug); }
/** 通关页刷新和 React effect 重入按征程种子去重。 */
export function recordCampaignClear(run: RunState, storage?: StoragePort): boolean {
  if (run.status !== 'victory') throw new Error('Campaign has not been cleared');
  const progress = loadCampaignProgress(storage), previous = progress[run.campaignId];
  if (previous?.completedRunSeeds.includes(run.seed)) return true;
  const turns = run.totalBattleTurns;
  if (turns !== undefined && !integer(turns, 1, 1000000)) throw new Error('Missing campaign battle turns');
  progress[run.campaignId] = { clears: (previous?.clears ?? 0) + 1, ...(turns !== undefined ? { fastestTurns: Math.min(previous?.fastestTurns ?? turns, turns) } : previous?.fastestTurns !== undefined ? { fastestTurns: previous.fastestTurns } : {}),
    highestAscension: Math.max(previous?.highestAscension ?? 0, run.ascensionLevel ?? 0), completedRunSeeds: [...(previous?.completedRunSeeds ?? []), run.seed] };
  try { (storage ?? localStorage).setItem(CAMPAIGN_PROGRESS_KEY, JSON.stringify(progress)); return true; } catch { return false; }
}
