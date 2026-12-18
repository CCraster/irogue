import { describe, expect, it } from 'vitest';
import {
  CAMPAIGNS, CARDS_BY_ID, CLASS_STARTER_DECK_IDS, DRAFT_SLOT_LABELS, ENCOUNTERS, HERO_CLASS_IDS,
  analyzeDraftOption, applyCampHeal, chooseAiAction, chooseMapNode, computeManaCurve6, createBattle, createNewRun,
  getCardCost, getEffectiveCardDef, getLegalActions, isBattleState, isRunState, pickRewardCardPack, pickRewardRelic,
  reduceBattle, rerollRewardPacks, resolveBattleOutcome, resolveEventChoice, resolvePostBattleQuiz, skipReward,
  startCurrentBattle, type BattleState, type CampaignId, type HeroClassId, type RunState, type Target,
} from '../index';
import { addCard, addUnit, endTurn, fixture, nextOwnTurn, play } from './helpers';

const autoscaler = 'unit_hpa_autoscaler_3_2_3', fanout = 'spell_canary_fanout_2';
const drain = 'spell_graceful_drain_1', reaper = 'unit_gc_reaper_5_4_4';
const reflector = 'unit_shield_reflector_3_2_4', counter = 'spell_circuit_counter_3';
const slam = 'spell_armor_slam_2', fortress = 'unit_fortress_bastion_5_3_7';
const sentinel = 'unit_frost_sentinel_2_2_3', shatter = 'spell_cryo_shatter_4';
const pipeline = 'spell_pipeline_zero_0', runner = 'unit_script_runner_3_2_3';
const enemyHero: Target = { kind: 'hero', side: 'enemy' };
const unit = ({ uid }: { uid: string }): Target => ({ kind: 'unit', uid });
const entry = (defId: string, index: number) => ({ defId, uid: `card_${index + 1}` });
function cast(input: BattleState, id: string, target?: Target, rng = () => 0, upgraded = false) {
  const state = structuredClone(input);
  const cardUid = addCard(state, id);
  state[state.activeSide].hand.at(-1)!.upgraded = upgraded;
  return reduceBattle(state, { type: 'PLAY_CARD', cardUid, target }, rng);
}

describe('starter decks and upgrades', () => {
  it('shares exactly four cards between each pair and keeps three playable openers', () => {
    for (const id of HERO_CLASS_IDS) {
      const ids = CLASS_STARTER_DECK_IDS[id];
      expect(ids).toHaveLength(12);
      expect(new Set(ids).size).toBe(12);
      for (const other of HERO_CLASS_IDS.filter(cls => cls !== id)) {
        expect(ids.filter(card => CLASS_STARTER_DECK_IDS[other].includes(card))).toEqual(
          ['unit_rush_1_1', 'unit_taunt_1_3', 'unit_onplay_draw_2_1', 'spell_dmg_1_2']);
      }
      const state = createBattle(ENCOUNTERS[0], { deckIds: [...ids].reverse(), rng: () => 0.999 }).state;
      expect(getLegalActions(state).some(a => a.type === 'PLAY_CARD' &&
        state.player.hand.find(c => c.uid === a.cardUid)?.defId !== pipeline)).toBe(true);
    }
  });

  it.each([autoscaler, fanout, drain, reaper, reflector, counter, slam, fortress, sentinel, shatter, pipeline, runner])(
    'upgrades %s without changing its base definition', id => {
      const base = structuredClone(CARDS_BY_ID[id]);
      const plus = getEffectiveCardDef(id, true);
      if (base.type === 'unit') {
        expect(plus.attack).toBe(base.attack! + (base.cost >= 5 ? 2 : 1));
        expect(plus.health).toBe(base.health! + 1);
      } else if (id === pipeline) expect(plus.onPlayEffects![0]).toMatchObject({ amount: 2 });
      else if (id === fanout || id === counter) expect(plus.onPlayEffects).toContainEqual(
        expect.objectContaining({ attack: 2, health: id === fanout ? 2 : 3 }));
      else if (id === slam) expect(plus.onPlayEffects![0]).toMatchObject({ amount: 4 });
      else expect(plus.cost).toBe(base.cost - 1);
      expect(CARDS_BY_ID[id]).toEqual(base);
    });

  it('roundtrips counters and passives, accepts older saves and rejects invalid values', () => {
    const old = createBattle(ENCOUNTERS[0], { deckIds: Array(12).fill(pipeline) }).state;
    for (const side of [old.player, old.enemy]) {
      delete side.spellsPlayedThisTurn; delete side.turnSpellCostDiscount; delete side.unitsDiedThisTurn;
    }
    expect(isBattleState(old)).toBe(true);
    old.player.energy = 3;
    old.player.hand[1].defId = sentinel;
    const first = reduceBattle(old, { type: 'PLAY_CARD', cardUid: old.player.hand[0].uid }).state;
    const next = reduceBattle(first, { type: 'PLAY_CARD', cardUid: first.player.hand[0].uid }).state;
    expect(isBattleState(JSON.parse(JSON.stringify(next)))).toBe(true);
    expect(next.player).toMatchObject({ spellsPlayedThisTurn: 1, turnSpellCostDiscount: 1 });
    for (const field of ['unitsDiedThisTurn', 'spellsPlayedThisTurn', 'turnSpellCostDiscount']) {
      expect(isBattleState({ ...next, player: { ...next.player, [field]: -1 } })).toBe(false);
    }
    next.player.board[0].passiveTrigger = 'on_ally_shield_break';
    expect(isBattleState(next)).toBe(false);
  });
});

