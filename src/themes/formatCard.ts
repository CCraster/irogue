import { getEffectiveCardDef, getUpgradeSummary, LOADOUTS_BY_ID, type CardEffect, type CardLabMod, type Keyword, type LoadoutId, type RulesVersion, type UpgradeMechanismChange } from '../engine';
import type { HeroClassId } from '../engine/types';
import type { EventPresentation, HeroClassPresentation, RelicPresentation, ThemePack } from './types';

export type CardTriggerKind = 'play' | 'death' | 'combo' | 'overload' | 'passive';

export interface CardEffectClause {
  /** 触发时机徽标（入场、宕机、连击、过载、在场、触发），用于独立底色药丸展示。 */
  trigger?: string;
  triggerKind?: CardTriggerKind;
  body: string;
  /** 边界约束或兜底说明（如「没有其他友方节点时仅获得护甲」），次级弱化展示。 */
  note?: string;
}

export interface ParsedCardRules {
  keywords: Keyword[];
  clauses: CardEffectClause[];
}

const KEYWORD_BY_LABEL: Record<string, Keyword> = {
  嘲讽: 'taunt',
  护盾: 'shield',
  突袭: 'rush',
};

// 只有固有常驻特性（嘲讽/护盾/突袭）置顶为顶部徽章；入场/宕机/过载/冻结由下方条款徽标与高亮承接，避免重复。
const INTRINSIC_KEYWORDS = new Set<Keyword>(['taunt', 'shield', 'rush']);

const NOTE_BOUNDARY_RE = /^(?:没有|其?手牌已?满|召唤受空位|上限保持不变|最低)/;

function splitBodyAndNote(text: string): { body: string; note?: string } {
  const semi = text.indexOf('；');
  if (semi > 0) {
    const tail = text.slice(semi + 1).trim();
    if (NOTE_BOUNDARY_RE.test(tail)) {
      const head = text.slice(0, semi).trim();
      return { body: head.endsWith('。') ? head : `${head}。`, note: tail };
    }
  }
  return { body: text };
}

/** 剥离规则正文开头重复的算力与攻血前缀，让玩家第一眼聚焦特效本身。 */
export function stripCardStatsPrefix(rulesText: string): string {
  return rulesText
    .replace(/^\d+\s*算力(?:[，,]\s*\d+\s*(?:攻击\s*\/\s*\d+\s*生命|\/\s*\d+))?[。.]\s*/, '')
    .replace(/^\d+\s*攻击\s*\/\s*\d+\s*生命[。.]\s*/, '')
    .trim();
}

/** 将卡牌规则拆解为「置顶关键词 + 触发徽标条款 + 边界补充」，实现半秒扫读特效重点。 */
export function parseCardRules(rulesText: string, defKeywords: readonly Keyword[] = []): ParsedCardRules {
  const keywords = defKeywords.filter(k => INTRINSIC_KEYWORDS.has(k));
  let rest = stripCardStatsPrefix(rulesText);
  // 引擎已声明的固有关键词（嘲讽/护盾/突袭）用顶部彩色徽章单独置顶，正文剥离重复前置项。
  while (rest) {
    const match = rest.match(/^(嘲讽|护盾|突袭)(?:[：:][^。]+)?[。.]\s*/);
    if (!match) break;
    const kw = KEYWORD_BY_LABEL[match[1]];
    if (!kw || !keywords.includes(kw)) break;
    rest = rest.slice(match[0].length).trim();
  }
  if (!rest) return { keywords, clauses: [] };
  const rawClauses = rest
    .split(/(?<=[。；])\s*(?=(?:入场(?:时)?|宕机|连击|过载\s*\d+|在场时|每当))/)
    .map(part => part.trim())
    .filter(Boolean);
  const clauses: CardEffectClause[] = rawClauses.map(segment => {
    const colon = segment.match(/^(入场|宕机|连击|过载\s*\d+)[：:]\s*(.+)$/);
    if (colon) {
      const label = colon[1];
      const triggerKind: CardTriggerKind = label === '入场' ? 'play'
        : label === '宕机' ? 'death'
        : label === '连击' ? 'combo' : 'overload';
      return { trigger: label, triggerKind, ...splitBodyAndNote(colon[2]) };
    }
    const onPlayTiming = segment.match(/^入场时[，,]?\s*(.+)$/);
    if (onPlayTiming) return { trigger: '入场', triggerKind: 'play', ...splitBodyAndNote(onPlayTiming[1]) };
    const auraTiming = segment.match(/^在场时[，,]?\s*(.+)$/);
    if (auraTiming) return { trigger: '在场', triggerKind: 'passive', ...splitBodyAndNote(auraTiming[1]) };
    if (/^每当/.test(segment)) return { trigger: '触发', triggerKind: 'passive', ...splitBodyAndNote(segment) };
    return splitBodyAndNote(segment);
  });
  return { keywords, clauses };
}

