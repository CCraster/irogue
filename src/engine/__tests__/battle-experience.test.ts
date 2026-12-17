import { describe, expect, it } from 'vitest';
import { getEnemyNextIntent } from '../ai';
import { CARDS_BY_ID } from '../cards';
import { createBattle, computeCardTargetPreview, reduceBattle } from '../reducer';
import { ENCOUNTERS } from '../encounters';
import { isBattleState } from '../snapshot';
import { fixture, addCard, addUnit, play } from './helpers';
import type { Side } from '../types';

describe('discard history and compatible snapshots', () => {
  it('initializes empty history and accepts old snapshots without it', () => {
    const state = createBattle(ENCOUNTERS[0]).state;
    expect(state.player.discardPile).toEqual([]); expect(isBattleState(state)).toBe(true);
    delete state.player.discardPile; delete state.enemy.discardPile; expect(isBattleState(state)).toBe(true);
  });
  it.each(['player', 'enemy'] as Side[])('records played cards, non-token deaths and burns for %s', side => {
    const state = fixture(); state.activeSide = side;
    const uid = addCard(state, 'unit_rush_1_1', side);
    const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid: uid });
    expect(result.state[side].discardPile).toContainEqual({ uid, defId: 'unit_rush_1_1' });
    expect(state[side].discardPile).toEqual([]);
    const unit = result.state[side].board[0]; result.state.activeSide = side === 'player' ? 'enemy' : 'player';
    addUnit(result.state, 'token_rush_1_1', side);
    const dead = play(result.state, 'spell_aoe_3_2').state;
    expect(dead[side].discardPile).toContainEqual({ uid: unit.uid, defId: unit.defId });
    expect(dead[side].discardPile?.some(c => CARDS_BY_ID[c.defId].isToken)).toBe(false);
    const burn = fixture(); burn.activeSide = side;
    for (let i = 0; i < 7; i++) addCard(burn, 'unit_van_2_3');
    const burned = play(burn, 'spell_draw_2');
    expect(burned.events.filter(e => e.type === 'CARD_BURNED')).toHaveLength(1);
    expect(burned.state[side].discardPile).toHaveLength(2);
  });
  it('keeps upgrade and cost data, validates history entries and unique identities', () => {
    const state = createBattle(ENCOUNTERS[0]).state; state.player.energy = 10;
    const card = state.player.hand[0]; card.upgraded = true; card.costModifier = -1;
    const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid: card.uid });
    expect(result.state.player.discardPile?.[0]).toEqual(card); expect(isBattleState(result.state)).toBe(true);
    for (const value of [null, {}, [{ ...card, defId: 'missing' }], [{ ...card, upgraded: 'yes' }], [card, card]]) {
      const invalid = structuredClone(result.state); Object.assign(invalid.player, { discardPile: value }); expect(isBattleState(invalid)).toBe(false);
    }
  });
  it('records a bounced unit as a death when its owner hand is full', () => {
    const state = fixture(), unit = addUnit(state, 'unit_van_2_3', 'enemy');
    for (let i = 0; i < 8; i++) addCard(state, 'unit_van_2_3', 'enemy');
    const next = play(state, 'spell_bounce_1', { kind: 'unit', uid: unit.uid }).state;
    expect(next.enemy.discardPile).toContainEqual({ uid: unit.uid, defId: unit.defId });
  });
});

describe('deterministic next-turn intent', () => {
  it.each([
    ['spell_aoe_3_2', 'aoe'], ['spell_debuff_draw_1', 'freeze'], ['spell_big_burst_6', 'burst'], ['unit_van_2_3', 'summon'],
  ])('identifies affordable threat %s', (id, kind) => {
    const state = fixture(); state.enemy.maxEnergy = 8; state.enemy.heroPowerCooldownLeft = 3;
    addUnit(state, 'unit_van_2_3'); addCard(state, id, 'enemy');
    const before = structuredClone(state), first = getEnemyNextIntent(state);
    expect(first.kind).toBe(kind); expect(getEnemyNextIntent(state)).toEqual(first); expect(state).toEqual(before);
    expect(first.detail.length).toBeGreaterThan(15);
  });
  it('uses next-turn energy lock and skill cooldown decrement', () => {
    const state = fixture(); state.enemy.maxEnergy = 3; state.enemy.lockedEnergyNextTurn = 3;
    addCard(state, 'spell_aoe_3_2', 'enemy'); addUnit(state, 'unit_van_2_3');
    expect(getEnemyNextIntent(state).kind).toBe('pressure');
    state.enemy.lockedEnergyNextTurn = 0; state.enemy.hand = []; state.enemy.heroPowerCooldownLeft = 1;
    expect(getEnemyNextIntent(state).kind).toBe('skill');
  });
  it('prioritizes approaching phase transition with a per-battle threshold', () => {
    const state = fixture(); state.encounterId = ENCOUNTERS.find(e => e.hasPhaseTwo)!.id;
    state.enemyPhaseTwoHpThreshold = 7; state.enemy.hp = 13;
    expect(getEnemyNextIntent(state)).toMatchObject({ kind: 'phase2', danger: 'high' });
    state.enemyPhaseTwoTriggered = true; expect(getEnemyNextIntent(state).kind).not.toBe('phase2');
  });
  it('excludes unplayable battlecry cards on a full board', () => {
    const state = fixture(); state.enemy.maxEnergy = 9; state.enemy.heroPowerCooldownLeft = 3;
    for (let i = 0; i < 5; i++) addUnit(state, 'unit_van_2_3', 'enemy');
    addUnit(state, 'unit_van_2_3'); addCard(state, 'unit_onplay_freeze_3_2_4', 'enemy');
    expect(getEnemyNextIntent(state).kind).toBe('pressure');
  });
});