describe('swarm and reclaim', () => {
  it.each([0, 1, 2, 3, 4])('counts %i other units before summoning and respects board capacity', count => {
    const state = fixture();
    for (let i = 0; i < count; i++) addUnit(state, 'unit_rush_1_1');
    const own = play(state, autoscaler).state.player;
    expect(own.board[count]).toMatchObject({ attack: 2 + count, health: 3 + count, hasTaunt: true });
    expect(own.board).toHaveLength(Math.min(5, count + 1 + Number(count >= 2)));
    if (count === 2 || count === 3) expect(own.board.at(-1)?.defId).toBe('token_rush_1_1');
    const buffed = play(state, fanout).state.player;
    expect(buffed.board.every(u => u.attack === 3 && u.health === 2)).toBe(true);
    expect(buffed.energy).toBe(count >= 3 ? 9 : 8);
    expect(buffed.hand).toHaveLength(Number(count >= 3));
  });
  it('counts tokens and grants rush only on the third summon', () => {
    let state = play(fixture(['relic_swarm_elastic_core']), 'unit_onplay_spawn_2_1_1').state;
    state = play(state, 'unit_taunt_1_3').state;
    expect(state.player.board[2]).toMatchObject({ hasRush: true, attack: 2, health: 4, attacksRemaining: 1 });
    expect(play(state, 'unit_taunt_1_3').state.player.board[3].hasRush).toBe(false);
    expect(endTurn(state).player.unitsSummonedThisTurn).toBe(0);
  });
  it('resolves death before drawing, counts tokens, and triggers the first-death relic only once', () => {
    const state = fixture(['relic_reclaim_capacitor', 'relic_death_heal']);
    state.player.hp = 20;
    const ally = addUnit(state, 'unit_death_summon_4_3_3');
    ally.hasShield = true;
    const first = play(state, drain, unit(ally));
    const order = first.events.map(e => e.type);
    expect(order.indexOf('UNIT_DIED')).toBeLessThan(order.indexOf('UNIT_SUMMONED'));
    expect(order.indexOf('UNIT_SUMMONED')).toBeLessThan(order.indexOf('CARD_DRAWN'));
    expect(first.state.player).toMatchObject({ hp: 21, unitsDiedThisTurn: 1, energy: 11 });
    expect(first.state.player.hand).toHaveLength(2);
    const token = first.state.player.board[0];
    expect(token.defId).toBe('token_copy_2_2');
    const second = play(first.state, drain, unit(token));
    expect(second.state.player).toMatchObject({ hp: 22, unitsDiedThisTurn: 2, energy: 11 });
    expect(second.state.player.hand).toHaveLength(3);
    expect(second.state.player.discardPile?.some(c => c.defId === token.defId)).toBe(false);
    expect(endTurn(second.state).player.unitsDiedThisTurn).toBe(0);
    expect(() => play(state, drain, enemyHero)).toThrow();
  });
  it.each([0, 2, 6])('scales cost, stats and area damage after %i deaths', count => {
    const state = fixture();
    state.player.unitsDiedThisTurn = count;
    addUnit(state, 'enemy_full_scan_2_1_4', 'enemy');
    addUnit(state, 'enemy_full_scan_2_1_4', 'enemy');
    const result = play(state, reaper);
    expect(result.state.player.energy).toBe(10 - Math.max(1, 5 - count));
    expect(result.state.player.board[0]).toMatchObject({ attack: 4 + count, health: 4 + count, hasRush: true });
    expect(result.state.enemy.hp).toBe(state.enemy.hp);
    expect(result.state.enemy.board.map(u => u.health)).toEqual(count >= 4 ? [] : [4 - count, 4 - count]);
  });
});

