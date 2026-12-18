import { CAMPAIGNS, type CampaignId } from '../campaigns';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as cardRules from '../cards';
import { CARDS_BY_ID, CLASS_STARTER_DECK_IDS, COLLECTIBLE_CARD_IDS, getEffectiveCardDef } from '../cards';
import { chooseAiAction, runAiTurn } from '../ai';
import { ENCOUNTERS_BY_ID } from '../encounters';
import { getEventDef, getReleaseDrillTempChoices } from '../events';
import { applyLabDuplicate, applyLabExtremeOptimize, buildMarketInventory, buyMarketCard, buyMarketRelic, LAB_DUPLICATE_COST, leaveLab, leaveMarket } from '../economy';
import { createLegacyRewards, createLegacyRunMap } from '../legacy';
import { getRulesVersion } from '../rules';
import { RELICS } from '../relics';
import { createSeededRng } from '../random';
import { computeCombatPreview, createBattle, getCardCost, getHeroPowerCost, getLegalActions, reduceBattle } from '../reducer';
import { applyCampHeal, applyCampUpgrade, chooseMapNode, createNewRun, isRunState, loadRun, MIN_DECK_SIZE, RUN_STORAGE_KEY,
  pickRewardCardPack, pickRewardRelic, rerollRewardPacks, resolveBattleOutcome, resolveEventChoice,
  resolvePostBattleQuiz, skipReward, startCurrentBattle } from '../run';
import { isBattleState } from '../snapshot';
import type { CardDef, CardEffect, GameEvent, HeroClassId } from '../types';
import { addCard, addUnit, endTurn, fixture, nextOwnTurn, play } from './helpers';

const classes: HeroClassId[] = ['concurrency', 'resilience', 'ops'];
const firstReward = (seed = 7) => {
  const run = createNewRun(seed, { rulesVersion: 1 });
  return resolveBattleOutcome(chooseMapNode(run, run.map.startNodeId), 'player',
    { playerHp: 10, cardsPlayed: 4, turns: 9, encounteredCardIds: [] });
};
function pickSafeEventChoice(run: ReturnType<typeof createNewRun>): ReturnType<typeof createNewRun> {
  const node = run.map.nodes.find(n => n.id === run.currentNodeId)!;
  const def = getEventDef(node.eventId!, getRulesVersion(run));
  for (let i = 0; i < def.options.length; i++) {
    const opt = def.options[i];
    if (opt.effects.some(e => e.type === 'lose_hp' && e.amount >= run.playerHp)) continue;
    if (opt.effects.some(e => e.type === 'spend_budget' && (run.budget ?? 0) < e.amount)) continue;
    let selectedCardUid: string | undefined;
    let selectedTempDefId: string | undefined;
    let blocked = false;
    for (const e of opt.effects) {
      if (e.type === 'remove_chosen_card') {
        if (run.deck.length <= MIN_DECK_SIZE) { blocked = true; break; }
        selectedCardUid = run.deck.find(c => c.temporaryBattlesLeft === undefined)?.uid;
        if (!selectedCardUid) { blocked = true; break; }
      } else if (e.type === 'upgrade_chosen_card') {
        selectedCardUid = run.deck.find(c => !c.upgraded && c.temporaryBattlesLeft === undefined &&
          (e.filter !== 'unit' || CARDS_BY_ID[c.defId].type === 'unit'))?.uid;
        if (!selectedCardUid) { blocked = true; break; }
      } else if (e.type === 'add_timed_effect' && e.requiresTargetCard) {
        selectedCardUid = run.deck[0]?.uid;
        if (!selectedCardUid) { blocked = true; break; }
      } else if (e.type === 'choose_temp_upgraded_card') {
        selectedTempDefId = getReleaseDrillTempChoices(run, node.id)[0];
        if (!selectedTempDefId) { blocked = true; break; }
      }
    }
    if (!blocked && (opt.isOptimalDiagnosis || !opt.effects.some(e => e.type === 'lose_hp'))) {
      return resolveEventChoice(run, i, selectedCardUid, selectedTempDefId);
    }
  }
  return resolveEventChoice(run, 0);
}
afterEach(() => { vi.restoreAllMocks(); });

/** 预算以单个常见目标、两个友军和两个敌军为基准，条件收益按半次计入。
 * 它负责拦截数量级错误，真实强度另由串关仿真验证。 */
