import { describe, expect, it } from 'vitest';
import { RELICS } from '../relics';
import { getCardCost, reduceBattle } from '../reducer';
import { addUnit, endTurn, fixture, nextOwnTurn, play } from './helpers';

describe('relic effects', () => {
  it('has thirty-six relics (6 starters + 24 normal + 6 core)', () => { expect(RELICS).toHaveLength(36); });
  it('discounts player spells to at least zero without changing enemy costs', () => {
    const state = fixture(['relic_spell_discount']);
    expect(getCardCost(state, 'player', { uid: 'card', defId: 'spell_dmg_1_2' })).toBe(0);
    expect(getCardCost(state, 'enemy', { uid: 'card', defId: 'spell_dmg_1_2' })).toBe(1);
    const result = play(state, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' });
    expect(result.state.player.energy).toBe(10);
    expect(result.events).toContainEqual({ type: 'RELIC_TRIGGERED', relicId: 'relic_spell_discount' });
  });
  it('draws an additional player card at turn start only', () => {
    const state = fixture(['relic_extra_draw']);
    const enemyTurn = endTurn(state);
    expect(enemyTurn.enemy.hand).toHaveLength(1);
    const next = endTurn(enemyTurn);
    expect(next.player.hand).toHaveLength(2);
    expect(nextOwnTurn(next).player.hand).toHaveLength(3);
  });
  it.each([0, 1, 2, 3, 4])('reserves two cards after the turn draw with %i cards left beforehand', size => {
    const state = fixture(['relic_extra_draw']);
    state.activeSide = 'enemy'; state.turn = 2; state.player.deck.length = size;
    const result = reduceBattle(state, { type: 'END_TURN' });
    expect(result.state.player.hand).toHaveLength(size === 4 ? 2 : Math.min(size, 1));
    expect(result.state.player.fatigueCount).toBe(size === 0 ? 1 : 0);
    expect(result.events.filter(e => e.type === 'FATIGUE_DAMAGE')).toHaveLength(size === 0 ? 1 : 0);
    expect(result.events.some(e => e.type === 'RELIC_TRIGGERED')).toBe(size === 4);
  });
  it('skips the extra draw when the normal draw fills the hand', () => {
    const state = fixture(['relic_extra_draw']); state.activeSide = 'enemy'; state.turn = 2;
    state.player.hand = state.player.deck.splice(0, 7);
    const result = reduceBattle(state, { type: 'END_TURN' });
    expect(result.state.player.hand).toHaveLength(8);
    expect(result.state.player.deck).toHaveLength(state.player.deck.length - 1);
    expect(result.events.some(e => e.type === 'CARD_BURNED' || e.type === 'RELIC_TRIGGERED')).toBe(false);
  });
  it('starts with two maximum energy and then grows normally', () => {
    const state = fixture(['relic_start_energy']);
    expect(state.player.maxEnergy).toBe(2);
    expect(nextOwnTurn(state).player.maxEnergy).toBe(3);
  });
  it('gives one extra health to player units from cards, tokens, and hero power', () => {
    const state = fixture(['relic_unit_hp_plus_1']);
    expect(play(state, 'unit_van_2_3').state.player.board[0].maxHealth).toBe(4);
    expect(play(state, 'spell_spawn_two_3').state.player.board.map(unit => unit.maxHealth)).toEqual([3, 3]);
    expect(reduceBattle(state, { type: 'USE_HERO_POWER' }).state.player.board[0].maxHealth).toBe(2);
    state.activeSide = 'enemy';
    expect(play(state, 'unit_van_2_3').state.enemy.board[0].maxHealth).toBe(3);
  });
  it('changes player hero power cost to one and permits only one use', () => {
    const state = fixture(['relic_hero_power_1']); state.player.energy = 1;
    expect(state.player.heroPowerCost).toBe(1);
    const result = reduceBattle(state, { type: 'USE_HERO_POWER' });
    expect(result.state.player.energy).toBe(0);
    expect(result.state.player.board[0].defId).toBe('token_rush_1_1');
    expect(() => reduceBattle(result.state, { type: 'USE_HERO_POWER' })).toThrow();
  });
  it('shields the first unit played each turn without consuming the effect on token summons', () => {
    let state = fixture(['relic_first_unit_shield']);
    state = play(state, 'spell_spawn_two_3').state;
    expect(state.player.board.every(unit => !unit.hasShield)).toBe(true);
    state = play(state, 'unit_van_2_3').state;
    expect(state.player.board[2].hasShield).toBe(true);
    state = play(state, 'unit_rush_1_1').state;
    expect(state.player.board[3].hasShield).toBe(false);
    state = nextOwnTurn(state); state.player.energy = 10;
    state = play(state, 'unit_van_2_3').state;
    expect(state.player.board[4].hasShield).toBe(true);
  });
  it('increases every player damage spell by one, including area damage, but excludes unit effects', () => {
    const state = fixture(['relic_spell_damage_plus_1']);
    expect(play(state, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' }).state.enemy.hp).toBe(13);
    expect(play(state, 'unit_onplay_dmg_3_3_2', { kind: 'hero', side: 'enemy' }).state.enemy.hp).toBe(14);
    addUnit(state, 'unit_van_2_3', 'enemy'); addUnit(state, 'unit_van_2_3', 'enemy');
    expect(play(state, 'spell_aoe_3_2').state.enemy.board).toHaveLength(0);
    state.activeSide = 'enemy';
    expect(play(state, 'spell_dmg_1_2', { kind: 'hero', side: 'player' }).state.player.hp).toBe(28);
  });
  it('prevents lethal damage once, sets health to one, and summons two taunts', () => {
    const state = fixture(['relic_cheat_death']); state.player.hp = 2;
    const first = play(state, 'spell_big_burst_6', { kind: 'hero', side: 'player' });
    expect(first.state.phase).toBe('playing');
    expect(first.state.player.hp).toBe(1); expect(first.state.cheatDeathUsed).toBe(true);
    expect(first.state.player.board.map(unit => [unit.defId, unit.hasTaunt])).toEqual([['token_taunt_2_2', true], ['token_taunt_2_2', true]]);
    expect(first.events).toContainEqual({ type: 'RELIC_TRIGGERED', relicId: 'relic_cheat_death' });
    expect(first.events).toContainEqual({ type: 'HEAL_APPLIED', target: { kind: 'hero', side: 'player' }, amount: 0, remainingHp: 1 });
    const second = play(first.state, 'spell_dmg_1_2', { kind: 'hero', side: 'player' });
    expect(second.state.winner).toBe('enemy');
    expect(second.events.some(event => event.type === 'RELIC_TRIGGERED')).toBe(false);
  });
  it('also intercepts lethal fatigue and respects the board limit', () => {
    const state = fixture(['relic_cheat_death']); state.player.hp = 1; state.player.deck = [];
    for (let i = 0; i < 4; i++) addUnit(state, 'unit_van_2_3');
    const result = reduceBattle(endTurn(state), { type: 'END_TURN' });
    expect(result.state.player.hp).toBe(1); expect(result.state.player.board).toHaveLength(5);
    expect(result.state.cheatDeathUsed).toBe(true);
  });
});

describe('encounter powers', () => {
  it.each([1, 2])('summons the small token in encounter %i', stage => {
    const state = fixture([], stage); state.activeSide = 'enemy';
    const result = reduceBattle(state, { type: 'USE_HERO_POWER' });
    expect(result.state.enemy.board[0].defId).toBe('token_boss_1_1');
  });
  it('buffs its own board in the third encounter', () => {
    const state = fixture([], 3); state.activeSide = 'enemy'; addUnit(state, 'unit_van_2_3', 'enemy');
    const result = reduceBattle(state, { type: 'USE_HERO_POWER' });
    expect(result.state.enemy.board[0].attack).toBe(3);
    expect(result.state.enemy.board[0].maxHealth).toBe(4);
  });
  it('deals split damage with injected deterministic selection in the fourth encounter', () => {
    const state = fixture([], 4); state.activeSide = 'enemy'; addUnit(state, 'unit_van_2_3', 'player'); addUnit(state, 'unit_van_2_3', 'player');
    const first = reduceBattle(state, { type: 'USE_HERO_POWER' }, () => 0);
    const second = reduceBattle(state, { type: 'USE_HERO_POWER' }, () => 0.99);
    expect(first.state.player.hp).toBe(29);
    expect(first.state.player.board.map(unit => unit.health)).toEqual([2, 3]);
    expect(second.state.player.board.map(unit => unit.health)).toEqual([3, 2]);
  });
  it('shifts at exactly half health once and upgrades the fifth encounter power', () => {
    let state = fixture([], 5); state.enemy.hp = 21;
    const shift = play(state, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' });
    expect(shift.events).toContainEqual({ type: 'BOSS_PHASE_SHIFT', encounterId: 'enc_5_spike', newPhase: 2, phaseTwoStyle: 'spike_flood' });
    expect(shift.state.enemyPhaseTwoTriggered).toBe(true);
    state = play(shift.state, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' }).state;
    state.activeSide = 'enemy';
    const upgraded = reduceBattle(state, { type: 'USE_HERO_POWER' });
    expect(upgraded.state.enemy.board[0].defId).toBe('token_boss_3_2');
    expect(shift.state.player.hp).toBe(28);
    expect(upgraded.state.enemy.board).toHaveLength(2);
    expect(upgraded.state.player.hp).toBe(26);
    expect(upgraded.events.some(event => event.type === 'BOSS_PHASE_SHIFT')).toBe(false);
  });
  it('uses the small token before the phase shift', () => {
    const state = fixture([], 5); state.activeSide = 'enemy';
    expect(reduceBattle(state, { type: 'USE_HERO_POWER' }).state.enemy.board[0].defId).toBe('token_boss_1_1');
  });
  it('enforces power cooldown in own turns', () => {
    const state = fixture([], 1); state.activeSide = 'enemy';
    let next = reduceBattle(state, { type: 'USE_HERO_POWER' }).state;
    next = nextOwnTurn(next); next.enemy.energy = 10;
    expect(next.enemy.heroPowerCooldownLeft).toBe(1);
    expect(() => reduceBattle(next, { type: 'USE_HERO_POWER' })).toThrow();
    next = nextOwnTurn(next); next.enemy.energy = 10;
    expect(next.enemy.heroPowerCooldownLeft).toBe(0);
    expect(reduceBattle(next, { type: 'USE_HERO_POWER' }).state.enemy.board).toHaveLength(2);
  });
  it('rejects a summon power with a full board', () => {
    const state = fixture(); for (let i = 0; i < 5; i++) addUnit(state, 'unit_van_2_3');
    expect(() => reduceBattle(state, { type: 'USE_HERO_POWER' })).toThrow();
  });
});
