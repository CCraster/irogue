import { CARDS_BY_ID } from '../cards';
import { ENCOUNTERS } from '../encounters';
import { createSeededRng, createBattle, reduceBattle } from '../reducer';
import type { BattleState, BoardUnit, PlayerAction, Side, Target } from '../types';

export function fixture(relicIds: string[] = [], stage = 1): BattleState {
  const state = createBattle(ENCOUNTERS[stage - 1], { relicIds, rng: createSeededRng(42) }).state;
  state.player.hand = [];
  state.enemy.hand = [];
  state.player.deck = Array.from({ length: 80 }, (_, i) => ({ uid: `deck_player_${i}`, defId: 'unit_van_2_3' }));
  state.enemy.deck = Array.from({ length: 80 }, (_, i) => ({ uid: `deck_enemy_${i}`, defId: 'unit_van_2_3' }));
  state.player.energy = 10;
  state.enemy.energy = 10;
  return state;
}
export function addCard(state: BattleState, defId: string, side: Side = state.activeSide): string {
  const uid = `fixture_card_${state.nextUid++}`;
  state[side].hand.push({ uid, defId });
  return uid;
}
export function play(state: BattleState, defId: string, target?: Target) {
  const input = structuredClone(state);
  const cardUid = addCard(input, defId);
  return reduceBattle(input, { type: 'PLAY_CARD', cardUid, target });
}
export function addUnit(state: BattleState, defId: string, side: Side = state.activeSide, ready = true): BoardUnit {
  const def = CARDS_BY_ID[defId];
  const unit: BoardUnit = { uid: `fixture_unit_${state.nextUid++}`, defId, owner: side,
    baseAttack: def.attack!, baseHealth: def.health!, attack: def.attack!, health: def.health!, maxHealth: def.health!,
    ...(def.passiveTrigger && { passiveTrigger: def.passiveTrigger }),
    keywords: [...def.keywords], hasShield: def.keywords.includes('shield'), hasTaunt: def.keywords.includes('taunt'),
    hasRush: def.keywords.includes('rush'), summonedThisTurn: !ready, attacksRemaining: ready ? 1 : 0,
    frozenTurns: 0, auraAtkBonus: 0 };
  state[side].board.push(unit);
  return unit;
}
export const endTurn = (state: BattleState) => reduceBattle(state, { type: 'END_TURN' }).state;
export const nextOwnTurn = (state: BattleState) => endTurn(endTurn(state));
export function attack(attackerUid: string, target: Target): PlayerAction { return { type: 'ATTACK', attackerUid, target }; }