function effectBudget(effect: CardEffect): number {
  switch (effect.type) {
    case 'sacrifice_ally': return (effect.draw ?? 0) * 1.25 + (effect.gainEnergy ?? 0) * 0.7 - 0.9;
    case 'scale_self_by_allies': return (effect.atkPerAlly + effect.hpPerAlly) * 0.9 +
      (effect.summonDefId ? unitBudget(CARDS_BY_ID[effect.summonDefId]) * 0.5 : 0);
    case 'if_allies_at_least': return (effect.draw ?? 0) * 0.6 + (effect.gainEnergy ?? 0) * 0.35;
    case 'reaper_entry_burst': return (effect.aoePerDeath + effect.selfBuffPerDeath) * 0.9;
    case 'if_shield_broken_this_turn': return effect.damageAllEnemies * 0.45 + (effect.draw ?? 0) * 0.6;
    case 'damage_equal_armor': return effect.halfAoe ? 2 * 0.9 : Math.max(effect.minDamage, 3) * 0.55;
    case 'cryo_shatter_all': return effect.frozenDamage * 0.55 + effect.energyPerHit * 0.7 + 0.8;
    case 'discount_spells_this_turn': return effect.amount * 0.35 + (effect.drawIfSpellPlayed ?? 0) * 0.6;
    case 'spell_chain_random_hits': return effect.damagePerHit * 0.4 * (effect.minHits + 1);
    case 'damage': return effect.amount * 0.55 + (effect.doubleIfFrozen ? 0.5 : 0);
    case 'combo_damage': return effect.amount * 0.3;
    case 'damage_random_enemy': return effect.amount * 0.4;
    case 'damage_all_enemies': return effect.amount * 0.9;
    case 'heal_hero': return effect.amount * 0.25;
    case 'gain_armor': return effect.amount * 0.3;
    case 'gain_armor_per_shield': return Math.max(2, effect.amount * 2) * 0.3;
    case 'draw': return effect.amount * 1.25;
    case 'combo_draw': return effect.amount * 0.6;
    case 'gain_energy': return effect.amount * 0.7;
    case 'combo_gain_energy': return effect.amount * 0.35;
    case 'summon': return effect.count * unitBudget(CARDS_BY_ID[effect.defId]);
    case 'buff_unit': return (effect.attack + effect.health) * 0.45;
    case 'combo_buff_unit': return (effect.attack + effect.health) * 0.25;
    case 'buff_all_allies': return (effect.attack + effect.health) * 0.8 + (effect.grantRush ? 0.5 : 0);
    case 'give_shield': return 1;
    case 'give_shield_all_allies': return 2;
    case 'freeze_unit': return 0.8;
    case 'freeze_random_enemy': return 0.8;
    case 'freeze_highest_enemy': return 0.9;
    case 'freeze_all_enemies': return 1.5;
    case 'change_load': return effect.delta < 0 ? Math.abs(effect.delta) * 0.35 : 0;
    case 'high_load_taunt_hp': return 0.3 + effect.healthBonus * 0.35;
    case 'destroy_unit': return 3.5;
    case 'bounce_unit': return 1;
    case 'on_kill_gain_energy': return effect.amount * 0.35;
    case 'on_kill_draw': return effect.amount * 0.6;
    case 'aura_ally_atk': return effect.amount * 1.2;
    case 'idempotent_mark': return 0.6 + (effect.loadReduction ?? 0) * 0.3;
    case 'tcc_transaction': return effect.upgraded ? 2.6 : 1.8;
    case 'cas_verify': return Math.max(effect.successAtk * 0.45 + 1 + (effect.successHp ?? 0) * 0.45, effect.failAtk * 0.45 + effect.failLoadReduction * 0.35);
  }
}
function unitBudget(card: CardDef): number {
  return ((card.attack ?? 0) + (card.health ?? 0)) * 0.45 +
    (card.passiveTrigger ? 0.75 : 0) + (card.keywords.includes('shield') ? 0.9 : 0) + (card.keywords.includes('taunt') ? 0.3 : 0) +
    (card.keywords.includes('rush') ? 0.5 : 0) + (card.shieldIfSolo ? 0.45 : 0);
}
function budget(card: CardDef): number {
  return unitBudget(card) + (card.onPlayEffects ?? []).reduce((sum, effect) => sum + effectBudget(effect), 0) +
    (card.onDeathEffects ?? []).reduce((sum, effect) => sum + effectBudget(effect) * 0.7, 0) +
    (card.aura?.allyAtkBonus ?? 0) * 1.2 - (card.overload ?? 0) * 0.5;
}
/** 条件、目标、时机和功能相同的随从才可做严格数值支配比较。 */
function abilitySignature(card: CardDef): string {
  return JSON.stringify({ type: card.type, target: card.targetSpec, optional: !!card.targetOptionalWhenEmpty,
    keywords: [...card.keywords].sort(), play: card.onPlayEffects ?? [], death: card.onDeathEffects ?? [],
    passive: card.passiveTrigger, deathDiscount: card.costReductionPerAllyDiedThisTurn,
    aura: card.aura ?? null, solo: !!card.shieldIfSolo, scale: card.costReductionPerAllyUnit ?? 0, overload: card.overload ?? 0 });
}