/** 格式化单条实验室永久改造徽标，用于牌库、营地、市场、实验室与对局详情统一展示。 */
export function formatLabModLabel(labMod?: CardLabMod): string {
  if (!labMod) return '';
  if (labMod.kind === 'cost_minus_1') return '极限优化 费用 -1';
  return labMod.keyword === 'rush' ? '实验注入 突袭' : '实验注入 嘲讽';
}

/** 格式化单条结构化机制升级变化，供锻造预览、详情弹窗与对比展示复用。 */
export function formatUpgradeMechanismChange(change: UpgradeMechanismChange): string {
  switch (change.kind) {
    case 'on_death_load_delta': return `宕机额外降低 ${Math.abs(change.delta)} 点负载`;
    case 'on_death_summon_count': return `宕机召唤数由 ${change.before} 提高至 ${change.after}`;
    case 'ally_threshold_reduced': return `友方触发门槛由 ${change.before} 名降至 ${change.after} 名`;
    case 'entry_shield_on_deaths': return `本回合阵亡至少 ${change.minDeaths} 个友方时入场获得护盾`;
    case 'first_shield_break_load_delta': return `己方回合首次破盾反击额外降低 ${Math.abs(change.delta)} 点负载`;
    case 'high_load_taunt_hp': return `入场抽牌后若处于高负载，获得嘲讽与 +${change.healthBonus} 生命`;
    case 'armor_half_aoe_ceil': return `护甲转群伤改为向上取整且保底由 ${change.minBefore} 提至 ${change.minAfter}`;
    case 'on_play_freeze_highest': return '新增入场：冻结攻击最高的未冻结敌方节点';
    case 'chain_max_hits': return `连锁命中上限由 ${change.before} 次提高至 ${change.after} 次`;
    case 'armor_gain_and_kill_load': return `护甲 +${change.armorAfter - change.armorBefore} · 击杀目标降低 ${Math.abs(change.killLoadDelta)} 点负载`;
    case 'frozen_hit_load_reduction': return `每命中 1 个原冻结目标额外降载 ${change.perFrozen}（至多 ${change.maxReduction}）`;
    case 'idempotent_extra_load_delta': return `本次额外降低 ${Math.abs(change.delta)} 点负载`;
    case 'tcc_upgraded_values': return `已提交群伤由 ${change.aoeBefore} 提至 ${change.aoeAfter} · 友方攻击加成由 +${change.buffAtkBefore} 提至 +${change.buffAtkAfter}`;
    case 'cas_upgraded_values': return `未命中额外降载由 ${change.failLoadBefore} 提至 ${change.failLoadAfter} · 命中附加 +${change.successHpAfter} 生命`;
    case 'fsm_completed_armor': return `进入完结态时额外获得 ${change.armorGain} 点护甲`;
  }
}

/** 根据规则版本返回实际生效的插件展示文案，确保新旧存档规则说明一致。 */
export function getRelicPresentation(theme: ThemePack, relicId: string, rulesVersion: RulesVersion = 0): RelicPresentation {
  const base = theme.relics[relicId];
  if (!base || rulesVersion < 2 || !base.v2RulesText) return base;
  return { ...base, rulesText: base.v2RulesText };
}

