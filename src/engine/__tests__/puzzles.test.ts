import { describe, expect, it } from 'vitest';
import {
  checkPuzzleOutcome,
  createPuzzle,
  getPuzzleLegalMoves,
  PUZZLES,
  puzzleActions,
  type Puzzle,
} from '../puzzles';
import { reduceBattle } from '../reducer';
import { isBattleState } from '../snapshot';
import { getEnemyNextIntent } from '../ai';
import type { BattleState, PlayerAction } from '../types';

function fingerprintState(state: BattleState): string {
  return JSON.stringify([
    state.phase,
    state.winner,
    state.activeSide,
    state.turn,
    state.player.hp,
    state.player.armor,
    state.player.energy,
    state.player.heroPowerUsedThisTurn,
    state.load?.value ?? -1,
    state.load?.classBonusUsed ?? false,
    state.load?.pendingTransactions.length ?? 0,
    state.enemy.hp,
    state.enemy.armor,
    state.enemyPhaseTwoTriggered,
    state.player.hand.map(c => c.defId).sort(),
    state.player.board.map(u => `${u.defId}:${u.attack}/${u.health}:${u.attacksRemaining}:${u.hasShield}:${u.frozenTurns}`),
    state.enemy.board.map(u => `${u.defId}:${u.attack}/${u.health}:${u.hasTaunt}:${u.hasShield}:${u.frozenTurns}`),
  ]);
}

function solvePuzzleBfs(puzzle: Puzzle, maxVisited = 2000): {
  winPath: PlayerAction[] | null;
  losePath: PlayerAction[] | null;
} {
  const initial = createPuzzle(puzzle);
  const queue: { state: BattleState; path: PlayerAction[] }[] = [{ state: initial, path: [] }];
  const seen = new Set<string>([fingerprintState(initial)]);
  let winPath: PlayerAction[] | null = null;
  let losePath: PlayerAction[] | null = null;

  while (queue.length > 0 && seen.size < maxVisited && (!winPath || !losePath)) {
    const current = queue.shift()!;
    const outcome = checkPuzzleOutcome(puzzle, current.state);
    if (outcome === 'win') {
      if (!winPath) winPath = current.path;
      continue;
    }
    if (outcome === 'fail') {
      if (!losePath) losePath = current.path;
      continue;
    }
    const moves = getPuzzleLegalMoves(puzzle, current.state);
    for (const action of moves) {
      const next = reduceBattle(current.state, action).state;
      const key = fingerprintState(next);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({ state: next, path: [...current.path, action] });
    }
  }
  return { winPath, losePath };
}

describe('单回合与机制排障残局（8 关全量可解与自主选目标）', () => {
  it('包含 4 关首领残局与 4 关机制训练，共 8 关且 ID 唯一', () => {
    expect(PUZZLES).toHaveLength(8);
    expect(new Set(PUZZLES.map(p => p.id)).size).toBe(8);
    expect(PUZZLES.filter(p => p.category === 'boss')).toHaveLength(4);
    expect(PUZZLES.filter(p => p.category === 'mechanic')).toHaveLength(4);
  });

  for (const puzzle of PUZZLES) {
    it(`${puzzle.id}（${puzzle.name}）BFS 自动证明存在必胜解法与明确错误路径，且重试状态完全独立`, () => {
      const original = createPuzzle(puzzle);
      expect(isBattleState(original)).toBe(true);
      const { winPath, losePath } = solvePuzzleBfs(puzzle);
      expect(winPath, `${puzzle.id} 未找到可行解法`).not.toBeNull();
      expect(winPath!.length).toBeGreaterThan(0);
      expect(losePath, `${puzzle.id} 缺少明确的错误路线`).not.toBeNull();

      // 重放获胜路径并确认原始状态未被污染
      let state = createPuzzle(puzzle);
      for (const action of winPath!) {
        const legal = getPuzzleLegalMoves(puzzle, state);
        expect(legal).toContainEqual(action);
        state = reduceBattle(state, action).state;
      }
      expect(checkPuzzleOutcome(puzzle, state)).toBe('win');
      expect(original).toEqual(createPuzzle(puzzle));
      if (puzzle.category === 'boss') {
        expect(getEnemyNextIntent(original).label).toBe('再打 1 点转阶段');
      }
    });
  }

  it('保留前 4 关经典首领残局顺序解法与错误顺序反例，并支持多目标自主选择', () => {
    const classic: readonly [string, string][] = [['012', '102'], ['0c1', 'c01'], ['c01', '0c1'], ['0c12', '1c02']];
    for (let index = 0; index < 4; index++) {
      const puzzle = PUZZLES[index];
      const original = createPuzzle(puzzle);
      const [solution, mistake] = classic[index];
      const run = (steps: string) => {
        let state = original;
        const order = original.player.board.map(u => u.uid);
        for (const key of steps) {
          const moves = puzzleActions(state);
          const action = key === 'c' ? moves.card : moves.attacks[state.player.board.findIndex(u => u.uid === order[+key])];
          if (!action || state.phase === 'ended') break;
          state = reduceBattle(state, action).state;
        }
        return state;
      };
      expect(run(solution).winner).toBe('player');
      expect(run(mistake).winner).not.toBe('player');
    }

    // 第 7 关故障反灌必须暴露多个合法法术目标（1/4 嘲讽、2/1 小兵）供玩家自主挑选，且全残局所有合法目标类型均可在 UI 触达
    const freezePuzzle = PUZZLES.find(p => p.id === 'puzzle_ops_freeze')!;
    const freezeState = createPuzzle(freezePuzzle);
    const freezeMoves = getPuzzleLegalMoves(freezePuzzle, freezeState).filter(
      a => a.type === 'PLAY_CARD' && freezeState.player.hand.find(c => c.uid === a.cardUid)?.defId === 'spell_freeze_dmg_2',
    );
    expect(freezeMoves.length).toBe(2);
    const pulseMoves = getPuzzleLegalMoves(freezePuzzle, freezeState).filter(
      a => a.type === 'PLAY_CARD' && freezeState.player.hand.find(c => c.uid === a.cardUid)?.defId === 'spell_dmg_1_2',
    );
    expect(pulseMoves.some(a => a.type === 'PLAY_CARD' && a.target?.kind === 'hero' && a.target.side === 'player')).toBe(true);
    for (const p of PUZZLES) {
      const s = createPuzzle(p);
      for (const act of getPuzzleLegalMoves(p, s)) {
        if ((act.type === 'PLAY_CARD' || act.type === 'ATTACK') && act.target) {
          expect(['hero', 'unit']).toContain(act.target.kind);
        }
      }
    }

    // 第 8 关事务提交允许主动点击 END_TURN 结算待确认事务
    const tccPuzzle = PUZZLES.find(p => p.id === 'puzzle_tcc_commit')!;
    const tccState = createPuzzle(tccPuzzle);
    expect(getPuzzleLegalMoves(tccPuzzle, tccState).some(a => a.type === 'END_TURN')).toBe(true);
    expect(getPuzzleLegalMoves(tccPuzzle, tccState).some(a => a.type === 'USE_HERO_POWER')).toBe(true);
  });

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
