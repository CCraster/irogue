import { BOSS_VARIANTS_BY_ID, getDefaultLoadoutId } from './challenges';
import { ENCOUNTERS_BY_ID } from './encounters';
import { CARDS_BY_ID, getEffectiveCardDef } from './cards';
import { clampLoad, CLASS_LOAD_TRAIT_RULES, getPlayCardBaseLoadDelta, isFullLoad, isHighLoad, LOAD_HERO_POWER_DELTA, LOAD_HIGH_MAX, LOAD_HIGH_MIN, LOAD_MAX, LOAD_PLAY_CARD_DELTA } from './load';
import { canUsePower, enemyPowerHasEffect, enumerateActionBranches, isEventSourcingEligibleSpell, MAX_BOARD_SIZE, MAX_HAND_SIZE, computeCombatPreview, getCardCost, getCardOverdraftAmount, getHeroPowerCost, getLegalActions, getPlayCardImmediateLoadDelta, otherSide, previewAction, previewEndTurnLoadOutcome, reduceBattle, selectAdaptiveMode, strongest } from './reducer';
import { getClassCombatRules, getRulesVersion, hasSystemLoad } from './rules';
import type { BattleState, GameEvent, PlayerAction, Side, Target } from './types';

/** 只保留公开局面与牌库长度，禁止 AI 或参谋在搜索时读取未知抽牌顺序或对方手牌内容。 */
export function maskHiddenState(state: BattleState, perspective: Side = state.activeSide): BattleState {
  const hidden = (prefix: string, length: number) => Array.from({ length }, (_, i) =>
    ({ uid: `${prefix}-${i}`, defId: 'token_copy_2_2', costModifier: 100 }));
  const enemy = otherSide(perspective);
  return {
    ...state,
    [perspective]: { ...state[perspective], deck: hidden('unknown-own', state[perspective].deck.length) },
    [enemy]: { ...state[enemy], deck: hidden('unknown-foe', state[enemy].deck.length), hand: [] },
  };
}