describe('shield and armor', () => {
  it('reacts to its own shield and other shields without requiring the class relic', () => {
    const state = play(fixture(['relic_shield_prism_array']), reflector).state;
    state.player.hp = 20;
    const own = state.player.board[0];
    addUnit(state, reflector);
    const target = addUnit(state, 'unit_shield_2_2');
    const first = cast(state, 'spell_dmg_1_2', unit(own)).state;
    expect(first.player).toMatchObject({ hp: 22, armor: 2, shieldBrokenThisTurn: true });
    expect(first.player.board[0].attack).toBe(3);
    expect(first.enemy.hp).toBe(state.enemy.hp - 4);
    delete first.player.board[1].passiveTrigger;
    const next = cast(first, 'spell_dmg_1_2', unit(target)).state;
    expect(next.player).toMatchObject({ hp: 24, armor: 3 });
    expect(next.enemy.hp).toBe(state.enemy.hp - 6);
    expect(endTurn(next).player.shieldBrokenThisTurn).toBe(false);
  });
  it.each([false, true])('applies the conditional counter with broken=%s', broken => {
    const state = fixture();
    state.player.shieldBrokenThisTurn = broken;
    const ally = addUnit(state, 'unit_rush_1_1');
    addUnit(state, 'unit_van_2_3', 'enemy');
    const next = play(state, counter, unit(ally)).state;
    expect(next.player.board[0]).toMatchObject({ attack: 3, health: 3, hasShield: true });
    expect(next.player.hand).toHaveLength(Number(broken));
    expect(next.enemy.board[0].health).toBe(broken ? 1 : 3);
  });
  it('uses armor after gaining it, adds spell damage only to spells and rounds down for the fortress', () => {
    const state = fixture(['relic_spell_damage_plus_1']);
    state.player.armor = 3;
    const next = play(state, slam, enemyHero).state;
    expect(next.player.armor).toBe(5);
    expect(next.enemy.hp).toBe(state.enemy.hp - 6);
    addUnit(next, 'enemy_lock_table_tx_4_2_6', 'enemy');
    const result = play(next, fortress).state;
    expect(result.player.armor).toBe(9);
    expect(result.enemy.board[0].health).toBe(2);
    expect(result.enemy.hp).toBe(next.enemy.hp);
  });
  it.each([3, 4])('checks armor %i before advancing the turn and stops on lethal', armor => {
    const state = fixture(['relic_armor_forge_coil']);
    state.player.armor = armor;
    state.enemy.hp = 3;
    const result = reduceBattle(state, { type: 'END_TURN' });
    expect(result.state.winner).toBe(armor === 4 ? 'player' : null);
    expect(result.state.turn).toBe(armor === 4 ? 1 : 2);
  });
});

