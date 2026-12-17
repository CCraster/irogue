import { CARDS_BY_ID, getEffectiveCardDef, STARTER_DECK_IDS } from './cards';
import { ENCOUNTERS_BY_ID } from './encounters';
import { createSeededRng, shuffle } from './random';
import type { ActionPreview, BattleResult, BattleState, BoardUnit, CardDef, CardEffect, CardInstance,
  DeckCardEntry, EncounterDef, GameEvent, HeroClassId, PlayerAction, Side, SideState, Target } from './types';

export { createSeededRng } from './random';
export const MAX_BOARD_SIZE = 5;
export const MAX_HAND_SIZE = 8;
export const MAX_ENERGY = 10;
export const otherSide = (side: Side): Side => side === 'player' ? 'enemy' : 'player';
const sides: Side[] = ['player', 'enemy'];
const hasRelic = (state: BattleState, side: Side, id: string) => side === 'player' && state.relicIds.includes(id);
const findUnit = (state: BattleState, uid: string) => [...state.player.board, ...state.enemy.board].find(unit => unit.uid === uid);
const sameTarget = (a: Target, b: Target) => a.kind === b.kind &&
  (a.kind === 'unit' ? b.kind === 'unit' && a.uid === b.uid : b.kind === 'hero' && a.side === b.side);
const uid = (state: BattleState) => `entity_${state.nextUid++}`;

export class IllegalActionError extends Error {}
export function getCardCost(state: BattleState, side: Side, card: CardInstance): number {
  const def = getEffectiveCardDef(card.defId, card.upgraded);
  const own = state[side];
  const spellDiscount = def.type === 'spell'
    ? (own.turnSpellCostDiscount ?? 0) + Number(hasRelic(state, side, 'relic_spell_discount')) : 0;
  return Math.max(def.costReductionPerAllyDiedThisTurn ? 1 : 0, def.cost + (card.costModifier ?? 0) - (card.tempCostDiscountThisTurn ?? 0) -
    (def.costReductionPerAllyUnit ?? 0) * own.board.length - spellDiscount -
    (def.costReductionPerAllyDiedThisTurn ?? 0) * (own.unitsDiedThisTurn ?? 0));
}

