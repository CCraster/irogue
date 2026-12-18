import { compareDailyResults, isValidDailyDate, type DailyAttemptResult, type RunState } from '../engine';
import type { StoragePort } from '../storageMigration';

export const DAILY_RECORDS_KEY = 'irogue.daily.v1';
const MAX_DAILY_RECORDS = 400;

export interface DailyDateRecord {
  date: string;
  attempts: number;
  firstClearAt?: number;
  best: DailyAttemptResult;
  settledRunSeeds: number[];
  lastRecordedSignature?: string;
}

export type DailyRecords = Record<string, DailyDateRecord>;

const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

function validAttempt(raw: unknown): raw is DailyAttemptResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return typeof r.won === 'boolean' &&
    integer(r.layer, 1, 10) &&
    integer(r.elitesDefeated, 0, 10) &&
    integer(r.totalTurns, 0, 1000000) &&
    integer(r.remainingHp, 0, 1000);
}

export function sanitizeDailyRecords(raw: unknown): DailyRecords {
  const result: DailyRecords = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  const dates = Object.keys(raw).filter(isValidDailyDate).sort().slice(-MAX_DAILY_RECORDS);
  for (const date of dates) {
    const entry = (raw as Record<string, unknown>)[date];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const r = entry as Record<string, unknown>;
    if (
      r.date !== date ||
      !integer(r.attempts, 1, 1000000) ||
      (r.firstClearAt !== undefined && (typeof r.firstClearAt !== 'number' || !Number.isFinite(r.firstClearAt) || r.firstClearAt <= 0)) ||
      !validAttempt(r.best) ||
      !Array.isArray(r.settledRunSeeds) ||
      !r.settledRunSeeds.every(s => integer(s, 0, 0xffffffff)) ||
      new Set(r.settledRunSeeds).size !== r.settledRunSeeds.length
    ) continue;
    result[date] = {
      date,
      attempts: Math.max(r.attempts, r.settledRunSeeds.length),
      ...(r.firstClearAt !== undefined ? { firstClearAt: r.firstClearAt } : {}),
      best: { ...r.best },
      settledRunSeeds: [...r.settledRunSeeds],
      ...(typeof r.lastRecordedSignature === 'string' && r.lastRecordedSignature.length > 0 && r.lastRecordedSignature.length <= 240
        ? { lastRecordedSignature: r.lastRecordedSignature }
        : {}),
    };
  }
  return result;
}

