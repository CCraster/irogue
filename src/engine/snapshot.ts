import { CARDS_BY_ID, getEffectiveCardDef } from './cards';
import { BOSS_VARIANTS_BY_ID, isBossVariantId, isChallengeModeId, isLoadoutId, LOADOUTS_BY_ID } from './challenges';
import { ENCOUNTERS_BY_ID } from './encounters';
import { LOAD_MAX, LOAD_MIN } from './load';
import { CORE_RELIC_IDS, LOADOUT_STARTER_RELIC_IDS, RELICS_BY_ID } from './relics';
import { isEventSourcingEligibleSpell, MAX_BOARD_SIZE, MAX_HAND_SIZE, MAX_ENERGY } from './reducer';
import { isSupportedRulesVersion } from './rules';
import type { BattleLiveStats, BattleState, BossVariantRuntimeState, CardLabMod, CoreRelicState, LoadoutRuntimeState, RelicContribution, RulesVersion, Side } from './types';

const integer = (value: unknown, min = 0, max = 1000000): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const record = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return false;
  return Object.values(Object.getOwnPropertyDescriptors(value)).every(property => 'value' in property);
};
const fields = (value: Record<string, unknown>, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));
const flag = (value: unknown) => typeof value === 'boolean';
const list = (value: unknown, max: number): value is unknown[] => Array.isArray(value) && value.length <= max &&
  Object.keys(value).length === value.length;
const keywords = ['taunt', 'shield', 'rush', 'onPlay', 'onDeath', 'freeze', 'overload'];
const fsmStates = ['idle', 'ready', 'completed'];

function validLoadState(value: unknown): value is {
  value: number;
  classBonusUsed: boolean;
  playedDefIds: string[];
  idempotentActive: boolean;
  pendingTransactions: { upgraded: boolean }[];
} {
  if (!record(value) || !fields(value, ['value', 'classBonusUsed', 'playedDefIds', 'idempotentActive', 'pendingTransactions']) ||
    !integer(value.value, LOAD_MIN, LOAD_MAX) || !flag(value.classBonusUsed) || !flag(value.idempotentActive) ||
    !list(value.playedDefIds, 200) || !value.playedDefIds.every(id => typeof id === 'string' && Object.hasOwn(CARDS_BY_ID, id)) ||
    new Set(value.playedDefIds).size !== value.playedDefIds.length ||
    !list(value.pendingTransactions, 50)) return false;
  return value.pendingTransactions.every(tx => record(tx) && fields(tx, ['upgraded']) && flag(tx.upgraded));
}

export function validCardLabMod(
  value: unknown,
  defId?: string,
  upgraded = false,
  rv: RulesVersion = 2,
): value is CardLabMod {
  if (!record(value)) return false;
  if (value.kind === 'cost_minus_1') {
    if (!fields(value, ['kind'])) return false;
    if (defId) {
      const base = CARDS_BY_ID[defId];
      if (!base || base.cost < 2) return false;
      const preLabDef = getEffectiveCardDef(defId, upgraded, rv);
      if (preLabDef.cost < 2) return false;
    }
    return true;
  }
  if (value.kind === 'keyword') {
    if (!fields(value, ['kind', 'keyword']) || (value.keyword !== 'rush' && value.keyword !== 'taunt')) return false;
    if (defId) {
      const base = CARDS_BY_ID[defId];
      if (!base || base.type !== 'unit' || base.isToken) return false;
      const preLabDef = getEffectiveCardDef(defId, upgraded, rv);
      if (preLabDef.keywords.includes(value.keyword)) return false;
    }
    return true;
  }
  return false;
}

function validTarget(value: unknown): boolean {
  if (!record(value)) return false;
  if (value.kind === 'hero') return fields(value, ['kind', 'side']) && (value.side === 'player' || value.side === 'enemy');
  if (value.kind === 'unit') return fields(value, ['kind', 'uid']) && typeof value.uid === 'string' && /^entity_[1-9]\d*$/.test(value.uid);
  return false;
}

