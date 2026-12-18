import { createInitialBattleLiveStats, creditRelicMetric, recordBattleEventsToLiveStats } from './battleStats';
import { CARDS_BY_ID, getEffectiveCardDef, STARTER_DECK_IDS } from './cards';
import { BOSS_VARIANTS_BY_ID, getDefaultLoadoutId, isBossVariantId, isChallengeModeId, isLoadoutId, LOADOUTS_BY_ID } from './challenges';
import { ENCOUNTERS_BY_ID } from './encounters';
import {
  applyLoadDelta,
  CLASS_LOAD_TRAIT_RULES,
  createInitialLoadState,
  getInitialLoadValue,
  getMeltdownDamage,
  getPlayCardBaseLoadDelta,
  isFullLoad,
  isHighLoad,
  LOAD_HERO_POWER_DELTA,
  LOAD_HIGH_MIN,
  LOAD_MAX,
  LOAD_MELTDOWN_RESET,
  LOAD_TURN_DECAY_DELTA,
} from './load';
import { createSeededRng, shuffle } from './random';
import { RELICS_BY_ID } from './relics';
import { getClassCombatRules, getLockedEnergyThisTurn, getRulesVersion, hasSystemLoad, hasWave1Rules, hasWave2Rules, isSupportedRulesVersion } from './rules';
import type { ActionPreview, BattleResult, BattleState, BoardUnit, BossVariantId, BossVariantRuntimeState, CardDef, CardEffect, CardInstance, CardLabMod,
  ChallengeModeId, CoreRelicState, DeckCardEntry, EffectOrigin, EncounterDef, GameEvent, HeroClassId, LoadoutId, LoadoutRuntimeState, PlayerAction, RulesVersion, Side, SideState, Target, TimedRunEffect } from './types';

export { createSeededRng } from './random';
export const MAX_BOARD_SIZE = 5;
export const MAX_HAND_SIZE = 8;
export const MAX_ENERGY = 10;
export const MAX_ACTION_RELIC_TRIGGERS = 32;
export const otherSide = (side: Side): Side => side === 'player' ? 'enemy' : 'player';
const sides: Side[] = ['player', 'enemy'];
const hasRelic = (state: BattleState, side: Side, id: string) => side === 'player' && state.relicIds.includes(id);
const isEnded = (state: BattleState) => state.phase === 'ended';
const findUnit = (state: BattleState, uid: string) => [...state.player.board, ...state.enemy.board].find(unit => unit.uid === uid);
const sameTarget = (a: Target, b: Target) => a.kind === b.kind &&
  (a.kind === 'unit' ? b.kind === 'unit' && a.uid === b.uid : b.kind === 'hero' && a.side === b.side);
const uid = (state: BattleState) => `entity_${state.nextUid++}`;

export class IllegalActionError extends Error {}
export class RuleInvariantError extends Error {}

interface ActionContext {
  actionType: string;
  relicTriggers: number;
  maxRelicTriggers: number;
}
const actionContexts = new WeakMap<BattleState, ActionContext>();

const EVENT_SOURCING_EXCLUDED_EFFECTS = new Set<CardEffect['type']>([
  'sacrifice_ally',
  'bounce_unit',
  'tcc_transaction',
  'idempotent_mark',
  'discount_spells_this_turn',
]);

/** 判断法术是否允许被第三张指令重放核心插件复放；排除牺牲、回手、事务与持续规则类指令。 */
export function isEventSourcingEligibleSpell(def: CardDef): boolean {
  if (def.type !== 'spell' || !def.onPlayEffects?.length) return false;
  return !def.onPlayEffects.some(effect => EVENT_SOURCING_EXCLUDED_EFFECTS.has(effect.type));
}

export function createInitialCoreRelicState(): CoreRelicState {
  return {
    gcTriggers: 0,
    allyDeathsTotal: 0,
    eventSourcingUsedThisTurn: false,
    occUsedThisTurn: false,
    occBuffSourcesByUnit: {},
    activeClusterUsed: false,
    overloadSchedulerUsedThisTurn: false,
    hotColdUsedThisTurn: false,
    reflectorLoadUsedThisTurn: false,
    overdraftLockedNextTurn: 0,
    overdraftLockedThisTurn: 0,
  };
}

export function createInitialLoadoutState(): LoadoutRuntimeState {
  return {
    recycleUsedThisTurn: false,
    counterUsedThisTurn: false,
    scriptUsedThisTurn: false,
    nextSpellDiscountThisTurn: 0,
  };
}

export function createInitialBossVariantState(): BossVariantRuntimeState {
  return {
    dualWriteShieldUsed: false,
    chaosShiftEnemyTurns: 0,
  };
}

export function getCardCost(state: BattleState, side: Side, card: CardInstance): number {
  const def = getEffectiveCardDef(card.defId, card.upgraded, getRulesVersion(state), card.labMod);
  const own = state[side];
  const spellDiscount = def.type === 'spell'
    ? (own.turnSpellCostDiscount ?? 0) + Number(hasRelic(state, side, 'relic_spell_discount')) +
      (side === 'player' ? (state.loadoutState?.nextSpellDiscountThisTurn ?? 0) : 0)
    : 0;
  const minCost = def.costReductionPerAllyDiedThisTurn && !card.generated ? 1 : 0;
  return Math.max(minCost, def.cost + (card.costModifier ?? 0) - (card.tempCostDiscountThisTurn ?? 0) - (card.firstDrawDiscount ?? 0) -
    (def.costReductionPerAllyUnit ?? 0) * own.board.length - spellDiscount -
    (def.costReductionPerAllyDiedThisTurn ?? 0) * (own.unitsDiedThisTurn ?? 0));
}

/** 返回该手牌当前触发算力透支核心插件所需的透支额（1~2）；正常可支付或不可透支时返回 0。 */
export function getCardOverdraftAmount(state: BattleState, side: Side, card: CardInstance): number {
  if (side !== 'player' || !hasWave1Rules(state) || !state.coreRelic) return 0;
  if (state.coreRelic.overloadSchedulerUsedThisTurn || !hasRelic(state, side, 'relic_overload_scheduler')) return 0;
  const cost = getCardCost(state, side, card);
  const deficit = cost - state[side].energy;
  return deficit >= 1 && deficit <= 2 ? deficit : 0;
}

/** 预览手打该牌在结算卡牌效果前立即产生的负载变化（含首张加载与透支加载）。 */
export function getPlayCardImmediateLoadDelta(state: BattleState, card: CardInstance): number {
  if (!state.load) return 0;
  let delta = getPlayCardBaseLoadDelta(state.load, card.defId);
  if (state.player.cardsPlayedThisTurn === 0 && state.coreRelic?.firstCardExtraLoad) {
    delta += state.coreRelic.firstCardExtraLoad;
  }
  if (getCardOverdraftAmount(state, 'player', card) > 0) {
    delta += 2;
  }
  return delta;
}

function activateFirstDrawDiscount(card: CardInstance) {
  if (card.firstDrawDiscount && card.firstDrawDiscount > 0) {
    card.costModifier = (card.costModifier ?? 0) - card.firstDrawDiscount;
    delete card.firstDrawDiscount;
  }
}