/** 随从位置不影响当前评分，保留一个位置以减少等价搜索。 */
export function distinctActions(state: BattleState): PlayerAction[] {
  return getLegalActions(state).filter(action => action.type !== 'PLAY_CARD' || action.position === undefined || action.position === 0);
}
/** 估算技能本回合可贡献的伤害上界，实际目标、护甲和技能消耗由结算决定。 */
function powerDamageBound(state: BattleState) {
  if (state.activeSide === 'player') {
    const classId = state.playerClassId ?? 'concurrency';
    const loadoutId = state.playerLoadoutId ?? getDefaultLoadoutId(classId);
    if (loadoutId === 'ops_default') return getClassCombatRules(getRulesVersion(state)).opsHeroPowerDamage;
    if (loadoutId === 'ops_script') return 2;
    if (loadoutId === 'concurrency_recycle') return state.player.board.length > 0 ? 2 : 0;
    if (loadoutId === 'resilience_counter') return state.enemy.board.length > 0 ? 1 : 0;
    return 0;
  }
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
/** 判断当前己方直接结束回合是否确定击败对手（含回合末插件、满载护甲反伤与抽牌疲劳）。 */
export function isDeterministicEndTurnWin(state: BattleState): boolean {
  if (state.phase !== 'playing' || state.activeSide !== 'player') return false;
  const enemyFatiguePossible = state.enemy.deck.length === 0;
  const coilPossible = state.relicIds.includes('relic_armor_forge_coil') && (
    state.player.armor >= 4 ||
    (!!state.load && isFullLoad(state.load.value) && state.player.armor + state.load.pendingTransactions.length * 3 >= 4)
  );
  const counterMeltdownPossible = state.relicIds.includes('relic_loadout_counter') &&
    !state.loadoutState?.counterUsedThisTurn &&
    !!state.load && isFullLoad(state.load.value) &&
    (state.player.armor > 0 || state.load.pendingTransactions.length > 0);
  if (!enemyFatiguePossible && !coilPossible && !counterMeltdownPossible) return false;
  if (hasSystemLoad(state) && state.load) return !!previewEndTurnLoadOutcome(state)?.enemyDefeated;
  const preview = previewAction(state, { type: 'END_TURN' });
  return !preview.random && preview.state.winner === 'player';
}

export function isLethalCandidate(state: BattleState, action: PlayerAction): boolean {
  return offensive(state, action);
}

function offensive(state: BattleState, action: PlayerAction): boolean {
  if (action.type === 'ATTACK') return true;
  if (action.type === 'END_TURN') return isDeterministicEndTurnWin(state);
  const rv = getRulesVersion(state);
  const hasHeroArmorSlam = rv >= 2 && state.activeSide === 'player' &&
    state.player.hand.some(c => (getEffectiveCardDef(c.defId, c.upgraded, rv, c.labMod).onPlayEffects ?? []).some(e => e.type === 'damage_equal_armor' && !e.halfAoe));
  const resilienceCanTriggerCoil = state.activeSide === 'player' &&
    hasSystemLoad(state) && !!state.load && !state.load.classBonusUsed &&
    (state.playerClassId ?? 'concurrency') === 'resilience' &&
    state.relicIds.includes('relic_armor_forge_coil') &&
    state.player.armor < 4 &&
    state.player.armor + (CLASS_LOAD_TRAIT_RULES.resilience.armorGain ?? 1) >= 4;
  if (action.type === 'USE_HERO_POWER') {
    if (powerDamageBound(state) > 0 || state.enemyAdaptiveMode === 'anti_swarm' && state.activeSide === 'enemy') return true;
    const classId = state.playerClassId ?? 'concurrency';
    const loadoutId = state.playerLoadoutId ?? getDefaultLoadoutId(classId);
    // 脚本编排英雄技能为下一张指令减 2 费，手握指令时可解锁终结算力。
    if (state.activeSide === 'player' && loadoutId === 'ops_script' && state.player.hand.some(c => CARDS_BY_ID[c.defId].type === 'spell')) {
      return true;
    }
    // v2/v3 容灾手握护甲重炮时，英雄技能可直接叠甲提升斩杀伤害（同时可降载进入 6～9 高负载触发护甲）。
    if (hasHeroArmorSlam && classId === 'resilience') return true;
    // v3 反击壁垒零护甲起手时，英雄技能可直接叠甲（并降温创造再次推至满载的空间）以触发回合末熔断反伤斩杀。
    if (state.activeSide === 'player' && loadoutId === 'resilience_counter' && state.relicIds.includes('relic_loadout_counter') &&
      !state.loadoutState?.counterUsedThisTurn && state.player.armor === 0 && hasSystemLoad(state) && state.load) {
      return true;
    }
    // 负载 >= 8 时手打常规牌会直接触顶 10 而跳过 6～9 高负载区；先用技能降温可使后续出牌触发高载护甲或破盾直伤。
    if (state.activeSide === 'player' && hasSystemLoad(state) && state.load && !state.load.classBonusUsed &&
      state.load.value + LOAD_PLAY_CARD_DELTA >= LOAD_MAX &&
      (resilienceCanTriggerCoil || (classId === 'resilience' && state.player.shieldBrokenThisTurn))) {
      return true;
    }
    return false;
  }
  if (action.type !== 'PLAY_CARD') return false;
  const card = state[state.activeSide].hand.find(item => item.uid === action.cardUid)!;
  const classRules = getClassCombatRules(rv);
  const def = getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod);
  // v3 新配置插件直伤/满载反伤/回手联动前置动作纳入确定性斩杀搜索。
  if (rv >= 3 && state.activeSide === 'player') {
    // 1. 脚本编排：原始费用 >= 1 且当前实际费用为 0 的指令（含抽牌等非直伤牌）触发零开销编排器 2 点英雄直伤。
    if (
      def.type === 'spell' &&
      state.relicIds.includes('relic_loadout_script') &&
      !state.loadoutState?.scriptUsedThisTurn &&
      Math.max(def.cost, getEffectiveCardDef(card.defId, false, rv).cost) >= 1 &&
      getCardCost(state, 'player', card) === 0
    ) {
      return true;
    }
    // 2. 回收调度：优雅停机阀尚未触发时，主动回手或牺牲友方可招突袭/直伤并为首个存活友方 +1 攻。
    const targetUnitUid = action.target?.kind === 'unit' ? action.target.uid : undefined;
    if (
      state.relicIds.includes('relic_loadout_recycle') &&
      !state.loadoutState?.recycleUsedThisTurn &&
      targetUnitUid &&
      state.player.board.some(u => u.uid === targetUnitUid) &&
      def.onPlayEffects?.some(e => e.type === 'bounce_unit' || e.type === 'sacrifice_ally')
    ) {
      return true;
    }
    // 3. 反击壁垒：通过手打牌推进负载至满载（含零护甲起手经尚未触发的容灾高负载特性/技能获甲路径）触发回合末熔断护甲反伤 1 点直伤。
    if (
      state.relicIds.includes('relic_loadout_counter') &&
      !state.loadoutState?.counterUsedThisTurn &&
      hasSystemLoad(state) &&
      state.load
    ) {
      const baseDelta = getPlayCardImmediateLoadDelta(state, card);
      const projected = clampLoad(state.load.value + baseDelta);
      const grantsArmor = !!def.onPlayEffects?.some(e => e.type === 'gain_armor' || e.type === 'gain_armor_per_shield' || e.type === 'tcc_transaction');
      const resilienceTraitArmorReady = (state.playerClassId ?? 'concurrency') === 'resilience' && !state.load.classBonusUsed;
      const canHaveArmor = state.player.armor > 0 || grantsArmor || state.load.pendingTransactions.length > 0 || resilienceTraitArmorReady ||
        (canUsePower(state) && (state.playerLoadoutId === 'resilience_counter' || (state.playerClassId ?? 'concurrency') === 'resilience'));
      const readyFsmDropsToHigh = isFullLoad(projected) && state.player.board.some(u => u.health > 0 && u.fsmState === 'ready');
      if (canHaveArmor && ((baseDelta > 0 && state.load.value < LOAD_MAX) || (isFullLoad(state.load.value) && (grantsArmor || (resilienceTraitArmorReady && readyFsmDropsToHigh))))) {
        return true;
      }
    }
  }
  // v2 运维第 1/3 张指令回能且第 3 张对敌方英雄造成直伤；事件溯源与流水线宏引擎在第 3 张指令也会触发重放或回能，须纳入斩杀搜索前置动作。
  if (
    rv >= 2 &&
    state.activeSide === 'player' &&
    def.type === 'spell' &&
    (state.player.spellsPlayedThisTurn ?? 0) < 3 && (
      (state.relicIds.includes('relic_class_ops') && classRules.opsThirdSpellHeroDamage > 0) ||
      (state.relicIds.includes('relic_event_sourcing') && !!state.coreRelic && !state.coreRelic.eventSourcingUsedThisTurn) ||
      state.relicIds.includes('relic_script_macro_engine')
    )
  ) {
    return true;
  }
  // v2 并发流第 2 张牌使存活友方节点获得 +1 攻并回能；除单随从直触外，若回收/退场牌能把存活节点削减至仅剩可攻击节点，同样构成确定性斩杀前置（实际随机性由 previewAction 判定）。
  if (
    rv >= 2 &&
    state.activeSide === 'player' &&
    state.relicIds.includes('relic_class_concurrency') &&
    state.player.cardsPlayedThisTurn < 2
  ) {
    if (
      state.player.board.length === 1 &&
      state.player.board[0].attacksRemaining > 0 &&
      !state.player.board[0].frozenTurns &&
      def.type === 'spell' &&
      !def.onPlayEffects?.some(e => e.type === 'summon')
    ) {
      return true;
    }
    if (
      action.target?.kind === 'unit' &&
      def.onPlayEffects?.some(e => e.type === 'sacrifice_ally' || e.type === 'bounce_unit')
    ) {
      const targetUid = action.target.uid;
      const isAllyTarget = state.player.board.some(u => u.uid === targetUid);
      const otherReadyAlly = state.player.board.some(u => u.uid !== targetUid && u.attacksRemaining > 0 && !u.frozenTurns);
      if (isAllyTarget && otherReadyAlly) return true;
    }
  }
  // v2 手握可直击英雄的护甲重炮时，所有叠甲、补盾或可把容灾推进高负载叠甲的动作均纳入斩杀搜索前置。
  if (hasHeroArmorSlam) {
    if (def.onPlayEffects?.some(e =>
      e.type === 'gain_armor' || e.type === 'gain_armor_per_shield' ||
      e.type === 'tcc_transaction' || e.type === 'give_shield' || e.type === 'give_shield_all_allies',
    )) {
      return true;
    }
    if (hasSystemLoad(state) && state.load && !state.load.classBonusUsed && (state.playerClassId ?? 'concurrency') === 'resilience') {
      const baseDelta = getPlayCardImmediateLoadDelta(state, card);
      const projected = clampLoad(state.load.value + baseDelta);
      if (projected >= LOAD_HIGH_MIN && projected <= LOAD_HIGH_MAX) return true;
    }
  }
  // v2 中直接提供回能或减费的牌可为后续终结牌或英雄技能解锁算力，纳入斩杀前置。
  if (
    rv >= 2 &&
    state.activeSide === 'player' &&
    def.onPlayEffects?.some(e => e.type === 'gain_energy' || e.type === 'combo_gain_energy' || e.type === 'discount_spells_this_turn')
  ) {
    return true;
  }
  // v2 中可立即提升可攻击友方节点攻击力的增益/光环/CAS 牌纳入斩杀搜索前置动作；无敌方嘲讽时对同质单体增益仅保留代表目标，避免无谓排列爆炸。
  if (
    rv >= 2 &&
    state.activeSide === 'player' &&
    ((def.aura?.allyAtkBonus ?? 0) > 0 ||
      def.onPlayEffects?.some(e =>
        (e.type === 'buff_unit' && e.attack > 0) ||
        (e.type === 'buff_all_allies' && e.attack > 0) ||
        (e.type === 'combo_buff_unit' && e.attack > 0) ||
        e.type === 'cas_verify',
      ))
  ) {
    const readyAllies = state.player.board.filter(u => u.attacksRemaining > 0 && !u.frozenTurns);
    if (readyAllies.length > 0) {
      if (!action.target) return true;
      if (action.target.kind === 'unit') {
        const targetUid = action.target.uid;
        const targetUnit = readyAllies.find(u => u.uid === targetUid);
        if (targetUnit) {
          const enemyHasTaunt = state.enemy.board.some(u => u.hasTaunt);
          if (enemyHasTaunt) return true;
          const isCas = !!def.onPlayEffects?.some(e => e.type === 'cas_verify');
          const primary = (isCas ? readyAllies.find(u => u.attack === u.baseAttack) : undefined) ?? readyAllies[0];
          const hasOcc = state.relicIds.includes('relic_occ_amplifier') && !!state.coreRelic && !state.coreRelic.occUsedThisTurn;
          const occTarget = hasOcc ? readyAllies.find(u => (state.coreRelic!.occBuffSourcesByUnit[u.uid]?.length ?? 0) > 0) : undefined;
          if (targetUnit.uid === primary.uid || (occTarget && targetUnit.uid === occTarget.uid)) return true;
        }
      }
    }
  }
  if (state.activeSide === 'player' && state.relicIds.includes('relic_armor_forge_coil')) {
    if (def.onPlayEffects?.some(e => e.type === 'tcc_transaction' || e.type === 'gain_armor' || e.type === 'gain_armor_per_shield')) {
      return true;
    }
    if (hasSystemLoad(state) && state.load) {
      const baseDelta = getPlayCardImmediateLoadDelta(state, card);
      const projected = clampLoad(state.load.value + baseDelta);
      const readyFsmDropsToHigh = isFullLoad(projected) && state.player.board.some(u => u.health > 0 && u.fsmState === 'ready');
      const cardReducesLoad = !!def.onPlayEffects?.some(e => e.type === 'cas_verify' || (e.type === 'idempotent_mark' && !!e.loadReduction) || (e.type === 'change_load' && e.delta < 0));
      // 允许容灾流通过打牌推进或维持在 6～9 高负载区以触发高载护甲（跨越回合末护甲阈值伤害插件门槛），
      // 或推进负载至满载触发待确认事务取消叠甲。
      if (resilienceCanTriggerCoil && (projected <= LOAD_HIGH_MAX || readyFsmDropsToHigh || cardReducesLoad)) {
        return true;
      }
      if (baseDelta > 0 && state.player.armor < 4 && state.load.pendingTransactions.length > 0 && state.load.value < LOAD_MAX) {
        return true;
      }
    }
  }
  if (state.activeSide === 'player' && hasSystemLoad(state) && state.load && !state.load.classBonusUsed) {
    const classId = state.playerClassId ?? 'concurrency';
    const baseDelta = getPlayCardImmediateLoadDelta(state, card);
    const projected = clampLoad(state.load.value + baseDelta);
    const readyFsmDropsToHigh = isFullLoad(projected) && state.player.board.some(u => u.health > 0 && u.fsmState === 'ready');
    const cardReducesLoad = !!def.onPlayEffects?.some(e => e.type === 'cas_verify' || (e.type === 'idempotent_mark' && !!e.loadReduction) || (e.type === 'change_load' && e.delta < 0));
    const advancingToHigh = baseDelta > 0 && state.load.value < LOAD_HIGH_MIN;
    if (isHighLoad(projected) || readyFsmDropsToHigh || cardReducesLoad || advancingToHigh) {
      if (classId === 'ops' && (state.enemy.board.some(u => u.frozenTurns > 0) || def.onPlayEffects?.some(e => e.type === 'freeze_unit' || e.type === 'freeze_all_enemies' || e.type === 'freeze_highest_enemy' || e.type === 'cryo_shatter_all'))) return true;
      if (classId === 'resilience' && state.player.shieldBrokenThisTurn) return true;
    }
  }
  if (!def.onPlayEffects?.some(effect => effect.type === 'damage' || effect.type === 'destroy_unit' || effect.type === 'damage_all_enemies' || effect.type === 'combo_damage' || effect.type === 'damage_random_enemy' ||
    effect.type === 'damage_equal_armor' || effect.type === 'spell_chain_random_hits' && !state[otherSide(state.activeSide)].board.length)) return false;
  if (!action.target) return def.targetSpec === 'none';
  return isEnemyTarget(state, action.target);
}
function isEnemyTarget(state: BattleState, target: Target) {
  const side = otherSide(state.activeSide);
  return target.kind === 'hero' ? target.side === side : state[side].board.some(unit => unit.uid === target.uid);
}
/** 有界搜索优先找出斩杀序列，目标、嘲讽与随机确定性全部复用规则引擎，禁止跨回合搜索或偷看牌库。 */
export function findLethal(input: BattleState, visible?: {
  /** 参谋复用搜索，但只有确定的、来自可见信息的动作可以继续扩展。 */
  candidates: (state: BattleState) => PlayerAction[];
  next: (state: BattleState, action: PlayerAction) => BattleState | undefined;
}): PlayerAction[] | undefined {
  const state = visible ? input : maskHiddenState(input);
  const side = state.activeSide;
  // 每次动作后重新评估；限制单步搜索规模，避免满场时遍历所有交换顺序。
  let budget = 160;
  const visited = new Set<string>();
  function search(current: BattleState, path: PlayerAction[]): PlayerAction[] | undefined {
    if (current.phase === 'ended') return current.winner === side ? path : undefined;
    // 一旦行动方切换到对手，本回合确定性斩杀未成立，严禁替对手代走或跨回合继续搜索。
    if (current.activeSide !== side) return undefined;
    if (side === 'player' && isDeterministicEndTurnWin(current)) return [...path, { type: 'END_TURN' }];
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
      let next: BattleState | undefined;
      if (visible) {
        next = visible.next(current, action);
      } else {
        const preview = previewAction(current, action);
        if (!preview.random) next = preview.state;
      }
      if (!next) continue;
      const result = search(next, [...path, action]);
      if (result) return result;
      if (budget <= 0) break;
    }
  }
  // 可见信息搜索还覆盖群体增益、光环及破盾连击，不能用纯直伤上界截断。
  if (visible) return search(state, []);
  if (side === 'player' && isDeterministicEndTurnWin(state)) return [{ type: 'END_TURN' }];
  // 无可用伤害或总伤害不足时跳过排列搜索；上界计入全部随从、职业负载直伤、回合末插件与敌方疲劳。
  const own = state[side];
  const rv = getRulesVersion(state);
  const classRules = getClassCombatRules(rv);
  const classLoadDirectBound = side === 'player' && hasSystemLoad(state) && state.load && !state.load.classBonusUsed
    ? (state.playerClassId === 'ops' ? 2 : state.playerClassId === 'resilience' ? 1 : 0) : 0;
  const foeSide = state[otherSide(side)];
  const endTurnFatigueBound = side === 'player' && foeSide.deck.length === 0 ? foeSide.fatigueCount + 1 : 0;
  const endTurnRelicBound = side === 'player'
    ? (state.relicIds.includes('relic_armor_forge_coil') ? 3 : 0) +
      (rv >= 3 && state.relicIds.includes('relic_loadout_counter') && !state.loadoutState?.counterUsedThisTurn ? 1 : 0)
    : 0;
  const loadoutRelicBound = rv >= 3 && side === 'player'
    ? (state.relicIds.includes('relic_loadout_script') && !state.loadoutState?.scriptUsedThisTurn && own.hand.some(c => CARDS_BY_ID[c.defId].type === 'spell') ? 2 : 0) +
      (state.relicIds.includes('relic_loadout_recycle') && !state.loadoutState?.recycleUsedThisTurn ? 3 : 0)
    : 0;
  // 伤害上界覆盖全部手牌（不做可能低估连携回能的算力过滤），同时确保 v0/v1 严格沿用 Phase 1 上界语义。
  const handSpellCount = own.hand.filter(card => CARDS_BY_ID[card.defId].type === 'spell').length;
  const readyAttackerCount = own.board.filter(unit => unit.attacksRemaining > 0 && !unit.frozenTurns).length;
  const hasOccBonus = rv >= 2 && side === 'player' && state.relicIds.includes('relic_occ_amplifier') && !!state.coreRelic && !state.coreRelic.occUsedThisTurn;
  const handArmorGainBound = rv >= 2 ? own.hand.reduce((sum, card) => {
    const def = getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod);
    return sum + (def.onPlayEffects ?? []).reduce((acc, e) => acc + (e.type === 'gain_armor' ? e.amount : e.type === 'gain_armor_per_shield' ? e.amount * (own.board.length + 1) : 0), 0);
  }, 0) : 0;
  const spellBuffDamage = (def: ReturnType<typeof getEffectiveCardDef>) =>
    ((def.aura?.allyAtkBonus ?? 0) > 0 ? (def.aura!.allyAtkBonus! * readyAttackerCount) : 0) +
    (def.onPlayEffects ?? []).reduce((total, effect) => {
      if (effect.type === 'buff_unit' && effect.attack > 0 && readyAttackerCount > 0) return total + effect.attack;
      if (effect.type === 'buff_all_allies' && effect.attack > 0) return total + effect.attack * readyAttackerCount;
      if (effect.type === 'combo_buff_unit' && effect.attack > 0 && readyAttackerCount > 0) return total + effect.attack;
      if (effect.type === 'cas_verify' && readyAttackerCount > 0) return total + Math.max(effect.successAtk, effect.failAtk);
      return total;
    }, 0);
  const spellPotentialDamage = (def: ReturnType<typeof getEffectiveCardDef>, includeBuffs = false) =>
    (def.onPlayEffects ?? []).reduce((total, effect) => {
      if (effect.type === 'damage_equal_armor' && !effect.halfAoe) return total + own.armor + handArmorGainBound + 4 + 1;
      if (effect.type === 'spell_chain_random_hits') return total + effect.maxHits * effect.damagePerHit;
      if (effect.type === 'damage' || effect.type === 'combo_damage' || effect.type === 'damage_random_enemy') {
        return total + effect.amount * (effect.type === 'damage' && effect.doubleIfFrozen ? 2 : 1) +
          (side === 'player' && state.relicIds.includes('relic_spell_damage_plus_1') ? 1 : 0);
      }
      return total;
    }, 0) + (includeBuffs ? spellBuffDamage(def) : 0);
  const occExtraBound = hasOccBonus
    ? own.hand.reduce((best, card) => Math.max(best, spellBuffDamage(getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod))), 0)
    : 0;
  const concurrencySecondCardBound = rv >= 2 &&
    side === 'player' &&
    state.relicIds.includes('relic_class_concurrency') &&
    own.cardsPlayedThisTurn < 2 &&
    own.cardsPlayedThisTurn + own.hand.length >= 2 &&
    readyAttackerCount > 0
    ? 1
    : 0;
  const opsThirdSpellBound = side === 'player' &&
    state.relicIds.includes('relic_class_ops') &&
    classRules.opsThirdSpellHeroDamage > 0 &&
    (own.spellsPlayedThisTurn ?? 0) < 3 &&
    (own.spellsPlayedThisTurn ?? 0) + handSpellCount >= 3
    ? classRules.opsThirdSpellHeroDamage
    : 0;
  let eventSourcingBound = 0;
  if (
    rv >= 2 &&
    side === 'player' &&
    state.coreRelic &&
    !state.coreRelic.eventSourcingUsedThisTurn &&
    state.relicIds.includes('relic_event_sourcing') &&
    (own.spellsPlayedThisTurn ?? 0) < 3 &&
    (own.spellsPlayedThisTurn ?? 0) + handSpellCount >= 3
  ) {
    const rec = state.coreRelic.firstEligibleSpellThisTurn;
    if (rec) {
      eventSourcingBound = spellPotentialDamage(getEffectiveCardDef(rec.defId, rec.upgraded, rv), true);
    } else {
      for (const card of own.hand) {
        const def = getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod);
        if (isEventSourcingEligibleSpell(def)) {
          eventSourcingBound = Math.max(eventSourcingBound, spellPotentialDamage(def, true));
        }
      }
    }
  }
  // v0/v1 严格沿用 Phase 1 的 canUsePower(state) 技能可达性；新增回能推算仅在 v2 启用。
  const powerReachable = canUsePower(state) || (
    rv >= 2 &&
    side === 'player' &&
    !own.heroPowerUsedThisTurn && (
      state.relicIds.includes('relic_class_ops') ||
      state.relicIds.includes('relic_class_concurrency') ||
      state.relicIds.includes('relic_script_macro_engine') ||
      (rv >= 3 && state.relicIds.includes('relic_loadout_script') && !state.loadoutState?.scriptUsedThisTurn) ||
      (rv >= 3 && state.relicIds.includes('relic_loadout_recycle') && !state.loadoutState?.recycleUsedThisTurn) ||
      own.hand.some(card => (getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod).onPlayEffects ?? []).some(e => e.type === 'gain_energy' || e.type === 'combo_gain_energy'))
    )
  );
  const damageUpperBound = (powerReachable ? powerDamageBound(state) : 0) + classLoadDirectBound + concurrencySecondCardBound + opsThirdSpellBound + eventSourcingBound + occExtraBound + endTurnFatigueBound + endTurnRelicBound + loadoutRelicBound +
    own.board.reduce((sum, unit) => sum + (unit.attacksRemaining > 0 && !unit.frozenTurns ? unit.attack : 0), 0) +
    own.hand.reduce((sum, card) => sum + spellPotentialDamage(getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod), rv >= 2), 0);
  return damageUpperBound >= foeSide.hp + foeSide.armor ? search(state, []) : undefined;
}
export type ActionSurvivalStatus = 'wins' | 'proven_safe' | 'lethal_risk' | 'certain_death' | 'unproven';

