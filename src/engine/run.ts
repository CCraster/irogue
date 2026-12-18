import { createInitialRunStoryStats, mergeBattleStatsIntoRun } from './battleStats';
import { CAMPAIGNS_BY_ID, isCampaignId, isCampaignUnlocked, type CampaignId } from './campaigns';
import { CARDS_BY_ID, CLASS_STARTER_DECK_IDS, COLLECTIBLE_CARD_IDS, getEffectiveCardDef } from './cards';
import {
  BOSS_VARIANTS_BY_CAMPAIGN,
  BOSS_VARIANTS_BY_ID,
  getDailyChallengeSpec,
  getDefaultLoadoutId,
  getLoadoutStarterRelicId,
  isBossVariantId,
  isChallengeModeId,
  isLoadoutId,
  isLoadoutUnlocked,
  isValidDailyDate,
  LOADOUTS_BY_ID,
  resolveBossVariantForRun,
} from './challenges';
import { createV2RewardOffer } from './draft';
import { CLASS_BRANCHES, computeManaCurve6, draftBranch, type DraftSlotKind } from './draftHints';
import {
  buildMarketInventory,
  ECONOMY_MIN_DECK_SIZE,
  EconomyError,
  getBattleBudgetReward,
  getMarketRemovePrice,
  getStartBudget,
  PAID_REROLL_COST,
  QUIZ_CORRECT_BUDGET,
} from './economy';
import { ENCOUNTERS, ENCOUNTERS_BY_ID } from './encounters';
import { EVENTS_BY_ID, getEventDef, getReleaseDrillTempChoices } from './events';
import { createRunMap } from './map';
import { createLegacyRewards, createLegacyRunMap, createV4RunMap } from './legacy';
import { CORE_RELIC_IDS, LOADOUT_STARTER_RELIC_IDS, NORMAL_RELIC_IDS, RELICS, RELICS_BY_ID } from './relics';
import { createSeededRng, shuffle } from './random';
import { createBattle } from './reducer';
import { CURRENT_RULES_VERSION, getRulesVersion, hasWave1Rules, isSupportedRulesVersion } from './rules';
import { validBattleLiveStats, validBranchCounts, validCardLabMod, validRelicMetrics } from './snapshot';
import type { BattleModifier, BattleStats, BossVariantId, ChallengeModeId, HeroClassId, LoadoutId, MapNode, RewardArchetype, RewardOffer, RulesVersion, RunState, Side, TimedRunEffectKind } from './types';