/** 对传入状态原地重算；先移除旧光环，再依据现存提供者添加，永久增益保留。 */
export function recomputeAuras(state: BattleState, events: GameEvent[] = []): void {
  if (state.phase === 'ended') return;
  for (const side of sides) {
    for (const unit of state[side].board) {
      const bonus = state[side].board.reduce((sum, ally) => sum +
        (ally.uid === unit.uid ? 0 : ally.allyAtkAura ?? CARDS_BY_ID[ally.defId].aura?.allyAtkBonus ?? 0), 0);
      const delta = bonus - unit.auraAtkBonus;
      unit.attack += delta;
      unit.auraAtkBonus = bonus;
      if (delta) events.push({ type: 'UNIT_BUFFED', unitUid: unit.uid, attackDelta: delta, healthDelta: 0 });
    }
  }
}
function relicEvent(state: BattleState, events: GameEvent[], relicId: string) {
  const ctx = actionContexts.get(state);
  if (ctx && hasWave1Rules(state)) {
    ctx.relicTriggers++;
    if (ctx.relicTriggers > ctx.maxRelicTriggers) {
      throw new RuleInvariantError(
        `Relic trigger limit (${ctx.maxRelicTriggers}) exceeded at ${relicId} (turn ${state.turn}, action ${ctx.actionType})`,
      );
    }
  }
  events.push({ type: 'RELIC_TRIGGERED', relicId });
}
function energyEvent(state: BattleState, side: Side, events: GameEvent[]) {
  if (state.phase === 'ended') return;
  const own = state[side];
  const lockedNextTurn = own.lockedEnergyNextTurn + (side === 'player' ? (state.coreRelic?.overdraftLockedNextTurn ?? 0) : 0);
  events.push({ type: 'ENERGY_CHANGE', side, energy: own.energy, maxEnergy: own.maxEnergy, lockedNextTurn });
}
type RandomPicker = (() => number) & { pick?: (count: number) => number; isPreview?: boolean };
function pickIndex(state: BattleState, count: number, rng: RandomPicker): number {
  if (count <= 1) {
    // 规则版本 0 保留旧版单目标随机数消耗顺序，避免旧档复盘后续随机分支偏移；
    // 预演与分支枚举只关心确定性分支，单一目标本身不产生分歧。
    if (!rng.isPreview && !rng.pick && getRulesVersion(state) === 0) rng();
    return 0;
  }
  return rng.pick ? rng.pick(count) : Math.floor(rng() * count);
}
interface MeltdownProbe {
  armorAbsorbed: number;
  grossDamage: number;
  tripped: boolean;
}
function summon(
  state: BattleState,
  side: Side,
  defId: string,
  events: GameEvent[],
  position?: number,
  firstPlayed = false,
  upgraded = false,
  playedFromHand = false,
  labMod?: CardLabMod,
  generated = false,
  overrideHealth?: number,
): BoardUnit | undefined {
  if (state.phase === 'ended') return;
  const own = state[side];
  if (own.board.length >= MAX_BOARD_SIZE) return;
  const def = getEffectiveCardDef(defId, upgraded, getRulesVersion(state), labMod);
  if (def.type !== 'unit' || def.attack === undefined || def.health === undefined) throw new Error(`Invalid unit: ${defId}`);
  const healthBonus = overrideHealth === undefined && hasRelic(state, side, 'relic_unit_hp_plus_1') ? 1 : 0;
  const tauntBonus = overrideHealth === undefined && def.keywords.includes('taunt') && hasRelic(state, side, 'relic_taunt_hp_plus_2') ? 2 : 0;
  const rushBonus = def.keywords.includes('rush') && hasRelic(state, side, 'relic_rush_atk_plus_1') ? 1 : 0;
  if (tauntBonus) relicEvent(state, events, 'relic_taunt_hp_plus_2');
  if (rushBonus) relicEvent(state, events, 'relic_rush_atk_plus_1');
  const firstShield = firstPlayed && hasRelic(state, side, 'relic_first_unit_shield');
  if (healthBonus) relicEvent(state, events, 'relic_unit_hp_plus_1');
  if (firstShield) relicEvent(state, events, 'relic_first_unit_shield');
  const initialHealth = overrideHealth ?? (def.health + healthBonus + tauntBonus);
  const unit: BoardUnit = {
    uid: uid(state), defId, owner: side,
    ...(upgraded ? { upgraded: true } : {}),
    ...(labMod ? { labMod: structuredClone(labMod) } : {}),
    ...(generated ? { generated: true } : {}),
    baseAttack: def.attack, baseHealth: def.health,
    attack: def.attack + rushBonus, health: initialHealth, maxHealth: initialHealth,
    keywords: [...def.keywords], hasShield: def.keywords.includes('shield') || firstShield || !!def.shieldIfSolo && playedFromHand && own.board.length === 0,
    hasTaunt: def.keywords.includes('taunt'), hasRush: def.keywords.includes('rush'),
    ...(def.passiveTrigger && { passiveTrigger: def.passiveTrigger }),
    ...(def.shieldBreakFirstLoadReduction && { shieldBreakFirstLoadReduction: def.shieldBreakFirstLoadReduction }),
    ...(def.fsmEngine && hasSystemLoad(state) && { fsmState: 'idle' as const }),
    allyAtkAura: def.aura?.allyAtkBonus ?? 0, summonedThisTurn: true, attacksRemaining: def.keywords.includes('rush') ? 1 : 0, frozenTurns: 0, auraAtkBonus: 0,
  };
  own.board.splice(position ?? own.board.length, 0, unit);
  own.unitsSummonedThisTurn++;
  if (own.unitsSummonedThisTurn === 3 && hasRelic(state, side, 'relic_swarm_elastic_core')) {
    relicEvent(state, events, 'relic_swarm_elastic_core');
    buff(state, unit, 1, 1, events, true);
  }
  // 事件保存快照，后续伤害与光环重算不会改写已经发出的事件。
  events.push({ type: 'UNIT_SUMMONED', side, unit: structuredClone(unit) });
  recomputeAuras(state, events);
  return unit;
}
export function strongest(units: BoardUnit[]) {
  // 同攻击力保留场上靠前的随从。
  return units.reduce<BoardUnit | undefined>((best, unit) => !best || unit.attack > best.attack ? unit : best, undefined);
}
export function selectAdaptiveMode(state: BattleState): NonNullable<BattleState['enemyAdaptiveMode']> {
  const { player, playerClassId = 'concurrency' } = state;
  if (player.board.length >= 3 || player.unitsSummonedThisTurn >= 2 || playerClassId === 'concurrency') return 'anti_swarm';
  if (player.armor >= 3 || player.board.some(unit => unit.hasShield) || playerClassId === 'resilience') return 'anti_armor';
  return 'anti_spell';
}
function hitPlayer(state: BattleState, amount: number, source: string, events: GameEvent[], rng: () => number) {
  damage(state, { kind: 'hero', side: 'player' }, amount, source, events, rng);
}
function hitPlayerUnits(state: BattleState, amount: number, source: string, events: GameEvent[], rng: () => number) {
  for (const unit of [...state.player.board]) {
    if (state.phase === 'ended') break;
    damage(state, { kind: 'unit', uid: unit.uid }, amount, source, events, rng);
  }
}
function flood(state: BattleState, events: GameEvent[], rng: () => number) {
  summon(state, 'enemy', 'token_boss_3_2', events);
  hitPlayer(state, 2, 'summon_phase', events, rng);
}
function splitBoard(state: BattleState, events: GameEvent[]) {
  const board = state.enemy.board;
  const leader = strongest(board);
  if (!leader) {
    summon(state, 'enemy', 'token_taunt_2_2', events);
    summon(state, 'enemy', 'token_taunt_2_2', events);
  } else if (board.length === MAX_BOARD_SIZE) {
    for (const unit of board) buff(state, unit, 1, 1, events);
  } else {
    // 保留当前增益与受伤状态，复制体独立入场，不重复触发打出效果。
    if (state.phase === 'ended') return;
    const copy = structuredClone(leader);
    copy.uid = uid(state);
    copy.summonedThisTurn = true;
    copy.attacksRemaining = copy.hasRush && !copy.frozenTurns ? 1 : 0;
    if (state.bossVariantId === 'partition_dual_write' && state.bossVariantState && !state.bossVariantState.dualWriteShieldUsed) {
      state.bossVariantState.dualWriteShieldUsed = true;
      copy.hasShield = true;
      if (!copy.keywords.includes('shield')) copy.keywords.push('shield');
      events.push({ type: 'BOSS_VARIANT_TRIGGERED', variantId: 'partition_dual_write' });
    }
    board.push(copy);
    state.enemy.unitsSummonedThisTurn++;
    events.push({ type: 'UNIT_SUMMONED', side: 'enemy', unit: structuredClone(copy) });
    recomputeAuras(state, events);
  }
}
function phaseShift(state: BattleState, events: GameEvent[], rng: RandomPicker) {
  const encounter = ENCOUNTERS_BY_ID[state.encounterId];
  const { enemy, player } = state;
  if (state.phase !== 'playing' || enemy.hp <= 0 || !encounter.hasPhaseTwo || state.enemyPhaseTwoTriggered ||
      enemy.hp > (state.enemyPhaseTwoHpThreshold ?? encounter.phaseTwoHpThreshold ?? Math.ceil(enemy.maxHp / 2))) return;
  state.enemyPhaseTwoTriggered = true;
  const style = encounter.phaseTwoStyle;
  if (style === 'abyss_adaptive') state.enemyAdaptiveMode = selectAdaptiveMode(state);
  events.push({ type: 'BOSS_PHASE_SHIFT', encounterId: encounter.id, newPhase: 2, phaseTwoStyle: style,
    ...(state.enemyAdaptiveMode && { adaptiveMode: state.enemyAdaptiveMode }) });
  switch (style) {
    case 'deadlock_chains': {
      enemy.heroPowerCooldownLeft = Math.min(1, enemy.heroPowerCooldownLeft);
      const target = strongest(player.board.filter(unit => !unit.frozenTurns));
      if (target) freeze(state, target, events, rng);
      else hitPlayer(state, 2, style, events, rng);
      if ((state.phase as string) !== 'ended') gainArmor(state, 'enemy', 3, events);
      break;
    }
    case 'partition_split': splitBoard(state, events); break;
    case 'spike_flood': flood(state, events, rng); break;
    case 'abyss_adaptive': {
      const target = strongest(player.board);
      if (state.enemyAdaptiveMode === 'anti_swarm') {
        hitPlayerUnits(state, 2, style, events, rng);
        if ((state.phase as string) !== 'ended') summon(state, 'enemy', 'token_taunt_2_2', events);
      } else if (state.enemyAdaptiveMode === 'anti_armor') {
        if (target?.hasShield) breakShield(state, target, events, rng);
        if ((state.phase as string) !== 'ended') hitPlayer(state, 3, style, events, rng);
      } else {
        if (target) freeze(state, target, events, rng);
        if ((state.phase as string) !== 'ended') gainArmor(state, 'enemy', 5, events);
      }
      break;
    }
  }
  finishBattle(state, events);
}
function gainArmor(state: BattleState, side: Side, amount: number, events: GameEvent[], sourceRelicId?: string) {
  if (state.phase === 'ended' || amount <= 0) return;
  state[side].armor += amount;
  if (sourceRelicId && side === 'player' && hasWave2Rules(state)) {
    creditRelicMetric(state.liveStats, sourceRelicId, { armor: amount });
  }
  events.push({ type: 'ARMOR_GAINED', side, amount, totalArmor: state[side].armor });
}
function breakShield(state: BattleState, unit: BoardUnit, events: GameEvent[], rng: RandomPicker) {
  if (state.phase === 'ended') return;
  unit.hasShield = false;
  events.push({ type: 'SHIELD_BROKEN', unitUid: unit.uid, side: unit.owner });
  const own = state[unit.owner];
  const first = !own.shieldBrokenThisTurn;
  own.shieldBrokenThisTurn = true;
  if (own.hp <= 0 || state.player.hp <= 0 || state.enemy.hp <= 0) return;
  if (first && hasRelic(state, unit.owner, 'relic_class_resilience')) {
    relicEvent(state, events, 'relic_class_resilience');
    gainArmor(state, unit.owner, 1, events, 'relic_class_resilience');
  }
  const rv = getRulesVersion(state);
  if (hasRelic(state, unit.owner, 'relic_shield_prism_array') && (rv < 2 || first)) {
    relicEvent(state, events, 'relic_shield_prism_array');
    healHero(state, unit.owner, rv >= 2 ? 1 : 2, events, 'relic_shield_prism_array');
    const living = own.board.filter(ally => ally.health > 0);
    if (living.length) buff(state, living[pickIndex(state, living.length, rng)], 1, 0, events);
  }
  for (const ally of [...own.board]) {
    if ((state.phase as string) === 'ended' || own.hp <= 0) break;
    if (ally.health <= 0 || ally.passiveTrigger !== 'on_ally_shield_break') continue;
    gainArmor(state, unit.owner, 1, events);
    if (unit.owner === 'player' && state.activeSide === 'player' && state.load && state.coreRelic &&
        !state.coreRelic.reflectorLoadUsedThisTurn && ally.shieldBreakFirstLoadReduction) {
      state.coreRelic.reflectorLoadUsedThisTurn = true;
      applyLoadDelta(state, -ally.shieldBreakFirstLoadReduction, ally.defId, 'card_effect', events);
    }
    hitRandomEnemy(state, unit.owner, rv >= 2 ? 1 : 2, ally.defId, events, rng);
  }
}
function hitRandomEnemy(state: BattleState, side: Side, amount: number, source: string, events: GameEvent[], rng: RandomPicker, creditRelicId?: string) {
  const enemy = otherSide(side);
  if (state.phase === 'ended' || state[enemy].hp <= 0) return;
  const living = state[enemy].board.filter(unit => unit.health > 0);
  const index = pickIndex(state, living.length + 1, rng);
  const target: Target = index === 0 ? { kind: 'hero', side: enemy } : { kind: 'unit', uid: living[index - 1].uid };
  damage(state, target, amount, source, events, rng, side, undefined, undefined, creditRelicId);
}
/** 所有来源复用护甲、破盾与冻结增伤；免死在生命写入前拦截。 */
function damage(state: BattleState, target: Target, amount: number, source: string, events: GameEvent[], rng: RandomPicker, sourceSide?: Side, kind?: 'fatigue' | 'piercing', probe?: MeltdownProbe, creditRelicId?: string) {
  if (state.phase === 'ended' || amount <= 0) return;
  if (target.kind === 'unit') {
    const unit = findUnit(state, target.uid);
    if (!unit || unit.health <= 0) return;
    if (unit.hasShield && kind !== 'piercing') {
      breakShield(state, unit, events, rng);
      return;
    }
    if (unit.frozenTurns > 0 && sourceSide && hasRelic(state, sourceSide, 'relic_class_ops')) {
      amount += getClassCombatRules(getRulesVersion(state)).opsFrozenBonusDamage;
      relicEvent(state, events, 'relic_class_ops');
    }
    const prevHp = unit.health;
    unit.health -= amount;
    if (creditRelicId && unit.owner === 'enemy' && !Object.hasOwn(RELICS_BY_ID, source) && hasWave2Rules(state)) {
      const effective = Math.max(0, Math.min(amount, prevHp));
      if (effective > 0) creditRelicMetric(state.liveStats, creditRelicId, { damage: effective });
    }
    events.push({ type: 'DAMAGE_DEALT', target, amount, source, remainingHp: unit.health });
    return;
  }
  const own = state[target.side];
  const absorbed = Math.min(own.armor, amount);
  if (probe && source === 'load_meltdown') {
    probe.tripped = true;
    probe.grossDamage = amount;
    probe.armorAbsorbed = absorbed;
  }
  own.armor -= absorbed;
  const healthDamage = amount - absorbed;
  const previousHp = own.hp;
  if (own.hp - healthDamage <= 0 && hasRelic(state, target.side, 'relic_cheat_death') && !state.cheatDeathUsed) {
    state.cheatDeathUsed = true;
    relicEvent(state, events, 'relic_cheat_death');
    own.hp = 1;
    events.push({ type: 'HEAL_APPLIED', target, amount: 0, remainingHp: 1 });
    summon(state, 'player', 'token_taunt_2_2', events);
    summon(state, 'player', 'token_taunt_2_2', events);
  } else own.hp = Math.max(0, own.hp - healthDamage);
  const applied = absorbed + previousHp - own.hp;
  if (creditRelicId && target.side === 'enemy' && applied > 0 && !Object.hasOwn(RELICS_BY_ID, source) && hasWave2Rules(state)) {
    creditRelicMetric(state.liveStats, creditRelicId, { damage: applied });
  }
  events.push({ type: 'DAMAGE_DEALT', target, amount: applied, source, remainingHp: own.hp });
  if (kind === 'fatigue') events.push({ type: 'FATIGUE_DAMAGE', side: target.side, amount: applied, remainingHp: own.hp });
  if (own.hp <= 0) {
    finishBattle(state, events);
    return;
  }
  if (target.side === 'player' && absorbed > 0 && state.phase === 'playing' && state.loadoutState && !state.loadoutState.counterUsedThisTurn && hasRelic(state, 'player', 'relic_loadout_counter')) {
    state.loadoutState.counterUsedThisTurn = true;
    relicEvent(state, events, 'relic_loadout_counter');
    damage(state, { kind: 'hero', side: 'enemy' }, 1, 'relic_loadout_counter', events, rng, 'player');
    if ((state.phase as string) === 'ended') return;
  }
  if (target.side === 'enemy') phaseShift(state, events, rng);
}
function finishBattle(state: BattleState, events: GameEvent[]) {
  if (state.phase === 'playing' && (state.player.hp <= 0 || state.enemy.hp <= 0)) {
    // 清理本次致死结算前已阵亡的随从，保证终局快照严格满足 isBattleState 契约。
    for (const side of sides) {
      const fallen = state[side].board.filter(unit => unit.health <= 0);
      if (fallen.length) {
        state[side].board = state[side].board.filter(unit => unit.health > 0);
        for (const unit of fallen) {
          events.push({ type: 'UNIT_DIED', unitUid: unit.uid, side: unit.owner, defId: unit.defId });
        }
      }
    }
    if (state.load) state.load.pendingTransactions = [];
    state.phase = 'ended';
    // 同时死亡时玩家失败，保证所有客户端采用同一胜负规则。
    state.winner = state.player.hp <= 0 ? 'enemy' : 'player';
    events.push({ type: 'BATTLE_ENDED', winner: state.winner, reason: 'hero_defeated' });
  }
}
function draw(state: BattleState, side: Side, amount: number, events: GameEvent[], rng: () => number, sourceRelicId?: string) {
  const own = state[side];
  for (let i = 0; i < amount && state.phase === 'playing'; i++) {
    const card = own.deck.shift();
    if (!card) {
      damage(state, { kind: 'hero', side }, ++own.fatigueCount, 'fatigue', events, rng, undefined, 'fatigue');
      finishBattle(state, events);
    } else if (own.hand.length === MAX_HAND_SIZE) {
      (own.discardPile ??= []).push(card);
      events.push({ type: 'CARD_BURNED', side, defId: card.defId });
    } else {
      activateFirstDrawDiscount(card);
      own.hand.push(card);
      if (sourceRelicId && side === 'player' && hasWave2Rules(state)) {
        creditRelicMetric(state.liveStats, sourceRelicId, { draw: 1 });
      }
      events.push({ type: 'CARD_DRAWN', side, cardUid: card.uid, defId: card.defId });
    }
  }
}
function healHero(state: BattleState, side: Side, amount: number, events: GameEvent[], sourceRelicId?: string) {
  const own = state[side];
  // 英雄已归零或战斗已结束时禁止普通治疗复活（免死仅由 damage 内的 relic_cheat_death 拦截）；零停机挑战禁止玩家英雄生命恢复。
  if (state.phase === 'ended' || own.hp <= 0 || amount <= 0) return;
  if (side === 'player' && state.challengeMode === 'zero_downtime') return;
  const applied = Math.min(amount, own.maxHp - own.hp);
  own.hp += applied;
  if (applied > 0 && sourceRelicId && side === 'player' && hasWave2Rules(state)) {
    creditRelicMetric(state.liveStats, sourceRelicId, { heal: applied });
  }
  events.push({ type: 'HEAL_APPLIED', target: { kind: 'hero', side }, amount: applied, remainingHp: own.hp });
}
interface BuffMeta {
  origin: EffectOrigin;
  sourceCardUid?: string;
}
function buff(state: BattleState, unit: BoardUnit, attack: number, health: number, events: GameEvent[], grantRush = false, meta?: BuffMeta) {
  if (state.phase === 'ended') return;
  unit.attack += attack;
  unit.health += health;
  unit.maxHealth += health;
  if (grantRush) {
    // 已攻击过的突袭随从不会因再次赋予突袭获得额外攻击。
    if (!unit.hasRush && unit.summonedThisTurn && unit.frozenTurns === 0) unit.attacksRemaining = 1;
    unit.hasRush = true;
    if (!unit.keywords.includes('rush')) unit.keywords.push('rush');
  }
  events.push({ type: 'UNIT_BUFFED', unitUid: unit.uid, attackDelta: attack, healthDelta: health });
  if (
    meta?.origin === 'manual' &&
    meta.sourceCardUid &&
    (attack > 0 || health > 0) &&
    attack >= 0 &&
    health >= 0 &&
    state.activeSide === 'player' &&
    unit.owner === 'player' &&
    unit.health > 0 &&
    state.coreRelic &&
    !state.coreRelic.occUsedThisTurn &&
    hasRelic(state, 'player', 'relic_occ_amplifier')
  ) {
    const sources = (state.coreRelic.occBuffSourcesByUnit[unit.uid] ??= []);
    if (!sources.includes(meta.sourceCardUid)) {
      sources.push(meta.sourceCardUid);
      if (sources.length >= 2) {
        state.coreRelic.occUsedThisTurn = true;
        relicEvent(state, events, 'relic_occ_amplifier');
        buff(state, unit, attack, health, events, false, { origin: 'triggered' });
      }
    }
  }
}
function freeze(state: BattleState, unit: BoardUnit, events: GameEvent[], rng: RandomPicker) {
  if (state.phase === 'ended' || unit.health <= 0) return;
  // 冻结持续到接下来的所属方回合结束；当前方已在回合中时也不会提前清除。
  unit.frozenTurns = 1;
  unit.frozenOnTurn = state.turn + (state.activeSide === unit.owner ? 2 : 1);
  unit.attacksRemaining = 0;
  events.push({ type: 'UNIT_FROZEN', unitUid: unit.uid, side: unit.owner });
  const side = otherSide(unit.owner);
  for (const ally of state[side].board) {
    if ((state.phase as string) === 'ended') return;
    if (ally.health <= 0 || ally.passiveTrigger !== 'on_enemy_frozen') continue;
    gainArmor(state, side, 2, events);
    buff(state, ally, 1, 1, events);
  }
  if ((state.phase as string) !== 'ended' && hasRelic(state, side, 'relic_cryo_resonance_lens')) {
    relicEvent(state, events, 'relic_cryo_resonance_lens');
    // 固定穿透伤害保留目标护盾，也不叠加冻结增伤。
    damage(state, { kind: 'unit', uid: unit.uid }, 2, 'relic_cryo_resonance_lens', events, rng, undefined, 'piercing');
  }
}
interface EffectTask {
  effects: CardEffect[];
  side: Side;
  source: string;
  sourceUid?: string;
  sourceCardUid?: string;
  target?: Target;
  spell: boolean;
  combo?: boolean;
  killedTarget?: boolean;
  origin: EffectOrigin;
  creditRelicId?: string;
  onKillLoadDelta?: number;
  gcGenerate?: { defId: string; upgraded?: boolean; labMod?: CardLabMod };
  clusterRevive?: { defId: string; upgraded?: boolean; labMod?: CardLabMod };
}
/** 统一结算并发回收开局套组插件：己方回合首次友方阵亡或回手时各处共用同一入口，严格单次触发。 */
function triggerLoadoutRecycle(state: BattleState, events: GameEvent[], rng?: RandomPicker, tasks?: EffectTask[]): void {
  if (
    state.phase !== 'playing' ||
    state.activeSide !== 'player' ||
    !state.load ||
    !state.loadoutState ||
    state.loadoutState.recycleUsedThisTurn ||
    !hasRelic(state, 'player', 'relic_loadout_recycle')
  ) return;
  state.loadoutState.recycleUsedThisTurn = true;
  relicEvent(state, events, 'relic_loadout_recycle');
  applyLoadDelta(state, -1, 'relic_loadout_recycle', 'relic', events);
  state.player.energy += 1;
  if (hasWave2Rules(state)) {
    creditRelicMetric(state.liveStats, 'relic_loadout_recycle', { energySaved: 1 });
  }
  energyEvent(state, 'player', events);
  if (state.player.board.length < MAX_BOARD_SIZE) {
    summon(state, 'player', 'token_rush_1_1', events);
  } else if (tasks) {
    tasks.push({
      effects: [{ type: 'damage', amount: 2 }],
      target: { kind: 'hero', side: 'enemy' },
      side: 'player',
      source: 'relic_loadout_recycle',
      spell: false,
      origin: 'triggered',
    });
  } else if (rng) {
    damage(state, { kind: 'hero', side: 'enemy' }, 2, 'relic_loadout_recycle', events, rng, 'player');
  }
  if ((state.phase as string) === 'playing') {
    const firstSurvivor = state.player.board.find(u => u.health > 0);
    if (firstSurvivor) buff(state, firstSurvivor, 1, 0, events);
  }
}
/** 每批死亡先整体移出战场，再把亡语加入队列，避免满场亡语丢失和递归调用。 */
function collectDeaths(state: BattleState, events: GameEvent[]): EffectTask[] {
  if (state.phase === 'ended') return [];
  const dead = sides.flatMap(side => state[side].board.filter(unit => unit.health <= 0));
  for (const side of sides) state[side].board = state[side].board.filter(unit => unit.health > 0);
  const tasks: EffectTask[] = [];
  const deferredRevives: EffectTask[] = [];
  for (const unit of dead) {
    const own = state[unit.owner];
    own.unitsDiedThisTurn = (own.unitsDiedThisTurn ?? 0) + 1;
    if (!CARDS_BY_ID[unit.defId].isToken) {
      (state[unit.owner].discardPile ??= []).push({
        uid: unit.uid,
        defId: unit.defId,
        ...(unit.upgraded ? { upgraded: true } : {}),
        ...(unit.labMod ? { labMod: structuredClone(unit.labMod) } : {}),
        ...(unit.generated ? { generated: true } : {}),
      });
    }
    events.push({ type: 'UNIT_DIED', unitUid: unit.uid, side: unit.owner, defId: unit.defId });
    if (hasRelic(state, unit.owner, 'relic_death_heal')) {
      relicEvent(state, events, 'relic_death_heal');
      healHero(state, unit.owner, 1, events, 'relic_death_heal');
    }
    const effects = getEffectiveCardDef(unit.defId, unit.upgraded, getRulesVersion(state), unit.labMod).onDeathEffects;
    if (effects) tasks.push({ effects, side: unit.owner, source: unit.defId, sourceUid: unit.uid, spell: false, origin: 'triggered' });
    if (own.unitsDiedThisTurn === 1 && hasRelic(state, unit.owner, 'relic_reclaim_capacitor')) {
      relicEvent(state, events, 'relic_reclaim_capacitor');
      tasks.push({ effects: drawAndEnergy(1, 1), side: unit.owner, source: 'relic_reclaim_capacitor', spell: false, origin: 'triggered' });
    }
    if (unit.owner === 'player') {
      triggerLoadoutRecycle(state, events, undefined, tasks);
    }
    if (unit.owner === 'player' && state.coreRelic) {
      state.coreRelic.allyDeathsTotal++;
      const baseDef = CARDS_BY_ID[unit.defId];
      if (!baseDef.isToken && !unit.generated) {
        state.coreRelic.lastNonTokenAllyDead = {
          defId: unit.defId,
          ...(unit.upgraded ? { upgraded: true } : {}),
          ...(unit.labMod ? { labMod: structuredClone(unit.labMod) } : {}),
        };
      }
      if (
        hasRelic(state, 'player', 'relic_gc_collector') &&
        state.coreRelic.gcTriggers < 2 &&
        state.coreRelic.allyDeathsTotal % 3 === 0 &&
        state.coreRelic.lastNonTokenAllyDead
      ) {
        // 先占用每场 2 次额度，再入队生成手牌，防止嵌套死亡重入。
        state.coreRelic.gcTriggers++;
        tasks.push({
          effects: [],
          side: 'player',
          source: 'relic_gc_collector',
          spell: false,
          origin: 'generated',
          gcGenerate: structuredClone(state.coreRelic.lastNonTokenAllyDead),
        });
      }
      if (
        hasRelic(state, 'player', 'relic_active_active_cluster') &&
        !state.coreRelic.activeClusterUsed &&
        !baseDef.isToken &&
        !unit.generated &&
        baseDef.cost >= 3
      ) {
        // 先占用每场 1 次额度；复活任务排在本批正常亡语结算之后再检查空位。
        state.coreRelic.activeClusterUsed = true;
        deferredRevives.push({
          effects: [],
          side: 'player',
          source: 'relic_active_active_cluster',
          spell: false,
          origin: 'triggered',
          clusterRevive: {
            defId: unit.defId,
            ...(unit.upgraded ? { upgraded: true } : {}),
            ...(unit.labMod ? { labMod: structuredClone(unit.labMod) } : {}),
          },
        });
      }
    }
  }
  if (dead.length) recomputeAuras(state, events);
  return [...tasks, ...deferredRevives];
}
function drawAndEnergy(draw = 0, gainEnergy = 0): CardEffect[] {
  const effects: CardEffect[] = [];
  if (draw) effects.push({ type: 'draw', amount: draw });
  if (gainEnergy) effects.push({ type: 'gain_energy', amount: gainEnergy });
  return effects;
}
function executeEffects(state: BattleState, initial: EffectTask[], events: GameEvent[], rng: RandomPicker) {
  const queue = [...initial];
  let steps = 0;
  while (queue.length && state.phase === 'playing') {
    if (++steps > 10000) throw new Error('Effect resolution limit exceeded');
    const task = queue.shift()!;
    if (task.gcGenerate) {
      const src = task.gcGenerate;
      relicEvent(state, events, 'relic_gc_collector');
      if (state.player.hand.length >= MAX_HAND_SIZE) {
        events.push({ type: 'CARD_GENERATED', side: 'player', defId: src.defId, source: 'relic_gc_collector', failed: 'hand_full' });
      } else {
        const effDef = getEffectiveCardDef(src.defId, src.upgraded, getRulesVersion(state), src.labMod);
        const generatedCard: CardInstance = {
          uid: uid(state),
          defId: src.defId,
          ...(src.upgraded ? { upgraded: true } : {}),
          ...(src.labMod ? { labMod: structuredClone(src.labMod) } : {}),
          costModifier: -effDef.cost,
          generated: true,
        };
        state.player.hand.push(generatedCard);
        events.push({ type: 'CARD_GENERATED', side: 'player', cardUid: generatedCard.uid, defId: generatedCard.defId, source: 'relic_gc_collector' });
      }
      continue;
    }
    if (task.clusterRevive) {
      const rev = task.clusterRevive;
      relicEvent(state, events, 'relic_active_active_cluster');
      if (state.player.board.length < MAX_BOARD_SIZE) {
        summon(state, 'player', rev.defId, events, undefined, false, rev.upgraded, false, rev.labMod, true, 1);
      }
      continue;
    }
    const [effect, ...rest] = task.effects;
    if (!effect) continue;
    const own = state[task.side];
    const enemy = state[otherSide(task.side)];
    const targetUnit = task.target?.kind === 'unit' ? findUnit(state, task.target.uid) : undefined;
    const spellBonus = task.spell && hasRelic(state, task.side, 'relic_spell_damage_plus_1') ? 1 : 0;
    if (spellBonus && (effect.type === 'damage' || effect.type === 'damage_all_enemies' || effect.type === 'combo_damage' && task.combo || effect.type === 'damage_random_enemy')) relicEvent(state, events, 'relic_spell_damage_plus_1');
    const buffMeta: BuffMeta = { origin: task.origin, sourceCardUid: task.sourceCardUid };
    switch (effect.type) {
      case 'sacrifice_ally':
        if (targetUnit) {
          targetUnit.health = 0;
          // 阵亡队列先结算宕机与遗物，再执行本牌的抽牌和回能。
          rest.unshift(...drawAndEnergy(effect.draw, effect.gainEnergy));
        }
        break;
      case 'scale_self_by_allies': {
        const self = own.board.find(unit => unit.uid === task.sourceUid);
        if (!self) break;
        const count = own.board.length - 1;
        if (count) buff(state, self, count * effect.atkPerAlly, count * effect.hpPerAlly, events, false, buffMeta);
        if (effect.summonDefId && effect.thresholdForSummon !== undefined && count >= effect.thresholdForSummon)
          summon(state, task.side, effect.summonDefId, events);
        break;
      }
      case 'if_allies_at_least':
        if (own.board.length >= effect.count) rest.unshift(...drawAndEnergy(effect.draw, effect.gainEnergy));
        break;
      case 'reaper_entry_burst': {
        const count = own.unitsDiedThisTurn ?? 0;
        const self = own.board.find(unit => unit.uid === task.sourceUid);
        if (count && self) {
          const bonus = count * effect.selfBuffPerDeath;
          buff(state, self, bonus, bonus, events, false, buffMeta);
          if (effect.shieldIfDeathsAtLeast !== undefined && count >= effect.shieldIfDeathsAtLeast) {
            self.hasShield = true;
            if (!self.keywords.includes('shield')) self.keywords.push('shield');
          }
          rest.unshift({ type: 'damage_all_enemies', amount: count * effect.aoePerDeath });
        }
        break;
      }
      case 'if_shield_broken_this_turn':
        if (own.shieldBrokenThisTurn) rest.unshift({ type: 'damage_all_enemies', amount: effect.damageAllEnemies }, ...drawAndEnergy(effect.draw));
        break;
      case 'damage_equal_armor': {
        const half = effect.roundUpHalf ? Math.ceil(own.armor / 2) : Math.floor(own.armor / 2);
        if (!effect.halfAoe && effect.onKillLoadDelta) task.onKillLoadDelta = effect.onKillLoadDelta;
        rest.unshift({ type: effect.halfAoe ? 'damage_all_enemies' : 'damage',
          amount: Math.max(effect.minDamage, effect.halfAoe ? half : own.armor) });
        break;
      }
      case 'cryo_shatter_all': {
        let hits = 0;
        for (const unit of [...enemy.board]) {
          if (isEnded(state)) break;
          if (unit.frozenTurns === 0) freeze(state, unit, events, rng);
          else {
            if (!hits && spellBonus) relicEvent(state, events, 'relic_spell_damage_plus_1');
            damage(state, { kind: 'unit', uid: unit.uid }, effect.frozenDamage + spellBonus, task.source, events, rng, task.side, undefined, undefined, task.creditRelicId);
            hits++;
          }
        }
        if (hits && !isEnded(state)) {
          if (effect.loadReductionPerFrozen && task.side === 'player' && state.load) {
            const reduction = Math.min(effect.maxLoadReduction ?? hits * effect.loadReductionPerFrozen, hits * effect.loadReductionPerFrozen);
            if (reduction > 0) rest.unshift({ type: 'change_load', delta: -reduction });
          }
          rest.unshift({ type: 'gain_energy', amount: hits * effect.energyPerHit });
        }
        break;
      }
      case 'discount_spells_this_turn':
        own.turnSpellCostDiscount = (own.turnSpellCostDiscount ?? 0) + effect.amount;
        if (own.spellsPlayedThisTurn && effect.drawIfSpellPlayed) rest.unshift({ type: 'draw', amount: effect.drawIfSpellPlayed });
        break;
      case 'spell_chain_random_hits': {
        // 每次命中独立排队，使后续命中能选中宕机新召唤的随从。
        const hits = Math.min(effect.maxHits, Math.max(effect.minHits, own.spellsPlayedThisTurn ?? 0));
        for (let i = 0; i < hits; i++) rest.unshift({ type: 'damage_random_enemy', amount: effect.damagePerHit });
        break;
      }
      case 'damage':
      case 'combo_damage':
        if (effect.type === 'combo_damage' && !task.combo) break;
        if (task.target) damage(state, task.target, effect.amount * (effect.type === 'damage' && effect.doubleIfFrozen && targetUnit && targetUnit.frozenTurns > 0 ? 2 : 1) + spellBonus, task.source, events, rng, task.side, undefined, undefined, task.creditRelicId);
        if (targetUnit && targetUnit.health <= 0) {
          task.killedTarget = true;
          if (task.onKillLoadDelta && task.side === 'player' && state.load && !isEnded(state)) {
            const delta = task.onKillLoadDelta;
            task.onKillLoadDelta = undefined;
            applyLoadDelta(state, delta, task.source, 'card_effect', events);
          }
        }
        break;
      case 'damage_all_enemies':
        for (const unit of [...enemy.board]) {
          if (isEnded(state)) break;
          damage(state, { kind: 'unit', uid: unit.uid }, effect.amount + spellBonus, task.source, events, rng, task.side, undefined, undefined, task.creditRelicId);
        }
        break;
      case 'gain_armor': gainArmor(state, task.side, effect.amount, events, task.creditRelicId); break;
      case 'gain_armor_per_shield': gainArmor(state, task.side, Math.max(2, own.board.filter(unit => unit.hasShield).length * effect.amount), events, task.creditRelicId); break;
      case 'damage_random_enemy':
        hitRandomEnemy(state, task.side, effect.amount + spellBonus, task.source, events, rng, task.creditRelicId);
        finishBattle(state, events);
        break;
      case 'combo_gain_energy': if (!task.combo) break;
        own.energy += effect.amount;
        if (effect.amount > 0 && task.side === 'player' && hasWave2Rules(state)) {
          creditRelicMetric(state.liveStats, task.creditRelicId ?? task.source, { energySaved: effect.amount });
        }
        energyEvent(state, task.side, events); break;
      case 'combo_draw': if (task.combo) draw(state, task.side, effect.amount, events, rng, task.creditRelicId ?? task.source); break;
      case 'combo_buff_unit': {
        const recipient = targetUnit ?? (task.sourceUid ? findUnit(state, task.sourceUid) : undefined);
        if (task.combo && recipient) buff(state, recipient, effect.attack, effect.health, events, false, buffMeta);
        break;
      }
      case 'heal_hero': healHero(state, task.side, effect.amount, events, task.creditRelicId); break;
      case 'gain_energy':
        own.energy += effect.amount;
        if (effect.amount > 0 && task.side === 'player' && hasWave2Rules(state)) {
          creditRelicMetric(state.liveStats, task.creditRelicId ?? task.source, { energySaved: effect.amount });
        }
        energyEvent(state, task.side, events);
        break;
      case 'give_shield_all_allies':
        for (const unit of own.board) { unit.hasShield = true; if (!unit.keywords.includes('shield')) unit.keywords.push('shield'); }
        break;
      case 'draw': draw(state, task.side, effect.amount, events, rng, task.creditRelicId ?? task.source); break;
      case 'summon':
        for (let i = 0; i < effect.count; i++) summon(state, task.side, effect.defId, events);
        break;
      case 'buff_unit': if (targetUnit) buff(state, targetUnit, effect.attack, effect.health, events, effect.grantRush, buffMeta); break;
      case 'buff_all_allies':
        for (const unit of own.board) if (!effect.otherOnly || unit.uid !== task.sourceUid) buff(state, unit, effect.attack, effect.health, events, effect.grantRush, buffMeta);
        break;
      case 'give_shield': if (targetUnit) { targetUnit.hasShield = true; if (!targetUnit.keywords.includes('shield')) targetUnit.keywords.push('shield'); } break;
      case 'freeze_unit': if (targetUnit) freeze(state, targetUnit, events, rng); break;
      case 'freeze_random_enemy': if (enemy.board.length) freeze(state, enemy.board[pickIndex(state, enemy.board.length, rng)], events, rng); break;
      case 'freeze_highest_enemy': {
        const highest = strongest(enemy.board.filter(unit => unit.health > 0 && unit.frozenTurns === 0));
        if (highest) freeze(state, highest, events, rng);
        break;
      }
      case 'freeze_all_enemies':
        for (const unit of [...enemy.board]) {
          if (isEnded(state)) break;
          freeze(state, unit, events, rng);
        }
        break;
      case 'change_load':
        if (task.side === 'player' && state.load) applyLoadDelta(state, effect.delta, task.source, 'card_effect', events);
        break;
      case 'high_load_taunt_hp': {
        const self = task.sourceUid ? own.board.find(unit => unit.uid === task.sourceUid) : undefined;
        if (self && self.health > 0 && task.side === 'player' && state.load && isHighLoad(state.load.value)) {
          self.hasTaunt = true;
          if (!self.keywords.includes('taunt')) self.keywords.push('taunt');
          buff(state, self, 0, effect.healthBonus, events, false, buffMeta);
        }
        break;
      }
      case 'destroy_unit': if (targetUnit) { targetUnit.health = 0; task.killedTarget = true; } break;
      case 'bounce_unit':
        if (targetUnit) {
          const owner = state[targetUnit.owner];
          if (owner.hand.length === MAX_HAND_SIZE) targetUnit.health = 0;
          else {
            owner.board = owner.board.filter(unit => unit.uid !== targetUnit.uid);
            owner.hand.push({
              uid: targetUnit.uid,
              defId: targetUnit.defId,
              ...(targetUnit.upgraded ? { upgraded: true } : {}),
              ...(targetUnit.labMod ? { labMod: structuredClone(targetUnit.labMod) } : {}),
              ...(targetUnit.generated ? { generated: true } : {}),
              costModifier: effect.costModifier ?? -1,
            });
            events.push({ type: 'UNIT_BOUNCED', unitUid: targetUnit.uid, owner: targetUnit.owner, defId: targetUnit.defId });
            recomputeAuras(state, events);
            // 友方牌面回手同样兑现并发回收套组插件，满手转阵亡路径则交由随后 collectDeaths 单次触发。
            if (targetUnit.owner === 'player') triggerLoadoutRecycle(state, events, rng);
          }
        }
        break;
      case 'aura_ally_atk': {
        const provider = task.sourceUid ? findUnit(state, task.sourceUid) : undefined;
        if (provider) {
          provider.allyAtkAura = (provider.allyAtkAura ?? CARDS_BY_ID[provider.defId].aura?.allyAtkBonus ?? 0) + effect.amount;
          recomputeAuras(state, events);
        }
        break;
      }
      case 'on_kill_gain_energy': if (task.killedTarget) {
        own.energy += effect.amount;
        if (effect.amount > 0 && task.side === 'player' && hasWave2Rules(state)) {
          creditRelicMetric(state.liveStats, task.creditRelicId ?? task.source, { energySaved: effect.amount });
        }
        energyEvent(state, task.side, events);
      } break;
      case 'on_kill_draw': if (task.killedTarget) draw(state, task.side, effect.amount, events, rng, task.creditRelicId ?? task.source); break;
      case 'idempotent_mark':
        if (task.side === 'player' && state.load) {
          state.load.idempotentActive = true;
          if (effect.loadReduction) applyLoadDelta(state, -effect.loadReduction, task.source, 'card_effect', events);
        }
        break;
      case 'tcc_transaction':
        if (task.side === 'player' && state.load) {
          state.load.pendingTransactions.push({ upgraded: !!effect.upgraded });
        }
        break;
      case 'cas_verify':
        if (targetUnit) {
          if (targetUnit.attack === targetUnit.baseAttack) {
            buff(state, targetUnit, effect.successAtk, effect.successHp ?? 0, events, false, buffMeta);
            targetUnit.hasShield = true;
            if (!targetUnit.keywords.includes('shield')) targetUnit.keywords.push('shield');
          } else {
            buff(state, targetUnit, effect.failAtk, 0, events, false, buffMeta);
            if (task.side === 'player' && state.load) {
              applyLoadDelta(state, -effect.failLoadReduction, task.source, 'card_effect', events);
            }
          }
        }
        break;
    }
    // 抽牌、反伤或阶段伤害可能直接结束战斗，立即停止后续结算。
    if (isEnded(state)) return;
    // 将当前效果后续部分排在本次死亡亡语之后；每次死亡只进入队列一次。
    queue.unshift(...collectDeaths(state, events), { ...task, effects: rest });
  }
  finishBattle(state, events);
}
function settleDeaths(state: BattleState, events: GameEvent[], rng: () => number) { executeEffects(state, collectDeaths(state, events), events, rng); }