export interface ActionSurvivalAssessment {
  status: ActionSurvivalStatus;
  /** 仅当全部枚举分支都在动作本身直接结束战斗并获胜时为 true；需再结束回合结算取胜时为 false。 */
  immediateWin: boolean;
  /** 是否存在已确认可生还的分支（含部分随机分支生还），用于在直接结束必死时优先争取生还。 */
  hasSurvivalChance: boolean;
  random: boolean;
  complete: boolean;
  truncated: boolean;
  /** 动作完成后无需再补救即可安全结束回合（或已确定获胜）。 */
  safeAfterAction: boolean;
}

export interface SurvivalSearchOptions {
  maxBranches?: number;
  maxDepth?: number;
  budget?: number;
}

type SurvivalSearchOutcome = 'proven_safe' | 'has_survival_chance' | 'proven_dead' | 'budget_exceeded';

function survivalActionPriority(state: BattleState, action: PlayerAction): number {
  if (action.type === 'USE_HERO_POWER') return 100;
  if (action.type === 'PLAY_CARD') {
    const card = state.player.hand.find(c => c.uid === action.cardUid);
    if (!card) return 0;
    const def = getEffectiveCardDef(card.defId, card.upgraded, getRulesVersion(state), card.labMod);
    const effects = def.onPlayEffects ?? [];
    let p = 20;
    if (effects.some(e => e.type === 'cas_verify' || (e.type === 'idempotent_mark' && !!e.loadReduction) || (e.type === 'change_load' && e.delta < 0) || (e.type === 'cryo_shatter_all' && !!e.loadReductionPerFrozen) || (e.type === 'damage_equal_armor' && !!e.onKillLoadDelta))) p += 60;
    if (effects.some(e => e.type === 'gain_armor' || e.type === 'gain_armor_per_shield' || e.type === 'heal_hero' || e.type === 'tcc_transaction')) p += 50;
    if (effects.some(e => e.type === 'give_shield' || e.type === 'give_shield_all_allies' || e.type === 'discount_spells_this_turn' || e.type === 'gain_energy')) p += 35;
    if (def.type === 'unit') p += 25 + (def.keywords.includes('shield') ? 15 : 0);
    return p - getCardCost(state, 'player', card);
  }
  return 10;
}

