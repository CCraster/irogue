import { CARDS_BY_ID } from './cards';
import { ENCOUNTERS_BY_ID } from './encounters';
import { createBattle, createSeededRng, getLegalActions } from './reducer';
import type { BattleState, BoardUnit } from './types';

export const PUZZLES = [
  { id: 'enc_boss_deadlock', attack: [8, 7, 6], card: null, hp: 19 },
  { id: 'enc_boss_partition', attack: [10, 9], card: 'spell_aoe_3_2', hp: 19 },
  { id: 'enc_5_spike', attack: [10, 10], card: 'unit_taunt_heal_2_1_4', hp: 2 },
  { id: 'enc_boss_abyss', attack: [6, 10, 6], card: 'spell_aoe_3_2', hp: 19 },
] as const;
export type Puzzle = typeof PUZZLES[number];

/** 每次从固定种子重建独立战斗。练习没有征程、奖励、抽牌和敌方回合。 */
export function createPuzzle(puzzle: Puzzle): BattleState {
  const def = ENCOUNTERS_BY_ID[puzzle.id];
  const { state } = createBattle(def, { rng: createSeededRng(50), playerClassId: 'concurrency' });
  state.turn = 9;
  state.mulliganDone = true;
  state.enemy.hp = def.phaseTwoHpThreshold! + 1;
  state.enemy.hand = [];
  state.player.hand = puzzle.card ? [{ uid: `entity_${state.nextUid++}`, defId: puzzle.card }] : [];
  state.player.maxEnergy = 9;
  state.player.energy = puzzle.card ? CARDS_BY_ID[puzzle.card].cost : 0;
  state.player.heroPowerUsedThisTurn = true;
  state.player.hp = puzzle.hp;
  state.player.board = puzzle.attack.map((attack, index): BoardUnit => {
    const defId = index === 0 ? 'unit_rush_1_1' : index === 1 ? 'unit_taunt_3_2_5' : 'unit_van_2_3';
    const card = CARDS_BY_ID[defId];
    return {
      uid: `entity_${state.nextUid++}`, defId, owner: 'player', baseAttack: card.attack!, baseHealth: card.health!,
      attack, health: card.health!, maxHealth: card.health!, keywords: [...card.keywords],
      hasShield: false, hasTaunt: card.keywords.includes('taunt'), hasRush: card.keywords.includes('rush'),
      summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
    };
  });
  return state;
}

/** 练习只需选择行动顺序。目标优先选英雄，受嘲讽限制时按场上顺序选第一个合法目标。 */
export function puzzleActions(state: BattleState) {
  const actions = getLegalActions(state);
  const attacks = actions.filter(a => a.type === 'ATTACK');
  return {
    attacks: state.player.board.map(unit => {
      const legal = attacks.filter(a => a.attackerUid === unit.uid);
      return legal.find(a => a.target.kind === 'hero') ?? legal[0];
    }),
    card: actions.find(a => a.type === 'PLAY_CARD'),
  };
}
