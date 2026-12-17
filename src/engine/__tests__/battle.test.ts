import { describe, expect, it } from 'vitest';
import { CARDS_BY_ID, COLLECTIBLE_CARD_IDS, STARTER_DECK_IDS, TOKEN_CARD_IDS } from '../cards';
import { ENCOUNTERS } from '../encounters';
import { createBattle, createSeededRng, getCardCost, getLegalActions, getValidTargets, IllegalActionError,
  MAX_BOARD_SIZE, recomputeAuras, reduceBattle } from '../reducer';
import { addCard, addUnit, attack, endTurn, fixture, nextOwnTurn, play } from './helpers';

describe('configuration and initialization', () => {
  it('contains exactly the configured collectible, initial, and token sets', () => {
    expect(COLLECTIBLE_CARD_IDS).toHaveLength(76);
    expect(STARTER_DECK_IDS).toHaveLength(12);
    expect(TOKEN_CARD_IDS).toHaveLength(6);
    expect(new Set([...COLLECTIBLE_CARD_IDS, ...TOKEN_CARD_IDS]).size).toBe(82);
    for (const encounter of ENCOUNTERS) {
      expect(encounter.deckCardIds.length).toBeGreaterThanOrEqual(12);
      expect(encounter.deckCardIds.length).toBeLessThanOrEqual(16);
      expect(encounter.deckCardIds.every(id => CARDS_BY_ID[id])).toBe(true);
    }
  });
  it('deals three cards per side then draws at first player turn', () => {
    const { state, events } = createBattle(ENCOUNTERS[0]);
    expect(state.player.hand).toHaveLength(4);
    expect(state.enemy.hand).toHaveLength(3);
    expect(state.player.deck).toHaveLength(8);
    expect(state.player.energy).toBe(1);
    expect(events.filter(event => event.type === 'CARD_DRAWN')).toHaveLength(7);
    const uids = [...state.player.deck, ...state.player.hand, ...state.enemy.deck, ...state.enemy.hand].map(card => card.uid);
    expect(new Set(uids).size).toBe(uids.length);
  });
  it('replays seeded initialization identically', () => {
    const first = createBattle(ENCOUNTERS[0], { rng: createSeededRng(55) });
    expect(createBattle(ENCOUNTERS[0], { rng: createSeededRng(55) })).toEqual(first);
    expect(createBattle(ENCOUNTERS[0], { rng: createSeededRng(56) }).state.player.deck).not.toEqual(first.state.player.deck);
  });
});

describe('turns, energy, draw', () => {
  it('grows energy once per own turn to ten', () => {
    let state = fixture();
    for (let i = 0; i < 15; i++) state = nextOwnTurn(state);
    expect(state.player.maxEnergy).toBe(10);
    expect(state.player.energy).toBe(10);
  });
  it('locks overload only on the next own turn and clears it after that', () => {
    let state = play(fixture(), 'spell_spawn_two_3').state;
    expect(state.player.energy).toBe(7);
    expect(state.player.lockedEnergyNextTurn).toBe(1);
    state = nextOwnTurn(state);
    expect(state.player.lockedEnergyThisTurn).toBe(1);
    expect(state.player.energy).toBe(1);
    expect(state.player.lockedEnergyNextTurn).toBe(0);
    state = nextOwnTurn(state);
    expect(state.player.lockedEnergyThisTurn).toBe(0);
    expect(state.player.energy).toBe(3);
  });
  it('burns cards above eight without increasing fatigue', () => {
    const state = fixture();
    for (let i = 0; i < 7; i++) addCard(state, 'unit_van_2_3');
    const result = play(state, 'spell_draw_2');
    expect(result.state.player.hand).toHaveLength(8);
    expect(result.events.filter(event => event.type === 'CARD_BURNED')).toHaveLength(1);
    expect(result.state.player.fatigueCount).toBe(0);
  });
  it('increments fatigue for each empty draw, including multiple draws in a spell', () => {
    const state = fixture(); state.player.deck = [];
    const result = play(state, 'spell_draw_2');
    expect(result.state.player.hp).toBe(27);
    expect(result.state.player.fatigueCount).toBe(2);
    expect(result.events.filter(event => event.type === 'FATIGUE_DAMAGE').map(event => event.amount)).toEqual([1, 2]);
  });
  it('clears temporary discounts at the end of their owner turn', () => {
    const state = fixture(); const cardUid = addCard(state, 'unit_tank_6_4_8');
    state.player.hand[0].costModifier = -1;
    state.player.hand[0].tempCostDiscountThisTurn = 3;
    expect(getCardCost(state, 'player', state.player.hand[0])).toBe(2);
    const next = nextOwnTurn(state);
    expect(getCardCost(next, 'player', next.player.hand.find(card => card.uid === cardUid)!)).toBe(5);
  });
  it('announces fatigue defeat exactly once and stops the draw loop', () => {
    const state = fixture(); state.player.hp = 1; state.player.deck = [];
    const result = play(state, 'spell_draw_2');
    expect(result.state.winner).toBe('enemy');
    expect(result.events.filter(event => event.type === 'BATTLE_ENDED')).toHaveLength(1);
    expect(result.state.player.fatigueCount).toBe(1);
  });
});

