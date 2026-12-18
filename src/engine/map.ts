import { CAMPAIGNS, CAMPAIGNS_BY_ID, type CampaignId } from './campaigns';
import { V2_DECISION_EVENT_IDS } from './events';
import { createSeededRng, shuffle } from './random';
import type { MapNode, RunMap } from './types';

function createV8RunMap(seed: number, campaignId: CampaignId): RunMap {
  const campaign = CAMPAIGNS_BY_ID[campaignId];
  const rng = createSeededRng(seed ^ 0x4d4150 ^ 0x08);
  const campaignDecisions = campaign.eventIds.filter(id => V2_DECISION_EVENT_IDS.includes(id));
  const decisionPool = campaignDecisions.length >= 2 ? campaignDecisions : [...V2_DECISION_EVENT_IDS];
  const decisions = shuffle(decisionPool, rng);
  const diagnostics = shuffle(campaign.diagnosticEventIds, rng);
  const e = campaign.encounterByLayer;
  const elites = shuffle([e.l4Elite, e.l7Elite], rng);
  const regular = [e.l1, ...shuffle([e.l2, e.l3], rng)];
  while (regular.length < 7) {
    const next = shuffle(campaign.regularEncounterIds, rng);
    if (next[0] === regular.at(-1)) next.push(next.shift()!);
    regular.push(...next);
  }
  const layers: Omit<MapNode, 'id' | 'layer' | 'act' | 'nextIds'>[][] = [
    [{ type: 'battle', encounterId: e.l1 }],
    [{ type: 'battle', encounterId: regular[1] }, { type: 'event', eventId: decisions[0] }],
    [{ type: 'event', eventId: diagnostics[0] }, { type: 'battle', encounterId: regular[2] }],
    [{ type: 'elite', encounterId: elites[0] }, { type: 'camp' }],
    [{ type: 'market' }, { type: 'battle', encounterId: regular[3] }],
    [{ type: 'battle', encounterId: regular[4] }, { type: 'event', eventId: decisions[1] }],
    [{ type: 'elite', encounterId: elites[1] }, { type: 'battle', encounterId: regular[5] }],
    [{ type: 'event', eventId: diagnostics[1 % diagnostics.length] }, { type: 'battle', encounterId: regular[6] }],
    [{ type: 'camp' }, { type: 'lab' }],
    [{ type: 'boss', encounterId: e.l10Boss }],
  ];
  // 固定无交叉合法连接模板；第 2 层事件必入第 3 层普通战，第 3 层诊断必入第 4 层精英，第 5 层市场必入第 6 层普通战。
  const flip = () => rng() < 0.5;
  const cross = (fromTop: boolean) => fromTop ? [[0, 1], [1]] : [[0], [0, 1]];
  const flipEarlyBlock = flip();
  if (flipEarlyBlock) {
    for (const idx of [1, 2, 3, 4, 5]) layers[idx].reverse();
  }
  if (flip()) layers[6].reverse();
  if (flip()) layers[7].reverse();
  if (flip()) layers[8].reverse();
  const l4ToL5TopSplits = flip();
  const connections: number[][][] = [
    [[0, 1]],
    cross(!flipEarlyBlock),
    cross(flipEarlyBlock),
    cross(flipEarlyBlock ? !l4ToL5TopSplits : l4ToL5TopSplits),
    cross(flipEarlyBlock),
    cross(flip()),
    cross(flip()),
    cross(flip()),
    [[0], [0]],
    [[]],
  ];
  const id = (layer: number, branch: number) => `node_${layer + 1}_${branch}`;
  return {
    campaignId,
    layoutVersion: 8,
    startNodeId: id(0, 0),
    nodes: layers.flatMap((nodes, layer) => nodes.map((node, branch) => ({
      ...node,
      id: id(layer, branch),
      layer: layer + 1,
      act: (layer < 3 ? 1 : layer < 6 ? 2 : layer < 8 ? 3 : 4),
      nextIds: connections[layer][branch].map(next => id(layer + 1, next)),
    }))),
  };
}

