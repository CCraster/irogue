import { describe, expect, it } from 'vitest';
import { chooseMapNode, createNewRun, isRunState, resolveBattleOutcome, startCurrentBattle } from '../run';

describe('legacy run opening boundary', () => {
  it.each([undefined, 'concurrency', 'resilience', 'ops'] as const)('accepts a nonzero legacy one-card deck with class %s, and settles opening fatigue', classId => {
    const fresh = createNewRun(81, { rulesVersion: 0 });
    const legacy = { ...fresh, classId, playerHp: 1, deck: fresh.deck.slice(0,1), nextCardUid: 2 };
    expect(isRunState(legacy)).toBe(true);
    const run = chooseMapNode(legacy, legacy.map.startNodeId);
    expect(isRunState(run)).toBe(true);
    const { state } = startCurrentBattle(run);
    expect(state.phase).toBe('ended'); expect(state.winner).toBe('enemy');
    const ended = resolveBattleOutcome(run, state.winner!, { playerHp: state.player.hp, turns: state.turn, cardsPlayed: 0, encounteredCardIds: [...run.encounteredCardIds] });
    expect(ended.status).toBe('defeat'); expect(isRunState(ended)).toBe(true);
    expect(isRunState({ ...legacy, deck: [] })).toBe(false);
    expect(isRunState({ ...legacy, playerHp: 0 })).toBe(false);
    expect(isRunState({ ...legacy, nextCardUid: 1 })).toBe(false);
  });
});