function validCoreRelicState(value: unknown, relicIds: readonly string[], rv: RulesVersion): value is CoreRelicState {
  if (!record(value) || !fields(value, [
    'gcTriggers', 'allyDeathsTotal', 'lastNonTokenAllyDead',
    'eventSourcingUsedThisTurn', 'firstEligibleSpellThisTurn',
    'occUsedThisTurn', 'occBuffSourcesByUnit',
    'activeClusterUsed', 'overloadSchedulerUsedThisTurn',
    'hotColdUsedThisTurn', 'reflectorLoadUsedThisTurn',
    'overdraftLockedNextTurn', 'overdraftLockedThisTurn',
    'turn2EnergyPenalty', 'firstCardExtraLoad',
    'enemyFirstPowerCdReduction', 'enemyFirstPowerCdConsumed',
    'firstDrawDiscountedUids',
  ])) return false;
  const has = (id: string) => relicIds.includes(id);
  if (!integer(value.gcTriggers, 0, 2) || !integer(value.allyDeathsTotal, 0, 10000)) return false;
  if (!has('relic_gc_collector') && value.gcTriggers !== 0) return false;
  if (value.allyDeathsTotal < value.gcTriggers * 3) return false;
  if (value.lastNonTokenAllyDead !== undefined) {
    const dead = value.lastNonTokenAllyDead;
    if (!record(dead) || !fields(dead, ['defId', 'upgraded', 'labMod']) ||
      typeof dead.defId !== 'string' || !Object.hasOwn(CARDS_BY_ID, dead.defId) ||
      CARDS_BY_ID[dead.defId].type !== 'unit' || CARDS_BY_ID[dead.defId].isToken ||
      (dead.upgraded !== undefined && !flag(dead.upgraded)) ||
      (dead.labMod !== undefined && !validCardLabMod(dead.labMod, dead.defId, !!dead.upgraded, rv))) return false;
  }
  if (!flag(value.eventSourcingUsedThisTurn)) return false;
  if (!has('relic_event_sourcing') && value.eventSourcingUsedThisTurn) return false;
  if (value.firstEligibleSpellThisTurn !== undefined) {
    const rec = value.firstEligibleSpellThisTurn;
    if (!record(rec) || !fields(rec, ['cardUid', 'defId', 'upgraded', 'target']) ||
      typeof rec.cardUid !== 'string' || !/^entity_[1-9]\d*$/.test(rec.cardUid) ||
      typeof rec.defId !== 'string' || !Object.hasOwn(CARDS_BY_ID, rec.defId) ||
      CARDS_BY_ID[rec.defId].type !== 'spell' ||
      (rec.upgraded !== undefined && !flag(rec.upgraded)) ||
      (rec.target !== undefined && !validTarget(rec.target))) return false;
    if (!isEventSourcingEligibleSpell(getEffectiveCardDef(rec.defId, !!rec.upgraded, rv))) return false;
  }
  if (!flag(value.occUsedThisTurn) || !record(value.occBuffSourcesByUnit)) return false;
  if (!has('relic_occ_amplifier') && (value.occUsedThisTurn || Object.keys(value.occBuffSourcesByUnit).length > 0)) return false;
  const occEntries = Object.entries(value.occBuffSourcesByUnit);
  if (occEntries.length > 32) return false;
  for (const [unitUid, sources] of occEntries) {
    if (!/^entity_[1-9]\d*$/.test(unitUid) || !list(sources, 32) ||
      !sources.every(s => typeof s === 'string' && s.length > 0) ||
      new Set(sources).size !== sources.length) return false;
  }
  if (!['activeClusterUsed', 'overloadSchedulerUsedThisTurn', 'hotColdUsedThisTurn', 'reflectorLoadUsedThisTurn'].every(k => flag(value[k]))) return false;
  if (!has('relic_active_active_cluster') && value.activeClusterUsed) return false;
  if (!has('relic_hot_cold_migration') && value.hotColdUsedThisTurn) return false;
  if (!has('relic_overload_scheduler') && (value.overloadSchedulerUsedThisTurn || value.overdraftLockedNextTurn !== 0 || value.overdraftLockedThisTurn !== 0)) return false;
  if (!integer(value.overdraftLockedNextTurn, 0, 2) || !integer(value.overdraftLockedThisTurn, 0, 2)) return false;
  if (value.overdraftLockedNextTurn > 0 && !value.overloadSchedulerUsedThisTurn) return false;
  if (value.turn2EnergyPenalty !== undefined && !integer(value.turn2EnergyPenalty, 0, 2)) return false;
  if (value.firstCardExtraLoad !== undefined && !integer(value.firstCardExtraLoad, 0, 3)) return false;
  if (value.enemyFirstPowerCdReduction !== undefined && !integer(value.enemyFirstPowerCdReduction, 0, 2)) return false;
  if (value.enemyFirstPowerCdConsumed !== undefined && !flag(value.enemyFirstPowerCdConsumed)) return false;
  if (value.firstDrawDiscountedUids !== undefined && (!list(value.firstDrawDiscountedUids, 100) ||
    !value.firstDrawDiscountedUids.every(id => typeof id === 'string'))) return false;
  return true;
}