describe('card cost and identity budget', () => {
  it('keeps all 76 collectible cards inside a bounded cost budget', () => {
    expect(COLLECTIBLE_CARD_IDS).toHaveLength(76);
    for (const id of COLLECTIBLE_CARD_IDS) {
      const card = CARDS_BY_ID[id];
      const ratio = budget(card) / (card.cost + 0.5);
      expect(ratio, `${id}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(0.4);
      expect(ratio, `${id}: ${ratio.toFixed(2)}`).toBeLessThanOrEqual(1.9);
      expect(getEffectiveCardDef(id, true).cost).toBeGreaterThanOrEqual(0);
    }
  });
  it('has no strictly superior stat line for units with identical abilities and equal cost', () => {
    const units = COLLECTIBLE_CARD_IDS.map(id => CARDS_BY_ID[id]).filter(card => card.type === 'unit');
    for (const a of units) for (const b of units) {
      if (a.id === b.id || a.cost > b.cost || abilitySignature(a) !== abilitySignature(b)) continue;
      const dominates = a.attack! >= b.attack! && a.health! >= b.health! &&
        (a.cost < b.cost || a.attack! > b.attack! || a.health! > b.health!);
      expect(dominates, `${a.id} dominates ${b.id}`).toBe(false);
    }
    expect(CARDS_BY_ID.unit_atomic_view_2_2_3.onPlayEffects).toEqual([{ type: 'combo_draw', amount: 1 }]);
    expect(CARDS_BY_ID.unit_onplay_draw_2_1.onPlayEffects).toEqual([{ type: 'draw', amount: 1 }]);
    expect(CARDS_BY_ID.unit_spi_hook_3_3_3).toMatchObject({ cost: 3, attack: 3, health: 2,
      onPlayEffects: [{ type: 'combo_gain_energy', amount: 1 }] });
    expect(CARDS_BY_ID.spell_reconcile_audit_4).toMatchObject({ cost: 5 });
  });
  it.each(classes)('gives %s eight exclusive cards and a starter-only relic', classId => {
    const ids = CLASS_STARTER_DECK_IDS[classId];
    const exclusive = ids.filter(id => classes.filter(cls => CLASS_STARTER_DECK_IDS[cls].includes(id)).length === 1);
    expect(ids).toHaveLength(12); expect(exclusive).toHaveLength(8);
    const openers = ids.map(id => CARDS_BY_ID[id]).filter(card => card.cost === 1 &&
      (card.type === 'unit' || card.targetSpec === 'none' || card.targetSpec === 'any_character' || card.targetSpec === 'enemy_character'));
    expect(openers.length).toBeGreaterThanOrEqual(3);
    const draws = ids.flatMap(id => [...(CARDS_BY_ID[id].onPlayEffects ?? []), ...(CARDS_BY_ID[id].onDeathEffects ?? [])])
      .reduce((sum, effect) => sum + (effect.type === 'draw' ? effect.amount : 0), 0);
    expect(draws).toBe({ concurrency: 2, resilience: 1, ops: 5 }[classId]);
    expect(ids.every(id => (CARDS_BY_ID[id].cost >= 1 || id === 'spell_pipeline_zero_0') && CARDS_BY_ID[id].cost <= 4)).toBe(true);
    expect(createNewRun(1, { classId }).relicIds).toEqual([`relic_class_${classId}`]);
    expect(RELICS.find(relic => relic.id === `relic_class_${classId}`)?.starterClass).toBe(classId);
  });
});

describe('armor, conditional effects and combat preview', () => {
  it('absorbs spell, attack, power and fatigue damage before losing health', () => {
    const state = fixture(); state.enemy.armor = 3;
    const cast = play(state, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' });
    expect(cast.state.enemy).toMatchObject({ armor: 1, hp: 16 });
    expect(cast.events).toContainEqual({ type: 'DAMAGE_DEALT', target: { kind: 'hero', side: 'enemy' }, amount: 2, source: 'spell_dmg_1_2', remainingHp: 16 });
    const attacker = addUnit(cast.state, 'unit_van_2_3');
    const hit = reduceBattle(cast.state, { type: 'ATTACK', attackerUid: attacker.uid, target: { kind: 'hero', side: 'enemy' } });
    expect(hit.state.enemy).toMatchObject({ armor: 0, hp: 15 });
    const power = fixture(); power.playerClassId = 'ops'; power.enemy.armor = 1;
    expect(reduceBattle(power, { type: 'USE_HERO_POWER' }).state.enemy).toMatchObject({ armor: 0, hp: 15 });
    const fatigue = fixture(); fatigue.activeSide = 'enemy'; fatigue.player.armor = 2; fatigue.player.deck = [];
    const exhausted = reduceBattle(fatigue, { type: 'END_TURN' });
    expect(exhausted.state.player).toMatchObject({ armor: 1, hp: 30, fatigueCount: 1 });
  });
  it('only invokes death protection after armor is exhausted and reports applied damage', () => {
    const state = fixture(['relic_cheat_death']); state.player.hp = 2; state.player.armor = 5; state.activeSide = 'enemy';
    const first = play(state, 'spell_dmg_1_2', { kind: 'hero', side: 'player' });
    expect(first.state.cheatDeathUsed).toBe(false); expect(first.state.player.armor).toBe(3);
    const lethal = play(first.state, 'spell_big_burst_6', { kind: 'hero', side: 'player' });
    expect(lethal.state.player).toMatchObject({ hp: 1, armor: 0 }); expect(lethal.state.cheatDeathUsed).toBe(true);
    expect(lethal.events.find(event => event.type === 'DAMAGE_DEALT')).toMatchObject({ amount: 4, remainingHp: 1 });
  });
  it('freezes after damage and doubles only when the target was already frozen', () => {
    const state = fixture(); const enemy = addUnit(state, 'unit_tank_6_4_8', 'enemy'); enemy.hasShield = false;
    const first = play(state, 'spell_freeze_dmg_2', { kind: 'unit', uid: enemy.uid });
    expect(first.state.enemy.board[0]).toMatchObject({ health: 6, frozenTurns: 1 });
    const second = play(first.state, 'spell_freeze_dmg_2', { kind: 'unit', uid: enemy.uid });
    expect(second.state.enemy.board[0].health).toBe(2);
  });
  it('requires an earlier card for combo draw and resets combo at the next own turn', () => {
    const first = play(fixture(), 'unit_atomic_view_2_2_3'); expect(first.state.player.hand).toHaveLength(0);
    const second = play(first.state, 'unit_atomic_view_2_2_3'); expect(second.state.player.hand).toHaveLength(1);
    expect(second.state.player.cardsPlayedThisTurn).toBe(2);
    expect(nextOwnTurn(second.state).player.cardsPlayedThisTurn).toBe(0);
    const state = fixture(); const a = play(state, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' });
    const b = play(a.state, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' });
    expect(b.state.enemy.hp).toBe(11);
  });
  it('stacks field discounts and solo shields using the field before entry', () => {
    const state = fixture(['relic_spell_discount']);
    const solo = play(state, 'unit_van_2_3'); expect(solo.state.player.board[0].hasShield).toBe(true);
    expect(play(solo.state, 'unit_van_2_3').state.player.board[1].hasShield).toBe(false);
    for (let i = 0; i < 4; i++) addUnit(state, 'unit_rush_1_1');
    const uid = addCard(state, 'unit_onplay_buff_all_6_4_5');
    expect(getCardCost(state, 'player', state.player.hand[0])).toBe(2);
    state.player.hand[0].costModifier = -4;
    expect(getCardCost(state, 'player', state.player.hand[0])).toBe(0);
    const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid: uid });
    expect(result.state.player.board.slice(0, 4).every(unit => unit.attack === 3 && unit.hasRush)).toBe(true);
  });
  it('gains armor at full health and guarantees at least two armor for shield synergy', () => {
    const state = fixture(); const ally = addUnit(state, 'unit_van_2_3');
    const result = play(state, 'spell_give_shield_heal_2', { kind: 'unit', uid: ally.uid });
    expect(result.state.player).toMatchObject({ hp: 30, armor: 2 });
    const extra = addUnit(result.state, 'unit_shield_2_2');
    expect(play(result.state, 'spell_give_shield_heal_2', { kind: 'unit', uid: extra.uid }).state.player.armor).toBe(6);
    expect(play(fixture(), 'unit_big_shield_7_5_7').state.player.armor).toBe(4);
  });
  it('resolves generic combo buffs and seeded random damage without mutating definitions', () => {
    const original = cardRules.getEffectiveCardDef;
    vi.spyOn(cardRules, 'getEffectiveCardDef').mockImplementation((id, upgraded) => {
      const card = original(id, upgraded);
      if (id === 'unit_van_2_3') card.onPlayEffects = [{ type: 'combo_buff_unit', attack: 2, health: 1 }, { type: 'damage_random_enemy', amount: 2 }];
      return card;
    });
    const state = fixture(); state.player.cardsPlayedThisTurn = 1;
    const cardUid = addCard(state, 'unit_van_2_3');
    const action = { type: 'PLAY_CARD' as const, cardUid };
    const result = reduceBattle(state, action, createSeededRng(8));
    expect(result).toEqual(reduceBattle(state, action, createSeededRng(8)));
    expect(result.state.player.board[0]).toMatchObject({ attack: 4, health: 4 });
    expect(result.state.enemy.hp).toBe(14);
    expect(CARDS_BY_ID.unit_van_2_3.onPlayEffects).toBeUndefined();
  });
  it('scores combo lethal damage using the complete effect sequence', () => {
    const state = fixture(); const enemy = addUnit(state, 'unit_van_2_3', 'enemy');
    const cardUid = addCard(state, 'spell_dmg_1_2');
    expect(chooseAiAction(state)).toMatchObject({ type: 'PLAY_CARD', cardUid, target: { kind: 'hero', side: 'enemy' } });
    state.player.cardsPlayedThisTurn = 1;
    expect(chooseAiAction(state)).toMatchObject({ type: 'PLAY_CARD', cardUid, target: { kind: 'unit', uid: enemy.uid } });
  });
  it('previews simultaneous shields, kills, armor and retaliation with no state mutation', () => {
    const state = fixture(); const attacker = addUnit(state, 'unit_shield_2_2');
    const enemy = addUnit(state, 'unit_rush_1_1', 'enemy'); const before = structuredClone(state);
    expect(computeCombatPreview(state, attacker.uid, { kind: 'unit', uid: enemy.uid })).toEqual({
      targetKilled: true, targetShieldBroken: false, attackerKilled: false, attackerShieldBroken: true,
      damageToTarget: 2, damageToAttacker: 0 });
    expect(state).toEqual(before);
    state.enemy.armor = 2;
    expect(computeCombatPreview(state, attacker.uid, { kind: 'hero', side: 'enemy' })).toMatchObject({ targetKilled: false, damageToTarget: 2 });
    enemy.hasShield = true; attacker.hasShield = false;
    expect(computeCombatPreview(state, attacker.uid, { kind: 'unit', uid: enemy.uid })).toMatchObject({ targetShieldBroken: true, attackerKilled: true });
  });
});

describe('starter relic lifecycle', () => {
  it('uses the free power once per battle, including when normal power discounts are present', () => {
    const state = fixture(['relic_class_concurrency', 'relic_hero_power_1']); state.player.energy = 0;
    expect(getHeroPowerCost(state, 'player')).toBe(0);
    const first = reduceBattle(state, { type: 'USE_HERO_POWER' });
    expect(first.state.player.energy).toBe(0);
    expect(first.events).toContainEqual({ type: 'RELIC_TRIGGERED', relicId: 'relic_class_concurrency' });
    const next = nextOwnTurn(first.state); expect(getHeroPowerCost(next, 'player')).toBe(1);
    const second = reduceBattle(next, { type: 'USE_HERO_POWER' });
    expect(second.events.filter(event => event.type === 'RELIC_TRIGGERED' && event.relicId === 'relic_class_concurrency')).toHaveLength(0);
    expect(getHeroPowerCost(createBattle(ENCOUNTERS_BY_ID.enc_1_script, { relicIds: ['relic_class_concurrency'] }).state, 'player')).toBe(0);
  });
  it('starts with one armor and awards one armor for only the first allied broken shield each turn', () => {
    const created = createBattle(ENCOUNTERS_BY_ID.enc_1_script, { relicIds: ['relic_class_resilience'] });
    expect(created.state.player.armor).toBe(1);
    expect(created.events).toContainEqual({ type: 'ARMOR_GAINED', side: 'player', amount: 1, totalArmor: 1 });
    const state = fixture(['relic_class_resilience']); state.activeSide = 'enemy';
    const a = addUnit(state, 'unit_shield_2_2', 'player'), b = addUnit(state, 'unit_shield_2_2', 'player');
    const first = play(state, 'spell_dmg_1_2', { kind: 'unit', uid: a.uid });
    const second = play(first.state, 'spell_dmg_1_2', { kind: 'unit', uid: b.uid });
    expect(second.state.player.armor).toBe(2);
    expect(second.events.some(event => event.type === 'RELIC_TRIGGERED')).toBe(false);
    const next = endTurn(second.state); const c = addUnit(next, 'unit_shield_2_2');
    const broken = play(next, 'spell_dmg_1_2', { kind: 'unit', uid: c.uid });
    expect(broken.state.player.armor).toBe(3);
  });
  it('grants energy only on the first spell and adds one damage to already frozen enemy units', () => {
    const state = fixture(['relic_class_ops']); const enemy = addUnit(state, 'unit_tank_6_4_8', 'enemy'); enemy.hasShield = false;
    const first = play(state, 'spell_freeze_dmg_2', { kind: 'unit', uid: enemy.uid });
    expect(first.state.player.hand).toHaveLength(0); expect(first.state.enemy.board[0].health).toBe(6);
    expect(first.state.player.energy).toBe(9);
    expect(first.events.slice(-2)).toMatchObject([{ type: 'RELIC_TRIGGERED', relicId: 'relic_class_ops' },
      { type: 'ENERGY_CHANGE', side: 'player', energy: 9 }]);
    const second = play(first.state, 'spell_freeze_dmg_2', { kind: 'unit', uid: enemy.uid });
    expect(second.state.enemy.board[0].health).toBe(1); expect(second.state.player.hand).toHaveLength(0);
    expect(second.state.player.energy).toBe(7);
    expect(second.events.filter(event => event.type === 'RELIC_TRIGGERED' && event.relicId === 'relic_class_ops')).toHaveLength(1);
    const powered = structuredClone(first.state); powered.playerClassId = 'ops'; powered.player.energy = 2;
    expect(reduceBattle(powered, { type: 'USE_HERO_POWER' }).state.enemy.board[0].health).toBe(3);
  });
  it('leaves an empty deck untouched on the first spell and stops on lethal draws', () => {
    const state = fixture(['relic_class_ops']); state.player.deck = []; state.player.hp = 1;
    const result = play(state, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' });
    expect(result.state.player).toMatchObject({ energy: 10, fatigueCount: 0, hp: 1 });
    const ended = play(state, 'spell_draw_2');
    expect(ended.state.winner).toBe('enemy');
    expect(ended.events.at(-1)?.type).toBe('BATTLE_ENDED');
    expect(ended.events.some(event => event.type === 'RELIC_TRIGGERED')).toBe(false);
  });
  it('keeps starter plugins out of rewards and event random pools, and accepts legacy omission', () => {
    for (let seed = 0; seed < 50; seed++) {
      expect(firstReward(seed).rewardOffer!.relicIds.every(id => !RELICS.find(relic => relic.id === id)!.starterClass)).toBe(true);
    }
    const legacy = createNewRun(7, { rulesVersion: 0 }); legacy.relicIds = []; delete legacy.classId;
    expect(isRunState(legacy)).toBe(true);
  });
});

describe('reward controls, quizzes and safe event removal', () => {
  it('rerolls unique packs once for free while preserving relic offers and source state', () => {
    const input = firstReward(); const before = structuredClone(input); const result = rerollRewardPacks(input);
    expect(result).toEqual(rerollRewardPacks(input)); expect(input).toEqual(before);
    expect(result.rewardOffer).toMatchObject({ rerollsRemaining: 0, rerollCount: 1, relicIds: input.rewardOffer!.relicIds });
    const previous = input.rewardOffer!.cardPacks.flatMap(pack => pack.cardIds);
    const ids = result.rewardOffer!.cardPacks.flatMap(pack => pack.cardIds);
    expect(ids.every(id => !previous.includes(id))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(result.rewardOffer!.cardPacks.every(pack => pack.cardIds.length >= 1 && pack.cardIds.length <= 2)).toBe(true);
    expect(isRunState(result)).toBe(true); expect(() => rerollRewardPacks(result)).toThrow();
    expect(() => rerollRewardPacks(pickRewardCardPack(input, 0))).toThrow();
  });
  it.each([false, true])('resolves quiz correct=%s once and persists after reward claims', correct => {
    const input = firstReward(); const before = structuredClone(input);
    const result = resolvePostBattleQuiz(input, correct);
    expect(input).toEqual(before); expect(isRunState(result)).toBe(true);
    expect(result.rewardOffer).toMatchObject({ quizAnswered: true, quizCorrect: correct, rerollsRemaining: correct ? 2 : 1 });
    expect(result.playerHp).toBe(input.playerHp + (correct ? 3 : 0));
    expect(() => resolvePostBattleQuiz(result, !correct)).toThrow();
    let claimed = skipReward(result); claimed = pickRewardRelic(claimed, claimed.rewardOffer!.relicIds[0]);
    expect(claimed.status).toBe('map'); expect(isRunState(claimed)).toBe(true);
  });
  it('awards a new reroll after the initial reroll is used and rejects inconsistent saves', () => {
    const input = resolvePostBattleQuiz(rerollRewardPacks(firstReward()), true);
    const result = rerollRewardPacks(input); expect(isRunState(result)).toBe(true);
    expect(result.rewardOffer!.rerollsRemaining).toBe(0); expect(result.rewardOffer!.rerollCount).toBe(2);
    const corrupt = structuredClone(result); corrupt.rewardOffer!.rerollsRemaining = 1; expect(isRunState(corrupt)).toBe(false);
    const wrong = structuredClone(input); wrong.rewardOffer!.quizCorrect = false; expect(isRunState(wrong)).toBe(false);
    expect(() => rerollRewardPacks(result)).toThrow();
  });
  it('keeps every new pack at one or two cards within the act cost curve', () => {
    for (let seed = 0; seed < 16; seed++) {
      let run = createNewRun(seed, { rulesVersion: 1 });
      for (let layer = 1; layer <= 10; layer++) {
        const next = run.currentNodeId ? run.map.nodes.find(node => node.id === run.currentNodeId)!.nextIds[0] : run.map.startNodeId;
        run = chooseMapNode(run, next); const node = run.map.nodes.find(item => item.id === next)!;
        if (run.status === 'in_battle') {
          run = resolveBattleOutcome(run, 'player', { playerHp: 24, turns: 9, cardsPlayed: 4, encounteredCardIds: [] });
          if (run.rewardOffer) {
            for (let reroll = 0; reroll < 2; reroll++) {
              for (const pack of run.rewardOffer!.cardPacks) {
                expect(pack.cardIds.length).toBeGreaterThanOrEqual(1); expect(pack.cardIds.length).toBeLessThanOrEqual(2);
                const minCost = node.act === 1 ? 1 : 2;
                const maxCost = node.type === 'elite' || node.act >= 3 ? 7 : node.act === 1 ? 3 : 5;
                for (const id of pack.cardIds) {
                  expect(CARDS_BY_ID[id].cost).toBeGreaterThanOrEqual(id === 'spell_pipeline_zero_0' && node.act === 1 ? 0 : minCost);
                  expect(CARDS_BY_ID[id].cost).toBeLessThanOrEqual(maxCost);
                }
              }
              if (reroll === 0) run = rerollRewardPacks(run);
            }
            run = skipReward(run);
            if (run.rewardOffer) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]);
          }
        } else if (run.status === 'event') run = resolveEventChoice(run, 0);
        else if (run.status === 'camp') run = applyCampHeal(run);
        expect(isRunState(run)).toBe(true);
      }
    }
  });
  it('removes the configured card, falls back to a selected UID, and protects minimum decks', () => {
    const state = createNewRun(5, { rulesVersion: 1 });
    const node = state.map.nodes.find(item => item.type === 'event')!; node.eventId = 'event_hot_key';
    state.status = 'event'; state.currentNodeId = node.id;
    const before = structuredClone(state); const removed = resolveEventChoice(state, 1);
    expect(removed.deck.some(card => card.defId === 'unit_van_2_3')).toBe(false); expect(state).toEqual(before);
    state.deck = state.deck.filter(card => card.defId !== 'unit_van_2_3');
    const selected = state.deck[1].uid; const chosen = resolveEventChoice(state, 1, selected);
    expect(chosen.deck.some(card => card.uid === selected)).toBe(false);
    expect(resolveEventChoice(state, 1).deck).toHaveLength(state.deck.length - 1);
    expect(() => resolveEventChoice(state, 1, 'missing')).toThrow();
    state.deck = state.deck.slice(0, MIN_DECK_SIZE); state.playerHp = 10;
    const protectedDeck = resolveEventChoice(state, 1);
    expect(protectedDeck.deck).toEqual(state.deck); expect(protectedDeck.playerHp).toBe(18);
  });
});

describe('map progression and legacy save migration', () => {
  it('requires at least two fights before leaving layer four on every route', () => {
    const run = createNewRun(19);
    function visit(id: string, fights: number) {
      const node = run.map.nodes.find(item => item.id === id)!;
      const count = fights + Number(!!node.encounterId);
      expect(node.act).toBe(node.layer <= 3 ? 1 : node.layer <= 6 ? 2 : node.layer <= 8 ? 3 : 4);
      if (node.layer === 4) expect(count).toBeGreaterThanOrEqual(2);
      else for (const next of node.nextIds) visit(next, count);
    }
    visit(run.map.startNodeId, 0);
    const corrupt = structuredClone(run); corrupt.map.nodes[0].act = 4;
    expect(isRunState(corrupt)).toBe(false);
  });
  it('migrates a real previous map and pending reward without granting a new starter relic', () => {
    let run = createNewRun(41, { rulesVersion: 0 }); run.relicIds = []; run.map = createLegacyRunMap(41);
    run = resolveBattleOutcome(chooseMapNode(run, run.map.startNodeId), 'player',
      { playerHp: 10, cardsPlayed: 3, turns: 8, encounteredCardIds: [] });
    const legacyOffer = createLegacyRewards(run);
    const raw = JSON.stringify({ ...run, map: { startNodeId: run.map.startNodeId,
      nodes: run.map.nodes.map(({ act, ...node }) => node) },
      rewardOffer: { cardPacks: legacyOffer.cardPacks, relicIds: legacyOffer.relicIds, cardPicked: false, relicPicked: false } });
    const loaded = loadRun({ getItem: key => key === RUN_STORAGE_KEY ? raw : null, setItem() {}, removeItem() {} })!;
    expect(loaded).toBeTruthy(); expect(isRunState(loaded)).toBe(true);
    expect(loaded.map.layoutVersion).toBe(3); expect(loaded.relicIds).toEqual([]);
    expect(loaded.rewardOffer!.cardPacks).toEqual(legacyOffer.cardPacks);
    expect(loaded.rewardOffer!.relicIds).toEqual(legacyOffer.relicIds);
    const rerolled = rerollRewardPacks(loaded);
    expect(isRunState(rerolled)).toBe(true);
    expect(rerolled.rewardOffer!.cardPacks.every(pack => pack.cardIds.length <= 2)).toBe(true);
    const claimed = pickRewardRelic(skipReward(loaded), legacyOffer.relicIds[0]);
    expect(isRunState(claimed)).toBe(true);
    expect(isRunState({ ...claimed, relicIds: ['relic_class_concurrency'] })).toBe(false);
    const broken = JSON.parse(raw); broken.map.nodes[0].nextIds = ['node_8_0'];
    expect(loadRun({ getItem: () => JSON.stringify(broken), setItem() {}, removeItem() {} })).toBeNull();
  });
});

describe('live snapshot boundary', () => {
  const snapshot = () => startCurrentBattle(chooseMapNode(createNewRun(13), 'node_1_0')).state;
  it('roundtrips both live and ended states and isolates damaged nested values', () => {
    const state = snapshot(); expect(isBattleState(JSON.parse(JSON.stringify(state)))).toBe(true);
    const ended = structuredClone(state); ended.enemy.hp = 0; ended.phase = 'ended'; ended.winner = 'player';
    expect(isBattleState(ended)).toBe(true);
    const bad: unknown[] = [null, [], {}, { ...state, version: 2 }, { ...state, phase: 'paused' },
      { ...state, relicIds: ['missing'] }, { ...state, winner: 'player' }, { ...state, nextUid: 1 },
      { ...state, player: { ...state.player, armor: -1 } }, { ...state, enemy: { ...state.enemy, hp: NaN } },
      { ...state, player: { ...state.player, hand: [{ uid: 'entity_1', defId: 'unknown' }] } },
      { ...state, player: { ...state.player, deck: [...state.player.deck, state.player.hand[0]] } },
      { ...state, player: { ...state.player, board: [{ health: 3 }] } },
      { ...state, enemyPhaseTwoTriggered: 'yes' }, { ...state, playerClassId: 'invalid' }];
    for (const value of bad) { expect(() => isBattleState(value)).not.toThrow(); expect(isBattleState(value)).toBe(false); }
    expect(isBattleState(Object.defineProperty({}, 'version', { get() { throw new Error('getter'); }, enumerable: true }))).toBe(false);
    expect(isBattleState(new Proxy({}, { getPrototypeOf() { throw new Error('proxy'); } }))).toBe(false);
  });
  it('validates a summoned field, frozen unit and changed armor using real generated entity IDs', () => {
    let state = snapshot(); state.player.energy = 10;
    const card = state.player.hand[0]; card.defId = 'unit_shield_2_2';
    state = reduceBattle(state, { type: 'PLAY_CARD', cardUid: card.uid }).state;
    expect(isBattleState(state)).toBe(true);
    const corrupt = structuredClone(state); corrupt.player.board[0].owner = 'enemy'; expect(isBattleState(corrupt)).toBe(false);
    const frozen = structuredClone(state); frozen.player.board[0].frozenTurns = 1; frozen.player.board[0].attacksRemaining = 0;
    frozen.player.armor = 9; expect(isBattleState(JSON.parse(JSON.stringify(frozen)))).toBe(true);
  });
});

interface SimulationReport {
  victories: number; battles: number; normalRounds: number[]; eliteRounds: number[]; bossRounds: number[];
  phaseShifts: number; maxActions: number; layers: number[];
  blockedOpenings: number; fatigueDeaths: number; safeBattles: number; safeWins: number;
}
/** 只使用公开推进API；输局照常记录，胜局按原生命、奖励和卡组继续到终点。 */
function simulateRun(seed: number, classId: HeroClassId, campaignId: CampaignId, report: SimulationReport) {
  let run = createNewRun(seed, { classId, campaignId, debug: true }); const rng = createSeededRng(seed ^ 0x53494d);
  for (let layer = 1; layer <= 10 && run.status !== 'defeat'; layer++) {
    const reachable = run.currentNodeId ? run.map.nodes.find(node => node.id === run.currentNodeId)!.nextIds : [run.map.startNodeId];
    const id = reachable[Math.floor(rng() * reachable.length)]; run = chooseMapNode(run, id);
    const node = run.map.nodes.find(item => item.id === id)!;
    report.layers.push(layer); expect(node.act).toBe(layer <= 3 ? 1 : layer <= 6 ? 2 : layer <= 8 ? 3 : 4);
    if (run.status === 'in_battle') {
      const started = startCurrentBattle(run); run = started.run;
      let battle = started.state; let actions = 0;
      if (!getLegalActions(battle).some(action => action.type === 'PLAY_CARD')) report.blockedOpenings++;
      const encountered = new Set<string>();
      // 玩家也可能在敌方结束回合时因抽牌阵亡，两方的结算事件都要检查。
      function recordEvents(events: GameEvent[]) {
        const endedAt = events.findIndex(event => event.type === 'BATTLE_ENDED');
        expect(endedAt === -1 || endedAt === events.length - 1, `${classId}/${seed}/${layer}: events emitted after BATTLE_ENDED`).toBe(true);
        for (const event of events) {
          if (event.type === 'CARD_PLAYED') encountered.add(event.defId);
          if (event.type === 'BOSS_PHASE_SHIFT') report.phaseShifts++;
          if (event.type === 'FATIGUE_DAMAGE' && event.side === 'player' && event.remainingHp === 0) report.fatigueDeaths++;
        }
      }
      while (battle.phase === 'playing' && actions < 1000 && battle.turn < 80) {
        expect(isBattleState(battle), `${classId}/${seed}/${layer}/${battle.turn}`).toBe(true);
        if (battle.activeSide === 'enemy') {
          const result = runAiTurn(battle, rng); battle = result.state; actions += result.actions.length;
          recordEvents(result.events);
        } else {
          const action = chooseAiAction(battle)!; expect(getLegalActions(battle)).toContainEqual(action);
          const result = reduceBattle(battle, action, rng); battle = result.state; actions++;
          recordEvents(result.events);
        }
      }
      expect(battle.phase, `${classId}/${seed}/${layer} exceeded resolution budget`).toBe('ended');
      expect(isBattleState(JSON.parse(JSON.stringify(battle)))).toBe(true);
      report.battles++; report.maxActions = Math.max(report.maxActions, actions);
      if (node.layer === 7 && node.type === 'battle') {
        expect(node.empowered).toBeUndefined();
        report.safeBattles++;
        if (battle.winner === 'player') report.safeWins++;
      }
      const rounds = Math.ceil(battle.turn / 2);
      (node.type === 'boss' ? report.bossRounds : node.type === 'elite' ? report.eliteRounds : report.normalRounds).push(rounds);
      run = resolveBattleOutcome(run, battle.winner!, { playerHp: battle.player.hp,
        cardsPlayed: battle.player.cardsPlayedThisBattle, turns: battle.turn, encounteredCardIds: [...encountered] });
      if (run.status === 'reward') {
        run = resolvePostBattleQuiz(run, true);
        const preferred = classId === 'concurrency' ? 'swarm' : classId === 'resilience' ? 'defense' : 'control';
        let index = run.rewardOffer!.cardPacks.findIndex(pack => pack.archetype === preferred);
        if (index < 0) { run = rerollRewardPacks(run); index = run.rewardOffer!.cardPacks.findIndex(pack => pack.archetype === preferred); }
        run = pickRewardCardPack(run, Math.max(0, index));
        if (run.rewardOffer && !run.rewardOffer.relicPicked) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]);
      }
    } else if (run.status === 'event') {
      run = pickSafeEventChoice(run);
    } else if (run.status === 'camp') {
      const upgradable = run.deck.find(card => !card.upgraded && card.temporaryBattlesLeft === undefined);
      run = run.playerHp < run.playerMaxHp - 7 || !upgradable ? applyCampHeal(run) : applyCampUpgrade(run, upgradable.uid);
    } else if (run.status === 'market') {
      const inv = buildMarketInventory(run, node.id);
      if (inv.coreRelic && (run.budget ?? 0) >= inv.coreRelic.price) run = buyMarketRelic(run, 'core');
      if (inv.normalRelic && (run.budget ?? 0) >= inv.normalRelic.price) run = buyMarketRelic(run, 'normal');
      for (const item of inv.cards) {
        if ((run.budget ?? 0) >= item.price) { run = buyMarketCard(run, item.index); break; }
      }
      run = leaveMarket(run);
    } else if (run.status === 'lab') {
      const extremeTarget = run.deck.find(c => !c.labMod && c.temporaryBattlesLeft === undefined && CARDS_BY_ID[c.defId].cost >= 2 && getEffectiveCardDef(c.defId, c.upgraded, getRulesVersion(run)).cost >= 2);
      const dupTarget = run.deck.find(c => c.temporaryBattlesLeft === undefined && c.upgraded) ?? run.deck.find(c => c.temporaryBattlesLeft === undefined);
      if ((run.budget ?? 0) >= LAB_DUPLICATE_COST && dupTarget) run = applyLabDuplicate(run, dupTarget.uid);
      else if (extremeTarget) run = applyLabExtremeOptimize(run, extremeTarget.uid);
      else run = leaveLab(run);
    }
    expect(isRunState(run), `${classId}/${seed}/${layer}/${run.status}`).toBe(true);
  }
  if (run.status === 'victory') report.victories++;
  expect(['victory', 'defeat']).toContain(run.status);
}

describe('four campaigns and three classes across ten layers with seeded AI', () => {
  it.each(CAMPAIGNS.flatMap(campaign => classes.map(classId => ({ campaignId: campaign.id, classId }))))('simulates $campaignId / $classId without stalled battles', async ({ campaignId, classId }) => {
    const report: SimulationReport = { victories: 0, battles: 0, normalRounds: [], eliteRounds: [], bossRounds: [],
      phaseShifts: 0, maxActions: 0, layers: [], blockedOpenings: 0, fatigueDeaths: 0, safeBattles: 0, safeWins: 0 };
    for (let seed = 1; seed <= 16; seed++) {
      simulateRun(seed * 7919, classId, campaignId, report);
      // 每 4 局让出一次事件循环，避免单 worker 连续同步计算超过 60s 导致 Vitest RPC onTaskUpdate 超时。
      if (seed % 4 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    console.info('BALANCE', JSON.stringify({ campaignId, classId, seeds: 16, victories: report.victories, battles: report.battles,
      blockedOpenings: report.blockedOpenings, fatigueDeaths: report.fatigueDeaths,
      safeBattles: report.safeBattles, safeWins: report.safeWins,
      normalMean: Number(mean(report.normalRounds).toFixed(2)), eliteMean: Number(mean(report.eliteRounds).toFixed(2)),
      bossMean: Number(mean(report.bossRounds).toFixed(2)), phaseShifts: report.phaseShifts, maxActions: report.maxActions, layers: [...new Set(report.layers)].sort((a, b) => a - b) }));
    // 固定小样本守住极端失衡的下限，完整胜率与难度梯度由大样本复核。
    expect(report.blockedOpenings).toBe(0);
    expect(report.fatigueDeaths).toBeLessThanOrEqual(6);
    expect(report.victories).toBeGreaterThanOrEqual(4);
    expect(report.safeBattles).toBeGreaterThan(0);
    expect(report.safeWins / report.safeBattles).toBeGreaterThanOrEqual(1 / 3);
    expect(report.phaseShifts).toBeGreaterThan(0);
    expect([...new Set(report.layers)].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(mean(report.normalRounds)).toBeGreaterThanOrEqual(3); expect(mean(report.normalRounds)).toBeLessThan(20);
    expect(mean(report.eliteRounds)).toBeGreaterThanOrEqual(3); expect(mean(report.eliteRounds)).toBeLessThan(20);
  }, 60000);
});
