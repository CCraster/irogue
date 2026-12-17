import { describe, expect, it } from 'vitest';
import { CAMPAIGNS } from '../campaigns';
import { ENCOUNTERS_BY_ID } from '../encounters';
import { createBattle, getLegalActions, reduceBattle } from '../reducer';
import { isBattleState } from '../snapshot';
import type { BattleState, HeroClassId, Side } from '../types';
import { addUnit } from './helpers';

const bosses = ['enc_boss_deadlock', 'enc_boss_partition', 'enc_5_spike', 'enc_boss_abyss'];
function battle(id: string, playerClassId: HeroClassId = 'ops') {
  const def = ENCOUNTERS_BY_ID[id];
  const state = createBattle(def, { playerClassId }).state;
  state.enemy.hp = def.phaseTwoHpThreshold! + 2;
  state.player.hand[0].defId = 'spell_dmg_1_2';
  return state;
}
function unit(state: BattleState, id: string, side: Side = 'player') {
  const result = addUnit(state, id, side);
  result.uid = 'entity_' + (state.nextUid - 1);
  return result;
}
function shift(state: BattleState) {
  const before = structuredClone(state);
  const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid: state.player.hand[0].uid, target: { kind: 'hero', side: 'enemy' } });
  expect(state).toEqual(before);
  expect(isBattleState(JSON.parse(JSON.stringify(result.state)))).toBe(true);
  return result;
}
function power(input: BattleState, roll = 0) {
  const state = structuredClone(input);
  state.activeSide = 'enemy';
  state.enemy.energy = 10;
  return reduceBattle(state, { type: 'USE_HERO_POWER' }, () => roll);
}

describe('campaign finales', () => {
  it('assigns four independent bosses with unique decks and threshold effects', () => {
    expect(CAMPAIGNS.map(c => c.encounterByLayer.l10Boss)).toEqual(bosses);
    const definitions = bosses.map(id => ENCOUNTERS_BY_ID[id]);
    expect(definitions.map(d => d.maxHp)).toEqual([34, 36, 38, 42]);
    expect(definitions.map(d => d.phaseTwoStyle)).toEqual(['deadlock_chains', 'partition_split', 'spike_flood', 'abyss_adaptive']);
    expect(new Set(definitions.map(d => [...d.deckCardIds].sort().join())).size).toBe(4);
    expect(definitions[3].deckCardIds).toHaveLength(16);
  });
  it.each(bosses)('%s shifts exactly once after damage and never on lethal', id => {
    const state = battle(id), def = ENCOUNTERS_BY_ID[id];
    expect(def).toMatchObject({ tier: 'boss', hasPhaseTwo: true, phaseTwoHpThreshold: Math.ceil(def.maxHp / 2) });
    const { state: next, events } = shift(state);
    const index = events.findIndex(e => e.type === 'BOSS_PHASE_SHIFT');
    expect(events[index - 1].type).toBe('DAMAGE_DEALT');
    expect(events[index]).toMatchObject({ encounterId: id, newPhase: 2, phaseTwoStyle: def.phaseTwoStyle });
    expect(events.length).toBeGreaterThan(index + 1);
    next.player.energy = 2;
    next.player.hand[0].defId = 'spell_dmg_1_2';
    expect(shift(next).events.some(e => e.type === 'BOSS_PHASE_SHIFT')).toBe(false);
    state.enemy.hp = 2;
    const lethal = shift(state);
    expect(lethal.state.winner).toBe('player');
    expect(lethal.events.some(e => e.type === 'BOSS_PHASE_SHIFT')).toBe(false);
    expect(lethal.events.at(-1)?.type).toBe('BATTLE_ENDED');
  });
  it('freezes the strongest eligible unit, shortens cooldown and shatters only without a fresh target', () => {
    const state = battle(bosses[0]);
    unit(state, 'token_boss_1_1');
    unit(state, 'unit_van_2_3');
    const frozen = unit(state, 'unit_big_shield_7_5_7');
    frozen.frozenTurns = 1; frozen.attacksRemaining = 0;
    expect(power(state).state.enemy.heroPowerCooldownLeft).toBe(2);
    const next = shift(state).state;
    expect(next.enemy.armor).toBe(3);
    expect(next.player.board.map(u => u.frozenTurns)).toEqual([0, 1, 1]);
    const upgraded = power(next, 0.99).state;
    expect(upgraded.enemy.heroPowerCooldownLeft).toBe(1);
    expect(upgraded.player.hp).toBe(28);
    expect(upgraded.player.board.every(u => u.frozenTurns)).toBe(true);
    upgraded.enemy.heroPowerUsedThisTurn = false; upgraded.enemy.heroPowerCooldownLeft = 0;
    expect(power(upgraded).state.player.hp).toBe(24);
    expect(shift(battle(bosses[0])).state.player.hp).toBe(28);
  });
  it('copies current stats without replaying on-play effects, or buffs a full board', () => {
    const state = battle(bosses[1]);
    unit(state, 'unit_rush_1_1');
    unit(state, 'token_boss_1_1', 'enemy');
    const original = unit(state, 'enemy_split_pulse_5_4_5', 'enemy');
    original.attack = 6; original.health = 3; original.hasShield = false;
    const next = shift(state).state;
    expect(next.enemy.board).toHaveLength(3);
    expect(next.enemy.board[2]).toMatchObject({ attack: 6, health: 3, hasShield: false, attacksRemaining: 0 });
    expect(next.enemy.board[2].uid).not.toBe(original.uid);
    expect(next.player.board).toHaveLength(1);
    while (state.enemy.board.length < 5) unit(state, 'token_boss_1_1', 'enemy');
    expect(shift(state).state.enemy.board.map(u => [u.attack, u.health])).toEqual(state.enemy.board.map(u => [u.attack + 1, u.health + 1]));
  });
  it('summons two guards on an empty board and buffs newly summoned guards before healing', () => {
    const state = battle(bosses[1]);
    expect(power(state).state.enemy.board[0]).toMatchObject({ attack: 2, health: 2, hasTaunt: true });
    const next = shift(state).state;
    expect(next.enemy.board.map(u => u.defId)).toEqual(['token_taunt_2_2', 'token_taunt_2_2']);
    const upgraded = power(next).state;
    expect(upgraded.enemy).toMatchObject({ hp: 20, heroPowerCooldownLeft: 2 });
    expect(upgraded.enemy.board.map(u => [u.attack, u.health])).toEqual([[3, 3], [3, 3], [3, 3]]);
  });
  it('keeps direct damage on a full board even when the summon is blocked', () => {
    const state = battle(bosses[2]);
    while (state.enemy.board.length < 5) unit(state, 'token_boss_1_1', 'enemy');
    expect(getLegalActions({ ...state, activeSide: 'enemy' })).not.toContainEqual({ type: 'USE_HERO_POWER' });
    const next = shift(state).state;
    expect(next.player.hp).toBe(28);
    expect(power(next).state.player.hp).toBe(26);
    state.player.hp = 2;
    const fatal = shift(state);
    expect(fatal.state.winner).toBe('enemy');
    expect(fatal.events.at(-1)?.type).toBe('BATTLE_ENDED');
  });
});

