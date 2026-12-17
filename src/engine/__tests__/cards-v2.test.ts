import { describe, expect, it } from 'vitest';
import { CARDS_BY_ID, COLLECTIBLE_CARD_IDS, getEffectiveCardDef, getUpgradeSummary, TOKEN_CARD_IDS } from '../cards';
import { createBattle, getCardCost, getLegalActions, getValidTargets, reduceBattle } from '../reducer';
import { ENCOUNTERS } from '../encounters';
import { addCard, addUnit, fixture, play } from './helpers';
import type { CardEffect } from '../types';

const newUnits: [string, number, number, number, string][] = [
  ['unit_rush_draw_2_2_1', 2, 2, 1, 'swarm'], ['unit_onplay_energy_3_2_3', 3, 2, 4, 'swarm'],
  ['unit_aura_rush_5_3_5', 5, 3, 5, 'swarm'], ['unit_taunt_heal_2_1_4', 2, 1, 4, 'defense'],
  ['unit_shield_draw_3_3_2', 3, 3, 2, 'defense'], ['unit_taunt_death_heal_5_3_6', 5, 3, 6, 'defense'],
  ['unit_big_shield_7_5_7', 7, 5, 7, 'defense'], ['unit_onplay_freeze_3_2_4', 3, 2, 4, 'control'],
  ['unit_onplay_dmg_4_4_3', 4, 4, 3, 'control'], ['unit_onplay_buff_2_2_2', 2, 2, 2, 'data'],
  ['unit_draw_death_3_3_3', 3, 3, 2, 'data'], ['unit_onplay_spawn_4_2_4', 4, 2, 4, 'data'],
  ['unit_death_buff_4_3_4', 4, 3, 4, 'data'], ['unit_mvcc_5_4_5', 5, 4, 5, 'data'],
];
const spellUpgrades: [string, number, CardEffect[]][] = [
  ['spell_dmg_1_2', 0, [{ type: 'damage', amount: 2 }, { type: 'combo_damage', amount: 1 }]],
  ['spell_buff_2', 2, [{ type: 'buff_unit', attack: 3, health: 3 }]],
  ['spell_draw_2', 1, [{ type: 'draw', amount: 2 }]],
  ['spell_aoe_3_2', 3, [{ type: 'damage_all_enemies', amount: 3 }]],
  ['spell_spawn_two_3', 2, [{ type: 'summon', defId: 'token_copy_2_2', count: 2 }]],
  ['spell_team_buff_4', 4, [{ type: 'buff_all_allies', attack: 3, health: 2 }, { type: 'gain_energy', amount: 1 }]],
  ['spell_give_shield_heal_2', 1, [{ type: 'give_shield' }, { type: 'gain_armor_per_shield', amount: 2 }]],
  ['spell_bounce_1', 0, [{ type: 'bounce_unit' }]],
  ['spell_freeze_dmg_2', 2, [{ type: 'damage', amount: 3, doubleIfFrozen: true }, { type: 'freeze_unit' }]],
  ['spell_aoe_freeze_4', 4, [{ type: 'damage_all_enemies', amount: 2 }, { type: 'freeze_all_enemies' }]],
  ['spell_destroy_5', 4, [{ type: 'destroy_unit' }]],
  ['spell_big_burst_6', 6, [{ type: 'damage', amount: 7, doubleIfFrozen: true }]],
  ['spell_spawn_three_4', 3, [{ type: 'summon', defId: 'token_rush_1_1', count: 3 }]],
  ['spell_shield_all_3', 2, [{ type: 'give_shield_all_allies' }]],
  ['spell_dmg_draw_2_1', 2, [{ type: 'damage', amount: 2 }, { type: 'draw', amount: 1 }]],
  ['spell_aoe_heavy_5_4', 5, [{ type: 'damage_all_enemies', amount: 5 }]],
  ['spell_debuff_draw_1', 0, [{ type: 'freeze_unit' }, { type: 'draw', amount: 1 }]],
  ['spell_cas_buff_1', 0, [{ type: 'buff_unit', attack: 2, health: 0 }, { type: 'give_shield' }]],
  ['spell_idempotent_3', 3, [{ type: 'draw', amount: 2 }, { type: 'gain_armor', amount: 6 }]],
  ['spell_tcc_combo_5', 5, [{ type: 'damage_all_enemies', amount: 3 }, { type: 'buff_all_allies', attack: 2, health: 2 }, { type: 'heal_hero', amount: 5 }]],
];
describe('card definitions and upgrades', () => {
  it('has exactly 76 collectibles in the required archetypes and six tokens', () => {
    expect(COLLECTIBLE_CARD_IDS).toHaveLength(76); expect(TOKEN_CARD_IDS).toHaveLength(6);
    expect(Object.fromEntries(['starter', 'swarm', 'defense', 'control', 'data'].map(archetype => [archetype,
      COLLECTIBLE_CARD_IDS.filter(id => CARDS_BY_ID[id].archetype === archetype).length]))).toEqual({ starter: 12, swarm: 17, defense: 17, control: 19, data: 11 });
    expect(new Set([...COLLECTIBLE_CARD_IDS, ...TOKEN_CARD_IDS]).size).toBe(82);
  });
  it.each(Object.keys(CARDS_BY_ID))('validates complete definition %s', id => {
    const card = CARDS_BY_ID[id]; expect(card.id).toBe(id); expect(Number.isInteger(card.cost)).toBe(true); expect(card.cost).toBeGreaterThanOrEqual(0);
    expect(new Set(card.keywords).size).toBe(card.keywords.length);
    expect(['none', 'any_unit', 'enemy_unit', 'ally_unit', 'any_character', 'enemy_character']).toContain(card.targetSpec);
    if (card.type === 'unit') { expect(card.attack).toBeGreaterThan(0); expect(card.health).toBeGreaterThan(0); }
    else expect(card.onPlayEffects!.length).toBeGreaterThan(0);
    for (const effect of [...card.onPlayEffects ?? [], ...card.onDeathEffects ?? []]) {
      if ('amount' in effect) expect(effect.amount).toBeGreaterThan(0);
      if (effect.type === 'summon') { expect(TOKEN_CARD_IDS).toContain(effect.defId); expect(effect.count).toBeGreaterThan(0); }
    }
    expect(!!card.isToken).toBe(TOKEN_CARD_IDS.includes(id));
  });
  it.each(newUnits)('keeps exact base stats for %s', (id, cost, attack, health, archetype) => {
    expect(CARDS_BY_ID[id]).toMatchObject({ type: 'unit', cost, attack, health, archetype });
  });
  it.each(COLLECTIBLE_CARD_IDS.filter(id => CARDS_BY_ID[id].type === 'unit'))('upgrades %s by the unit rules and applies stats in battle', id => {
    const base = structuredClone(CARDS_BY_ID[id]); const upgraded = getEffectiveCardDef(id, true);
    const attackDelta = base.cost >= 5 ? 2 : 1;
    expect(upgraded.attack).toBe(base.attack! + attackDelta); expect(upgraded.health).toBe(base.health! + 1); expect(upgraded.cost).toBe(base.cost);
    const summary = getUpgradeSummary(id); expect(summary.attackDelta).toBe(attackDelta); expect(summary.healthDelta).toBe(1);
    const state = fixture(); const uid = addCard(state, id); state.player.hand[0].upgraded = true;
    const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid: uid }); const unit = result.state.player.board[0];
    expect(unit).toMatchObject({ defId: id, upgraded: true, attack: base.attack! + attackDelta, maxHealth: base.health! + 1 });
    expect(CARDS_BY_ID[id]).toEqual(base);
  });
  it.each(spellUpgrades)('upgrades spell %s predictably and without mutation', (id, cost, effects) => {
    const original = structuredClone(CARDS_BY_ID[id]); const upgraded = getEffectiveCardDef(id, true);
    expect(upgraded.cost).toBe(cost); expect(upgraded.onPlayEffects).toEqual(effects); expect(CARDS_BY_ID[id]).toEqual(original);
    const summary = getUpgradeSummary(id); expect(summary.before).toEqual(original); expect(summary.after).toEqual(upgraded);
    expect(getCardCost(fixture(), 'player', { uid: 'card', defId: id, upgraded: true })).toBe(cost);
    upgraded.keywords.push('rush'); expect(CARDS_BY_ID[id]).toEqual(original);
  });
  it.each(spellUpgrades)('resolves all upgraded spell effects in battle for %s', (id, cost, effects) => {
    const state = fixture(); state.player.hp = 10;
    const ally = addUnit(state, 'unit_tank_6_4_8'); ally.hasShield = false;
    const enemy = addUnit(state, 'unit_tank_6_4_8', 'enemy'); enemy.hasShield = false;
    const cardUid = addCard(state, id); state.player.hand[0].upgraded = true;
    const spec = CARDS_BY_ID[id].targetSpec;
    const target = spec === 'none' ? undefined : { kind: 'unit' as const, uid: spec === 'ally_unit' ? ally.uid : enemy.uid };
    const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid, target });
    expect(result.state.player.energy).toBe(10 - cost + effects.reduce((sum, e) => sum + (e.type === 'gain_energy' ? e.amount : 0), 0));
    const own = result.state.player; const opposing = result.state.enemy;
    for (const effect of effects) switch (effect.type) {
      case 'damage': case 'damage_all_enemies':
        expect(opposing.board[0]?.health ?? 0).toBe(Math.max(0, 8 - effect.amount)); break;
      case 'gain_armor': expect(own.armor).toBe(effect.amount); break;
      case 'gain_armor_per_shield': expect(own.armor).toBe(2); break;
      case 'heal_hero': expect(own.hp).toBe(10 + effect.amount); break;
      case 'draw': expect(own.hand).toHaveLength(effect.amount); break;
      case 'buff_unit': case 'buff_all_allies':
        expect(own.board[0]).toMatchObject({ attack: 4 + effect.attack, health: 8 + effect.health }); break;
      case 'give_shield': case 'give_shield_all_allies': expect(own.board[0].hasShield).toBe(true); break;
      case 'freeze_unit': case 'freeze_all_enemies': expect(opposing.board[0].frozenTurns).toBe(1); break;
      case 'destroy_unit': expect(opposing.board).toHaveLength(0); break;
      case 'bounce_unit': expect(opposing.board).toHaveLength(0); expect(opposing.hand[0]).toMatchObject({ defId: enemy.defId, costModifier: -1 }); break;
      case 'summon': expect(own.board.slice(1).map(unit => unit.defId)).toEqual(Array.from({ length: effect.count }, () => effect.defId)); break;
      case 'on_kill_draw': expect(own.hand).toHaveLength(2); break;
    }
  });
  it('rejects unknown definitions and combines upgrade discounts with relic discounts at zero', () => {
    expect(() => getEffectiveCardDef('unknown')).toThrow(); expect(() => getUpgradeSummary('unknown')).toThrow();
    expect(getCardCost(fixture(['relic_spell_discount']), 'player', { uid: 'card', defId: 'spell_cas_buff_1', upgraded: true })).toBe(0);
  });
});