export function getValidTargets(state: BattleState, preview: ActionPreview): Target[] {
  if (state.phase !== 'playing') return [];
  const side = state.activeSide;
  const enemySide = otherSide(side);
  if (preview.type === 'ATTACK') {
    const unit = state[side].board.find(item => item.uid === preview.attackerUid);
    if (!unit || unit.attacksRemaining <= 0 || unit.frozenTurns > 0 || unit.attack <= 0) return [];
    const enemies = state[enemySide].board;
    const taunts = enemies.filter(item => item.hasTaunt);
    const targets: Target[] = (taunts.length ? taunts : enemies).map(item => ({ kind: 'unit', uid: item.uid }));
    if (!taunts.length && !unit.summonedThisTurn) targets.push({ kind: 'hero', side: enemySide });
    return targets;
  }
  const card = state[side].hand.find(item => item.uid === preview.cardUid);
  if (!card) return [];
  return cardTargets(state, side, getEffectiveCardDef(card.defId, card.upgraded, getRulesVersion(state), card.labMod).targetSpec);
}
/** 选牌与起手保底共用目标规则，候选牌可以仍在牌库中。 */
function cardTargets(state: BattleState, side: Side, spec: CardDef['targetSpec']): Target[] {
  const targets: Target[] = [];
  for (const owner of sides) {
    const isEnemy = owner !== side;
    if (spec === 'any_character' || spec === 'enemy_character' && isEnemy) targets.push({ kind: 'hero', side: owner });
    if (spec === 'any_unit' || spec === 'any_character' || (spec === 'enemy_unit' || spec === 'enemy_character') && isEnemy || spec === 'ally_unit' && !isEnemy) {
      targets.push(...state[owner].board.map(item => ({ kind: 'unit' as const, uid: item.uid })));
    }
  }
  return targets;
}
export function getHeroPowerCost(state: BattleState, side: Side): number {
  return hasRelic(state, side, 'relic_class_concurrency') && !state[side].heroPowerUsedThisBattle ? 0 : state[side].heroPowerCost;
}
export function enemyPowerHasEffect(state: BattleState): boolean {
  const { enemy, player, enemyPhaseTwoTriggered: second } = state;
  const room = enemy.board.length < MAX_BOARD_SIZE;
  switch (ENCOUNTERS_BY_ID[state.encounterId].heroPowerId) {
    case 'summon_small': case 'summon_guard': case 'summon_pair': return room;
    case 'summon_phase': return room || second;
    case 'summon_taunt_heal': return room || enemy.hp < enemy.maxHp || second;
    case 'abyss_adaptive': return room || second && (state.enemyAdaptiveMode !== 'anti_swarm' || player.board.length > 0);
    case 'shield_heal': return enemy.hp < enemy.maxHp || enemy.board.some(unit => !unit.hasShield);
    case 'freeze_area': return player.board.length > 0;
    case 'buff_allies': return enemy.board.length > 0;
    default: return true;
  }
}
export function canUsePower(state: BattleState): boolean {
  const side = state.activeSide;
  const own = state[side];
  if (own.heroPowerUsedThisTurn || own.heroPowerCooldownLeft > 0 || own.energy < getHeroPowerCost(state, side)) return false;
  if (side === 'enemy') return enemyPowerHasEffect(state);
  const classId = state.playerClassId ?? 'concurrency';
  const loadoutId = state.playerLoadoutId ?? getDefaultLoadoutId(classId);
  if (loadoutId === 'concurrency_recycle') return own.board.length > 0;
  if (loadoutId === 'resilience_counter' || loadoutId === 'ops_script') return true;
  if (classId !== 'concurrency') return true;
  if (own.board.length < MAX_BOARD_SIZE) return true;
  return hasSystemLoad(state) && (state.load?.value ?? 0) >= LOAD_HIGH_MIN;
}
function useEnemyPower(state: BattleState, events: GameEvent[], rng: RandomPicker) {
  const encounter = ENCOUNTERS_BY_ID[state.encounterId];
  const { enemy, player, enemyPhaseTwoTriggered: second } = state;
  const power = encounter.heroPowerId;
  const randomUnit = (units: BoardUnit[]) => units.length ? units[pickIndex(state, units.length, rng)] : undefined;
  const freezeRandom = (units: BoardUnit[]) => {
    const target = randomUnit(units);
    if (target) freeze(state, target, events, rng);
  };
  enemy.heroPowerCooldownLeft = second && encounter.phaseTwoStyle === 'deadlock_chains' ? 1 : encounter.heroPowerCooldown;
  if (state.coreRelic?.enemyFirstPowerCdReduction && !state.coreRelic.enemyFirstPowerCdConsumed) {
    state.coreRelic.enemyFirstPowerCdConsumed = true;
    enemy.heroPowerCooldownLeft = Math.max(1, enemy.heroPowerCooldownLeft - state.coreRelic.enemyFirstPowerCdReduction);
  }
  switch (power) {
    case 'buff_allies':
      for (const unit of enemy.board) buff(state, unit, 1, 1, events);
      break;
    case 'freeze_and_ping': {
      const targets = second ? player.board.filter(unit => !unit.frozenTurns) : player.board;
      freezeRandom(targets);
      if ((state.phase as string) === 'ended') break;
      hitPlayer(state, 2, power, events, rng);
      if ((state.phase as string) === 'ended') break;
      if (second && !targets.length && player.hp > 0) hitPlayer(state, 2, power, events, rng);
      break;
    }
    case 'summon_taunt_heal':
      summon(state, 'enemy', 'token_taunt_2_2', events);
      if (second) for (const unit of enemy.board) buff(state, unit, 1, 1, events);
      healHero(state, 'enemy', 2, events);
      break;
    case 'damage_split': {
      hitPlayer(state, 1, power, events, rng);
      if ((state.phase as string) === 'ended') break;
      const target = randomUnit(player.board);
      if (target) damage(state, { kind: 'unit', uid: target.uid }, 1, power, events, rng);
      break;
    }
    case 'summon_phase':
      if (second) flood(state, events, rng);
      else summon(state, 'enemy', 'token_boss_1_1', events);
      break;
    case 'abyss_adaptive':
      if (!second) summon(state, 'enemy', 'enemy_zombie_coro_1_2_1', events);
      else if (state.enemyAdaptiveMode === 'anti_swarm') {
        hitPlayerUnits(state, 1, power, events, rng);
        if ((state.phase as string) === 'ended') break;
        summon(state, 'enemy', 'token_boss_1_1', events);
      } else if (state.enemyAdaptiveMode === 'anti_armor') {
        hitPlayer(state, 3, power, events, rng);
        if ((state.phase as string) === 'ended') break;
        const ally = randomUnit(enemy.board);
        if (ally) buff(state, ally, 1, 1, events);
      } else {
        freezeRandom(player.board);
        if ((state.phase as string) === 'ended') break;
        gainArmor(state, 'enemy', 2, events);
        hitPlayer(state, 1, power, events, rng);
      }
      break;
    case 'summon_guard': summon(state, 'enemy', 'token_taunt_2_2', events); break;
    case 'summon_small': case 'summon_pair':
      summon(state, 'enemy', 'token_boss_1_1', events);
      if (power === 'summon_pair') summon(state, 'enemy', 'token_boss_1_1', events);
      break;
    case 'shield_heal': {
      const target = strongest(enemy.board.filter(unit => !unit.hasShield));
      if (target) target.hasShield = true;
      healHero(state, 'enemy', 2, events);
      break;
    }
    case 'freeze_area':
      freezeRandom(player.board.filter(unit => !unit.frozenTurns));
      if ((state.phase as string) === 'ended') break;
      hitPlayerUnits(state, 1, power, events, rng);
      break;
    default: throw new Error('Unknown enemy power: ' + power);
  }
}
/** 包含所有合法目标和随从插入位置；目标查询不承担费用判定。 */
export function getLegalActions(state: BattleState): PlayerAction[] {
  if (state.phase !== 'playing') return [];
  const own = state[state.activeSide];
  const actions: PlayerAction[] = [];
  for (const card of own.hand) {
    const def = getEffectiveCardDef(card.defId, card.upgraded, getRulesVersion(state), card.labMod);
    const cost = getCardCost(state, state.activeSide, card);
    const overdraft = getCardOverdraftAmount(state, state.activeSide, card);
    if (cost > own.energy + overdraft || def.type === 'unit' && own.board.length >= MAX_BOARD_SIZE) continue;
    const targets = getValidTargets(state, { type: 'PLAY_CARD', cardUid: card.uid });
    const choices: (Target | undefined)[] = def.targetSpec === 'none' ? [undefined] : targets;
    // 原有伤害随从沿用自动目标；可选目标随从仅在目标列表为空时跳过效果。
    if (def.type === 'unit' && def.targetSpec !== 'none' && (!def.targetOptionalWhenEmpty || targets.length === 0)) choices.push(undefined);
    for (const target of choices) {
      if (def.type === 'unit') for (let position = 0; position <= own.board.length; position++) actions.push({ type: 'PLAY_CARD', cardUid: card.uid, target, position });
      else actions.push({ type: 'PLAY_CARD', cardUid: card.uid, target });
    }
  }
  for (const unit of own.board) for (const target of getValidTargets(state, { type: 'ATTACK', attackerUid: unit.uid })) actions.push({ type: 'ATTACK', attackerUid: unit.uid, target });
  if (canUsePower(state)) actions.push({ type: 'USE_HERO_POWER' });
  actions.push({ type: 'END_TURN' });
  return actions;
}
function startTurn(state: BattleState, side: Side, events: GameEvent[], rng: RandomPicker, initial = false, hadFrozenPlayerUnit = false) {
  if (state.phase !== 'playing') return;
  state.activeSide = side;
  const own = state[side];
  own.maxEnergy = Math.min(MAX_ENERGY, own.maxEnergy + 1);
  own.lockedEnergyThisTurn = own.lockedEnergyNextTurn;
  own.lockedEnergyNextTurn = 0;
  if (state.loadoutState) {
    state.loadoutState.counterUsedThisTurn = false;
    if (side === 'player') {
      state.loadoutState.recycleUsedThisTurn = false;
      state.loadoutState.scriptUsedThisTurn = false;
      state.loadoutState.nextSpellDiscountThisTurn = 0;
    }
  }
  if (side === 'player' && state.coreRelic) {
    state.coreRelic.eventSourcingUsedThisTurn = false;
    delete state.coreRelic.firstEligibleSpellThisTurn;
    state.coreRelic.occUsedThisTurn = false;
    state.coreRelic.occBuffSourcesByUnit = {};
    state.coreRelic.overloadSchedulerUsedThisTurn = false;
    state.coreRelic.hotColdUsedThisTurn = false;
    state.coreRelic.reflectorLoadUsedThisTurn = false;
    state.coreRelic.overdraftLockedThisTurn = state.coreRelic.overdraftLockedNextTurn;
    state.coreRelic.overdraftLockedNextTurn = 0;
  }
  const totalLocked = getLockedEnergyThisTurn(state, side);
  own.energy = Math.max(0, own.maxEnergy - totalLocked);
  if (side === 'player' && state.turn === 3 && state.coreRelic?.turn2EnergyPenalty) {
    own.energy = Math.max(0, own.energy - state.coreRelic.turn2EnergyPenalty);
  }
  own.heroPowerUsedThisTurn = false;
  own.heroPowerCooldownLeft = Math.max(0, own.heroPowerCooldownLeft - 1);
  own.unitsPlayedThisTurn = 0;
  own.cardsPlayedThisTurn = 0;
  // 每个全局回合都重置，玩家与敌人回合各可触发一次破盾护甲。
  for (const owner of sides) {
    state[owner].shieldBrokenThisTurn = false;
    state[owner].unitsSummonedThisTurn = 0;
    state[owner].unitsDiedThisTurn = 0;
    state[owner].spellsPlayedThisTurn = 0;
    state[owner].turnSpellCostDiscount = 0;
  }
  for (const unit of own.board) { unit.summonedThisTurn = false; unit.attacksRemaining = unit.frozenTurns > 0 ? 0 : 1; }
  if (initial && hasRelic(state, side, 'relic_start_energy')) {
    relicEvent(state, events, 'relic_start_energy');
    if (side === 'player' && hasWave2Rules(state)) {
      creditRelicMetric(state.liveStats, 'relic_start_energy', { energySaved: 1 });
    }
  }
  events.push({ type: 'TURN_START', side, turn: state.turn, maxEnergy: own.maxEnergy, energy: own.energy, lockedEnergy: totalLocked });
  if (side === 'enemy' && state.bossVariantId === 'deadlock_circular_wait' && state.load &&
      (hadFrozenPlayerUnit || state.player.board.some(u => u.health > 0 && u.frozenTurns > 0))) {
    events.push({ type: 'BOSS_VARIANT_TRIGGERED', variantId: 'deadlock_circular_wait' });
    applyLoadDelta(state, 1, 'boss_variant_deadlock', 'boss_variant', events);
  }
  if (side === 'player' && !initial && state.bossVariantId === 'spike_sustained_surge' && state.enemyPhaseTwoTriggered && state.load) {
    events.push({ type: 'BOSS_VARIANT_TRIGGERED', variantId: 'spike_sustained_surge' });
    applyLoadDelta(state, 1, 'boss_variant_spike', 'boss_variant', events);
  }
  if (side === 'enemy' && state.bossVariantId === 'chaos_adaptive_shift' && state.enemyPhaseTwoTriggered && state.bossVariantState) {
    state.bossVariantState.chaosShiftEnemyTurns++;
    if (state.bossVariantState.chaosShiftEnemyTurns % 2 === 0) {
      const nextMode = selectAdaptiveMode(state);
      state.enemyAdaptiveMode = nextMode;
      events.push({ type: 'BOSS_VARIANT_TRIGGERED', variantId: 'chaos_adaptive_shift', adaptiveMode: nextMode });
    }
  }
  if (hasRelic(state, side, 'relic_cdc_sync_heal')) {
    healHero(state, side, 1, events, 'relic_cdc_sync_heal');
    relicEvent(state, events, 'relic_cdc_sync_heal');
  }
  if (own.board.length && hasRelic(state, side, 'relic_dynamic_pacing_atk')) {
    buff(state, own.board[0], 1, 0, events);
    relicEvent(state, events, 'relic_dynamic_pacing_atk');
  }
  draw(state, side, 1, events, rng);
  if ((state.phase as string) === 'playing') settleDeaths(state, events, rng);
  // 前两个己方回合补牌，给常规抽牌预留两张。主动过牌仍按每次空抽结算疲劳。
  if (state.phase === 'playing' && hasRelic(state, side, 'relic_extra_draw') &&
      state.turn <= 3 && own.deck.length > 2 && own.hand.length < MAX_HAND_SIZE) {
    relicEvent(state, events, 'relic_extra_draw');
    draw(state, side, 1, events, rng, 'relic_extra_draw');
  }
}
export interface BattleOptions {
  rulesVersion?: RulesVersion;
  modifiers?: readonly import('./types').BattleModifier[];
  timedEffects?: readonly TimedRunEffect[];
  deck?: readonly DeckCardEntry[]; empowered?: boolean; deckIds?: readonly string[]; relicIds?: readonly string[];
  playerHp?: number; playerMaxHp?: number; playerClassId?: HeroClassId;
  playerLoadoutId?: LoadoutId; bossVariantId?: BossVariantId; challengeMode?: ChallengeModeId;
  enemyBonusHp?: number; enemyBonusEnergy?: number; enemyPhaseTwoHpThreshold?: number; rng?: () => number;
}
/** 优先保住首回合的合法出牌。换牌时只替换新抽到的最后一张，保留玩家选定的手牌。 */
function ensureLowCostOpening(state: BattleState, energy: number, rng: () => number, returnedUids: ReadonlySet<string> = new Set()) {
  const own = state.player;
  if (!own.hand.length) return;
  // 即使开局获得额外能量，保底牌的实际费用仍限制在两费以内。
  const openingCost = Math.min(2, energy);
  const rv = getRulesVersion(state);
  const playable = (card: CardInstance) => {
    const def = getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod);
    if (getCardCost(state, 'player', card) > openingCost) return false;
    if (def.type === 'unit') return own.board.length < MAX_BOARD_SIZE;
    // 单独的减费指令无法改变场面。保底优先给能直接行动的牌。
    if (def.onPlayEffects?.every(effect => effect.type === 'discount_spells_this_turn')) return false;
    return def.targetSpec === 'none' || cardTargets(state, 'player', def.targetSpec).length > 0;
  };
  const isLowCost = (card: CardInstance) => getCardCost(state, 'player', card) <= 2;
  let index = -1;
  for (const matches of [playable, isLowCost]) {
    if (own.hand.some(matches)) return;
    index = own.deck.findIndex(card => !returnedUids.has(card.uid) && matches(card));
    if (index < 0 && returnedUids.size) index = own.deck.findIndex(matches);
    if (index >= 0) break;
  }
  if (index < 0) return;
  const outgoing = own.hand[own.hand.length - 1];
  const incoming = own.deck[index];
  activateFirstDrawDiscount(incoming);
  own.hand[own.hand.length - 1] = incoming;
  own.deck[index] = outgoing;
  own.deck = shuffle(own.deck, rng);
  return { outgoing, incoming };
}
export function createBattle(encounter: EncounterDef, options: BattleOptions = {}): BattleResult {
  const rng = options.rng ?? createSeededRng(1);
  const playerMaxHp = options.playerMaxHp ?? 30;
  if (!Number.isInteger(playerMaxHp) || playerMaxHp < 1) throw new Error('Invalid player maximum health');
  if (options.playerClassId !== undefined && !['concurrency', 'resilience', 'ops'].includes(options.playerClassId)) throw new Error('Invalid hero class');
  if (options.rulesVersion !== undefined && !isSupportedRulesVersion(options.rulesVersion)) throw new Error('Invalid rules version');
  const rulesVersion: RulesVersion = options.rulesVersion ?? 0;
  const playerClassId: HeroClassId = options.playerClassId ?? 'concurrency';
  if (rulesVersion < 3 && (options.playerLoadoutId !== undefined || options.bossVariantId !== undefined || options.challengeMode !== undefined)) {
    throw new Error('Wave 2 options require rulesVersion >= 3');
  }
  if (options.playerLoadoutId !== undefined && (!isLoadoutId(options.playerLoadoutId) || LOADOUTS_BY_ID[options.playerLoadoutId].classId !== playerClassId)) {
    throw new Error('Invalid hero loadout');
  }
  if (options.bossVariantId !== undefined && (!isBossVariantId(options.bossVariantId) || BOSS_VARIANTS_BY_ID[options.bossVariantId].encounterId !== encounter.id)) {
    throw new Error('Invalid boss variant for encounter');
  }
  if (options.challengeMode !== undefined && !isChallengeModeId(options.challengeMode)) {
    throw new Error('Invalid challenge mode');
  }
  const resolvedLoadoutId = rulesVersion >= 3 ? (options.playerLoadoutId ?? getDefaultLoadoutId(playerClassId)) : undefined;
  const resolvedChallengeMode = rulesVersion >= 3 ? options.challengeMode : undefined;
  const resolvedBossVariantId = rulesVersion >= 3 ? options.bossVariantId : undefined;
  for (const value of [options.enemyBonusHp, options.enemyBonusEnergy, options.enemyPhaseTwoHpThreshold]) {
    if (value !== undefined && (!Number.isInteger(value) || value < 0)) throw new Error('Invalid encounter modifier');
  }
  const sideState = (maxHp: number): SideState => ({ hp: maxHp, armor: 0, maxHp, energy: 0, maxEnergy: 0,
    lockedEnergyNextTurn: 0, lockedEnergyThisTurn: 0, heroPowerCost: 2, heroPowerUsedThisTurn: false,
    heroPowerCooldownLeft: 0, fatigueCount: 0, deck: [], hand: [], board: [], discardPile: [], cardsPlayedThisBattle: 0, cardsPlayedThisTurn: 0,
    heroPowerUsedThisBattle: false, shieldBrokenThisTurn: false, instructionPlayedThisBattle: false,
    unitsSummonedThisTurn: 0, unitsPlayedThisTurn: 0 });
  // 旧地图可能将精英牌组放在强化普通战节点，精英仅使用自身数值与压测加成。
  const empowered = options.empowered && !encounter.isElite;
  const initialLoad = getInitialLoadValue(resolvedChallengeMode);
  const state: BattleState = { version: 1, ...(options.rulesVersion !== undefined ? { rulesVersion } : {}),
    ...(rulesVersion >= 1 ? { load: createInitialLoadState(initialLoad) } : {}),
    ...(rulesVersion >= 2 ? { coreRelic: createInitialCoreRelicState() } : {}),
    ...(rulesVersion >= 3 ? {
      playerLoadoutId: resolvedLoadoutId,
      ...(resolvedBossVariantId ? { bossVariantId: resolvedBossVariantId, bossVariantState: createInitialBossVariantState() } : {}),
      ...(resolvedChallengeMode ? { challengeMode: resolvedChallengeMode } : {}),
      loadoutState: createInitialLoadoutState(),
    } : {}),
    turn: 1, activeSide: 'player', phase: 'playing', winner: null,
    player: sideState(playerMaxHp), enemy: sideState(encounter.maxHp + (empowered ? 6 : 0) + (options.enemyBonusHp ?? 0)), relicIds: [...(options.relicIds ?? [])],
    playerClassId, mulliganDone: false,
    ...(options.enemyPhaseTwoHpThreshold !== undefined ? { enemyPhaseTwoHpThreshold: options.enemyPhaseTwoHpThreshold } : {}),
    cheatDeathUsed: false, encounterId: encounter.id, enemyPhaseTwoTriggered: false, nextUid: 1 };
  if (!ENCOUNTERS_BY_ID[encounter.id]) throw new Error(`Unknown encounter: ${encounter.id}`);
  if (options.playerHp !== undefined) {
    if (!Number.isInteger(options.playerHp) || options.playerHp < 1 || options.playerHp > playerMaxHp) throw new Error('Invalid player health');
    state.player.hp = options.playerHp;
  }
  if (rulesVersion >= 3) {
    state.liveStats = createInitialBattleLiveStats(initialLoad, state.player.hp, state.player.maxHp);
  }
  const activeTimed = rulesVersion >= 2
    ? (options.timedEffects ?? []).filter(effect => effect.remainingBattles > 0 && (!effect.bossOnly || encounter.tier === 'boss'))
    : [];
  const discountByDeckUid = new Map<string, number>();
  for (const effect of activeTimed) {
    if (effect.kind === 'first_draw_discount_1' && effect.targetCardUid) {
      discountByDeckUid.set(effect.targetCardUid, (discountByDeckUid.get(effect.targetCardUid) ?? 0) + 1);
    }
  }
  const makeDeck = (ids: readonly string[]) => shuffle(ids, rng).map(defId => {
    if (!CARDS_BY_ID[defId]) throw new Error(`Unknown card: ${defId}`);
    return { uid: uid(state), defId };
  });
  if (options.deck && options.deckIds) throw new Error('Supply deck or deckIds');
  state.player.deck = options.deck ? shuffle(options.deck, rng).map(card => {
    getEffectiveCardDef(card.defId, card.upgraded, rulesVersion, card.labMod);
    const discount = discountByDeckUid.get(card.uid);
    return {
      uid: uid(state),
      defId: card.defId,
      ...(card.upgraded ? { upgraded: true } : {}),
      ...(card.labMod ? { labMod: structuredClone(card.labMod) } : {}),
      ...(card.temporaryBattlesLeft !== undefined ? { temporaryBattlesLeft: card.temporaryBattlesLeft } : {}),
      ...(discount ? { firstDrawDiscount: discount, deckCardUid: card.uid } : {}),
    };
  }) : makeDeck(options.deckIds ?? STARTER_DECK_IDS);
  state.enemy.maxEnergy = Math.min(MAX_ENERGY, (empowered ? 1 : 0) + (options.enemyBonusEnergy ?? 0));
  state.enemy.energy = state.enemy.maxEnergy;
  const events: GameEvent[] = [];
  actionContexts.set(state, { actionType: 'CREATE_BATTLE', relicTriggers: 0, maxRelicTriggers: MAX_ACTION_RELIC_TRIGGERS });
  try {
    // 按原始牌序逐次摘牌，严格大于时才更新候选，同费保留第一张。洗牌不会影响选择。
    const enemyIds = [...encounter.deckCardIds];
    for (const modifier of options.modifiers ?? []) {
      if (modifier.kind === 'strip_enemy_card' && enemyIds.length) {
        const specified = enemyIds.indexOf(modifier.defId);
        const index = specified >= 0 ? specified : enemyIds.reduce((best, id, i) =>
          CARDS_BY_ID[id].cost > CARDS_BY_ID[enemyIds[best]].cost ? i : best, 0);
        const [defId] = enemyIds.splice(index, 1);
        events.push({ type: 'ENEMY_CARD_REMOVED', sourceEventId: modifier.sourceEventId, requestedDefId: modifier.defId,
          defId, reason: specified >= 0 ? 'specified' : 'highest_cost' });
      }
      if (modifier.kind === 'weaken_enemy_hp') state.enemy.hp = Math.max(1, state.enemy.hp - modifier.amount);
    }
    state.enemy.deck = makeDeck(enemyIds);
    if (hasRelic(state, 'player', 'relic_start_energy')) state.player.maxEnergy = 1;
    if (hasRelic(state, 'player', 'relic_hero_power_1')) state.player.heroPowerCost = 1;
    if (hasRelic(state, 'player', 'relic_class_resilience') && rulesVersion < 2) {
      relicEvent(state, events, 'relic_class_resilience'); gainArmor(state, 'player', 1, events, 'relic_class_resilience');
    }
    for (const modifier of options.modifiers ?? []) {
      if (modifier.kind === 'player_start_armor') gainArmor(state, 'player', modifier.amount, events);
      if (modifier.kind === 'player_start_draw') draw(state, 'player', modifier.amount, events, rng);
    }
    for (const effect of activeTimed) {
      if (effect.kind === 'start_load_plus_2' && state.load) {
        applyLoadDelta(state, 2, effect.sourceOptionId, 'card_effect', events);
      } else if (effect.kind === 'boss_start_load_plus_3' && state.load && encounter.tier === 'boss') {
        applyLoadDelta(state, 3, effect.sourceOptionId, 'card_effect', events);
      } else if (effect.kind === 'start_armor_3') {
        gainArmor(state, 'player', 3, events);
      } else if (effect.kind === 'enemy_start_armor_4') {
        gainArmor(state, 'enemy', 4, events);
      } else if (effect.kind === 'turn2_energy_minus_1' && state.coreRelic) {
        state.coreRelic.turn2EnergyPenalty = (state.coreRelic.turn2EnergyPenalty ?? 0) + 1;
      } else if (effect.kind === 'first_card_extra_load_1' && state.coreRelic) {
        state.coreRelic.firstCardExtraLoad = (state.coreRelic.firstCardExtraLoad ?? 0) + 1;
      } else if (effect.kind === 'enemy_first_cd_minus_1' && state.coreRelic) {
        state.coreRelic.enemyFirstPowerCdReduction = (state.coreRelic.enemyFirstPowerCdReduction ?? 0) + 1;
      }
    }
    draw(state, 'player', 3, events, rng);
    // 开战召唤会为指定友方的低费法术提供合法目标。
    if (state.phase === 'playing' && hasRelic(state, 'player', 'relic_bff_hydration_shield')) {
      if (summon(state, 'player', 'token_taunt_2_2', events)) relicEvent(state, events, 'relic_bff_hydration_shield');
    }
    for (const effect of activeTimed) {
      if (state.phase === 'playing' && effect.kind === 'start_summon_rush_1_1') {
        summon(state, 'player', 'token_rush_1_1', events);
      }
    }
    const swap = ensureLowCostOpening(state, state.player.maxEnergy + 1, rng);
    if (swap) {
      const event = events.find(event => event.type === 'CARD_DRAWN' && event.cardUid === swap.outgoing.uid);
      if (event?.type === 'CARD_DRAWN') { event.cardUid = swap.incoming.uid; event.defId = swap.incoming.defId; }
    }
    draw(state, 'enemy', 3, events, rng);
    if (hasRelic(state, 'player', 'relic_battle_start_draw')) {
      relicEvent(state, events, 'relic_battle_start_draw'); draw(state, 'player', 1, events, rng, 'relic_battle_start_draw');
    }
    // 开战效果包含额外起手抽牌，先于首回合的常规抽牌；同费保留手牌中的第一张。
    if (state.phase === 'playing' && hasRelic(state, 'player', 'relic_ab_experiment_discount')) {
      let selected: CardInstance | undefined;
      for (const card of state.player.hand) {
        if (!selected || getCardCost(state, 'player', card) > getCardCost(state, 'player', selected)) selected = card;
      }
      if (selected) {
        const beforeDiscount = getCardCost(state, 'player', selected);
        selected.costModifier = rulesVersion >= 2 ? (selected.costModifier ?? 0) - 1 : -1;
        const afterDiscount = getCardCost(state, 'player', selected);
        if (hasWave2Rules(state) && beforeDiscount > afterDiscount) {
          creditRelicMetric(state.liveStats, 'relic_ab_experiment_discount', { energySaved: beforeDiscount - afterDiscount });
        }
        relicEvent(state, events, 'relic_ab_experiment_discount');
      }
    }
    if (state.phase === 'playing') startTurn(state, 'player', events, rng, true);
    if (rulesVersion >= 3 && state.liveStats) {
      recordBattleEventsToLiveStats(state.liveStats, state, state, events);
    }
    return { state, events };
  } finally {
    actionContexts.delete(state);
  }
}
/** 退回牌暂时留在抽取队列末尾，补足替换牌后再洗入剩余牌库。 */
export function applyMulligan(input: BattleState, cardUids: string[], rng: () => number = createSeededRng(input.turn * 65537 + input.nextUid)): BattleResult {
  if (input.phase !== 'playing' || input.turn !== 1 || input.activeSide !== 'player' || input.mulliganDone ||
    input.player.cardsPlayedThisBattle !== 0) throw new IllegalActionError('Mulligan unavailable');
  const selected = new Set(cardUids);
  if ([...selected].some(id => !input.player.hand.some(card => card.uid === id))) throw new IllegalActionError('Card is not in hand');
  const state = structuredClone(input);
  const events: GameEvent[] = [];
  if (selected.size) {
    const returned = state.player.hand.filter(card => selected.has(card.uid));
    state.player.hand = state.player.hand.filter(card => !selected.has(card.uid));
    const keptCount = state.player.hand.length;
    const pool = [...shuffle(state.player.deck, rng), ...shuffle(returned, rng)];
    const drawn = pool.slice(0, selected.size);
    for (const card of drawn) activateFirstDrawDiscount(card);
    state.player.hand.push(...drawn);
    state.player.deck = pool.slice(selected.size);
    ensureLowCostOpening(state, state.player.energy, rng, selected);
    state.player.deck = shuffle(state.player.deck, rng);
    for (const card of state.player.hand.slice(keptCount)) events.push({ type: 'CARD_DRAWN', side: 'player', cardUid: card.uid, defId: card.defId });
  }
  state.mulliganDone = true;
  return { state, events };
}
/** 原状态保持不变；非法动作抛出 IllegalActionError，触发超限抛出 RuleInvariantError。 */
export function reduceBattle(
  input: BattleState,
  action: PlayerAction,
  rng: () => number = createSeededRng(input.turn * 65537 + input.nextUid),
  guard?: { maxRelicTriggers?: number },
): BattleResult {
  return resolveAction(input, action, rng, [], undefined, guard?.maxRelicTriggers);
}

