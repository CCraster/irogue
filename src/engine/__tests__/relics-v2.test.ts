import { describe, expect, it } from 'vitest';
import { createBattle, reduceBattle } from '../reducer';
import { ENCOUNTERS, ENCOUNTERS_BY_ID } from '../encounters';
import { RELICS } from '../relics';
import { addUnit, endTurn, fixture, nextOwnTurn, play } from './helpers';
import type { BattleResult } from '../types';
const triggered = (result: BattleResult, relicId: string) => expect(result.events).toContainEqual({ type: 'RELIC_TRIGGERED', relicId });

describe('six additional relics', () => {
  it('has twenty-seven distinct definitions', () => { expect(RELICS).toHaveLength(27); expect(new Set(RELICS.map(relic => relic.id)).size).toBe(27); });
  it('buffs summoned rush cards and tokens and excludes enemies and non-rush units', () => {
    const relic = 'relic_rush_atk_plus_1'; const state = fixture([relic]);
    const card = play(state, 'unit_rush_1_1'); expect(card.state.player.board[0].attack).toBe(3); triggered(card, relic);
    const tokens = play(state, 'spell_spawn_three_4'); expect(tokens.state.player.board.map(unit => unit.attack)).toEqual([2, 2, 2]);
    expect(tokens.events.filter(event => event.type === 'RELIC_TRIGGERED')).toHaveLength(3);
    const power = reduceBattle(state, { type: 'USE_HERO_POWER' }); expect(power.state.player.board[0].attack).toBe(2); triggered(power, relic);
    expect(play(state, 'unit_van_2_3').events.some(event => event.type === 'RELIC_TRIGGERED')).toBe(false);
    state.activeSide = 'enemy'; expect(play(state, 'unit_rush_1_1').state.enemy.board[0].attack).toBe(2);
  });
  it('adds two taunt health and stacks with the original unit health relic', () => {
    const relic = 'relic_taunt_hp_plus_2'; const state = fixture([relic, 'relic_unit_hp_plus_1']);
    const card = play(state, 'unit_taunt_1_3'); expect(card.state.player.board[0]).toMatchObject({ health: 6, maxHealth: 6 }); triggered(card, relic);
    expect(play(state, 'unit_van_2_3').state.player.board[0].health).toBe(4);
    state.activeSide = 'enemy'; expect(play(state, 'unit_taunt_1_3').state.enemy.board[0].health).toBe(3);
  });
  it('also affects taunt tokens summoned by lethal prevention', () => {
    const state = fixture(['relic_taunt_hp_plus_2', 'relic_cheat_death']); state.player.hp = 1;
    const result = play(state, 'spell_dmg_1_2', { kind: 'hero', side: 'player' });
    expect(result.state.player.board.map(unit => unit.maxHealth)).toEqual([4, 4]);
    expect(result.events.filter(event => event.type === 'RELIC_TRIGGERED' && event.relicId === 'relic_taunt_hp_plus_2')).toHaveLength(2);
  });
  it('draws once per battle at opening and stacks with the turn-start draw relic', () => {
    const relic = 'relic_battle_start_draw'; const first = createBattle(ENCOUNTERS[0], { relicIds: [relic] });
    expect(first.state.player.hand).toHaveLength(5); expect(first.state.enemy.hand).toHaveLength(3); triggered(first, relic);
    const next = reduceBattle(endTurn(first.state), { type: 'END_TURN' }); expect(next.state.player.hand).toHaveLength(6);
    expect(next.events.some(event => event.type === 'RELIC_TRIGGERED' && event.relicId === relic)).toBe(false);
    expect(createBattle(ENCOUNTERS[0], { relicIds: [relic, 'relic_extra_draw'] }).state.player.hand).toHaveLength(6);
  });
  it.each(['spell_spawn_two_3', 'spell_spawn_three_4', 'spell_aoe_heavy_5_4'])('prevents overload from %s only for the player', id => {
    const relic = 'relic_overload_immune'; const state = fixture([relic]);
    const result = play(state, id); expect(result.state.player.lockedEnergyNextTurn).toBe(0); triggered(result, relic);
    expect(nextOwnTurn(result.state).player.lockedEnergyThisTurn).toBe(0);
    state.activeSide = 'enemy'; const enemy = play(state, id); expect(enemy.state.enemy.lockedEnergyNextTurn).toBe(1);
    expect(enemy.events.some(event => event.type === 'RELIC_TRIGGERED')).toBe(false);
  });
  it('heals once for each player death, includes tokens, and caps at maximum health', () => {
    const relic = 'relic_death_heal'; const state = fixture([relic]); state.player.hp = 20;
    addUnit(state, 'token_rush_1_1'); addUnit(state, 'unit_rush_1_1'); state.activeSide = 'enemy';
    const result = play(state, 'spell_aoe_3_2'); expect(result.state.player.hp).toBe(22);
    expect(result.events.filter(event => event.type === 'RELIC_TRIGGERED' && event.relicId === relic)).toHaveLength(2);
    state.player.hp = 30; expect(play(state, 'spell_aoe_3_2').state.player.hp).toBe(30);
    const enemy = fixture([relic]); enemy.player.hp = 20; const unit = addUnit(enemy, 'unit_rush_1_1', 'enemy');
    expect(play(enemy, 'spell_destroy_5', { kind: 'unit', uid: unit.uid }).state.player.hp).toBe(20);
  });
  it('resolves death healing together with a healing death effect', () => {
    const state = fixture(['relic_death_heal']); state.player.hp = 20;
    const unit = addUnit(state, 'unit_taunt_death_heal_5_3_6'); state.activeSide = 'enemy';
    expect(play(state, 'spell_destroy_5', { kind: 'unit', uid: unit.uid }).state.player.hp).toBe(26);
  });
  it('randomly buffs exactly one ally at player turn end and emits the relic before its buff', () => {
    const relic = 'relic_end_turn_buff'; const state = fixture([relic]); addUnit(state, 'unit_van_2_3'); addUnit(state, 'unit_van_2_3');
    const first = reduceBattle(state, { type: 'END_TURN' }, () => 0); const last = reduceBattle(state, { type: 'END_TURN' }, () => 0.99);
    expect(first.state.player.board.map(unit => [unit.attack, unit.health])).toEqual([[3, 4], [2, 3]]);
    expect(last.state.player.board.map(unit => [unit.attack, unit.health])).toEqual([[2, 3], [3, 4]]); triggered(first, relic);
    expect(first.events.findIndex(event => event.type === 'RELIC_TRIGGERED')).toBeLessThan(first.events.findIndex(event => event.type === 'UNIT_BUFFED'));
    expect(reduceBattle(first.state, { type: 'END_TURN' }).events.some(event => event.type === 'RELIC_TRIGGERED')).toBe(false);
    expect(reduceBattle(fixture([relic]), { type: 'END_TURN' }).events.some(event => event.type === 'RELIC_TRIGGERED')).toBe(false);
  });
});