/** 分支边保持纵向有序，两个诊断层之间始终有战斗或营地。 */
export function createRunMap(seed: number, campaignId: CampaignId = 'campaign_genesis', layoutVersion: 5 | 6 | 7 | 8 = 7): RunMap {
  const campaign = CAMPAIGNS_BY_ID[campaignId];
  if (!campaign) throw new Error('Unknown campaign');
  if (layoutVersion === 8) return createV8RunMap(seed, campaignId);
  const rng = createSeededRng(seed ^ 0x4d4150);
  const decisions = shuffle(campaign.eventIds.filter(id => !campaign.diagnosticEventIds.includes(id)), rng);
  const diagnostics = shuffle(campaign.diagnosticEventIds, rng);
  const e = campaign.encounterByLayer;
  const modern = layoutVersion === 7;
  // 旧深渊按当时注册顺序洗牌，避免新增精英改变进行中的路线。
  const elites = modern ? shuffle([e.l4Elite, e.l7Elite], rng) : campaignId === 'campaign_abyss'
    ? shuffle(['enc_4_avalanche', 'enc_elite_split_brain', 'enc_elite_race', 'enc_elite_lock_table', 'enc_incident_pressure'], rng)
    : [e.l4Elite, e.l4Elite];
  if (modern && decisions.length < 3) {
    const other = new Set(CAMPAIGNS.flatMap(c => c.eventIds.filter(id => !c.diagnosticEventIds.includes(id) && !decisions.includes(id))));
    decisions.push(...shuffle([...other], rng).slice(0, 3 - decisions.length));
  }
  // 每轮用尽三种普通遭遇再重新洗牌，跨轮时将重复的首项挪到末尾。
  const regular = modern ? [e.l1, ...shuffle([e.l2, e.l3], rng)]
    : [e.l1, e.l2, e.l2, e.l5, e.l6, layoutVersion === 5 ? e.l4Elite : e.l7Battle, e.l8];
  while (modern && regular.length < 7) {
    const next = shuffle(campaign.regularEncounterIds, rng);
    if (next[0] === regular.at(-1)) next.push(next.shift()!);
    regular.push(...next);
  }
  const layers: Omit<MapNode, 'id' | 'layer' | 'act' | 'nextIds'>[][] = [
    [{ type: 'battle', encounterId: e.l1 }],
    [{ type: 'battle', encounterId: regular[1] }, { type: 'event', eventId: decisions[0] }],
    [{ type: 'event', eventId: diagnostics[0] }, { type: 'battle', encounterId: regular[2] }],
    [{ type: 'elite', encounterId: elites[0] }, { type: 'camp' }],
    [{ type: 'battle', encounterId: regular[3] }, { type: 'event', eventId: decisions[1] }],
    [{ type: 'event', eventId: diagnostics[1] }, { type: 'battle', encounterId: regular[4] }],
    // 旧存档按原遭遇 ID 校验路径、胜场与进行中的战斗快照。
    [{ type: 'elite', encounterId: elites[1] }, { type: 'battle', encounterId: regular[5], ...(!modern && { empowered: true }) }],
    [{ type: 'event', eventId: decisions[modern ? 2 : 0] }, { type: 'battle', encounterId: regular[6] }],
    [{ type: 'camp' }], [{ type: 'boss', encounterId: !modern && campaignId === 'campaign_abyss' ? 'enc_5_spike' : e.l10Boss }],
  ];
  const connections = [[[0, 1]], [[0, 1], [1]], [[0], [0, 1]], [[0, 1], [1]], [[0, 1], [1]], [[0], [0, 1]], [[0, 1], [1]], [[0], [0]], [[0]], [[]]];
  if (modern) {
    // 两条直线保证每个节点可达，只允许一条斜线。第 2、5 层事件后必战，
    // 第 4 层营地后也必战，避免连续三个无战斗节点。
    const flip = () => rng() < 0.5;
    const cross = (fromTop: boolean) => fromTop ? [[0, 1], [1]] : [[0], [0, 1]];
    if (flip()) { layers[1].reverse(); layers[2].reverse(); }
    if (flip()) layers[3].reverse();
    else { layers[4].reverse(); layers[5].reverse(); }
    if (flip()) layers[6].reverse();
    if (flip()) layers[7].reverse();
    connections[1] = cross(layers[1][0].type === 'battle');
    connections[2] = cross(flip());
    connections[3] = cross(layers[3][0].type === 'elite');
    connections[4] = cross(layers[4][0].type === 'battle');
    connections[5] = cross(flip());
    connections[6] = cross(flip());
  }
  const id = (layer: number, branch: number) => `node_${layer + 1}_${branch}`;
  return { campaignId, layoutVersion, startNodeId: id(0, 0), nodes: layers.flatMap((nodes, layer) => nodes.map((node, branch) => ({
    ...node, id: id(layer, branch), layer: layer + 1, act: (layer < 3 ? 1 : layer < 6 ? 2 : layer < 8 ? 3 : 4),
    nextIds: connections[layer][branch].map(next => id(layer + 1, next)),
  }))) };
}
