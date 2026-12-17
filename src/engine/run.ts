import { CAMPAIGNS_BY_ID, isCampaignId, isCampaignUnlocked, type CampaignId } from './campaigns';
import { CARDS_BY_ID, CLASS_STARTER_DECK_IDS, COLLECTIBLE_CARD_IDS } from './cards';
import { CLASS_BRANCHES, computeManaCurve6, draftBranch, type DraftSlotKind } from './draftHints';
import { ENCOUNTERS, ENCOUNTERS_BY_ID } from './encounters';
import { EVENTS_BY_ID } from './events';
import { createRunMap } from './map';
import { createLegacyRewards, createLegacyRunMap, createV4RunMap } from './legacy';
import { RELICS, RELICS_BY_ID } from './relics';
import { createSeededRng, shuffle } from './random';
import { createBattle } from './reducer';
import type { BattleModifier, BattleStats, HeroClassId, MapNode, RewardArchetype, RewardOffer, RunState, Side } from './types';

const REWARD_ARCHETYPES: RewardArchetype[] = ['swarm', 'defense', 'control', 'data'];
export const HERO_CLASS_IDS: readonly HeroClassId[] = ['concurrency', 'resilience', 'ops'];
export const MIN_DECK_SIZE = 8;
export const MAX_ASCENSION_LEVEL = 5;
/** 难度规则只返回数值；调用处负责选择适用的遭遇与恢复时机。 */
export function getAscensionRules(level: number) {
  if (!integer(level, 0, MAX_ASCENSION_LEVEL)) throw new Error('Invalid ascension level');
  return {
    enemyBonusHp: level >= 1 ? 3 : 0,
    campHeal: level >= 2 ? 9 : 12,
    battleHeal: level >= 2 ? 4 : 6,
    eliteBonusEnergy: level >= 3 ? 1 : 0,
    playerMaxHp: level >= 4 ? 26 : 30,
    finalBossBonusHp: level >= 5 ? 6 : 0,
    finalBossPhaseTwoRatio: level >= 5 ? 0.6 : 0,
  };
}
export interface NewRunOptions { classId?: HeroClassId; ascensionLevel?: number; campaignId?: CampaignId; clearedCampaignIds?: CampaignId[]; debug?: boolean }
export function createNewRun(seed: number, options: NewRunOptions = {}): RunState {
  if (!integer(seed, 0, 0xffffffff)) throw new Error('Seed must be an unsigned 32-bit integer');
  const campaignId = options.campaignId ?? 'campaign_genesis';
  if (!isCampaignId(campaignId) || !isCampaignUnlocked(campaignId, options.clearedCampaignIds ?? [], options.debug)) throw new Error('Campaign is locked or unknown');
  const classId = options.classId ?? 'concurrency';
  if (!HERO_CLASS_IDS.includes(classId)) throw new Error('Invalid hero class');
  const ascensionLevel = options.ascensionLevel ?? 0;
  const rules = getAscensionRules(ascensionLevel);
  const deckIds = CLASS_STARTER_DECK_IDS[classId];
  return { campaignId, totalBattleTurns: 0, version: 2, seed, stage: 1, classId, ascensionLevel, playerHp: rules.playerMaxHp, playerMaxHp: rules.playerMaxHp,
    deck: deckIds.map((defId, index) => ({ uid: `card_${index + 1}`, defId })), nextCardUid: deckIds.length + 1,
    relicIds: [`relic_class_${classId}`], status: 'map', map: createRunMap(seed, campaignId), visitedNodeIds: [],
    encounteredCardIds: [...new Set(deckIds)], defeatedEncounterIds: [] };
}
/** 保留基础关卡查询；分支流程按节点的 encounterId 选择战斗。 */
export function getEncounterByStage(stage: number) {
  const encounter = ENCOUNTERS.find(item => item.stage === stage && !item.isElite);
  if (!encounter) throw new Error('Unknown stage');
  return encounter;
}
function currentNode(run: RunState): MapNode {
  const node = run.map.nodes.find(item => item.id === run.currentNodeId);
  if (!node) throw new Error('No current node');
  return node;
}
export function chooseMapNode(input: RunState, nodeId: string): RunState {
  if (input.status !== 'map') throw new Error('Run is not on the map');
  const allowed = input.currentNodeId ? currentNode(input).nextIds : [input.map.startNodeId];
  if (!allowed.includes(nodeId)) throw new Error('Node is not reachable');
  const run = structuredClone(input);
  const node = run.map.nodes.find(item => item.id === nodeId)!;
  run.currentNodeId = nodeId;
  run.visitedNodeIds.push(nodeId);
  run.stage = node.layer;
  run.status = node.type === 'event' ? 'event' : node.type === 'camp' ? 'camp' : 'in_battle';
  return run;
}
export function startCurrentBattle(run: RunState) {
  if (run.status !== 'in_battle') throw new Error('Run is not ready for battle');
  const node = currentNode(run);
  const definition = ENCOUNTERS_BY_ID[node.encounterId!];
  // 旧十层地图沿用当时的精英生命值。
  const encounter = (run.map.layoutVersion === 5 || run.map.layoutVersion === 6) && definition.id === 'enc_elite_split_brain'
    ? { ...definition, maxHp: 34 } : definition;
  const rules = getAscensionRules(run.ascensionLevel ?? 0);
  const enemyBonusHp = rules.enemyBonusHp + (node.type === 'boss' ? rules.finalBossBonusHp : 0);
  const battle = createBattle(encounter, { modifiers: run.nextBattleModifiers, deck: run.deck, relicIds: run.relicIds,
    playerHp: run.playerHp, playerMaxHp: run.playerMaxHp, playerClassId: run.classId ?? 'concurrency',
    enemyBonusHp, enemyBonusEnergy: node.type === 'elite' ? rules.eliteBonusEnergy : 0,
    enemyPhaseTwoHpThreshold: node.type === 'boss' && (rules.finalBossPhaseTwoRatio || run.map.layoutVersion === 7 && enemyBonusHp) ?
      Math.ceil((encounter.maxHp + enemyBonusHp) * (rules.finalBossPhaseTwoRatio || 0.5)) : undefined,
    empowered: node.empowered, rng: createSeededRng(run.seed ^ (run.stage * 65537)) });
  // 开战是消费待生效修正的边界，返回已消费修正的征程，调用者同时保存它与战斗快照。
  const startedRun = structuredClone(run);
  delete startedRun.nextBattleModifiers;
  return { ...battle, run: startedRun };
}
function expectsRelic(run: RunState) { return run.stage === 1 || currentNode(run).type === 'elite'; }
/** 幕主题只引用规则 ID，保持引擎与展示层解耦。 */
const ACT_REWARD_IDS = [
  ['unit_onplay_spawn_2_1_1', 'unit_rush_draw_2_2_1', 'unit_aura_atk_3_2_3', 'unit_taunt_heal_2_1_4', 'spell_freeze_dmg_2', 'spell_dmg_draw_2_1', 'spell_cas_buff_1', 'unit_onplay_buff_2_2_2',
    'spell_graceful_drain_1', 'spell_pipeline_zero_0', 'unit_frost_sentinel_2_2_3', 'spell_armor_slam_2'],
  ['unit_atomic_view_2_2_3', 'unit_draw_death_3_3_3', 'unit_shield_draw_3_3_2', 'unit_onplay_spawn_4_2_4', 'spell_shield_all_3', 'spell_debuff_draw_1',
    'unit_shield_reflector_3_2_4', 'unit_hpa_autoscaler_3_2_3', 'unit_script_runner_3_2_3', 'spell_canary_fanout_2'],
  ['unit_spi_hook_3_3_3', 'unit_replica_canary_3_2_4', 'unit_fsm_dispatcher_5_4_5', 'unit_mvcc_5_4_5', 'spell_two_phase_freeze_2', 'spell_tcc_combo_5', 'spell_reconcile_audit_4',
    'spell_circuit_counter_3', 'spell_cryo_shatter_4', 'unit_gc_reaper_5_4_4', 'unit_fortress_bastion_5_3_7'],
  ['unit_dag_orchestrator_6_5_5', 'unit_onplay_buff_all_6_4_5', 'unit_big_shield_7_5_7', 'spell_big_burst_6'],
];
/** 十层地图按战役限制遗物池。 */
function usesCampaignPools(run: RunState) {
  return (run.map.layoutVersion ?? 0) >= 5;
}
function availableRelics(run: RunState, classic = run.map.layoutVersion !== 7) {
  const pool = usesCampaignPools(run) ? CAMPAIGNS_BY_ID[run.campaignId].relicPoolIds : undefined;
  return (classic ? RELICS.slice(0, 21) : RELICS).filter(relic => !relic.starterClass && !run.relicIds.includes(relic.id) && (!pool || pool.includes(relic.id)));
}
const CLASS_ARCHETYPE = { concurrency: 'swarm', resilience: 'defense', ops: 'control' } as const;
const SLOTS: DraftSlotKind[] = ['class_core', 'curve_fill', 'pivot_tech'];
const costBand = (cost: number) => cost < 2 ? 0 : cost < 4 ? 1 : 2;
function drawsCards(id: string) {
  const card = CARDS_BY_ID[id];
  return [...card.onPlayEffects ?? [], ...card.onDeathEffects ?? []].some(effect =>
    effect.type === 'draw' || effect.type === 'combo_draw' || effect.type === 'on_kill_draw' || 'draw' in effect);
}

