import { describe, expect, it } from 'vitest';
import { ENCOUNTERS } from '../encounters';
import { applyMulligan, createBattle, createSeededRng, getCardCost, getLegalActions, IllegalActionError, reduceBattle } from '../reducer';
import type { BattleState, CardInstance } from '../types';
import { fixture } from './helpers';

const high = 'unit_tank_6_4_8', low = 'unit_van_2_3';
const cards = (prefix: string, ids: string[]): CardInstance[] => ids.map((defId, i) => ({ uid: `${prefix}_${i}`, defId }));
function opening() {
  const state = fixture();
  state.player.hand = cards('hand', [high, high, high, low]);
  state.player.deck = cards('deck', [high, high, low, high, low, high]);
  return state;
}
const inventory = (state: BattleState) => [...state.player.hand, ...state.player.deck].sort((a, b) => a.uid.localeCompare(b.uid));

describe('low-cost opening protection', () => {
  it('prefers a playable card over a two-cost unit and one-cost spells without targets', () => {
    const deckIds = [low, 'spell_debuff_draw_1', high, high, 'spell_cas_buff_1', 'unit_rush_1_1'];
    const result = createBattle(ENCOUNTERS[0], { deckIds, rng: () => 0.999 });
    const card = result.state.player.hand[2];
    expect(card.defId).toBe('unit_rush_1_1');
    expect(getLegalActions(result.state)).toContainEqual(expect.objectContaining({ type: 'PLAY_CARD', cardUid: card.uid }));
    expect(result.events.filter(e => e.type === 'CARD_DRAWN')[2]).toMatchObject({ cardUid: card.uid, defId: card.defId });
  });
  it.each([
    ['relic_start_energy', low], ['relic_spell_discount', 'spell_dmg_draw_2_1'], ['relic_bff_hydration_shield', 'spell_cas_buff_1'],
  ])('uses effective costs and opening targets with %s', (relic, playable) => {
    const deckIds = [high, high, high, high, 'spell_debuff_draw_1', playable];
    const { state } = createBattle(ENCOUNTERS[0], { deckIds, relicIds: [relic], rng: () => 0.999 });
    expect(state.player.hand[2].defId).toBe(playable);
    expect(getLegalActions(state)).toContainEqual(expect.objectContaining({ type: 'PLAY_CARD', cardUid: state.player.hand[2].uid }));
  });
  it('swaps the third opening card before the normal turn draw and reports the final cards', () => {
    const deckIds = [high, high, high, high, low, high];
    const result = createBattle(ENCOUNTERS[0], { deckIds, rng: () => 0.999 });
    expect(result.state.player.hand.slice(0, 3).map(card => card.defId)).toEqual([high, high, low]);
    expect(result.state.player.hand).toHaveLength(4); expect(result.state.player.deck).toHaveLength(2);
    expect(result.events.flatMap(event => event.type === 'CARD_DRAWN' && event.side === 'player' ? [event.cardUid] : []))
      .toEqual(result.state.player.hand.map(card => card.uid));
    expect([...result.state.player.hand, ...result.state.player.deck].map(card => card.defId).sort()).toEqual([...deckIds].sort());
  });
  it('keeps an already playable opening untouched and leaves all-high decks valid', () => {
    for (const deckIds of [[low, high, high, high, high], [high, high, high, high, high]]) {
      const state = createBattle(ENCOUNTERS[0], { deckIds, rng: () => 0.999 }).state;
      expect(state.player.hand.map(card => card.defId)).toEqual(deckIds.slice(0, 4));
    }
  });
  it('is reproducible over many seeds, preserves upgrades and always protects available low-cost cards', () => {
    const deck = [high, high, high, high, high, low].map((defId, i) => ({ uid: `card_${i + 1}`, defId, upgraded: true }));
    const snapshot = structuredClone(deck);
    for (let seed = 0; seed < 64; seed++) {
      const result = createBattle(ENCOUNTERS[0], { deck, rng: createSeededRng(seed) });
      expect(result).toEqual(createBattle(ENCOUNTERS[0], { deck, rng: createSeededRng(seed) }));
      expect(result.state.player.hand.slice(0, 3).some(card => getCardCost(result.state, 'player', card) <= 2)).toBe(true);
      expect(inventory(result.state).every(card => card.upgraded)).toBe(true);
    }
    expect(deck).toEqual(snapshot);
  });
});

