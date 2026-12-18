import { describe, expect, it } from 'vitest';
import { applyCampHeal, applyCampUpgrade, chooseMapNode, clearRun, createNewRun as createCampaignRun, getEncounterByStage,
  isRunState, loadRun, pickRewardCardPack, pickRewardRelic, resolveBattleOutcome, resolveEventChoice,
  RUN_STORAGE_KEY, saveRun, skipReward, startCurrentBattle } from '../run';
import { createV4RunMap as createRunMap } from '../legacy';
import { EVENTS, EVENTS_BY_ID } from '../events';
import { RELICS } from '../relics';
import { ENCOUNTERS_BY_ID } from '../encounters';
import { reduceBattle } from '../reducer';
import type { BattleStats, RunState } from '../types';
import type { RunStorage } from '../run';
// 旧八层与 v1 规则存档继续沿原路径推进；新十层战役与 v2 经济由 campaigns.test、balance.test 与 map-economy-events-v2.test 验证。
const createNewRun = (seed: number, options = {}) => ({ ...createCampaignRun(seed, { rulesVersion: 1, ...options }), map: createRunMap(seed) });
const stats = (playerHp = 20): BattleStats => ({ playerHp, cardsPlayed: 5, turns: 8, encounteredCardIds: ['unit_rush_1_1'] });
class MemoryStorage implements RunStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}
const firstBattle = (seed = 1) => { const run = createNewRun(seed); return chooseMapNode(run, run.map.startNodeId); };
const reward = (seed = 1) => resolveBattleOutcome(firstBattle(seed), 'player', stats());
function collectRewards(input: RunState): RunState {
  const run = pickRewardCardPack(input, 0);
  return run.rewardOffer ? pickRewardRelic(run, run.rewardOffer.relicIds[0]) : run;
}
function advance(input: RunState, branch = 0): RunState {
  const allowed = input.currentNodeId ? input.map.nodes.find(node => node.id === input.currentNodeId)!.nextIds : [input.map.startNodeId];
  return chooseMapNode(input, allowed[Math.min(branch, allowed.length - 1)]);
}
function beforeLayer(layer: number, seed = 1): RunState {
  let run = createNewRun(seed);
  while (run.visitedNodeIds.length < layer - 1) {
    run = advance(run);
    if (run.status === 'in_battle') run = collectRewards(resolveBattleOutcome(run, 'player', stats()));
    else if (run.status === 'camp') run = applyCampHeal(run);
    else if (run.status === 'event') run = resolveEventChoice(run, 0);
  }
  return run;
}
function enterEvent(eventId: string): RunState {
  for (let seed = 0; seed < 100; seed++) {
    for (const layer of [2, 3, 5]) {
      const candidate = beforeLayer(layer, seed);
      const node = candidate.map.nodes.find(item => item.layer === layer && item.eventId === eventId);
      if (node && candidate.map.nodes.find(item => item.id === candidate.currentNodeId)!.nextIds.includes(node.id)) return chooseMapNode(candidate, node.id);
    }
  }
  throw new Error('Event seed not found');
}
describe('branch map and progression', () => {
  it('generates eight connected layers with seeded event assignments', () => {
    const expected = [['battle'], ['battle', 'event'], ['event', 'battle'], ['elite', 'camp'], ['event', 'battle'], ['elite', 'battle'], ['camp'], ['boss']];
    for (const seed of [0, 1, 42, 0xffffffff]) {
      const map = createRunMap(seed);
      expect(map).toEqual(createRunMap(seed)); expect(new Set(map.nodes.map(node => node.id)).size).toBe(13);
      expected.forEach((types, index) => expect(map.nodes.filter(node => node.layer === index + 1).map(node => node.type)).toEqual(types));
      for (const node of map.nodes) {
        if (node.layer === 8) expect(node.nextIds).toEqual([]);
        else expect(node.nextIds.length).toBeGreaterThan(0);
        for (const id of node.nextIds) expect(map.nodes.find(item => item.id === id)?.layer).toBe(node.layer + 1);
        if (node.encounterId) expect(ENCOUNTERS_BY_ID[node.encounterId]).toBeDefined();
        if (node.eventId) expect(EVENTS_BY_ID[node.eventId]).toBeDefined();
      }
    }
    expect(createRunMap(1)).not.toEqual(createRunMap(2));
  });
  it('requires reachable nodes and starts reproducible upgraded battles', () => {
    const initial = createNewRun(123);
    expect(initial.deck).toHaveLength(12); expect(new Set(initial.deck.map(card => card.uid)).size).toBe(12); expect(isRunState(initial)).toBe(true);
    expect(() => startCurrentBattle(initial)).toThrow(); expect(() => chooseMapNode(initial, 'node_2_0')).toThrow();
    const run = firstBattle(123);
    expect(run.status).toBe('in_battle'); expect(initial.visitedNodeIds).toEqual([]);
    expect(startCurrentBattle(run)).toEqual(startCurrentBattle(run));
    expect(startCurrentBattle(run).state.encounterId).toBe(getEncounterByStage(1).id);
    expect(() => chooseMapNode(run, run.currentNodeId!)).toThrow(); expect(() => getEncounterByStage(0)).toThrow();
    for (const seed of [NaN, -1, 0.5, 0x100000000]) expect(() => createNewRun(seed)).toThrow();
    run.deck[0].upgraded = true;
    const battle = startCurrentBattle(run).state;
    expect([...battle.player.hand, ...battle.player.deck].find(card => card.defId === run.deck[0].defId)?.upgraded).toBe(true);
  });
  it.each(Array.from({ length: 32 }, (_, route) => route))('completes branch route %i with valid intermediate saves', route => {
    let run = createNewRun(route); const storage = new MemoryStorage();
    const check = () => { expect(isRunState(run)).toBe(true); expect(saveRun(run, storage)).toBe(true); expect(loadRun(storage)).toEqual(run); };
    check();
    for (let layer = 1; layer <= 8; layer++) {
      run = advance(run, layer >= 2 && layer <= 6 ? route >> (layer - 2) & 1 : 0); check(); expect(run.stage).toBe(layer);
      if (run.status === 'in_battle') {
        const node = run.map.nodes.find(node => node.id === run.currentNodeId)!; const battle = startCurrentBattle(run).state;
        expect(battle.enemy.maxHp).toBe(ENCOUNTERS_BY_ID[node.encounterId!].maxHp + (node.empowered ? 6 : 0));
        if (node.empowered) expect(battle.enemy.maxEnergy).toBe(1);
        run = resolveBattleOutcome(run, 'player', stats(19)); check(); expect(run.playerHp).toBe(25);
        if (layer !== 8) {
          const offer = run.rewardOffer!;
          expect(new Set(offer.cardPacks.map(pack => pack.archetype)).size).toBe(3);
          expect(offer.relicIds).toHaveLength(layer === 1 || node.type === 'elite' ? 3 : 0);
          expect(offer.relicIds.every(id => !run.relicIds.includes(id))).toBe(true);
          run = route % 2 ? skipReward(run) : pickRewardCardPack(run, 0); check();
          if (run.rewardOffer) { run = pickRewardRelic(run, run.rewardOffer.relicIds[0]); check(); }
        }
      } else if (run.status === 'camp') { run = applyCampUpgrade(run, run.deck.find(card => !card.upgraded)!.uid); check(); }
      else if (run.status === 'event') { run = resolveEventChoice(run, 0); check(); }
    }
    expect(run.status).toBe('victory'); expect(() => startCurrentBattle(run)).toThrow();
  });
  it('heals six and waits for both rewards in either order, allowing card skips', () => {
    const input = resolveBattleOutcome(firstBattle(2), 'player', stats(10)); expect(input.playerHp).toBe(16);
    const withCard = pickRewardCardPack(input, 1);
    expect(withCard.status).toBe('reward'); expect(withCard.deck.length).toBeGreaterThan(input.deck.length); expect(isRunState(withCard)).toBe(true); expect(input.deck).toHaveLength(12);
    expect(() => pickRewardCardPack(withCard, 0)).toThrow(); expect(() => skipReward(withCard)).toThrow();
    const withRelic = pickRewardRelic(input, input.rewardOffer!.relicIds[0]); expect(isRunState(withRelic)).toBe(true);
    expect(() => pickRewardRelic(withRelic, input.rewardOffer!.relicIds[1])).toThrow();
    const skipped = skipReward(withRelic); expect(skipped.status).toBe('map'); expect(skipped.deck).toEqual(input.deck);
    expect(() => skipReward(skipped)).toThrow(); expect(() => pickRewardCardPack(input, -1)).toThrow(); expect(() => pickRewardRelic(input, 'missing')).toThrow();
    expect(() => chooseMapNode(skipped, 'node_3_0')).toThrow(); expect(() => chooseMapNode(skipped, 'node_1_0')).toThrow();
  });
  it('records a real fatigue defeat and rejects repeated outcomes or invalid statistics', () => {
    const input = firstBattle(); const battle = startCurrentBattle(input).state;
    battle.activeSide = 'enemy'; battle.player.hp = 1; battle.player.deck = []; battle.player.fatigueCount = 5;
    const ended = reduceBattle(battle, { type: 'END_TURN' }).state;
    const run = resolveBattleOutcome(input, ended.winner!, { playerHp: ended.player.hp, cardsPlayed: ended.player.cardsPlayedThisBattle, turns: ended.turn, encounteredCardIds: [] });
    expect(run.status).toBe('defeat'); expect(run.playerHp).toBe(0); expect(isRunState(run)).toBe(true);
    expect(() => pickRewardCardPack(run, 0)).toThrow(); expect(() => resolveBattleOutcome(run, 'enemy', stats(0))).toThrow();
    expect(() => resolveBattleOutcome(input, 'player', stats(0))).toThrow(); expect(() => resolveBattleOutcome(input, 'enemy', stats(2))).toThrow();
    expect(() => resolveBattleOutcome(input, 'player', { ...stats(), turns: -1 })).toThrow();
  });
});
describe('events and camps', () => {
  it.each(EVENTS.slice(0, 8).flatMap(event => event.options.map((option, optionIndex) => ({ event, option, optionIndex }))))('resolves $event.id option $optionIndex deterministically', ({ event, option, optionIndex }) => {
    const input = enterEvent(event.id); input.playerHp = 15; const snapshot = structuredClone(input);
    const result = resolveEventChoice(input, optionIndex);
    expect(result).toEqual(resolveEventChoice(input, optionIndex)); expect(input).toEqual(snapshot); expect(result.status).toBe('map'); expect(isRunState(result)).toBe(true);
    let hp = input.playerHp;
    for (const effect of option.effects) {
      if (effect.type === 'heal') hp = Math.min(30, hp + effect.amount);
      if (effect.type === 'lose_hp') hp = Math.max(0, hp - effect.amount);
      if (effect.type === 'gain_relic') expect(result.relicIds.length).toBe(input.relicIds.length + 1);
      if (effect.type === 'remove_card') expect(result.deck).toHaveLength(input.deck.length - 1);
      if (effect.type === 'add_card') expect(result.deck.filter(card => card.defId === effect.defId)).toHaveLength(input.deck.filter(card => card.defId === effect.defId).length + 1);
      if (effect.type === 'upgrade_random') expect(result.deck.filter(card => card.upgraded)).toHaveLength(Math.min(input.deck.length, input.deck.filter(card => card.upgraded).length + effect.amount));
    }
    expect(result.playerHp).toBe(hp); expect(() => resolveEventChoice(result, optionIndex)).toThrow();
    expect(() => resolveEventChoice(input, -1)).toThrow(); expect(() => resolveEventChoice(input, 1.5)).toThrow();
  });
  it('turns lethal event costs into defeat and safely falls back for absent removal without mutation', () => {
    const run = enterEvent(EVENTS[0].id); run.playerHp = 1;
    const result = resolveEventChoice(run, 0); expect(result.status).toBe('defeat'); expect(isRunState(result)).toBe(true);
    run.deck = run.deck.filter(card => card.defId !== 'unit_van_2_3'); const snapshot = structuredClone(run);
    expect(resolveEventChoice(run, 1).deck).toHaveLength(run.deck.length - 1); expect(run).toEqual(snapshot);
  });
  it.each([4, 7])('offers exactly one camp action at layer %i', layer => {
    const beforeCamp = layer === 4 ? collectRewards(resolveBattleOutcome(advance(beforeLayer(3), 1), 'player', stats())) : beforeLayer(layer);
    const camp = advance(beforeCamp, layer === 4 ? 1 : 0); camp.playerHp = 10;
    expect(camp.status).toBe('camp'); expect(isRunState(camp)).toBe(true);
    const healed = applyCampHeal(camp); expect(healed.playerHp).toBe(22); expect(healed.deck).toEqual(camp.deck); expect(isRunState(healed)).toBe(true);
    expect(() => applyCampHeal(healed)).toThrow();
    const target = camp.deck.find(entry => !entry.upgraded)!;
    const existingUpgrades = camp.deck.filter(entry => entry.upgraded).length;
    const upgraded = applyCampUpgrade(camp, target.uid);
    expect(upgraded.playerHp).toBe(10); expect(upgraded.deck.find(entry => entry.uid === target.uid)?.upgraded).toBe(true); expect(target.upgraded).toBeUndefined();
    expect(upgraded.deck.filter(entry => entry.upgraded)).toHaveLength(existingUpgrades + 1); expect(isRunState(upgraded)).toBe(true);
    expect(() => applyCampUpgrade(camp, 'missing')).toThrow(); camp.deck[0].upgraded = true; expect(() => applyCampUpgrade(camp, camp.deck[0].uid)).toThrow();
    camp.playerHp = 27; expect(applyCampHeal(camp).playerHp).toBe(30);
  });
});
describe('storage boundary', () => {
  it.each(['{', 'null', '[]', '42', '{}', '{"version":1}', '{"version":2}', '{"__proto__":{"version":2}}'])('recovers from invalid input: %s', raw => {
    const storage = new MemoryStorage(); storage.setItem(RUN_STORAGE_KEY, raw); expect(loadRun(storage)).toBeNull();
  });
  it('drops legacy saves in either key and clears the current save', () => {
    const storage = new MemoryStorage(); const old = { ...createNewRun(1), version: 1 };
    storage.setItem('deck-rogue.run.v1', JSON.stringify(old)); expect(loadRun(storage)).toBeNull();
    storage.setItem(RUN_STORAGE_KEY, JSON.stringify(old)); expect(loadRun(storage)).toBeNull();
    expect(saveRun(createNewRun(1), storage)).toBe(true); expect(clearRun(storage)).toBe(true); expect(loadRun(storage)).toBeNull();
  });
  it.each([
    { stage: 0 }, { stage: 9 }, { stage: 6 }, { playerHp: -1 }, { playerHp: 31 }, { playerHp: 0 }, { playerMaxHp: 31 }, { seed: 0.5 },
    { deck: [{ uid: 'card_1', defId: 'unknown' }] }, { deck: [{ uid: 'card_1', defId: 'token_rush_1_1' }] }, { deck: [] }, { deckIds: [] }, { nextCardUid: 12 },
    { relicIds: ['relic_extra_draw', 'relic_extra_draw'] }, { relicIds: ['unknown'] }, { status: 'unknown' }, { status: 'victory' }, { status: 'reward' },
    { status: 'event' }, { status: 'camp' }, { status: 'in_battle' }, { lastBattleStats: { playerHp: 5 } }, { defeatedEncounterIds: ['enc_2_leak'] },
    { encounteredCardIds: ['unknown'] }, { map: null }, { visitedNodeIds: ['node_2_0'] }, { currentNodeId: 'node_1_0' },
  ])('rejects corrupted fields %j', patch => {
    const storage = new MemoryStorage(); const invalid = { ...createNewRun(7), ...patch };
    expect(isRunState(invalid)).toBe(false); expect(saveRun(invalid as RunState, storage)).toBe(false);
    storage.setItem(RUN_STORAGE_KEY, JSON.stringify(invalid)); expect(loadRun(storage)).toBeNull();
  });
  it.each([
    (run: RunState) => { run.deck[1].uid = run.deck[0].uid; },
    (run: RunState) => { run.deck[0].uid = 'card_999'; },
    (run: RunState) => { run.deck[0].uid = 'card_01'; },
    (run: RunState) => { Object.assign(run.deck[0], { upgraded: 'true' }); },
    (run: RunState) => { run.map.nodes[0].nextIds = ['node_8_0']; },
    (run: RunState) => { run.map.nodes[1].type = 'event'; },
    (run: RunState) => { run.map.nodes[2].eventId = 'unknown'; },
    (run: RunState) => { run.map.nodes[10].empowered = false; },
    (run: RunState) => { run.map.nodes[0].encounterId = 'enc_5_spike'; },
    (run: RunState) => { run.visitedNodeIds = ['node_1_0', 'node_3_0']; run.currentNodeId = 'node_3_0'; run.stage = 3; },
    (run: RunState) => { run.currentNodeId = 'node_2_0'; },
    (run: RunState) => { run.stage = 2; },
    (run: RunState) => { run.status = 'camp'; },
    (run: RunState) => { run.status = 'event'; },
    (run: RunState) => { run.defeatedEncounterIds = ['enc_2_leak']; },
    (run: RunState) => { run.rewardOffer!.cardPacks[0].cardIds = ['unknown', 'unknown']; },
    (run: RunState) => { run.rewardOffer!.cardPacks[0].archetype = 'starter' as never; },
    (run: RunState) => { run.rewardOffer!.cardPacks[1] = run.rewardOffer!.cardPacks[0]; },
    (run: RunState) => { run.rewardOffer!.cardPicked = true; run.rewardOffer!.relicPicked = true; },
    (run: RunState) => { run.relicIds.push(run.rewardOffer!.relicIds[0]); },
    (run: RunState) => { run.rewardOffer!.relicIds.pop(); },
    (run: RunState) => { run.lastBattleStats!.playerHp = 0; },
    (run: RunState) => { delete run.lastBattleStats; },
  ])('rejects nested corruption case %#', corrupt => {
    const run = reward(7); corrupt(run); expect(isRunState(run)).toBe(false);
    const storage = new MemoryStorage(); storage.setItem(RUN_STORAGE_KEY, JSON.stringify(run)); expect(loadRun(storage)).toBeNull();
  });
  it('rejects reward data outside reward status and inconsistent terminal paths', () => {
    const completed = collectRewards(reward());
    expect(isRunState({ ...completed, rewardOffer: reward().rewardOffer })).toBe(false); expect(isRunState({ ...completed, status: 'defeat' })).toBe(false);
    expect(isRunState({ ...firstBattle(), status: 'victory' })).toBe(false); expect(isRunState({ ...firstBattle(), status: 'map' })).toBe(false);
  });
  it('rejects sparse nested arrays and malformed status objects without throwing', () => {
    const states: unknown[] = [
      { ...createNewRun(1), status: { toString: null } },
      { ...createNewRun(1), visitedNodeIds: Array(1) },
      { ...createNewRun(1), deck: Array(12) },
      { ...reward(), rewardOffer: { ...reward().rewardOffer, cardPacks: Array(3) } },
    ];
    const sparseMap = createNewRun(1); delete sparseMap.map.nodes[0]; states.push(sparseMap);
    const sparseEdges = createNewRun(1); delete sparseEdges.map.nodes[0].nextIds[0]; states.push(sparseEdges);
    for (const state of states) { expect(() => isRunState(state)).not.toThrow(); expect(isRunState(state)).toBe(false); }
  });
  it('rejects a completed mandatory relic node with no acquired relic and impossible event defeat', () => {
    const completed = collectRewards(reward()); completed.relicIds = []; expect(isRunState(completed)).toBe(false);
    const event = enterEvent(EVENTS[3].id); event.status = 'defeat'; event.playerHp = 0; expect(isRunState(event)).toBe(false);
  });
  it('handles denied or unavailable storage without throwing', () => {
    const storage: RunStorage = { getItem() { throw new Error('unavailable'); }, setItem() { throw new Error('unavailable'); }, removeItem() { throw new Error('unavailable'); } };
    expect(loadRun(storage)).toBeNull(); expect(saveRun(createNewRun(1), storage)).toBe(false); expect(clearRun(storage)).toBe(false); expect(loadRun()).toBeNull();
  });
});