describe('combat legality', () => {
  it('allows newly summoned rush to attack a unit but never the opposing hero', () => {
    let state = fixture(); const defender = addUnit(state, 'unit_van_2_3', 'enemy');
    state = play(state, 'unit_rush_1_1').state;
    const attacker = state.player.board[0];
    expect(attacker.attacksRemaining).toBe(1);
    expect(getValidTargets(state, { type: 'ATTACK', attackerUid: attacker.uid })).toEqual([{ kind: 'unit', uid: defender.uid }]);
    expect(() => reduceBattle(state, attack(attacker.uid, { kind: 'hero', side: 'enemy' }))).toThrow(IllegalActionError);
    expect(reduceBattle(state, attack(attacker.uid, { kind: 'unit', uid: defender.uid })).state.enemy.board[0].health).toBe(1);
  });
  it('allows rush to attack the hero on its next own turn', () => {
    const state = nextOwnTurn(play(fixture(), 'unit_rush_1_1').state);
    const result = reduceBattle(state, attack(state.player.board[0].uid, { kind: 'hero', side: 'enemy' }));
    expect(result.state.enemy.hp).toBe(14);
  });
  it('prevents non-rush from attacking in its summoning turn', () => {
    const state = play(fixture(), 'unit_van_2_3').state;
    expect(state.player.board[0].attacksRemaining).toBe(0);
    expect(getValidTargets(state, { type: 'ATTACK', attackerUid: state.player.board[0].uid })).toEqual([]);
  });
  it('restricts both sides to taunt and lets spells bypass it', () => {
    const state = fixture(); const attacker = addUnit(state, 'unit_van_2_3');
    const taunt = addUnit(state, 'unit_taunt_1_3', 'enemy'); addUnit(state, 'unit_van_2_3', 'enemy');
    expect(getValidTargets(state, { type: 'ATTACK', attackerUid: attacker.uid })).toEqual([{ kind: 'unit', uid: taunt.uid }]);
    expect(() => reduceBattle(state, attack(attacker.uid, { kind: 'hero', side: 'enemy' }))).toThrow(IllegalActionError);
    expect(play(state, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' }).state.enemy.hp).toBe(14);
    state.activeSide = 'enemy'; const enemyAttacker = state.enemy.board[1]; addUnit(state, 'unit_taunt_1_3', 'player');
    expect(getValidTargets(state, { type: 'ATTACK', attackerUid: enemyAttacker.uid })).toHaveLength(1);
  });
  it('breaks shield without damage then damages on a later hit', () => {
    const state = fixture(); const unit = addUnit(state, 'unit_shield_2_2', 'enemy');
    const result = play(state, 'spell_dmg_1_2', { kind: 'unit', uid: unit.uid });
    expect(result.state.enemy.board[0].health).toBe(2);
    expect(result.events.some(event => event.type === 'SHIELD_BROKEN')).toBe(true);
    expect(result.events.some(event => event.type === 'DAMAGE_DEALT')).toBe(false);
    expect(play(result.state, 'spell_dmg_1_2', { kind: 'unit', uid: unit.uid }).state.enemy.board).toHaveLength(0);
  });
  it('deals simultaneous retaliation even if the defender dies', () => {
    const state = fixture(); const a = addUnit(state, 'unit_van_2_3'); const b = addUnit(state, 'unit_rush_1_1', 'enemy');
    const result = reduceBattle(state, attack(a.uid, { kind: 'unit', uid: b.uid }));
    expect(result.state.player.board[0].health).toBe(1);
    expect(result.state.enemy.board).toHaveLength(0);
  });
  it('freezes an opposing unit through exactly its next own turn', () => {
    const state = fixture(); const target = addUnit(state, 'unit_tank_6_4_8', 'enemy'); target.hasShield = false;
    let frozen = play(state, 'spell_freeze_dmg_2', { kind: 'unit', uid: target.uid }).state;
    frozen = endTurn(frozen);
    expect(frozen.enemy.board[0].frozenTurns).toBe(1);
    expect(getValidTargets(frozen, { type: 'ATTACK', attackerUid: target.uid })).toEqual([]);
    frozen = endTurn(frozen);
    expect(frozen.enemy.board[0].frozenTurns).toBe(0);
    frozen = endTurn(frozen);
    expect(frozen.enemy.board[0].attacksRemaining).toBe(1);
  });
  it('retains a freeze applied during its owner turn until the next owner turn ends', () => {
    const state = fixture(); const unit = addUnit(state, 'unit_van_2_3');
    unit.frozenTurns = 1; unit.frozenOnTurn = state.turn + 2; unit.attacksRemaining = 0;
    let next = nextOwnTurn(state);
    expect(next.player.board[0].attacksRemaining).toBe(0);
    next = endTurn(next);
    expect(next.player.board[0].frozenTurns).toBe(0);
    next = endTurn(next);
    expect(getValidTargets(next, { type: 'ATTACK', attackerUid: unit.uid })).toContainEqual({ kind: 'hero', side: 'enemy' });
  });
  it('rejects wrong targets, insufficient energy, invalid positions, and ended battles immutably', () => {
    const state = fixture(); const cardUid = addCard(state, 'spell_buff_2');
    const snapshot = structuredClone(state);
    expect(() => reduceBattle(state, { type: 'PLAY_CARD', cardUid, target: { kind: 'hero', side: 'enemy' } })).toThrow(IllegalActionError);
    expect(() => reduceBattle(state, { type: 'PLAY_CARD', cardUid })).toThrow(IllegalActionError);
    expect(state).toEqual(snapshot);
    state.player.energy = 0;
    expect(() => play(state, 'unit_van_2_3')).toThrow(IllegalActionError);
    state.player.energy = 10;
    const unitCard = addCard(state, 'unit_van_2_3');
    expect(() => reduceBattle(state, { type: 'PLAY_CARD', cardUid: unitCard, position: -1 })).toThrow(IllegalActionError);
    state.phase = 'ended'; state.winner = 'enemy';
    expect(getLegalActions(state)).toEqual([]);
    expect(() => endTurn(state)).toThrow(IllegalActionError);
  });
});

describe('board, auras, death effects, and return to hand', () => {
  it('rejects playing a sixth unit and truncates token summons', () => {
    const state = fixture(); for (let i = 0; i < 4; i++) addUnit(state, 'unit_van_2_3');
    const result = play(state, 'spell_spawn_two_3');
    expect(result.state.player.board).toHaveLength(MAX_BOARD_SIZE);
    expect(result.events.filter(event => event.type === 'UNIT_SUMMONED')).toHaveLength(1);
    expect(() => play(result.state, 'unit_van_2_3')).toThrow(IllegalActionError);
  });
  it('supports insertion positions', () => {
    const state = fixture(); addUnit(state, 'unit_van_2_3'); const cardUid = addCard(state, 'unit_rush_1_1');
    const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid, position: 0 });
    expect(result.state.player.board.map(unit => unit.defId)).toEqual(['unit_rush_1_1', 'unit_van_2_3']);
  });
  it('recomputes multiple auras without accumulation and removes them on death', () => {
    let state = fixture(); addUnit(state, 'unit_van_2_3');
    state = play(state, 'unit_aura_atk_3_2_3').state;
    expect(state.player.board.map(unit => unit.attack)).toEqual([3, 2]);
    state = play(state, 'unit_aura_atk_3_2_3').state;
    expect(state.player.board.map(unit => unit.attack)).toEqual([4, 3, 3]);
    recomputeAuras(state); recomputeAuras(state);
    expect(state.player.board.map(unit => unit.attack)).toEqual([4, 3, 3]);
    const aura = state.player.board[1]; state.player.energy = 10;
    state = play(state, 'spell_dmg_1_2', { kind: 'unit', uid: aura.uid }).state;
    expect(state.player.board.map(unit => unit.attack)).toEqual([3, 2]);
  });
  it('frees the dead unit slot before summoning its death token', () => {
    const state = fixture(); const unit = addUnit(state, 'unit_death_summon_4_3_3');
    for (let i = 0; i < 4; i++) addUnit(state, 'unit_van_2_3');
    const result = play(state, 'spell_big_burst_6', { kind: 'unit', uid: unit.uid });
    expect(result.state.player.board).toHaveLength(5);
    expect(result.state.player.board.at(-1)?.defId).toBe('token_copy_2_2');
    const died = result.events.findIndex(event => event.type === 'UNIT_DIED');
    const summoned = result.events.findIndex(event => event.type === 'UNIT_SUMMONED');
    expect(died).toBeLessThan(summoned);
  });
  it('processes chained death effects iteratively and grants kill draw', () => {
    const state = fixture(); addUnit(state, 'unit_death_aoe_4_3_2');
    const target = addUnit(state, 'unit_death_aoe_4_3_2', 'enemy');
    const result = play(state, 'spell_big_burst_6', { kind: 'unit', uid: target.uid });
    expect(result.state.player.board).toHaveLength(0);
    expect(result.state.enemy.board).toHaveLength(0);
    expect(result.events.filter(event => event.type === 'UNIT_DIED')).toHaveLength(2);
    expect(result.events.filter(event => event.type === 'CARD_DRAWN')).toHaveLength(0);
  });
  it('does not grant kill draw for a shielded unit or a hero', () => {
    const state = fixture(); const unit = addUnit(state, 'unit_shield_2_2', 'enemy');
    expect(play(state, 'spell_big_burst_6', { kind: 'unit', uid: unit.uid }).events.some(event => event.type === 'CARD_DRAWN')).toBe(false);
    expect(play(state, 'spell_big_burst_6', { kind: 'hero', side: 'enemy' }).events.some(event => event.type === 'CARD_DRAWN')).toBe(false);
  });
  it('returns a unit with reset stats and discount, removes aura, then allows replay', () => {
    let state = fixture(); addUnit(state, 'unit_van_2_3'); const aura = addUnit(state, 'unit_aura_atk_3_2_3'); recomputeAuras(state);
    const result = play(state, 'spell_bounce_1', { kind: 'unit', uid: aura.uid });
    state = result.state;
    expect(state.player.board[0].attack).toBe(2);
    const card = state.player.hand[0];
    expect(card.defId).toBe('unit_aura_atk_3_2_3'); expect(getCardCost(state, 'player', card)).toBe(2);
    state = reduceBattle(state, { type: 'PLAY_CARD', cardUid: card.uid }).state;
    expect(state.player.board[1].maxHealth).toBe(3);
    expect(result.events.some(event => event.type === 'UNIT_BOUNCED')).toBe(true);
  });
  it('clamps discounted cost at zero', () => {
    const state = fixture(); const unit = addUnit(state, 'unit_rush_1_1');
    const result = play(state, 'spell_bounce_1', { kind: 'unit', uid: unit.uid });
    expect(getCardCost(result.state, 'player', result.state.player.hand[0])).toBe(0);
  });
  it('destroys a returned unit when its owner hand is full and runs death effects', () => {
    const state = fixture(); const unit = addUnit(state, 'unit_death_summon_4_3_3', 'enemy');
    for (let i = 0; i < 8; i++) addCard(state, 'unit_van_2_3', 'enemy');
    const result = play(state, 'spell_bounce_1', { kind: 'unit', uid: unit.uid });
    expect(result.state.enemy.hand).toHaveLength(8);
    expect(result.state.enemy.board.map(item => item.defId)).toEqual(['token_copy_2_2']);
    expect(result.events.some(event => event.type === 'UNIT_DIED')).toBe(true);
    expect(result.events.some(event => event.type === 'UNIT_BOUNCED')).toBe(false);
  });
  it('defaults targeted unit effects to an enemy unit or otherwise its hero', () => {
    const state = fixture(); const target = addUnit(state, 'unit_van_2_3', 'enemy');
    expect(play(state, 'unit_onplay_dmg_3_3_2').state.enemy.board.find(unit => unit.uid === target.uid)?.health).toBe(1);
    expect(play(fixture(), 'unit_onplay_dmg_3_3_2').state.enemy.hp).toBe(14);
  });
  it('buffs only other allies and grants rush without refreshing spent attacks', () => {
    const state = fixture(); const normal = addUnit(state, 'unit_van_2_3', 'player', false);
    const rush = addUnit(state, 'unit_rush_1_1', 'player', false); rush.hasRush = true;
    const result = play(state, 'unit_onplay_buff_all_6_4_5').state;
    expect(result.player.board.find(unit => unit.uid === normal.uid)?.attacksRemaining).toBe(1);
    expect(result.player.board.find(unit => unit.uid === rush.uid)?.attacksRemaining).toBe(0);
    expect(result.player.board.at(-1)?.attack).toBe(4);
    expect(result.player.board.at(-1)?.maxHealth).toBe(5);
  });
  it('preserves input state and previously emitted summon snapshots', () => {
    const input = fixture(); const snapshot = structuredClone(input);
    const first = play(input, 'unit_van_2_3');
    expect(input).toEqual(snapshot);
    const event = first.events.find(item => item.type === 'UNIT_SUMMONED')!;
    play(first.state, 'spell_buff_2', { kind: 'unit', uid: first.state.player.board[0].uid });
    expect(event.unit.attack).toBe(2); expect(event.unit.health).toBe(3);
  });
});