/** 根据规则版本与开局配置返回实际生效的职业技能与定位说明。 */
export function getHeroClassPresentation(
  theme: ThemePack,
  classId: HeroClassId,
  rulesVersion: RulesVersion = 0,
  loadoutId?: LoadoutId,
): HeroClassPresentation {
  const base = theme.heroClasses[classId];
  if (!base || rulesVersion < 2) return base;
  const resolved = {
    ...base,
    ...(base.v2HeroPowerDesc ? { heroPowerDesc: base.v2HeroPowerDesc } : {}),
    ...(base.v2StrategyDescription ? { strategyDescription: base.v2StrategyDescription } : {}),
  };
  if (rulesVersion >= 3 && loadoutId && LOADOUTS_BY_ID[loadoutId]?.classId === classId && LOADOUTS_BY_ID[loadoutId].isAlternate) {
    const lo = LOADOUTS_BY_ID[loadoutId];
    return {
      ...resolved,
      starterRelicId: lo.starterRelicId,
      heroPowerName: lo.heroPowerName,
      heroPowerDesc: lo.heroPowerDesc,
    };
  }
  return resolved;
}

/** 根据规则版本返回实际生效的事件展示配置，确保旧存档与新规则文案各自准确。 */
export function getEventPresentation(theme: ThemePack, eventId: string, rulesVersion: RulesVersion = 0): EventPresentation {
  const base = theme.events[eventId];
  if (!base || rulesVersion < 2 || !base.v2) return base;
  return {
    ...base,
    title: base.v2.title ?? base.title,
    subtitle: base.v2.subtitle ?? base.subtitle,
    description: base.v2.description,
    diagnostic: base.v2.diagnostic ?? base.diagnostic,
    options: base.v2.options,
  };
}

