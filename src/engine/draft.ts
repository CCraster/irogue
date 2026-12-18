import { CAMPAIGNS_BY_ID } from './campaigns';
import { CARDS_BY_ID, COLLECTIBLE_CARD_IDS, getEffectiveCardDef } from './cards';
import { CLASS_BRANCHES, computeManaCurve6, draftBranch, type DraftSlotKind } from './draftHints';
import { createSeededRng, shuffle } from './random';
import { CORE_RELIC_IDS, NORMAL_RELIC_IDS, RELICS_BY_ID } from './relics';
import { getRulesVersion } from './rules';
import type { CardDef, HeroClassId, RewardArchetype, RewardOffer, RulesVersion, RunState } from './types';

const CLASS_ARCHETYPE: Readonly<Record<HeroClassId, RewardArchetype>> = {
  concurrency: 'swarm',
  resilience: 'defense',
  ops: 'control',
};

const SLOTS: readonly DraftSlotKind[] = ['class_core', 'curve_fill', 'pivot_tech'];

const ALL_REWARD_POOL: readonly string[] = COLLECTIBLE_CARD_IDS
  .filter(id => CARDS_BY_ID[id].archetype !== 'starter')
  .sort();

function costBand(cost: number): 0 | 1 | 2 {
  return cost <= 1 ? 0 : cost <= 3 ? 1 : 2;
}

function drawsCards(card: CardDef): boolean {
  return [...(card.onPlayEffects ?? []), ...(card.onDeathEffects ?? [])].some(
    e => e.type === 'draw' || e.type === 'combo_draw' || e.type === 'on_kill_draw' || ('draw' in e && !!e.draw),
  );
}

function ownedCopyWeight(copies: number): number {
  if (copies <= 0) return 100;
  if (copies === 1) return 45;
  if (copies === 2) return 16;
  return 5;
}

/** 整数倍率相乘后按上限 300（3.0x）封顶，全部整数运算避免跨平台浮点差异。 */
function combineExtraMultipliers(multipliers: readonly number[]): number {
  let acc = 100;
  for (const m of multipliers) {
    acc = Math.floor((acc * m + 50) / 100);
  }
  return Math.min(300, Math.max(100, acc));
}

function cardSynergizesWithRelics(card: CardDef, relicIds: readonly string[]): boolean {
  const effects = card.onPlayEffects ?? [];
  const death = card.onDeathEffects ?? [];
  for (const rid of relicIds) {
    if (rid === 'relic_spell_discount' || rid === 'relic_spell_damage_plus_1' || rid === 'relic_script_macro_engine' || rid === 'relic_event_sourcing') {
      if (card.type === 'spell') return true;
    }
    if (rid === 'relic_rush_atk_plus_1' || rid === 'relic_swarm_elastic_core') {
      if (card.keywords.includes('rush') || effects.some(e => e.type === 'summon')) return true;
    }
    if (rid === 'relic_taunt_hp_plus_2') {
      if (card.keywords.includes('taunt')) return true;
    }
    if (rid === 'relic_reclaim_capacitor' || rid === 'relic_death_heal' || rid === 'relic_gc_collector') {
      if (death.length > 0 || effects.some(e => e.type === 'sacrifice_ally' || e.type === 'reaper_entry_burst')) return true;
    }
    if (rid === 'relic_shield_prism_array' || rid === 'relic_class_resilience') {
      if (card.keywords.includes('shield') || effects.some(e => e.type === 'give_shield' || e.type === 'give_shield_all_allies' || e.type === 'cas_verify')) return true;
    }
    if (rid === 'relic_armor_forge_coil') {
      if (effects.some(e => e.type === 'gain_armor' || e.type === 'gain_armor_per_shield' || e.type === 'damage_equal_armor' || e.type === 'tcc_transaction')) return true;
    }
    if (rid === 'relic_cryo_resonance_lens' || rid === 'relic_class_ops' || rid === 'relic_hot_cold_migration') {
      if (card.keywords.includes('freeze') || effects.some(e => e.type === 'freeze_unit' || e.type === 'freeze_all_enemies' || e.type === 'cryo_shatter_all' || (e.type === 'damage' && e.doubleIfFrozen))) return true;
    }
    if (rid === 'relic_occ_amplifier') {
      if (effects.some(e => e.type === 'buff_unit' || e.type === 'buff_all_allies' || e.type === 'cas_verify')) return true;
    }
    if (rid === 'relic_active_active_cluster') {
      if (card.type === 'unit' && card.cost >= 3) return true;
    }
    if (rid === 'relic_overload_immune' || rid === 'relic_overload_scheduler') {
      if (card.overload || card.cost >= 4) return true;
    }
  }
  return false;
}