/** 随机目标可能由转阶段后的被动产生。只公开第一次随机取值前已确定的事件。 */
export function previewAction(input: BattleState, action: PlayerAction) {
  const events: GameEvent[] = [];
  let firstRandom: number | undefined;
  const rng: RandomPicker = Object.assign(() => {
    firstRandom ??= events.length;
    return .5;
  }, { isPreview: true });
  const result = resolveAction(input, action, rng, events);
  return firstRandom === undefined
    ? { random: false as const, events, state: result.state }
    : { random: true as const, events: events.slice(0, firstRandom) };
}

/** 多个状态机引擎从左至右逐个读取实时负载，单次检查至多推进一个状态。 */
function checkFsmEngines(state: BattleState, events: GameEvent[]) {
  if (state.phase !== 'playing' || !state.load) return;
  for (const unit of [...state.player.board]) {
    if (state.phase !== 'playing') break;
    if (unit.health <= 0 || !unit.fsmState || unit.fsmState === 'completed') continue;
    const liveLoad = state.load.value;
    if (unit.fsmState === 'idle' && isHighLoad(liveLoad)) {
      unit.fsmState = 'ready';
      unit.hasShield = true;
      if (!unit.keywords.includes('shield')) unit.keywords.push('shield');
      events.push({ type: 'UNIT_STATE_CHANGED', unitUid: unit.uid, defId: unit.defId, from: 'idle', to: 'ready' });
    } else if (unit.fsmState === 'ready' && isFullLoad(liveLoad)) {
      unit.fsmState = 'completed';
      events.push({ type: 'UNIT_STATE_CHANGED', unitUid: unit.uid, defId: unit.defId, from: 'ready', to: 'completed' });
      applyLoadDelta(state, -3, unit.defId, 'fsm_engine', events);
      if (unit.upgraded) gainArmor(state, 'player', 2, events);
    }
  }
}