/** 对传入状态原地重算；先移除旧光环，再依据现存提供者添加，永久增益保留。 */
export function recomputeAuras(state: BattleState, events: GameEvent[] = []): void {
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
function relicEvent(events: GameEvent[], relicId: string) { events.push({ type: 'RELIC_TRIGGERED', relicId }); }
function energyEvent(state: BattleState, side: Side, events: GameEvent[]) {
  const own = state[side];
  events.push({ type: 'ENERGY_CHANGE', side, energy: own.energy, maxEnergy: own.maxEnergy, lockedNextTurn: own.lockedEnergyNextTurn });
}
function summon(state: BattleState, side: Side, defId: string, events: GameEvent[], position?: number, firstPlayed = false, upgraded = false, playedFromHand = false): BoardUnit | undefined {
  const own = state[side];
  if (own.board.length >= MAX_BOARD_SIZE) return;
  const def = getEffectiveCardDef(defId, upgraded);
  if (def.type !== 'unit' || def.attack === undefined || def.health === undefined) throw new Error(`Invalid unit: ${defId}`);
  const healthBonus = hasRelic(state, side, 'relic_unit_hp_plus_1') ? 1 : 0;
  const tauntBonus = def.keywords.includes('taunt') && hasRelic(state, side, 'relic_taunt_hp_plus_2') ? 2 : 0;
  const rushBonus = def.keywords.includes('rush') && hasRelic(state, side, 'relic_rush_atk_plus_1') ? 1 : 0;
  if (tauntBonus) relicEvent(events, 'relic_taunt_hp_plus_2');
  if (rushBonus) relicEvent(events, 'relic_rush_atk_plus_1');
  const firstShield = firstPlayed && hasRelic(state, side, 'relic_first_unit_shield');
  if (healthBonus) relicEvent(events, 'relic_unit_hp_plus_1');
  if (firstShield) relicEvent(events, 'relic_first_unit_shield');
  const unit: BoardUnit = {
    uid: uid(state), defId, owner: side, ...(upgraded ? { upgraded: true } : {}), baseAttack: def.attack, baseHealth: def.health,
    attack: def.attack + rushBonus, health: def.health + healthBonus + tauntBonus, maxHealth: def.health + healthBonus + tauntBonus,
    keywords: [...def.keywords], hasShield: def.keywords.includes('shield') || firstShield || !!def.shieldIfSolo && playedFromHand && own.board.length === 0,
    hasTaunt: def.keywords.includes('taunt'), hasRush: def.keywords.includes('rush'),
    ...(def.passiveTrigger && { passiveTrigger: def.passiveTrigger }),
    allyAtkAura: def.aura?.allyAtkBonus ?? 0, summonedThisTurn: true, attacksRemaining: def.keywords.includes('rush') ? 1 : 0, frozenTurns: 0, auraAtkBonus: 0,
  };
  own.board.splice(position ?? own.board.length, 0, unit);
  own.unitsSummonedThisTurn++;
  if (own.unitsSummonedThisTurn === 3 && hasRelic(state, side, 'relic_swarm_elastic_core')) {
    relicEvent(events, 'relic_swarm_elastic_core');
    buff(unit, 1, 1, events, true);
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
    for (const unit of board) buff(unit, 1, 1, events);
  } else {
    // 保留当前增益与受伤状态，复制体独立入场，不重复触发打出效果。
    const copy = structuredClone(leader);
    copy.uid = uid(state);
    copy.summonedThisTurn = true;
    copy.attacksRemaining = copy.hasRush && !copy.frozenTurns ? 1 : 0;
    board.push(copy);
    state.enemy.unitsSummonedThisTurn++;
    events.push({ type: 'UNIT_SUMMONED', side: 'enemy', unit: structuredClone(copy) });
    recomputeAuras(state, events);
  }
}
function phaseShift(state: BattleState, events: GameEvent[], rng: () => number) {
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
      gainArmor(state, 'enemy', 3, events);
      break;
    }
    case 'partition_split': splitBoard(state, events); break;
    case 'spike_flood': flood(state, events, rng); break;
    case 'abyss_adaptive': {
      const target = strongest(player.board);
      if (state.enemyAdaptiveMode === 'anti_swarm') {
        hitPlayerUnits(state, 2, style, events, rng);
        summon(state, 'enemy', 'token_taunt_2_2', events);
      } else if (state.enemyAdaptiveMode === 'anti_armor') {
        if (target?.hasShield) breakShield(state, target, events, rng);
        hitPlayer(state, 3, style, events, rng);
      } else {
        if (target) freeze(state, target, events, rng);
        gainArmor(state, 'enemy', 5, events);
      }
      break;
    }
  }
  finishBattle(state, events);
}
function gainArmor(state: BattleState, side: Side, amount: number, events: GameEvent[]) {
  state[side].armor += amount;
  events.push({ type: 'ARMOR_GAINED', side, amount, totalArmor: state[side].armor });
}
function breakShield(state: BattleState, unit: BoardUnit, events: GameEvent[], rng: () => number) {
  if (state.phase === 'ended') return;
  unit.hasShield = false;
  events.push({ type: 'SHIELD_BROKEN', unitUid: unit.uid, side: unit.owner });
  const own = state[unit.owner];
  const first = !own.shieldBrokenThisTurn;
  own.shieldBrokenThisTurn = true;
  if (own.hp <= 0 || state.player.hp <= 0 || state.enemy.hp <= 0) return;
  if (first && hasRelic(state, unit.owner, 'relic_class_resilience')) {
    relicEvent(events, 'relic_class_resilience');
    gainArmor(state, unit.owner, 1, events);
  }
  if (hasRelic(state, unit.owner, 'relic_shield_prism_array')) {
    relicEvent(events, 'relic_shield_prism_array');
    healHero(state, unit.owner, 2, events);
    const living = own.board.filter(ally => ally.health > 0);
    if (living.length) buff(living[Math.floor(rng() * living.length)], 1, 0, events);
  }
  for (const ally of [...own.board]) {
    if ((state.phase as string) === 'ended' || own.hp <= 0) break;
    if (ally.health <= 0 || ally.passiveTrigger !== 'on_ally_shield_break') continue;
    gainArmor(state, unit.owner, 1, events);
    hitRandomEnemy(state, unit.owner, 2, ally.defId, events, rng);
  }
}
function hitRandomEnemy(state: BattleState, side: Side, amount: number, source: string, events: GameEvent[], rng: () => number) {
  const enemy = otherSide(side);
  if (state.phase === 'ended' || state[enemy].hp <= 0) return;
  const living = state[enemy].board.filter(unit => unit.health > 0);
  const index = Math.floor(rng() * (living.length + 1));
  const target: Target = index === 0 ? { kind: 'hero', side: enemy } : { kind: 'unit', uid: living[index - 1].uid };
  damage(state, target, amount, source, events, rng, side);
}
/** 所有来源复用护甲、破盾与冻结增伤；免死在生命写入前拦截。 */
function damage(state: BattleState, target: Target, amount: number, source: string, events: GameEvent[], rng: () => number, sourceSide?: Side, kind?: 'fatigue' | 'piercing') {
  if (state.phase === 'ended' || amount <= 0) return;
  if (target.kind === 'unit') {
    const unit = findUnit(state, target.uid);
    if (!unit || unit.health <= 0) return;
    if (unit.hasShield && kind !== 'piercing') {
      breakShield(state, unit, events, rng);
      return;
    }
    if (unit.frozenTurns > 0 && sourceSide && hasRelic(state, sourceSide, 'relic_class_ops')) {
      amount++;
      relicEvent(events, 'relic_class_ops');
    }
    unit.health -= amount;
    events.push({ type: 'DAMAGE_DEALT', target, amount, source, remainingHp: unit.health });
    return;
  }
  const own = state[target.side];
  const absorbed = Math.min(own.armor, amount);
  own.armor -= absorbed;
  const healthDamage = amount - absorbed;
  const previousHp = own.hp;
  if (own.hp - healthDamage <= 0 && hasRelic(state, target.side, 'relic_cheat_death') && !state.cheatDeathUsed) {
    state.cheatDeathUsed = true;
    relicEvent(events, 'relic_cheat_death');
    own.hp = 1;
    events.push({ type: 'HEAL_APPLIED', target, amount: 0, remainingHp: 1 });
    summon(state, 'player', 'token_taunt_2_2', events);
    summon(state, 'player', 'token_taunt_2_2', events);
  } else own.hp = Math.max(0, own.hp - healthDamage);
  const applied = absorbed + previousHp - own.hp;
  events.push({ type: 'DAMAGE_DEALT', target, amount: applied, source, remainingHp: own.hp });
  if (kind === 'fatigue') events.push({ type: 'FATIGUE_DAMAGE', side: target.side, amount: applied, remainingHp: own.hp });
  if (own.hp <= 0) {
    finishBattle(state, events);
    return;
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
    state.phase = 'ended';
    // 同时死亡时玩家失败，保证所有客户端采用同一胜负规则。
    state.winner = state.player.hp <= 0 ? 'enemy' : 'player';
    events.push({ type: 'BATTLE_ENDED', winner: state.winner, reason: 'hero_defeated' });
  }
}
function draw(state: BattleState, side: Side, amount: number, events: GameEvent[], rng: () => number) {
  const own = state[side];
  for (let i = 0; i < amount && state.phase === 'playing'; i++) {
    const card = own.deck.shift();
    if (!card) {
      damage(state, { kind: 'hero', side }, ++own.fatigueCount, 'fatigue', events, rng, undefined, 'fatigue');
      finishBattle(state, events);
    } else if (own.hand.length === MAX_HAND_SIZE) {
      (own.discardPile ??= []).push(card);
      events.push({ type: 'CARD_BURNED', side, defId: card.defId });
    }
    else {
      own.hand.push(card);
      events.push({ type: 'CARD_DRAWN', side, cardUid: card.uid, defId: card.defId });
    }
  }
}
function healHero(state: BattleState, side: Side, amount: number, events: GameEvent[]) {
  const own = state[side];
  // 英雄已归零或战斗已结束时禁止普通治疗复活（免死仅由 damage 内的 relic_cheat_death 拦截）。
  if (state.phase === 'ended' || own.hp <= 0 || amount <= 0) return;
  const applied = Math.min(amount, own.maxHp - own.hp);
  own.hp += applied;
  events.push({ type: 'HEAL_APPLIED', target: { kind: 'hero', side }, amount: applied, remainingHp: own.hp });
}
function buff(unit: BoardUnit, attack: number, health: number, events: GameEvent[], grantRush = false) {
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
}
function freeze(state: BattleState, unit: BoardUnit, events: GameEvent[], rng: () => number) {
  if (state.phase === 'ended' || unit.health <= 0) return;
  // 冻结持续到接下来的所属方回合结束；当前方已在回合中时也不会提前清除。
  unit.frozenTurns = 1;
  unit.frozenOnTurn = state.turn + (state.activeSide === unit.owner ? 2 : 1);
  unit.attacksRemaining = 0;
  events.push({ type: 'UNIT_FROZEN', unitUid: unit.uid, side: unit.owner });
  const side = otherSide(unit.owner);
  for (const ally of state[side].board) {
    if (ally.health <= 0 || ally.passiveTrigger !== 'on_enemy_frozen') continue;
    gainArmor(state, side, 2, events);
    buff(ally, 1, 1, events);
  }
  if (hasRelic(state, side, 'relic_cryo_resonance_lens')) {
    relicEvent(events, 'relic_cryo_resonance_lens');
    // 固定穿透伤害保留目标护盾，也不叠加冻结增伤。
    damage(state, { kind: 'unit', uid: unit.uid }, 2, 'relic_cryo_resonance_lens', events, rng, undefined, 'piercing');
  }
}
interface EffectTask { effects: CardEffect[]; side: Side; source: string; sourceUid?: string; target?: Target; spell: boolean; combo?: boolean; killedTarget?: boolean }
/** 每批死亡先整体移出战场，再把亡语加入队列，避免满场亡语丢失和递归调用。 */
function collectDeaths(state: BattleState, events: GameEvent[]): EffectTask[] {
  const dead = sides.flatMap(side => state[side].board.filter(unit => unit.health <= 0));
  for (const side of sides) state[side].board = state[side].board.filter(unit => unit.health > 0);
  const tasks: EffectTask[] = [];
  for (const unit of dead) {
    const own = state[unit.owner];
    own.unitsDiedThisTurn = (own.unitsDiedThisTurn ?? 0) + 1;
    if (!CARDS_BY_ID[unit.defId].isToken) (state[unit.owner].discardPile ??= []).push({ uid: unit.uid, defId: unit.defId, ...(unit.upgraded ? { upgraded: true } : {}) });
    events.push({ type: 'UNIT_DIED', unitUid: unit.uid, side: unit.owner, defId: unit.defId });
    if (hasRelic(state, unit.owner, 'relic_death_heal')) {
      relicEvent(events, 'relic_death_heal');
      healHero(state, unit.owner, 1, events);
    }
    const effects = getEffectiveCardDef(unit.defId, unit.upgraded).onDeathEffects;
    if (effects) tasks.push({ effects, side: unit.owner, source: unit.defId, sourceUid: unit.uid, spell: false });
    if (own.unitsDiedThisTurn === 1 && hasRelic(state, unit.owner, 'relic_reclaim_capacitor')) {
      relicEvent(events, 'relic_reclaim_capacitor');
      tasks.push({ effects: drawAndEnergy(1, 1), side: unit.owner, source: 'relic_reclaim_capacitor', spell: false });
    }
  }
  if (dead.length) recomputeAuras(state, events);
  return tasks;
}
function drawAndEnergy(draw = 0, gainEnergy = 0): CardEffect[] {
  const effects: CardEffect[] = [];
  if (draw) effects.push({ type: 'draw', amount: draw });
  if (gainEnergy) effects.push({ type: 'gain_energy', amount: gainEnergy });
  return effects;
}
function executeEffects(state: BattleState, initial: EffectTask[], events: GameEvent[], rng: () => number) {
  const queue = [...initial];
  let steps = 0;
  while (queue.length) {
    if (++steps > 10000) throw new Error('Effect resolution limit exceeded');
    const task = queue.shift()!;
    const [effect, ...rest] = task.effects;
    if (!effect) continue;
    const own = state[task.side];
    const enemy = state[otherSide(task.side)];
    const targetUnit = task.target?.kind === 'unit' ? findUnit(state, task.target.uid) : undefined;
    const spellBonus = task.spell && hasRelic(state, task.side, 'relic_spell_damage_plus_1') ? 1 : 0;
    if (spellBonus && (effect.type === 'damage' || effect.type === 'damage_all_enemies' || effect.type === 'combo_damage' && task.combo || effect.type === 'damage_random_enemy')) relicEvent(events, 'relic_spell_damage_plus_1');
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
        if (count) buff(self, count * effect.atkPerAlly, count * effect.hpPerAlly, events);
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
          buff(self, bonus, bonus, events);
          rest.unshift({ type: 'damage_all_enemies', amount: count * effect.aoePerDeath });
        }
        break;
      }
      case 'if_shield_broken_this_turn':
        if (own.shieldBrokenThisTurn) rest.unshift({ type: 'damage_all_enemies', amount: effect.damageAllEnemies }, ...drawAndEnergy(effect.draw));
        break;
      case 'damage_equal_armor':
        rest.unshift({ type: effect.halfAoe ? 'damage_all_enemies' : 'damage',
          amount: Math.max(effect.minDamage, effect.halfAoe ? Math.floor(own.armor / 2) : own.armor) });
        break;
      case 'cryo_shatter_all': {
        let hits = 0;
        for (const unit of [...enemy.board]) {
          if (state.phase === 'ended') break;
          if (unit.frozenTurns === 0) freeze(state, unit, events, rng);
          else {
            if (!hits && spellBonus) relicEvent(events, 'relic_spell_damage_plus_1');
            damage(state, { kind: 'unit', uid: unit.uid }, effect.frozenDamage + spellBonus, task.source, events, rng, task.side);
            hits++;
          }
        }
        if (hits && state.phase === 'playing') rest.unshift({ type: 'gain_energy', amount: hits * effect.energyPerHit });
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
        if (task.target) damage(state, task.target, effect.amount * (effect.type === 'damage' && effect.doubleIfFrozen && targetUnit && targetUnit.frozenTurns > 0 ? 2 : 1) + spellBonus, task.source, events, rng, task.side);
        if (targetUnit && targetUnit.health <= 0) task.killedTarget = true;
        break;
      case 'damage_all_enemies':
        for (const unit of [...enemy.board]) {
          if (state.phase === 'ended') break;
          damage(state, { kind: 'unit', uid: unit.uid }, effect.amount + spellBonus, task.source, events, rng, task.side);
        }
        break;
      case 'gain_armor': gainArmor(state, task.side, effect.amount, events); break;
      case 'gain_armor_per_shield': gainArmor(state, task.side, Math.max(2, own.board.filter(unit => unit.hasShield).length * effect.amount), events); break;
      case 'damage_random_enemy':
        hitRandomEnemy(state, task.side, effect.amount + spellBonus, task.source, events, rng);
        finishBattle(state, events);
        break;
      case 'combo_gain_energy': if (!task.combo) break;
        own.energy += effect.amount; energyEvent(state, task.side, events); break;
      case 'combo_draw': if (task.combo) draw(state, task.side, effect.amount, events, rng); break;
      case 'combo_buff_unit': {
        const recipient = targetUnit ?? (task.sourceUid ? findUnit(state, task.sourceUid) : undefined);
        if (task.combo && recipient) buff(recipient, effect.attack, effect.health, events);
        break;
      }
      case 'heal_hero': healHero(state, task.side, effect.amount, events); break;
      case 'gain_energy': own.energy += effect.amount; energyEvent(state, task.side, events); break;
      case 'give_shield_all_allies':
        for (const unit of own.board) { unit.hasShield = true; if (!unit.keywords.includes('shield')) unit.keywords.push('shield'); }
        break;
      case 'draw': draw(state, task.side, effect.amount, events, rng); break;
      case 'summon':
        for (let i = 0; i < effect.count; i++) summon(state, task.side, effect.defId, events);
        break;
      case 'buff_unit': if (targetUnit) buff(targetUnit, effect.attack, effect.health, events, effect.grantRush); break;
      case 'buff_all_allies':
        for (const unit of own.board) if (!effect.otherOnly || unit.uid !== task.sourceUid) buff(unit, effect.attack, effect.health, events, effect.grantRush);
        break;
      case 'give_shield': if (targetUnit) { targetUnit.hasShield = true; if (!targetUnit.keywords.includes('shield')) targetUnit.keywords.push('shield'); } break;
      case 'freeze_unit': if (targetUnit) freeze(state, targetUnit, events, rng); break;
      case 'freeze_random_enemy': if (enemy.board.length) freeze(state, enemy.board[Math.floor(rng() * enemy.board.length)], events, rng); break;
      case 'freeze_all_enemies':
        for (const unit of [...enemy.board]) {
          if (state.phase === 'ended') break;
          freeze(state, unit, events, rng);
        }
        break;
      case 'destroy_unit': if (targetUnit) { targetUnit.health = 0; task.killedTarget = true; } break;
      case 'bounce_unit':
        if (targetUnit) {
          const owner = state[targetUnit.owner];
          if (owner.hand.length === MAX_HAND_SIZE) targetUnit.health = 0;
          else {
            owner.board = owner.board.filter(unit => unit.uid !== targetUnit.uid);
            owner.hand.push({ uid: targetUnit.uid, defId: targetUnit.defId, upgraded: targetUnit.upgraded, costModifier: effect.costModifier ?? -1 });
            events.push({ type: 'UNIT_BOUNCED', unitUid: targetUnit.uid, owner: targetUnit.owner, defId: targetUnit.defId });
            recomputeAuras(state, events);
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
      case 'on_kill_gain_energy': if (task.killedTarget) { own.energy += effect.amount; energyEvent(state, task.side, events); } break;
      case 'on_kill_draw': if (task.killedTarget) draw(state, task.side, effect.amount, events, rng); break;
    }
    // 抽牌可能因疲劳直接结束战斗，后续治疗等效果随之停止。
    if (state.phase === 'ended') return;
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
  return cardTargets(state, side, CARDS_BY_ID[card.defId].targetSpec);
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
  return side === 'enemy' ? enemyPowerHasEffect(state) :
    (state.playerClassId ?? 'concurrency') !== 'concurrency' || own.board.length < MAX_BOARD_SIZE;
}
function useEnemyPower(state: BattleState, events: GameEvent[], rng: () => number) {
  const encounter = ENCOUNTERS_BY_ID[state.encounterId];
  const { enemy, player, enemyPhaseTwoTriggered: second } = state;
  const power = encounter.heroPowerId;
  const randomUnit = (units: BoardUnit[]) => units.length ? units[Math.floor(rng() * units.length)] : undefined;
  const freezeRandom = (units: BoardUnit[]) => {
    const target = randomUnit(units);
    if (target) freeze(state, target, events, rng);
  };
  enemy.heroPowerCooldownLeft = second && encounter.phaseTwoStyle === 'deadlock_chains' ? 1 : encounter.heroPowerCooldown;
  switch (power) {
    case 'buff_allies':
      for (const unit of enemy.board) buff(unit, 1, 1, events);
      break;
    case 'freeze_and_ping': {
      const targets = second ? player.board.filter(unit => !unit.frozenTurns) : player.board;
      freezeRandom(targets);
      hitPlayer(state, 2, power, events, rng);
      if (second && !targets.length && player.hp > 0) hitPlayer(state, 2, power, events, rng);
      break;
    }
    case 'summon_taunt_heal':
      summon(state, 'enemy', 'token_taunt_2_2', events);
      if (second) for (const unit of enemy.board) buff(unit, 1, 1, events);
      healHero(state, 'enemy', 2, events);
      break;
    case 'damage_split': {
      hitPlayer(state, 1, power, events, rng);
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
        summon(state, 'enemy', 'token_boss_1_1', events);
      } else if (state.enemyAdaptiveMode === 'anti_armor') {
        hitPlayer(state, 3, power, events, rng);
        const ally = randomUnit(enemy.board);
        if (ally) buff(ally, 1, 1, events);
      } else {
        freezeRandom(player.board);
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
    const def = getEffectiveCardDef(card.defId, card.upgraded);
    if (getCardCost(state, state.activeSide, card) > own.energy || def.type === 'unit' && own.board.length >= MAX_BOARD_SIZE) continue;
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
function startTurn(state: BattleState, side: Side, events: GameEvent[], rng: () => number, initial = false) {
  state.activeSide = side;
  const own = state[side];
  own.maxEnergy = Math.min(MAX_ENERGY, own.maxEnergy + 1);
  own.lockedEnergyThisTurn = own.lockedEnergyNextTurn;
  own.lockedEnergyNextTurn = 0;
  own.energy = Math.max(0, own.maxEnergy - own.lockedEnergyThisTurn);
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
  if (initial && hasRelic(state, side, 'relic_start_energy')) relicEvent(events, 'relic_start_energy');
  events.push({ type: 'TURN_START', side, turn: state.turn, maxEnergy: own.maxEnergy, energy: own.energy, lockedEnergy: own.lockedEnergyThisTurn });
  if (hasRelic(state, side, 'relic_cdc_sync_heal')) {
    healHero(state, side, 1, events);
    relicEvent(events, 'relic_cdc_sync_heal');
  }
  if (own.board.length && hasRelic(state, side, 'relic_dynamic_pacing_atk')) {
    buff(own.board[0], 1, 0, events);
    relicEvent(events, 'relic_dynamic_pacing_atk');
  }
  draw(state, side, 1, events, rng);
  // 前两个己方回合补牌，给常规抽牌预留两张。主动过牌仍按每次空抽结算疲劳。
  if (state.phase === 'playing' && hasRelic(state, side, 'relic_extra_draw') &&
      state.turn <= 3 && own.deck.length > 2 && own.hand.length < MAX_HAND_SIZE) {
    relicEvent(events, 'relic_extra_draw');
    draw(state, side, 1, events, rng);
  }
}
export interface BattleOptions {
  modifiers?: readonly import('./types').BattleModifier[];
  deck?: readonly DeckCardEntry[]; empowered?: boolean; deckIds?: readonly string[]; relicIds?: readonly string[];
  playerHp?: number; playerMaxHp?: number; playerClassId?: HeroClassId;
  enemyBonusHp?: number; enemyBonusEnergy?: number; enemyPhaseTwoHpThreshold?: number; rng?: () => number;
}
/** 优先保住首回合的合法出牌。换牌时只替换新抽到的最后一张，保留玩家选定的手牌。 */
function ensureLowCostOpening(state: BattleState, energy: number, rng: () => number, returnedUids: ReadonlySet<string> = new Set()) {
  const own = state.player;
  if (!own.hand.length) return;
  // 即使开局获得额外能量，保底牌的实际费用仍限制在两费以内。
  const openingCost = Math.min(2, energy);
  const playable = (card: CardInstance) => {
    const def = CARDS_BY_ID[card.defId];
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
  const state: BattleState = { version: 1, turn: 1, activeSide: 'player', phase: 'playing', winner: null,
    player: sideState(playerMaxHp), enemy: sideState(encounter.maxHp + (empowered ? 6 : 0) + (options.enemyBonusHp ?? 0)), relicIds: [...(options.relicIds ?? [])],
    playerClassId: options.playerClassId ?? 'concurrency', mulliganDone: false,
    ...(options.enemyPhaseTwoHpThreshold !== undefined ? { enemyPhaseTwoHpThreshold: options.enemyPhaseTwoHpThreshold } : {}),
    cheatDeathUsed: false, encounterId: encounter.id, enemyPhaseTwoTriggered: false, nextUid: 1 };
  if (!ENCOUNTERS_BY_ID[encounter.id]) throw new Error(`Unknown encounter: ${encounter.id}`);
  if (options.playerHp !== undefined) {
    if (!Number.isInteger(options.playerHp) || options.playerHp < 1 || options.playerHp > playerMaxHp) throw new Error('Invalid player health');
    state.player.hp = options.playerHp;
  }
  const makeDeck = (ids: readonly string[]) => shuffle(ids, rng).map(defId => {
    if (!CARDS_BY_ID[defId]) throw new Error(`Unknown card: ${defId}`);
    return { uid: uid(state), defId };
  });
  if (options.deck && options.deckIds) throw new Error('Supply deck or deckIds');
  state.player.deck = options.deck ? shuffle(options.deck, rng).map(card => {
    getEffectiveCardDef(card.defId, card.upgraded);
    return { uid: uid(state), defId: card.defId, ...(card.upgraded ? { upgraded: true } : {}) };
  }) : makeDeck(options.deckIds ?? STARTER_DECK_IDS);
  state.enemy.maxEnergy = Math.min(MAX_ENERGY, (empowered ? 1 : 0) + (options.enemyBonusEnergy ?? 0));
  state.enemy.energy = state.enemy.maxEnergy;
  const events: GameEvent[] = [];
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
  if (hasRelic(state, 'player', 'relic_class_resilience')) {
    relicEvent(events, 'relic_class_resilience'); gainArmor(state, 'player', 1, events);
  }
  for (const modifier of options.modifiers ?? []) {
    if (modifier.kind === 'player_start_armor') gainArmor(state, 'player', modifier.amount, events);
    if (modifier.kind === 'player_start_draw') draw(state, 'player', modifier.amount, events, rng);
  }
  draw(state, 'player', 3, events, rng);
  // 开战召唤会为指定友方的低费法术提供合法目标。
  if (state.phase === 'playing' && hasRelic(state, 'player', 'relic_bff_hydration_shield')) {
    if (summon(state, 'player', 'token_taunt_2_2', events)) relicEvent(events, 'relic_bff_hydration_shield');
  }
  const swap = ensureLowCostOpening(state, state.player.maxEnergy + 1, rng);
  if (swap) {
    const event = events.find(event => event.type === 'CARD_DRAWN' && event.cardUid === swap.outgoing.uid);
    if (event?.type === 'CARD_DRAWN') { event.cardUid = swap.incoming.uid; event.defId = swap.incoming.defId; }
  }
  draw(state, 'enemy', 3, events, rng);
  if (hasRelic(state, 'player', 'relic_battle_start_draw')) {
    relicEvent(events, 'relic_battle_start_draw'); draw(state, 'player', 1, events, rng);
  }
  // 开战效果包含额外起手抽牌，先于首回合的常规抽牌；同费保留手牌中的第一张。
  if (state.phase === 'playing' && hasRelic(state, 'player', 'relic_ab_experiment_discount')) {
    let selected: CardInstance | undefined;
    for (const card of state.player.hand) {
      if (!selected || getCardCost(state, 'player', card) > getCardCost(state, 'player', selected)) selected = card;
    }
    if (selected) {
      selected.costModifier = -1;
      relicEvent(events, 'relic_ab_experiment_discount');
    }
  }
  if (state.phase === 'playing') startTurn(state, 'player', events, rng, true);
  return { state, events };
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
    state.player.hand.push(...pool.slice(0, selected.size));
    state.player.deck = pool.slice(selected.size);
    ensureLowCostOpening(state, state.player.energy, rng, selected);
    state.player.deck = shuffle(state.player.deck, rng);
    for (const card of state.player.hand.slice(keptCount)) events.push({ type: 'CARD_DRAWN', side: 'player', cardUid: card.uid, defId: card.defId });
  }
  state.mulliganDone = true;
  return { state, events };
}
/** 原状态保持不变；非法动作抛出 IllegalActionError，调用边界负责提示与记录。 */
export function reduceBattle(input: BattleState, action: PlayerAction, rng: () => number = createSeededRng(input.turn * 65537 + input.nextUid)): BattleResult {
  return resolveAction(input, action, rng, []);
}

/** 随机目标可能由转阶段后的被动产生。只公开第一次随机取值前已确定的事件。 */
export function previewAction(input: BattleState, action: PlayerAction) {
  const events: GameEvent[] = [];
  let firstRandom: number | undefined;
  const result = resolveAction(input, action, () => {
    firstRandom ??= events.length;
    return .5;
  }, events);
  return firstRandom === undefined
    ? { random: false as const, events, state: result.state }
    : { random: true as const, events: events.slice(0, firstRandom) };
}

function resolveAction(input: BattleState, action: PlayerAction, rng: () => number, events: GameEvent[]): BattleResult {
  if (input.phase !== 'playing') throw new IllegalActionError('Battle has ended');
  const state = structuredClone(input);
  const side = state.activeSide;
  const own = state[side];
  const enemySide = otherSide(side);
  if (action.type === 'PLAY_CARD') {
    const index = own.hand.findIndex(card => card.uid === action.cardUid);
    if (index < 0) throw new IllegalActionError('Card is not in hand');
    const card = own.hand[index];
    const def: CardDef = getEffectiveCardDef(card.defId, card.upgraded);
    const cost = getCardCost(state, side, card);
    if (cost > own.energy || def.type === 'unit' && own.board.length >= MAX_BOARD_SIZE) throw new IllegalActionError('Insufficient energy or board space');
    if (action.position !== undefined && (def.type !== 'unit' || !Number.isInteger(action.position) || action.position < 0 || action.position > own.board.length)) throw new IllegalActionError('Invalid position');
    let target = action.target;
    const valid = getValidTargets(state, action);
    if (target && !valid.some(item => sameTarget(item, target!))) throw new IllegalActionError('Invalid card target');
    if (!target && def.targetSpec !== 'none') {
      if (def.type === 'spell' || def.targetOptionalWhenEmpty && valid.length > 0) throw new IllegalActionError('Target required');
      if (!def.targetOptionalWhenEmpty) target = state[enemySide].board[0] ? { kind: 'unit', uid: state[enemySide].board[0].uid } : { kind: 'hero', side: enemySide };
    }
    own.hand.splice(index, 1);
    (own.discardPile ??= []).push(card);
    own.energy -= cost;
    if (def.overload && hasRelic(state, side, 'relic_overload_immune')) relicEvent(events, 'relic_overload_immune');
    else own.lockedEnergyNextTurn += def.overload ?? 0;
    own.cardsPlayedThisBattle++;
    if (def.type === 'spell' && hasRelic(state, side, 'relic_spell_discount')) relicEvent(events, 'relic_spell_discount');
    events.push({ type: 'CARD_PLAYED', side, cardUid: card.uid, defId: def.id, costPaid: cost, target });
    energyEvent(state, side, events);
    let sourceUid: string | undefined;
    if (def.type === 'unit') {
      sourceUid = summon(state, side, def.id, events, action.position, own.unitsPlayedThisTurn === 0, card.upgraded, true)?.uid;
      own.unitsPlayedThisTurn++;
    } else events.push({ type: 'SPELL_CAST', side, defId: def.id, target });
    executeEffects(state, [{ effects: def.onPlayEffects ?? [], side, source: def.id, sourceUid, target, spell: def.type === 'spell', combo: own.cardsPlayedThisTurn > 0 }], events, rng);
    own.cardsPlayedThisTurn++;
    if (def.type === 'spell') {
      // 牌面连招只统计此前的指令，施放完成后才计入本张。
      own.spellsPlayedThisTurn = (own.spellsPlayedThisTurn ?? 0) + 1;
      if (state.phase === 'playing' && own.spellsPlayedThisTurn === 3 && hasRelic(state, side, 'relic_script_macro_engine')) {
        relicEvent(events, 'relic_script_macro_engine');
        executeEffects(state, [{ effects: drawAndEnergy(1, 1), side, source: 'relic_script_macro_engine', spell: false }], events, rng);
      }
    }
    if (def.type === 'spell' && !own.instructionPlayedThisBattle) {
      own.instructionPlayedThisBattle = true;
      if (state.phase === 'playing' && hasRelic(state, side, 'relic_class_ops')) {
        relicEvent(events, 'relic_class_ops');
        own.energy++;
        energyEvent(state, side, events);
      }
    }
  } else if (action.type === 'ATTACK') {
    if (!getValidTargets(state, action).some(target => sameTarget(target, action.target))) throw new IllegalActionError('Invalid attack');
    const attacker = own.board.find(unit => unit.uid === action.attackerUid)!;
    const defender = action.target.kind === 'unit' ? findUnit(state, action.target.uid) : undefined;
    const retaliation = defender?.attack ?? 0;
    attacker.attacksRemaining--;
    events.push({ type: 'ATTACK_DECLARED', attackerUid: attacker.uid, attackerSide: side, target: action.target });
    damage(state, action.target, attacker.attack, attacker.uid, events, rng, side);
    // 攻击与反击同时发生，防守方即使受到致命伤害仍会反击。
    if (defender) damage(state, { kind: 'unit', uid: attacker.uid }, retaliation, defender.uid, events, rng, defender.owner);
    settleDeaths(state, events, rng);
  } else if (action.type === 'USE_HERO_POWER') {
    if (!canUsePower(state)) throw new IllegalActionError('Hero power unavailable');
    own.energy -= getHeroPowerCost(state, side);
    if (hasRelic(state, side, 'relic_class_concurrency') && !own.heroPowerUsedThisBattle) relicEvent(events, 'relic_class_concurrency');
    own.heroPowerUsedThisBattle = true;
    own.heroPowerUsedThisTurn = true;
    events.push({ type: 'HERO_POWER_USED', side });
    energyEvent(state, side, events);
    if (side === 'player') {
      if (hasRelic(state, side, 'relic_hero_power_1')) relicEvent(events, 'relic_hero_power_1');
      switch (state.playerClassId ?? 'concurrency') {
        case 'concurrency': summon(state, side, 'token_rush_1_1', events); break;
        case 'resilience': {
          const first = own.board.find(unit => unit.health > 0);
          healHero(state, side, first ? 1 : 2, events);
          if (first) buff(first, 0, 1, events);
          break;
        }
        case 'ops': {
          // 同生命时沿用战场顺序，保证重放与目标选择一致。
          const target = state.enemy.board.reduce<BoardUnit | undefined>((lowest, unit) =>
            unit.health > 0 && (!lowest || unit.health < lowest.health) ? unit : lowest, undefined);
          damage(state, target ? { kind: 'unit', uid: target.uid } : { kind: 'hero', side: 'enemy' }, 2, 'hero_power', events, rng, side);
          break;
        }
      }
    } else {
      useEnemyPower(state, events, rng);
    }
    settleDeaths(state, events, rng);
  } else {
    if (own.board.length && hasRelic(state, side, 'relic_end_turn_buff')) {
      relicEvent(events, 'relic_end_turn_buff');
      buff(own.board[Math.floor(rng() * own.board.length)], 1, 1, events);
    }
    if (own.armor >= 4 && hasRelic(state, side, 'relic_armor_forge_coil')) {
      relicEvent(events, 'relic_armor_forge_coil');
      hitRandomEnemy(state, side, 3, 'relic_armor_forge_coil', events, rng);
      settleDeaths(state, events, rng);
      if (state.winner) return { state, events };
    }
    for (const unit of own.board) {
      if (unit.frozenTurns > 0 && state.turn >= (unit.frozenOnTurn ?? state.turn)) { unit.frozenTurns = 0; delete unit.frozenOnTurn; }
    }
    for (const card of own.hand) delete card.tempCostDiscountThisTurn;
    state.turn++;
    startTurn(state, enemySide, events, rng);
    // 回合开始的疲劳也可能触发阶段伤害，按正常顺序处理阵亡与亡语。
    if (state.phase === 'playing' && state.player.board.some(unit => unit.health <= 0)) settleDeaths(state, events, rng);
  }
  return { state, events };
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
  const def = getEffectiveCardDef(card.defId, card.upgraded);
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
