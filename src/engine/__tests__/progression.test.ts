import { describe, expect, it } from 'vitest';
import { CLASS_STARTER_DECK_IDS, COLLECTIBLE_CARD_IDS, STARTER_DECK_IDS } from '../cards';
import { ENCOUNTERS_BY_ID } from '../encounters';
import { createV4RunMap as createRunMap } from '../legacy';
import { applyCampHeal, applyCampRemove, applyCampUpgrade, chooseMapNode, createNewRun as createCampaignRun, getAscensionRules,
  isRunState, loadRun, MAX_ASCENSION_LEVEL, MIN_DECK_SIZE, pickRewardCardPack, pickRewardRelic,
  resolveBattleOutcome, resolveEventChoice, saveRun, skipReward, startCurrentBattle } from '../index';
import type { NewRunOptions, RunStorage } from '../run';
import type { BattleStats, HeroClassId, RunState } from '../types';
import { addCard } from './helpers';
import { reduceBattle } from '../reducer';

// 旧八层与 v1 压测规则存档继续沿原路径推进；新十层战役与 v2 经济由 campaigns.test、balance.test 与 map-economy-events-v2.test 验证。
const createNewRun = (seed: number, options: NewRunOptions = {}) => ({ ...createCampaignRun(seed, { rulesVersion: 1, ...options }), map: createRunMap(seed) });
const stats = (playerHp = 10): BattleStats => ({ playerHp, turns: 5, cardsPlayed: 3, encounteredCardIds: [] });
const storage = (): RunStorage => {
  const values = new Map<string, string>();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: key => { values.delete(key); } };
};
function completeNode(run: RunState): RunState {
  if (run.status === 'in_battle') {
    run = resolveBattleOutcome(run, 'player', stats());
    if (run.status === 'reward') {
      run = skipReward(run);
      if (run.rewardOffer) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]);
    }
  } else if (run.status === 'event') run = resolveEventChoice(run, 0);
  else if (run.status === 'camp') run = applyCampHeal(run);
  return run;
}
function enterNode(id: string, options: NewRunOptions = {}): RunState {
  let run = createNewRun(41, options);
  function pathTo(current: string): string[] | undefined {
    if (current === id) return [id];
    for (const next of run.map.nodes.find(node => node.id === current)!.nextIds) {
      const path = pathTo(next); if (path) return [current, ...path];
    }
  }
  const path = pathTo(run.map.startNodeId)!;
  for (const current of path) {
    run = chooseMapNode(run, current);
    if (current !== id) run = completeNode(run);
  }
  return run;
}

describe('class starter decks', () => {
  it('keeps default progression and provides eight exclusive cards per class', () => {
    const initial = createNewRun(42);
    expect(initial).toEqual(createNewRun(42, { classId: 'concurrency', ascensionLevel: 0 }));
    expect(initial).toMatchObject({ classId: 'concurrency', ascensionLevel: 0, playerHp: 30, playerMaxHp: 30 });
    expect(initial.deck.map(card => card.defId)).toEqual(CLASS_STARTER_DECK_IDS.concurrency);
    for (const classId of ['concurrency', 'resilience', 'ops'] as const) {
      const run = createNewRun(42, { classId });
      expect(run.deck.map(card => card.defId)).toEqual(CLASS_STARTER_DECK_IDS[classId]);
      expect(run.deck).toHaveLength(12); expect(new Set(run.deck.map(card => card.uid)).size).toBe(12);
      expect(run.deck.every(card => COLLECTIBLE_CARD_IDS.includes(card.defId))).toBe(true);
      expect(run.deck.filter(card => !STARTER_DECK_IDS.includes(card.defId))).toHaveLength(classId === 'resilience' ? 6 : 7);
      expect(isRunState(run)).toBe(true);
      expect(startCurrentBattle(chooseMapNode(run, run.map.startNodeId)).state.playerClassId).toBe(classId);
    }
  });
  it.each(['unknown', '__proto__', 'constructor', null, 1])('rejects invalid persisted class %j', classId => {
    expect(isRunState({ ...createNewRun(42), classId })).toBe(false);
  });
  it('rejects unknown classes at new-run creation', () => {
    expect(() => createNewRun(42, { classId: 'unknown' as HeroClassId })).toThrow();
  });
});