function weightedPick(candidates: readonly string[], weightOf: (id: string) => number, rng: () => number): string {
  const entries = candidates.map(id => ({ id, weight: Math.max(1, Math.trunc(weightOf(id))) }));
  let total = 0;
  for (const e of entries) total += e.weight;
  let roll = Math.floor(rng() * total);
  for (const e of entries) {
    if (roll < e.weight) return e.id;
    roll -= e.weight;
  }
  return entries[entries.length - 1].id;
}

export function getDraftMaxBaseCost(layer: number, isElite: boolean): number {
  if (isElite || layer >= 7) return 7;
  if (layer >= 4) return 5;
  return 3;
}

interface DeckDraftAnalysis {
  classArchetype: RewardArchetype;
  primaryBranch: string;
  alternateBranch: string;
  mostDeficientBand: 0 | 1 | 2;
  needsUnits: boolean;
  needsDraw: boolean;
  copies: Map<string, number>;
}

function analyzeDeckForDraft(run: RunState, rv: RulesVersion): DeckDraftAnalysis {
  const classId = run.classId ?? 'concurrency';
  const classArchetype = CLASS_ARCHETYPE[classId];
  const [b1, b2] = CLASS_BRANCHES[classId];
  const { bins, unitCount } = computeManaCurve6(run.deck, rv);
  const deckLen = Math.max(1, run.deck.length);
  // 参考曲线：低费 25%、中费 50%、高费 25%（整数百分比计算，避免浮点偏差）。
  const bandCounts = [0, 0, 0];
  for (const bin of bins) bandCounts[costBand(bin.costKey)] += bin.count;
  const bandGaps = [
    deckLen * 25 - bandCounts[0] * 100,
    deckLen * 50 - bandCounts[1] * 100,
    deckLen * 25 - bandCounts[2] * 100,
  ];
  let mostDeficientBand: 0 | 1 | 2 = 1;
  if (bandGaps[0] >= bandGaps[1] && bandGaps[0] >= bandGaps[2]) mostDeficientBand = 0;
  else if (bandGaps[2] > bandGaps[1] && bandGaps[2] > bandGaps[0]) mostDeficientBand = 2;

  let b1Count = 0, b2Count = 0, drawCount = 0;
  const copies = new Map<string, number>();
  for (const entry of run.deck) {
    copies.set(entry.defId, (copies.get(entry.defId) ?? 0) + 1);
    const def = getEffectiveCardDef(entry.defId, entry.upgraded, rv, entry.labMod);
    const br = draftBranch(def);
    if (br === b1) b1Count++;
    else if (br === b2) b2Count++;
    if (drawsCards(def)) drawCount++;
  }
  return {
    classArchetype,
    primaryBranch: b1Count >= b2Count ? b1 : b2,
    alternateBranch: b1Count >= b2Count ? b2 : b1,
    mostDeficientBand,
    needsUnits: unitCount * 2 < deckLen,
    needsDraw: drawCount * 20 < deckLen * 3,
    copies,
  };
}

function partnerMatchesHead(headDef: CardDef, candidateDef: CardDef): boolean {
  const hb = draftBranch(headDef);
  const cb = draftBranch(candidateDef);
  if (hb && cb && hb === cb) return true;
  if (headDef.archetype === candidateDef.archetype) return true;
  if ((headDef.archetype === 'data' || candidateDef.archetype === 'data') && (hb === cb || headDef.fsmEngine || candidateDef.fsmEngine)) {
    return true;
  }
  return false;
}

/**
 * 规则版本 2+ 独立生成遗物奖励：
 * - 第 1 层仅普通遗物；
 * - 首次精英保底至少 1 件契合当前职业/构筑的核心插件；
 * - 第二次精英允许从全部未持有核心插件中抽取。
 */