const REWARD_ARCHETYPES: RewardArchetype[] = ['swarm', 'defense', 'control', 'data'];
export const HERO_CLASS_IDS: readonly HeroClassId[] = ['concurrency', 'resilience', 'ops'];
export const MIN_DECK_SIZE = 8;
export const MAX_ASCENSION_LEVEL = 5;
const TIMED_EFFECT_KINDS: readonly TimedRunEffectKind[] = [
  'start_load_plus_2', 'start_summon_rush_1_1', 'turn2_energy_minus_1', 'first_draw_discount_1',
  'enemy_start_armor_4', 'first_card_extra_load_1', 'start_armor_3', 'enemy_first_cd_minus_1',
  'boss_start_load_plus_3',
];
/** 难度规则只返回数值；调用处负责选择适用的遭遇与恢复时机。 */
export function getAscensionRules(level: number, rulesVersion: RulesVersion = 0) {
  if (!integer(level, 0, MAX_ASCENSION_LEVEL)) throw new Error('Invalid ascension level');
  if (rulesVersion >= 2) {
    return {
      enemyBonusHp: level >= 1 ? 3 : 0,
      campHeal: level >= 2 ? 7 : 8,
      battleHeal: 0,
      eliteBonusEnergy: level >= 3 ? 1 : 0,
      playerMaxHp: level >= 4 ? 26 : 30,
      finalBossBonusHp: level >= 5 ? 6 : 0,
      finalBossPhaseTwoRatio: level >= 5 ? 0.6 : 0,
    };
  }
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
export interface NewRunOptions {
  classId?: HeroClassId;
  loadoutId?: LoadoutId;
  bossVariantId?: BossVariantId | null;
  challengeMode?: ChallengeModeId;
  dailyDate?: string;
  ascensionLevel?: number;
  campaignId?: CampaignId;
  clearedCampaignIds?: CampaignId[];
  classRecords?: Partial<Record<HeroClassId, number>>;
  ignoreLocks?: boolean;
  debug?: boolean;
  rulesVersion?: RulesVersion;
}
export function createNewRun(seed: number, options: NewRunOptions = {}): RunState {
  if (!integer(seed, 0, 0xffffffff)) throw new Error('Seed must be an unsigned 32-bit integer');
  if (options.rulesVersion !== undefined && !isSupportedRulesVersion(options.rulesVersion)) throw new Error('Invalid rules version');
  const rulesVersion = options.rulesVersion ?? CURRENT_RULES_VERSION;
  if (rulesVersion < 3 && (options.loadoutId !== undefined || options.bossVariantId !== undefined || options.challengeMode !== undefined || options.dailyDate !== undefined)) {
    throw new Error('Wave 2 options require rulesVersion >= 3');
  }
  const campaignId = options.campaignId ?? 'campaign_genesis';
  const bypassLocks = !!(options.debug || options.ignoreLocks || options.dailyDate);
  if (!isCampaignId(campaignId) || (!bypassLocks && !isCampaignUnlocked(campaignId, options.clearedCampaignIds ?? [], false))) {
    throw new Error('Campaign is locked or unknown');
  }
  const classId = options.classId ?? 'concurrency';
  if (!HERO_CLASS_IDS.includes(classId)) throw new Error('Invalid hero class');
  if (options.dailyDate !== undefined && !isValidDailyDate(options.dailyDate)) throw new Error('Invalid daily date');
  if (options.challengeMode !== undefined && !isChallengeModeId(options.challengeMode)) throw new Error('Invalid challenge mode');
  let loadoutId: LoadoutId | undefined;
  if (rulesVersion >= 3) {
    loadoutId = options.loadoutId ?? getDefaultLoadoutId(classId);
    if (!isLoadoutId(loadoutId) || LOADOUTS_BY_ID[loadoutId].classId !== classId) throw new Error('Invalid loadout for class');
    if (options.loadoutId && !bypassLocks && options.classRecords && !isLoadoutUnlocked(loadoutId, options.classRecords, false)) {
      throw new Error('Loadout is locked');
    }
  }
  let bossVariantId: BossVariantId | undefined;
  if (rulesVersion >= 3) {
    if (options.bossVariantId !== undefined && options.bossVariantId !== null) {
      if (!isBossVariantId(options.bossVariantId) || BOSS_VARIANTS_BY_ID[options.bossVariantId].campaignId !== campaignId) {
        throw new Error('Invalid boss variant for campaign');
      }
    }
    const clearedBefore = (options.clearedCampaignIds ?? []).includes(campaignId);
    bossVariantId = resolveBossVariantForRun(campaignId, seed, clearedBefore, options.bossVariantId);
  }
  const ascensionLevel = options.ascensionLevel ?? 0;
  const rules = getAscensionRules(ascensionLevel, rulesVersion);
  const deckIds = CLASS_STARTER_DECK_IDS[classId];
  const starterRelicId = rulesVersion >= 3 ? getLoadoutStarterRelicId(classId, loadoutId) : `relic_class_${classId}`;
  const challengeMode = rulesVersion >= 3 ? options.challengeMode : undefined;
  return {
    campaignId, rulesVersion,
    ...(rulesVersion >= 2 ? { budget: getStartBudget(challengeMode), cardRemoveCount: 0, timedEffects: [] } : {}),
    ...(rulesVersion >= 3 ? {
      loadoutId,
      ...(bossVariantId ? { bossVariantId } : {}),
      ...(challengeMode ? { challengeMode } : {}),
      ...(options.dailyDate ? { dailyDate: options.dailyDate } : {}),
      storyStats: createInitialRunStoryStats(),
    } : {}),
    totalBattleTurns: 0, version: 2, seed, stage: 1, classId, ascensionLevel, playerHp: rules.playerMaxHp, playerMaxHp: rules.playerMaxHp,
    deck: deckIds.map((defId, index) => ({ uid: `card_${index + 1}`, defId })), nextCardUid: deckIds.length + 1,
    relicIds: [starterRelicId], status: 'map', map: createRunMap(seed, campaignId, rulesVersion >= 2 ? 8 : 7), visitedNodeIds: [],
    encounteredCardIds: [...new Set(deckIds)], defeatedEncounterIds: [],
  };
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
  delete run.battleStartedNodeId;
  if (node.type === 'event') run.status = 'event';
  else if (node.type === 'camp') run.status = 'camp';
  else if (node.type === 'market') {
    run.status = 'market';
    run.marketState = {
      nodeId,
      entryBudget: run.budget ?? 0,
      entryRelicIds: [...run.relicIds],
      entryCardRemoveCount: run.cardRemoveCount ?? 0,
      entryDeckUids: run.deck.map(card => card.uid),
      entryEncounteredCardIds: [...run.encounteredCardIds],
      purchasedCardIndices: [],
      purchasedCardUids: {},
      normalRelicBought: false,
      coreRelicBought: false,
      removeBought: false,
    };
  } else if (node.type === 'lab') {
    run.status = 'lab';
    run.labState = { nodeId, completed: false };
  } else {
    run.status = 'in_battle';
  }
  return run;
}
export function startCurrentBattle(run: RunState) {
  if (run.status !== 'in_battle') throw new Error('Run is not ready for battle');
  if (run.battleStartedNodeId === run.currentNodeId) {
    throw new Error('Battle already started for current node; resume from saved battle snapshot');
  }
  const node = currentNode(run);
  const definition = ENCOUNTERS_BY_ID[node.encounterId!];
  // 旧十层地图沿用当时的精英生命值。
  const encounter = (run.map.layoutVersion === 5 || run.map.layoutVersion === 6) && definition.id === 'enc_elite_split_brain'
    ? { ...definition, maxHp: 34 } : definition;
  const rv = getRulesVersion(run);
  const rules = getAscensionRules(run.ascensionLevel ?? 0, rv);
  const isBoss = node.type === 'boss';
  const enemyBonusHp = rules.enemyBonusHp + (isBoss ? rules.finalBossBonusHp : 0);
  const activeTimed = rv >= 2
    ? (run.timedEffects ?? []).filter(effect => effect.remainingBattles > 0 && (!effect.bossOnly || isBoss))
    : undefined;
  const battle = createBattle(encounter, {
    rulesVersion: rv,
    modifiers: run.nextBattleModifiers,
    ...(activeTimed?.length ? { timedEffects: activeTimed } : {}),
    deck: run.deck,
    relicIds: run.relicIds,
    playerHp: run.playerHp,
    playerMaxHp: run.playerMaxHp,
    playerClassId: run.classId ?? 'concurrency',
    ...(rv >= 3 ? {
      playerLoadoutId: run.loadoutId ?? getDefaultLoadoutId(run.classId ?? 'concurrency'),
      ...(isBoss && run.bossVariantId ? { bossVariantId: run.bossVariantId } : {}),
      ...(run.challengeMode ? { challengeMode: run.challengeMode } : {}),
    } : {}),
    enemyBonusHp,
    enemyBonusEnergy: node.type === 'elite' ? rules.eliteBonusEnergy : 0,
    enemyPhaseTwoHpThreshold: isBoss && (rules.finalBossPhaseTwoRatio || (run.map.layoutVersion === 7 || run.map.layoutVersion === 8) && enemyBonusHp)
      ? Math.ceil((encounter.maxHp + enemyBonusHp) * (rules.finalBossPhaseTwoRatio || 0.5)) : undefined,
    empowered: node.empowered,
    rng: createSeededRng(run.seed ^ (run.stage * 65537)),
  });
  // 开战是消费待生效修正与长期效果的唯一边界；调用者应通过原子存储同一次落盘征程与战斗快照。
  const startedRun = structuredClone(run);
  startedRun.battleStartedNodeId = startedRun.currentNodeId;
  delete startedRun.nextBattleModifiers;
  if (rv >= 2 && startedRun.timedEffects) {
    startedRun.timedEffects = startedRun.timedEffects
      .map(effect => (!effect.bossOnly || isBoss) ? { ...effect, remainingBattles: effect.remainingBattles - 1 } : effect)
      .filter(effect => effect.remainingBattles > 0);
  }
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
function drawsCards(id: string, rv: RulesVersion = 0) {
  const card = getEffectiveCardDef(id, false, rv);
  return [...card.onPlayEffects ?? [], ...card.onDeathEffects ?? []].some(effect =>
    effect.type === 'draw' || effect.type === 'combo_draw' || effect.type === 'on_kill_draw' || 'draw' in effect);
}

/** 以一份低费、两份中费、一份高费为基准，按缺少的张数给费用段排序。 */
function draftProfile(run: RunState) {
  const rv = getRulesVersion(run);
  const { bins, unitCount } = computeManaCurve6(run.deck, rv);
  const gap = [0.25, 0.5, 0.25].map(ratio => run.deck.length * ratio);
  for (const bin of bins) gap[costBand(bin.costKey)] -= bin.count;
  const classId = run.classId ?? 'concurrency';
  const [first, second] = CLASS_BRANCHES[classId];
  let affinity = 0, drawCount = 0;
  for (const { defId, upgraded } of run.deck) {
    const branch = draftBranch(getEffectiveCardDef(defId, upgraded, rv));
    affinity += Number(branch === first) - Number(branch === second);
    if (drawsCards(defId, rv)) drawCount++;
  }
  return { archetype: CLASS_ARCHETYPE[classId], primary: affinity >= 0 ? first : second,
    needsUnits: unitCount * 5 < run.deck.length * 3, alternate: affinity >= 0 ? second : first, gap, needsDraw: drawCount < run.deck.length / 8 };
}

/** 先挑各槽的主牌，再从同一流派中找搭档。三次展示共用去重记录。 */
function draftPacks(run: RunState, pool: string[], previous: string[], preferred: string[], featured: string[], rng: () => number) {
  const rv = getRulesVersion(run);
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
      const card = getEffectiveCardDef(id, false, rv);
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
        if (profile.needsDraw && drawsCards(id, rv)) value += 12;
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
      const headBranch = draftBranch(getEffectiveCardDef(head.id, false, rv));
      const partner = matches.find(({ id }) => draftBranch(getEffectiveCardDef(id, false, rv)) === headBranch) ?? matches[0];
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
  if (hasWave1Rules(run)) return createV2RewardOffer(run, rerollCount);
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
    if (count(axis) < (elite ? 2 : 1) || lacksUnits && computeManaCurve6(run.deck, getRulesVersion(run)).unitCount * 5 < run.deck.length * 3) pool = [...new Set([...pool, ...supplement.filter(id => CARDS_BY_ID[id].archetype === axis)])];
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
/** 重随只替换尚未领取的卡包，保留遗物、答题结果与已领取状态。规则版本 2+ 支持 1 次免费 + 1 次付费（2 预算）重随。 */
export function rerollRewardPacks(input: RunState): RunState {
  const offer = input.rewardOffer;
  if (input.status !== 'reward' || !offer || offer.cardPicked) throw new Error('Reward reroll unavailable');
  const rv = getRulesVersion(input);
  if (rv >= 2) {
    const count = offer.rerollCount ?? 0;
    if (count >= 2) throw new Error('Reward reroll unavailable');
    const isPaid = count === 1;
    if (isPaid && (offer.paidRerollUsed || (input.budget ?? 0) < PAID_REROLL_COST)) {
      throw new EconomyError('INSUFFICIENT_BUDGET', `二次重随需要 ${PAID_REROLL_COST} 预算`);
    }
    const run = structuredClone(input);
    if (isPaid) run.budget = (run.budget ?? 0) - PAID_REROLL_COST;
    const nextCount = count + 1;
    const { cardPacks, seenCardIds } = createV2RewardOffer(run, nextCount);
    run.rewardOffer = {
      ...run.rewardOffer!,
      cardPacks,
      seenCardIds,
      rerollCount: nextCount,
      rerollsRemaining: 0,
      ...(isPaid ? { paidRerollUsed: true } : {}),
    };
    return run;
  }
  if ((offer.rerollsRemaining ?? 1) <= 0) throw new Error('Reward reroll unavailable');
  const run = structuredClone(input);
  const count = (offer.rerollCount ?? 0) + 1;
  const { cardPacks, seenCardIds } = createRewards(run, count);
  run.rewardOffer = { ...run.rewardOffer!, cardPacks, ...(seenCardIds && { seenCardIds }),
    rerollCount: count, rerollsRemaining: (offer.rerollsRemaining ?? 1) - 1 };
  return run;
}
/** 答题只结算一次；错误答案保留全部战斗收益。规则版本 2+ 答对固定获得 1 预算且与领取顺序无关。 */
export function resolvePostBattleQuiz(input: RunState, correct: boolean): RunState {
  if (typeof correct !== 'boolean' || input.status !== 'reward' || !input.rewardOffer || input.rewardOffer.quizAnswered) throw new Error('Post battle quiz unavailable');
  const run = structuredClone(input);
  run.lastBattleQuizCorrect = correct;
  run.rewardOffer!.quizAnswered = true;
  run.rewardOffer!.quizCorrect = correct;
  if (hasWave1Rules(run)) {
    if (correct) run.budget = (run.budget ?? 0) + QUIZ_CORRECT_BUDGET;
    return run;
  }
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
  const rv = getRulesVersion(input);
  if (!validStats(stats, input.playerMaxHp, rv) || !['player', 'enemy'].includes(winner) || (winner === 'player' ? stats.playerHp === 0 : stats.playerHp !== 0)) throw new Error('Invalid battle statistics');
  const run = structuredClone(input);
  const currentBattleNode = currentNode(run);
  if (run.battleStartedNodeId !== run.currentNodeId) {
    // 兼容直接结算战果的测试路径：若调用方跳过了 startCurrentBattle，仍保证本场应消费的修正与长期效果一致落账。
    delete run.nextBattleModifiers;
    if (rv >= 2 && run.timedEffects) {
      const isBossNode = currentBattleNode.type === 'boss';
      run.timedEffects = run.timedEffects
        .map(effect => (!effect.bossOnly || isBossNode) ? { ...effect, remainingBattles: effect.remainingBattles - 1 } : effect)
        .filter(effect => effect.remainingBattles > 0);
    }
  }
  run.lastBattleStats = structuredClone(stats);
  if (rv >= 3) {
    run.storyStats = mergeBattleStatsIntoRun(run.storyStats, currentBattleNode.id, currentBattleNode.layer, winner, stats.liveStats);
  }
  if (run.totalBattleTurns !== undefined) run.totalBattleTurns += stats.turns;
  delete run.battleStartedNodeId;
  delete run.lastBattleQuizCorrect;
  delete run.lastQuizRerollConverted;
  run.encounteredCardIds = [...new Set([...run.encounteredCardIds, ...stats.encounteredCardIds])];
  run.playerHp = stats.playerHp;
  if (winner === 'enemy') {
    run.status = 'defeat';
    if (rv >= 2) run.budget = 0;
    return run;
  }
  const battleHeal = run.challengeMode === 'zero_downtime' ? 0 : getAscensionRules(run.ascensionLevel ?? 0, rv).battleHeal;
  run.playerHp = Math.min(run.playerMaxHp, run.playerHp + battleHeal);
  const node = currentNode(run);
  run.defeatedEncounterIds.push(node.encounterId!);
  if (rv >= 2) {
    const removedTempUids = new Set<string>();
    run.deck = run.deck.flatMap(entry => {
      if (entry.temporaryBattlesLeft === undefined) return [entry];
      const nextLeft = entry.temporaryBattlesLeft - 1;
      if (nextLeft <= 0) {
        removedTempUids.add(entry.uid);
        return [];
      }
      return [{ ...entry, temporaryBattlesLeft: nextLeft }];
    });
    if (removedTempUids.size && run.timedEffects?.length) {
      run.timedEffects = run.timedEffects.filter(e => !e.targetCardUid || !removedTempUids.has(e.targetCardUid));
    }
    if (node.type === 'boss') {
      run.budget = 0;
    } else {
      run.budget = (run.budget ?? 0) + getBattleBudgetReward(node.type, run.challengeMode);
    }
  }
  if (node.type === 'boss') run.status = 'victory';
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
  if (hasWave1Rules(run)) run.rewardOffer!.chosenPackIndex = packIndex;
  return finishRewards(run);
}
/** 跳过只完成卡包选择，额外遗物仍需独立领取。 */
export function skipReward(input: RunState): RunState {
  if (input.status !== 'reward' || !input.rewardOffer || input.rewardOffer.cardPicked) throw new Error('No card reward to skip');
  const run = structuredClone(input);
  run.rewardOffer!.cardPicked = true;
  if (hasWave1Rules(run)) run.rewardOffer!.cardSkipped = true;
  return finishRewards(run);
}
export function pickRewardRelic(input: RunState, relicId: string): RunState {
  if (input.status !== 'reward' || !input.rewardOffer || input.rewardOffer.relicPicked || !input.rewardOffer.relicIds.includes(relicId) || input.relicIds.includes(relicId)) throw new Error('Invalid relic reward selection');
  const run = structuredClone(input);
  run.relicIds.push(relicId);
  run.rewardOffer!.relicPicked = true;
  return finishRewards(run);
}
export function resolveEventChoice(input: RunState, optionIndex: number, selectedCardUid?: string, selectedTempDefId?: string): RunState {
  if (input.status !== 'event' || !Number.isInteger(optionIndex)) throw new Error('Invalid event selection');
  const rv = getRulesVersion(input);
  const node = currentNode(input);
  const eventId = node.eventId!;
  const event = getEventDef(eventId, rv);
  const option = event.options[optionIndex];
  if (!option) throw new Error('Invalid event selection');

  // 规则版本 2+ 预先校验代价与指定目标，无法承担代价时明确拒绝且保持输入状态不变。
  if (rv >= 2) {
    for (const effect of option.effects) {
      if (effect.type === 'spend_budget' && (input.budget ?? 0) < effect.amount) {
        throw new EconomyError('INSUFFICIENT_BUDGET', `预算不足：需要 ${effect.amount}，当前 ${input.budget ?? 0}`);
      }
      if (effect.type === 'lose_hp' && input.playerHp <= effect.amount) {
        throw new Error('Insufficient health for event option');
      }
      if (effect.type === 'remove_chosen_card') {
        if (input.deck.length <= MIN_DECK_SIZE) throw new Error('Minimum deck size reached');
        const target = input.deck.find(c => c.uid === selectedCardUid);
        if (!target || target.temporaryBattlesLeft !== undefined) throw new Error('Invalid card for removal');
      }
      if (effect.type === 'upgrade_chosen_card') {
        const target = input.deck.find(c => c.uid === selectedCardUid);
        if (!target || target.upgraded || target.temporaryBattlesLeft !== undefined) throw new Error('Invalid card for upgrade');
        if (effect.filter === 'unit' && CARDS_BY_ID[target.defId].type !== 'unit') throw new Error('Selected card must be a unit');
      }
      if (effect.type === 'add_timed_effect' && effect.requiresTargetCard) {
        const target = input.deck.find(c => c.uid === selectedCardUid);
        if (!target) throw new Error('Target card is required for timed effect');
      }
      if (effect.type === 'choose_temp_upgraded_card') {
        const choices = getReleaseDrillTempChoices(input, node.id);
        if (!selectedTempDefId || !choices.includes(selectedTempDefId)) throw new Error('Invalid temporary card selection');
      }
    }
  }

  const run = structuredClone(input);
  const rng = createSeededRng(run.seed ^ (run.stage * 99991) ^ optionIndex);
  const modifiers = option.effects.flatMap(effect => effect.type === 'next_battle_modifier' ? [structuredClone(effect.modifier)] : []);
  let budgetDelta = 0;
  for (const effect of option.effects) {
    switch (effect.type) {
      case 'next_battle_modifier': (run.nextBattleModifiers ??= []).push(structuredClone(effect.modifier)); break;
      case 'heal':
        if (run.challengeMode !== 'zero_downtime') {
          run.playerHp = Math.min(run.playerMaxHp, run.playerHp + effect.amount);
        }
        break;
      case 'lose_hp': run.playerHp = Math.max(0, run.playerHp - effect.amount); break;
      case 'gain_relic': {
        const available = rv >= 2
          ? NORMAL_RELIC_IDS.filter(id => !run.relicIds.includes(id))
          : availableRelics(run).map(r => r.id);
        if (!available.length) break;
        run.relicIds.push(available[Math.floor(rng() * available.length)]);
        break;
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
        const [removed] = run.deck.splice(index, 1);
        if (removed && run.timedEffects?.length) {
          run.timedEffects = run.timedEffects.filter(e => e.targetCardUid !== removed.uid);
        }
        break;
      }
      case 'add_card': addCard(run, effect.defId); break;
      case 'upgrade_random':
        for (const card of shuffle(run.deck.filter(card => !card.upgraded), rng).slice(0, effect.amount)) card.upgraded = true;
        break;
      case 'spend_budget':
        run.budget = (run.budget ?? 0) - effect.amount;
        budgetDelta -= effect.amount;
        break;
      case 'gain_budget':
        run.budget = (run.budget ?? 0) + effect.amount;
        budgetDelta += effect.amount;
        break;
      case 'remove_chosen_card': {
        const idx = run.deck.findIndex(c => c.uid === selectedCardUid);
        if (idx >= 0) {
          const [removed] = run.deck.splice(idx, 1);
          if (run.timedEffects?.length) {
            run.timedEffects = run.timedEffects.filter(e => e.targetCardUid !== removed.uid);
          }
        }
        break;
      }
      case 'upgrade_chosen_card': {
        const target = run.deck.find(c => c.uid === selectedCardUid);
        if (target) target.upgraded = true;
        break;
      }
      case 'choose_temp_upgraded_card': {
        const defId = selectedTempDefId!;
        run.deck.push({ uid: `card_${run.nextCardUid++}`, defId, upgraded: true, temporaryBattlesLeft: effect.battles });
        if (!run.encounteredCardIds.includes(defId)) run.encounteredCardIds.push(defId);
        break;
      }
      case 'add_timed_effect': {
        const list = (run.timedEffects ??= []);
        const id = `timed_${node.id}_${option.id}_${effect.kind}`;
        if (!list.some(item => item.id === id)) {
          list.push({
            id,
            kind: effect.kind,
            sourceNodeId: node.id,
            sourceOptionId: option.id,
            remainingBattles: effect.remainingBattles,
            ...(effect.requiresTargetCard && selectedCardUid ? { targetCardUid: selectedCardUid } : {}),
            ...(effect.clearableNegative ? { clearableNegative: true } : {}),
          });
        }
        break;
      }
      case 'clear_negative_timed_effect': {
        if (run.timedEffects?.length) {
          const idx = run.timedEffects.findIndex(item => item.clearableNegative);
          if (idx >= 0) run.timedEffects.splice(idx, 1);
        }
        break;
      }
      case 'leave':
        break;
    }
  }
  run.lastEventOutcome = {
    eventId,
    optionId: option.id,
    isOptimal: option.isOptimalDiagnosis,
    ...(rv >= 2 && option.diagnosisTier ? { outcomeTier: option.diagnosisTier } : {}),
    ...(rv >= 2 && budgetDelta !== 0 ? { budgetDelta } : {}),
    appliedModifiers: modifiers,
  };
  run.status = run.playerHp > 0 ? 'map' : 'defeat';
  if (run.status === 'defeat' && rv >= 2) run.budget = 0;
  return run;
}
export function applyCampHeal(input: RunState): RunState {
  if (input.status !== 'camp') throw new Error('Run is not at a camp');
  if (input.challengeMode === 'zero_downtime') throw new Error('Healing is disabled in zero_downtime challenge mode');
  const run = structuredClone(input);
  run.playerHp = Math.min(run.playerMaxHp, run.playerHp + getAscensionRules(run.ascensionLevel ?? 0, getRulesVersion(run)).campHeal);
  run.status = 'map';
  return run;
}
/** 在零停机挑战无卡可升/可删或玩家主动放弃营地时安全离开营地，不恢复生命。 */
export function skipCamp(input: RunState): RunState {
  if (input.status !== 'camp') throw new Error('Run is not at a camp');
  const run = structuredClone(input);
  run.status = 'map';
  return run;
}
export function applyCampUpgrade(input: RunState, cardUid: string): RunState {
  if (input.status !== 'camp') throw new Error('Run is not at a camp');
  const run = structuredClone(input);
  const card = run.deck.find(entry => entry.uid === cardUid);
  if (!card || card.upgraded || card.temporaryBattlesLeft !== undefined) throw new Error('Card cannot be upgraded');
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
  if (input.deck[index].temporaryBattlesLeft !== undefined) throw new Error('Temporary card cannot be removed');
  const run = structuredClone(input);
  run.deck.splice(index, 1);
  if (run.timedEffects?.length) {
    run.timedEffects = run.timedEffects.filter(e => e.targetCardUid !== cardUid);
  }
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
function validEventOutcome(value: unknown, rv: RulesVersion): boolean {
  if (!isRecord(value) || !keys(value, ['eventId', 'optionId', 'isOptimal', 'outcomeTier', 'budgetDelta', 'appliedModifiers']) ||
    typeof value.eventId !== 'string' || !Object.hasOwn(EVENTS_BY_ID, value.eventId)) return false;
  const event = getEventDef(value.eventId, rv);
  const option = event.options.find(o => o.id === value.optionId);
  const applied = value.appliedModifiers ?? [];
  if (!option || value.isOptimal !== option.isOptimalDiagnosis || !validModifiers(applied)) return false;
  if (rv < 2 && (value.outcomeTier !== undefined || value.budgetDelta !== undefined)) return false;
  if (rv >= 2) {
    if (option.diagnosisTier ? value.outcomeTier !== option.diagnosisTier : value.outcomeTier !== undefined) return false;
    const expectedBudgetDelta = option.effects.reduce((sum, e) =>
      sum + (e.type === 'gain_budget' ? e.amount : e.type === 'spend_budget' ? -e.amount : 0), 0);
    if (expectedBudgetDelta === 0 ? value.budgetDelta !== undefined : value.budgetDelta !== expectedBudgetDelta) return false;
  }
  const expected = option.effects.flatMap(effect => effect.type === 'next_battle_modifier' ? [effect.modifier] : []);
  return applied.length === expected.length && expected.every(modifier => applied.some(actual => sameModifier({ ...actual }, modifier)));
}
function validStats(value: unknown, maxHp: number, rv: RulesVersion = 0): value is BattleStats {
  return isRecord(value) && keys(value, ['playerHp', 'cardsPlayed', 'turns', 'encounteredCardIds', 'liveStats']) &&
    integer(value.playerHp, 0, maxHp) && integer(value.cardsPlayed, 0, 100000) &&
    integer(value.turns, 1, 100000) && idList(value.encounteredCardIds, Object.keys(CARDS_BY_ID)) && unique(value.encounteredCardIds) &&
    (value.liveStats === undefined || (rv >= 3 && validBattleLiveStats(value.liveStats)));
}
function validStoryStats(value: unknown, validNodeIds: readonly string[]): boolean {
  if (!isRecord(value) || !keys(value, [
    'settledNodeIds', 'maxTurnDamage', 'maxTurnDamageLayer', 'maxTurnDamageTurn',
    'maxCardsInTurn', 'maxCardsInTurnLayer', 'maxCardsInTurnTurn',
    'peakLoad', 'meltdownCount', 'allyDeaths', 'shieldBreaks', 'enemyFreezes', 'spellsCast',
    'totalArmorGained', 'comebackWin', 'comebackLayers', 'relicMetrics', 'branchCounts',
  ])) return false;
  return idList(value.settledNodeIds, validNodeIds, 10) && unique(value.settledNodeIds) &&
    integer(value.maxTurnDamage, 0, 1000000) &&
    integer(value.maxTurnDamageLayer, 1, 10) &&
    (value.maxTurnDamageTurn === undefined || integer(value.maxTurnDamageTurn, 1, 100000)) &&
    integer(value.maxCardsInTurn, 0, 10000) &&
    integer(value.maxCardsInTurnLayer, 1, 10) &&
    (value.maxCardsInTurnTurn === undefined || integer(value.maxCardsInTurnTurn, 1, 100000)) &&
    integer(value.peakLoad, 0, 10) &&
    integer(value.meltdownCount, 0, 10000) &&
    integer(value.allyDeaths, 0, 100000) &&
    integer(value.shieldBreaks, 0, 100000) &&
    integer(value.enemyFreezes, 0, 100000) &&
    integer(value.spellsCast, 0, 100000) &&
    integer(value.totalArmorGained, 0, 1000000) &&
    typeof value.comebackWin === 'boolean' &&
    Array.isArray(value.comebackLayers) && value.comebackLayers.length <= 10 &&
    value.comebackLayers.every(l => integer(l, 1, 10)) &&
    new Set(value.comebackLayers).size === value.comebackLayers.length &&
    validRelicMetrics(value.relicMetrics) &&
    validBranchCounts(value.branchCounts);
}
/** 使用种子重建地图并逐字段比较，拒绝改写连线、节点类型和事件配置的存档。 */
function validMap(value: unknown, seed: number, legacyInput = false, rv: RulesVersion = 0): boolean {
  if (!isRecord(value)) return false;
  if (!legacyInput && (rv >= 2 ? value.layoutVersion !== 8 : value.layoutVersion === 8)) return false;
  const layout: 5 | 6 | 7 | 8 = value.layoutVersion === 5 || value.layoutVersion === 6 || value.layoutVersion === 8
    ? value.layoutVersion : 7;
  const expected = legacyInput || value.layoutVersion === 3 ? createLegacyRunMap(seed)
    : value.layoutVersion === 4 ? createV4RunMap(seed)
    : createRunMap(seed, isCampaignId(value.campaignId) ? value.campaignId : 'campaign_genesis', layout);
  if (!keys(value, ['nodes', 'startNodeId', 'layoutVersion', 'campaignId']) || (legacyInput ? value.layoutVersion !== undefined : value.layoutVersion !== expected.layoutVersion) || (!legacyInput && value.campaignId !== expected.campaignId) || value.startNodeId !== expected.startNodeId ||
    !Array.isArray(value.nodes) || value.nodes.length !== expected.nodes.length) return false;
  return Array.from(value.nodes).every((node: unknown, index: number) => {
    const reference = expected.nodes[index];
    return isRecord(node) && keys(node, ['id', 'layer', 'act', 'type', 'nextIds', 'encounterId', 'eventId', 'empowered']) &&
      ['id', 'layer', 'act', 'type', 'encounterId', 'eventId', 'empowered'].every(key => node[key] === (legacyInput && key === 'act' ? undefined : reference[key as keyof MapNode])) &&
      Array.isArray(node.nextIds) && node.nextIds.length === reference.nextIds.length && Array.from(node.nextIds).every((id, i) => id === reference.nextIds[i]);
  });
}
function countConsumedBattlesAfter(
  path: readonly MapNode[],
  afterIndex: number,
  run: Pick<RunState, 'status' | 'battleStartedNodeId'>,
  bossOnly = false,
): number {
  let count = 0;
  for (let i = afterIndex + 1; i < path.length; i++) {
    const later = path[i];
    if (!later.encounterId) continue;
    const isCurrent = i === path.length - 1;
    const battleStartedOrDone = !isCurrent
      || run.status === 'reward'
      || run.status === 'victory'
      || (run.status === 'map' && !!later.encounterId)
      || (run.status === 'defeat' && !!later.encounterId)
      || (run.status === 'in_battle' && run.battleStartedNodeId === later.id);
    if (!battleStartedOrDone) continue;
    if (!bossOnly || later.type === 'boss') count++;
  }
  return count;
}
function validTimedEffects(
  value: unknown,
  path: readonly MapNode[],
  completedNodes: readonly MapNode[],
  run: Pick<RunState, 'status' | 'battleStartedNodeId' | 'lastEventOutcome'>,
  deckUidSet: ReadonlySet<string>,
  rv: RulesVersion,
): boolean {
  if (!Array.isArray(value) || value.length > 20) return false;
  const completedById = new Map(completedNodes.map(n => [n.id, n]));
  const pathIndexById = new Map(path.map((n, i) => [n.id, i]));
  const lastCompletedEvent = [...completedNodes].reverse().find(n => n.type === 'event' && !!n.eventId);
  const ids = new Set<string>();
  const sourceKeys = new Set<string>();
  const optionByNode = new Map<string, string>();
  return Array.from(value).every(item => {
    if (!isRecord(item) || !keys(item, ['id', 'kind', 'sourceNodeId', 'sourceOptionId', 'remainingBattles', 'targetCardUid', 'clearableNegative', 'bossOnly']) ||
      typeof item.id !== 'string' || !item.id.length || ids.has(item.id) ||
      typeof item.kind !== 'string' || !TIMED_EFFECT_KINDS.includes(item.kind as TimedRunEffectKind) ||
      typeof item.sourceNodeId !== 'string' || !item.sourceNodeId.length ||
      typeof item.sourceOptionId !== 'string' || !item.sourceOptionId.length ||
      !integer(item.remainingBattles, 1, 10) ||
      (item.clearableNegative !== undefined && typeof item.clearableNegative !== 'boolean') ||
      (item.bossOnly !== undefined && typeof item.bossOnly !== 'boolean') ||
      (item.targetCardUid !== undefined && (typeof item.targetCardUid !== 'string' || !deckUidSet.has(item.targetCardUid)))) return false;

    const srcNode = completedById.get(item.sourceNodeId);
    const srcIndex = pathIndexById.get(item.sourceNodeId);
    if (!srcNode || srcIndex === undefined) return false;

    // 同一节点只允许存在来自单一选项的长期效果，禁止同事件互斥分支并存。
    const prevOption = optionByNode.get(item.sourceNodeId);
    if (prevOption !== undefined && prevOption !== item.sourceOptionId) return false;
    optionByNode.set(item.sourceNodeId, item.sourceOptionId);

    let specRemaining = 0;
    if (srcNode.type === 'lab') {
      if (
        item.sourceOptionId !== 'lab_extreme_optimize' ||
        item.kind !== 'boss_start_load_plus_3' ||
        item.bossOnly !== true ||
        item.clearableNegative === true ||
        item.targetCardUid !== undefined
      ) return false;
      specRemaining = 1;
    } else if (srcNode.type === 'event' && srcNode.eventId) {
      if (lastCompletedEvent && srcNode.id === lastCompletedEvent.id && run.lastEventOutcome &&
          run.lastEventOutcome.eventId === srcNode.eventId && run.lastEventOutcome.optionId !== item.sourceOptionId) {
        return false;
      }
      const evDef = getEventDef(srcNode.eventId, rv);
      const opt = evDef.options.find(o => o.id === item.sourceOptionId);
      if (!opt) return false;
      const spec = opt.effects.find(e => e.type === 'add_timed_effect' && e.kind === item.kind);
      if (!spec || spec.type !== 'add_timed_effect') return false;
      if (item.bossOnly === true) return false;
      if (!!item.clearableNegative !== !!spec.clearableNegative) return false;
      if (spec.requiresTargetCard ? typeof item.targetCardUid !== 'string' : item.targetCardUid !== undefined) return false;
      specRemaining = spec.remainingBattles;
    } else {
      return false;
    }

    const expectedRemaining = specRemaining - countConsumedBattlesAfter(path, srcIndex, run, item.bossOnly === true);
    if (expectedRemaining < 1 || item.remainingBattles !== expectedRemaining) return false;

    const srcKey = `${item.sourceNodeId}:${item.sourceOptionId}:${item.kind}`;
    if (sourceKeys.has(srcKey)) return false;
    sourceKeys.add(srcKey);
    ids.add(item.id);
    return true;
  });
}
/** 外部存档边界：验证每个嵌套结构、唯一卡牌、分支路径、经济库存及当前状态关系。 */
export function isRunState(value: unknown): value is RunState {
  if (!isRecord(value) || !keys(value, ['campaignId', 'rulesVersion', 'budget', 'cardRemoveCount', 'timedEffects', 'marketState', 'labState',
    'nextBattleModifiers', 'lastEventOutcome', 'totalBattleTurns', 'version', 'seed', 'stage', 'playerHp', 'playerMaxHp', 'classId', 'ascensionLevel',
    'loadoutId', 'bossVariantId', 'challengeMode', 'dailyDate', 'storyStats',
    'deck', 'nextCardUid', 'relicIds', 'status', 'map', 'visitedNodeIds', 'currentNodeId', 'battleStartedNodeId', 'rewardOffer', 'lastQuizRerollConverted',
    'lastBattleQuizCorrect', 'lastBattleStats', 'encounteredCardIds', 'defeatedEncounterIds']) ||
    value.rulesVersion !== undefined && !isSupportedRulesVersion(value.rulesVersion)) return false;
  const rv: RulesVersion = (value.rulesVersion as RulesVersion | undefined) ?? 0;
  if (rv < 2 && (value.budget !== undefined || value.cardRemoveCount !== undefined || value.timedEffects !== undefined ||
    value.marketState !== undefined || value.labState !== undefined)) return false;
  if (rv < 3 && (value.loadoutId !== undefined || value.bossVariantId !== undefined || value.challengeMode !== undefined ||
    value.dailyDate !== undefined || value.storyStats !== undefined)) return false;
  if (rv >= 2 && (!integer(value.budget, 0, 10000) || !integer(value.cardRemoveCount, 0, 100) ||
    (value.timedEffects !== undefined && !Array.isArray(value.timedEffects)))) return false;
  if (value.lastQuizRerollConverted !== undefined && (rv >= 2 || value.lastQuizRerollConverted !== true || value.lastBattleQuizCorrect !== true) ||
    !isCampaignId(value.campaignId) || !isRecord(value.map) || value.map.campaignId !== value.campaignId ||
    value.totalBattleTurns !== undefined && !integer(value.totalBattleTurns, 0, 1000000) ||
    value.nextBattleModifiers !== undefined && !validModifiers(value.nextBattleModifiers) ||
    value.lastEventOutcome !== undefined && !validEventOutcome(value.lastEventOutcome, rv) || value.version !== 2 || value.lastBattleQuizCorrect !== undefined && typeof value.lastBattleQuizCorrect !== 'boolean' || !integer(value.seed, 0, 0xffffffff) || !integer(value.stage, 1, 10) ||
    (value.classId !== undefined && !HERO_CLASS_IDS.some(id => id === value.classId)) ||
    (value.ascensionLevel !== undefined && !integer(value.ascensionLevel, 0, MAX_ASCENSION_LEVEL)) ||
    (value.playerMaxHp !== 26 && value.playerMaxHp !== 30) ||
    value.playerMaxHp !== getAscensionRules(value.ascensionLevel ?? 0, rv).playerMaxHp ||
    !integer(value.playerHp, 0, value.playerMaxHp) || !integer(value.nextCardUid, 1, 1000000) ||
    // 旧征程可能少于营地最小张数，仍允许至少一张牌的存档进入战斗并正常结算疲劳。
    !Array.isArray(value.deck) || !value.deck.length || value.deck.length > 1000 ||
    !idList(value.relicIds, Object.keys(RELICS_BY_ID), RELICS.length) || !unique(value.relicIds) ||
    (rv < 2 && value.relicIds.some(id => CORE_RELIC_IDS.includes(id))) ||
    (rv < 3 && value.relicIds.some(id => LOADOUT_STARTER_RELIC_IDS.includes(id))) ||
    !idList(value.encounteredCardIds, Object.keys(CARDS_BY_ID)) || !unique(value.encounteredCardIds) ||
    !idList(value.defeatedEncounterIds, Object.keys(ENCOUNTERS_BY_ID), 10) ||
    (typeof value.status !== 'string' || !['map', 'in_battle', 'reward', 'event', 'camp', 'market', 'lab', 'victory', 'defeat'].includes(value.status)) ||
    (rv < 2 && (value.status === 'market' || value.status === 'lab')) ||
    !validMap(value.map, value.seed, false, rv) || (value.lastBattleStats !== undefined && !validStats(value.lastBattleStats, value.playerMaxHp, rv))) return false;
  if (rv >= 3) {
    const classId = (value.classId as HeroClassId | undefined) ?? 'concurrency';
    if (!isLoadoutId(value.loadoutId) || LOADOUTS_BY_ID[value.loadoutId].classId !== classId) return false;
    const expectedStarterRelic = getLoadoutStarterRelicId(classId, value.loadoutId);
    const starterRelics = (value.relicIds as string[]).filter(id => !!RELICS_BY_ID[id]?.starterClass);
    if (starterRelics.length !== 1 || starterRelics[0] !== expectedStarterRelic) return false;
    if (value.bossVariantId !== undefined && (!isBossVariantId(value.bossVariantId) || BOSS_VARIANTS_BY_CAMPAIGN[value.campaignId]?.id !== value.bossVariantId)) return false;
    if (value.challengeMode !== undefined && !isChallengeModeId(value.challengeMode)) return false;
    if (value.dailyDate !== undefined) {
      if (!isValidDailyDate(value.dailyDate)) return false;
      const expectedDaily = getDailyChallengeSpec(value.dailyDate, rv);
      if (
        value.seed !== expectedDaily.seed ||
        value.campaignId !== expectedDaily.campaignId ||
        classId !== expectedDaily.classId ||
        value.loadoutId !== expectedDaily.loadoutId ||
        value.bossVariantId !== expectedDaily.bossVariantId ||
        value.challengeMode !== expectedDaily.challengeMode ||
        (value.ascensionLevel ?? 0) !== 0
      ) return false;
    }
    const mapNodes = (value.map as { nodes: { id: string }[] }).nodes;
    if (!validStoryStats(value.storyStats, mapNodes.map(n => n.id))) return false;
  }
  if (rv >= 2 && (value.status === 'victory' || value.status === 'defeat') && value.budget !== 0) return false;
  const uids: string[] = [];
  let nonTempDeckCount = 0;
  for (const entry of value.deck) {
    if (!isRecord(entry) || !keys(entry, ['uid', 'defId', 'upgraded', 'labMod', 'temporaryBattlesLeft']) ||
      typeof entry.uid !== 'string' || !/^card_[1-9]\d*$/.test(entry.uid) ||
      Number(entry.uid.slice(5)) >= value.nextCardUid || typeof entry.defId !== 'string' || !COLLECTIBLE_CARD_IDS.includes(entry.defId) ||
      (entry.upgraded !== undefined && typeof entry.upgraded !== 'boolean') ||
      (entry.temporaryBattlesLeft !== undefined && entry.labMod !== undefined) ||
      (entry.labMod !== undefined && (rv < 2 || !validCardLabMod(entry.labMod, entry.defId, !!entry.upgraded, rv))) ||
      (entry.temporaryBattlesLeft !== undefined && (rv < 2 || !integer(entry.temporaryBattlesLeft, 1, 5))) ||
      !value.encounteredCardIds.includes(entry.defId)) return false;
    if (entry.temporaryBattlesLeft === undefined) nonTempDeckCount++;
    uids.push(entry.uid);
  }
  if (rv >= 2 && nonTempDeckCount < ECONOMY_MIN_DECK_SIZE) return false;
  if (!unique(uids) || (value.status === 'defeat' ? value.playerHp !== 0 : value.playerHp === 0)) return false;
  const deckUidSet = new Set(uids);
  // 基础结构已校验；路径和奖励先完成各自的结构检查，再读取其内容。
  const run = value as unknown as RunState;
  if (!idList(run.visitedNodeIds, run.map.nodes.map(node => node.id), 10) || !unique(run.visitedNodeIds)) return false;
  if (!run.visitedNodeIds.length) return !run.nextBattleModifiers?.length && !run.timedEffects?.length && run.lastEventOutcome === undefined && run.status === 'map' && run.stage === 1 && run.currentNodeId === undefined &&
    run.battleStartedNodeId === undefined &&
    run.defeatedEncounterIds.length === 0 && run.rewardOffer === undefined && run.lastBattleStats === undefined &&
    run.marketState === undefined && run.labState === undefined &&
    (!run.storyStats || run.storyStats.settledNodeIds.length === 0);
  if (run.currentNodeId !== run.visitedNodeIds.at(-1) || run.visitedNodeIds[0] !== run.map.startNodeId) return false;
  if (run.storyStats) {
    const visitedBattleNodeIds = new Set(
      run.visitedNodeIds.filter(id => {
        const n = run.map.nodes.find(item => item.id === id);
        return !!n && (n.type === 'battle' || n.type === 'elite' || n.type === 'boss') && !(run.status === 'in_battle' && id === run.currentNodeId);
      }),
    );
    if (run.storyStats.settledNodeIds.some(id => !visitedBattleNodeIds.has(id))) return false;
  }
  if (run.battleStartedNodeId !== undefined && (run.status !== 'in_battle' || run.battleStartedNodeId !== run.currentNodeId)) return false;
  const path = run.visitedNodeIds.map(id => run.map.nodes.find(node => node.id === id)!);
  if (path.some((node, index) => node.layer !== index + 1 || index > 0 && !path[index - 1].nextIds.includes(node.id))) return false;
  const node = path.at(-1)!;
  if (run.stage !== node.layer) return false;
  if (run.lastQuizRerollConverted && (!run.lastBattleStats || node.encounterId && run.status !== 'in_battle' && !expectsRelic(run))) return false;
  const battleNode = !!node.encounterId;
  if (run.status === 'in_battle' && !battleNode || run.status === 'event' && node.type !== 'event' ||
    run.status === 'camp' && node.type !== 'camp' || run.status === 'market' && node.type !== 'market' ||
    run.status === 'lab' && node.type !== 'lab' || run.status === 'reward' && (!battleNode || node.type === 'boss') ||
    run.status === 'victory' && node.type !== 'boss' || run.status === 'map' && node.type === 'boss' ||
    run.status === 'defeat' && (node.type === 'camp' || node.type === 'market' || node.type === 'lab')) return false;
  if (run.status === 'market') {
    const ms: unknown = run.marketState;
    if (!isRecord(ms) || !keys(ms, [
      'nodeId', 'entryBudget', 'entryRelicIds', 'entryCardRemoveCount', 'entryDeckUids', 'entryEncounteredCardIds',
      'purchasedCardIndices', 'purchasedCardUids', 'normalRelicBought', 'coreRelicBought', 'removeBought', 'removedCardUid', 'removedCardDefId',
    ]) ||
      ms.nodeId !== node.id ||
      !integer(ms.entryBudget, 0, 10000) ||
      !idList(ms.entryRelicIds, Object.keys(RELICS_BY_ID), RELICS.length) || !unique(ms.entryRelicIds) ||
      !integer(ms.entryCardRemoveCount, 0, 100) ||
      !Array.isArray(ms.entryDeckUids) || ms.entryDeckUids.length < ECONOMY_MIN_DECK_SIZE || ms.entryDeckUids.length > 1000 ||
      !ms.entryDeckUids.every(uid => typeof uid === 'string' && /^card_[1-9]\d*$/.test(uid) && Number(uid.slice(5)) < run.nextCardUid) ||
      !unique(ms.entryDeckUids as string[]) ||
      !idList(ms.entryEncounteredCardIds, Object.keys(CARDS_BY_ID)) || !unique(ms.entryEncounteredCardIds) ||
      !Array.isArray(ms.purchasedCardIndices) || ms.purchasedCardIndices.length > 3 ||
      !ms.purchasedCardIndices.every(i => integer(i, 0, 2)) || new Set(ms.purchasedCardIndices).size !== ms.purchasedCardIndices.length ||
      !isRecord(ms.purchasedCardUids) || !keys(ms.purchasedCardUids, ['0', '1', '2']) ||
      typeof ms.normalRelicBought !== 'boolean' || typeof ms.coreRelicBought !== 'boolean' || typeof ms.removeBought !== 'boolean') return false;

    const entryDeckSet = new Set(ms.entryDeckUids as string[]);
    const entryEncounteredSet = new Set(ms.entryEncounteredCardIds as string[]);
    if ((run.lastBattleStats?.encounteredCardIds ?? []).some(id => !entryEncounteredSet.has(id))) return false;
    const inv = buildMarketInventory(run, node.id);
    let expectedSpent = 0;
    const boughtUidSet = new Set<string>();
    const boughtDefIds: string[] = [];
    const deckByUid = new Map(run.deck.map(entry => [entry.uid, entry]));

    if (Object.keys(ms.purchasedCardUids).length !== ms.purchasedCardIndices.length) return false;
    for (const idx of ms.purchasedCardIndices as number[]) {
      const uid = ms.purchasedCardUids[String(idx)];
      const offer = inv.cards[idx];
      if (!offer || typeof uid !== 'string' || !/^card_[1-9]\d*$/.test(uid) || Number(uid.slice(5)) >= run.nextCardUid) return false;
      if (entryDeckSet.has(uid) || boughtUidSet.has(uid)) return false;
      if (!run.encounteredCardIds.includes(offer.defId)) return false;
      boughtUidSet.add(uid);
      boughtDefIds.push(offer.defId);
      expectedSpent += offer.price;
      const inDeck = deckByUid.get(uid);
      if (inDeck) {
        if (inDeck.defId !== offer.defId || inDeck.upgraded || inDeck.labMod || inDeck.temporaryBattlesLeft !== undefined) return false;
      } else if (!(ms.removeBought && ms.removedCardUid === uid && ms.removedCardDefId === offer.defId)) {
        return false;
      }
    }

    const expectedRelics = [...(ms.entryRelicIds as string[])];
    if (ms.normalRelicBought) {
      if (!inv.normalRelic) return false;
      expectedRelics.push(inv.normalRelic.relicId);
      expectedSpent += inv.normalRelic.price;
    }
    if (ms.coreRelicBought) {
      if (!inv.coreRelic) return false;
      expectedRelics.push(inv.coreRelic.relicId);
      expectedSpent += inv.coreRelic.price;
    }
    if (run.relicIds.length !== expectedRelics.length || !expectedRelics.every(id => run.relicIds.includes(id))) return false;

    if (ms.removeBought) {
      if (typeof ms.removedCardUid !== 'string' || deckUidSet.has(ms.removedCardUid)) return false;
      if (typeof ms.removedCardDefId !== 'string' || !COLLECTIBLE_CARD_IDS.includes(ms.removedCardDefId) || !run.encounteredCardIds.includes(ms.removedCardDefId)) return false;
      if (!entryDeckSet.has(ms.removedCardUid) && !boughtUidSet.has(ms.removedCardUid)) return false;
      if (entryDeckSet.has(ms.removedCardUid) && !entryEncounteredSet.has(ms.removedCardDefId)) return false;
      expectedSpent += getMarketRemovePrice(ms.entryCardRemoveCount, run.challengeMode);
    } else if (ms.removedCardUid !== undefined || ms.removedCardDefId !== undefined) {
      return false;
    }

    if (run.cardRemoveCount !== ms.entryCardRemoveCount + (ms.removeBought ? 1 : 0)) return false;
    if (run.budget !== ms.entryBudget - expectedSpent) return false;
    const expectedDeckSize = entryDeckSet.size + boughtUidSet.size - (ms.removeBought ? 1 : 0);
    if (deckUidSet.size !== expectedDeckSize) return false;
    for (const card of run.deck) {
      if (entryDeckSet.has(card.uid)) {
        if (!entryEncounteredSet.has(card.defId)) return false;
      } else if (!boughtUidSet.has(card.uid)) {
        return false;
      }
    }
    // 核对市场入场前发现记录与本次购买增量完全一致，阻断买后即删时的反向同价槽位篡改。
    const expectedEncountered = new Set([...entryEncounteredSet, ...boughtDefIds]);
    if (run.encounteredCardIds.length !== expectedEncountered.size || !run.encounteredCardIds.every(id => expectedEncountered.has(id))) return false;
  } else if (run.marketState !== undefined) return false;
  if (run.status === 'lab') {
    const ls: unknown = run.labState;
    if (!isRecord(ls) || !keys(ls, ['nodeId', 'completed']) || ls.nodeId !== node.id || ls.completed !== false) return false;
  } else if (run.labState !== undefined) return false;

  const completedPath = run.status === 'in_battle' || run.status === 'defeat' || run.status === 'event' || run.status === 'camp' || run.status === 'market' || run.status === 'lab' ? path.slice(0, -1) : path;
  const timedSourceNodes = run.status === 'defeat' && node.type === 'event' ? path : completedPath;
  if (rv >= 2 && run.timedEffects !== undefined && !validTimedEffects(run.timedEffects, path, timedSourceNodes, run, deckUidSet, rv)) return false;
  // v2 征程依托 battleStartedNodeId 精确校验下场修正与长期效果的消费一致性：已完成事件必须保留对应的最近一次事件结果，
  // 未消费前必须与所选选项逐项匹配，已消费后必须消失；历史 v0/v1 存档开战时即删除 nextBattleModifiers 且无 battleStartedNodeId，不可误杀。
  const lastCompletedEvent = [...timedSourceNodes].reverse().find(item => item.type === 'event' && !!item.eventId);
  if (rv >= 2 && lastCompletedEvent) {
    if (!run.lastEventOutcome || run.lastEventOutcome.eventId !== lastCompletedEvent.eventId) return false;
    const lastEvIdx = path.findIndex(item => item.id === lastCompletedEvent.id);
    if (lastEvIdx >= 0) {
      const battlesConsumedAfterEv = countConsumedBattlesAfter(path, lastEvIdx, run, false);
      const appliedMods = run.lastEventOutcome.appliedModifiers ?? [];
      const activeMods = run.nextBattleModifiers ?? [];
      const modsFromLastEvent = activeMods.filter(actual => actual.sourceEventId === lastCompletedEvent.eventId);
      if (battlesConsumedAfterEv === 0) {
        if (modsFromLastEvent.length !== appliedMods.length ||
            !appliedMods.every(expectedMod => modsFromLastEvent.some(actual => sameModifier({ ...actual }, expectedMod)))) return false;
      } else if (modsFromLastEvent.length > 0) {
        return false;
      }
      const evDef = getEventDef(lastCompletedEvent.eventId!, rv);
      const chosenOpt = evDef.options.find(o => o.id === run.lastEventOutcome!.optionId);
      const betweenNodes = path.slice(lastEvIdx + 1, path.length - (run.status === 'in_battle' ? 1 : 0));
      const couldHaveRemovedCard = betweenNodes.some(n => n.type === 'camp' || n.type === 'market' || n.type === 'lab' || !!n.encounterId);
      for (const eff of chosenOpt?.effects ?? []) {
        if (eff.type !== 'add_timed_effect') continue;
        if (eff.requiresTargetCard && couldHaveRemovedCard) continue;
        if (battlesConsumedAfterEv < eff.remainingBattles) {
          const expectedRem = eff.remainingBattles - battlesConsumedAfterEv;
          const found = (run.timedEffects ?? []).some(t =>
            t.sourceNodeId === lastCompletedEvent.id && t.sourceOptionId === chosenOpt!.id &&
            t.kind === eff.kind && t.remainingBattles === expectedRem);
          if (!found) return false;
        }
      }
    }
  }
  if (rv >= 2 && run.status === 'in_battle' && node.type === 'boss' && run.battleStartedNodeId === undefined &&
      run.deck.some(c => c.labMod?.kind === 'cost_minus_1')) {
    const labNode = completedPath.find(item => item.type === 'lab');
    if (labNode && !(run.timedEffects ?? []).some(t => t.sourceNodeId === labNode.id && t.kind === 'boss_start_load_plus_3' && t.remainingBattles === 1)) {
      return false;
    }
  }
  const completedEvents = new Set((run.status === 'defeat' && node.type === 'event' ? path : completedPath).flatMap(item => item.eventId ? [item.eventId] : []));
  if (run.nextBattleModifiers?.some(modifier => {
    if (!completedEvents.has(modifier.sourceEventId)) return true;
    // 若该事件之后已经历（或 v2 已开战）至少一场战斗，对应一次性下场修正必已消费，禁止再次注入。
    const evNodes = timedSourceNodes.filter(item => item.eventId === modifier.sourceEventId);
    const latestEvNode = evNodes.at(-1);
    const evIdx = latestEvNode ? path.findIndex(item => item.id === latestEvNode.id) : -1;
    if (evIdx < 0) return true;
    return countConsumedBattlesAfter(path, evIdx, run, false) > 0;
  }) || run.lastEventOutcome && !completedEvents.has(run.lastEventOutcome.eventId)) return false;
  const defeated = completedPath.flatMap(item => item.encounterId ? [item.encounterId] : []);
  if (defeated.length !== run.defeatedEncounterIds.length || defeated.some((id, index) => id !== run.defeatedEncounterIds[index])) return false;
  if ((defeated.length > 0 || run.status === 'defeat' && battleNode) && !run.lastBattleStats) return false;
  if (run.lastBattleStats?.encounteredCardIds.some(id => !run.encounteredCardIds.includes(id))) return false;
  if (run.lastBattleStats?.playerHp === 0 && !(run.status === 'defeat' && battleNode)) return false;
  if ((run.status === 'reward' || run.status === 'victory' || run.status === 'map' && battleNode)) {
    const quizHpBonus = rv >= 2 ? 0 : (run.lastQuizRerollConverted ? 5 : run.lastBattleQuizCorrect ? 3 : 0);
    const battleHeal = run.challengeMode === 'zero_downtime' ? 0 : getAscensionRules(run.ascensionLevel ?? 0, rv).battleHeal;
    if (!run.lastBattleStats || run.lastBattleStats.playerHp === 0 ||
      run.playerHp !== Math.min(run.playerMaxHp, run.lastBattleStats.playerHp + battleHeal + quizHpBonus)) return false;
  }
  if (run.status === 'defeat' && battleNode && run.lastBattleStats?.playerHp !== 0) return false;
  const claimedRelicCount = completedPath.filter(item => item.layer === 1 || item.type === 'elite').length;
  const pendingRelic = run.status === 'reward' && expectsRelic(run) ? 1 : 0;
  if (run.relicIds.filter(id => !RELICS_BY_ID[id].starterClass).length < claimedRelicCount - pendingRelic) return false;
  if (run.status === 'defeat' && node.type === 'event' && !getEventDef(node.eventId!, rv).options.some(option =>
    option.effects.some(effect => effect.type === 'lose_hp'))) return false;
  if (run.status !== 'reward') return run.rewardOffer === undefined;
  return validReward(run);
}
function validReward(run: RunState): boolean {
  const rv = getRulesVersion(run);
  const offer: unknown = run.rewardOffer;
  if (!isRecord(offer) || !keys(offer, ['cardPacks', 'draftMode', 'seenCardIds', 'relicIds', 'cardPicked', 'relicPicked', 'rerollsRemaining', 'rerollCount', 'paidRerollUsed', 'chosenPackIndex', 'cardSkipped', 'quizAnswered', 'quizCorrect', 'generation']) ||
    (offer.generation !== undefined && (offer.generation !== 'legacy-v3' || run.map.layoutVersion !== 3)) ||
    !integer(offer.rerollsRemaining ?? 1, 0, 2) || !integer(offer.rerollCount ?? 0, 0, 2) ||
    (offer.quizAnswered !== undefined && offer.quizAnswered !== true) ||
    (offer.quizAnswered ? typeof offer.quizCorrect !== 'boolean' || offer.quizCorrect !== run.lastBattleQuizCorrect : offer.quizCorrect !== undefined || run.lastBattleQuizCorrect !== undefined) ||
    typeof offer.cardPicked !== 'boolean' || typeof offer.relicPicked !== 'boolean' || offer.cardPicked && offer.relicPicked ||
    !idList(offer.relicIds, Object.keys(RELICS_BY_ID), 3) || !unique(offer.relicIds) || !Array.isArray(offer.cardPacks) || offer.cardPacks.length !== 3) return false;
  if (rv < 2) {
    if (offer.paidRerollUsed !== undefined || offer.chosenPackIndex !== undefined || offer.cardSkipped !== undefined) return false;
    if (Number(offer.rerollsRemaining ?? 1) + Number(offer.rerollCount ?? 0) !== 1 + (offer.quizCorrect && !run.lastQuizRerollConverted ? 1 : 0) ||
      run.lastQuizRerollConverted && !offer.cardPicked) return false;
  } else {
    const rc = Number(offer.rerollCount ?? 0);
    const rr = Number(offer.rerollsRemaining ?? 1);
    if (rc === 0 && (rr !== 1 || offer.paidRerollUsed !== undefined)) return false;
    if (rc === 1 && (rr !== 0 || offer.paidRerollUsed !== undefined)) return false;
    if (rc === 2 && (rr !== 0 || offer.paidRerollUsed !== true)) return false;
    if (!offer.cardPicked && (offer.chosenPackIndex !== undefined || offer.cardSkipped !== undefined)) return false;
    if (offer.cardPicked) {
      const skipped = offer.cardSkipped === true;
      const pickedIdx = offer.chosenPackIndex !== undefined;
      if (skipped === pickedIdx) return false;
      if (pickedIdx && !integer(offer.chosenPackIndex, 0, 2)) return false;
      if (!skipped && offer.cardSkipped !== undefined) return false;
    }
  }
  const acquired = offer.relicIds.filter(id => run.relicIds.includes(id));
  if (acquired.length !== (expectsRelic(run) && offer.relicPicked ? 1 : 0)) return false;
  if (!Array.from(offer.cardPacks).every((pack: unknown) => isRecord(pack) && keys(pack, ['archetype', 'cardIds', 'slotKind']) &&
    idList(pack.cardIds, COLLECTIBLE_CARD_IDS, offer.generation === 'legacy-v3' && !offer.rerollCount ? 3 : 2))) return false;
  const actual = run.rewardOffer!;
  const source = { ...run, relicIds: run.relicIds.filter(id => !acquired.includes(id)) };
  let decks: RunState['deck'][];
  if (rv >= 2) {
    if (actual.cardPicked && actual.chosenPackIndex !== undefined) {
      const chosen = actual.cardPacks[actual.chosenPackIndex];
      const count = chosen.cardIds.length;
      const tail = run.deck.slice(-count);
      if (run.deck.length <= count || !tail.every((c, i) => !c.upgraded && !c.labMod && c.uid === `card_${run.nextCardUid - count + i}` && c.defId === chosen.cardIds[i])) {
        return false;
      }
      decks = [run.deck.slice(0, -count)];
    } else {
      decks = [run.deck];
    }
  } else {
    // 旧规则先领牌再领遗物时，牌组末尾已追加所选牌；沿用原末尾推断逻辑。
    decks = [run.deck];
    if (actual.cardPicked && actual.draftMode) {
      const count = currentNode(run).type === 'elite' ? 2 : 1;
      const tail = run.deck.slice(-count);
      if (run.deck.length > count && actual.cardPacks.some(pack => pack.cardIds.length === count &&
        tail.every((c, i) => !c.upgraded && c.uid === `card_${run.nextCardUid - count + i}` && c.defId === pack.cardIds[i]))) {
        decks.push(run.deck.slice(0, -count));
      }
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