describe('freeze and spell chains', () => {
  it('shatters frozen enemies with spell damage and freezes the others exactly once each', () => {
    const state = play(fixture(['relic_cryo_resonance_lens', 'relic_spell_damage_plus_1']), sentinel).state;
    const frozen = addUnit(state, 'unit_tank_6_4_8', 'enemy');
    frozen.frozenTurns = 1; frozen.hasShield = false;
    addUnit(state, 'unit_van_2_3', 'enemy').frozenTurns = 1;
    addUnit(state, 'unit_shield_taunt_3_2_3', 'enemy');
    addUnit(state, 'unit_rush_1_1', 'enemy');
    const result = play(state, shatter);
    expect(result.events.filter(e => e.type === 'UNIT_FROZEN')).toHaveLength(2);
    expect(result.state.enemy.board).toMatchObject([
      { uid: frozen.uid, health: 2 }, { frozenTurns: 1, health: 1, hasShield: true },
    ]);
    expect(result.state.player).toMatchObject({ energy: 6, armor: 4 });
    expect(result.state.player.board[0]).toMatchObject({ attack: 4, health: 5 });
    expect(result.state.enemy.hp).toBe(state.enemy.hp);
  });
  it('stops granting armor when the passive leaves the board', () => {
    const state = fixture();
    const ally = addUnit(state, sentinel);
    const enemy = addUnit(state, 'enemy_full_scan_2_1_4', 'enemy');
    const next = play(state, drain, unit(ally)).state;
    expect(play(next, 'spell_debuff_draw_1', unit(enemy)).state.player.armor).toBe(0);
  });
  it('discounts current and drawn spells, counts prior spells only and resets on either turn', () => {
    const state = fixture(['relic_script_macro_engine']);
    addCard(state, 'spell_draw_2');
    addCard(state, runner);
    state.player.deck[0].defId = shatter;
    const first = play(state, pipeline).state;
    expect(first.player.hand).toHaveLength(2);
    expect(first.player.hand.map(c => getCardCost(first, 'player', c))).toEqual([1, 3]);
    const second = cast(first, pipeline, undefined, undefined, true).state;
    expect(second.player.hand.map(c => getCardCost(second, 'player', c))).toEqual([0, 3, 1]);
    const third = play(second, 'spell_dmg_1_2', enemyHero);
    expect(third.state.player).toMatchObject({ energy: 11, spellsPlayedThisTurn: 3 });
    expect(third.state.player.hand).toHaveLength(4);
    const fourth = play(third.state, 'spell_dmg_1_2', enemyHero).state;
    expect(fourth.player.hand).toHaveLength(4);
    const next = endTurn(fourth);
    expect(next.player).toMatchObject({ spellsPlayedThisTurn: 0, turnSpellCostDiscount: 0 });
    expect(getCardCost(next, 'player', next.player.hand[0])).toBe(2);
    expect(nextOwnTurn(state).player.spellsPlayedThisTurn).toBe(0);
  });
  it.each([[0, 1], [1, 1], [3, 3], [8, 5]])('converts %i spells to %i hits', (count, hits) => {
    const state = fixture(['relic_spell_damage_plus_1']);
    state.player.spellsPlayedThisTurn = count;
    const result = cast(state, runner);
    expect(result.state.enemy.hp).toBe(state.enemy.hp - hits * 2);
    expect(result.events.filter(e => e.type === 'DAMAGE_DEALT')).toHaveLength(hits);
  });
  it('retargets after death effects and stops immediately upon victory', () => {
    const state = fixture();
    state.player.spellsPlayedThisTurn = 5;
    state.enemy.hp = 1;
    addUnit(state, 'enemy_mem_leak_3_2_4', 'enemy').health = 2;
    const result = cast(state, runner, undefined, () => 0.99);
    expect(result.events.filter(e => e.type === 'UNIT_DIED').map(e => e.defId)).toEqual(['enemy_mem_leak_3_2_4', 'token_boss_1_1']);
    expect(result.events.filter(e => e.type === 'DAMAGE_DEALT')).toHaveLength(3);
    expect(result.events.at(-1)).toMatchObject({ type: 'BATTLE_ENDED', winner: 'player' });
  });
  it('selects the wounded death trigger and sequences the discount, armor and freeze before their payoffs', () => {
    const state = fixture();
    state.player.heroPowerUsedThisTurn = true;
    addUnit(state, 'unit_tank_6_4_8', 'player', false);
    const target = addUnit(state, 'unit_rush_draw_2_2_1', 'player', false);
    const cardUid = addCard(state, drain);
    expect(chooseAiAction(state)).toMatchObject({ type: 'PLAY_CARD', cardUid, target: unit(target) });
    for (const [setup, payoff] of [[pipeline, 'spell_draw_2'], ['unit_taunt_heal_2_1_4', slam], ['spell_debuff_draw_1', shatter]]) {
      const battle = fixture();
      addUnit(battle, 'enemy_full_scan_2_1_4', 'enemy');
      addCard(battle, payoff);
      const uid = addCard(battle, setup);
      expect(chooseAiAction(battle)).toMatchObject({ type: 'PLAY_CARD', cardUid: uid });
    }
  });
});