/** 职业负载特性在己方手打牌结算与状态机检查后触发，每回合最多一次，不受法强加成。 */
function checkClassLoadTrait(state: BattleState, events: GameEvent[], rng: RandomPicker) {
  if (state.phase !== 'playing' || !state.load || state.load.classBonusUsed) return;
  const classId = state.playerClassId ?? 'concurrency';
  const rule = CLASS_LOAD_TRAIT_RULES[classId];
  if (state.load.value < rule.minLoad || state.load.value > rule.maxLoad) return;
  if (classId === 'ops') {
    if (!state.enemy.board.some(unit => unit.health > 0 && unit.frozenTurns > 0)) return;
    state.load.classBonusUsed = true;
    events.push({ type: 'LOAD_CLASS_TRIGGERED', classId, loadValue: state.load.value });
    if (rule.loadReduction) applyLoadDelta(state, -rule.loadReduction, 'load_class_ops', 'class_trait', events);
    if (rule.heroDamage) damage(state, { kind: 'hero', side: 'enemy' }, rule.heroDamage, 'load_class_ops', events, rng, 'player');
    if ((state.phase as string) !== 'playing') return;
    settleDeaths(state, events, rng);
    return;
  }
  state.load.classBonusUsed = true;
  events.push({ type: 'LOAD_CLASS_TRIGGERED', classId, loadValue: state.load.value });
  if (classId === 'concurrency') {
    state.player.energy += rule.energyGain ?? 1;
    energyEvent(state, 'player', events);
    return;
  }
  if (rule.armorGain) gainArmor(state, 'player', rule.armorGain, events);
  if (state.player.shieldBrokenThisTurn && rule.shieldBreakBonusDamage) {
    damage(state, { kind: 'hero', side: 'enemy' }, rule.shieldBreakBonusDamage, 'load_class_resilience', events, rng, 'player');
    if ((state.phase as string) !== 'playing') return;
    settleDeaths(state, events, rng);
  }
}

