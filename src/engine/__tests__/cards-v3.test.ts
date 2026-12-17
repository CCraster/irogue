import { describe, expect, it } from 'vitest';
import { CARDS_BY_ID, getEffectiveCardDef } from '../cards';
import { getValidTargets, reduceBattle } from '../reducer';
import { addCard, addUnit, fixture, play } from './helpers';

describe('ten additional cards', () => {
  it.each([
    ['unit_replica_canary_3_2_4', 3, 2, 4, 'defense', ['shield', 'onPlay']],
    ['unit_atomic_view_2_2_3', 2, 2, 2, 'data', ['onPlay']],
    ['unit_ledger_projector_4_3_5', 4, 3, 5, 'data', ['onPlay', 'onDeath']],
    ['unit_spi_hook_3_3_3', 3, 3, 2, 'swarm', ['rush', 'onPlay']],
    ['unit_fsm_dispatcher_5_4_5', 5, 4, 5, 'defense', ['onPlay']],
    ['unit_dag_orchestrator_6_5_5', 6, 5, 5, 'control', ['onPlay']],
  ])('defines and upgrades %s', (id, cost, attack, health, archetype, keywords) => {
    const def = CARDS_BY_ID[id as string];
    expect(def).toMatchObject({ type: 'unit', cost, attack, health, archetype, keywords, targetSpec: 'none' });
    const upgraded = getEffectiveCardDef(def.id, true);
    expect(upgraded.attack).toBe(def.attack! + (def.cost >= 5 ? 2 : 1));
    expect(upgraded.health).toBe(def.health! + 1);
    expect(upgraded.onPlayEffects).toEqual(def.onPlayEffects);
    expect(upgraded.onDeathEffects).toEqual(def.onDeathEffects);
  });
  it('heals on entry and shields the new unit without mutating input', () => {
    const input = fixture(); input.player.hp = 29; const snapshot = structuredClone(input);
    const result = play(input, 'unit_replica_canary_3_2_4');
    expect(result.state.player.hp).toBe(30);
    expect(result.state.player.board[0]).toMatchObject({ attack: 2, health: 4, hasShield: true });
    expect(result.events).toContainEqual({ type: 'HEAL_APPLIED', target: { kind: 'hero', side: 'player' }, amount: 1, remainingHp: 30 });
    expect(input).toEqual(snapshot);
  });
  it('draws once on entry', () => {
    const state = fixture(); state.player.cardsPlayedThisTurn = 1;
    const result = play(state, 'unit_atomic_view_2_2_3');
    expect(result.state.player.hand).toHaveLength(1);
    expect(result.events.filter(event => event.type === 'CARD_DRAWN')).toHaveLength(1);
  });
  it.each([false, true])('draws on entry without taunt and heals only on death; upgraded=%s', upgraded => {
    const input = fixture(); input.player.hp = 20;
    const cardUid = addCard(input, 'unit_ledger_projector_4_3_5'); input.player.hand[0].upgraded = upgraded;
    const entered = reduceBattle(input, { type: 'PLAY_CARD', cardUid });
    const state = entered.state;
    expect(state.player.board[0]).toMatchObject({ hasTaunt: false, attack: upgraded ? 4 : 3, health: upgraded ? 6 : 5 });
    expect(state.player.hp).toBe(20); expect(state.player.hand).toHaveLength(1);
    expect(entered.events.filter(event => event.type === 'CARD_DRAWN')).toHaveLength(1);
    expect(entered.events.some(event => event.type === 'HEAL_APPLIED')).toBe(false);
    state.activeSide = 'enemy';
    const result = play(state, 'spell_destroy_5', { kind: 'unit', uid: state.player.board[0].uid });
    expect(result.state.player.hp).toBe(23); expect(result.state.player.hand).toHaveLength(1);
    expect(result.events.filter(event => event.type === 'UNIT_DIED')).toHaveLength(1);
    expect(result.events.filter(event => event.type === 'HEAL_APPLIED')).toHaveLength(1);
    expect(result.events.some(event => event.type === 'CARD_DRAWN')).toBe(false);
    expect(result.events.findIndex(event => event.type === 'UNIT_DIED')).toBeLessThan(result.events.findIndex(event => event.type === 'HEAL_APPLIED'));
  });
  it('retains rush and grants temporary energy', () => {
    const state = fixture(); state.player.energy = 3; state.player.cardsPlayedThisTurn = 1;
    const result = play(state, 'unit_spi_hook_3_3_3');
    expect(result.state.player.energy).toBe(1); expect(result.state.player.maxEnergy).toBe(1);
    expect(result.state.player.board[0]).toMatchObject({ hasRush: true, attacksRemaining: 1 });
    expect(result.events).toContainEqual({ type: 'ENERGY_CHANGE', side: 'player', energy: 1, maxEnergy: 1, lockedNextTurn: 0 });
  });
  it.each([0, 4])('summons within five slots and heals even when the summon is blocked; occupied=%s', occupied => {
    const state = fixture(); state.player.hp = 20;
    for (let i = 0; i < occupied; i++) addUnit(state, 'unit_van_2_3');
    const result = play(state, 'unit_fsm_dispatcher_5_4_5');
    expect(result.state.player.hp).toBe(22); expect(result.state.player.board).toHaveLength(occupied ? 5 : 2);
    expect(result.state.player.board[occupied].hasTaunt).toBe(false);
    if (!occupied) expect(result.state.player.board[1]).toMatchObject({ defId: 'token_taunt_2_2', attack: 2, health: 2, hasTaunt: true });
    expect(result.events.filter(event => event.type === 'UNIT_SUMMONED')).toHaveLength(occupied ? 1 : 2);
  });
  it('damages only enemy units then draws', () => {
    const state = fixture(); addUnit(state, 'unit_van_2_3'); addUnit(state, 'unit_van_2_3', 'enemy'); addUnit(state, 'unit_van_2_3', 'enemy');
    const result = play(state, 'unit_dag_orchestrator_6_5_5');
    expect(result.state.enemy.board.map(unit => unit.health)).toEqual([1, 1]);
    expect(result.state.enemy.hp).toBe(state.enemy.hp); expect(result.state.player.board[0].health).toBe(3);
    expect(result.state.player.hand).toHaveLength(1);
    expect(result.events.findIndex(event => event.type === 'DAMAGE_DEALT')).toBeLessThan(result.events.findIndex(event => event.type === 'CARD_DRAWN'));
  });
  it.each([false, true])('damages then freezes survivors and draws only on a kill; lethal=%s', lethal => {
    const state = fixture(); const enemy = addUnit(state, lethal ? 'unit_rush_1_1' : 'unit_van_2_3', 'enemy');
    expect(CARDS_BY_ID.spell_two_phase_freeze_2).toMatchObject({ type: 'spell', cost: 2, archetype: 'control', targetSpec: 'enemy_unit' });
    const result = play(state, 'spell_two_phase_freeze_2', { kind: 'unit', uid: enemy.uid });
    expect(result.state.player.hand).toHaveLength(lethal ? 1 : 0);
    if (lethal) expect(result.state.enemy.board).toHaveLength(0);
    else expect(result.state.enemy.board[0]).toMatchObject({ health: 1, frozenTurns: 1, attacksRemaining: 0 });
  });
  it('draws twice then gains energy; lethal fatigue stops the following gain', () => {
    const state = fixture(); state.player.energy = 3;
    const result = play(state, 'spell_delayed_draw_ticket_3');
    expect(CARDS_BY_ID.spell_delayed_draw_ticket_3).toMatchObject({ type: 'spell', cost: 3, archetype: 'swarm', targetSpec: 'none' });
    expect(result.state.player.hand).toHaveLength(2); expect(result.state.player.energy).toBe(1);
    state.player.deck = []; state.player.hp = 1;
    const ended = play(state, 'spell_delayed_draw_ticket_3');
    expect(ended.state.phase).toBe('ended'); expect(ended.state.player.energy).toBe(0);
    expect(ended.events.at(-1)?.type).toBe('BATTLE_ENDED');
  });
  it.each([0, 8])('bounces only enemy units, handles full hands and heals; handSize=%s', handSize => {
    const state = fixture(); state.player.hp = 20; const enemy = addUnit(state, 'unit_van_2_3', 'enemy');
    addUnit(state, 'unit_van_2_3'); state.enemy.hand = state.enemy.deck.splice(0, handSize);
    const preview = structuredClone(state); preview.player.hand = [{ uid: 'preview', defId: 'spell_fatigue_exit_2' }];
    expect(getValidTargets(preview, { type: 'PLAY_CARD', cardUid: 'preview' })).toEqual([{ kind: 'unit', uid: enemy.uid }]);
    expect(CARDS_BY_ID.spell_fatigue_exit_2).toMatchObject({ type: 'spell', cost: 2, archetype: 'control' });
    const result = play(state, 'spell_fatigue_exit_2', { kind: 'unit', uid: enemy.uid });
    expect(result.state.enemy.board).toHaveLength(0); expect(result.state.player.hp).toBe(23);
    expect(result.state.enemy.hand).toHaveLength(handSize ? 8 : 1);
    if (!handSize) expect(result.state.enemy.hand[0]).toMatchObject({ uid: enemy.uid, costModifier: -1 });
  });
  it.each([false, true])('gains armor and buffs/shields every ally; empty=%s', empty => {
    const state = fixture(); state.player.hp = 20;
    if (!empty) { addUnit(state, 'unit_van_2_3'); addUnit(state, 'unit_rush_1_1'); }
    addUnit(state, 'unit_van_2_3', 'enemy');
    expect(CARDS_BY_ID.spell_reconcile_audit_4).toMatchObject({ type: 'spell', cost: 5, archetype: 'defense', targetSpec: 'none' });
    const result = play(state, 'spell_reconcile_audit_4'); expect(result.state.player.hp).toBe(20); expect(result.state.player.armor).toBe(4);
    if (!empty) expect(result.state.player.board.map(unit => [unit.attack, unit.health, unit.maxHealth, unit.hasShield])).toEqual([[3, 4, 4, true], [3, 2, 2, true]]);
    expect(result.state.enemy.board[0]).toMatchObject({ attack: 2, health: 3, hasShield: false });
  });
  it('upgrades all four spells using the existing rules', () => {
    expect(getEffectiveCardDef('spell_two_phase_freeze_2', true).onPlayEffects).toEqual([{ type: 'damage', amount: 3, doubleIfFrozen: true }, { type: 'freeze_unit' }, { type: 'on_kill_draw', amount: 1 }]);
    expect(getEffectiveCardDef('spell_delayed_draw_ticket_3', true).cost).toBe(2);
    expect(getEffectiveCardDef('spell_fatigue_exit_2', true).onPlayEffects).toEqual([{ type: 'bounce_unit' }, { type: 'heal_hero', amount: 5 }]);
    expect(getEffectiveCardDef('spell_reconcile_audit_4', true).onPlayEffects).toEqual([{ type: 'gain_armor', amount: 6 }, { type: 'buff_all_allies', attack: 2, health: 2 }, { type: 'give_shield_all_allies' }]);
  });
  it('requires enemy unit targets for both targeted spells', () => {
    for (const defId of ['spell_two_phase_freeze_2', 'spell_fatigue_exit_2']) {
      const state = fixture(); state.player.hand = [{ uid: 'targeted', defId }];
      expect(() => reduceBattle(state, { type: 'PLAY_CARD', cardUid: 'targeted' })).toThrow('Target required');
    }
  });
});