describe('camp card removal', () => {
  it('removes by UID, preserves source state and card numbering, and consumes one camp action', () => {
    const input = enterNode('node_7_0');
    input.deck[1].defId = input.deck[0].defId; input.deck[0].upgraded = true;
    const snapshot = structuredClone(input); const removed = input.deck[0].uid;
    const result = applyCampRemove(input, removed);
    expect(result.status).toBe('map'); expect(result.deck).toHaveLength(input.deck.length - 1);
    expect(result.deck.some(card => card.uid === removed)).toBe(false); expect(result.deck[0]).toEqual(input.deck[1]);
    expect(result.nextCardUid).toBe(input.nextCardUid); expect(result.encounteredCardIds).toEqual(input.encounteredCardIds);
    expect(result.playerHp).toBe(input.playerHp); expect(input).toEqual(snapshot); expect(isRunState(result)).toBe(true);
    expect(() => applyCampRemove(result, result.deck[0].uid)).toThrow();
    expect(() => applyCampHeal(result)).toThrow(); expect(() => applyCampUpgrade(result, result.deck[0].uid)).toThrow();
  });
  it('allows the ninth card to be removed and refuses eight cards or missing UIDs without mutation', () => {
    expect(MIN_DECK_SIZE).toBe(8);
    const input = enterNode('node_4_1'); input.deck = input.deck.slice(0, 9);
    const result = applyCampRemove(input, input.deck[0].uid);
    expect(result.deck).toHaveLength(8); expect(isRunState(result)).toBe(true);
    const camp = { ...result, status: 'camp' as const }; const snapshot = structuredClone(camp);
    expect(() => applyCampRemove(camp, camp.deck[0].uid)).toThrow(); expect(camp).toEqual(snapshot);
    expect(() => applyCampRemove(input, 'unknown')).toThrow(); expect(input.deck).toHaveLength(9);
    expect(() => applyCampRemove(createNewRun(1), 'card_1')).toThrow();
  });
  it('uses a fresh UID when a removed deck slot is later replenished by rewards', () => {
    const input = enterNode('node_4_1'); const removed = input.deck.at(-1)!.uid;
    const nextUid = input.nextCardUid; let run = applyCampRemove(input, removed);
    run = chooseMapNode(run, 'node_5_1'); run = resolveBattleOutcome(run, 'player', stats());
    run = pickRewardCardPack(run, 0);
    expect(run.deck.some(card => card.uid === removed)).toBe(false);
    expect(run.deck.some(card => card.uid === `card_${nextUid}`)).toBe(true); expect(run.nextCardUid).toBeGreaterThan(nextUid);
    expect(isRunState(run)).toBe(true);
  });
});

