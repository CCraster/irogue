import { CARDS_BY_ID } from './cards';
import { ENCOUNTERS_BY_ID } from './encounters';
import { RELICS_BY_ID } from './relics';
import { MAX_BOARD_SIZE, MAX_HAND_SIZE, MAX_ENERGY } from './reducer';
import type { BattleState, Side } from './types';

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

/** 外部实时快照边界。版本、嵌套对象、实体唯一性和结束状态一起验证；恶意访问器也返回 false。 */
export function isBattleState(value: unknown): value is BattleState {
  try {
    if (!record(value) || !fields(value, ['version', 'turn', 'activeSide', 'phase', 'winner', 'player', 'enemy', 'relicIds',
      'cheatDeathUsed', 'encounterId', 'enemyPhaseTwoTriggered', 'enemyAdaptiveMode', 'nextUid', 'playerClassId', 'enemyPhaseTwoHpThreshold', 'mulliganDone']) ||
      value.version !== 1 || !integer(value.turn, 1) || !integer(value.nextUid, 1) ||
      typeof value.activeSide !== 'string' || !['player', 'enemy'].includes(value.activeSide) ||
      typeof value.phase !== 'string' || !['playing', 'ended'].includes(value.phase) ||
      ![null, 'player', 'enemy'].includes(value.winner as null) || typeof value.encounterId !== 'string' || !Object.hasOwn(ENCOUNTERS_BY_ID, value.encounterId) ||
      !flag(value.cheatDeathUsed) || !flag(value.enemyPhaseTwoTriggered) || value.mulliganDone !== undefined && !flag(value.mulliganDone) ||
      value.playerClassId !== undefined && (typeof value.playerClassId !== 'string' || !['concurrency', 'resilience', 'ops'].includes(value.playerClassId)) ||
      value.enemyPhaseTwoHpThreshold !== undefined && !integer(value.enemyPhaseTwoHpThreshold) ||
      !list(value.relicIds, Object.keys(RELICS_BY_ID).length) || !value.relicIds.every(id => typeof id === 'string' && Object.hasOwn(RELICS_BY_ID, id)) ||
      new Set(value.relicIds).size !== value.relicIds.length) return false;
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
      for (const card of [...own.deck, ...own.hand, ...(own.discardPile ?? []) as unknown[]]) {
        if (!record(card) || !fields(card, ['uid', 'defId', 'upgraded', 'costModifier', 'tempCostDiscountThisTurn']) ||
          !entityId(card.uid) || typeof card.defId !== 'string' || !Object.hasOwn(CARDS_BY_ID, card.defId) ||
          card.upgraded !== undefined && !flag(card.upgraded) || card.costModifier !== undefined && !integer(card.costModifier, -1000, 1000) ||
          card.tempCostDiscountThisTurn !== undefined && !integer(card.tempCostDiscountThisTurn, 0, 1000)) return false;
      }
      for (const unit of own.board) {
        if (!record(unit) || !fields(unit, ['uid', 'defId', 'owner', 'upgraded', 'baseAttack', 'baseHealth', 'attack', 'health', 'maxHealth',
          'keywords', 'hasShield', 'hasTaunt', 'hasRush', 'summonedThisTurn', 'attacksRemaining', 'frozenTurns', 'auraAtkBonus', 'frozenOnTurn',
          'allyAtkAura', 'passiveTrigger']) ||
          !entityId(unit.uid) || typeof unit.defId !== 'string' || !Object.hasOwn(CARDS_BY_ID, unit.defId) || CARDS_BY_ID[unit.defId].type !== 'unit' ||
          unit.owner !== side || unit.upgraded !== undefined && !flag(unit.upgraded) || !integer(unit.baseAttack) || !integer(unit.baseHealth, 1) ||
          !integer(unit.attack) || !integer(unit.maxHealth, 1) || !integer(unit.health, 1, unit.maxHealth) || !integer(unit.attacksRemaining, 0, 1) ||
          !integer(unit.frozenTurns, 0, 1) || !integer(unit.auraAtkBonus) || unit.allyAtkAura !== undefined && !integer(unit.allyAtkAura) ||
          unit.passiveTrigger !== undefined && unit.passiveTrigger !== CARDS_BY_ID[unit.defId].passiveTrigger ||
          unit.frozenOnTurn !== undefined && !integer(unit.frozenOnTurn, 1) ||
          !['hasShield', 'hasTaunt', 'hasRush', 'summonedThisTurn'].every(key => flag(unit[key])) ||
          !list(unit.keywords, keywords.length) || !unit.keywords.every(word => typeof word === 'string' && keywords.includes(word)) ||
          new Set(unit.keywords).size !== unit.keywords.length || Number(unit.frozenTurns) > 0 && unit.attacksRemaining !== 0) return false;
      }
    }
    const state = value as unknown as BattleState;
    return state.phase === 'playing' ? state.winner === null && state.player.hp > 0 && state.enemy.hp > 0 :
      state.winner === (state.player.hp === 0 ? 'enemy' : 'player') && (state.player.hp === 0 || state.enemy.hp === 0);
  } catch { return false; }
}
