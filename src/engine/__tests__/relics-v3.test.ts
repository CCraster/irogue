import { describe, expect, it } from 'vitest';
import { createBattle, createSeededRng, getCardCost, reduceBattle } from '../reducer';
import { getEffectiveCardDef } from '../cards';
import { ENCOUNTERS } from '../encounters';
import { RELICS_BY_ID } from '../relics';
import { addUnit, endTurn, fixture, nextOwnTurn, play } from './helpers';

const start = (relicIds: string[], deckIds?: string[]) => createBattle(ENCOUNTERS[0], { relicIds, deckIds, rng: createSeededRng(42) });

describe('four additional relics', () => {
  it.each([
    ['relic_cdc_sync_heal', 'turn_start'], ['relic_ab_experiment_discount', 'battle_start'],
    ['relic_dynamic_pacing_atk', 'turn_start'], ['relic_bff_hydration_shield', 'battle_start'],
  ])('registers %s for %s', (id, trigger) => expect(RELICS_BY_ID[id]).toMatchObject({ id, trigger, tier: 'normal' }));
  it('heals at the first and every player turn start, capped at maximum', () => {
    const id = 'relic_cdc_sync_heal'; const first = createBattle(ENCOUNTERS[0], { relicIds: [id], playerHp: 29 });
    expect(first.state.player.hp).toBe(30); expect(first.events).toContainEqual({ type: 'RELIC_TRIGGERED', relicId: id });
    const state = fixture([id]); state.player.hp = 20; const snapshot = structuredClone(state);
    const enemy = reduceBattle(state, { type: 'END_TURN' });
    expect(enemy.state.player.hp).toBe(20); expect(enemy.events.some(event => event.type === 'RELIC_TRIGGERED')).toBe(false);
    const own = reduceBattle(enemy.state, { type: 'END_TURN' }); expect(own.state.player.hp).toBe(21);
    expect(own.events).toContainEqual({ type: 'HEAL_APPLIED', target: { kind: 'hero', side: 'player' }, amount: 1, remainingHp: 21 });
    expect(nextOwnTurn(own.state).player.hp).toBe(22); expect(state).toEqual(snapshot);
  });
  it('discounts exactly the first highest-cost opening card and retains it across turns', () => {
    const id = 'relic_ab_experiment_discount'; const deck = ['unit_big_shield_7_5_7', 'unit_tank_6_4_8', 'spell_draw_2', 'unit_tank_6_4_8', 'unit_big_shield_7_5_7', 'spell_draw_2'];
    const result = start([id], deck); expect(start([id], deck)).toEqual(result);
    const opening = result.state.player.hand.slice(0, 3);
    const expected = opening.reduce((selected, card) => getEffectiveCardDef(card.defId).cost > getEffectiveCardDef(selected.defId).cost ? card : selected);
    expect(result.state.player.hand.filter(card => card.costModifier === -1).map(card => card.uid)).toEqual([expected.uid]);
    const next = nextOwnTurn(result.state); const discounted = next.player.hand.find(card => card.uid === expected.uid)!;
    expect(discounted.costModifier).toBe(-1);
    next.player.energy = 10; const cost = getCardCost(next, 'player', discounted);
    const played = reduceBattle(next, { type: 'PLAY_CARD', cardUid: discounted.uid });
    expect(played.events).toContainEqual(expect.objectContaining({ type: 'CARD_PLAYED', cardUid: discounted.uid, costPaid: cost }));
    expect(result.events.filter(event => event.type === 'RELIC_TRIGGERED' && event.relicId === id)).toHaveLength(1);
    expect(result.state.enemy.hand.every(card => card.costModifier === undefined)).toBe(true);
  });
  it('includes opening extra draws, breaks ties by hand order, and excludes the first turn draw', () => {
    const id = 'relic_ab_experiment_discount';
    const deck = Array(12).fill('unit_van_2_3'); const result = start([id, 'relic_battle_start_draw', 'relic_extra_draw'], deck);
    expect(result.state.player.hand).toHaveLength(6);
    expect(result.state.player.hand.map(card => card.costModifier)).toEqual([-1, undefined, undefined, undefined, undefined, undefined]);
    const eventIndex = result.events.findIndex(event => event.type === 'RELIC_TRIGGERED' && event.relicId === id);
    expect(result.events.slice(0, eventIndex).filter(event => event.type === 'CARD_DRAWN' && event.side === 'player')).toHaveLength(4);
    expect(result.events.findIndex(event => event.type === 'TURN_START')).toBeGreaterThan(eventIndex);
  });
  it('selects the extra opening card before the more expensive first-turn draw', () => {
    const relicIds = ['relic_ab_experiment_discount', 'relic_battle_start_draw'];
    const deckIds = ['unit_rush_1_1', 'unit_van_2_3', 'spell_draw_2', 'unit_tank_6_4_8', 'unit_big_shield_7_5_7', 'unit_van_2_3'];
    const result = createBattle(ENCOUNTERS[0], { relicIds, deckIds, rng: () => 0.999999 });
    expect(result.state.player.hand.map(card => [card.defId, card.costModifier])).toEqual([
      ['unit_rush_1_1', undefined], ['unit_van_2_3', undefined], ['spell_draw_2', undefined],
      ['unit_tank_6_4_8', -1], ['unit_big_shield_7_5_7', undefined],
    ]);
  });
  it('clamps combined discounts to zero and leaves run deck entries unchanged', () => {
    const id = 'relic_ab_experiment_discount';
    const deck = Array.from({ length: 12 }, (_, i) => ({ uid: `card_${i + 1}`, defId: 'spell_cas_buff_1', upgraded: true }));
    const snapshot = structuredClone(deck);
    const result = createBattle(ENCOUNTERS[0], { deck, relicIds: [id, 'relic_spell_discount'] });
    expect(result.state.player.hand[0].costModifier).toBe(-1); expect(getCardCost(result.state, 'player', result.state.player.hand[0])).toBe(0);
    expect(deck).toEqual(snapshot);
    expect(createBattle(ENCOUNTERS[0], { deck }).state.player.hand.every(card => card.costModifier === undefined)).toBe(true);
    expect(start([id], []).events.some(event => event.type === 'RELIC_TRIGGERED' && event.relicId === id)).toBe(false);
  });
  it('buffs only the first ally on each player turn and skips an empty board', () => {
    const id = 'relic_dynamic_pacing_atk'; const state = fixture([id]); addUnit(state, 'unit_van_2_3'); addUnit(state, 'unit_van_2_3'); addUnit(state, 'unit_van_2_3', 'enemy');
    const snapshot = structuredClone(state); const enemy = reduceBattle(state, { type: 'END_TURN' });
    expect(enemy.events.some(event => event.type === 'UNIT_BUFFED')).toBe(false);
    const own = reduceBattle(enemy.state, { type: 'END_TURN' });
    expect(own.state.player.board.map(unit => unit.attack)).toEqual([3, 2]); expect(own.state.enemy.board[0].attack).toBe(2);
    expect(own.events).toContainEqual({ type: 'UNIT_BUFFED', unitUid: state.player.board[0].uid, attackDelta: 1, healthDelta: 0 });
    expect(own.events).toContainEqual({ type: 'RELIC_TRIGGERED', relicId: id });
    expect(nextOwnTurn(own.state).player.board[0].attack).toBe(4); expect(state).toEqual(snapshot);
    const empty = reduceBattle(endTurn(fixture([id])), { type: 'END_TURN' });
    expect(empty.events.some(event => event.type === 'RELIC_TRIGGERED' && event.relicId === id)).toBe(false);
  });
  it('summons once before the first turn and stacks with summon and first-turn relics', () => {
    const id = 'relic_bff_hydration_shield';
    const result = start([id, 'relic_taunt_hp_plus_2', 'relic_unit_hp_plus_1', 'relic_dynamic_pacing_atk', 'relic_first_unit_shield']);
    expect(result.state.player.board).toHaveLength(1); expect(result.state.enemy.board).toHaveLength(0);
    expect(result.state.player.board[0]).toMatchObject({ defId: 'token_taunt_2_2', attack: 3, health: 5, maxHealth: 5, hasTaunt: true, hasShield: false });
    const summon = result.events.find(event => event.type === 'UNIT_SUMMONED');
    expect(summon).toMatchObject({ side: 'player', unit: { attack: 2, health: 5 } });
    expect(result.events.filter(event => event.type === 'RELIC_TRIGGERED' && event.relicId === id)).toHaveLength(1);
    expect(result.events.findIndex(event => event.type === 'UNIT_SUMMONED')).toBeLessThan(result.events.findIndex(event => event.type === 'TURN_START'));
    expect(nextOwnTurn(result.state).player.board).toHaveLength(1);
    result.state.player.energy = 10;
    const played = play(result.state, 'unit_van_2_3'); expect(played.state.player.board[1].hasShield).toBe(true);
  });
  it('keeps all summons within five slots with the opening token present', () => {
    const state = start(['relic_bff_hydration_shield']).state; state.player.energy = 10;
    for (let i = 0; i < 3; i++) addUnit(state, 'unit_van_2_3');
    const result = play(state, 'unit_fsm_dispatcher_5_4_5');
    expect(result.state.player.board).toHaveLength(5);
    expect(result.state.player.board.filter(unit => unit.defId === 'token_taunt_2_2')).toHaveLength(1);
  });
});