describe('ascension rules and save boundary', () => {
  it.each([
    [0, 0, 12, 6, 0, 30, 0, 0], [1, 3, 12, 6, 0, 30, 0, 0],
    [2, 3, 9, 4, 0, 30, 0, 0], [3, 3, 9, 4, 1, 30, 0, 0],
    [4, 3, 9, 4, 1, 26, 0, 0], [5, 3, 9, 4, 1, 26, 6, 0.6],
  ])('applies every cumulative level-%i rule through progression and battle creation', (level, hp, camp, heal, energy, maxHp, bossHp, ratio) => {
    expect(MAX_ASCENSION_LEVEL).toBe(5);
    expect(getAscensionRules(level)).toEqual({ enemyBonusHp: hp, campHeal: camp, battleHeal: heal, eliteBonusEnergy: energy,
      playerMaxHp: maxHp, finalBossBonusHp: bossHp, finalBossPhaseTwoRatio: ratio });
    const options = { ascensionLevel: level, classId: 'ops' as const };
    const initial = createNewRun(41, options); expect(initial.playerHp).toBe(maxHp); expect(initial.playerMaxHp).toBe(maxHp);
    for (const id of ['node_1_0', 'node_2_0', 'node_3_1', 'node_4_0', 'node_5_1', 'node_6_0', 'node_6_1', 'node_8_0']) {
      const run = enterNode(id, options); const snapshot = structuredClone(run);
      const node = run.map.nodes.find(item => item.id === id)!; const encounter = ENCOUNTERS_BY_ID[node.encounterId!];
      const battle = startCurrentBattle(run).state;
      expect(battle.enemy.maxHp).toBe(encounter.maxHp + hp + (node.empowered ? 6 : 0) + (node.type === 'boss' ? bossHp : 0));
      expect(battle.enemy.hp).toBe(battle.enemy.maxHp);
      expect(battle.enemy.maxEnergy).toBe((node.empowered ? 1 : 0) + (node.type === 'elite' ? energy : 0));
      expect(battle.enemy.energy).toBe(battle.enemy.maxEnergy); expect(battle.player.maxHp).toBe(maxHp); expect(battle.player.hp).toBe(run.playerHp);
      const won = resolveBattleOutcome(run, 'player', stats(10)); expect(won.playerHp).toBe(10 + heal); expect(isRunState(won)).toBe(true);
      const capped = resolveBattleOutcome(run, 'player', stats(maxHp)); expect(capped.playerHp).toBe(maxHp); expect(isRunState(capped)).toBe(true);
      const dead = resolveBattleOutcome(run, 'enemy', stats(0)); expect(dead.playerHp).toBe(0); expect(isRunState(dead)).toBe(true);
      expect(run).toEqual(snapshot);
    }
    const run = enterNode('node_7_0', options); run.playerHp = 10;
    expect(applyCampHeal(run).playerHp).toBe(10 + camp); run.playerHp = maxHp - 1;
    const capped = applyCampHeal(run); expect(capped.playerHp).toBe(maxHp);
    const saved = storage(); expect(saveRun(capped, saved)).toBe(true); expect(loadRun(saved)).toEqual(capped);
  });
  it.each([-1, 6, 1.1, NaN, Infinity, '2', null])('rejects invalid ascension input %j', level => {
    expect(() => getAscensionRules(level as number)).toThrow();
    expect(isRunState({ ...createNewRun(1), ascensionLevel: level })).toBe(false);
    if (level !== null) expect(() => createNewRun(1, { ascensionLevel: level as number })).toThrow();
  });
  it('keeps omitted class and level compatible and rejects mismatched maximum or recorded health', () => {
    const legacy = createNewRun(41); delete legacy.classId; delete legacy.ascensionLevel;
    expect(isRunState(legacy)).toBe(true); const saved = storage(); expect(saveRun(legacy, saved)).toBe(true); expect(loadRun(saved)).toEqual(legacy);
    const battle = startCurrentBattle(chooseMapNode(legacy, legacy.map.startNodeId)).state;
    expect(battle.playerClassId).toBe('concurrency'); expect(battle.player.maxHp).toBe(30);
    const hard = createNewRun(41, { ascensionLevel: 4 });
    expect(isRunState({ ...hard, playerMaxHp: 30 })).toBe(false); expect(isRunState({ ...hard, playerHp: 27 })).toBe(false);
    const run = enterNode('node_1_0', { ascensionLevel: 4 });
    expect(() => resolveBattleOutcome(run, 'player', stats(27))).toThrow();
    const won = resolveBattleOutcome(run, 'player', stats(20)); won.lastBattleStats!.playerHp = 27;
    expect(isRunState(won)).toBe(false);
  });
  it.each([0, 1, 4, 5])('triggers the final phase at the actual level-%i threshold once', level => {
    const run = enterNode('node_8_0', { ascensionLevel: level });
    let battle = startCurrentBattle(run).state;
    const threshold = level === 5 ? Math.ceil(battle.enemy.maxHp * 0.6) : 19;
    expect(level === 5 ? battle.enemyPhaseTwoHpThreshold : ENCOUNTERS_BY_ID.enc_5_spike.phaseTwoHpThreshold).toBe(threshold);
    battle.relicIds = []; battle.player.cardsPlayedThisTurn = 0; battle.enemy.hp = threshold + 2; battle.player.energy = 10;
    let cardUid = addCard(battle, 'spell_dmg_1_2');
    const result = reduceBattle(battle, { type: 'PLAY_CARD', cardUid, target: { kind: 'hero', side: 'enemy' } });
    expect(result.state.enemy.hp).toBe(threshold); expect(result.state.enemyPhaseTwoTriggered).toBe(true);
    expect(result.events.filter(event => event.type === 'BOSS_PHASE_SHIFT')).toHaveLength(1);
    battle = result.state; cardUid = addCard(battle, 'spell_dmg_1_2');
    expect(reduceBattle(battle, { type: 'PLAY_CARD', cardUid, target: { kind: 'hero', side: 'enemy' } }).events.some(event => event.type === 'BOSS_PHASE_SHIFT')).toBe(false);
  });
});

