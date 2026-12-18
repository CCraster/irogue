import { getEffectiveCardDef } from './cards';
import type { CardDef, DeckCardEntry, HeroClassId, RulesVersion } from './types';

export type DraftSlotKind = 'class_core' | 'curve_fill' | 'pivot_tech';
export const DRAFT_SLOT_LABELS: Record<DraftSlotKind, string> = {
  class_core: '职业核心', curve_fill: '曲线补强', pivot_tech: '跨轴变阵',
};

export interface DraftOptionInsight {
  slotLabel: string;
  synergyTag: string;
  avgCostBefore: number;
  avgCostAfter: number;
  /** 以候选牌 ID 查询已拥有的份数，普通版与升级版合计。 */
  ownedCounts: Record<string, number>;
}

export function computeManaCurve6(deck: readonly { defId: string; upgraded?: boolean; labMod?: DeckCardEntry['labMod'] }[], rulesVersion: RulesVersion = 0) {
  const bins = ['0', '1', '2', '3', '4', '5+'].map((label, costKey) => ({ label, costKey, count: 0 }));
  let cost = 0, unitCount = 0;
  for (const entry of deck) {
    const def = getEffectiveCardDef(entry.defId, entry.upgraded, rulesVersion, entry.labMod);
    bins[Math.min(5, def.cost)].count++;
    cost += def.cost;
    if (def.type === 'unit') unitCount++;
  }
  return { bins, avgCost: deck.length ? cost / deck.length : 0, unitCount, spellCount: deck.length - unitCount };
}

export const CLASS_BRANCHES = {
  concurrency: ['铺场扩容', '回收联动'],
  resilience: ['破盾反击', '叠甲重炮'],
  ops: ['冰冻碎甲', '脚本连招'],
} as const;
export type ArchetypeBranchName = (typeof CLASS_BRANCHES)[HeroClassId][number];
type Branch = ArchetypeBranchName;

/** 核心牌与提供触发条件的牌共用分类，供推荐、流派标识和战后统计共用单一事实源。 */
export function draftBranch(card: CardDef): Branch | undefined {
  const effects = card.onPlayEffects ?? [];
  if (card.passiveTrigger === 'on_ally_shield_break' || effects.some(e => e.type === 'if_shield_broken_this_turn')) return '破盾反击';
  if (card.passiveTrigger === 'on_enemy_frozen' || effects.some(e => e.type === 'cryo_shatter_all')) return '冰冻碎甲';
  if (effects.some(e => e.type === 'damage_equal_armor')) return '叠甲重炮';
  if (effects.some(e => e.type === 'discount_spells_this_turn' || e.type === 'spell_chain_random_hits')) return '脚本连招';
  if (effects.some(e => e.type === 'sacrifice_ally' || e.type === 'reaper_entry_burst') || card.onDeathEffects?.length) return '回收联动';
  if (effects.some(e => e.type === 'freeze_unit' || e.type === 'freeze_all_enemies' || e.type === 'damage' && e.doubleIfFrozen)) return '冰冻碎甲';
  if (effects.some(e => e.type === 'gain_armor' || e.type === 'gain_armor_per_shield')) return '叠甲重炮';
  if (card.fsmEngine || card.keywords.includes('shield') || card.shieldIfSolo || effects.some(e => e.type === 'give_shield' || e.type === 'give_shield_all_allies' || e.type === 'cas_verify')) return '破盾反击';
  if (card.archetype === 'swarm' || card.aura || effects.some(e => e.type === 'summon' || e.type === 'buff_all_allies' || e.type === 'tcc_transaction')) return '铺场扩容';
  if (card.type === 'spell' && card.cost <= 2) return '脚本连招';
}

export const getPrimaryBranchForCard = draftBranch;

export function analyzeDraftOption(deck: readonly DeckCardEntry[], optionCardIds: readonly string[], slotKind?: DraftSlotKind, rulesVersion: RulesVersion = 0): DraftOptionInsight {
  const { avgCost: avgCostBefore } = computeManaCurve6(deck, rulesVersion);
  const options = optionCardIds.map(id => getEffectiveCardDef(id, false, rulesVersion));
  const ownedCounts = Object.fromEntries(optionCardIds.map(id => [id, deck.filter(c => c.defId === id).length]));
  const branches = deck.map(c => draftBranch(getEffectiveCardDef(c.defId, c.upgraded, rulesVersion, c.labMod)));
  const tags = options.map(card => card.archetype === 'data' ? '数据协同' : draftBranch(card));
  const synergy = tags.filter(tag => tag !== undefined).sort((a, b) =>
    branches.filter(tag => tag === b).length - branches.filter(tag => tag === a).length)[0];
  const cost = options.reduce((total, card) => total + card.cost, 0);
  const mean = cost / (options.length || 1);
  return {
    slotLabel: slotKind ? DRAFT_SLOT_LABELS[slotKind] : '卡牌奖励',
    synergyTag: synergy ?? (mean < 2 ? '低费补强' : mean < 4 ? '中段节奏' : '终结核心'),
    avgCostBefore, avgCostAfter: (avgCostBefore * deck.length + cost) / (deck.length + options.length || 1), ownedCounts,
  };
}