describe('expanded content pools', () => {
  it('samples every event through reachable map nodes and resolves both new events', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 100; seed++) {
      const map = createRunMap(seed);
      expect(createRunMap(seed)).toEqual(map);
      for (const node of map.nodes) if (node.eventId) seen.add(node.eventId);
    }
    expect([...seen].sort()).toEqual(EVENTS.slice(0, 8).map(event => event.id).sort());
    expect(EVENTS.slice(0, 8)).toHaveLength(8);
    for (const [id, cardId, hpCost] of [
      ['event_replica_cutover', 'unit_replica_canary_3_2_4', 3],
      ['event_ledger_reconcile', 'spell_reconcile_audit_4', 4],
    ] as const) {
      const input = enterEvent(id); input.playerHp = 20;
      const snapshot = structuredClone(input); const result = resolveEventChoice(input, 0);
      expect(result.playerHp).toBe(20 - hpCost); expect(result.deck.at(-1)?.defId).toBe(cardId);
      expect(result.encounteredCardIds).toContain(cardId); expect(result.relicIds).toHaveLength(input.relicIds.length + 1);
      expect(input).toEqual(snapshot); expect(isRunState(result)).toBe(true);
      input.playerHp = hpCost;
      const lethal = resolveEventChoice(input, 0); expect(lethal.status).toBe('defeat'); expect(isRunState(lethal)).toBe(true);
    }
  });
  it('accepts all thirty-six relics at the save boundary and rejects unknown, duplicate, or version-mismatched IDs', () => {
    expect(RELICS).toHaveLength(36);
    const nonStarterIds = RELICS.filter(relic => !relic.starterClass).map(relic => relic.id);
    const run = createCampaignRun(42, { rulesVersion: 3 });
    run.relicIds = ['relic_class_concurrency', ...nonStarterIds];
    expect(run.relicIds).toHaveLength(31); expect(isRunState(run)).toBe(true);
    const storage = new MemoryStorage(); expect(saveRun(run, storage)).toBe(true); expect(loadRun(storage)).toEqual(run);
    expect(isRunState({ ...run, relicIds: [...run.relicIds, 'unknown'] })).toBe(false);
    expect(isRunState({ ...run, relicIds: [...run.relicIds, run.relicIds[0]] })).toBe(false);
    // 规则 2 旧存档禁止携带规则 3 新增的专属开局插件
    const v2Run = createCampaignRun(42, { rulesVersion: 2 });
    expect(isRunState({ ...v2Run, relicIds: [...v2Run.relicIds, 'relic_loadout_recycle'] })).toBe(false);
  });
});