export function validRelicMetrics(value: unknown): value is Record<string, RelicContribution> {
  if (!record(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > Object.keys(RELICS_BY_ID).length) return false;
  for (const [id, m] of entries) {
    if (!Object.hasOwn(RELICS_BY_ID, id) || !record(m) ||
      !fields(m, ['triggers', 'damage', 'heal', 'draw', 'energySaved', 'overdrafted', 'armor']) ||
      !integer(m.triggers, 0, 100000) ||
      (m.damage !== undefined && !integer(m.damage, 0, 1000000)) ||
      (m.heal !== undefined && !integer(m.heal, 0, 1000000)) ||
      (m.draw !== undefined && !integer(m.draw, 0, 100000)) ||
      (m.energySaved !== undefined && !integer(m.energySaved, 0, 100000)) ||
      (m.overdrafted !== undefined && !integer(m.overdrafted, 0, 100000)) ||
      (m.armor !== undefined && !integer(m.armor, 0, 1000000))) return false;
  }
  return true;
}

const VALID_BRANCH_NAMES = new Set(['铺场扩容', '回收联动', '破盾反击', '叠甲重炮', '冰冻碎甲', '脚本连招']);

export function validBranchCounts(value: unknown): value is Record<string, number> {
  if (!record(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > VALID_BRANCH_NAMES.size) return false;
  return entries.every(([k, v]) => VALID_BRANCH_NAMES.has(k) && integer(v, 0, 1000000));
}

export function validBattleLiveStats(value: unknown): value is BattleLiveStats {
  if (!record(value) || !fields(value, [
    'turnDamage', 'maxTurnDamage', 'maxTurnDamageTurn', 'maxCardsInTurn', 'maxCardsInTurnTurn', 'peakLoad', 'meltdownCount',
    'allyDeaths', 'shieldBreaks', 'enemyFreezes', 'spellsCast', 'totalArmorGained',
    'minPlayerHp', 'dippedBelowQuarterHp', 'relicMetrics', 'branchCounts',
  ])) return false;
  return integer(value.turnDamage, 0, 1000000) &&
    integer(value.maxTurnDamage, 0, 1000000) &&
    (value.maxTurnDamageTurn === undefined || integer(value.maxTurnDamageTurn, 1, 100000)) &&
    integer(value.maxCardsInTurn, 0, 10000) &&
    (value.maxCardsInTurnTurn === undefined || integer(value.maxCardsInTurnTurn, 1, 100000)) &&
    integer(value.peakLoad, LOAD_MIN, LOAD_MAX) &&
    integer(value.meltdownCount, 0, 10000) &&
    integer(value.allyDeaths, 0, 100000) &&
    integer(value.shieldBreaks, 0, 100000) &&
    integer(value.enemyFreezes, 0, 100000) &&
    integer(value.spellsCast, 0, 100000) &&
    integer(value.totalArmorGained, 0, 1000000) &&
    integer(value.minPlayerHp, 0, 1000) &&
    flag(value.dippedBelowQuarterHp) &&
    validRelicMetrics(value.relicMetrics) &&
    validBranchCounts(value.branchCounts);
}

function validLoadoutState(
  value: unknown,
  loadoutId: string,
  relicIds: readonly string[],
  activeSide: string,
  playerHeroPowerUsedThisTurn: boolean,
): value is LoadoutRuntimeState {
  if (!record(value) ||
    !fields(value, ['recycleUsedThisTurn', 'counterUsedThisTurn', 'scriptUsedThisTurn', 'nextSpellDiscountThisTurn']) ||
    !flag(value.recycleUsedThisTurn) ||
    !flag(value.counterUsedThisTurn) ||
    !flag(value.scriptUsedThisTurn) ||
    (value.nextSpellDiscountThisTurn !== 0 && value.nextSpellDiscountThisTurn !== 2)) return false;
  if (value.recycleUsedThisTurn && !relicIds.includes('relic_loadout_recycle')) return false;
  if (value.counterUsedThisTurn && !relicIds.includes('relic_loadout_counter')) return false;
  if (value.scriptUsedThisTurn && !relicIds.includes('relic_loadout_script')) return false;
  if (value.nextSpellDiscountThisTurn > 0 && (loadoutId !== 'ops_script' || activeSide !== 'player' || !playerHeroPowerUsedThisTurn)) return false;
  return true;
}

function validBossVariantState(
  value: unknown,
  bossVariantId: string,
  enemyPhaseTwoTriggered: boolean,
): value is BossVariantRuntimeState {
  if (!record(value) ||
    !fields(value, ['dualWriteShieldUsed', 'chaosShiftEnemyTurns']) ||
    !flag(value.dualWriteShieldUsed) ||
    !integer(value.chaosShiftEnemyTurns, 0, 10000)) return false;
  if (value.dualWriteShieldUsed && (bossVariantId !== 'partition_dual_write' || !enemyPhaseTwoTriggered)) return false;
  if (value.chaosShiftEnemyTurns > 0 && (bossVariantId !== 'chaos_adaptive_shift' || !enemyPhaseTwoTriggered)) return false;
  return true;
}

/** 外部实时快照边界。版本、嵌套对象、实体唯一性和结束状态一起验证；恶意访问器也返回 false。 */
export function isBattleState(value: unknown): value is BattleState {
  try {
    if (!record(value) || !fields(value, ['version', 'rulesVersion', 'load', 'coreRelic', 'playerLoadoutId', 'bossVariantId', 'challengeMode',
      'loadoutState', 'bossVariantState', 'liveStats', 'turn', 'activeSide', 'phase', 'winner', 'player', 'enemy', 'relicIds',
      'cheatDeathUsed', 'encounterId', 'enemyPhaseTwoTriggered', 'enemyAdaptiveMode', 'nextUid', 'playerClassId', 'enemyPhaseTwoHpThreshold', 'mulliganDone']) ||
      value.version !== 1 || value.rulesVersion !== undefined && !isSupportedRulesVersion(value.rulesVersion) ||
      !integer(value.turn, 1) || !integer(value.nextUid, 1) ||
      typeof value.activeSide !== 'string' || !['player', 'enemy'].includes(value.activeSide) ||
      typeof value.phase !== 'string' || !['playing', 'ended'].includes(value.phase) ||
      ![null, 'player', 'enemy'].includes(value.winner as null) || typeof value.encounterId !== 'string' || !Object.hasOwn(ENCOUNTERS_BY_ID, value.encounterId) ||
      !flag(value.cheatDeathUsed) || !flag(value.enemyPhaseTwoTriggered) || value.mulliganDone !== undefined && !flag(value.mulliganDone) ||
      value.playerClassId !== undefined && (typeof value.playerClassId !== 'string' || !['concurrency', 'resilience', 'ops'].includes(value.playerClassId)) ||
      value.enemyPhaseTwoHpThreshold !== undefined && !integer(value.enemyPhaseTwoHpThreshold) ||
      !list(value.relicIds, Object.keys(RELICS_BY_ID).length) || !value.relicIds.every(id => typeof id === 'string' && Object.hasOwn(RELICS_BY_ID, id)) ||
      new Set(value.relicIds).size !== value.relicIds.length) return false;
    const rv: RulesVersion = (value.rulesVersion as RulesVersion | undefined) ?? 0;
    const relicIds = value.relicIds as string[];
    if (rv < 2 && relicIds.some(id => CORE_RELIC_IDS.includes(id))) return false;
    if (rv < 3 && (relicIds.some(id => LOADOUT_STARTER_RELIC_IDS.includes(id)) ||
      value.playerLoadoutId !== undefined || value.bossVariantId !== undefined || value.challengeMode !== undefined ||
      value.loadoutState !== undefined || value.bossVariantState !== undefined || value.liveStats !== undefined)) return false;
    if (rv >= 3) {
      const classId = (value.playerClassId as string | undefined) ?? 'concurrency';
      if (!isLoadoutId(value.playerLoadoutId) || LOADOUTS_BY_ID[value.playerLoadoutId].classId !== classId) return false;
      if (value.bossVariantId !== undefined) {
        if (!isBossVariantId(value.bossVariantId) || BOSS_VARIANTS_BY_ID[value.bossVariantId].encounterId !== value.encounterId) return false;
        if (!validBossVariantState(value.bossVariantState, value.bossVariantId, !!value.enemyPhaseTwoTriggered)) return false;
      } else if (value.bossVariantState !== undefined) return false;
      if (value.challengeMode !== undefined && !isChallengeModeId(value.challengeMode)) return false;
      const playerObj = record(value.player) ? value.player : undefined;
      if (!validLoadoutState(value.loadoutState, value.playerLoadoutId, relicIds, value.activeSide, playerObj?.heroPowerUsedThisTurn === true)) return false;
      if (!validBattleLiveStats(value.liveStats)) return false;
    }
    if (rv >= 1 ? !validLoadState(value.load) : value.load !== undefined) return false;
    if (rv >= 2 ? !validCoreRelicState(value.coreRelic, relicIds, rv) : value.coreRelic !== undefined) return false;
    const encounter = ENCOUNTERS_BY_ID[value.encounterId];
    if (value.enemyPhaseTwoTriggered && !encounter.hasPhaseTwo) return false;
    const adaptive = encounter.phaseTwoStyle === 'abyss_adaptive' && value.enemyPhaseTwoTriggered;
    if (adaptive ? typeof value.enemyAdaptiveMode !== 'string' || !['anti_swarm', 'anti_armor', 'anti_spell'].includes(value.enemyAdaptiveMode)
      : value.enemyAdaptiveMode !== undefined) return false;
    const seen = new Set<string>();
    const entityId = (id: unknown) => {
      if (typeof id !== 'string' || !/^entity_[1-9]\d*$/.test(id) || seen.has(id) || Number(id.slice(7)) >= Number(value.nextUid)) return false;
      seen.add(id); return true;
    };
    for (const side of ['player', 'enemy'] as Side[]) {
      const own = value[side];
      if (!record(own) || !fields(own, ['hp', 'armor', 'maxHp', 'energy', 'maxEnergy', 'lockedEnergyNextTurn', 'lockedEnergyThisTurn',
        'heroPowerCost', 'heroPowerUsedThisTurn', 'heroPowerCooldownLeft', 'fatigueCount', 'deck', 'hand', 'board', 'cardsPlayedThisBattle',
        'discardPile', 'cardsPlayedThisTurn', 'unitsSummonedThisTurn', 'unitsPlayedThisTurn', 'unitsDiedThisTurn', 'spellsPlayedThisTurn',
        'turnSpellCostDiscount', 'heroPowerUsedThisBattle', 'shieldBrokenThisTurn', 'instructionPlayedThisBattle']) ||
        !integer(own.maxHp, 1) || !integer(own.hp, 0, own.maxHp) || !integer(own.armor) || !integer(own.maxEnergy, 0, MAX_ENERGY) ||
        !integer(own.energy) || !integer(own.heroPowerCost) || !integer(own.heroPowerCooldownLeft) || !integer(own.fatigueCount) ||
        !integer(own.lockedEnergyNextTurn) || !integer(own.lockedEnergyThisTurn) || !integer(own.cardsPlayedThisBattle) ||
        !integer(own.cardsPlayedThisTurn, 0, own.cardsPlayedThisBattle) || !integer(own.unitsSummonedThisTurn) || !integer(own.unitsPlayedThisTurn) ||
        own.unitsDiedThisTurn !== undefined && !integer(own.unitsDiedThisTurn) ||
        own.spellsPlayedThisTurn !== undefined && !integer(own.spellsPlayedThisTurn, 0, own.cardsPlayedThisTurn) ||
        own.turnSpellCostDiscount !== undefined && !integer(own.turnSpellCostDiscount) ||
        !['heroPowerUsedThisTurn', 'heroPowerUsedThisBattle', 'shieldBrokenThisTurn', 'instructionPlayedThisBattle'].every(key => flag(own[key])) ||
        own.discardPile !== undefined && !list(own.discardPile, 1000) ||
        !list(own.deck, 1000) || !list(own.hand, MAX_HAND_SIZE) || !list(own.board, MAX_BOARD_SIZE)) return false;
      const checkCardEntry = (card: unknown, inDiscard: boolean) => {
        if (!record(card) || !fields(card, ['uid', 'defId', 'upgraded', 'labMod', 'temporaryBattlesLeft', 'costModifier', 'tempCostDiscountThisTurn', 'generated', 'firstDrawDiscount', 'deckCardUid', 'playedTurn']) ||
          !entityId(card.uid) || typeof card.defId !== 'string' || !Object.hasOwn(CARDS_BY_ID, card.defId) ||
          card.upgraded !== undefined && !flag(card.upgraded) ||
          (card.labMod !== undefined && (rv < 2 || card.temporaryBattlesLeft !== undefined || !validCardLabMod(card.labMod, card.defId, !!card.upgraded, rv))) ||
          (card.temporaryBattlesLeft !== undefined && (rv < 2 || !integer(card.temporaryBattlesLeft, 0, 20))) ||
          card.costModifier !== undefined && !integer(card.costModifier, -1000, 1000) ||
          card.tempCostDiscountThisTurn !== undefined && !integer(card.tempCostDiscountThisTurn, 0, 1000) ||
          (card.generated !== undefined && (rv < 2 || !flag(card.generated))) ||
          (card.firstDrawDiscount !== undefined && (rv < 2 || !integer(card.firstDrawDiscount, 1, 10))) ||
          (card.deckCardUid !== undefined && (rv < 2 || typeof card.deckCardUid !== 'string' || !card.deckCardUid.length)) ||
          (card.playedTurn !== undefined && (rv < 2 || !inDiscard || side !== 'player' || !integer(card.playedTurn, 1, value.turn as number)))) return false;
        return true;
      };
      for (const card of [...own.deck, ...own.hand]) {
        if (!checkCardEntry(card, false)) return false;
      }
      for (const card of (own.discardPile ?? []) as unknown[]) {
        if (!checkCardEntry(card, true)) return false;
      }
      for (const unit of own.board) {
        if (!record(unit) || !fields(unit, ['uid', 'defId', 'owner', 'upgraded', 'labMod', 'generated', 'baseAttack', 'baseHealth', 'attack', 'health', 'maxHealth',
          'keywords', 'hasShield', 'hasTaunt', 'hasRush', 'summonedThisTurn', 'attacksRemaining', 'frozenTurns', 'auraAtkBonus', 'frozenOnTurn',
          'allyAtkAura', 'passiveTrigger', 'shieldBreakFirstLoadReduction', 'fsmState']) ||
          !entityId(unit.uid) || typeof unit.defId !== 'string' || !Object.hasOwn(CARDS_BY_ID, unit.defId) || CARDS_BY_ID[unit.defId].type !== 'unit' ||
          unit.owner !== side || unit.upgraded !== undefined && !flag(unit.upgraded) ||
          (unit.labMod !== undefined && (rv < 2 || !validCardLabMod(unit.labMod, unit.defId, !!unit.upgraded, rv))) ||
          (unit.generated !== undefined && (rv < 2 || !flag(unit.generated))) ||
          !integer(unit.baseAttack) || !integer(unit.baseHealth, 1) ||
          !integer(unit.attack) || !integer(unit.maxHealth, 1) || !integer(unit.health, 1, unit.maxHealth) || !integer(unit.attacksRemaining, 0, 1) ||
          !integer(unit.frozenTurns, 0, 1) || !integer(unit.auraAtkBonus) || unit.allyAtkAura !== undefined && !integer(unit.allyAtkAura) ||
          unit.passiveTrigger !== undefined && unit.passiveTrigger !== CARDS_BY_ID[unit.defId].passiveTrigger ||
          (unit.shieldBreakFirstLoadReduction !== undefined && (rv < 2 || !integer(unit.shieldBreakFirstLoadReduction, 1, 10))) ||
          (rv >= 1 && getEffectiveCardDef(unit.defId, !!unit.upgraded, rv, unit.labMod as CardLabMod | undefined).fsmEngine
            ? typeof unit.fsmState !== 'string' || !fsmStates.includes(unit.fsmState)
            : unit.fsmState !== undefined) ||
          unit.frozenOnTurn !== undefined && !integer(unit.frozenOnTurn, 1) ||
          !['hasShield', 'hasTaunt', 'hasRush', 'summonedThisTurn'].every(key => flag(unit[key])) ||
          !list(unit.keywords, keywords.length) || !unit.keywords.every(word => typeof word === 'string' && keywords.includes(word)) ||
          new Set(unit.keywords).size !== unit.keywords.length || Number(unit.frozenTurns) > 0 && unit.attacksRemaining !== 0) return false;
      }
    }
    const state = value as unknown as BattleState;
    if (rv >= 2 && state.coreRelic) {
      const spellsTurn = state.player.spellsPlayedThisTurn ?? 0;
      const rec = state.coreRelic.firstEligibleSpellThisTurn;
      if (state.coreRelic.eventSourcingUsedThisTurn && (spellsTurn < 3 || !rec)) return false;
      if (state.activeSide === 'enemy' && (rec !== undefined || state.coreRelic.eventSourcingUsedThisTurn)) return false;
      const discard = state.player.discardPile ?? [];
      let lastTurn = 0;
      for (const c of discard) {
        if (c.playedTurn !== undefined) {
          if (c.playedTurn < lastTurn) return false;
          lastTurn = c.playedTurn;
        }
      }
      // 玩家回合内按本回合实际写入弃牌堆（playedTurn === state.turn）的指令实例顺序精确核对首张合格指令的 UID、defId 与升级状态，
      // 自动隔离历史回合弃牌与爆牌（playedTurn 缺失），并保留原目标阵亡时合法跳过重放。
      if (state.activeSide === 'player') {
        const playedSpellsNow = discard.filter(c => c.playedTurn === state.turn && CARDS_BY_ID[c.defId]?.type === 'spell');
        if (playedSpellsNow.length !== spellsTurn) return false;
        if (state.load && playedSpellsNow.some(c => !state.load!.playedDefIds.includes(c.defId))) return false;
        const firstEligible = playedSpellsNow.find(c => isEventSourcingEligibleSpell(getEffectiveCardDef(c.defId, !!c.upgraded, rv)));
        if (firstEligible) {
          if (!rec || rec.cardUid !== firstEligible.uid || rec.defId !== firstEligible.defId || !!rec.upgraded !== !!firstEligible.upgraded) return false;
        } else if (rec !== undefined) {
          return false;
        }
        if (state.load) {
          const expectedFirstEligible = state.load.playedDefIds.find(
            id => Object.hasOwn(CARDS_BY_ID, id) && isEventSourcingEligibleSpell(getEffectiveCardDef(id, false, rv)),
          );
          if (expectedFirstEligible !== undefined) {
            if (!rec || rec.defId !== expectedFirstEligible) return false;
          } else if (rec !== undefined) {
            return false;
          }
        }
      }
      if (rec) {
        if (spellsTurn < 1) return false;
        const spellDef = getEffectiveCardDef(rec.defId, !!rec.upgraded, rv);
        const t = rec.target;
        switch (spellDef.targetSpec) {
          case 'none':
            if (t !== undefined) return false;
            break;
          case 'any_unit':
            if (!t || t.kind !== 'unit') return false;
            break;
          case 'ally_unit':
            if (!t || t.kind !== 'unit' || state.enemy.board.some(u => u.uid === t.uid)) return false;
            break;
          case 'enemy_unit':
            if (!t || t.kind !== 'unit' || state.player.board.some(u => u.uid === t.uid)) return false;
            break;
          case 'enemy_character':
            if (!t || (t.kind === 'hero' ? t.side !== 'enemy' : state.player.board.some(u => u.uid === t.uid))) return false;
            break;
          case 'any_character':
            if (!t) return false;
            break;
        }
      }
    }
    if (rv >= 1 && state.load) {
      const playedTurn = state.player.cardsPlayedThisTurn;
      const spellsTurn = state.player.spellsPlayedThisTurn ?? 0;
      if (state.load.playedDefIds.length > playedTurn) return false;
      if (state.load.idempotentActive && (playedTurn === 0 || !state.load.playedDefIds.includes('spell_idempotent_3'))) return false;
      if (state.load.pendingTransactions.length > 0) {
        if (state.phase !== 'playing' || state.activeSide !== 'player') return false;
        if (state.load.pendingTransactions.length > spellsTurn || !state.load.playedDefIds.includes('spell_tcc_combo_5')) return false;
      }
    }
    return state.phase === 'playing' ? state.winner === null && state.player.hp > 0 && state.enemy.hp > 0 :
      state.winner === (state.player.hp === 0 ? 'enemy' : 'player') && (state.player.hp === 0 || state.enemy.hp === 0);
  } catch { return false; }
}