/** 以一份低费、两份中费、一份高费为基准，按缺少的张数给费用段排序。 */
function draftProfile(run: RunState) {
  const { bins, unitCount } = computeManaCurve6(run.deck);
  const gap = [0.25, 0.5, 0.25].map(ratio => run.deck.length * ratio);
  for (const bin of bins) gap[costBand(bin.costKey)] -= bin.count;
  const classId = run.classId ?? 'concurrency';
  const [first, second] = CLASS_BRANCHES[classId];
  let affinity = 0, drawCount = 0;
  for (const { defId } of run.deck) {
    const branch = draftBranch(CARDS_BY_ID[defId]);
    affinity += Number(branch === first) - Number(branch === second);
    if (drawsCards(defId)) drawCount++;
  }
  return { archetype: CLASS_ARCHETYPE[classId], primary: affinity >= 0 ? first : second,
    needsUnits: unitCount * 5 < run.deck.length * 3, alternate: affinity >= 0 ? second : first, gap, needsDraw: drawCount < run.deck.length / 8 };
}

/** 先挑各槽的主牌，再从同一流派中找搭档。三次展示共用去重记录。 */
function draftPacks(run: RunState, pool: string[], previous: string[], preferred: string[], featured: string[], rng: () => number) {
  const profile = draftProfile(run);
  const elite = currentNode(run).type === 'elite';
  const copies = new Map<string, number>();
  for (const entry of run.deck) copies.set(entry.defId, (copies.get(entry.defId) ?? 0) + 1);
  const used = new Set(previous);
  const remaining = shuffle(pool, rng);
  const cardPacks: RewardOffer['cardPacks'] = [];
  for (const slotKind of SLOTS) {
    const fresh = remaining.filter(id => !used.has(id));
    const options = fresh.length ? fresh : remaining;
    const score = (id: string) => {
      const card = CARDS_BY_ID[id];
      const branch = draftBranch(card);
      // 同档候选用种子打散，保留战役和幕主题的露出机会。
      let value = Number(preferred.includes(id)) * 2 + rng() * 5;
      if (slotKind === 'class_core') {
        if (card.archetype === profile.archetype) value += 30;
        if (branch === profile.primary) value += 7;
        if (profile.needsUnits && card.type === 'unit') value += 12;
        if (card.passiveTrigger === 'on_enemy_frozen' && profile.primary === '冰冻碎甲') value += 5;
        if (featured.includes(id) && profile.gap[2] > 0) value += 10;
        if (card.cost >= 5 && card.onPlayEffects?.some(e => e.type === 'damage' && e.doubleIfFrozen) && profile.primary === '冰冻碎甲')
          value += 13;
        value -= Math.max(0, (copies.get(id) ?? 0) - 1) * 4;
        if (card.passiveTrigger || card.onPlayEffects?.some(e => ['reaper_entry_burst', 'scale_self_by_allies',
          'if_allies_at_least', 'damage_equal_armor', 'cryo_shatter_all', 'spell_chain_random_hits'].includes(e.type))) value += 2;
      } else if (slotKind === 'curve_fill') {
        value += profile.gap[costBand(card.cost)] * 10;
        if (profile.needsDraw && drawsCards(id)) value += 12;
        if (featured.includes(id)) value += 8;
      } else {
        if (branch === profile.alternate) value += 5;
        if (card.archetype === 'data' || card.onPlayEffects?.some(e =>
          ['destroy_unit', 'damage_all_enemies', 'bounce_unit', 'cryo_shatter_all'].includes(e.type))) value += 4;
        if (featured.includes(id)) value += 4;
      }
      return value;
    };
    const ranked = options.map(id => ({ id, value: score(id) })).sort((a, b) => b.value - a.value);
    const sameAxis = (id: string, other: string) => id !== other && CARDS_BY_ID[id].archetype === CARDS_BY_ID[other].archetype;
    const head = ranked.find(({ id }) => !elite || options.some(other => sameAxis(id, other))) ?? ranked[0];
    const cardIds = [head.id];
    if (elite) {
      const matches = ranked.filter(({ id }) => sameAxis(head.id, id));
      const partner = matches.find(({ id }) => draftBranch(CARDS_BY_ID[id]) === draftBranch(CARDS_BY_ID[head.id])) ?? matches[0];
      if (!partner) throw new Error('Insufficient cards for a synergy pack');
      cardIds.push(partner.id);
    }
    for (const id of cardIds) {
      used.add(id);
      remaining.splice(remaining.indexOf(id), 1);
    }
    cardPacks.push({ slotKind, cardIds, archetype: CARDS_BY_ID[head.id].archetype as RewardArchetype });
  }
  return { cardPacks, draftMode: elite ? 'synergy_pack' as const : 'single' as const, seenCardIds: [...used] };
}