describe('elite encounters', () => {
  it('retains the legacy encounter and sets the current elite stats', () => {
    expect(ENCOUNTERS).toHaveLength(22);
    expect(ENCOUNTERS_BY_ID.enc_elite_deadlock).toMatchObject({ stage: 5, maxHp: 28, heroPowerCooldown: 2, heroPowerId: 'freeze_and_ping' });
    expect(ENCOUNTERS_BY_ID.enc_elite_split_brain).toMatchObject({ stage: 6, isElite: true, maxHp: 32, heroPowerCooldown: 2, heroPowerId: 'summon_taunt_heal' });
  });
  it('freezes one randomly chosen player unit and deals two hero damage, even with no units', () => {
    const state = fixture(); state.encounterId = 'enc_elite_deadlock'; state.activeSide = 'enemy';
    addUnit(state, 'unit_van_2_3', 'player'); addUnit(state, 'unit_van_2_3', 'player');
    const first = reduceBattle(state, { type: 'USE_HERO_POWER' }, () => 0); const last = reduceBattle(state, { type: 'USE_HERO_POWER' }, () => 0.99);
    expect(first.state.player.hp).toBe(28); expect(first.state.player.board.map(unit => unit.frozenTurns)).toEqual([1, 0]);
    expect(last.state.player.board.map(unit => unit.frozenTurns)).toEqual([0, 1]);
    state.player.board = []; expect(reduceBattle(state, { type: 'USE_HERO_POWER' }).state.player.hp).toBe(28);
  });
  it('summons a taunt and heals its own hero by two up to its maximum', () => {
    const state = fixture(); state.encounterId = 'enc_elite_split_brain'; state.activeSide = 'enemy'; state.enemy.maxHp = 34; state.enemy.hp = 30;
    const result = reduceBattle(state, { type: 'USE_HERO_POWER' });
    expect(result.state.enemy.hp).toBe(32); expect(result.state.enemy.board[0]).toMatchObject({ defId: 'token_taunt_2_2', hasTaunt: true, attack: 2, health: 2 });
    state.enemy.hp = 33; expect(reduceBattle(state, { type: 'USE_HERO_POWER' }).state.enemy.hp).toBe(34);
    for (let i = 0; i < 5; i++) addUnit(state, 'unit_van_2_3', 'enemy');
    const full = reduceBattle(state, { type: 'USE_HERO_POWER' }); expect(full.state.enemy.board).toHaveLength(5); expect(full.state.enemy.hp).toBe(34);
  });
  it.each(['enc_elite_deadlock', 'enc_elite_split_brain'])('enforces a two-own-turn power cooldown for %s', encounterId => {
    const state = fixture(); state.encounterId = encounterId; state.activeSide = 'enemy';
    let result = reduceBattle(state, { type: 'USE_HERO_POWER' }).state;
    expect(result.enemy.heroPowerCooldownLeft).toBe(2);
    result = nextOwnTurn(result); result.enemy.energy = 10;
    expect(() => reduceBattle(result, { type: 'USE_HERO_POWER' })).toThrow();
    result = nextOwnTurn(result); result.enemy.energy = 10;
    expect(result.enemy.heroPowerCooldownLeft).toBe(0); expect(() => reduceBattle(result, { type: 'USE_HERO_POWER' })).not.toThrow();
  });
});