export function createV2RelicOffer(run: RunState, relicRng: () => number): string[] {
  const node = run.map.nodes.find(n => n.id === run.currentNodeId);
  if (!node) return [];
  const isLayer1 = node.layer === 1;
  const isElite = node.type === 'elite';
  if (!isLayer1 && !isElite) return [];

  const owned = new Set(run.relicIds);
  const campaignPool = new Set(CAMPAIGNS_BY_ID[run.campaignId].relicPoolIds);
  const unownedNormal = NORMAL_RELIC_IDS.filter(id => !owned.has(id));
  const preferredNormal = unownedNormal.filter(id => campaignPool.has(id));
  const fallbackNormal = unownedNormal.filter(id => !campaignPool.has(id));
  const normalDeck = [...shuffle(preferredNormal, relicRng), ...shuffle(fallbackNormal, relicRng)];

  if (isLayer1) {
    return normalDeck.slice(0, 3);
  }

  // 统计此前已击败的精英数量，区分首次精英与第二次精英。
  const priorElites = run.visitedNodeIds
    .slice(0, -1)
    .filter(id => run.map.nodes.find(n => n.id === id)?.type === 'elite').length;
  const classId = run.classId ?? 'concurrency';
  const unownedCore = CORE_RELIC_IDS.filter(id => !owned.has(id));
  const classCore = shuffle(unownedCore.filter(id => RELICS_BY_ID[id].classAffinity === classId), relicRng);
  const otherCore = shuffle(unownedCore.filter(id => RELICS_BY_ID[id].classAffinity !== classId), relicRng);

  const picked: string[] = [];
  if (priorElites === 0) {
    // 第一次精英：保底至少 1 件契合当前职业的核心插件（若已全持有则回退其他核心插件）。
    const guaranteed = classCore[0] ?? otherCore[0];
    if (guaranteed) picked.push(guaranteed);
  } else {
    // 第二次精英：从全部未持有核心插件池抽取最多 2 件。
    const allCore = shuffle(unownedCore, relicRng);
    for (const id of allCore.slice(0, 2)) picked.push(id);
  }
  for (const id of normalDeck) {
    if (picked.length >= 3) break;
    if (!picked.includes(id)) picked.push(id);
  }
  for (const id of [...classCore, ...otherCore]) {
    if (picked.length >= 3) break;
    if (!picked.includes(id)) picked.push(id);
  }
  return picked;
}