describe('card effect coverage', () => {
  it.each(COLLECTIBLE_CARD_IDS)('resolves legal play and invariants for %s', defId => {
    const state = fixture(); state.player.hp = 15;
    addUnit(state, 'unit_van_2_3'); addUnit(state, 'unit_van_2_3', 'enemy');
    const cardUid = addCard(state, defId);
    const actions = getLegalActions(state).filter(action => action.type === 'PLAY_CARD' && action.cardUid === cardUid);
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) {
      const snapshot = structuredClone(state);
      const result = reduceBattle(state, action);
      expect(state).toEqual(snapshot);
      expect(result.state.player.board.length).toBeLessThanOrEqual(5);
      expect(result.state.player.hand.length).toBeLessThanOrEqual(8);
      expect(result.state.player.energy).toBeGreaterThanOrEqual(0);
      expect(result.events.some(event => event.type === 'CARD_PLAYED')).toBe(true);
    }
  });
  it('applies healing with a maximum-health cap', () => {
    const state = fixture(); state.player.hp = 28;
    const result = play(state, 'unit_onplay_heal_4_3_4');
    expect(result.state.player.hp).toBe(30);
    expect(result.events).toContainEqual({ type: 'HEAL_APPLIED', target: { kind: 'hero', side: 'player' }, amount: 2, remainingHp: 30 });
  });
  it('destroys through shields and freezes every surviving enemy after area damage', () => {
    const state = fixture(); const shielded = addUnit(state, 'unit_shield_taunt_3_2_3', 'enemy');
    addUnit(state, 'unit_tank_6_4_8', 'enemy');
    const frozen = play(state, 'spell_aoe_freeze_4');
    expect(frozen.state.enemy.board.every(unit => unit.frozenTurns === 1)).toBe(true);
    expect(frozen.state.enemy.board.map(unit => unit.health)).toEqual([3, 8]);
    const destroyed = play(state, 'spell_destroy_5', { kind: 'unit', uid: shielded.uid });
    expect(destroyed.state.enemy.board).toHaveLength(1);
    expect(destroyed.events.some(event => event.type === 'SHIELD_BROKEN')).toBe(false);
  });
});