function createRewards(run: RunState, rerollCount = 0): RewardOffer {
  const legacy = run.rewardOffer?.generation === 'legacy-v3' ? createLegacyRewards(run) : undefined;
  if (legacy && rerollCount === 0) return legacy;
  const rng = createSeededRng(run.seed ^ (run.stage * 104729) ^ (rerollCount * 7919));
  const relicRng = createSeededRng(run.seed ^ (run.stage * 104729) ^ 0x52454c);
  // 由种子重放至多两次重随，外部存档的已展示列表只用于比对。
  const prior = rerollCount ? createRewards(run, rerollCount - 1) : undefined;
  // 旧版十层存档已展示的奖励沿用原卡池与洗牌顺序，直到该节点领取完成。
  const modern = run.map.layoutVersion === 7;
  const smart = modern && (!run.rewardOffer || run.rewardOffer.draftMode !== undefined);
  const previous = prior?.seenCardIds ?? prior?.cardPacks.flatMap(pack => pack.cardIds) ?? [];
  const node = currentNode(run);
  const act = node.act;
  const coreReward = node.type === 'elite' || act >= 3;
  const minCost = act === 1 ? (smart ? 0 : 1) : 2;
  const maxCost = coreReward ? 7 : act === 1 ? 3 : 5;
  const featured = modern && act >= 3 ? ACT_REWARD_IDS[3] : [];
  const preferred = [...ACT_REWARD_IDS[act - 1], ...featured];
  const chapter = usesCampaignPools(run) ? CAMPAIGNS_BY_ID[run.campaignId].cardPoolIds : COLLECTIBLE_CARD_IDS.slice(0, 60);
  const inRange = (id: string, limit: number) => (smart || COLLECTIBLE_CARD_IDS.indexOf(id) < 64) &&
    CARDS_BY_ID[id].cost >= minCost && CARDS_BY_ID[id].cost <= limit;
  let pool = chapter.filter(id => inRange(id, maxCost));
  if (modern) {
    pool = pool.filter(id => CARDS_BY_ID[id].archetype !== 'starter');
    if (pool.length < 10) {
      const supplement = COLLECTIBLE_CARD_IDS.filter(id => CARDS_BY_ID[id].archetype !== 'starter' && inRange(id, smart ? maxCost : Math.max(4, maxCost)));
      pool = [...new Set([...pool, ...supplement])];
    }
    pool = [...new Set([...pool, ...featured])];
  }
  const base = {
    relicIds: legacy ? legacy.relicIds : expectsRelic(run) ? shuffle(availableRelics(run, !smart).map(relic => relic.id), relicRng).slice(0, 3) : [],
    cardPicked: false, relicPicked: !expectsRelic(run), rerollsRemaining: 1, rerollCount,
  };
  if (smart) {
    // 战役牌池优先。仅在本轮缺少职业牌或无法凑齐三组联动时，按幕费用补齐。
    const axis = CLASS_ARCHETYPE[run.classId ?? 'concurrency'];
    const elite = node.type === 'elite';
    const supplement = COLLECTIBLE_CARD_IDS.filter(id => CARDS_BY_ID[id].archetype !== 'starter' && inRange(id, maxCost));
    const count = (archetype: RewardArchetype) => pool.filter(id => !previous.includes(id) && CARDS_BY_ID[id].archetype === archetype).length;
    const lacksUnits = !pool.some(id => !previous.includes(id) && CARDS_BY_ID[id].archetype === axis && CARDS_BY_ID[id].type === 'unit');
    if (count(axis) < (elite ? 2 : 1) || lacksUnits && computeManaCurve6(run.deck).unitCount * 5 < run.deck.length * 3) pool = [...new Set([...pool, ...supplement.filter(id => CARDS_BY_ID[id].archetype === axis)])];
    if (elite && REWARD_ARCHETYPES.reduce((n, a) => n + Math.floor(count(a) / 2), 0) < SLOTS.length) pool = supplement;
    return { ...base, ...draftPacks(run, pool, previous, preferred, featured, rng) };
  }
  const used = new Set<string>();
  const cardPacks = shuffle(REWARD_ARCHETYPES, rng).slice(0, 3).map((requested, index) => {
    const remaining = pool.filter(id => !used.has(id));
    const fresh = remaining.filter(id => !previous.includes(id));
    // 未展示牌优先，耗尽后才复用，当前三包内始终去重。
    const candidates = modern && !fresh.length ? remaining : fresh;
    const archetype = candidates.some(id => CARDS_BY_ID[id].archetype === requested) ? requested : CARDS_BY_ID[candidates[0]].archetype as RewardArchetype;
    const matches = shuffle(candidates.filter(id => CARDS_BY_ID[id].archetype === archetype), rng);
    matches.sort((a, b) => Number(preferred.includes(b)) - Number(preferred.includes(a)));
    // 小池为本轮剩余卡包和后续免费重随各预留一张。
    const reserve = modern ? (2 - rerollCount) * 3 + (3 - index) : 7;
    const count = usesCampaignPools(run) ? candidates.length > reserve && rng() < 0.45 ? 2 : 1 : rng() < 0.55 ? 1 : 2;
    const cardIds = matches.slice(0, count);
    cardIds.forEach(id => used.add(id));
    return { archetype, cardIds };
  });
  return {
    cardPacks, ...(modern && { seenCardIds: [...new Set([...previous, ...used])] }),
    ...base,
  };
}
/** 重随只替换尚未领取的卡包，保留遗物、答题结果与已领取状态。 */
export function rerollRewardPacks(input: RunState): RunState {
  const offer = input.rewardOffer;
  if (input.status !== 'reward' || !offer || offer.cardPicked || (offer.rerollsRemaining ?? 1) <= 0) throw new Error('Reward reroll unavailable');
  const run = structuredClone(input);
  const count = (offer.rerollCount ?? 0) + 1;
  const { cardPacks, seenCardIds } = createRewards(run, count);
  run.rewardOffer = { ...run.rewardOffer!, cardPacks, ...(seenCardIds && { seenCardIds }),
    rerollCount: count, rerollsRemaining: (offer.rerollsRemaining ?? 1) - 1 };
  return run;
}
/** 答题只结算一次；错误答案保留全部战斗收益。 */
export function resolvePostBattleQuiz(input: RunState, correct: boolean): RunState {
  if (typeof correct !== 'boolean' || input.status !== 'reward' || !input.rewardOffer || input.rewardOffer.quizAnswered) throw new Error('Post battle quiz unavailable');
  const run = structuredClone(input);
  run.lastBattleQuizCorrect = correct;
  run.rewardOffer!.quizAnswered = true;
  run.rewardOffer!.quizCorrect = correct;
  if (correct) {
    const offer = run.rewardOffer!;
    // 领取遗物后奖励对象会移除，保留折算标记供战后生命校验。
    if (offer.cardPicked) run.lastQuizRerollConverted = true;
    else offer.rerollsRemaining = (offer.rerollsRemaining ?? 1) + 1;
    run.playerHp = Math.min(run.playerMaxHp, run.playerHp + (offer.cardPicked ? 5 : 3));
  }
  return run;
}
export function resolveBattleOutcome(input: RunState, winner: Side, stats: BattleStats): RunState {
  if (input.status !== 'in_battle') throw new Error('Battle outcome already resolved');
  if (!validStats(stats, input.playerMaxHp) || !['player', 'enemy'].includes(winner) || (winner === 'player' ? stats.playerHp === 0 : stats.playerHp !== 0)) throw new Error('Invalid battle statistics');
  const run = structuredClone(input);
  run.lastBattleStats = structuredClone(stats);
  if (run.totalBattleTurns !== undefined) run.totalBattleTurns += stats.turns;
  delete run.lastBattleQuizCorrect;
  delete run.lastQuizRerollConverted;
  run.encounteredCardIds = [...new Set([...run.encounteredCardIds, ...stats.encounteredCardIds])];
  run.playerHp = stats.playerHp;
  if (winner === 'enemy') { run.status = 'defeat'; return run; }
  run.playerHp = Math.min(run.playerMaxHp, run.playerHp + getAscensionRules(run.ascensionLevel ?? 0).battleHeal);
  run.defeatedEncounterIds.push(currentNode(run).encounterId!);
  if (currentNode(run).type === 'boss') run.status = 'victory';
  else { run.status = 'reward'; run.rewardOffer = createRewards(run); }
  return run;
}
function finishRewards(run: RunState): RunState {
  const offer = run.rewardOffer!;
  if (offer.cardPicked && offer.relicPicked) {
    run.status = 'map';
    delete run.rewardOffer;
  }
  return run;
}
function addCard(run: RunState, defId: string) {
  run.deck.push({ uid: `card_${run.nextCardUid++}`, defId });
  if (!run.encounteredCardIds.includes(defId)) run.encounteredCardIds.push(defId);
}
export function pickRewardCardPack(input: RunState, packIndex: number): RunState {
  if (input.status !== 'reward' || !input.rewardOffer || input.rewardOffer.cardPicked || !Number.isInteger(packIndex) || !input.rewardOffer.cardPacks[packIndex]) throw new Error('Invalid card reward selection');
  const run = structuredClone(input);
  for (const id of run.rewardOffer!.cardPacks[packIndex].cardIds) addCard(run, id);
  run.rewardOffer!.cardPicked = true;
  return finishRewards(run);
}
/** 跳过只完成卡包选择，额外遗物仍需独立领取。 */
export function skipReward(input: RunState): RunState {
  if (input.status !== 'reward' || !input.rewardOffer || input.rewardOffer.cardPicked) throw new Error('No card reward to skip');
  const run = structuredClone(input);
  run.rewardOffer!.cardPicked = true;
  return finishRewards(run);
}
export function pickRewardRelic(input: RunState, relicId: string): RunState {
  if (input.status !== 'reward' || !input.rewardOffer || input.rewardOffer.relicPicked || !input.rewardOffer.relicIds.includes(relicId) || input.relicIds.includes(relicId)) throw new Error('Invalid relic reward selection');
  const run = structuredClone(input);
  run.relicIds.push(relicId);
  run.rewardOffer!.relicPicked = true;
  return finishRewards(run);
}
export function resolveEventChoice(input: RunState, optionIndex: number, selectedCardUid?: string): RunState {
  if (input.status !== 'event' || !Number.isInteger(optionIndex)) throw new Error('Invalid event selection');
  const eventId = currentNode(input).eventId!;
  const option = EVENTS_BY_ID[eventId].options[optionIndex];
  if (!option) throw new Error('Invalid event selection');
  const run = structuredClone(input);
  const rng = createSeededRng(run.seed ^ (run.stage * 99991) ^ optionIndex);
  const modifiers = option.effects.flatMap(effect => effect.type === 'next_battle_modifier' ? [structuredClone(effect.modifier)] : []);
  run.lastEventOutcome = { eventId, optionId: option.id, isOptimal: option.isOptimalDiagnosis, appliedModifiers: modifiers };
  for (const effect of option.effects) {
    switch (effect.type) {
      case 'next_battle_modifier': (run.nextBattleModifiers ??= []).push(structuredClone(effect.modifier)); break;
      case 'heal': run.playerHp = Math.min(run.playerMaxHp, run.playerHp + effect.amount); break;
      case 'lose_hp': run.playerHp = Math.max(0, run.playerHp - effect.amount); break;
      case 'gain_relic': {
        const available = availableRelics(run);
        if (!available.length) break;
        run.relicIds.push(available[Math.floor(rng() * available.length)].id); break;
      }
      case 'remove_card': {
        // 最小构筑时跳过删牌，恢复等同组选项效果仍然结算。
        if (run.deck.length <= MIN_DECK_SIZE) break;
        let index = run.deck.findIndex(card => card.defId === effect.defId);
        if (index < 0 && selectedCardUid !== undefined) {
          index = run.deck.findIndex(card => card.uid === selectedCardUid);
          if (index < 0) throw new Error('Selected card is not in the deck');
        }
        if (index < 0) {
          const fallback = [...run.deck].sort((a, b) => Number(!!a.upgraded) - Number(!!b.upgraded) ||
            Number(CARDS_BY_ID[b.defId].archetype === 'starter') - Number(CARDS_BY_ID[a.defId].archetype === 'starter') ||
            CARDS_BY_ID[a.defId].cost - CARDS_BY_ID[b.defId].cost)[0];
          index = run.deck.findIndex(card => card.uid === fallback.uid);
        }
        run.deck.splice(index, 1); break;
      }
      case 'add_card': addCard(run, effect.defId); break;
      case 'upgrade_random':
        for (const card of shuffle(run.deck.filter(card => !card.upgraded), rng).slice(0, effect.amount)) card.upgraded = true;
        break;
    }
  }
  run.status = run.playerHp > 0 ? 'map' : 'defeat';
  return run;
}
export function applyCampHeal(input: RunState): RunState {
  if (input.status !== 'camp') throw new Error('Run is not at a camp');
  const run = structuredClone(input);
  run.playerHp = Math.min(run.playerMaxHp, run.playerHp + getAscensionRules(run.ascensionLevel ?? 0).campHeal);
  run.status = 'map';
  return run;
}
export function applyCampUpgrade(input: RunState, cardUid: string): RunState {
  if (input.status !== 'camp') throw new Error('Run is not at a camp');
  const run = structuredClone(input);
  const card = run.deck.find(entry => entry.uid === cardUid);
  if (!card || card.upgraded) throw new Error('Card cannot be upgraded');
  card.upgraded = true;
  run.status = 'map';
  return run;
}
/** 仅消耗本次营地机会，历史发现记录与后续卡牌编号保持原样。 */
export function applyCampRemove(input: RunState, cardUid: string): RunState {
  if (input.status !== 'camp') throw new Error('Run is not at a camp');
  if (input.deck.length <= MIN_DECK_SIZE) throw new Error('Minimum deck size reached');
  const index = input.deck.findIndex(card => card.uid === cardUid);
  if (index < 0) throw new Error('Card is not in the deck');
  const run = structuredClone(input);
  run.deck.splice(index, 1);
  run.status = 'map';
  return run;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const integer = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const keys = (value: Record<string, unknown>, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));
