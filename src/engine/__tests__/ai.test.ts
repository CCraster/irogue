import { describe, expect, it } from 'vitest';
import { chooseAiAction, runAiTurn } from '../ai';
import { createSeededRng, getLegalActions, reduceBattle } from '../reducer';
import { addCard, addUnit, endTurn, fixture } from './helpers';

function enemyFixture() { const state = fixture(); state.activeSide = 'enemy'; return state; }

describe('automated turns', () => {
  it('finds immediate lethal from attacks plus direct damage before normal play', () => {
    const state = enemyFixture(); state.player.hp = 5;
    addUnit(state, 'unit_van_2_3', 'enemy'); addUnit(state, 'unit_rush_1_1', 'enemy');
    addCard(state, 'spell_dmg_1_2', 'enemy'); addCard(state, 'unit_tank_6_4_8', 'enemy');
    const result = runAiTurn(state, createSeededRng(1));
    expect(result.state.winner).toBe('enemy');
    expect(result.actions).not.toContainEqual({ type: 'END_TURN' });
    expect(result.events.some(event => event.type === 'CARD_PLAYED' && event.defId === 'unit_tank_6_4_8')).toBe(false);
  });
  it('removes taunt before attacking the hero in a lethal sequence', () => {
    const state = enemyFixture(); state.player.hp = 4;
    const taunt = addUnit(state, 'unit_taunt_1_3', 'player'); taunt.health = 2;
    addUnit(state, 'unit_tank_6_4_8', 'enemy'); addCard(state, 'spell_dmg_1_2', 'enemy');
    const result = runAiTurn(state, createSeededRng(2));
    expect(result.state.winner).toBe('enemy');
    const play = result.actions.find(action => action.type === 'PLAY_CARD');
    expect(play?.target).toEqual({ kind: 'unit', uid: taunt.uid });
  });
  it('skips empty-board area spells and single-target buffs', () => {
    const state = enemyFixture(); state.enemy.heroPowerUsedThisTurn = true;
    addCard(state, 'spell_aoe_3_2', 'enemy'); addCard(state, 'spell_buff_2', 'enemy');
    const result = runAiTurn(state, createSeededRng(3));
    expect(result.events.some(event => event.type === 'CARD_PLAYED')).toBe(false);
    expect(result.actions.at(-1)).toEqual({ type: 'END_TURN' });
  });
  it('never emits an illegal action and obeys taunt while trading', () => {
    const state = enemyFixture(); addUnit(state, 'unit_tank_6_4_8', 'player'); addUnit(state, 'unit_rush_1_1', 'player');
    addUnit(state, 'unit_van_2_3', 'enemy'); addUnit(state, 'unit_rush_1_1', 'enemy');
    addCard(state, 'unit_onplay_spawn_2_1_1', 'enemy'); addCard(state, 'spell_buff_2', 'enemy');
    const result = runAiTurn(state, createSeededRng(4));
    let replay = state;
    for (const action of result.actions) {
      expect(getLegalActions(replay)).toContainEqual(action);
      replay = reduceBattle(replay, action, createSeededRng(4)).state;
    }
    expect(replay).toEqual(result.state);
    expect(result.state.activeSide).toBe('player');
  });
  it('completes generated turns across all encounters with bounded boards and legal replay', () => {
    for (let stage = 1; stage <= 5; stage++) {
      let state = fixture([], stage); state.player.energy = 2;
      for (let turn = 0; turn < 8 && state.phase === 'playing'; turn++) {
        state = endTurn(state);
        const result = runAiTurn(state, createSeededRng(stage * 100 + turn));
        let replay = state;
        const replayRng = createSeededRng(stage * 100 + turn);
        for (const action of result.actions) {
          expect(getLegalActions(replay)).toContainEqual(action);
          replay = reduceBattle(replay, action, replayRng).state;
        }
        expect(replay).toEqual(result.state);
        state = result.state;
        expect(state.player.board.length).toBeLessThanOrEqual(5);
        expect(state.enemy.board.length).toBeLessThanOrEqual(5);
      }
    }
  });
  it('produces deterministic actions and does not mutate its input', () => {
    const state = enemyFixture(); addCard(state, 'unit_van_2_3', 'enemy'); const snapshot = structuredClone(state);
    expect(runAiTurn(state, createSeededRng(9))).toEqual(runAiTurn(state, createSeededRng(9)));
    expect(state).toEqual(snapshot);
  });
});