/** 首次手打牌使负载从低于 6 跨入 6~9 时触发，固定在状态机检查之前执行。 */
function checkHotColdMigration(state: BattleState, loadBeforePlay: number, events: GameEvent[], rng: RandomPicker) {
  if (state.phase !== 'playing' || !state.load || !state.coreRelic || state.coreRelic.hotColdUsedThisTurn) return;
  if (!hasRelic(state, 'player', 'relic_hot_cold_migration')) return;
  if (loadBeforePlay >= LOAD_HIGH_MIN || state.load.value < LOAD_HIGH_MIN || state.load.value >= LOAD_MAX) return;
  state.coreRelic.hotColdUsedThisTurn = true;
  relicEvent(state, events, 'relic_hot_cold_migration');
  const target = strongest(state.enemy.board.filter(unit => unit.health > 0 && unit.frozenTurns === 0));
  if (target) {
    freeze(state, target, events, rng);
    settleDeaths(state, events, rng);
  } else {
    gainArmor(state, 'player', 2, events, 'relic_hot_cold_migration');
  }
}

function resolveAction(
  input: BattleState,
  action: PlayerAction,
  rng: RandomPicker,
  events: GameEvent[],
  probe?: MeltdownProbe,
  maxRelicTriggers = MAX_ACTION_RELIC_TRIGGERS,
): BattleResult {
  if (input.phase !== 'playing') throw new IllegalActionError('Battle has ended');
  const state = structuredClone(input);
  const side = state.activeSide;
  const own = state[side];
  const enemySide = otherSide(side);
  const rv = getRulesVersion(state);
  const finalize = (): BattleResult => {
    if (hasWave2Rules(state) && state.liveStats) {
      recordBattleEventsToLiveStats(state.liveStats, input, state, events);
    }
    return { state, events };
  };
  actionContexts.set(state, { actionType: action.type, relicTriggers: 0, maxRelicTriggers });
  try {
    if (action.type === 'PLAY_CARD') {
      const index = own.hand.findIndex(card => card.uid === action.cardUid);
      if (index < 0) throw new IllegalActionError('Card is not in hand');
      const card = own.hand[index];
      const def: CardDef = getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod);
      const cost = getCardCost(state, side, card);
      const overdraft = getCardOverdraftAmount(state, side, card);
      if (cost > own.energy + overdraft || def.type === 'unit' && own.board.length >= MAX_BOARD_SIZE) throw new IllegalActionError('Insufficient energy or board space');
      if (action.position !== undefined && (def.type !== 'unit' || !Number.isInteger(action.position) || action.position < 0 || action.position > own.board.length)) throw new IllegalActionError('Invalid position');
      let target = action.target;
      const valid = getValidTargets(state, action);
      if (target && !valid.some(item => sameTarget(item, target!))) throw new IllegalActionError('Invalid card target');
      if (!target && def.targetSpec !== 'none') {
        if (def.type === 'spell' || def.targetOptionalWhenEmpty && valid.length > 0) throw new IllegalActionError('Target required');
        if (!def.targetOptionalWhenEmpty) target = state[enemySide].board[0] ? { kind: 'unit', uid: state[enemySide].board[0].uid } : { kind: 'hero', side: enemySide };
      }
      const baseDefForScript = getEffectiveCardDef(card.defId, false, rv);
      const paidZeroFromDiscount = side === 'player' && def.type === 'spell' && Math.max(def.cost, baseDefForScript.cost) >= 1 && cost === 0;
      const spellDiscountSaved = side === 'player' && def.type === 'spell' && hasRelic(state, side, 'relic_spell_discount') && hasWave2Rules(state)
        ? Math.max(0, (() => {
          const otherSpellDiscount = (own.turnSpellCostDiscount ?? 0) + (state.loadoutState?.nextSpellDiscountThisTurn ?? 0);
          const minCost = def.costReductionPerAllyDiedThisTurn && !card.generated ? 1 : 0;
          const costWithoutRelic = Math.max(minCost, def.cost + (card.costModifier ?? 0) - (card.tempCostDiscountThisTurn ?? 0) - (card.firstDrawDiscount ?? 0) -
            (def.costReductionPerAllyUnit ?? 0) * own.board.length - otherSpellDiscount -
            (def.costReductionPerAllyDiedThisTurn ?? 0) * (own.unitsDiedThisTurn ?? 0));
          return costWithoutRelic - cost;
        })())
        : 0;
      const loadBeforePlay = side === 'player' && state.load ? state.load.value : 0;
      const baseLoadDelta = side === 'player' && state.load ? getPlayCardBaseLoadDelta(state.load, def.id) : 0;
      const extraFirstCardLoad = side === 'player' && state.load && own.cardsPlayedThisTurn === 0
        ? (state.coreRelic?.firstCardExtraLoad ?? 0) : 0;
      own.hand.splice(index, 1);
      if (side === 'player' && def.type === 'spell' && state.loadoutState && state.loadoutState.nextSpellDiscountThisTurn > 0) {
        state.loadoutState.nextSpellDiscountThisTurn = 0;
      }
      if (rv >= 2 && side === 'player') card.playedTurn = state.turn;
      (own.discardPile ??= []).push(card);
      const energySpent = cost - overdraft;
      own.energy -= energySpent;
      if (overdraft > 0 && state.coreRelic) {
        state.coreRelic.overloadSchedulerUsedThisTurn = true;
        state.coreRelic.overdraftLockedNextTurn += overdraft;
      }
      if (def.overload && hasRelic(state, side, 'relic_overload_immune')) {
        relicEvent(state, events, 'relic_overload_immune');
        if (side === 'player' && hasWave2Rules(state)) {
          creditRelicMetric(state.liveStats, 'relic_overload_immune', { energySaved: def.overload });
        }
      } else own.lockedEnergyNextTurn += def.overload ?? 0;
      own.cardsPlayedThisBattle++;
      if (def.type === 'spell' && hasRelic(state, side, 'relic_spell_discount')) {
        relicEvent(state, events, 'relic_spell_discount');
        if (spellDiscountSaved > 0) {
          creditRelicMetric(state.liveStats, 'relic_spell_discount', { energySaved: spellDiscountSaved });
        }
      }
      events.push({ type: 'CARD_PLAYED', side, cardUid: card.uid, defId: def.id, costPaid: energySpent, target });
      if (overdraft > 0) {
        relicEvent(state, events, 'relic_overload_scheduler');
        events.push({ type: 'OVERDRAFT_USED', side, amount: overdraft, extraLoad: 2 });
      }
      energyEvent(state, side, events);
      if (side === 'player' && state.load) {
        if (!state.load.playedDefIds.includes(def.id)) state.load.playedDefIds.push(def.id);
        if (baseLoadDelta !== 0) applyLoadDelta(state, baseLoadDelta, def.id, 'play_card', events);
        if (extraFirstCardLoad > 0) applyLoadDelta(state, extraFirstCardLoad, 'timed_first_card_load', 'card_effect', events);
        if (overdraft > 0) applyLoadDelta(state, 2, 'relic_overload_scheduler', 'relic', events);
      }
      if (side === 'player' && state.coreRelic && def.type === 'spell' &&
          !state.coreRelic.firstEligibleSpellThisTurn && isEventSourcingEligibleSpell(def)) {
        state.coreRelic.firstEligibleSpellThisTurn = {
          cardUid: card.uid,
          defId: def.id,
          ...(card.upgraded ? { upgraded: true } : {}),
          ...(target ? { target: structuredClone(target) } : {}),
        };
      }
      let sourceUid: string | undefined;
      if (def.type === 'unit') {
        sourceUid = summon(state, side, def.id, events, action.position, own.unitsPlayedThisTurn === 0, card.upgraded, true, card.labMod, !!card.generated)?.uid;
        own.unitsPlayedThisTurn++;
      } else events.push({ type: 'SPELL_CAST', side, defId: def.id, target });
      executeEffects(state, [{
        effects: def.onPlayEffects ?? [],
        side,
        source: def.id,
        sourceUid,
        sourceCardUid: card.uid,
        target,
        spell: def.type === 'spell',
        combo: own.cardsPlayedThisTurn > 0,
        origin: 'manual',
      }], events, rng);
      own.cardsPlayedThisTurn++;
      if (rv >= 2 && (own.cardsPlayedThisTurn === 2 || own.cardsPlayedThisTurn === 3) && state.phase === 'playing' && hasRelic(state, side, 'relic_class_concurrency')) {
        relicEvent(state, events, 'relic_class_concurrency');
        own.energy++;
        if (side === 'player' && hasWave2Rules(state)) {
          creditRelicMetric(state.liveStats, 'relic_class_concurrency', { energySaved: 1 });
        }
        energyEvent(state, side, events);
        if (own.cardsPlayedThisTurn === 2) {
          const living = own.board.filter(u => u.health > 0);
          if (living.length) buff(state, living[pickIndex(state, living.length, rng)], 1, 0, events);
        } else if (own.cardsPlayedThisTurn === 3 && own.deck.length >= 3 && own.hand.length < MAX_HAND_SIZE) {
          draw(state, side, 1, events, rng, 'relic_class_concurrency');
        }
      }
      if (def.type === 'spell') {
        // 牌面连招只统计此前的指令，施放完成后才计入本张。
        own.spellsPlayedThisTurn = (own.spellsPlayedThisTurn ?? 0) + 1;
      }
      if ((state.phase as string) === 'ended') return finalize();
      if (
        side === 'player' &&
        paidZeroFromDiscount &&
        state.loadoutState &&
        !state.loadoutState.scriptUsedThisTurn &&
        hasRelic(state, 'player', 'relic_loadout_script')
      ) {
        state.loadoutState.scriptUsedThisTurn = true;
        relicEvent(state, events, 'relic_loadout_script');
        if (state.player.deck.length >= 3 && state.player.hand.length < MAX_HAND_SIZE) {
          draw(state, 'player', 1, events, rng, 'relic_loadout_script');
        }
        if ((state.phase as string) === 'playing') {
          state.player.energy += 1;
          if (hasWave2Rules(state)) {
            creditRelicMetric(state.liveStats, 'relic_loadout_script', { energySaved: 1 });
          }
          energyEvent(state, 'player', events);
          damage(state, { kind: 'hero', side: 'enemy' }, 2, 'relic_loadout_script', events, rng, 'player');
          if ((state.phase as string) === 'ended') return finalize();
          // 首领因插件直伤转阶段可能造成友方或敌方节点阵亡，必须先完成完整死亡队列结算再继续后续联动。
          settleDeaths(state, events, rng);
        }
        if ((state.phase as string) === 'ended') return finalize();
      }
      if (def.type === 'spell' && own.spellsPlayedThisTurn === 3 && hasRelic(state, side, 'relic_script_macro_engine')) {
        relicEvent(state, events, 'relic_script_macro_engine');
        executeEffects(state, [{ effects: drawAndEnergy(1, 1), side, source: 'relic_script_macro_engine', spell: false, origin: 'triggered' }], events, rng);
        if ((state.phase as string) === 'ended') return finalize();
      }
      if (
        side === 'player' &&
        def.type === 'spell' &&
        own.spellsPlayedThisTurn === 3 &&
        state.coreRelic &&
        !state.coreRelic.eventSourcingUsedThisTurn &&
        hasRelic(state, 'player', 'relic_event_sourcing') &&
        state.coreRelic.firstEligibleSpellThisTurn
      ) {
        const recorded = state.coreRelic.firstEligibleSpellThisTurn;
        state.coreRelic.eventSourcingUsedThisTurn = true;
        const replayDef = getEffectiveCardDef(recorded.defId, recorded.upgraded, rv);
        const targetStillValid = replayDef.targetSpec === 'none' || (
          !!recorded.target && cardTargets(state, 'player', replayDef.targetSpec).some(item => sameTarget(item, recorded.target!))
        );
        if (targetStillValid) {
          relicEvent(state, events, 'relic_event_sourcing');
          // 使用实际升级后的有效费用记账，避免升级为 0 费的指令虚记节省算力；重放产生的伤害/抽牌/护甲/回血/回能均精确归因到本插件。
          if (hasWave2Rules(state) && replayDef.cost > 0) {
            creditRelicMetric(state.liveStats, 'relic_event_sourcing', { energySaved: replayDef.cost });
          }
          events.push({
            type: 'SPELL_REPLAYED',
            side: 'player',
            defId: replayDef.id,
            source: 'relic_event_sourcing',
            ...(recorded.target ? { target: structuredClone(recorded.target) } : {}),
          });
          executeEffects(state, [{
            effects: replayDef.onPlayEffects ?? [],
            side: 'player',
            source: replayDef.id,
            target: recorded.target,
            spell: true,
            combo: true,
            origin: 'replay',
            creditRelicId: 'relic_event_sourcing',
          }], events, rng);
          if ((state.phase as string) === 'ended') return finalize();
        }
      }
      if (def.type === 'spell' && (rv >= 2 ? (own.spellsPlayedThisTurn === 1 || own.spellsPlayedThisTurn === 3) : !own.instructionPlayedThisBattle)) {
        own.instructionPlayedThisBattle = true;
        if (state.phase === 'playing' && hasRelic(state, side, 'relic_class_ops')) {
          const classRules = getClassCombatRules(rv);
          relicEvent(state, events, 'relic_class_ops');
          own.energy++;
          if (side === 'player' && hasWave2Rules(state)) {
            creditRelicMetric(state.liveStats, 'relic_class_ops', { energySaved: 1 });
          }
          energyEvent(state, side, events);
          if (rv >= 2 && own.spellsPlayedThisTurn === 3) {
            damage(state, { kind: 'hero', side: enemySide }, classRules.opsThirdSpellHeroDamage, 'relic_class_ops', events, rng, side);
            if ((state.phase as string) === 'ended') return finalize();
            // 首领因插件直伤转阶段可能造成友方或敌方节点阵亡，必须先完成完整死亡队列结算再继续抽牌与后续联动。
            settleDeaths(state, events, rng);
            if ((state.phase as string) === 'ended') return finalize();
            if (own.deck.length >= 3 && own.hand.length < MAX_HAND_SIZE) {
              draw(state, side, 1, events, rng, 'relic_class_ops');
              if ((state.phase as string) === 'ended') return finalize();
            }
          }
        }
      }
      if (side === 'player' && state.phase === 'playing' && state.load) {
        checkHotColdMigration(state, loadBeforePlay, events, rng);
        if ((state.phase as string) === 'playing') checkFsmEngines(state, events);
        if ((state.phase as string) === 'playing') checkClassLoadTrait(state, events, rng);
      }
    } else if (action.type === 'ATTACK') {
      if (!getValidTargets(state, action).some(target => sameTarget(target, action.target))) throw new IllegalActionError('Invalid attack');
      const attacker = own.board.find(unit => unit.uid === action.attackerUid)!;
      const defender = action.target.kind === 'unit' ? findUnit(state, action.target.uid) : undefined;
      const retaliation = defender?.attack ?? 0;
      attacker.attacksRemaining--;
      events.push({ type: 'ATTACK_DECLARED', attackerUid: attacker.uid, attackerSide: side, target: action.target });
      damage(state, action.target, attacker.attack, attacker.uid, events, rng, side);
      if ((state.phase as string) === 'ended') return finalize();
      // 攻击与反击同时发生，防守方即使受到致命伤害仍会反击。
      if (defender) damage(state, { kind: 'unit', uid: attacker.uid }, retaliation, defender.uid, events, rng, defender.owner);
      if ((state.phase as string) === 'ended') return finalize();
      settleDeaths(state, events, rng);
    } else if (action.type === 'USE_HERO_POWER') {
      if (!canUsePower(state)) throw new IllegalActionError('Hero power unavailable');
      const freeFromConcurrency = hasRelic(state, side, 'relic_class_concurrency') && !own.heroPowerUsedThisBattle;
      own.energy -= getHeroPowerCost(state, side);
      if (freeFromConcurrency) {
        relicEvent(state, events, 'relic_class_concurrency');
        if (side === 'player' && hasWave2Rules(state) && own.heroPowerCost > 0) {
          creditRelicMetric(state.liveStats, 'relic_class_concurrency', { energySaved: own.heroPowerCost });
        }
      }
      own.heroPowerUsedThisBattle = true;
      own.heroPowerUsedThisTurn = true;
      events.push({ type: 'HERO_POWER_USED', side });
      energyEvent(state, side, events);
      if (side === 'player') {
        if (state.load) applyLoadDelta(state, LOAD_HERO_POWER_DELTA, 'hero_power', 'hero_power', events);
        if (hasRelic(state, side, 'relic_hero_power_1')) {
          relicEvent(state, events, 'relic_hero_power_1');
          if (!freeFromConcurrency && hasWave2Rules(state)) {
            creditRelicMetric(state.liveStats, 'relic_hero_power_1', { energySaved: 1 });
          }
        }
        const classId = state.playerClassId ?? 'concurrency';
        const loadoutId = state.playerLoadoutId ?? getDefaultLoadoutId(classId);
        if (loadoutId === 'concurrency_recycle') {
          const leftmost = own.board[0];
          let bounced = false;
          if (leftmost) {
            if (own.hand.length >= MAX_HAND_SIZE) {
              leftmost.health = 0;
            } else {
              own.board.splice(0, 1);
              own.hand.push({
                uid: leftmost.uid,
                defId: leftmost.defId,
                costModifier: -2,
                ...(leftmost.upgraded ? { upgraded: true } : {}),
                ...(leftmost.labMod ? { labMod: structuredClone(leftmost.labMod) } : {}),
                ...(leftmost.generated ? { generated: true } : {}),
              });
              events.push({ type: 'UNIT_BOUNCED', unitUid: leftmost.uid, owner: 'player', defId: leftmost.defId });
              recomputeAuras(state, events);
              bounced = true;
            }
          }
          if (bounced) {
            triggerLoadoutRecycle(state, events, rng);
          }
          if ((state.phase as string) === 'playing' && own.deck.length >= 3 && own.hand.length < MAX_HAND_SIZE) {
            draw(state, 'player', 1, events, rng);
          }
          if ((state.phase as string) === 'playing') {
            const target = state.enemy.board.reduce<BoardUnit | undefined>((lowest, unit) =>
              unit.health > 0 && (!lowest || unit.health < lowest.health) ? unit : lowest, undefined);
            damage(state, target ? { kind: 'unit', uid: target.uid } : { kind: 'hero', side: 'enemy' }, 2, 'hero_power', events, rng, 'player');
          }
        } else if (loadoutId === 'resilience_counter') {
          gainArmor(state, 'player', 1, events);
          const topEnemy = strongest(state.enemy.board.filter(u => u.health > 0));
          if (topEnemy && (state.phase as string) === 'playing') {
            damage(state, { kind: 'unit', uid: topEnemy.uid }, 1, 'hero_power', events, rng, 'player');
          }
        } else if (loadoutId === 'ops_script') {
          if (state.loadoutState) state.loadoutState.nextSpellDiscountThisTurn += 2;
          const target = state.enemy.board.reduce<BoardUnit | undefined>((lowest, unit) =>
            unit.health > 0 && (!lowest || unit.health < lowest.health) ? unit : lowest, undefined);
          damage(state, target ? { kind: 'unit', uid: target.uid } : { kind: 'hero', side: 'enemy' }, 2, 'hero_power', events, rng, 'player');
        } else {
          switch (classId) {
            case 'concurrency':
              if (own.board.length < MAX_BOARD_SIZE) summon(state, side, 'token_rush_1_1', events);
              else if (state.load && own.board[0]) buff(state, own.board[0], CLASS_LOAD_TRAIT_RULES.concurrency.fullBoardPowerAtkBonus ?? 1, 0, events);
              break;
            case 'resilience': {
              const classRules = getClassCombatRules(rv);
              const first = own.board.find(unit => unit.health > 0);
              if (classRules.resilienceHeroPowerArmor > 0) {
                gainArmor(state, side, classRules.resilienceHeroPowerArmor, events);
              } else {
                healHero(state, side, first ? classRules.resilienceHeroPowerHeal : classRules.resilienceHeroPowerEmptyHeal, events);
              }
              if (first) buff(state, first, 0, 1, events);
              break;
            }
            case 'ops': {
              const classRules = getClassCombatRules(rv);
              // 同生命时沿用战场顺序，保证重放与目标选择一致。
              const target = state.enemy.board.reduce<BoardUnit | undefined>((lowest, unit) =>
                unit.health > 0 && (!lowest || unit.health < lowest.health) ? unit : lowest, undefined);
              damage(state, target ? { kind: 'unit', uid: target.uid } : { kind: 'hero', side: 'enemy' }, classRules.opsHeroPowerDamage, 'hero_power', events, rng, side);
              if ((state.phase as string) === 'playing') {
                if (classRules.opsHeroPowerArmor > 0) gainArmor(state, side, classRules.opsHeroPowerArmor, events);
                if (classRules.opsHeroPowerKillEnergy > 0 && target && target.health <= 0) {
                  own.energy += classRules.opsHeroPowerKillEnergy;
                  energyEvent(state, side, events);
                }
              }
              break;
            }
          }
        }
      } else {
        useEnemyPower(state, events, rng);
      }
      if ((state.phase as string) === 'ended') return finalize();
      settleDeaths(state, events, rng);
    } else {
      if (side === 'player' && state.load && state.load.pendingTransactions.length) {
        const snapshotLoad = state.load.value;
        const cancelled = isFullLoad(snapshotLoad);
        const pending = state.load.pendingTransactions.splice(0);
        for (const tx of pending) {
          if ((state.phase as string) !== 'playing') break;
          events.push({ type: 'TRANSACTION_RESOLVED', outcome: cancelled ? 'cancel' : 'commit', upgraded: tx.upgraded, loadValue: snapshotLoad });
          if (cancelled) {
            gainArmor(state, 'player', 3, events);
          } else {
            for (const unit of own.board) {
              if (unit.health > 0) buff(state, unit, tx.upgraded ? 2 : 1, 1, events);
            }
          }
        }
      }
      if ((state.phase as string) === 'ended') return finalize();
      if (own.board.length && hasRelic(state, side, 'relic_end_turn_buff')) {
        relicEvent(state, events, 'relic_end_turn_buff');
        buff(state, own.board[pickIndex(state, own.board.length, rng)], 1, 1, events);
      }
      if (own.armor >= 4 && hasRelic(state, side, 'relic_armor_forge_coil')) {
        relicEvent(state, events, 'relic_armor_forge_coil');
        hitRandomEnemy(state, side, 3, 'relic_armor_forge_coil', events, rng);
        if ((state.phase as string) === 'ended') return finalize();
        settleDeaths(state, events, rng);
        if ((state.phase as string) === 'ended' || state.winner) return finalize();
      }
      if (side === 'player' && state.load && state.phase === 'playing') {
        if (isFullLoad(state.load.value)) {
          const loadBefore = state.load.value;
          const meltdownDamage = getMeltdownDamage(state.challengeMode);
          state.load.value = LOAD_MELTDOWN_RESET;
          events.push({ type: 'LOAD_TRIPPED', damage: meltdownDamage, loadBefore, loadAfter: LOAD_MELTDOWN_RESET });
          events.push({ type: 'LOAD_CHANGED', before: loadBefore, after: LOAD_MELTDOWN_RESET, delta: LOAD_MELTDOWN_RESET - loadBefore, source: 'load_meltdown', reason: 'meltdown_reset' });
          damage(state, { kind: 'hero', side: 'player' }, meltdownDamage, 'load_meltdown', events, rng, undefined, undefined, probe);
          if ((state.phase as string) === 'ended') return finalize();
          settleDeaths(state, events, rng);
          if ((state.phase as string) === 'ended' || state.winner) return finalize();
        } else {
          applyLoadDelta(state, LOAD_TURN_DECAY_DELTA, 'turn_end', 'turn_decay', events);
        }
        state.load.classBonusUsed = false;
        state.load.playedDefIds = [];
        state.load.idempotentActive = false;
        state.load.pendingTransactions = [];
      }
      if (side === 'player' && state.coreRelic) {
        // 仅在玩家回合结束时清理与 spellsPlayedThisTurn 绑定的事件溯源记录（敌方回合开始会重置双方 spellsPlayedThisTurn）；
        // overloadSchedulerUsedThisTurn / overdraftLockedNextTurn 留待下一玩家回合 startTurn 同步结算。
        state.coreRelic.eventSourcingUsedThisTurn = false;
        delete state.coreRelic.firstEligibleSpellThisTurn;
      }
      if (side === 'player' && state.loadoutState) {
        state.loadoutState.recycleUsedThisTurn = false;
        state.loadoutState.scriptUsedThisTurn = false;
        state.loadoutState.nextSpellDiscountThisTurn = 0;
      }
      const hadFrozenPlayerUnit = side === 'player' && own.board.some(unit => unit.health > 0 && unit.frozenTurns > 0);
      for (const unit of own.board) {
        if (unit.frozenTurns > 0 && state.turn >= (unit.frozenOnTurn ?? state.turn)) { unit.frozenTurns = 0; delete unit.frozenOnTurn; }
      }
      for (const card of own.hand) delete card.tempCostDiscountThisTurn;
      state.turn++;
      startTurn(state, enemySide, events, rng, false, hadFrozenPlayerUnit);
      // 回合开始的疲劳或护甲反伤也可能触发阶段伤害，按正常顺序处理双方阵亡与亡语。
      if ((state.phase as string) === 'playing' && (state.player.board.some(unit => unit.health <= 0) || state.enemy.board.some(unit => unit.health <= 0))) {
        settleDeaths(state, events, rng);
      }
    }
    return finalize();
  } finally {
    actionContexts.delete(state);
  }
}