describe('opening mulligan', () => {
  it('keeps a two-cost selection and replaces the returned one-cost card with a fresh playable card', () => {
    const state = opening();
    state.player.energy = 1;
    state.player.hand = cards('hand', [low, 'unit_rush_1_1']);
    state.player.deck = cards('deck', ['spell_bounce_1', 'unit_taunt_1_3', high]);
    const result = applyMulligan(state, ['hand_1'], () => 0.999);
    expect(result.state.player.hand.map(c => c.uid)).toEqual(['hand_0', 'deck_1']);
    expect(result.events).toEqual([{ type: 'CARD_DRAWN', side: 'player', cardUid: 'deck_1', defId: 'unit_taunt_1_3' }]);
    expect(inventory(result.state)).toEqual(inventory(state));
  });
  it('deduplicates selection, preserves kept cards and inventory, emits only replacement draws', () => {
    const state = opening(); state.player.hand[0].upgraded = true;
    const snapshot = structuredClone(state); const selected = [state.player.hand[0].uid, state.player.hand[2].uid];
    const result = applyMulligan(state, [...selected, selected[0]], createSeededRng(19));
    expect(result).toEqual(applyMulligan(state, [...selected].reverse(), createSeededRng(19)));
    expect(state).toEqual(snapshot); expect(result.state.mulliganDone).toBe(true);
    expect(result.state.player.hand).toHaveLength(4); expect(result.state.player.deck).toHaveLength(6);
    expect(result.state.player.hand.slice(0, 2)).toEqual([state.player.hand[1], state.player.hand[3]]);
    expect(result.state.player.hand.every(card => !selected.includes(card.uid))).toBe(true);
    expect(inventory(result.state)).toEqual(inventory(state)); expect(result.state.nextUid).toBe(state.nextUid);
    expect(result.events).toEqual(result.state.player.hand.slice(2).map(card => ({ type: 'CARD_DRAWN', side: 'player', cardUid: card.uid, defId: card.defId })));
    expect(result.state.enemy).toEqual(state.enemy); expect(result.state.player.energy).toBe(state.player.energy);
  });
  it('allows keeping the complete hand once and remains backwards compatible without mulligan', () => {
    const state = opening(); const kept = applyMulligan(state, []);
    expect(kept).toEqual({ state: { ...state, mulliganDone: true }, events: [] });
    expect(() => applyMulligan(kept.state, [])).toThrow(IllegalActionError);
    for (const mulliganDone of [undefined, false, true]) {
      const direct = { ...state, mulliganDone };
      expect(() => reduceBattle(direct, { type: 'PLAY_CARD', cardUid: direct.player.hand[3].uid })).not.toThrow();
    }
    expect(createBattle(ENCOUNTERS[0]).state.mulliganDone).toBe(false);
  });
  it.each([
    { turn: 2 }, { activeSide: 'enemy' }, { mulliganDone: true }, { phase: 'ended' },
  ] as const)('refuses invalid battle timing: %j', patch => {
    const state = { ...opening(), ...patch }; const snapshot = structuredClone(state);
    expect(() => applyMulligan(state, [])).toThrow(IllegalActionError); expect(state).toEqual(snapshot);
  });
  it('refuses played cards and UIDs outside the current hand atomically', () => {
    const state = opening(); const snapshot = structuredClone(state);
    expect(() => applyMulligan(state, [state.player.hand[0].uid, state.player.deck[0].uid])).toThrow(IllegalActionError);
    expect(() => applyMulligan(state, ['missing'])).toThrow(IllegalActionError); expect(state).toEqual(snapshot);
    state.player.cardsPlayedThisBattle = 1;
    expect(() => applyMulligan(state, [])).toThrow(IllegalActionError);
  });
  it.each([0, 1, 2, 3])('reuses returned cards only as needed when remaining deck size is %i', size => {
    const state = opening(); state.player.hand.forEach(card => { card.defId = high; });
    state.player.deck = cards('small', Array<string>(size).fill(high));
    const selected = state.player.hand.map(card => card.uid);
    const result = applyMulligan(state, selected, () => 0.999);
    expect(result.state.player.hand).toHaveLength(4); expect(result.state.player.deck).toHaveLength(size);
    expect(result.state.player.hand.filter(card => selected.includes(card.uid))).toHaveLength(4 - size);
    expect(inventory(result.state)).toEqual(inventory(state));
    expect(result.state.player.fatigueCount).toBe(0); expect(result.events).toHaveLength(4);
  });
  it('preserves the sole low-cost card even when it was selected and all fresh draws are expensive', () => {
    const state = opening(); state.player.deck.forEach(card => { card.defId = high; });
    const result = applyMulligan(state, state.player.hand.map(card => card.uid), createSeededRng(12));
    expect(result.state.player.hand.some(card => card.defId === low)).toBe(true);
    expect(inventory(result.state)).toEqual(inventory(state));
    expect(result.events.map(event => event.type === 'CARD_DRAWN' && event.cardUid)).toEqual(result.state.player.hand.map(card => card.uid));
  });
  it('chooses an unreturned low-cost card when available and never replaces a kept card', () => {
    const state = opening(); const selected = state.player.hand.map(card => card.uid);
    state.player.deck = cards('fresh', [high, high, high, high, low]);
    const result = applyMulligan(state, selected, () => 0.999);
    expect(result.state.player.hand.some(card => card.uid === 'fresh_4')).toBe(true);
    expect(result.state.player.hand.every(card => !selected.includes(card.uid))).toBe(true);
    const kept = applyMulligan(state, selected.slice(0, 3), () => 0.999);
    expect(kept.state.player.hand[0]).toEqual(state.player.hand[3]);
  });
  it('supports a complete replacement deterministically over many seeds', () => {
    for (let seed = 0; seed < 64; seed++) {
      const state = opening(); const selected = state.player.hand.map(card => card.uid);
      const result = applyMulligan(state, selected, createSeededRng(seed));
      expect(result).toEqual(applyMulligan(state, selected, createSeededRng(seed)));
      expect(result.state.player.hand.some(card => getCardCost(result.state, 'player', card) <= 2)).toBe(true);
      expect(result.state.player.hand.every(card => !selected.includes(card.uid))).toBe(true);
      expect(inventory(result.state)).toEqual(inventory(state));
    }
  });
});
