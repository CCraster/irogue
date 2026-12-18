import { isChallengeModeId, MAX_ASCENSION_LEVEL, type ChallengeModeId, type RunState } from '../engine';
import type { StoragePort } from '../storageMigration';

export const CHALLENGE_RECORDS_KEY = 'irogue.challenges.v1';

export interface ChallengeModeRecord {
  clears: number;
  attempts: number;
  fastestTurns?: number;
  highestAscension: number;
  completedRunSeeds: number[];
  attemptedRunSeeds: number[];
}

export type ChallengeRecords = Partial<Record<ChallengeModeId, ChallengeModeRecord>>;

const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

export function sanitizeChallengeRecords(raw: unknown): ChallengeRecords {
  const result: ChallengeRecords = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [id, entry] of Object.entries(raw)) {
    if (!isChallengeModeId(id) || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const r = entry as Record<string, unknown>;
    if (
      !integer(r.clears, 0, 1000000) ||
      !integer(r.attempts, 0, 1000000) ||
      (r.fastestTurns !== undefined && !integer(r.fastestTurns, 1, 1000000)) ||
      !integer(r.highestAscension, 0, MAX_ASCENSION_LEVEL) ||
      !Array.isArray(r.completedRunSeeds) ||
      !r.completedRunSeeds.every(s => integer(s, 0, 0xffffffff)) ||
      new Set(r.completedRunSeeds).size !== r.completedRunSeeds.length ||
      r.clears !== r.completedRunSeeds.length ||
      !Array.isArray(r.attemptedRunSeeds) ||
      !r.attemptedRunSeeds.every(s => integer(s, 0, 0xffffffff)) ||
      new Set(r.attemptedRunSeeds).size !== r.attemptedRunSeeds.length ||
      r.attempts < r.clears
    ) continue;
    result[id] = {
      clears: r.clears,
      attempts: Math.max(r.attempts, r.attemptedRunSeeds.length),
      ...(r.fastestTurns !== undefined ? { fastestTurns: r.fastestTurns } : {}),
      highestAscension: r.highestAscension,
      completedRunSeeds: [...r.completedRunSeeds],
      attemptedRunSeeds: [...r.attemptedRunSeeds],
    };
  }
  return result;
}

export function loadChallengeRecords(storage?: StoragePort): ChallengeRecords {
  try {
    return sanitizeChallengeRecords(JSON.parse((storage ?? localStorage).getItem(CHALLENGE_RECORDS_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

export function saveChallengeRecords(records: ChallengeRecords, storage?: StoragePort): boolean {
  try {
    (storage ?? localStorage).setItem(CHALLENGE_RECORDS_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export function mergeChallengeRecords(a: ChallengeRecords, b: ChallengeRecords): ChallengeRecords {
  const out: ChallengeRecords = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<ChallengeModeId>) {
    const r1 = a[id];
    const r2 = b[id];
    if (!r1) { if (r2) out[id] = structuredClone(r2); continue; }
    if (!r2) { out[id] = structuredClone(r1); continue; }
    const completed = Array.from(new Set([...r1.completedRunSeeds, ...r2.completedRunSeeds]));
    const attempted = Array.from(new Set([...r1.attemptedRunSeeds, ...r2.attemptedRunSeeds, ...completed]));
    const fastest = r1.fastestTurns !== undefined && r2.fastestTurns !== undefined
      ? Math.min(r1.fastestTurns, r2.fastestTurns)
      : (r1.fastestTurns ?? r2.fastestTurns);
    out[id] = {
      clears: completed.length,
      attempts: Math.max(r1.attempts, r2.attempts, attempted.length),
      ...(fastest !== undefined ? { fastestTurns: fastest } : {}),
      highestAscension: Math.max(r1.highestAscension, r2.highestAscension),
      completedRunSeeds: completed,
      attemptedRunSeeds: attempted,
    };
  }
  return out;
}

/** 独立记录挑战模式成绩（按种子幂等去重），不污染普通战役通关或压测进阶解锁。 */
export function recordChallengeRunResult(run: RunState, storage?: StoragePort): boolean {
  if (!run.challengeMode || (run.status !== 'victory' && run.status !== 'defeat')) return true;
  const mode = run.challengeMode;
  const records = loadChallengeRecords(storage);
  const prev = records[mode] ?? {
    clears: 0,
    attempts: 0,
    highestAscension: 0,
    completedRunSeeds: [],
    attemptedRunSeeds: [],
  };
  const alreadyAttempted = prev.attemptedRunSeeds.includes(run.seed);
  const alreadyCleared = prev.completedRunSeeds.includes(run.seed);
  if (alreadyAttempted && (run.status !== 'victory' || alreadyCleared)) return true;

  const attemptedRunSeeds = alreadyAttempted ? prev.attemptedRunSeeds : [...prev.attemptedRunSeeds, run.seed];
  const completedRunSeeds = run.status === 'victory' && !alreadyCleared
    ? [...prev.completedRunSeeds, run.seed]
    : prev.completedRunSeeds;
  const turns = run.totalBattleTurns;
  const fastestTurns = run.status === 'victory' && typeof turns === 'number' && turns >= 1
    ? Math.min(prev.fastestTurns ?? turns, turns)
    : prev.fastestTurns;

  records[mode] = {
    clears: completedRunSeeds.length,
    attempts: Math.max(prev.attempts + (alreadyAttempted ? 0 : 1), attemptedRunSeeds.length),
    ...(fastestTurns !== undefined ? { fastestTurns } : {}),
    highestAscension: run.status === 'victory'
      ? Math.max(prev.highestAscension, run.ascensionLevel ?? 0)
      : prev.highestAscension,
    completedRunSeeds,
    attemptedRunSeeds,
  };
  return saveChallengeRecords(records, storage);
}
