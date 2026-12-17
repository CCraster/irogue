import { CARDS_BY_ID, COLLECTIBLE_CARD_IDS } from './cards';
import { EVENTS } from './events';
import { createSeededRng, shuffle } from './random';
import { RELICS } from './relics';
import type { MapNode, RewardArchetype, RewardOffer, RunMap, RunState } from './types';




/** 每幕事件围绕该幕知识；前两幕通过连线保证至少两场战斗。 */
export function createV4RunMap(seed: number): RunMap {
  const rng = createSeededRng(seed ^ 0x4d4150);
  const early = shuffle(['event_hot_key', 'event_sharding_key', 'event_retry_storm'], rng);
  const cache = shuffle(['event_cache_pattern', 'event_hot_key', 'event_sharding_key'], rng);
  const consistency = shuffle(['event_lock_tradeoff', 'event_replica_cutover', 'event_ledger_reconcile', 'event_split_choice'], rng);
  const layers: Omit<MapNode, 'id' | 'layer' | 'act' | 'nextIds'>[][] = [
    [{ type: 'battle', encounterId: 'enc_1_script' }],
    [{ type: 'battle', encounterId: 'enc_2_leak' }, { type: 'event', eventId: early[0] }],
    [{ type: 'event', eventId: cache[0] }, { type: 'battle', encounterId: 'enc_3_slow_query' }],
    [{ type: 'elite', encounterId: 'enc_4_avalanche' }, { type: 'camp' }],
    [{ type: 'event', eventId: consistency[0] }, { type: 'battle', encounterId: 'enc_elite_deadlock' }],
    [{ type: 'elite', encounterId: 'enc_elite_split_brain' }, { type: 'battle', encounterId: 'enc_elite_deadlock', empowered: true }],
    [{ type: 'camp' }],
    [{ type: 'boss', encounterId: 'enc_5_spike' }],
  ];
  const connections = [[[0, 1]], [[0, 1], [1]], [[0], [0, 1]], [[0, 1], [1]], [[0], [0, 1]], [[0], [0]], [[0]], [[]]];
  const nodeId = (layer: number, branch: number) => `node_${layer + 1}_${branch}`;
  return { campaignId: 'campaign_genesis', layoutVersion: 4, startNodeId: nodeId(0, 0), nodes: layers.flatMap((nodes, layer) => nodes.map((node, branch) => ({
    ...node, id: nodeId(layer, branch), layer: layer + 1, act: (Math.floor(layer / 2) + 1) as MapNode['act'],
    nextIds: connections[layer][branch].map(nextBranch => nodeId(layer + 1, nextBranch)),
  }))) };
}

/** 仅供存档迁移重建旧版固定拓扑；新征程始终采用 createRunMap。 */
export function createLegacyRunMap(seed: number): RunMap {
  const rng = createSeededRng(seed ^ 0x4d4150);
  const eventIds = shuffle(EVENTS.slice(0, 8).map(event => event.id), rng);
  const layers: Omit<MapNode, 'id' | 'layer' | 'act' | 'nextIds'>[][] = [
    [{ type: 'battle', encounterId: 'enc_1_script' }],
    [{ type: 'battle', encounterId: 'enc_2_leak' }, { type: 'event', eventId: eventIds[0] }],
    [{ type: 'event', eventId: eventIds[1] }, { type: 'battle', encounterId: 'enc_3_slow_query' }],
    [{ type: 'elite', encounterId: 'enc_elite_deadlock' }, { type: 'camp' }],
    [{ type: 'battle', encounterId: 'enc_4_avalanche' }, { type: 'event', eventId: eventIds[2] }],
    [{ type: 'elite', encounterId: 'enc_elite_split_brain' },
      { type: 'battle', encounterId: rng() < 0.5 ? 'enc_4_avalanche' : 'enc_3_slow_query', empowered: true }],
    [{ type: 'camp' }], [{ type: 'boss', encounterId: 'enc_5_spike' }],
  ];
  const connections = [[[0, 1]], [[0, 1], [1]], [[0], [0, 1]], [[0, 1], [0]], [[0, 1], [0]], [[0], [0]], [[0]], [[]]];
  const order = [[0], [0, 1], [0, 1], [0, 1], [1, 0], [0, 1], [0], [0]];
  const id = (layer: number, branch: number) => `node_${layer + 1}_${branch}`;
  return { campaignId: 'campaign_genesis', layoutVersion: 3, startNodeId: id(0, 0), nodes: layers.flatMap((nodes, layer) => order[layer].map(branch => ({
    ...nodes[branch], id: id(layer, branch), layer: layer + 1, act: (Math.floor(layer / 2) + 1) as MapNode['act'],
    nextIds: connections[layer][branch].map(next => id(layer + 1, next)),
  }))) };
}
/** 待领取的旧奖励保留原随机序列与选择；完成后新战斗采用新版精选奖励。 */
export function createLegacyRewards(run: RunState): RewardOffer {
  const rng = createSeededRng(run.seed ^ (run.stage * 104729));
  const archetypes: RewardArchetype[] = ['swarm', 'defense', 'control', 'data'];
  const expectsRelic = run.stage === 1 || run.map.nodes.find(node => node.id === run.currentNodeId)?.type === 'elite';
  const cardPacks = shuffle(archetypes, rng).slice(0, 3).map(archetype => ({ archetype,
    cardIds: shuffle(COLLECTIBLE_CARD_IDS.slice(0, 60).filter(id => CARDS_BY_ID[id].archetype === archetype), rng).slice(0, rng() < 0.5 ? 2 : 3) }));
  return { cardPacks, relicIds: expectsRelic ? shuffle(RELICS.filter(relic => !relic.starterClass && !run.relicIds.includes(relic.id)).map(relic => relic.id), rng).slice(0, 3) : [],
    cardPicked: false, relicPicked: !expectsRelic, rerollsRemaining: 1, generation: 'legacy-v3' };
}