describe('directed strategic map', () => {
  const edges = {
    node_1_0: ['node_2_0', 'node_2_1'], node_2_0: ['node_3_0', 'node_3_1'], node_2_1: ['node_3_1'],
    node_3_0: ['node_4_0'], node_3_1: ['node_4_0', 'node_4_1'], node_4_0: ['node_5_0', 'node_5_1'], node_4_1: ['node_5_1'],
    node_5_0: ['node_6_0'], node_5_1: ['node_6_0', 'node_6_1'], node_6_0: ['node_7_0'], node_6_1: ['node_7_0'],
    node_7_0: ['node_8_0'], node_8_0: [],
  };
  it('matches the specified topology with no unreachable nodes, backward edges or dead ends', () => {
    for (let seed = 0; seed < 32; seed++) {
      const map = createRunMap(seed);
      expect(Object.fromEntries(map.nodes.map(node => [node.id, node.nextIds]))).toEqual(edges);
      const visited = new Set<string>();
      function walk(id: string) {
        visited.add(id); const node = map.nodes.find(item => item.id === id)!;
        if (!node.nextIds.length) expect(node.id).toBe('node_8_0');
        for (const next of node.nextIds) { expect(map.nodes.find(item => item.id === next)!.layer).toBe(node.layer + 1); walk(next); }
      }
      walk(map.startNodeId); expect(visited.size).toBe(map.nodes.length);
      // 同层节点的数组顺序也是地图的左右顺序；端点顺序相反即为交叉边。
      for (let layer = 1; layer < 8; layer++) {
        const from = map.nodes.filter(node => node.layer === layer);
        const to = map.nodes.filter(node => node.layer === layer + 1);
        const links = from.flatMap((node, source) => node.nextIds.map(id => ({ source, target: to.findIndex(next => next.id === id) })));
        for (const a of links) for (const b of links) expect((a.source - b.source) * (a.target - b.target)).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it('allows every complete route and validates intermediate saves for all six difficulty levels', () => {
    function walk(input: RunState) {
      const ids = input.currentNodeId ? input.map.nodes.find(node => node.id === input.currentNodeId)!.nextIds : [input.map.startNodeId];
      if (!ids.length) { expect(input.status).toBe('victory'); return; }
      for (const id of ids) {
        const entered = chooseMapNode(input, id); expect(isRunState(entered)).toBe(true);
        const completed = completeNode(entered); expect(isRunState(completed)).toBe(true); walk(completed);
      }
    }
    for (let level = 0; level <= 5; level++) walk(createNewRun(41, { ascensionLevel: level }));
  });
  it('rejects formerly connected but now unreachable branches', () => {
    for (const [from, to] of [['node_2_1', 'node_3_0'], ['node_3_0', 'node_4_1'], ['node_4_1', 'node_5_0'], ['node_5_0', 'node_6_1']]) {
      const run = completeNode(enterNode(from)); const snapshot = structuredClone(run);
      expect(() => chooseMapNode(run, to)).toThrow('Node is not reachable'); expect(run).toEqual(snapshot);
      const corrupt = structuredClone(run); corrupt.map.nodes.find(node => node.id === from)!.nextIds.push(to);
      expect(isRunState(corrupt)).toBe(false);
    }
  });
});