/** 取真实连通路径，覆盖先取卡、先取遗物和答题后重随的存档重放。 */
function rewardAt(classId: HeroClassId, campaignId: CampaignId, elite: boolean): RunState {
  let run = createNewRun(29, { classId, campaignId, debug: true, rulesVersion: 1 });
  const path = [run.map.nodes.find(n => n.type === (elite ? 'elite' : 'battle'))!];
  while (path[0].layer > 1) path.unshift(run.map.nodes.find(n => n.nextIds.includes(path[0].id))!);
  for (const node of path) {
    run = chooseMapNode(run, node.id);
    if (run.status === 'in_battle') {
      run = resolveBattleOutcome(startCurrentBattle(run).run, 'player', {
        playerHp: 20, cardsPlayed: 5, turns: 8, encounteredCardIds: [],
      });
      if (node === path.at(-1)) return resolvePostBattleQuiz(run, true);
      run = skipReward(run);
      if (run.rewardOffer) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]);
    } else run = node.type === 'event' ? resolveEventChoice(run, 0) : applyCampHeal(run);
  }
  throw new Error('Missing reward node');
}
describe('three draft slots and insights', () => {
  it.each(CAMPAIGNS)('replays single and paired options across three offers in $id', campaign => {
    for (const classId of HERO_CLASS_IDS) for (const elite of [true, false]) {
      let run = rewardAt(classId, campaign.id, elite);
      const ids = new Set<string>();
      for (let i = 0; i < 3; i++) {
        if (i) run = rerollRewardPacks(run);
        const offer = run.rewardOffer!;
        expect(offer.draftMode).toBe(elite ? 'synergy_pack' : 'single');
        expect(offer.cardPacks.map(p => p.slotKind)).toEqual(['class_core', 'curve_fill', 'pivot_tech']);
        expect(offer.cardPacks[0].archetype).toBe({ concurrency: 'swarm', resilience: 'defense', ops: 'control' }[classId]);
        for (const pack of offer.cardPacks) {
          expect(pack.cardIds).toHaveLength(elite ? 2 : 1);
          for (const id of pack.cardIds) {
            expect(CARDS_BY_ID[id].archetype).toBe(pack.archetype);
            expect(ids.has(id)).toBe(false);
            ids.add(id);
          }
        }
        expect(offer.seenCardIds).toEqual([...ids]);
        expect(isRunState(JSON.parse(JSON.stringify(run)))).toBe(true);
        for (const index of [0, 1, 2]) expect(isRunState(pickRewardCardPack(run, index))).toBe(true);
        expect(isRunState(pickRewardRelic(run, offer.relicIds[0]))).toBe(true);
      }
      const wrong = structuredClone(run);
      wrong.rewardOffer!.cardPacks[1].slotKind = 'class_core';
      expect(isRunState(wrong)).toBe(false);
      wrong.rewardOffer!.draftMode = elite ? 'single' : 'synergy_pack';
      expect(isRunState(wrong)).toBe(false);
    }
  });
  it('uses effective costs, exact means and counts by card ID across upgrades', () => {
    const deck = [pipeline, drain, slam, runner, shatter, fortress, 'unit_big_shield_7_5_7'].map(entry);
    const upgraded = deck.map(card => ({ ...card, upgraded: card.defId === drain }));
    const curve = computeManaCurve6(upgraded);
    expect(curve.bins.map(b => b.label)).toEqual(['0', '1', '2', '3', '4', '5+']);
    expect(curve.bins.map(b => b.count)).toEqual([2, 0, 1, 1, 1, 2]);
    expect(curve).toMatchObject({ avgCost: 21 / 7, unitCount: 3, spellCount: 4 });
    expect(computeManaCurve6([]).avgCost).toBe(0);
    expect(analyzeDraftOption(upgraded, [drain, reaper], 'class_core')).toEqual({
      slotLabel: DRAFT_SLOT_LABELS.class_core, synergyTag: '回收联动', avgCostBefore: 3,
      avgCostAfter: 27 / 9, ownedCounts: { [drain]: 1, [reaper]: 0 },
    });
    expect(analyzeDraftOption([...upgraded, ...deck], [slam], 'curve_fill')).toMatchObject({
      synergyTag: '叠甲重炮', avgCostAfter: 45 / 15, ownedCounts: { [slam]: 2 },
    });
    expect(analyzeDraftOption([], [fortress], 'pivot_tech').avgCostAfter).toBe(5);
  });
});

