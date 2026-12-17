import { ENCOUNTERS_BY_ID } from './encounters';
import { CARDS_BY_ID, getEffectiveCardDef } from './cards';
import { canUsePower, enemyPowerHasEffect, MAX_BOARD_SIZE, computeCombatPreview, getCardCost, getLegalActions, otherSide, previewAction, reduceBattle, selectAdaptiveMode, strongest } from './reducer';
import type { BattleState, GameEvent, PlayerAction, Target } from './types';

/** 随从位置不影响当前评分，保留一个位置以减少等价搜索。 */
export function distinctActions(state: BattleState): PlayerAction[] {
  return getLegalActions(state).filter(action => action.type !== 'PLAY_CARD' || action.position === undefined || action.position === 0);
}
/** 估算技能本回合可贡献的伤害上界，实际目标、护甲和技能消耗由结算决定。 */
function powerDamageBound(state: BattleState) {
  if (state.activeSide === 'player') return state.playerClassId === 'ops' ? 2 : 0;
  const second = state.enemyPhaseTwoTriggered;
  switch (ENCOUNTERS_BY_ID[state.encounterId].heroPowerId) {
    case 'freeze_and_ping': return second ? 4 : 2;
    case 'damage_split': return 1;
    case 'summon_phase': return second ? 2 : 0;
    case 'abyss_adaptive':
      if (state.enemyAdaptiveMode === 'anti_armor') return 3 + Number(state.enemy.board.some(unit => unit.attacksRemaining && !unit.summonedThisTurn));
      return state.enemyAdaptiveMode === 'anti_spell' ? 1 : 0;
    default: return 0;
  }
}
function offensive(state: BattleState, action: PlayerAction): boolean {
  if (action.type === 'ATTACK') return true;
  if (action.type === 'USE_HERO_POWER') return powerDamageBound(state) > 0 || state.enemyAdaptiveMode === 'anti_swarm' && state.activeSide === 'enemy';
  if (action.type !== 'PLAY_CARD') return false;
  const card = state[state.activeSide].hand.find(item => item.uid === action.cardUid)!;
  const def = getEffectiveCardDef(card.defId, card.upgraded);
  if (!def.onPlayEffects?.some(effect => effect.type === 'damage' || effect.type === 'destroy_unit' || effect.type === 'damage_all_enemies' || effect.type === 'combo_damage' || effect.type === 'damage_random_enemy' ||
    effect.type === 'damage_equal_armor' || effect.type === 'spell_chain_random_hits' && !state[otherSide(state.activeSide)].board.length)) return false;
  if (!action.target) return def.targetSpec === 'none';
  return isEnemyTarget(state, action.target);
}
function isEnemyTarget(state: BattleState, target: Target) {
  const side = otherSide(state.activeSide);
  return target.kind === 'hero' ? target.side === side : state[side].board.some(unit => unit.uid === target.uid);
}
/** 有界搜索优先找出斩杀序列，目标和嘲讽约束全部复用规则引擎。 */
export function findLethal(state: BattleState, visible?: {
  /** 参谋复用搜索，但只有确定的、来自可见信息的动作可以继续扩展。 */
  candidates: (state: BattleState) => PlayerAction[];
  next: (state: BattleState, action: PlayerAction) => BattleState | undefined;
}): PlayerAction[] | undefined {
  const side = state.activeSide;
  // 每次动作后重新评估；限制单步搜索规模，避免满场时遍历所有交换顺序。
  let budget = 160;
  const visited = new Set<string>();
  function search(current: BattleState, path: PlayerAction[]): PlayerAction[] | undefined {
    if (current.phase === 'ended') return current.winner === side ? path : undefined;
    if (--budget <= 0 || path.length >= 13) return;
    const key = JSON.stringify(current);
    if (visited.has(key)) return;
    visited.add(key);
    const actions = visible ? visible.candidates(current).map(action => ({ action })) : distinctActions(current).filter(action => offensive(current, action))
      .map(action => {
        // 技能可以绕过嘲讽，优先核实能直接结束战斗的分支。
        const foe = current[otherSide(side)];
        const priority = action.type === 'USE_HERO_POWER' && powerDamageBound(current) >= foe.hp + foe.armor;
        return { action, score: priority ? Infinity : score(current, action) };
      })
      .sort((a, b) => b.score - a.score);
    for (const { action } of actions) {
      const next = visible ? visible.next(current, action) : reduceBattle(current, action, () => 0).state;
      if (!next) continue;
      const result = search(next, [...path, action]);
      if (result) return result;
      if (budget <= 0) break;
    }
  }
  // 可见信息搜索还覆盖群体增益、光环及破盾连击，不能用纯直伤上界截断。
  if (visible) return search(state, []);
  // 无可用伤害或总伤害不足时跳过排列搜索；上界计入全部随从以涵盖解嘲讽。
  const own = state[side];
  const damageUpperBound = (canUsePower(state) ? powerDamageBound(state) : 0) +
    own.board.reduce((sum, unit) => sum + (unit.attacksRemaining > 0 && !unit.frozenTurns ? unit.attack : 0), 0) +
    own.hand.reduce((sum, card) => sum + (getEffectiveCardDef(card.defId, card.upgraded).onPlayEffects ?? []).reduce((total, effect) =>
      total + (effect.type === 'damage_equal_armor' && !effect.halfAoe ? own.armor + 4 + 1 :
        effect.type === 'spell_chain_random_hits' ? effect.maxHits * effect.damagePerHit :
        effect.type === 'damage' || effect.type === 'combo_damage' || effect.type === 'damage_random_enemy' ? effect.amount * (effect.type === 'damage' && effect.doubleIfFrozen ? 2 : 1) + (side === 'player' && state.relicIds.includes('relic_spell_damage_plus_1') ? 1 : 0) : 0), 0), 0);
  return damageUpperBound >= state[otherSide(side)].hp + state[otherSide(side)].armor ? search(state, []) : undefined;
}
function powerScore(state: BattleState) {
  const own = state[state.activeSide];
  const foes = state[otherSide(state.activeSide)].board;
  const missing = Math.min(2, own.maxHp - own.hp);
  if (state.activeSide === 'player') {
    switch (state.playerClassId ?? 'concurrency') {
      case 'ops': return foes.some(unit => unit.health <= 2 || unit.hasShield) ? 12 : 5;
      case 'resilience': return missing + (own.board.length ? 1 : 0);
      case 'concurrency': return own.heroPowerUsedThisBattle ? 2 : 5;
    }
  }
  const allies = own.board.length;
  const room = allies < MAX_BOARD_SIZE;
  const area = foes.reduce((sum, unit) => sum + (unit.hasShield ? 2 : unit.health === 1 ? 3 + unit.attack : 1), 0);
  switch (ENCOUNTERS_BY_ID[state.encounterId].heroPowerId) {
    case 'buff_allies': return allies * 4;
    case 'damage_split': return 2 + (foes.length ? area / foes.length : 0);
    case 'freeze_and_ping': return 4 + (foes.some(unit => !unit.frozenTurns) ? 3 : 0);
    case 'summon_taunt_heal': return (room ? 5 : 0) + missing + (state.enemyPhaseTwoTriggered ? 4 * allies : 0);
    case 'summon_phase': return state.enemyPhaseTwoTriggered ? (room ? 10 : 4) : 2;
    case 'abyss_adaptive':
      if (state.enemyAdaptiveMode === 'anti_swarm') return area + (room ? 3 : 0);
      if (state.enemyAdaptiveMode === 'anti_armor') return allies ? 9 : 5;
      if (state.enemyAdaptiveMode === 'anti_spell') return 4 + (foes.length ? 2 : 0);
      return foes.length ? 6 : 4;
    case 'summon_guard': return 5;
    case 'summon_pair': return Math.min(2, MAX_BOARD_SIZE - allies) * 3;
    case 'shield_heal': return missing + (own.board.some(unit => !unit.hasShield) ? 6 : 0);
    case 'freeze_area': return area + 2;
    default: return 2;
  }
}
export function score(state: BattleState, action: PlayerAction): number {
  const own = state[state.activeSide];
  const opposing = state[otherSide(state.activeSide)];
  if (action.type === 'END_TURN') return -100;
  if (action.type === 'USE_HERO_POWER') return powerScore(state);
  if (action.type === 'ATTACK') {
    const attacker = own.board.find(unit => unit.uid === action.attackerUid)!;
    const control = state.activeSide === 'player' && state.playerClassId === 'ops';
    if (action.target.kind === 'hero') return (control ? 8 : 3) + attacker.attack;
    const targetUid = action.target.uid;
    const target = opposing.board.find(unit => unit.uid === targetUid)!;
    const exchange = computeCombatPreview(state, action.attackerUid, action.target);
    const kills = exchange.targetKilled;
    const survives = !exchange.attackerKilled;
    const freesSlot = !survives && own.board.length === MAX_BOARD_SIZE && own.hand.some(card =>
      getCardCost(state, state.activeSide, card) <= own.energy && getEffectiveCardDef(card.defId, card.upgraded).type === 'unit');
    // 控制牌组的持续伤害主要来自存活随从。优先用技能和指令解场，避免对冻结目标送掉随从。
    if (control && !freesSlot && !attacker.summonedThisTurn) {
      if (!target.hasTaunt) return 1;
      if (!survives) return 2;
    }
    return (freesSlot ? 8 : 0) + (target.hasTaunt ? 12 : 0) + (kills ? 7 + target.attack : 0) + (survives ? 3 : -attacker.attack) + (target.hasShield ? Math.max(2, 7 - attacker.attack) : 0);
  }
  const card = own.hand.find(card => card.uid === action.cardUid)!;
  const def = getEffectiveCardDef(card.defId, card.upgraded);
  let value = def.type === 'unit' ? 5 + (def.attack ?? 0) + (def.health ?? 0) / 2 : 0;
  const targetUid = action.target?.kind === 'unit' ? action.target.uid : undefined;
  const target = [...own.board, ...opposing.board].find(unit => unit.uid === targetUid);
  const spellBonus = def.type === 'spell' && state.activeSide === 'player' && state.relicIds.includes('relic_spell_damage_plus_1') ? 1 : 0;
  const frozenBonus = target && target.frozenTurns > 0 && state.activeSide === 'player' && state.relicIds.includes('relic_class_ops') ? 1 : 0;
  const directDamage = (def.onPlayEffects ?? []).reduce((sum, effect) => {
    if (effect.type !== 'damage' && !(effect.type === 'combo_damage' && own.cardsPlayedThisTurn > 0)) return sum;
    return sum + effect.amount * (effect.type === 'damage' && effect.doubleIfFrozen && target && target.frozenTurns > 0 ? 2 : 1) + spellBonus + frozenBonus;
  }, 0);
  const cost = getCardCost(state, state.activeSide, card);
  const spells = own.spellsPlayedThisTurn ?? 0;
  const control = state.activeSide === 'player' && state.playerClassId === 'ops';
  const sentinel = own.board.some(u => u.passiveTrigger === 'on_enemy_frozen');
  const canPair = (matches: (candidate: typeof def) => boolean, discount = 0) => own.hand.some(other => {
    if (other.uid === card.uid || getCardCost(state, state.activeSide, other) > own.energy - cost + discount) return false;
    const candidate = CARDS_BY_ID[other.defId];
    if (candidate.type === 'unit' && own.board.length === MAX_BOARD_SIZE) return false;
    if (candidate.type === 'spell' && (candidate.targetSpec === 'ally_unit' && !own.board.length ||
      candidate.targetSpec === 'enemy_unit' && !opposing.board.length)) return false;
    return matches(candidate);
  });
  let damageScored = false;
  for (const effect of def.onPlayEffects ?? []) {
    switch (effect.type) {
      case 'sacrifice_ally': {
        if (!target || !own.deck.length) return -100;
        const death = CARDS_BY_ID[target.defId].onDeathEffects;
        const payoff = own.hand.some(c => CARDS_BY_ID[c.defId].costReductionPerAllyDiedThisTurn);
        // 能先攻击的随从优先完成交换，保留高血量和带盾的前排。
        value += (death ? 9 : 2) + (payoff ? 3 : 0) - target.health * 2 - target.attack -
          (target.hasShield ? 4 : 0) - (target.attacksRemaining ? 4 : 0);
        break;
      }
      case 'scale_self_by_allies': value += own.board.length * 2; break;
      case 'if_allies_at_least': if (own.board.length >= effect.count) value += 5; break;
      case 'reaper_entry_burst': value += (own.unitsDiedThisTurn ?? 0) * (2 + opposing.board.length); break;
      case 'if_shield_broken_this_turn':
        if (own.shieldBrokenThisTurn) value += 5 + 4 * opposing.board.length;
        break;
      case 'damage_equal_armor': {
        const armor = own.armor + (def.onPlayEffects ?? []).reduce((n, e) => n + (e.type === 'gain_armor' ? e.amount : 0), 0);
        if (effect.halfAoe) value += opposing.board.length * Math.floor(armor / 2);
        else {
          const amount = Math.max(effect.minDamage, armor) + spellBonus + frozenBonus;
          if (canPair(c => c.onPlayEffects?.some(e => e.type === 'gain_armor' || e.type === 'gain_armor_per_shield') ?? false)) return 0;
          value += target ? (!target.hasShield && amount >= target.health ? target.attack + 8 : 1) : amount + 2;
        }
        break;
      }
      case 'cryo_shatter_all': {
        if (!opposing.board.length) return -100;
        const frozen = opposing.board.filter(u => u.frozenTurns > 0);
        if (!frozen.length && canPair(c => c.onPlayEffects?.some(e => e.type === 'freeze_unit' || e.type === 'freeze_all_enemies') ?? false)) return 0;
        value += frozen.length * 10 + opposing.board.length * 2;
        break;
      }
      case 'discount_spells_this_turn':
        if (canPair(c => c.type === 'spell' && c.cost > 0, effect.amount)) return 35;
        if (spells && own.deck.length) value += 5;
        break;
      case 'spell_chain_random_hits':
        if (canPair(c => c.type === 'spell') && spells < effect.maxHits) return 1;
        value += Math.min(effect.maxHits, Math.max(effect.minHits, spells)) * effect.damagePerHit;
        break;
      case 'combo_damage':
        if (own.cardsPlayedThisTurn === 0) break;
        // 与基础伤害合并估算，识别连击刚好消灭目标的情况。
      case 'damage':
        if (damageScored) break;
        damageScored = true;
        if (!action.target || !isEnemyTarget(state, action.target)) return -100;
        if (control && action.target.kind === 'hero' && (directDamage >= 5 || opposing.hp <= 10)) value += 15;
        value += target ? (directDamage >= target.health && !target.hasShield ? 10 + target.attack : 2) : 3 + directDamage;
        break;
      case 'destroy_unit': value += target ? 8 + target.attack + target.health : -100; break;
      case 'damage_all_enemies': value += opposing.board.length ? opposing.board.reduce((sum, unit) => sum + (unit.hasShield ? 2 : Math.min(unit.health, effect.amount) + (unit.health <= effect.amount ? unit.attack + 3 : 0)), 0) : def.type === 'unit' ? 0 : -100; break;
      case 'combo_buff_unit':
        if (own.cardsPlayedThisTurn > 0) value += target ? 5 + target.attack : def.type === 'unit' ? 5 + effect.attack + effect.health : 0;
        break;
      case 'buff_unit': value += target ? 5 + target.attack + (target.attacksRemaining > 0 ? 4 : 0) : def.targetOptionalWhenEmpty ? 0 : -100; break;
      case 'buff_all_allies': value += own.board.length ? own.board.length * 5 : def.type === 'unit' ? 0 : -100; break;
      case 'combo_gain_energy': if (own.cardsPlayedThisTurn === 0) break;
      case 'gain_energy': value += effect.amount * 2; break;
      case 'give_shield_all_allies': value += own.board.filter(unit => !unit.hasShield).reduce((sum, unit) => sum + unit.attack + 3, 0); break;
      case 'give_shield': value += target && !target.hasShield ? target.attack + 3 : -30; break;
      case 'gain_armor': value += effect.amount * 0.8; break;
      case 'gain_armor_per_shield': value += Math.max(2, own.board.filter(unit => unit.hasShield).length * effect.amount); break;
      case 'damage_random_enemy': value += effect.amount * 1.5; break;
      case 'heal_hero': value += Math.min(own.maxHp - own.hp, effect.amount); break;
      case 'combo_draw': if (own.cardsPlayedThisTurn === 0) break;
      case 'draw':
        if (control) {
          // 预留常规抽牌，避免手牌充足时用尽牌库。带伤害或冻结的指令仍按场面收益判断。
          if (def.onPlayEffects?.length === 1 && (own.hand.length > 3 || own.deck.length < 4)) return -100;
          value += own.deck.length >= 3 && own.hand.length <= 5 ? 3 : -2;
        } else value += own.hand.length <= 6 && own.deck.length ? 5 : -30;
        break;
      case 'summon': value += own.board.length < 5 ? 5 * Math.min(effect.count, 5 - own.board.length) : -100; break;
      case 'freeze_unit':
        if (target && target.frozenTurns === 0) value += target.attack + 1 + (sentinel && directDamage < target.health ? 8 : 0);
        break;
      case 'freeze_all_enemies': value += opposing.board.length * 2; break;
      case 'bounce_unit': value += target && target.owner !== state.activeSide ? target.attack + target.health : -30; break;
      case 'on_kill_draw': case 'aura_ally_atk': break;
    }
  }
  if (def.shieldIfSolo && own.board.length === 0) value += 3;
  if (def.passiveTrigger) value += 6;
  if (control && def.type === 'unit') value += 3;
  value += def.cost - cost;
  return value;
}
/** 返回当前行动方的最佳合法动作，确定性同分保持原动作顺序。 */
export function chooseAiAction(state: BattleState): PlayerAction | undefined {
  if (state.phase !== 'playing') return;
  const lethal = findLethal(state);
  if (lethal) return lethal[0];
  let best: PlayerAction = { type: 'END_TURN' };
  let bestScore = 0;
  for (const action of distinctActions(state)) {
    if (action.type === 'END_TURN') continue;
    const value = score(state, action);
    if (value > bestScore) { best = action; bestScore = value; }
  }
  return best;
}
export function runAiTurn(input: BattleState, rng: () => number): { state: BattleState; actions: PlayerAction[]; events: GameEvent[] } {
  if (input.phase !== 'playing') return { state: input, actions: [], events: [] };
  if (input.activeSide !== 'enemy') throw new Error('Expected enemy turn');
  let state = input;
  const actions: PlayerAction[] = [];
  const events: GameEvent[] = [];
  const apply = (action: PlayerAction) => {
    const result = reduceBattle(state, action, rng);
    state = result.state;
    actions.push(action);
    events.push(...result.events);
  };
  // 每步只执行当前选择，随机伤害、抽牌与亡语结算后重新搜索，避免沿用失效的目标。
  for (let step = 0; step < 100 && state.phase === 'playing'; step++) {
    const action = chooseAiAction(state);
    if (!action || action.type === 'END_TURN') break;
    apply(action);
  }
  if (state.phase === 'playing') apply({ type: 'END_TURN' });
  return { state, actions, events };
}

