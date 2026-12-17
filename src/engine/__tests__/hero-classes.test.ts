import { describe, expect, it } from 'vitest';
import { createBattle, getLegalActions, IllegalActionError, MAX_BOARD_SIZE, reduceBattle } from '../reducer';
import { ENCOUNTERS } from '../encounters';
import type { HeroClassId } from '../types';
import { addUnit, fixture } from './helpers';

const power = { type: 'USE_HERO_POWER' } as const;
const classes: HeroClassId[] = ['concurrency', 'resilience', 'ops'];
describe('class hero powers', () => {
  it.each(classes)('charges two energy and shares use limits for %s', classId => {
    const state = createBattle(ENCOUNTERS[0], { playerClassId: classId }).state;
    expect(getLegalActions(state)).not.toContainEqual(power); expect(() => reduceBattle(state, power)).toThrow(IllegalActionError);
    state.player.energy = 2; const snapshot = structuredClone(state);
    expect(getLegalActions(state)).toContainEqual(power);
    const result = reduceBattle(state, power);
    expect(state).toEqual(snapshot); expect(result.state.player.energy).toBe(0); expect(result.state.player.heroPowerUsedThisTurn).toBe(true);
    expect(result.events.filter(event => event.type === 'HERO_POWER_USED')).toEqual([{ type: 'HERO_POWER_USED', side: 'player' }]);
    result.state.player.energy = 2; expect(() => reduceBattle(result.state, power)).toThrow(IllegalActionError);
  });
  it.each(classes)('retains the hero power discount and enemy skill behavior for %s', playerClassId => {
    const state = fixture(['relic_hero_power_1']); state.playerClassId = playerClassId; state.player.energy = 1;
    const used = reduceBattle(state, power);
    expect(used.state.player.energy).toBe(0); expect(used.events).toContainEqual({ type: 'RELIC_TRIGGERED', relicId: 'relic_hero_power_1' });
    state.activeSide = 'enemy'; const result = reduceBattle(state, power);
    expect(result.state.enemy.board[0].defId).toBe('token_boss_1_1'); expect(result.state.player.board).toEqual(state.player.board);
  });
  it('defaults to a single rush token and rejects summoning into a full board', () => {
    const state = fixture(); delete state.playerClassId;
    const result = reduceBattle(state, power);
    expect(result.state.player.board[0]).toMatchObject({ defId: 'token_rush_1_1', attack: 1, health: 1, hasRush: true, attacksRemaining: 1 });
    for (let i = 0; i < MAX_BOARD_SIZE; i++) addUnit(state, 'unit_van_2_3');
    expect(getLegalActions(state)).not.toContainEqual(power); expect(() => reduceBattle(state, power)).toThrow();
  });
  it('heals one and grants health only to the first living friendly unit', () => {
    const state = fixture(); state.playerClassId = 'resilience'; state.player.hp = 20;
    const first = addUnit(state, 'unit_van_2_3'), second = addUnit(state, 'unit_van_2_3');
    const result = reduceBattle(state, power);
    expect(result.state.player.hp).toBe(21); expect(result.state.player.board).toHaveLength(2);
    expect(result.state.player.board[0]).toMatchObject({ uid: first.uid, attack: 2, health: 4, maxHealth: 4 });
    expect(result.state.player.board[1]).toEqual(second);
    expect(result.events).toContainEqual({ type: 'UNIT_BUFFED', unitUid: first.uid, attackDelta: 0, healthDelta: 1 });
    state.player.board[0].health = 0;
    const living = reduceBattle(state, power);
    expect(living.events).toContainEqual({ type: 'UNIT_BUFFED', unitUid: second.uid, attackDelta: 0, healthDelta: 1 });
  });
  it('heals two with an empty board and clamps healing to the real maximum health', () => {
    const state = fixture(); state.playerClassId = 'resilience'; state.player.maxHp = 26; state.player.hp = 20;
    expect(reduceBattle(state, power).state.player.hp).toBe(22);
    state.player.hp = 25;
    const capped = reduceBattle(state, power); expect(capped.state.player.hp).toBe(26);
    expect(capped.events).toContainEqual({ type: 'HEAL_APPLIED', target: { kind: 'hero', side: 'player' }, amount: 1, remainingHp: 26 });
    for (let i = 0; i < MAX_BOARD_SIZE; i++) addUnit(state, 'unit_van_2_3');
    expect(getLegalActions(state)).toContainEqual(power); expect(reduceBattle(state, power).state.player.board[0].maxHealth).toBe(4);
  });
  it('damages the lowest-health enemy with stable ties and settles the kill', () => {
    const state = fixture(); state.playerClassId = 'ops';
    addUnit(state, 'unit_taunt_3_2_5', 'enemy');
    const first = addUnit(state, 'unit_rush_1_1', 'enemy'); const tied = addUnit(state, 'unit_rush_1_1', 'enemy');
    const result = reduceBattle(state, power);
    expect(result.events).toContainEqual({ type: 'DAMAGE_DEALT', target: { kind: 'unit', uid: first.uid }, amount: 2, source: 'hero_power', remainingHp: -1 });
    expect(result.state.enemy.board.map(unit => unit.uid)).toContain(tied.uid);
    expect(result.state.enemy.board.map(unit => unit.uid)).not.toContain(first.uid); expect(result.state.enemy.hp).toBe(state.enemy.hp);
  });
  it('breaks a selected shield, resolves death effects and can defeat an empty-board hero', () => {
    const state = fixture(); state.playerClassId = 'ops'; const target = addUnit(state, 'unit_shield_2_2', 'enemy');
    const shielded = reduceBattle(state, power); expect(shielded.state.enemy.board[0]).toMatchObject({ health: 2, hasShield: false });
    expect(shielded.events).toContainEqual({ type: 'SHIELD_BROKEN', unitUid: target.uid, side: 'enemy' });
    state.enemy.board = []; const dead = addUnit(state, 'enemy_mem_leak_3_2_4', 'enemy'); dead.health = 2;
    const killed = reduceBattle(state, power); expect(killed.state.enemy.board.map(unit => unit.defId)).toEqual(['token_boss_1_1']);
    state.enemy.board = []; state.enemy.hp = 2;
    const won = reduceBattle(state, power); expect(won.state).toMatchObject({ phase: 'ended', winner: 'player' });
    expect(won.events.at(-1)).toMatchObject({ type: 'BATTLE_ENDED', winner: 'player' });
  });
  it('can use non-summoning powers while the friendly board is full', () => {
    const state = fixture(); for (let i = 0; i < MAX_BOARD_SIZE; i++) addUnit(state, 'unit_van_2_3');
    for (const playerClassId of ['resilience', 'ops'] as const) {
      state.playerClassId = playerClassId; expect(getLegalActions(state)).toContainEqual(power);
      expect(reduceBattle(state, power).state.player.board).toHaveLength(MAX_BOARD_SIZE);
    }
  });
});