describe('lethal settlement and snapshot guards', () => {
  it('prevents relic_shield_prism_array from reviving a hero after lethal damage', () => {
    const enc = ENCOUNTERS.find(e => e.id === 'enc_4_avalanche')!;
    const state = createBattle(enc, { deckIds: [...CLASS_STARTER_DECK_IDS.resilience], relicIds: ['relic_shield_prism_array'] }).state;
    state.activeSide = 'enemy';
    state.enemy.energy = 10;
    state.enemy.heroPowerCooldownLeft = 0;
    state.player.hp = 1;
    state.player.armor = 0;
    addUnit(state, 'unit_shield_2_2', 'player').uid = `entity_${state.nextUid++}`;
    expect(isBattleState(state)).toBe(true);
    const result = reduceBattle(state, { type: 'USE_HERO_POWER' }, () => 0);
    expect(result.state.phase).toBe('ended');
    expect(result.state.winner).toBe('enemy');
    expect(result.state.player.hp).toBe(0);
    expect(isBattleState(result.state)).toBe(true);
    expect(result.events.some(e => e.type === 'HEAL_APPLIED')).toBe(false);
  });

  it('stops AoE damage cleanly and strips dead units when Boss phase shift deals lethal hero damage', () => {
    const enc = ENCOUNTERS.find(e => e.id === 'enc_5_spike')!;
    const state = createBattle(enc, { deckIds: [...CLASS_STARTER_DECK_IDS.concurrency] }).state;
    state.player.energy = 10;
    state.player.hp = 1;
    state.player.armor = 0;
    state.enemy.hp = 20;
    state.enemyPhaseTwoTriggered = false;
    state.enemyPhaseTwoHpThreshold = 19;
    addUnit(state, 'unit_rush_1_1', 'enemy').uid = `entity_${state.nextUid++}`;
    addUnit(state, 'unit_shield_reflector_3_2_4', 'enemy').uid = `entity_${state.nextUid++}`;
    addUnit(state, 'unit_taunt_1_3', 'enemy').uid = `entity_${state.nextUid++}`;
    const spellUid = `entity_${state.nextUid++}`;
    state.player.hand.push({ uid: spellUid, defId: 'spell_aoe_3_2' });
    expect(isBattleState(state)).toBe(true);
    const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid: spellUid }, () => 0);
    expect(result.state.phase).toBe('ended');
    expect(result.state.winner).toBe('enemy');
    expect(result.state.player.hp).toBe(0);
    const endIdx = result.events.findIndex(e => e.type === 'BATTLE_ENDED');
    expect(endIdx).toBeGreaterThan(-1);
    expect(result.events.slice(endIdx + 1).some(e => e.type === 'DAMAGE_DEALT')).toBe(false);
    expect(result.state.enemy.board.every(u => u.health > 0)).toBe(true);
    expect(isBattleState(result.state)).toBe(true);
  });

  it('rejects non-string activeSide arrays and inflated spellsPlayedThisTurn counts in isBattleState', () => {
    const state = createBattle(ENCOUNTERS[0], { deckIds: [...CLASS_STARTER_DECK_IDS.ops] }).state;
    expect(isBattleState({ ...state, activeSide: ['player'] })).toBe(false);
    expect(isBattleState({ ...state, phase: ['playing'] })).toBe(false);
    expect(isBattleState({ ...state, playerClassId: ['ops'] })).toBe(false);
    expect(isBattleState({ ...state, player: { ...state.player, cardsPlayedThisTurn: 0, spellsPlayedThisTurn: 2 } })).toBe(false);
  });
});