export interface ActionBranchOutcome {
  state: BattleState;
  events: GameEvent[];
  probe: MeltdownProbe;
}

export interface ActionBranchEnumeration {
  branches: ActionBranchOutcome[];
  random: boolean;
  complete: boolean;
  truncated: boolean;
}

/** 有界穷举单次合法动作的全部离散随机分支，区分完整枚举与截断枚举，禁止在未穷举时宣称确定结论。 */
export function enumerateActionBranches(
  input: BattleState,
  action: PlayerAction,
  maxBranches = 48,
): ActionBranchEnumeration {
  const limit = Math.max(1, Math.trunc(maxBranches));
  const queue: number[][] = [[]];
  const branches: ActionBranchOutcome[] = [];
  let random = false;
  let truncated = false;

  while (queue.length && branches.length < limit) {
    const path = queue.shift()!;
    let step = 0;
    const prefix: number[] = [];
    const probe: MeltdownProbe = { armorAbsorbed: 0, grossDamage: 0, tripped: false };
    const events: GameEvent[] = [];
    const rng: RandomPicker = Object.assign(() => 0, {
      isPreview: true,
      pick(count: number) {
        if (count > 1) random = true;
        if (step < path.length) {
          const chosen = path[step++];
          prefix.push(chosen);
          return chosen;
        }
        for (let choice = 1; choice < count; choice++) {
          if (branches.length + queue.length + 1 <= limit) queue.push([...prefix, choice]);
          else truncated = true;
        }
        prefix.push(0);
        step++;
        return 0;
      },
    });
    const res = resolveAction(input, action, rng, events, probe);
    branches.push({ state: res.state, events, probe });
  }
  if (queue.length > 0) truncated = true;
  return { branches, random, complete: !truncated, truncated };
}