/** 从引擎的实际升级结果与当前主题配置生成文案，所有卡面和详情共享同一份展示数据。 */
export function formatCard(theme: ThemePack, defId: string, upgraded = false, rulesVersion: RulesVersion = 0, labMod?: CardLabMod) {
  const card = theme.cards[defId], def = getEffectiveCardDef(defId, upgraded, rulesVersion, labMod);
  const labSuffix = labMod ? ` · ${formatLabModLabel(labMod)}` : '';
  if (rulesVersion >= 1 && card?.v1Copy) {
    const v1 = upgraded ? card.v1Copy.upgraded : card.v1Copy.base;
    return {
      ...card,
      rulesText: v1.rulesText,
      shortEffect: v1.shortEffect + labSuffix,
      upgradeSummary: v1.upgradeSummary ?? '',
      labModLabel: formatLabModLabel(labMod),
    };
  }
  if (rulesVersion >= 2 && upgraded && card?.v2UpgradeCopy) {
    const v2 = card.v2UpgradeCopy;
    const summary = getUpgradeSummary(defId, rulesVersion);
    const structuredSummary = summary.mechanismChanges.map(formatUpgradeMechanismChange).join(' · ');
    return {
      ...card,
      rulesText: v2.rulesText,
      shortEffect: v2.shortEffect + labSuffix,
      upgradeSummary: v2.upgradeSummary ?? structuredSummary,
      labModLabel: formatLabModLabel(labMod),
    };
  }
  const baseRules = rulesVersion >= 2 && card?.v2BaseCopy ? card.v2BaseCopy.rulesText : card?.rulesText;
  const baseShort = rulesVersion >= 2 && card?.v2BaseCopy ? card.v2BaseCopy.shortEffect : card?.shortEffect;
  const cleanRules = baseRules ? stripCardStatsPrefix(baseRules) : '';
  if (!upgraded) return { ...card, ...(baseRules ? { rulesText: cleanRules } : {}), ...(baseShort !== undefined ? { shortEffect: baseShort + labSuffix } : {}), upgradeSummary: '', labModLabel: formatLabModLabel(labMod) };
  const { before, after, costDelta, attackDelta, healthDelta, mechanismChanges } = getUpgradeSummary(defId, rulesVersion);
  const changes: string[] = [];
  if (costDelta) changes.push(`算力 ${costDelta}`);
  if (def.type === 'unit' && (attackDelta || healthDelta)) changes.push(`攻击 +${attackDelta}`, `生命 +${healthDelta}`);
  else for (const [i, effect] of (after.onPlayEffects ?? []).entries()) {
    const base = before.onPlayEffects?.[i];
    if (!base) continue;
    if ((effect.type === 'damage' || effect.type === 'damage_all_enemies') && (base.type === 'damage' || base.type === 'damage_all_enemies') && effect.amount !== base.amount)
      changes.push(`伤害 +${effect.amount - base.amount}`);
    if (effect.type === 'gain_armor' && base.type === 'gain_armor' && effect.amount !== base.amount) changes.push(`护甲 +${effect.amount - base.amount}`);
    if (effect.type === 'heal_hero' && base.type === 'heal_hero' && effect.amount !== base.amount) changes.push(`恢复 +${effect.amount - base.amount}`);
    if ((effect.type === 'buff_unit' || effect.type === 'buff_all_allies') && (base.type === 'buff_unit' || base.type === 'buff_all_allies') && (effect.attack !== base.attack || effect.health !== base.health))
      changes.push(`增益 +${effect.attack - base.attack}/+${effect.health - base.health}`);
    if (effect.type === 'damage_equal_armor' && base.type === 'damage_equal_armor' && effect.minDamage !== base.minDamage)
      changes.push(`最低伤害 +${effect.minDamage - base.minDamage}`);
    if (effect.type === 'cryo_shatter_all' && base.type === 'cryo_shatter_all' && effect.frozenDamage !== base.frozenDamage)
      changes.push(`碎冰伤害 +${effect.frozenDamage - base.frozenDamage}`);
    if (effect.type === 'if_shield_broken_this_turn' && base.type === 'if_shield_broken_this_turn' && effect.damageAllEnemies !== base.damageAllEnemies)
      changes.push(`破盾群伤 +${effect.damageAllEnemies - base.damageAllEnemies}`);
    if (effect.type === 'sacrifice_ally' && base.type === 'sacrifice_ally' && (effect.draw ?? 0) !== (base.draw ?? 0))
      changes.push(`抽牌 +${(effect.draw ?? 0) - (base.draw ?? 0)}`);
    if (effect.type === 'discount_spells_this_turn' && base.type === 'discount_spells_this_turn' && effect.amount !== base.amount)
      changes.push(`指令减费 +${effect.amount - base.amount}`);
    if (effect.type === 'discount_spells_this_turn' && base.type === 'discount_spells_this_turn' && (effect.drawIfSpellPlayed ?? 0) !== (base.drawIfSpellPlayed ?? 0))
      changes.push(`连招抽牌 +${(effect.drawIfSpellPlayed ?? 0) - (base.drawIfSpellPlayed ?? 0)}`);
  }
  for (const m of mechanismChanges) changes.push(formatUpgradeMechanismChange(m));
  const upgradeSummary = changes.join(' · ');
  if (def.type === 'unit') return { ...card, ...(baseShort !== undefined ? { shortEffect: baseShort + labSuffix } : {}), upgradeSummary, rulesText: cleanRules, labModLabel: formatLabModLabel(labMod) };
  const target = def.targetSpec === 'enemy_character' ? '敌方角色'
    : def.targetSpec === 'enemy_unit' ? '敌方节点' : def.targetSpec === 'ally_unit' ? '友方节点'
    : def.targetSpec === 'any_unit' ? '场上节点' : '目标';
  const describe = (effect: CardEffect): string => {
    switch (effect.type) {
      case 'damage': return `对${target}打 ${effect.amount}${effect.doubleIfFrozen ? '，已冻结节点受到双倍伤害' : ''}`;
      case 'combo_damage': return `连击：对${target}额外造成 ${effect.amount} 点伤害`;
      case 'combo_draw': return `连击：抽 ${effect.amount} 张牌`;
      case 'combo_gain_energy': return `连击：本回合获得 ${effect.amount} 算力`;
      case 'combo_buff_unit': return `连击：节点 +${effect.attack}/+${effect.health}`;
      case 'gain_armor': return `己方英雄获得 ${effect.amount} 点可用性护甲`;
      case 'gain_armor_per_shield': return `每个带护盾的友方节点提供 ${effect.amount} 点护甲，至少获得 2 点护甲`;
      case 'damage_random_enemy': return `对随机敌方角色造成 ${effect.amount} 点伤害`;
      case 'damage_all_enemies': return `敌方全场节点打 ${effect.amount}`;
      case 'heal_hero': return `己方英雄回 ${effect.amount}`;
      case 'draw': return `抽 ${effect.amount} 张牌`;
      case 'gain_energy': return `本回合获得 ${effect.amount} 算力（上限保持不变）`;
      case 'buff_unit': return `${target} +${effect.attack}/+${effect.health}`;
      case 'buff_all_allies': return `全体友方 +${effect.attack}/+${effect.health}`;
      case 'summon': {
        const token = getEffectiveCardDef(effect.defId);
        return `召唤 ${effect.count} 个 ${token.attack}/${token.health}${token.keywords.includes('rush') ? ' 突袭' : ''}节点`;
      }
      case 'give_shield': return '友方节点获得护盾';
      case 'give_shield_all_allies': return '全体友方获得护盾';
      case 'freeze_unit': return '冻结目标至其下个回合结束';
      case 'freeze_random_enemy': return '冻结一个随机敌方节点';
      case 'freeze_highest_enemy': return '冻结攻击最高的未冻结敌方节点';
      case 'freeze_all_enemies': return '冻结全体敌方至其下个回合结束';
      case 'change_load': return effect.delta < 0 ? `降低 ${Math.abs(effect.delta)} 点负载` : `增加 ${effect.delta} 点负载`;
      case 'high_load_taunt_hp': return `若处于高负载，获得嘲讽与 +${effect.healthBonus} 生命`;
      case 'destroy_unit': return '消灭一个敌方节点';
      case 'bounce_unit': return `${target}移回其拥有者手牌${effect.costModifier === 0 ? '' : '，基础费用 -1（最低 0）'}，手牌满则摧毁`;
      case 'on_kill_gain_energy': return `若消灭目标节点，本回合获得 ${effect.amount} 算力`;
      case 'on_kill_draw': return `若消灭目标节点，抽 ${effect.amount} 张牌`;
      case 'aura_ally_atk': return `其他友方 +${effect.amount} 攻击`;
      case 'sacrifice_ally': {
        const bonus: string[] = [];
        if (effect.draw) bonus.push(`抽 ${effect.draw} 张牌`);
        if (effect.gainEnergy) bonus.push(`获得 ${effect.gainEnergy} 算力`);
        return `安全下线${target}并立即触发其宕机效果${bonus.length ? `，${bonus.join('并')}` : ''}`;
      }
      case 'scale_self_by_allies': return `入场按其他友方数各获 +${effect.atkPerAlly}/+${effect.hpPerAlly}`;
      case 'if_allies_at_least': return `若友方在场节点不少于 ${effect.count} 个，抽 ${effect.draw ?? 0} 张牌并回复 ${effect.gainEnergy ?? 0} 算力`;
      case 'reaper_entry_burst': return `按本回合阵亡友方数使敌全体打 ${effect.aoePerDeath} 并自身 +${effect.selfBuffPerDeath}/+${effect.selfBuffPerDeath}`;
      case 'if_shield_broken_this_turn': return `若本回合已有友方护盾破碎，敌全体打 ${effect.damageAllEnemies}${effect.draw ? ` 并抽 ${effect.draw} 张牌` : ''}`;
      case 'damage_equal_armor': return effect.halfAoe ? `对敌全体造成护甲值一半伤害（至少 ${effect.minDamage} 点）` : `对${target}造成等同当前护甲值伤害（至少 ${effect.minDamage} 点）`;
      case 'cryo_shatter_all': return `已冻结敌方节点打 ${effect.frozenDamage} 并各回 ${effect.energyPerHit} 算力，其余陷入冻结`;
      case 'discount_spells_this_turn': return `本回合所有指令（含后抽）费用 -${effect.amount}（最低 0）${effect.drawIfSpellPlayed ? `，本回合此前已用指令则抽 ${effect.drawIfSpellPlayed} 张牌` : ''}`;
      case 'spell_chain_random_hits': return `按本回合已用指令数（${effect.minHits} 至 ${effect.maxHits} 次）随机打敌 ${effect.damagePerHit}`;
      case 'idempotent_mark': return `${effect.loadReduction ? `降低 ${effect.loadReduction} 点负载，` : ''}本回合手打同名牌时，只有第一次产生基础负载`;
      case 'tcc_transaction': return `建立待确认事务：回合末未满载全友方 +${effect.upgraded ? 2 : 1}/+1，满载改获 3 点护甲`;
      case 'cas_verify': return `若目标当前攻击等于卡面基础攻击则获得 +${effect.successAtk}${effect.successHp ? `/+${effect.successHp}` : ' 攻击'}和护盾，否则 +${effect.failAtk} 攻击并降载 ${effect.failLoadReduction}`;
    }
  };
  const effects = (def.onPlayEffects ?? []).map(describe);
  if (def.overload) effects.push(`过载 ${def.overload}：下回合锁定 ${def.overload} 算力`);
  // 牌面只写生效后的数值。单纯减费时沿用原摘要，完整规则与升级差异留在预览中。
  const shortEffect = costDelta && changes.length === 1
    ? card.shortEffect
    : effects.length === 1 && effects[0].length <= 10 ? effects[0] : [
        ...(def.onPlayEffects ?? []).map(effect => compactSpellEffect(effect) ?? describe(effect)),
        ...(def.overload ? [`过载${def.overload}`] : []),
      ].join(' · ');
  const joinedEffects = effects.reduce((acc, item, index) => {
    if (index === 0) return item;
    const isTrigger = /^(?:入场|宕机|连击|过载\s*\d+)/.test(item);
    return `${acc}${isTrigger ? '。' : '；'}${item}`;
  }, '');
  return { ...card, upgradeSummary, shortEffect: shortEffect + labSuffix, rulesText: `${joinedEffects}。`, labModLabel: formatLabModLabel(labMod) };
}