function survivalStateKey(state: BattleState): string {
  return JSON.stringify([
    state.player.hp,
    state.player.armor,
    state.player.energy,
    state.player.heroPowerUsedThisTurn,
    state.cheatDeathUsed,
    state.load?.value,
    state.load?.classBonusUsed,
    state.load?.idempotentActive,
    state.load?.pendingTransactions.length,
    state.coreRelic?.overloadSchedulerUsedThisTurn,
    state.coreRelic?.hotColdUsedThisTurn,
    state.coreRelic?.eventSourcingUsedThisTurn,
    state.coreRelic?.occUsedThisTurn,
    state.coreRelic?.reflectorLoadUsedThisTurn,
    state.player.hand.map(c => `${c.uid}:${c.tempCostDiscountThisTurn ?? 0}`),
    state.player.board.map(u => [u.defId, u.attack, u.health, u.hasShield, u.fsmState, u.attacksRemaining]),
    state.enemy.hp,
    state.enemy.armor,
    state.enemyPhaseTwoTriggered,
    state.enemy.board.map(u => [u.uid, u.health, u.hasShield, u.frozenTurns]),
  ]);
}

function hasUnknownCardInHand(state: BattleState): boolean {
  return state.player.hand.some(c => c.uid.startsWith('unknown-'));
}