/** 规则版本 2+ 整数权重奖励抽样，稳定卡牌 ID 顺序累计，保证去重、重随可复现与零浮点漂移。 */
export function createV2RewardOffer(run: RunState, rerollCount = 0): RewardOffer {
  const rv = getRulesVersion(run);
  const node = run.map.nodes.find(n => n.id === run.currentNodeId);
  if (!node) throw new Error('No current node for reward');
  const isElite = node.type === 'elite';
  const maxCost = getDraftMaxBaseCost(node.layer, isElite);
  const rng = createSeededRng(run.seed ^ (node.layer * 104729) ^ (rerollCount * 7919) ^ 0x563244);
  const relicRng = createSeededRng(run.seed ^ (node.layer * 104729) ^ 0x52454c);

  const prior = rerollCount > 0 ? createV2RewardOffer(run, rerollCount - 1) : undefined;
  const previousSeen = new Set(prior?.seenCardIds ?? []);
  const analysis = analyzeDeckForDraft(run, rv);
  const isAbyss = run.campaignId === 'campaign_abyss';
  const themePool = new Set(CAMPAIGNS_BY_ID[run.campaignId].cardPoolIds);
  const rewardRelicSet = new Set(run.rewardOffer?.relicIds ?? []);
  const preRewardRelics = run.relicIds.filter(id => !rewardRelicSet.has(id));

  const eligiblePool = ALL_REWARD_POOL.filter(id => getEffectiveCardDef(id, false, rv).cost <= maxCost);
  const usedInOffer = new Set<string>();
  const cardPacks: RewardOffer['cardPacks'] = [];

  const weightFor = (id: string, slotKind: DraftSlotKind, ignoreCampaign = false): number => {
    const card = getEffectiveCardDef(id, false, rv);
    const campaignW = ignoreCampaign || isAbyss ? 100 : themePool.has(id) ? 150 : 100;
    const copyW = ownedCopyWeight(analysis.copies.get(id) ?? 0);
    const branch = draftBranch(card);
    const extra: number[] = [];

    if (slotKind === 'class_core') {
      if (branch === analysis.primaryBranch) extra.push(125);
    } else if (slotKind === 'curve_fill') {
      if (costBand(card.cost) === analysis.mostDeficientBand) extra.push(200);
      if (analysis.needsUnits && card.type === 'unit') extra.push(150);
      if (analysis.needsDraw && drawsCards(card)) extra.push(150);
    } else {
      if (cardSynergizesWithRelics(card, preRewardRelics)) extra.push(175);
      if (branch === analysis.alternateBranch || (branch !== undefined && branch !== analysis.primaryBranch)) {
        extra.push(150);
      }
    }

    const slotW = combineExtraMultipliers(extra);
    // 三项整数百分比相乘后除以 10000，确保权重 >= 1。
    return Math.max(1, Math.floor((campaignW * copyW * slotW + 5000) / 10000));
  };

  const selectCandidatesForSlot = (slotKind: DraftSlotKind): { list: string[]; ignoreCampaign: boolean } => {
    const baseFilter = (id: string) => {
      if (usedInOffer.has(id)) return false;
      const arch = CARDS_BY_ID[id].archetype;
      if (slotKind === 'class_core') return arch === analysis.classArchetype;
      if (slotKind === 'pivot_tech') return arch !== analysis.classArchetype;
      return true;
    };
    // 放宽回退顺序：槽位职业限制 -> 战役倾向 -> 复用此前轮次出现过的牌（单次展示仍严格零重复）。
    const tier0 = eligiblePool.filter(id => baseFilter(id) && !previousSeen.has(id));
    if (tier0.length > 0) return { list: tier0, ignoreCampaign: false };
    const tier1 = eligiblePool.filter(id => !usedInOffer.has(id) && !previousSeen.has(id));
    if (tier1.length > 0) return { list: tier1, ignoreCampaign: false };
    const tier2 = eligiblePool.filter(id => baseFilter(id));
    if (tier2.length > 0) return { list: tier2, ignoreCampaign: true };
    const tier3 = eligiblePool.filter(id => !usedInOffer.has(id));
    return { list: tier3, ignoreCampaign: true };
  };

  for (const slotKind of SLOTS) {
    const { list, ignoreCampaign } = selectCandidatesForSlot(slotKind);
    const headId = weightedPick(list, id => weightFor(id, slotKind, ignoreCampaign), rng);
    usedInOffer.add(headId);
    const cardIds = [headId];

    if (isElite) {
      const headDef = getEffectiveCardDef(headId, false, rv);
      const partnerTier0 = eligiblePool.filter(
        id => !usedInOffer.has(id) && !previousSeen.has(id) && partnerMatchesHead(headDef, getEffectiveCardDef(id, false, rv)),
      );
      const partnerTier1 = eligiblePool.filter(
        id => !usedInOffer.has(id) && partnerMatchesHead(headDef, getEffectiveCardDef(id, false, rv)),
      );
      const partnerTier2 = eligiblePool.filter(id => !usedInOffer.has(id) && !previousSeen.has(id));
      const partnerTier3 = eligiblePool.filter(id => !usedInOffer.has(id));
      const partnerPool = partnerTier0.length ? partnerTier0 : partnerTier1.length ? partnerTier1 : partnerTier2.length ? partnerTier2 : partnerTier3;
      const partnerId = weightedPick(partnerPool, id => weightFor(id, slotKind, !partnerTier0.length), rng);
      usedInOffer.add(partnerId);
      cardIds.push(partnerId);
    }

    cardPacks.push({
      slotKind,
      cardIds,
      archetype: CARDS_BY_ID[headId].archetype as RewardArchetype,
    });
  }

  const relicIds = prior ? prior.relicIds : createV2RelicOffer(run, relicRng);
  const seenCardIds = [...new Set([...previousSeen, ...usedInOffer])];
  return {
    cardPacks,
    draftMode: isElite ? 'synergy_pack' : 'single',
    seenCardIds,
    relicIds,
    cardPicked: false,
    relicPicked: relicIds.length === 0,
    rerollsRemaining: rerollCount === 0 ? 1 : 0,
    rerollCount,
  };
}