function compactSpellEffect(effect: CardEffect): string | undefined {
  switch (effect.type) {
    case 'damage': return `打${effect.amount}${effect.doubleIfFrozen ? ' 冰冻双倍' : ''}`;
    case 'damage_all_enemies': return `群伤${effect.amount}`;
    case 'freeze_unit': return '冻结';
    case 'freeze_all_enemies': return '全体冻结';
    case 'draw': return `抽${effect.amount}`;
    case 'combo_draw': return `连击抽${effect.amount}`;
    case 'on_kill_draw': return `击杀抽${effect.amount}`;
    case 'on_kill_gain_energy': return `击杀算力+${effect.amount}`;
    case 'give_shield': return '护盾';
    case 'give_shield_all_allies': return '全队护盾';
    case 'gain_armor': return `护甲${effect.amount}`;
    case 'gain_energy': return `算力+${effect.amount}`;
    case 'heal_hero': return `回血${effect.amount}`;
    case 'buff_unit': return `友方+${effect.attack}/+${effect.health}`;
    case 'buff_all_allies': return `全队+${effect.attack}/+${effect.health}`;
    case 'bounce_unit': return effect.costModifier === 0 ? '回手' : '回手减1费';
    case 'damage_equal_armor': return effect.halfAoe ? undefined : '按护甲打击';
    case 'summon': {
      const unit = getEffectiveCardDef(effect.defId);
      return `召${effect.count}个${unit.attack}/${unit.health}${unit.keywords.includes('rush') ? '突袭' : ''}`;
    }
    case 'if_allies_at_least': return `满${effect.count}${effect.draw ? `抽${effect.draw}` : ''}${effect.gainEnergy ? ` 算力+${effect.gainEnergy}` : ''}`;
    case 'if_shield_broken_this_turn': return `破盾群伤${effect.damageAllEnemies}${effect.draw ? `抽${effect.draw}` : ''}`;
    case 'discount_spells_this_turn': return `指令减${effect.amount}费${effect.drawIfSpellPlayed ? ` 连招抽${effect.drawIfSpellPlayed}` : ''}`;
  }
}