describe('new card effects', () => {
  it.each([false, true])('summons three rush tokens and locks one energy; upgraded=%s', upgraded => {
    const state = fixture(); const cardUid = addCard(state, 'spell_spawn_three_4'); state.player.hand[0].upgraded = upgraded;
    const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid });
    expect(result.state.player.board.map(unit => [unit.attack, unit.health, unit.hasRush, unit.upgraded])).toEqual(Array.from({ length: 3 }, () => [1, 1, true, undefined]));
    expect(result.state.player.energy).toBe(upgraded ? 7 : 6); expect(result.state.player.lockedEnergyNextTurn).toBe(1);
  });
  it('stops the remaining heal after draw fatigue ends the battle', () => {
    const state = fixture(); state.player.hp = 1; state.player.deck = [];
    const result = play(state, 'spell_idempotent_3');
    expect(result.state).toMatchObject({ phase: 'ended', winner: 'enemy', player: { hp: 0 } });
    expect(result.events.at(-1)?.type).toBe('BATTLE_ENDED');
    expect(result.events.some(event => event.type === 'HEAL_APPLIED')).toBe(false);
  });
  it('gains temporary energy immediately and emits an energy update', () => {
    const state = fixture(); state.player.energy = 3;
    const result = play(state, 'unit_onplay_energy_3_2_3'); expect(result.state.player.energy).toBe(1); expect(result.state.player.maxEnergy).toBe(1);
    expect(result.events).toContainEqual({ type: 'ENERGY_CHANGE', side: 'player', energy: 1, maxEnergy: 1, lockedNextTurn: 0 });
    const next = reduceBattle(reduceBattle(result.state, { type: 'END_TURN' }).state, { type: 'END_TURN' }).state;
    expect(next.player.energy).toBe(2);
  });
  it('provides attack only to other allies and removes the aura on death', () => {
    const state = fixture(); addUnit(state, 'unit_van_2_3'); addUnit(state, 'unit_van_2_3', 'enemy');
    const result = play(state, 'unit_aura_rush_5_3_5').state;
    expect(result.player.board.map(unit => unit.attack)).toEqual([3, 3]); expect(result.enemy.board[0].attack).toBe(2); expect(result.player.board[1].hasTaunt).toBe(true);
    result.activeSide = 'enemy';
    const removed = play(result, 'spell_destroy_5', { kind: 'unit', uid: result.player.board[1].uid });
    expect(removed.state.player.board[0].attack).toBe(2);
  });
  it.each(['unit_taunt_heal_2_1_4', 'unit_big_shield_7_5_7'])('gains armor on play and retains defensive keywords for %s', id => {
    const state = fixture(); state.player.hp = 20;
    const result = play(state, id).state; expect(result.player.hp).toBe(20); expect(result.player.armor).toBe(id === 'unit_taunt_heal_2_1_4' ? 2 : 4);
    expect(result.player.board[0].hasTaunt).toBe(true); expect(result.player.board[0].hasShield).toBe(id === 'unit_big_shield_7_5_7');
  });
  it('shields all allies and only allies, including an empty-board cast', () => {
    const state = fixture(); addUnit(state, 'unit_van_2_3'); addUnit(state, 'unit_rush_1_1'); addUnit(state, 'unit_van_2_3', 'enemy');
    const result = play(state, 'spell_shield_all_3').state;
    expect(result.player.board.every(unit => unit.hasShield)).toBe(true); expect(result.enemy.board[0].hasShield).toBe(false);
    expect(play(fixture(), 'spell_shield_all_3').state.player.energy).toBe(7);
  });
  it('draws on play while retaining shield', () => {
    const result = play(fixture(), 'unit_shield_draw_3_3_2').state;
    expect(result.player.hand).toHaveLength(1); expect(result.player.board[0].hasShield).toBe(true);
  });
  it.each([false, true])('draws once on entry and never on death; upgraded=%s', upgraded => {
    const state = fixture(); const cardUid = addCard(state, 'unit_draw_death_3_3_3');
    state.player.hand[0].upgraded = upgraded;
    const entered = reduceBattle(state, { type: 'PLAY_CARD', cardUid });
    expect(entered.state.player.board[0]).toMatchObject({ attack: upgraded ? 4 : 3, health: upgraded ? 3 : 2 });
    expect(entered.state.player.hand).toHaveLength(1);
    expect(entered.events.filter(event => event.type === 'CARD_DRAWN')).toHaveLength(1);
    entered.state.activeSide = 'enemy';
    const removed = play(entered.state, 'spell_destroy_5', { kind: 'unit', uid: entered.state.player.board[0].uid });
    expect(removed.state.player.hand).toHaveLength(1);
    expect(removed.events.filter(event => event.type === 'UNIT_DIED')).toHaveLength(1);
    expect(removed.events.some(event => event.type === 'CARD_DRAWN')).toBe(false);
  });
  it.each(['unit_rush_draw_2_2_1', 'unit_taunt_death_heal_5_3_6', 'unit_death_buff_4_3_4'])('resolves death effects once for %s', id => {
    const state = fixture(); state.player.hp = 20; const unit = addUnit(state, id); addUnit(state, 'unit_van_2_3'); state.activeSide = 'enemy';
    const result = play(state, 'spell_destroy_5', { kind: 'unit', uid: unit.uid });
    expect(result.events.filter(event => event.type === 'UNIT_DIED')).toHaveLength(1);
    if (id.includes('draw')) expect(result.state.player.hand).toHaveLength(1);
    if (id.includes('heal')) expect(result.state.player.hp).toBe(25);
    if (id === 'unit_death_buff_4_3_4') expect(result.state.player.board[0]).toMatchObject({ attack: 3, health: 4, maxHealth: 4 });
  });
  it.each([false, true])('applies damage and draw, heavy area damage, freeze and draw; upgraded=%s', upgraded => {
    const cast = (id: string, enemy = false) => {
      const state = fixture(); if (enemy) addUnit(state, 'unit_tank_6_4_8', 'enemy').hasShield = false;
      const cardUid = addCard(state, id); state.player.hand[0].upgraded = upgraded;
      const target = enemy ? { kind: 'unit' as const, uid: state.enemy.board[0].uid } : { kind: 'hero' as const, side: 'enemy' as const };
      return reduceBattle(state, { type: 'PLAY_CARD', cardUid, target: id === 'spell_aoe_heavy_5_4' ? undefined : target });
    };
    const single = cast('spell_dmg_draw_2_1'); expect(single.state.enemy.hp).toBe(upgraded ? 14 : 15); expect(single.state.player.hand).toHaveLength(1);
    const aoe = cast('spell_aoe_heavy_5_4', true); expect(aoe.state.enemy.board[0].health).toBe(upgraded ? 3 : 4); expect(aoe.state.player.lockedEnergyNextTurn).toBe(1);
    const frozen = cast('spell_debuff_draw_1', true); expect(frozen.state.enemy.board[0].frozenTurns).toBe(1); expect(frozen.state.player.hand).toHaveLength(1); expect(frozen.state.player.energy).toBe(upgraded ? 10 : 9);
  });
  it('deals one to each enemy on unit entry', () => {
    const state = fixture(); addUnit(state, 'unit_van_2_3', 'enemy'); addUnit(state, 'unit_van_2_3', 'enemy'); addUnit(state, 'unit_van_2_3');
    const result = play(state, 'unit_onplay_dmg_4_4_3').state;
    expect(result.enemy.board.map(unit => unit.health)).toEqual([2, 2]); expect(result.player.board[0].health).toBe(3);
  });
  it('combines targeted attack and shield', () => {
    const state = fixture(); const ally = addUnit(state, 'unit_van_2_3');
    expect(play(state, 'spell_cas_buff_1', { kind: 'unit', uid: ally.uid }).state.player.board[0]).toMatchObject({ attack: 4, health: 3, hasShield: true });
  });
  it.each(['unit_onplay_spawn_4_2_4', 'unit_mvcc_5_4_5'])('summons the specified token for %s', id => {
    const result = play(fixture(), id).state;
    expect(result.player.board[1].defId).toBe(id === 'unit_mvcc_5_4_5' ? 'token_rush_1_1' : 'token_copy_2_2');
    expect(result.player.board[0].hasShield).toBe(id === 'unit_mvcc_5_4_5');
  });
  it.each([false, true])('resolves draw/heal and the three-part spell; upgraded=%s', upgraded => {
    const state = fixture(); state.player.hp = 20; addUnit(state, 'unit_van_2_3'); addUnit(state, 'unit_tank_6_4_8', 'enemy').hasShield = false;
    const cast = (id: string) => { const input = structuredClone(state); const cardUid = addCard(input, id); input.player.hand[0].upgraded = upgraded; return reduceBattle(input, { type: 'PLAY_CARD', cardUid }).state; };
    const draw = cast('spell_idempotent_3'); expect(draw.player.hand).toHaveLength(2); expect(draw.player.hp).toBe(20); expect(draw.player.armor).toBe(upgraded ? 6 : 4);
    const combo = cast('spell_tcc_combo_5'); expect(combo.enemy.board[0].health).toBe(upgraded ? 5 : 6);
    expect(combo.player.board[0]).toMatchObject({ attack: upgraded ? 4 : 3, health: upgraded ? 5 : 4 }); expect(combo.player.hp).toBe(upgraded ? 25 : 23);
  });
});