it('plays an optional-target buff unit on an empty board', () => {
  const state = fixture(); state.activeSide = 'enemy'; addCard(state, 'unit_onplay_buff_2_2_2', 'enemy');
  const result = runAiTurn(state, () => 0);
  expect(result.state.enemy.board.some(unit => unit.defId === 'unit_onplay_buff_2_2_2')).toBe(true);
});

describe('hero powers and action order', () => {
  it.each([
    ['enc_boss_deadlock', false, undefined, 2], ['enc_boss_deadlock', true, undefined, 4],
    ['enc_incident_pressure', false, undefined, 1], ['enc_5_spike', true, undefined, 2],
    ['enc_boss_abyss', true, 'anti_armor', 3], ['enc_boss_abyss', true, 'anti_spell', 1],
  ] as const)('uses %s with phase=%s mode=%s for lethal before spending energy on a unit', (id, second, mode, amount) => {
    const state = enemyFixture();
    state.encounterId = id; state.enemyPhaseTwoTriggered = second; state.enemyAdaptiveMode = mode;
    state.player.hp = amount + 1; state.player.armor = 1; state.enemy.energy = 2;
    addUnit(state, 'unit_van_2_3', 'enemy');
    addCard(state, 'unit_van_2_3');
    const result = runAiTurn(state, () => 0);
    expect(result.state.winner).toBe('enemy');
    expect(result.actions.map(a => a.type).sort()).toEqual(['ATTACK', 'USE_HERO_POWER']);
  });
  it('includes the attack buff in lethal damage with a single ally', () => {
    const state = enemyFixture();
    state.encounterId = 'enc_boss_abyss'; state.enemyPhaseTwoTriggered = true; state.enemyAdaptiveMode = 'anti_armor';
    state.player.hp = 5; state.enemy.energy = 3;
    addUnit(state, 'unit_rush_1_1', 'player');
    addUnit(state, 'enemy_full_scan_2_1_4', 'enemy');
    addCard(state, 'enemy_retry_storm_3');
    const result = runAiTurn(state, () => 0);
    expect(result.actions.map(a => a.type)).toEqual(['USE_HERO_POWER', 'ATTACK']);
    expect(result.state.winner).toBe('enemy');
  });
  it('prefers a lethal player power and respects its cost and cooldown', () => {
    const state = fixture();
    state.playerClassId = 'ops'; state.enemy.hp = 2; state.player.energy = 2;
    addCard(state, 'unit_van_2_3');
    expect(chooseAiAction(state)).toEqual({ type: 'USE_HERO_POWER' });
    state.player.heroPowerCooldownLeft = 1;
    expect(chooseAiAction(state)?.type).toBe('PLAY_CARD');
    state.player.heroPowerCooldownLeft = 0; state.player.energy = 1;
    expect(chooseAiAction(state)?.type).toBe('END_TURN');
  });
  it('trades to clear a slot before deploying a stronger unit', () => {
    const state = enemyFixture(); state.enemy.energy = 5;
    const attacker = addUnit(state, 'token_boss_1_1', 'enemy');
    for (let i = 0; i < 4; i++) addUnit(state, 'token_boss_1_1', 'enemy', false);
    const defender = addUnit(state, 'unit_taunt_1_3', 'player');
    const cardUid = addCard(state, 'enemy_split_pulse_5_4_5');
    const result = runAiTurn(state, () => 0);
    expect(result.actions[0]).toMatchObject({ type: 'ATTACK', attackerUid: attacker.uid, target: { kind: 'unit', uid: defender.uid } });
    expect(result.actions[1]).toMatchObject({ type: 'PLAY_CARD', cardUid });
    expect(result.state.enemy.board).toHaveLength(5);
  });
  it('can summon then play a newly legal buff in the same turn', () => {
    const state = enemyFixture(); state.enemy.energy = 4;
    addCard(state, 'spell_buff_2');
    expect(runAiTurn(state, () => 0).actions.map(a => a.type)).toEqual(['USE_HERO_POWER', 'PLAY_CARD', 'END_TURN']);
  });
});