export function loadDailyRecords(storage?: StoragePort): DailyRecords {
  try {
    return sanitizeDailyRecords(JSON.parse((storage ?? localStorage).getItem(DAILY_RECORDS_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

export function saveDailyRecords(records: DailyRecords, storage?: StoragePort): boolean {
  try {
    const trimmed = sanitizeDailyRecords(records);
    (storage ?? localStorage).setItem(DAILY_RECORDS_KEY, JSON.stringify(trimmed));
    return true;
  } catch {
    return false;
  }
}

export function mergeDailyRecords(a: DailyRecords, b: DailyRecords, activeRun?: RunState | null): DailyRecords {
  const out: DailyRecords = {};
  const dates = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).filter(isValidDailyDate).sort().slice(-MAX_DAILY_RECORDS);
  const activeDailyDate = activeRun?.dailyDate && isValidDailyDate(activeRun.dailyDate) ? activeRun.dailyDate : undefined;
  const activeIsSettled = !!activeRun && (activeRun.status === 'victory' || activeRun.status === 'defeat');
  const activeSettledSig = activeDailyDate && activeIsSettled && activeRun ? dailyOutcomeSignature(activeRun) : undefined;
  const resolveSignature = (date: string, s1?: string, s2?: string): string | undefined => {
    if (activeDailyDate === date) {
      // 进行中的每日征程必须保持签名已清除，避免合并旧备份把上次结算签名写回并吞掉本局新尝试；
      // 已结算征程仅在任一端已记录完全一致的签名时保留，确保刷新终局不重复累计。
      if (!activeIsSettled) return undefined;
      return activeSettledSig && (s1 === activeSettledSig || s2 === activeSettledSig) ? activeSettledSig : undefined;
    }
    if (s1 && s1 === s2) return s1;
    return s1 ?? s2;
  };
  for (const date of dates) {
    const r1 = a[date];
    const r2 = b[date];
    if (!r1 || !r2) {
      const single = r1 ?? r2;
      if (!single) continue;
      const cloned = structuredClone(single);
      const sig = resolveSignature(date, r1?.lastRecordedSignature, r2?.lastRecordedSignature);
      if (sig) cloned.lastRecordedSignature = sig;
      else delete cloned.lastRecordedSignature;
      out[date] = cloned;
      continue;
    }
    const seeds = Array.from(new Set([...r1.settledRunSeeds, ...r2.settledRunSeeds]));
    const best = compareDailyResults(r1.best, r2.best) >= 0 ? { ...r1.best } : { ...r2.best };
    const firstClearAt = r1.firstClearAt !== undefined && r2.firstClearAt !== undefined
      ? Math.min(r1.firstClearAt, r2.firstClearAt)
      : (r1.firstClearAt ?? r2.firstClearAt);
    const lastRecordedSignature = resolveSignature(date, r1.lastRecordedSignature, r2.lastRecordedSignature);
    out[date] = {
      date,
      attempts: Math.max(r1.attempts, r2.attempts, seeds.length),
      ...(firstClearAt !== undefined ? { firstClearAt } : {}),
      best,
      settledRunSeeds: seeds,
      ...(lastRecordedSignature ? { lastRecordedSignature } : {}),
    };
  }
  return out;
}

export function extractDailyAttemptFromRun(run: RunState): DailyAttemptResult {
  const elitesDefeated = run.visitedNodeIds.filter(id => {
    const node = run.map.nodes.find(n => n.id === id);
    return node?.type === 'elite' && !!node.encounterId && run.defeatedEncounterIds.includes(node.encounterId);
  }).length;
  return {
    won: run.status === 'victory',
    layer: run.stage,
    elitesDefeated,
    totalTurns: run.totalBattleTurns ?? 0,
    remainingHp: run.playerHp,
  };
}

export function dailyOutcomeSignature(run: RunState): string {
  return JSON.stringify([
    run.seed,
    run.status,
    run.stage,
    run.totalBattleTurns ?? 0,
    run.playerHp,
    run.visitedNodeIds.join(','),
    run.defeatedEncounterIds.length,
  ]);
}

/** 开始新一轮当日固定种子挑战时清除上次结算签名，确保同日重打即使战果数值相同也计为新尝试。 */
export function markDailyAttemptStarted(date: string, storage?: StoragePort): boolean {
  if (!isValidDailyDate(date)) return true;
  const records = loadDailyRecords(storage);
  const prev = records[date];
  if (!prev || prev.lastRecordedSignature === undefined) return true;
  const { lastRecordedSignature: _, ...rest } = prev;
  records[date] = rest;
  return saveDailyRecords(records, storage);
}

/** 每日挑战成绩严格归属开局日期 run.dailyDate（跨日续玩不篡改归属日）；同日允许同种子反复冲击，刷新同结算页幂等不重复累计。 */
export function recordDailyRunResult(run: RunState, storage?: StoragePort, now = Date.now()): boolean {
  if (!run.dailyDate || !isValidDailyDate(run.dailyDate) || (run.status !== 'victory' && run.status !== 'defeat')) {
    return true;
  }
  const date = run.dailyDate;
  const records = loadDailyRecords(storage);
  const prev = records[date];
  const sig = dailyOutcomeSignature(run);
  if (prev?.lastRecordedSignature === sig) return true;

  const attempt = extractDailyAttemptFromRun(run);
  const settledRunSeeds = prev
    ? (prev.settledRunSeeds.includes(run.seed) ? prev.settledRunSeeds : [...prev.settledRunSeeds, run.seed])
    : [run.seed];
  if (!prev) {
    records[date] = {
      date,
      attempts: 1,
      ...(attempt.won ? { firstClearAt: now } : {}),
      best: attempt,
      settledRunSeeds,
      lastRecordedSignature: sig,
    };
  } else {
    const best = compareDailyResults(attempt, prev.best) > 0 ? attempt : prev.best;
    records[date] = {
      date,
      attempts: prev.attempts + 1,
      ...(prev.firstClearAt !== undefined ? { firstClearAt: prev.firstClearAt } : attempt.won ? { firstClearAt: now } : {}),
      best,
      settledRunSeeds,
      lastRecordedSignature: sig,
    };
  }
  return saveDailyRecords(records, storage);
}