describe('optional unit targets and upgrade retention', () => {
  it.each(['unit_onplay_freeze_3_2_4', 'unit_onplay_buff_2_2_2'])('permits target omission only with no legal targets for %s', id => {
    const state = fixture(); const cardUid = addCard(state, id); const action = { type: 'PLAY_CARD' as const, cardUid };
    expect(getValidTargets(state, action)).toEqual([]); expect(getLegalActions(state)).toContainEqual({ ...action, target: undefined, position: 0 });
    const empty = reduceBattle(state, action).state; expect(empty.player.board[0]).toMatchObject({ attack: CARDS_BY_ID[id].attack, health: CARDS_BY_ID[id].health });
    const side = id.includes('freeze') ? 'enemy' : 'player'; const target = addUnit(state, 'unit_van_2_3', side);
    expect(() => reduceBattle(state, action)).toThrow('Target required'); expect(getLegalActions(state).filter(item => item.type === 'PLAY_CARD').every(item => item.type === 'PLAY_CARD' && item.target !== undefined)).toBe(true);
    const result = reduceBattle(state, { ...action, target: { kind: 'unit', uid: target.uid } }).state;
    const affected = result[side].board.find(unit => unit.uid === target.uid)!;
    if (side === 'enemy') expect(affected.frozenTurns).toBe(1); else expect(affected).toMatchObject({ attack: 3, health: 5 });
  });
  it('retains upgrades on bounce while clearing temporary buffs and resetting shield', () => {
    const state = fixture(); const cardUid = addCard(state, 'unit_shield_2_2'); state.player.hand[0].upgraded = true;
    const played = reduceBattle(state, { type: 'PLAY_CARD', cardUid }).state;
    played.player.board[0].attack += 5; played.player.board[0].hasShield = false;
    const bounced = play(played, 'spell_bounce_1', { kind: 'unit', uid: played.player.board[0].uid }).state;
    expect(bounced.player.hand[0].upgraded).toBe(true);
    const replayed = reduceBattle(bounced, { type: 'PLAY_CARD', cardUid: bounced.player.hand[0].uid }).state;
    expect(replayed.player.board[0]).toMatchObject({ upgraded: true, attack: 3, health: 3, hasShield: true });
  });
  it('copies upgrades through battle deck creation without mutating the supplied entries', () => {
    const deck = Array.from({ length: 12 }, (_, index) => ({ uid: `card_${index}`, defId: 'unit_rush_1_1', upgraded: true }));
    const snapshot = structuredClone(deck); const battle = createBattle(ENCOUNTERS[0], { deck }).state;
    expect([...battle.player.deck, ...battle.player.hand].every(card => card.upgraded)).toBe(true); expect(deck).toEqual(snapshot);
  });
});