export interface EnemyIntent {
  kind: 'aoe' | 'summon' | 'skill' | 'burst' | 'freeze' | 'phase2' | 'pressure';
  label: string; detail: string; danger: 'normal' | 'high';
}
/** 预警取当前场面。打出其他牌后重新判断，尤其要与实际转阶段的目标选择、满场规则一致。 */
export function phaseWarning(state: BattleState): string {
  const { enemy, player } = state;
  const slots = (unit: typeof player.board[number]) => `我方第 ${player.board.indexOf(unit) + 1} 位（${unit.attack} 攻）`;
  switch (ENCOUNTERS_BY_ID[state.encounterId].phaseTwoStyle) {
    case 'deadlock_chains': {
      const target = strongest(player.board.filter(u => !u.frozenTurns));
      return target
        ? `冻结${slots(target)}，敌方获得 3 护甲。尽量让该单位先攻击。`
        : '没有可冻结的单位，我方英雄将受到 2 点伤害，敌方获得 3 护甲。先确保能承受伤害。';
    }
    case 'partition_split': {
      if (enemy.board.length === MAX_BOARD_SIZE) return '敌方满场，全体敌方单位 +1/+1。先削减敌方场面。';
      const target = strongest(enemy.board);
      return target
        ? `敌方将复制第 ${enemy.board.indexOf(target) + 1} 位（${target.attack} 攻）。可先削弱该单位。`
        : '敌方空场，将召唤两个 2/2 嘲讽单位。留好群体伤害。';
    }
    case 'spike_flood':
      return (enemy.board.length < MAX_BOARD_SIZE ? '敌方召唤一个 3/2 突袭单位，' : '敌方满场，无法增援。') +
        '我方英雄受到 2 点伤害。先检查生命与护甲。';
    case 'abyss_adaptive': {
      const mode = selectAdaptiveMode(state);
      const target = strongest(player.board);
      if (mode === 'anti_swarm') return '我方全体单位受到 2 点伤害。' +
        (enemy.board.length < MAX_BOARD_SIZE ? '敌方尝试召唤一个 2/2 嘲讽单位。' : '') + '低生命单位先攻击。';
      if (mode === 'anti_armor') return (target?.hasShield ? `${slots(target)}失去护盾，` : '') +
        '我方英雄受到 3 点伤害。先保住英雄。';
      return (target ? `冻结${slots(target)}，` : '') + '敌方获得 5 护甲。留足后续伤害。';
    }
    default: return '敌方技能增强，请预留应对手段。';
  }
}
/** 仅依据已知手牌与状态推断下回合主威胁；不读取抽牌顺序，不消耗随机数。 */
export function getEnemyNextIntent(state: BattleState): EnemyIntent {
  const own = state.enemy, encounter = ENCOUNTERS_BY_ID[state.encounterId];
  const energy = Math.max(0, Math.min(10, own.maxEnergy + 1) - own.lockedEnergyNextTurn);
  const budget = `下回合预计可用 ${energy} 点算力。`;
  const threshold = state.enemyPhaseTwoHpThreshold ?? encounter.phaseTwoHpThreshold ?? 0;
  // 远离阈值时保留下回合意图。只检查可直接命中首领的合法单次动作，合并相同入场位置。
  const crosses = () => state.activeSide === 'player' && state.mulliganDone !== false &&
    distinctActions(state).some(action => {
      if (!('target' in action) || action.target?.kind !== 'hero' || action.target.side !== 'enemy') return false;
      return previewAction(state, action).events.some(e => e.type === 'BOSS_PHASE_SHIFT');
    });
  if (encounter.hasPhaseTwo && !state.enemyPhaseTwoTriggered && own.hp > 0 && (own.hp <= threshold + 6 || crosses())) {
    const damage = Math.max(0, own.hp - threshold) + own.armor;
    return { kind: 'phase2', label: `再打 ${damage} 点转阶段`, danger: 'high',
      detail: `按当前场面，生命降到 ${threshold} 或以下且存活时立即触发。${own.armor ? `已计入 ${own.armor} 护甲。` : ''}${phaseWarning(state)}${encounter.phaseTwoStyle === 'deadlock_chains' ? '技能冷却缩短至 1 回合。' : ''}` };
  }
  const cards = own.hand.filter(c => getCardCost(state, 'enemy', c) <= energy)
    .map(c => getEffectiveCardDef(c.defId, c.upgraded)).filter(c => c.type !== 'unit' || own.board.length < 5);
  if (state.player.board.length && cards.some(c => c.onPlayEffects?.some(e => e.type === 'damage_all_enemies')))
    return { kind: 'aoe', label: '全场冲击', detail: `${budget}手牌存在可施放的全体伤害，分散投入并保留护盾。`, danger: 'high' };
  if (state.player.board.length && cards.some(c => c.onPlayEffects?.some(e => ['freeze_unit', 'freeze_all_enemies', 'freeze_random_enemy'].includes(e.type))))
    return { kind: 'freeze', label: '冻结封锁', detail: `${budget}手牌可冻结场上目标，下一轮攻击可能被阻断。`, danger: 'high' };
  const burst = cards.reduce((max, c) => Math.max(max, (c.onPlayEffects ?? []).reduce((n, e) => n + (e.type === 'damage' || e.type === 'damage_random_enemy' ? e.amount : 0), 0)), 0);
  const attackers = own.board.filter(u => u.frozenTurns === 0).reduce((n, u) => n + u.attack, 0);
  if (burst >= 4 || attackers + burst >= state.player.hp + state.player.armor)
    return { kind: 'burst', label: '爆发威胁', detail: `${budget}场面攻击 ${attackers}，单张指令最高伤害 ${burst}；应优先控制威胁。`, danger: 'high' };
  // 冷却在下次所属回合开始减一；当前为零或一都将就绪。
  const skillReady = own.heroPowerCooldownLeft <= 1 && energy >= own.heroPowerCost;
  if (skillReady && enemyPowerHasEffect(state))
    return { kind: 'skill', label: '技能就绪', detail: `${budget}敌方技能下回合冷却结束，可消耗 ${own.heroPowerCost} 点算力发动。`, danger: encounter.heroPowerId === 'freeze_and_ping' || state.enemyPhaseTwoTriggered ? 'high' : 'normal' };
  if (own.board.length < 5 && cards.some(c => c.type === 'unit' || c.onPlayEffects?.some(e => e.type === 'summon')))
    return { kind: 'summon', label: '召唤压境', detail: `${budget}手牌可补充节点，预计扩大场面。`, danger: 'normal' };
  return { kind: 'pressure', label: '持续施压', detail: `${budget}当前可行动节点合计 ${attackers} 点攻击；预告随场面变化更新。`, danger: 'normal' };
}
