import type { BattleState, ChallengeModeId, GameEvent, HeroClassId, LoadChangeReason, LoadState } from './types';

export const LOAD_MIN = 0;
export const LOAD_MAX = 10;
export const LOAD_START = 2;
export const LOAD_EXTREME_START = 5;
export const LOAD_HIGH_MIN = 6;
export const LOAD_HIGH_MAX = 9;
export const LOAD_PLAY_CARD_DELTA = 2;
export const LOAD_HERO_POWER_DELTA = -3;
export const LOAD_TURN_DECAY_DELTA = -1;
export const LOAD_MELTDOWN_DAMAGE = 3;
export const LOAD_EXTREME_MELTDOWN_DAMAGE = 5;
export const LOAD_MELTDOWN_RESET = 2;

export function getInitialLoadValue(challengeMode?: ChallengeModeId): number {
  return challengeMode === 'extreme_load' ? LOAD_EXTREME_START : LOAD_START;
}

export function getMeltdownDamage(challengeMode?: ChallengeModeId): number {
  return challengeMode === 'extreme_load' ? LOAD_EXTREME_MELTDOWN_DAMAGE : LOAD_MELTDOWN_DAMAGE;
}

export type LoadZone = 'stable' | 'high' | 'full';

export function clampLoad(value: number): number {
  return Math.max(LOAD_MIN, Math.min(LOAD_MAX, Math.trunc(value)));
}

export function getLoadZone(value: number): LoadZone {
  if (value >= LOAD_MAX) return 'full';
  if (value >= LOAD_HIGH_MIN) return 'high';
  return 'stable';
}

export function isHighLoad(value: number): boolean {
  return value >= LOAD_HIGH_MIN && value <= LOAD_HIGH_MAX;
}

export function isFullLoad(value: number): boolean {
  return value >= LOAD_MAX;
}

export function createInitialLoadState(initialValue: number = LOAD_START): LoadState {
  return {
    value: clampLoad(initialValue),
    classBonusUsed: false,
    playedDefIds: [],
    idempotentActive: false,
    pendingTransactions: [],
  };
}

/** 同名免载效果生效时，本回合同名牌仅首次手打产生基础负载，不免除牌面明示的额外负载变化。 */
export function getPlayCardBaseLoadDelta(load: LoadState, defId: string): number {
  if (load.idempotentActive && load.playedDefIds.includes(defId)) return 0;
  return LOAD_PLAY_CARD_DELTA;
}

/** 统一写入并夹紧系统负载，实际数值发生变化时发出结构化 LOAD_CHANGED 事件。 */
export function applyLoadDelta(
  state: BattleState,
  delta: number,
  source: string,
  reason: LoadChangeReason,
  events: GameEvent[],
): number {
  if (!state.load || delta === 0) return 0;
  const before = state.load.value;
  const after = clampLoad(before + delta);
  if (after === before) return 0;
  state.load.value = after;
  events.push({ type: 'LOAD_CHANGED', before, after, delta: after - before, source, reason });
  return after - before;
}

export interface ClassLoadTraitRule {
  minLoad: number;
  maxLoad: number;
  energyGain?: number;
  armorGain?: number;
  shieldBreakBonusDamage?: number;
  loadReduction?: number;
  heroDamage?: number;
  fullBoardPowerAtkBonus?: number;
}

/** Theme-neutral numeric contract for class high-load traits (rulesVersion >= 1). */
export const CLASS_LOAD_TRAIT_RULES: Readonly<Record<HeroClassId, ClassLoadTraitRule>> = {
  concurrency: {
    minLoad: LOAD_HIGH_MIN,
    maxLoad: LOAD_HIGH_MAX,
    energyGain: 1,
    fullBoardPowerAtkBonus: 1,
  },
  resilience: {
    minLoad: LOAD_HIGH_MIN,
    maxLoad: LOAD_HIGH_MAX,
    armorGain: 1,
    shieldBreakBonusDamage: 1,
  },
  ops: {
    minLoad: LOAD_HIGH_MIN,
    maxLoad: LOAD_HIGH_MAX,
    loadReduction: 2,
    heroDamage: 2,
  },
};
