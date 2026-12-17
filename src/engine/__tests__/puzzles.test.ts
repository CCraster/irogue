import { describe, expect, it } from 'vitest';
import { createPuzzle, PUZZLES, puzzleActions } from '../puzzles';
import { reduceBattle } from '../reducer';
import { isBattleState } from '../snapshot';
import { getEnemyNextIntent } from '../ai';

describe('单回合练习', () => {
  for (const [index, puzzle] of PUZZLES.entries()) {
    it(puzzle.id + ' 按正确顺序可过关，反例失败，重试不沿用上次状态', () => {
      const original = createPuzzle(puzzle);
      expect(isBattleState(original)).toBe(true);
      const [solution, mistake] = [['012', '102'], ['0c1', 'c01'], ['c01', '0c1'], ['0c12', '1c02']][index];
      function run(steps: string) {
        let state = original;
        const order = original.player.board.map(u => u.uid);
        for (const key of steps) {
          const moves = puzzleActions(state);
          const action = key === 'c' ? moves.card : moves.attacks[state.player.board.findIndex(u => u.uid === order[+key])];
          if (!action || state.phase === 'ended') break;
          state = reduceBattle(state, action).state;
        }
        return state;
      }
      expect(run(solution).winner).toBe('player');
      expect(run(mistake).winner).not.toBe('player');
      expect(original).toEqual(createPuzzle(puzzle));
      expect(getEnemyNextIntent(original).label).toBe('再打 1 点转阶段');
    });
  }

  it('预警跟随护甲、空场、满场及自适应状态变化', () => {
    const state = createPuzzle(PUZZLES[0]);
    state.enemy.armor = 3;
    expect(getEnemyNextIntent(state).label).toContain('4 点');
    expect(getEnemyNextIntent(state).detail).toContain('8 攻');
    state.player.board.forEach(unit => { unit.frozenTurns = 1; });
    expect(getEnemyNextIntent(state).detail).toContain('没有可冻结');
    const split = createPuzzle(PUZZLES[1]);
    expect(getEnemyNextIntent(split).detail).toContain('两个 2/2');
    split.enemy.board = split.player.board.slice(0, 1);
    expect(getEnemyNextIntent(split).detail).toContain('复制');
    split.enemy.board = Array(5).fill(split.enemy.board[0]);
    expect(getEnemyNextIntent(split).detail).toContain('满场');
    const abyss = createPuzzle(PUZZLES[3]);
    expect(getEnemyNextIntent(abyss).detail).toContain('全体');
    abyss.player.board = [];
    abyss.playerClassId = 'resilience';
    expect(getEnemyNextIntent(abyss).detail).toContain('3 点伤害');
    abyss.playerClassId = 'ops';
    expect(getEnemyNextIntent(abyss).detail).toContain('5 护甲');
  });
});