const idList = (value: unknown, allowed: readonly string[], max = 1000): value is string[] => Array.isArray(value) && value.length <= max && Array.from(value).every(id => typeof id === 'string' && allowed.includes(id));
const unique = (ids: string[]) => new Set(ids).size === ids.length;
function sameModifier(actual: Record<string, unknown>, expected: BattleModifier): boolean {
  return keys(actual, Object.keys(expected)) && Object.entries(expected).every(([key, value]) => actual[key] === value);
}
function validModifiers(value: unknown): value is BattleModifier[] {
  if (!Array.isArray(value) || value.length > 20) return false;
  const seen = new Set<string>();
  return Array.from(value).every(item => {
    if (!isRecord(item) || typeof item.sourceEventId !== 'string' || !Object.hasOwn(EVENTS_BY_ID, item.sourceEventId)) return false;
    const declared = EVENTS_BY_ID[item.sourceEventId].options.flatMap(option => option.effects.flatMap(effect => effect.type === 'next_battle_modifier' ? [effect.modifier] : []));
    const match = declared.find(modifier => sameModifier(item, modifier));
    if (!match) return false;
    const key = JSON.stringify(match);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
function validEventOutcome(value: unknown): boolean {
  if (!isRecord(value) || !keys(value, ['eventId', 'optionId', 'isOptimal', 'appliedModifiers']) || typeof value.eventId !== 'string' || !Object.hasOwn(EVENTS_BY_ID, value.eventId)) return false;
  const option = EVENTS_BY_ID[value.eventId]?.options.find(o => o.id === value.optionId);
  const applied = value.appliedModifiers ?? [];
  if (!option || value.isOptimal !== option.isOptimalDiagnosis || !validModifiers(applied)) return false;
  const expected = option.effects.flatMap(effect => effect.type === 'next_battle_modifier' ? [effect.modifier] : []);
  return applied.length === expected.length && expected.every(modifier => applied.some(actual => sameModifier({ ...actual }, modifier)));
}
function validStats(value: unknown, maxHp: number): value is BattleStats {
  return isRecord(value) && keys(value, ['playerHp', 'cardsPlayed', 'turns', 'encounteredCardIds']) &&
    integer(value.playerHp, 0, maxHp) && integer(value.cardsPlayed, 0, 100000) &&
    integer(value.turns, 1, 100000) && idList(value.encounteredCardIds, Object.keys(CARDS_BY_ID)) && unique(value.encounteredCardIds);
}
/** 使用种子重建地图并逐字段比较，拒绝改写连线、节点类型和事件配置的存档。 */
function validMap(value: unknown, seed: number, legacyInput = false): boolean {
  if (!isRecord(value)) return false;
  const expected = legacyInput || value.layoutVersion === 3 ? createLegacyRunMap(seed)
    : value.layoutVersion === 4 ? createV4RunMap(seed)
    : createRunMap(seed, isCampaignId(value.campaignId) ? value.campaignId : 'campaign_genesis', value.layoutVersion === 5 || value.layoutVersion === 6 ? value.layoutVersion : 7);
  if (!keys(value, ['nodes', 'startNodeId', 'layoutVersion', 'campaignId']) || (legacyInput ? value.layoutVersion !== undefined : value.layoutVersion !== expected.layoutVersion) || (!legacyInput && value.campaignId !== expected.campaignId) || value.startNodeId !== expected.startNodeId ||
    !Array.isArray(value.nodes) || value.nodes.length !== expected.nodes.length) return false;
  return Array.from(value.nodes).every((node: unknown, index: number) => {
    const reference = expected.nodes[index];
    return isRecord(node) && keys(node, ['id', 'layer', 'act', 'type', 'nextIds', 'encounterId', 'eventId', 'empowered']) &&
      ['id', 'layer', 'act', 'type', 'encounterId', 'eventId', 'empowered'].every(key => node[key] === (legacyInput && key === 'act' ? undefined : reference[key as keyof MapNode])) &&
      Array.isArray(node.nextIds) && node.nextIds.length === reference.nextIds.length && Array.from(node.nextIds).every((id, i) => id === reference.nextIds[i]);
  });
}
/** 外部存档边界：验证每个嵌套结构、唯一卡牌、分支路径及当前状态关系。 */
export function isRunState(value: unknown): value is RunState {
  if (!isRecord(value) || !keys(value, ['campaignId', 'nextBattleModifiers', 'lastEventOutcome', 'totalBattleTurns', 'version', 'seed', 'stage', 'playerHp', 'playerMaxHp', 'classId', 'ascensionLevel', 'deck', 'nextCardUid', 'relicIds', 'status',
    'map', 'visitedNodeIds', 'currentNodeId', 'rewardOffer', 'lastQuizRerollConverted', 'lastBattleQuizCorrect', 'lastBattleStats', 'encounteredCardIds', 'defeatedEncounterIds']) ||
    value.lastQuizRerollConverted !== undefined && (value.lastQuizRerollConverted !== true || value.lastBattleQuizCorrect !== true) ||
    !isCampaignId(value.campaignId) || !isRecord(value.map) || value.map.campaignId !== value.campaignId ||
    value.totalBattleTurns !== undefined && !integer(value.totalBattleTurns, 0, 1000000) ||
    value.nextBattleModifiers !== undefined && !validModifiers(value.nextBattleModifiers) ||
    value.lastEventOutcome !== undefined && !validEventOutcome(value.lastEventOutcome) || value.version !== 2 || value.lastBattleQuizCorrect !== undefined && typeof value.lastBattleQuizCorrect !== 'boolean' || !integer(value.seed, 0, 0xffffffff) || !integer(value.stage, 1, 10) ||
    (value.classId !== undefined && !HERO_CLASS_IDS.some(id => id === value.classId)) ||
    (value.ascensionLevel !== undefined && !integer(value.ascensionLevel, 0, MAX_ASCENSION_LEVEL)) ||
    (value.playerMaxHp !== 26 && value.playerMaxHp !== 30) ||
    value.playerMaxHp !== getAscensionRules(value.ascensionLevel ?? 0).playerMaxHp ||
    !integer(value.playerHp, 0, value.playerMaxHp) || !integer(value.nextCardUid, 1, 1000000) ||
    // 旧征程可能少于营地最小张数，仍允许至少一张牌的存档进入战斗并正常结算疲劳。
    !Array.isArray(value.deck) || !value.deck.length || value.deck.length > 1000 ||
    !idList(value.relicIds, Object.keys(RELICS_BY_ID), RELICS.length) || !unique(value.relicIds) ||
    !idList(value.encounteredCardIds, Object.keys(CARDS_BY_ID)) || !unique(value.encounteredCardIds) ||
    !idList(value.defeatedEncounterIds, Object.keys(ENCOUNTERS_BY_ID), 10) ||
    (typeof value.status !== 'string' || !['map', 'in_battle', 'reward', 'event', 'camp', 'victory', 'defeat'].includes(value.status)) ||
    !validMap(value.map, value.seed) || (value.lastBattleStats !== undefined && !validStats(value.lastBattleStats, value.playerMaxHp))) return false;
  const uids: string[] = [];
  for (const entry of value.deck) {
    if (!isRecord(entry) || !keys(entry, ['uid', 'defId', 'upgraded']) || typeof entry.uid !== 'string' || !/^card_[1-9]\d*$/.test(entry.uid) ||
      Number(entry.uid.slice(5)) >= value.nextCardUid || typeof entry.defId !== 'string' || !COLLECTIBLE_CARD_IDS.includes(entry.defId) ||
      (entry.upgraded !== undefined && typeof entry.upgraded !== 'boolean') || !value.encounteredCardIds.includes(entry.defId)) return false;
    uids.push(entry.uid);
  }
  if (!unique(uids) || (value.status === 'defeat' ? value.playerHp !== 0 : value.playerHp === 0)) return false;
  // 基础结构已校验；路径和奖励先完成各自的结构检查，再读取其内容。
  const run = value as unknown as RunState;
  if (!idList(run.visitedNodeIds, run.map.nodes.map(node => node.id), 10) || !unique(run.visitedNodeIds)) return false;
  if (!run.visitedNodeIds.length) return !run.nextBattleModifiers?.length && run.lastEventOutcome === undefined && run.status === 'map' && run.stage === 1 && run.currentNodeId === undefined &&
    run.defeatedEncounterIds.length === 0 && run.rewardOffer === undefined && run.lastBattleStats === undefined;
  if (run.currentNodeId !== run.visitedNodeIds.at(-1) || run.visitedNodeIds[0] !== run.map.startNodeId) return false;
  const path = run.visitedNodeIds.map(id => run.map.nodes.find(node => node.id === id)!);
  if (path.some((node, index) => node.layer !== index + 1 || index > 0 && !path[index - 1].nextIds.includes(node.id))) return false;
  const node = path.at(-1)!;
  if (run.stage !== node.layer) return false;
  if (run.lastQuizRerollConverted && (!run.lastBattleStats || node.encounterId && run.status !== 'in_battle' && !expectsRelic(run))) return false;
  const battleNode = !!node.encounterId;
  if (run.status === 'in_battle' && !battleNode || run.status === 'event' && node.type !== 'event' ||
    run.status === 'camp' && node.type !== 'camp' || run.status === 'reward' && (!battleNode || node.type === 'boss') ||
    run.status === 'victory' && node.type !== 'boss' || run.status === 'map' && node.type === 'boss' ||
    run.status === 'defeat' && node.type === 'camp') return false;
  const completedPath = run.status === 'in_battle' || run.status === 'defeat' || run.status === 'event' || run.status === 'camp' ? path.slice(0, -1) : path;
  const completedEvents = new Set((run.status === 'defeat' && node.type === 'event' ? path : completedPath).flatMap(item => item.eventId ? [item.eventId] : []));
  if (run.nextBattleModifiers?.some(modifier => !completedEvents.has(modifier.sourceEventId)) || run.lastEventOutcome && !completedEvents.has(run.lastEventOutcome.eventId)) return false;
  const defeated = completedPath.flatMap(item => item.encounterId ? [item.encounterId] : []);
  if (defeated.length !== run.defeatedEncounterIds.length || defeated.some((id, index) => id !== run.defeatedEncounterIds[index])) return false;
  if ((defeated.length > 0 || run.status === 'defeat' && battleNode) && !run.lastBattleStats) return false;
  if (run.lastBattleStats?.encounteredCardIds.some(id => !run.encounteredCardIds.includes(id))) return false;
  if (run.lastBattleStats?.playerHp === 0 && !(run.status === 'defeat' && battleNode)) return false;
  if ((run.status === 'reward' || run.status === 'victory' || run.status === 'map' && battleNode) && (!run.lastBattleStats || run.lastBattleStats.playerHp === 0 ||
    run.playerHp !== Math.min(run.playerMaxHp, run.lastBattleStats.playerHp + getAscensionRules(run.ascensionLevel ?? 0).battleHeal + (run.lastQuizRerollConverted ? 5 : run.lastBattleQuizCorrect ? 3 : 0)))) return false;
  if (run.status === 'defeat' && battleNode && run.lastBattleStats?.playerHp !== 0) return false;
  const claimedRelicCount = completedPath.filter(item => item.layer === 1 || item.type === 'elite').length;
  const pendingRelic = run.status === 'reward' && expectsRelic(run) ? 1 : 0;
  if (run.relicIds.filter(id => !RELICS_BY_ID[id].starterClass).length < claimedRelicCount - pendingRelic) return false;
  if (run.status === 'defeat' && node.type === 'event' && !EVENTS_BY_ID[node.eventId!].options.some(option =>
    option.effects.some(effect => effect.type === 'lose_hp'))) return false;
  if (run.status !== 'reward') return run.rewardOffer === undefined;
  return validReward(run);
}
function validReward(run: RunState): boolean {
  const offer: unknown = run.rewardOffer;
  if (!isRecord(offer) || !keys(offer, ['cardPacks', 'draftMode', 'seenCardIds', 'relicIds', 'cardPicked', 'relicPicked', 'rerollsRemaining', 'rerollCount', 'quizAnswered', 'quizCorrect', 'generation']) ||
    (offer.generation !== undefined && (offer.generation !== 'legacy-v3' || run.map.layoutVersion !== 3)) ||
    !integer(offer.rerollsRemaining ?? 1, 0, 2) || !integer(offer.rerollCount ?? 0, 0, 2) ||
    (offer.quizAnswered !== undefined && offer.quizAnswered !== true) ||
    (offer.quizAnswered ? typeof offer.quizCorrect !== 'boolean' || offer.quizCorrect !== run.lastBattleQuizCorrect : offer.quizCorrect !== undefined || run.lastBattleQuizCorrect !== undefined) ||
    Number(offer.rerollsRemaining ?? 1) + Number(offer.rerollCount ?? 0) !== 1 + (offer.quizCorrect && !run.lastQuizRerollConverted ? 1 : 0) ||
    run.lastQuizRerollConverted && !offer.cardPicked ||
    typeof offer.cardPicked !== 'boolean' || typeof offer.relicPicked !== 'boolean' || offer.cardPicked && offer.relicPicked ||
    !idList(offer.relicIds, Object.keys(RELICS_BY_ID), 3) || !unique(offer.relicIds) || !Array.isArray(offer.cardPacks) || offer.cardPacks.length !== 3) return false;
  const acquired = offer.relicIds.filter(id => run.relicIds.includes(id));
  if (acquired.length !== (expectsRelic(run) && offer.relicPicked ? 1 : 0)) return false;
  if (!Array.from(offer.cardPacks).every((pack: unknown) => isRecord(pack) && keys(pack, ['archetype', 'cardIds', 'slotKind']) &&
    idList(pack.cardIds, COLLECTIBLE_CARD_IDS, offer.generation === 'legacy-v3' && !offer.rerollCount ? 3 : 2))) return false;
  const actual = run.rewardOffer!;
  const source = { ...run, relicIds: run.relicIds.filter(id => !acquired.includes(id)) };
  // 先领牌再领遗物时，牌组末尾已追加所选牌。跳过与领取都标记为 cardPicked，
  // 仅当末尾编号和牌 ID 对应本轮某个完整选项时，才尝试用选牌前的牌组重放。
  const decks = [run.deck];
  if (actual.cardPicked && actual.draftMode) {
    const count = currentNode(run).type === 'elite' ? 2 : 1;
    const tail = run.deck.slice(-count);
    if (run.deck.length > count && actual.cardPacks.some(pack => pack.cardIds.length === count &&
      tail.every((c, i) => !c.upgraded && c.uid === `card_${run.nextCardUid - count + i}` && c.defId === pack.cardIds[i]))) {
      decks.push(run.deck.slice(0, -count));
    }
  }
  return decks.some(deck => {
    const expected = createRewards({ ...source, deck }, actual.rerollCount ?? 0);
    if (actual.draftMode !== expected.draftMode) return false;
    if (expected.seenCardIds ? !idList(actual.seenCardIds, COLLECTIBLE_CARD_IDS, 18) ||
        actual.seenCardIds.length !== expected.seenCardIds.length || actual.seenCardIds.some((id, i) => id !== expected.seenCardIds![i])
      : actual.seenCardIds !== undefined) return false;
    if (actual.relicIds.length !== expected.relicIds.length || actual.relicIds.some((id, i) => id !== expected.relicIds[i]) || !expectsRelic(run) && !actual.relicPicked) return false;
    return actual.cardPacks.every((pack, index) => {
      const target = expected.cardPacks[index];
      return pack.slotKind === target.slotKind && pack.archetype === target.archetype &&
        pack.cardIds.length === target.cardIds.length && pack.cardIds.every((id, i) => id === target.cardIds[i]);
    });
  });
}
const LEGACY_RUN_KEY = 'deck-rogue.run.v2';
export const RUN_STORAGE_KEY = 'irogue.run.v3';
export interface RunStorage { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
/** 存储不可用或数据损坏属于可恢复边界；调用者用 false/null 显示保存状态或开启新局。 */
export function saveRun(run: RunState, storage?: RunStorage): boolean {
  if (!isRunState(run)) return false;
  try { (storage ?? globalThis.localStorage).setItem(RUN_STORAGE_KEY, JSON.stringify(run)); return true; } catch { return false; }
}
/** 将原始征程数据按历史版本规则迁移并校验；不兼容时返回 null。 */
export function migrateRunData(input: unknown): RunState | null {
  let parsed: unknown = input;
  // 先用旧种子完整比对旧拓扑，再补幕信息；保留玩家已经选择的路径和待领奖励。
  if (isRecord(parsed) && parsed.version === 2 && integer(parsed.seed, 0, 0xffffffff) && validMap(parsed.map, parsed.seed, true)) {
    parsed = { ...parsed, map: createLegacyRunMap(parsed.seed),
      ...(isRecord(parsed.rewardOffer) ? { rewardOffer: { ...parsed.rewardOffer, rerollsRemaining: 1, generation: 'legacy-v3' } } : {}) };
  }
  if (isRecord(parsed) && isRecord(parsed.map) && parsed.campaignId === undefined) {
    parsed = { ...parsed, campaignId: 'campaign_genesis', map: { ...parsed.map, campaignId: 'campaign_genesis', layoutVersion: parsed.map.layoutVersion ?? 4 } };
  }
  return isRunState(parsed) ? parsed : null;
}
export function loadRun(storage?: RunStorage): RunState | null {
  try {
    const target = storage ?? globalThis.localStorage;
    const raw = target.getItem(RUN_STORAGE_KEY) ?? target.getItem(LEGACY_RUN_KEY);
    if (!raw) return null;
    const parsed = migrateRunData(JSON.parse(raw));
    if (!parsed) return null;
    // 写入失败仍返回已验证的内存征程，下次读取可继续迁移。
    saveRun(parsed, target);
    return parsed;
  } catch { return null; }
}
export function clearRun(storage?: RunStorage): boolean {
  try { (storage ?? globalThis.localStorage).removeItem(RUN_STORAGE_KEY); (storage ?? globalThis.localStorage).removeItem(LEGACY_RUN_KEY); return true; } catch { return false; }
}
