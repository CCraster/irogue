import { getEffectiveCardDef, getUpgradeSummary, type CardEffect, type Keyword } from '../engine';
import type { ThemePack } from './types';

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

/** 从引擎的实际升级结果生成文案，所有卡面和详情共享同一份展示数据。 */
export function formatCard(theme: ThemePack, defId: string, upgraded = false) {
  const card = theme.cards[defId], def = getEffectiveCardDef(defId, upgraded);
  const cleanRules = card?.rulesText ? stripCardStatsPrefix(card.rulesText) : '';
  if (!upgraded) return { ...card, ...(card?.rulesText ? { rulesText: cleanRules } : {}), upgradeSummary: '' };
  const { before, after, costDelta, attackDelta, healthDelta } = getUpgradeSummary(defId);
  const changes: string[] = [];
  if (costDelta) changes.push(`算力 ${costDelta}`);
  if (def.type === 'unit') changes.push(`攻击 +${attackDelta}`, `生命 +${healthDelta}`);
  else for (const [i, effect] of (after.onPlayEffects ?? []).entries()) {
    const base = before.onPlayEffects![i];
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
  const upgradeSummary = changes.join(' · ');
  if (def.type === 'unit') return { ...card, upgradeSummary, rulesText: cleanRules };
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
      case 'freeze_all_enemies': return '冻结全体敌方至其下个回合结束';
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
  return { ...card, upgradeSummary, shortEffect, rulesText: `${joinedEffects}。` };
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
