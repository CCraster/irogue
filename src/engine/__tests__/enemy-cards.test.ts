import { describe, expect, it } from 'vitest';
import { CARDS_BY_ID, COLLECTIBLE_CARD_IDS, ENEMY_CARD_IDS, TOKEN_CARD_IDS } from '../cards';
import { ENCOUNTERS } from '../encounters';
import { createBattle, getValidTargets, reduceBattle } from '../reducer';
import { addCard, addUnit, fixture, play } from './helpers';

const enemy = () => { const state = fixture(); state.activeSide = 'enemy'; return state; };
describe('enemy card pool and encounter decks', () => {
  it('partitions all definitions into 76 collectibles, 9 enemy cards and 6 tokens', () => {
    expect(COLLECTIBLE_CARD_IDS).toHaveLength(76); expect(ENEMY_CARD_IDS).toHaveLength(9); expect(TOKEN_CARD_IDS).toHaveLength(6);
    const ids = [...COLLECTIBLE_CARD_IDS, ...ENEMY_CARD_IDS, ...TOKEN_CARD_IDS];
    expect(new Set(ids).size).toBe(91); expect(ids.sort()).toEqual(Object.keys(CARDS_BY_ID).sort());
    for (const id of ENEMY_CARD_IDS) expect(CARDS_BY_ID[id]).toMatchObject({ archetype: 'enemy', id });
  });
  it.each([
    ['enemy_zombie_coro_1_2_1', 1, 2, 1, ['rush']],
    ['enemy_full_scan_2_1_4', 2, 1, 4, ['taunt']],
    ['enemy_mem_leak_3_2_4', 3, 2, 4, ['onDeath']],
    ['enemy_split_pulse_5_4_5', 5, 4, 5, ['shield', 'onPlay']],
  ] as const)('defines %s with exact unit attributes', (id, cost, attack, health, keywords) => {
    expect(CARDS_BY_ID[id]).toMatchObject({ type: 'unit', cost, attack, health, keywords, targetSpec: 'none' });
  });
  it.each([
    ['enemy_penetration_wave_2', 2, 'enemy_character', [{ type: 'damage', amount: 2 }, { type: 'draw', amount: 1 }]],
    ['enemy_retry_storm_3', 3, 'none', [{ type: 'summon', defId: 'token_boss_1_1', count: 2 }]],
    ['enemy_deadlock_chain_3', 3, 'enemy_unit', [{ type: 'damage', amount: 1 }, { type: 'freeze_unit' }]],
    ['enemy_timeout_flood_4', 4, 'none', [{ type: 'damage_all_enemies', amount: 2 }]],
  ] as const)('defines %s with exact spell effects', (id, cost, targetSpec, onPlayEffects) => {
    expect(CARDS_BY_ID[id]).toMatchObject({ type: 'spell', cost, targetSpec, keywords: [], onPlayEffects });
  });
  it('builds distinct decks for all encounters with only enemy definitions and no token entries', () => {
    expect(ENCOUNTERS).toHaveLength(22);
    expect(new Set(ENCOUNTERS.map(enc => [...enc.deckCardIds].sort().join(','))).size).toBe(ENCOUNTERS.length);
    const used = new Set<string>();
    for (const encounter of ENCOUNTERS) {
      expect(encounter.tier).toBe(encounter.isElite ? 'elite' : encounter.hasPhaseTwo ? 'boss' : 'normal');
      expect(encounter.deckCardIds.length).toBeGreaterThanOrEqual(12); expect(encounter.deckCardIds.length).toBeLessThanOrEqual(16);
      const exclusive = encounter.deckCardIds.filter(id => ENEMY_CARD_IDS.includes(id));
      expect(exclusive).toHaveLength(encounter.deckCardIds.length);
      expect(encounter.deckCardIds.every(id => CARDS_BY_ID[id].archetype === 'enemy')).toBe(true);
      exclusive.forEach(id => used.add(id));
      expect(encounter.deckCardIds.every(id => CARDS_BY_ID[id] && !CARDS_BY_ID[id].isToken)).toBe(true);
      const battle = createBattle(encounter).state;
      expect([...battle.enemy.hand, ...battle.enemy.deck].map(card => card.defId).sort()).toEqual([...encounter.deckCardIds].sort());
    }
    expect([...used].sort()).toEqual([...ENEMY_CARD_IDS].sort());
    const count = (index: number, id: string) => ENCOUNTERS[index].deckCardIds.filter(card => card === id).length;
    expect(count(0, 'enemy_zombie_coro_1_2_1')).toBe(7);
    expect(count(1, 'enemy_mem_leak_3_2_4')).toBe(5);
    expect(count(2, 'enemy_full_scan_2_1_4')).toBe(7);
    expect(count(3, 'enemy_timeout_flood_4')).toBe(2);
    expect(count(5, 'enemy_deadlock_chain_3')).toBe(7);
    expect(count(6, 'enemy_split_pulse_5_4_5')).toBe(6);
  });
  it('summons rush and taunt units with their normal action constraints', () => {
    const rush = play(enemy(), 'enemy_zombie_coro_1_2_1').state.enemy.board[0];
    expect(rush).toMatchObject({ attack: 2, health: 1, hasRush: true, attacksRemaining: 1 });
    expect(play(enemy(), 'enemy_full_scan_2_1_4').state.enemy.board[0]).toMatchObject({ attack: 1, health: 4, hasTaunt: true });
  });
  it('damages opposing characters then draws, using enemy-relative targets', () => {
    const state = enemy(); const ally = addUnit(state, 'unit_van_2_3', 'enemy'); const target = addUnit(state, 'unit_van_2_3', 'player');
    const cardUid = addCard(state, 'enemy_penetration_wave_2');
    expect(getValidTargets(state, { type: 'PLAY_CARD', cardUid })).toEqual([{ kind: 'hero', side: 'player' }, { kind: 'unit', uid: target.uid }]);
    expect(() => reduceBattle(state, { type: 'PLAY_CARD', cardUid, target: { kind: 'unit', uid: ally.uid } })).toThrow();
    const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid, target: { kind: 'unit', uid: target.uid } });
    expect(result.state.player.board[0].health).toBe(1); expect(result.state.enemy.hand).toHaveLength(1);
    expect(result.events.findIndex(event => event.type === 'DAMAGE_DEALT')).toBeLessThan(result.events.findIndex(event => event.type === 'CARD_DRAWN'));
  });
  it.each([0, 4, 5])('summons up to two tokens within the board limit: %i occupied', occupied => {
    const state = enemy(); for (let i = 0; i < occupied; i++) addUnit(state, 'unit_van_2_3');
    const result = play(state, 'enemy_retry_storm_3');
    expect(result.state.enemy.board).toHaveLength(Math.min(5, occupied + 2));
    expect(result.state.enemy.board.slice(occupied).every(unit => unit.defId === 'token_boss_1_1')).toBe(true);
  });
  it('resolves the death summon after removing the defeated unit', () => {
    const entered = play(enemy(), 'enemy_mem_leak_3_2_4').state;
    expect(CARDS_BY_ID.enemy_mem_leak_3_2_4.onDeathEffects).toEqual([{ type: 'summon', defId: 'token_boss_1_1', count: 1 }]);
    entered.activeSide = 'player'; const target = entered.enemy.board[0];
    const result = play(entered, 'spell_destroy_5', { kind: 'unit', uid: target.uid });
    expect(result.state.enemy.board.map(unit => unit.defId)).toEqual(['token_boss_1_1']);
    expect(result.events.findIndex(event => event.type === 'UNIT_DIED')).toBeLessThan(result.events.findIndex(event => event.type === 'UNIT_SUMMONED'));
  });
  it('damages then freezes a surviving opposing unit', () => {
    const state = enemy(); const target = addUnit(state, 'unit_van_2_3', 'player');
    const result = play(state, 'enemy_deadlock_chain_3', { kind: 'unit', uid: target.uid });
    expect(result.state.player.board[0]).toMatchObject({ health: 2, frozenTurns: 1, attacksRemaining: 0 });
    expect(result.events.findIndex(event => event.type === 'DAMAGE_DEALT')).toBeLessThan(result.events.findIndex(event => event.type === 'UNIT_FROZEN'));
    expect(() => play(state, 'enemy_deadlock_chain_3', { kind: 'hero', side: 'player' })).toThrow();
  });
  it.each([['enemy_timeout_flood_4', 2], ['enemy_split_pulse_5_4_5', 1]] as const)('applies %s only to opposing units', (id, amount) => {
    const state = enemy(); addUnit(state, 'unit_van_2_3', 'player'); addUnit(state, 'unit_van_2_3', 'player'); addUnit(state, 'unit_van_2_3', 'enemy');
    const snapshot = structuredClone(state); const result = play(state, id);
    expect(result.state.player.board.map(unit => unit.health)).toEqual([3 - amount, 3 - amount]);
    expect(result.state.enemy.board[0].health).toBe(3); expect(result.state.player.hp).toBe(state.player.hp);
    if (id === 'enemy_split_pulse_5_4_5') expect(result.state.enemy.board[1]).toMatchObject({ attack: 4, health: 5, hasShield: true });
    expect(state).toEqual(snapshot);
  });
});