/**
 * 有界多步生存搜索：严格区分确定保命、部分分支可生还、已证明全部路线死亡、信息或搜索预算受限。
 * 绝不将未知抽牌、深度受限或预算耗尽误判为 proven_dead。
 */
function searchSurvival(startState: BattleState, maxDepth = 4, budgetLimit = 64): SurvivalSearchOutcome {
  let budget = Math.max(1, budgetLimit);
  const visited = new Set<string>();

  function dfs(cur: BattleState, depth: number): SurvivalSearchOutcome {
    if (cur.phase === 'ended') return cur.winner === 'player' ? 'proven_safe' : 'proven_dead';
    if (cur.activeSide !== 'player') return 'budget_exceeded';
    if (isDeterministicEndTurnWin(cur)) return 'proven_safe';
    const curEnd = previewEndTurnLoadOutcome(cur);
    if (!curEnd || (!curEnd.lethal && !curEnd.possibleLethal && !curEnd.truncated)) return 'proven_safe';

    let sawSurvivalChance = !!(curEnd && !curEnd.lethal && curEnd.possibleLethal);
    // 手牌中已存在推演期间新抽到的未知占位牌（被满手烧毁的牌不在 hand 中），说明存在不可见的潜在求生操作。
    let sawIncomplete = !!(curEnd && curEnd.truncated) || hasUnknownCardInHand(cur);

    const acts = distinctActions(cur).filter(a => a.type !== 'END_TURN');
    if (!acts.length) {
      if (sawSurvivalChance) return 'has_survival_chance';
      if (sawIncomplete) return 'budget_exceeded';
      return 'proven_dead';
    }
    if (depth >= maxDepth) {
      return sawSurvivalChance ? 'has_survival_chance' : 'budget_exceeded';
    }

    acts.sort((a, b) => survivalActionPriority(cur, b) - survivalActionPriority(cur, a));
    for (const act of acts) {
      if (budget <= 0) {
        return sawSurvivalChance ? 'has_survival_chance' : 'budget_exceeded';
      }
      budget--;
      const res = previewAction(cur, act);
      if (res.random) {
        // 对嵌套随机续步做轻量枚举，区分全生还、部分生还、截断/未知抽牌与全灭，绝不直接视作确定死亡。
        const subEnum = enumerateActionBranches(cur, act, 16);
        let allSubSafe = subEnum.complete;
        let allSubDead = subEnum.complete;
        for (const b of subEnum.branches) {
          const post = b.state;
          if (post.phase === 'ended') {
            if (post.winner === 'player') { allSubDead = false; sawSurvivalChance = true; }
            else { allSubSafe = false; }
            continue;
          }
          if (isDeterministicEndTurnWin(post)) { allSubDead = false; sawSurvivalChance = true; continue; }
          const pe = previewEndTurnLoadOutcome(post);
          if (!pe || (!pe.lethal && !pe.possibleLethal && !pe.truncated)) {
            allSubDead = false;
            sawSurvivalChance = true;
            continue;
          }
          allSubSafe = false;
          if (!pe.lethal && pe.possibleLethal) {
            allSubDead = false;
            sawSurvivalChance = true;
          }
          if (pe.truncated || hasUnknownCardInHand(post) || distinctActions(post).some(a => a.type !== 'END_TURN')) {
            allSubDead = false;
            sawIncomplete = true;
          }
        }
        if (allSubSafe) return 'proven_safe';
        if (!allSubDead && subEnum.truncated) sawIncomplete = true;
        continue;
      }

      const key = survivalStateKey(res.state);
      if (visited.has(key)) continue;
      visited.add(key);

      const sub = dfs(res.state, depth + 1);
      if (sub === 'proven_safe') return 'proven_safe';
      if (sub === 'has_survival_chance') sawSurvivalChance = true;
      else if (sub === 'budget_exceeded') sawIncomplete = true;
    }

    if (sawSurvivalChance) return 'has_survival_chance';
    if (sawIncomplete) return 'budget_exceeded';
    return 'proven_dead';
  }

  return dfs(startState, 0);
}

