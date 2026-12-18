export type RulesVersion = 0 | 1 | 2 | 3 | 4;

/** 当前新开征程默认写入的玩法规则版本；历史存档缺失该字段时按 0 处理。 */
export const CURRENT_RULES_VERSION: RulesVersion = 3;

export function isSupportedRulesVersion(value: unknown): value is RulesVersion {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= CURRENT_RULES_VERSION;
}

export function getRulesVersion(holder?: { rulesVersion?: RulesVersion } | null): RulesVersion {
  return holder?.rulesVersion ?? 0;
}

/** 系统负载与四张技术卡重做自规则版本 1 起生效。 */
export function hasSystemLoad(holder?: { rulesVersion?: RulesVersion } | null): boolean {
  return getRulesVersion(holder) >= 1;
}

/** 整数权重选牌、六件核心插件、十二张专项升级、第八版地图、预算经济与长期决策事件自规则版本 2 起生效。 */
export function hasWave1Rules(holder?: { rulesVersion?: RulesVersion } | null): boolean {
  return getRulesVersion(holder) >= 2;
}

/** 六套开局配置、四首领变体、三挑战模式、UTC+8 每日挑战与战后构筑故事统计自规则版本 3 起生效。 */
export function hasWave2Rules(holder?: { rulesVersion?: RulesVersion } | null): boolean {
  return getRulesVersion(holder) >= 3;
}

export interface ClassCombatRules {
  opsHeroPowerDamage: number;
  opsHeroPowerArmor: number;
  opsHeroPowerKillEnergy: number;
  opsFrozenBonusDamage: number;
  opsThirdSpellHeroDamage: number;
  resilienceHeroPowerArmor: number;
  resilienceHeroPowerHeal: number;
  resilienceHeroPowerEmptyHeal: number;
}

/** 职业技能与初始插件的规则版本化数值，供结算引擎、AI 与预判共用单一事实源。 */
export function getClassCombatRules(rulesVersion: RulesVersion): ClassCombatRules {
  if (rulesVersion >= 2) {
    return {
      opsHeroPowerDamage: 3,
      opsHeroPowerArmor: 1,
      opsHeroPowerKillEnergy: 1,
      opsFrozenBonusDamage: 2,
      opsThirdSpellHeroDamage: 2,
      resilienceHeroPowerArmor: 1,
      resilienceHeroPowerHeal: 0,
      resilienceHeroPowerEmptyHeal: 0,
    };
  }
  return {
    opsHeroPowerDamage: 2,
    opsHeroPowerArmor: 0,
    opsHeroPowerKillEnergy: 0,
    opsFrozenBonusDamage: 1,
    opsThirdSpellHeroDamage: 0,
    resilienceHeroPowerArmor: 0,
    resilienceHeroPowerHeal: 1,
    resilienceHeroPowerEmptyHeal: 2,
  };
}

/** 统计本回合实际被锁定的算力格数（包含常规过载与过载调度器透支债务）。 */
export function getLockedEnergyThisTurn(
  state: {
    player: { lockedEnergyThisTurn: number };
    enemy: { lockedEnergyThisTurn: number };
    coreRelic?: { overdraftLockedThisTurn?: number };
  },
  side: 'player' | 'enemy',
): number {
  return state[side].lockedEnergyThisTurn + (side === 'player' ? (state.coreRelic?.overdraftLockedThisTurn ?? 0) : 0);
}