describe('card effect preview shares resolution rules', () => {
  it.each([false, true])('includes spell relic, frozen doubling and shield cancellation: shield=%s', shield => {
    const state = fixture(['relic_spell_damage_plus_1', 'relic_class_ops']);
    const unit = addUnit(state, 'unit_van_2_3', 'enemy'); unit.frozenTurns = 1; unit.hasShield = shield;
    const uid = addCard(state, 'spell_freeze_dmg_2'), before = structuredClone(state);
    const preview = computeCardTargetPreview(state, uid, { kind: 'unit', uid: unit.uid });
    expect(preview).toMatchObject({ damageToTarget: shield ? 0 : 6, targetKilled: !shield, targetShieldBroken: shield });
    expect(state).toEqual(before);
  });
  it.each([
    ['spell_debuff_draw_1', '冻结'], ['spell_bounce_1', '回手'], ['spell_destroy_5', '消灭'], ['unit_onplay_freeze_3_2_4', '冻结'],
  ])('previews %s labels including targeted battlecry', (id, label) => {
    const state = fixture(), target = addUnit(state, 'unit_van_2_3', 'enemy'), uid = addCard(state, id);
    expect(computeCardTargetPreview(state, uid, { kind: 'unit', uid: target.uid }).labels).toContain(label);
  });
  it('previews armor, healing, combo damage, hero armor and lethal prevention', () => {
    const state = fixture(['relic_cheat_death']); state.player.hp = 1;
    let uid = addCard(state, 'spell_idempotent_3');
    expect(computeCardTargetPreview(state, uid, { kind: 'hero', side: 'player' }).armor).toBe(4);
    uid = addCard(state, 'unit_onplay_heal_4_3_4');
    expect(computeCardTargetPreview(state, uid, { kind: 'hero', side: 'player' }).healing).toBe(5);
    uid = addCard(state, 'spell_dmg_1_2');
    expect(computeCardTargetPreview(state, uid, { kind: 'hero', side: 'player' }).targetKilled).toBe(false);
    state.enemy.hp = 1; state.enemy.armor = 2;
    expect(computeCardTargetPreview(state, uid, { kind: 'hero', side: 'enemy' })).toMatchObject({ damageToTarget: 2, targetKilled: false });
  });
  it('rejects unavailable cards and invalid targets without mutating state', () => {
    const state = fixture(), uid = addCard(state, 'spell_freeze_dmg_2'), before = structuredClone(state);
    expect(() => computeCardTargetPreview(state, 'missing', { kind: 'hero', side: 'enemy' })).toThrow();
    expect(() => computeCardTargetPreview(state, uid, { kind: 'hero', side: 'enemy' })).toThrow(); expect(state).toEqual(before);
  });
});

it('previews combo, upgrades and own armor alongside the selected target effect', () => {
  const state = fixture(), unit = addUnit(state, 'unit_van_2_3', 'enemy');
  const bolt = addCard(state, 'spell_dmg_1_2');
  state.player.hand[0].upgraded = true; state.player.cardsPlayedThisTurn = 1;
  expect(computeCardTargetPreview(state, bolt, { kind: 'hero', side: 'enemy' }).damageToTarget).toBe(3);
  const rollback = addCard(state, 'spell_instant_rollback_2');
  expect(computeCardTargetPreview(state, rollback, { kind: 'unit', uid:unit.uid })).toMatchObject({ armor:4,labels:['回手'],targetKilled:false });
});