/** 统一评估单个合法动作（含随机效果分支与多步续命）的本回合生存安全性，严禁偷看未知牌库或把未知抽牌判为必死。 */
export function assessActionSurvival(
  inputState: BattleState,
  action: PlayerAction,
  options: number | SurvivalSearchOptions = 48,
): ActionSurvivalAssessment {
  const state = inputState.player.deck.some(c => !c.uid.startsWith('unknown-'))
    ? maskHiddenState(inputState, 'player')
    : inputState;
  const maxBranches = typeof options === 'number' ? options : (options.maxBranches ?? 48);
  const maxDepth = typeof options === 'number' ? 4 : (options.maxDepth ?? 4);
  const budget = typeof options === 'number' ? 64 : (options.budget ?? 64);
  const quick = previewAction(state, action);
  const enumRes = quick.random
    ? enumerateActionBranches(state, action, maxBranches)
    : { branches: [{ state: quick.state, events: quick.events }], random: false, complete: true, truncated: false };

  type BranchResult = 'immediate_win' | 'end_turn_win' | 'safe_end' | 'recoverable' | 'partial_survival' | 'unknown' | 'proven_dead';
  const branchResults: BranchResult[] = enumRes.branches.map(branch => {
    const post = branch.state;
    if (post.phase === 'ended') return post.winner === 'player' ? 'immediate_win' : 'proven_dead';
    if (isDeterministicEndTurnWin(post)) return 'end_turn_win';
    // 未满载、生命充裕且无回合末敌伤插件与抽牌疲劳时，结束回合不可能产生熔断或转阶段致死。
    const postLoadVal = post.load?.value ?? 0;
    if (!isFullLoad(postLoadVal) && post.player.hp > 6 && post.player.deck.length > 0 && !post.relicIds.includes('relic_armor_forge_coil')) {
      return 'safe_end';
    }
    const postEnd = previewEndTurnLoadOutcome(post);
    if (!postEnd || (!postEnd.lethal && !postEnd.possibleLethal && !postEnd.truncated)) return 'safe_end';
    const search = searchSurvival(post, maxDepth, budget);
    if (search === 'proven_safe') return 'recoverable';
    if (search === 'has_survival_chance') return 'partial_survival';
    if (search === 'budget_exceeded') return 'unknown';
    return 'proven_dead';
  });

  const allWin = enumRes.complete && branchResults.every(r => r === 'immediate_win' || r === 'end_turn_win');
  const immediateWin = enumRes.complete && branchResults.every(r => r === 'immediate_win');
  const allProvenSafe = enumRes.complete && branchResults.every(r =>
    r === 'immediate_win' || r === 'end_turn_win' || r === 'safe_end' || r === 'recoverable');
  const allProvenDead = enumRes.complete && branchResults.every(r => r === 'proven_dead');
  const hasSurvivalChance = branchResults.some(r =>
    r === 'immediate_win' || r === 'end_turn_win' || r === 'safe_end' || r === 'recoverable' || r === 'partial_survival');
  const anyRiskOrDead = branchResults.some(r => r === 'proven_dead' || r === 'partial_survival');
  const safeAfterAction = enumRes.complete && branchResults.every(r =>
    r === 'immediate_win' || r === 'end_turn_win' || r === 'safe_end');

  const status: ActionSurvivalStatus = allWin
    ? 'wins'
    : allProvenSafe
      ? 'proven_safe'
      : allProvenDead
        ? 'certain_death'
        : anyRiskOrDead
          ? 'lethal_risk'
          : 'unproven';

  return {
    status,
    immediateWin,
    hasSurvivalChance,
    random: enumRes.random,
    complete: enumRes.complete,
    truncated: enumRes.truncated,
    safeAfterAction,
  };
}