export interface EndTurnLoadPreview {
  willMeltdown: boolean;
  /** 玩家关心的回合末胜负、扣血、护甲抵挡或免死结果是否随随机分支变化。 */
  uncertain: boolean;
  /** 结算过程是否实际出现过离散随机分支或截断。 */
  hasRandomBranch: boolean;
  complete: boolean;
  truncated: boolean;
  pendingTransactions: number;
  tccCancelArmor: number;
  grossDamage: number;
  armorAbsorbed: number;
  minArmorAbsorbed: number;
  maxArmorAbsorbed: number;
  hpLoss: number;
  minHpLoss: number;
  maxHpLoss: number;
  lethal: boolean;
  possibleLethal: boolean;
  enemyDefeated: boolean;
  cheatDeathTriggered: boolean;
  anyCheatDeath: boolean;
  loadAfter: number;
}

/** 复用唯一结束回合结算并穷举有界离散随机分支，禁止用手工回退掩盖插件或转阶段伤害链。 */
export function previewEndTurnLoadOutcome(input: BattleState, maxBranches = 48): EndTurnLoadPreview | null {
  if (!hasSystemLoad(input) || !input.load || input.phase !== 'playing' || input.activeSide !== 'player') return null;
  const willMeltdown = isFullLoad(input.load.value);
  const pendingTransactions = input.load.pendingTransactions.length;
  const tccCancelArmor = willMeltdown ? pendingTransactions * 3 : 0;

  const { branches: outcomes, complete, truncated } = enumerateActionBranches(input, { type: 'END_TURN' }, maxBranches);
  const hasRandomBranch = outcomes.length > 1 || truncated;
  const hpLosses = outcomes.map(o => Math.max(0, input.player.hp - o.state.player.hp));
  const minHpLoss = Math.min(...hpLosses);
  const maxHpLoss = Math.max(...hpLosses);
  // 截断枚举无法证明全部分支必死或安全，统一标为未完成并保守暴露风险。
  const lethal = complete && outcomes.every(o => o.state.winner === 'enemy');
  const possibleLethal = outcomes.some(o => o.state.winner === 'enemy');
  const enemyDefeated = complete && outcomes.every(o => o.state.winner === 'player');
  const anyEnemyDefeated = outcomes.some(o => o.state.winner === 'player');
  const cheatDeathTriggered = complete && outcomes.every(o => !input.cheatDeathUsed && o.state.cheatDeathUsed);
  const anyCheatDeath = outcomes.some(o => !input.cheatDeathUsed && o.state.cheatDeathUsed);
  const trippedOutcomes = outcomes.filter(o => o.probe.tripped);
  const armorSamples = trippedOutcomes.map(o => o.probe.armorAbsorbed);
  const minArmorAbsorbed = armorSamples.length ? Math.min(...armorSamples) : 0;
  const maxArmorAbsorbed = armorSamples.length ? Math.max(...armorSamples) : 0;
  const armorAbsorbed = minArmorAbsorbed;
  const grossDamage = trippedOutcomes.length ? getMeltdownDamage(input.challengeMode) : 0;
  const firstLoadAfter = outcomes[0].state.load?.value ?? (willMeltdown ? LOAD_MELTDOWN_RESET : Math.max(0, input.load.value - 1));
  const outcomeVaries = truncated ||
    minHpLoss !== maxHpLoss ||
    minArmorAbsorbed !== maxArmorAbsorbed ||
    (possibleLethal && !lethal) ||
    (anyCheatDeath && !cheatDeathTriggered) ||
    (anyEnemyDefeated && !enemyDefeated);

  return {
    willMeltdown,
    uncertain: outcomeVaries,
    hasRandomBranch,
    complete,
    truncated,
    pendingTransactions,
    tccCancelArmor,
    grossDamage,
    armorAbsorbed,
    minArmorAbsorbed,
    maxArmorAbsorbed,
    hpLoss: maxHpLoss,
    minHpLoss,
    maxHpLoss,
    lethal,
    possibleLethal,
    enemyDefeated,
    cheatDeathTriggered,
    anyCheatDeath,
    loadAfter: firstLoadAfter,
  };
}

export interface CombatPreview {
  targetKilled: boolean; targetShieldBroken: boolean; attackerKilled: boolean;
  attackerShieldBroken: boolean; damageToTarget: number; damageToAttacker: number;
}
/** 复用实际伤害规则预演这次交换；亡语属于交换后的独立结算。 */
export function computeCombatPreview(input: BattleState, attackerUid: string, target: Target): CombatPreview {
  if (!getValidTargets(input, { type: 'ATTACK', attackerUid }).some(item => sameTarget(item, target))) throw new IllegalActionError('Invalid attack');
  const state = structuredClone(input);
  const rng = createSeededRng(input.turn * 65537 + input.nextUid);
  const attacker = findUnit(state, attackerUid)!;
  const defender = target.kind === 'unit' ? findUnit(state, target.uid)! : undefined;
  const events: GameEvent[] = [];
  const retaliation = defender?.attack ?? 0;
  damage(state, target, attacker.attack, attacker.uid, events, rng, attacker.owner);
  if (defender) damage(state, { kind: 'unit', uid: attackerUid }, retaliation, defender.uid, events, rng, defender.owner);
  return {
    targetKilled: defender ? defender.health <= 0 : target.kind === 'hero' && state[target.side].hp <= 0,
    targetShieldBroken: !!defender && events.some(event => event.type === 'SHIELD_BROKEN' && event.unitUid === defender.uid),
    attackerKilled: attacker.health <= 0,
    attackerShieldBroken: events.some(event => event.type === 'SHIELD_BROKEN' && event.unitUid === attackerUid),
    damageToTarget: events.reduce((sum, event) => sum + (event.type === 'DAMAGE_DEALT' && event.source === attacker.uid ? event.amount : 0), 0),
    damageToAttacker: events.reduce((sum, event) => sum + (event.type === 'DAMAGE_DEALT' && event.source === defender?.uid ? event.amount : 0), 0),
  };
}

export interface CardTargetPreview {
  damageToTarget: number; healing: number; armor: number;
  targetKilled: boolean; targetShieldBroken: boolean;
  labels: ('冻结' | '回手' | '消灭' | '护盾' | '强化')[];
}
/** 在副本上执行同一次规则结算，包含升级、连击、法强、碎冰、护甲与免死。 */
export function computeCardTargetPreview(input: BattleState, cardUid: string, target: Target): CardTargetPreview {
  const card = input[input.activeSide].hand.find(c => c.uid === cardUid);
  if (!card) throw new IllegalActionError('Card is not in hand');
  const def = getEffectiveCardDef(card.defId, card.upgraded, getRulesVersion(input), card.labMod);
  const { state, events } = reduceBattle(input, { type: 'PLAY_CARD', cardUid, ...(def.targetSpec === 'none' ? {} : { target }) });
  const targetEvents = events.filter(e => 'target' in e && e.target && sameTarget(e.target, target));
  const labels: CardTargetPreview['labels'] = [];
  const unitUid = target.kind === 'unit' ? target.uid : undefined;
  if (events.some(e => e.type === 'UNIT_FROZEN' && e.unitUid === unitUid)) labels.push('冻结');
  if (events.some(e => e.type === 'UNIT_BOUNCED' && e.unitUid === unitUid)) labels.push('回手');
  const targetKilled = target.kind === 'hero' ? state[target.side].hp <= 0 : events.some(e => e.type === 'UNIT_DIED' && e.unitUid === target.uid);
  if (targetKilled && def.onPlayEffects?.some(e => e.type === 'destroy_unit' || e.type === 'sacrifice_ally' || e.type === 'bounce_unit')) labels.push('消灭');
  const before = unitUid ? findUnit(input, unitUid) : undefined, after = unitUid ? findUnit(state, unitUid) : undefined;
  if (after?.hasShield && !before?.hasShield) labels.push('护盾');
  if (events.some(e => e.type === 'UNIT_BUFFED' && e.unitUid === unitUid)) labels.push('强化');
  return {
    damageToTarget: targetEvents.reduce((n, e) => n + (e.type === 'DAMAGE_DEALT' ? e.amount : 0), 0),
    healing: events.reduce((n, e) => n + (e.type === 'HEAL_APPLIED' && (sameTarget(e.target, target) || e.target.kind === 'hero' && e.target.side === input.activeSide) ? e.amount : 0), 0),
    armor: events.reduce((n, e) => n + (e.type === 'ARMOR_GAINED' && e.side === input.activeSide ? e.amount : 0), 0),
    targetKilled, targetShieldBroken: events.some(e => e.type === 'SHIELD_BROKEN' && e.unitUid === unitUid), labels,
  };
}