describe('adaptive phase', () => {
  it('starts with rush and locks the first matching mode by priority, even after a reload', () => {
    const state = battle(bosses[3], 'resilience');
    expect(power(state).state.enemy.board[0]).toMatchObject({ attack: 2, health: 1, hasRush: true });
    state.player.armor = 3;
    unit(state, 'unit_rush_1_1'); unit(state, 'unit_van_2_3'); unit(state, 'unit_shield_2_2');
    const result = shift(state);
    expect(result.events).toContainEqual({ type: 'BOSS_PHASE_SHIFT', encounterId: bosses[3], newPhase: 2,
      phaseTwoStyle: 'abyss_adaptive', adaptiveMode: 'anti_swarm' });
    expect(result.state.player.board.map(u => [u.health, u.hasShield])).toEqual([[1, false], [2, false]]);
    expect(result.state.enemy.board[0].defId).toBe('token_taunt_2_2');
    const after = power(JSON.parse(JSON.stringify(result.state))).state;
    expect(after.player.board.map(u => u.health)).toEqual([1]);
    expect(after.enemy.board[1].defId).toBe('token_boss_1_1');
    expect(after.enemyAdaptiveMode).toBe('anti_swarm');
    expect(shift(battle(bosses[3], 'concurrency')).state.enemyAdaptiveMode).toBe('anti_swarm');
    state.player.board = []; state.player.unitsSummonedThisTurn = 2;
    expect(shift(state).state.enemyAdaptiveMode).toBe('anti_swarm');
  });
  it('breaks only the strongest shield and buffs a random ally on subsequent use', () => {
    const state = battle(bosses[3]);
    unit(state, 'unit_shield_2_2'); unit(state, 'unit_big_shield_7_5_7');
    unit(state, 'token_boss_1_1', 'enemy'); unit(state, 'token_boss_1_1', 'enemy');
    const next = shift(state).state;
    expect(next.enemyAdaptiveMode).toBe('anti_armor');
    expect(next.player.board.map(u => u.hasShield)).toEqual([true, false]);
    expect(next.player.hp).toBe(27);
    const after = power(next, 0.99).state;
    expect(after.player.hp).toBe(24);
    expect(after.enemy.board.map(u => [u.attack, u.health])).toEqual([[1, 1], [2, 2]]);
    state.player.board = []; state.player.armor = 3;
    expect(shift(state).state.player.armor).toBe(0);
    expect(shift(battle(bosses[3], 'resilience')).state.enemyAdaptiveMode).toBe('anti_armor');
  });
  it('freezes the strongest then random units, stacks armor and validates mode ownership', () => {
    const state = battle(bosses[3]);
    unit(state, 'token_boss_1_1'); unit(state, 'unit_van_2_3');
    const next = shift(state).state;
    expect(next.enemyAdaptiveMode).toBe('anti_spell');
    expect(next.player.board.map(u => u.frozenTurns)).toEqual([0, 1]);
    expect(next.enemy.armor).toBe(5);
    const after = power(next).state;
    expect(after.player.board[0].frozenTurns).toBe(1);
    expect(after.enemy.armor).toBe(7);
    expect(after.player.hp).toBe(29);
    for (const enemyAdaptiveMode of [undefined, null, 'unknown', ['anti_spell']]) expect(isBattleState({ ...next, enemyAdaptiveMode })).toBe(false);
    expect(isBattleState({ ...state, enemyAdaptiveMode: 'anti_spell' })).toBe(false);
    expect(isBattleState({ ...next, encounterId: bosses[0] })).toBe(false);
    expect(isBattleState({ ...state, encounterId: 'enc_elite_split_brain', enemyPhaseTwoTriggered: true })).toBe(false);
  });
  it('settles phase casualties and death effects after a fatigue draw', () => {
    const state = battle(bosses[3], 'concurrency');
    state.enemy.deck = []; state.enemy.hp = 22;
    unit(state, 'unit_onplay_draw_2_1');
    const result = reduceBattle(state, { type: 'END_TURN' });
    expect(result.state.player.board).toHaveLength(0);
    expect(result.state.player.armor).toBe(1);
    expect(isBattleState(result.state)).toBe(true);
  });
});