/** 从动作结算后的真实状态出发，核查是否存在可实际降低满载或直接取胜的合法后续动作。 */
function hasLoadReliefInState(postState: BattleState): boolean {
  if (postState.phase !== 'playing' || postState.activeSide !== 'player' || !postState.load) return false;
  for (const act of distinctActions(postState)) {
    if (act.type === 'END_TURN') continue;
    const res = previewAction(postState, act);
    if (!res.random && (res.state.winner === 'player' || (res.state.load?.value ?? LOAD_MAX) < LOAD_MAX)) return true;
  }
  return false;
}
function powerScore(state: BattleState) {
  const own = state[state.activeSide];
  const foes = state[otherSide(state.activeSide)].board;
  const missing = Math.min(2, own.maxHp - own.hp);
  if (state.activeSide === 'player') {
    const rv = getRulesVersion(state);
    const classRules = getClassCombatRules(rv);
    const classId = state.playerClassId ?? 'concurrency';
    const loadoutId = state.playerLoadoutId ?? getDefaultLoadoutId(classId);
    let base = 0;
    if (loadoutId === 'concurrency_recycle') {
      const leftmost = own.board[0];
      if (!leftmost) return -100;
      const def = getEffectiveCardDef(leftmost.defId, leftmost.upgraded, rv, leftmost.labMod);
      const hasOnPlay = !!(def.onPlayEffects && def.onPlayEffects.length > 0);
      const canAttackNow = leftmost.attacksRemaining > 0 && leftmost.frozenTurns === 0;
      const damaged = leftmost.health < leftmost.maxHealth;
      const triggersRecycleRelic = state.relicIds.includes('relic_loadout_recycle') && !state.loadoutState?.recycleUsedThisTurn;
      const energyAfter = own.energy - getHeroPowerCost(state, 'player') + (triggersRecycleRelic ? 1 : 0);
      const replayedCost = Math.max(0, def.cost - 2);
      const canReplayNow = energyAfter >= replayedCost && own.hand.length < MAX_HAND_SIZE;
      const killsEnemy = foes.some(u => u.health <= 2 || u.hasShield);
      if (canAttackNow && leftmost.attack >= 2 && !killsEnemy) {
        // 先让最左侧可攻击节点出招再回收，避免平白损失当回合场攻。
        base = -10;
      } else {
        base = 4 + (killsEnemy ? 7 : 0) + (triggersRecycleRelic ? 10 : 0) + (hasOnPlay ? 5 : 0) + (damaged ? 3 : 0) + (canReplayNow ? 4 : -2) + (own.hand.length >= MAX_HAND_SIZE ? -6 : 0);
      }
    } else if (loadoutId === 'resilience_counter') {
      const top = strongest(foes);
      base = 3 + (top ? (top.hasShield ? 4 : top.health <= 1 ? 6 + top.attack : 2) : 0);
    } else if (loadoutId === 'ops_script') {
      const powerCost = getHeroPowerCost(state, 'player');
      const remEnergy = own.energy - powerCost;
      const spells = own.hand.filter(c => CARDS_BY_ID[c.defId].type === 'spell');
      const discountable = spells.filter(c => {
        const curCost = getCardCost(state, 'player', c);
        return curCost >= 1 && Math.max(0, curCost - 2) <= remEnergy;
      });
      const triggersZeroDraw = state.relicIds.includes('relic_loadout_script') &&
        !state.loadoutState?.scriptUsedThisTurn &&
        discountable.some(c => {
          const baseDef = getEffectiveCardDef(c.defId, false, rv);
          return baseDef.cost >= 1 && Math.max(0, getCardCost(state, 'player', c) - 2) === 0;
        });
      const killsEnemy = foes.some(u => u.health <= 2 || u.hasShield);
      base = (triggersZeroDraw ? 22 : discountable.length > 0 ? 14 : 4) + (killsEnemy ? 6 : 0);
    } else {
      switch (classId) {
        case 'ops': base = foes.some(unit => unit.health <= classRules.opsHeroPowerDamage || unit.hasShield) ? 12 : 5; break;
        case 'resilience': base = (classRules.resilienceHeroPowerArmor > 0 ? 2 : missing) + (own.board.length ? 1 : 0); break;
        case 'concurrency':
          base = own.board.length >= MAX_BOARD_SIZE ? (own.board.length ? 3 : 0) : (own.heroPowerUsedThisBattle ? 2 : 5);
          break;
      }
    }
    if (hasSystemLoad(state) && state.load) {
      if (isFullLoad(state.load.value) && clampLoad(state.load.value + LOAD_HERO_POWER_DELTA) < 10) base += 8;
      else if (state.load.value >= 8 && own.hand.some(c => getCardCost(state, 'player', c) <= own.energy - getHeroPowerCost(state, 'player'))) base += 2;
    }
    return base;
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
      getCardCost(state, state.activeSide, card) <= own.energy + getCardOverdraftAmount(state, state.activeSide, card) && getEffectiveCardDef(card.defId, card.upgraded, getRulesVersion(state), card.labMod).type === 'unit');
    // 控制牌组的持续伤害主要来自存活随从。优先用技能和指令解场，避免对冻结目标送掉随从。
    if (control && !freesSlot && !attacker.summonedThisTurn) {
      if (!target.hasTaunt) return 1;
      if (!survives) return 2;
    }
    return (freesSlot ? 8 : 0) + (target.hasTaunt ? 12 : 0) + (kills ? 7 + target.attack : 0) + (survives ? 3 : -attacker.attack) + (target.hasShield ? Math.max(2, 7 - attacker.attack) : 0);
  }
  const rv = getRulesVersion(state);
  const card = own.hand.find(card => card.uid === action.cardUid)!;
  const def = getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod);
  let value = def.type === 'unit' ? 5 + (def.attack ?? 0) + (def.health ?? 0) / 2 : 0;
  const targetUid = action.target?.kind === 'unit' ? action.target.uid : undefined;
  const target = [...own.board, ...opposing.board].find(unit => unit.uid === targetUid);
  const spellBonus = def.type === 'spell' && state.activeSide === 'player' && state.relicIds.includes('relic_spell_damage_plus_1') ? 1 : 0;
  const frozenBonus = target && target.frozenTurns > 0 && state.activeSide === 'player' && state.relicIds.includes('relic_class_ops')
    ? getClassCombatRules(rv).opsFrozenBonusDamage
    : 0;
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
        if (effect.halfAoe) value += opposing.board.length * (effect.roundUpHalf ? Math.ceil(armor / 2) : Math.floor(armor / 2));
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
      case 'heal_hero': value += state.activeSide === 'player' && state.challengeMode === 'zero_downtime' ? 0 : Math.min(own.maxHp - own.hp, effect.amount); break;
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
      case 'freeze_highest_enemy': {
        const top = strongest(opposing.board.filter(u => u.frozenTurns === 0));
        if (top) value += top.attack + 2 + (sentinel ? 6 : 0);
        break;
      }
      case 'change_load':
        if (state.activeSide === 'player' && state.load && effect.delta < 0 && state.load.value >= 8) value += 4;
        break;
      case 'high_load_taunt_hp':
        if (state.activeSide === 'player' && state.load && isHighLoad(clampLoad(state.load.value + getPlayCardImmediateLoadDelta(state, card)))) value += 4;
        break;
      case 'freeze_all_enemies': value += opposing.board.length * 2; break;
      case 'bounce_unit': value += target && target.owner !== state.activeSide ? target.attack + target.health : -30; break;
      case 'on_kill_draw': case 'on_kill_gain_energy': case 'aura_ally_atk': break;
      case 'idempotent_mark': {
        const dupCount = own.hand.filter(other => other.uid !== card.uid &&
          (state.load?.playedDefIds.includes(other.defId) || own.hand.some(o2 => o2.uid !== other.uid && o2.defId === other.defId))).length;
        value += 2 + dupCount * 3;
        if (effect.loadReduction && state.load && state.load.value >= 8) value += 3;
        break;
      }
      case 'tcc_transaction': {
        const projected = state.load ? clampLoad(state.load.value + getPlayCardBaseLoadDelta(state.load, def.id)) : 0;
        value += isFullLoad(projected) ? (own.hp <= 12 ? 5 : 3) : own.board.length * (effect.upgraded ? 5 : 4);
        break;
      }
      case 'cas_verify': {
        if (!target) return -100;
        if (target.attack === target.baseAttack) {
          value += 5 + target.attack + (target.attacksRemaining > 0 ? 4 : 0) + (!target.hasShield ? target.attack + 3 : 0) + (effect.successHp ?? 0) * 2;
        } else {
          const curLoad = state.load?.value ?? 0;
          value += 3 + (target.attacksRemaining > 0 ? 2 : 0) + (curLoad >= 8 ? 6 : 1);
        }
        break;
      }
    }
  }
  if (def.fsmEngine) value += 4;
  if (def.shieldIfSolo && own.board.length === 0) value += 3;
  if (def.passiveTrigger) value += 6;
  if (control && def.type === 'unit') value += 3;
  value += def.cost - cost;
  const overdraft = getCardOverdraftAmount(state, state.activeSide, card);
  if (overdraft > 0) value -= overdraft * 1.5;
  if (state.activeSide === 'player' && hasSystemLoad(state) && state.load) {
    const loadBefore = state.load.value;
    let loadAfter = clampLoad(loadBefore + getPlayCardImmediateLoadDelta(state, card));
    for (const effect of def.onPlayEffects ?? []) {
      if (effect.type === 'idempotent_mark' && effect.loadReduction) loadAfter = clampLoad(loadAfter - effect.loadReduction);
      if (effect.type === 'cas_verify' && target && target.attack !== target.baseAttack) loadAfter = clampLoad(loadAfter - effect.failLoadReduction);
      if (effect.type === 'change_load') loadAfter = clampLoad(loadAfter + effect.delta);
    }
    const readyFsmCount = own.board.filter(u => u.health > 0 && u.fsmState === 'ready').length;
    if (readyFsmCount > 0 && isFullLoad(loadAfter)) {
      loadAfter = clampLoad(loadAfter - 3);
      value += 6;
    } else if ((def.fsmEngine || own.board.some(u => u.health > 0 && u.fsmState === 'idle')) && isHighLoad(loadAfter)) {
      value += 3;
    }
    if (!state.load.classBonusUsed && isHighLoad(loadAfter)) {
      const classId = state.playerClassId ?? 'concurrency';
      const freezesEnemy = def.onPlayEffects?.some(e => e.type === 'freeze_unit' || e.type === 'freeze_all_enemies' || e.type === 'freeze_highest_enemy' || e.type === 'cryo_shatter_all');
      if (classId === 'concurrency') {
        value += 4;
      } else if (classId === 'resilience') {
        value += 4 + (own.shieldBrokenThisTurn ? 2 : 0);
      } else if (classId === 'ops' && (opposing.board.some(u => u.frozenTurns > 0) || freezesEnemy)) {
        value += 4;
        loadAfter = clampLoad(loadAfter - 2);
      }
    }
    if (isFullLoad(loadBefore) && !isFullLoad(loadAfter)) {
      value += 8;
    } else if (isFullLoad(loadAfter)) {
      const masked = maskHiddenState(state, 'player');
      const post = previewAction(masked, action);
      const hasRelief = !post.random && hasLoadReliefInState(post.state);
      value += hasRelief ? -2 : -6;
    }
  }
  return value;
}
/** 返回当前行动方的最佳合法动作，确定性同分保持原动作顺序，严格屏蔽未知牌库与对方手牌。 */
export function chooseAiAction(input: BattleState): PlayerAction | undefined {
  if (input.phase !== 'playing') return;
  const state = maskHiddenState(input);
  const lethal = findLethal(state);
  if (lethal) return lethal[0];
  if (state.activeSide === 'player' && isDeterministicEndTurnWin(state)) return { type: 'END_TURN' };
  const playerLoadMode = state.activeSide === 'player' && hasSystemLoad(state) && !!state.load;
  const endLoadNow = playerLoadMode ? previewEndTurnLoadOutcome(state) : null;
  const endTurnRiskyNow = !!(endLoadNow?.lethal || endLoadNow?.possibleLethal || endLoadNow?.truncated);
  const candidates = distinctActions(state).filter(action => action.type !== 'END_TURN');
  if (!playerLoadMode) {
    let best: PlayerAction = { type: 'END_TURN' };
    let bestScore = 0;
    for (const action of candidates) {
      const value = score(state, action);
      if (value > bestScore) { best = action; bestScore = value; }
    }
    return best;
  }
  let bestProvenSafe: { action: PlayerAction; value: number; safeAfter: boolean } | undefined;
  let bestSurvivalChance: { action: PlayerAction; value: number } | undefined;
  let bestUnproven: { action: PlayerAction; value: number } | undefined;
  let bestGamble: { action: PlayerAction; value: number } | undefined;
  const maxCardLoadDelta = 2 + (state.coreRelic?.firstCardExtraLoad ?? 0) +
    (state.relicIds.includes('relic_overload_scheduler') && !state.coreRelic?.overloadSchedulerUsedThisTurn ? 2 : 0);
  const needFullSurvivalAudit = endTurnRiskyNow || state.load!.value + maxCardLoadDelta >= LOAD_MAX || state.player.hp <= 6 || state.player.deck.length === 0 || state.relicIds.includes('relic_armor_forge_coil');
  for (const action of candidates) {
    let value = score(state, action);
    if (!needFullSurvivalAudit) {
      if (!bestProvenSafe || value > bestProvenSafe.value) bestProvenSafe = { action, value, safeAfter: true };
      continue;
    }
    const survival = assessActionSurvival(state, action);
    if (survival.status === 'wins') return action;
    if (survival.status === 'certain_death') continue;
    if (survival.status === 'proven_safe') {
      if (!bestProvenSafe || value > bestProvenSafe.value ||
        (value === bestProvenSafe.value && survival.safeAfterAction && !bestProvenSafe.safeAfter)) {
        bestProvenSafe = { action, value, safeAfter: survival.safeAfterAction };
      }
      continue;
    }
    if (survival.status === 'lethal_risk' && survival.hasSurvivalChance) {
      if (!bestSurvivalChance || value > bestSurvivalChance.value) bestSurvivalChance = { action, value };
      continue;
    }
    if (survival.status === 'unproven') {
      // 未穷举随机动作不得在高负载或结束致死局面下压过已确认安全的动作。
      if (state.load!.value >= 8) value -= 40;
      if (!bestUnproven || value > bestUnproven.value) bestUnproven = { action, value };
      continue;
    }
    // lethal_risk（无已确认生还分支）：仅在直接结束必死且无更优求生路线时兜底。
    if (!bestGamble || value > bestGamble.value) bestGamble = { action, value };
  }
  if (endTurnRiskyNow) {
    if (bestProvenSafe) return bestProvenSafe.action;
    if (endLoadNow?.lethal) {
      if (bestSurvivalChance) return bestSurvivalChance.action;
      if (bestUnproven) return bestUnproven.action;
      if (bestGamble) return bestGamble.action;
    }
    return { type: 'END_TURN' };
  }
  if (bestProvenSafe && bestProvenSafe.value > 0) {
    if (bestUnproven && bestUnproven.value > bestProvenSafe.value && state.load!.value < 8) return bestUnproven.action;
    return bestProvenSafe.action;
  }
  if (bestUnproven && bestUnproven.value > 0) return bestUnproven.action;
  return { type: 'END_TURN' };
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
  const variant = state.bossVariantId ? BOSS_VARIANTS_BY_ID[state.bossVariantId] : undefined;
  const variantNote = variant ? `（${variant.badge}：${variant.summary}）` : '';
  const slots = (unit: typeof player.board[number]) => `我方第 ${player.board.indexOf(unit) + 1} 位（${unit.attack} 攻）`;
  switch (ENCOUNTERS_BY_ID[state.encounterId].phaseTwoStyle) {
    case 'deadlock_chains': {
      const target = strongest(player.board.filter(u => !u.frozenTurns));
      return (target
        ? `冻结${slots(target)}，敌方获得 3 护甲。尽量让该单位先攻击。`
        : '没有可冻结的单位，我方英雄将受到 2 点伤害，敌方获得 3 护甲。先确保能承受伤害。') + variantNote;
    }
    case 'partition_split': {
      if (enemy.board.length === MAX_BOARD_SIZE) return '敌方满场，全体敌方单位 +1/+1。先削减敌方场面。' + variantNote;
      const target = strongest(enemy.board);
      return (target
        ? `敌方将复制第 ${enemy.board.indexOf(target) + 1} 位（${target.attack} 攻）。可先削弱该单位。`
        : '敌方空场，将召唤两个 2/2 嘲讽单位。留好群体伤害。') + variantNote;
    }
    case 'spike_flood':
      return (enemy.board.length < MAX_BOARD_SIZE ? '敌方召唤一个 3/2 突袭单位，' : '敌方满场，无法增援。') +
        '我方英雄受到 2 点伤害。先检查生命与护甲。' + variantNote;
    case 'abyss_adaptive': {
      const mode = selectAdaptiveMode(state);
      const target = strongest(player.board);
      if (mode === 'anti_swarm') return '我方全体单位受到 2 点伤害。' +
        (enemy.board.length < MAX_BOARD_SIZE ? '敌方尝试召唤一个 2/2 嘲讽单位。' : '') + '低生命单位先攻击。' + variantNote;
      if (mode === 'anti_armor') return (target?.hasShield ? `${slots(target)}失去护盾，` : '') +
        '我方英雄受到 3 点伤害。先保住英雄。' + variantNote;
      return (target ? `冻结${slots(target)}，` : '') + '敌方获得 5 护甲。留足后续伤害。' + variantNote;
    }
    default: return '敌方技能增强，请预留应对手段。' + variantNote;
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
