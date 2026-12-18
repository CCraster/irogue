import { CARDS_BY_ID } from './cards';
import { getPrimaryBranchForCard, type ArchetypeBranchName } from './draftHints';
import { RELICS_BY_ID } from './relics';
import type { BattleLiveStats, BattleState, GameEvent, RelicContribution, RunState, RunStoryStats } from './types';

export function createInitialBattleLiveStats(initialLoad: number, playerHp: number, playerMaxHp: number): BattleLiveStats {
  return {
    turnDamage: 0,
    maxTurnDamage: 0,
    maxCardsInTurn: 0,
    peakLoad: initialLoad,
    meltdownCount: 0,
    allyDeaths: 0,
    shieldBreaks: 0,
    enemyFreezes: 0,
    spellsCast: 0,
    totalArmorGained: 0,
    minPlayerHp: playerHp,
    dippedBelowQuarterHp: playerHp * 4 < playerMaxHp,
    relicMetrics: {},
    branchCounts: {},
  };
}

export function createInitialRunStoryStats(): RunStoryStats {
  return {
    settledNodeIds: [],
    maxTurnDamage: 0,
    maxTurnDamageLayer: 1,
    maxCardsInTurn: 0,
    maxCardsInTurnLayer: 1,
    peakLoad: 0,
    meltdownCount: 0,
    allyDeaths: 0,
    shieldBreaks: 0,
    enemyFreezes: 0,
    spellsCast: 0,
    totalArmorGained: 0,
    comebackWin: false,
    comebackLayers: [],
    relicMetrics: {},
    branchCounts: {},
  };
}

function touchRelic(metrics: Record<string, RelicContribution>, relicId: string): RelicContribution {
  let entry = metrics[relicId];
  if (!entry) {
    entry = { triggers: 0 };
    metrics[relicId] = entry;
  }
  return entry;
}

function bumpBranch(counts: Record<string, number>, branch: ArchetypeBranchName | undefined, weight = 1): void {
  if (!branch) return;
  counts[branch] = (counts[branch] ?? 0) + weight;
}

/** 在实际规则结算点按明确来源累加插件有效收益，杜绝靠相邻事件猜测归因。 */
export function creditRelicMetric(
  stats: BattleLiveStats | undefined,
  relicId: string,
  delta: Partial<Omit<RelicContribution, 'triggers'>>,
): void {
  if (!stats || !Object.hasOwn(RELICS_BY_ID, relicId)) return;
  const hasAny = (delta.damage ?? 0) > 0 || (delta.heal ?? 0) > 0 || (delta.draw ?? 0) > 0 ||
    (delta.energySaved ?? 0) > 0 || (delta.overdrafted ?? 0) > 0 || (delta.armor ?? 0) > 0;
  if (!hasAny) return;
  const entry = touchRelic(stats.relicMetrics, relicId);
  if (delta.damage && delta.damage > 0) entry.damage = (entry.damage ?? 0) + delta.damage;
  if (delta.heal && delta.heal > 0) entry.heal = (entry.heal ?? 0) + delta.heal;
  if (delta.draw && delta.draw > 0) entry.draw = (entry.draw ?? 0) + delta.draw;
  if (delta.energySaved && delta.energySaved > 0) entry.energySaved = (entry.energySaved ?? 0) + delta.energySaved;
  if (delta.overdrafted && delta.overdrafted > 0) entry.overdrafted = (entry.overdrafted ?? 0) + delta.overdrafted;
  if (delta.armor && delta.armor > 0) entry.armor = (entry.armor ?? 0) + delta.armor;
}

/** 在单次动作结算后增量更新有界战内统计，不持久化原始事件流；核心插件收益严格单源归因不重复计入。 */
export function recordBattleEventsToLiveStats(
  stats: BattleLiveStats,
  stateBefore: BattleState,
  stateAfter: BattleState,
  events: readonly GameEvent[],
): void {
  const enemyUnits = new Map<string, { hp: number; maxHp: number }>();
  for (const u of stateBefore.enemy.board) enemyUnits.set(u.uid, { hp: u.health, maxHp: u.maxHealth });
  const enemyHeroPool = { hp: stateBefore.enemy.hp, armor: stateBefore.enemy.armor, maxHp: stateBefore.enemy.maxHp };

  let activeSide = stateBefore.activeSide;
  let currentTurn = stateBefore.turn;

  for (const ev of events) {
    switch (ev.type) {
      case 'TURN_START':
        activeSide = ev.side;
        currentTurn = ev.turn;
        if (ev.side === 'player') stats.turnDamage = 0;
        break;
      case 'CARD_PLAYED':
        if (ev.side === 'player') {
          const card = CARDS_BY_ID[ev.defId];
          if (card) {
            if (card.type === 'spell') stats.spellsCast++;
            bumpBranch(stats.branchCounts, getPrimaryBranchForCard(card), 2);
          }
        }
        break;
      case 'LOAD_TRIPPED':
        stats.meltdownCount++;
        break;
      case 'RELIC_TRIGGERED':
        if (Object.hasOwn(RELICS_BY_ID, ev.relicId)) {
          const entry = touchRelic(stats.relicMetrics, ev.relicId);
          entry.triggers++;
          if (ev.relicId === 'relic_gc_collector' || ev.relicId === 'relic_loadout_recycle') bumpBranch(stats.branchCounts, '回收联动', 2);
          else if (ev.relicId === 'relic_event_sourcing' || ev.relicId === 'relic_loadout_script') bumpBranch(stats.branchCounts, '脚本连招', 2);
          else if (ev.relicId === 'relic_occ_amplifier' || ev.relicId === 'relic_swarm_elastic_core') bumpBranch(stats.branchCounts, '铺场扩容', 2);
          else if (ev.relicId === 'relic_shield_prism_array' || ev.relicId === 'relic_class_resilience') bumpBranch(stats.branchCounts, '破盾反击', 2);
          else if (ev.relicId === 'relic_armor_forge_coil' || ev.relicId === 'relic_loadout_counter') bumpBranch(stats.branchCounts, '叠甲重炮', 2);
          else if (ev.relicId === 'relic_cryo_resonance_lens') bumpBranch(stats.branchCounts, '冰冻碎甲', 2);
        }
        break;
      case 'CARD_GENERATED':
        if (ev.side === 'player' && !ev.failed && ev.source === 'relic_gc_collector') {
          const generatedInHand = ev.cardUid ? stateAfter.player.hand.find(c => c.uid === ev.cardUid) : undefined;
          const saved = generatedInHand?.costModifier ? Math.max(0, -generatedInHand.costModifier) : (CARDS_BY_ID[ev.defId]?.cost ?? 0);
          if (saved > 0) {
            creditRelicMetric(stats, 'relic_gc_collector', { energySaved: saved });
          }
        }
        break;
      case 'OVERDRAFT_USED':
        if (ev.side === 'player' && ev.amount > 0) {
          // 透支会在下回合锁定等量算力，单独归入 overdrafted，不虚记为节省算力。
          creditRelicMetric(stats, 'relic_overload_scheduler', { overdrafted: ev.amount });
        }
        break;
      case 'LOAD_CHANGED':
        if (ev.after > stats.peakLoad) stats.peakLoad = ev.after;
        break;
      case 'UNIT_DIED':
        if (ev.side === 'player') {
          stats.allyDeaths++;
          bumpBranch(stats.branchCounts, '回收联动', 1);
        } else {
          enemyUnits.delete(ev.unitUid);
        }
        break;
      case 'SHIELD_BROKEN':
        if (ev.side === 'player') {
          stats.shieldBreaks++;
          bumpBranch(stats.branchCounts, '破盾反击', 1);
        }
        break;
      case 'UNIT_FROZEN':
        if (ev.side === 'enemy') {
          stats.enemyFreezes++;
          bumpBranch(stats.branchCounts, '冰冻碎甲', 1);
        }
        break;
      case 'ARMOR_GAINED':
        if (ev.side === 'enemy' && ev.amount > 0) {
          enemyHeroPool.armor += ev.amount;
        } else if (ev.side === 'player' && ev.amount > 0) {
          stats.totalArmorGained += ev.amount;
          bumpBranch(stats.branchCounts, '叠甲重炮', 1);
        }
        break;
      case 'HEAL_APPLIED':
        if (ev.target.kind === 'hero' && ev.target.side === 'enemy' && ev.amount > 0) {
          enemyHeroPool.hp = Math.min(enemyHeroPool.maxHp, enemyHeroPool.hp + ev.amount);
        }
        break;
      case 'UNIT_BUFFED': {
        const enemyUnit = enemyUnits.get(ev.unitUid);
        if (enemyUnit && ev.healthDelta !== 0) {
          enemyUnit.maxHp += ev.healthDelta;
          enemyUnit.hp += ev.healthDelta;
        }
        break;
      }
      case 'UNIT_SUMMONED':
        if (ev.side === 'enemy') {
          enemyUnits.set(ev.unit.uid, { hp: ev.unit.health, maxHp: ev.unit.maxHealth });
        }
        break;
      case 'DAMAGE_DEALT': {
        // 仅统计对敌方英雄及敌方节点造成的实际扣减（生命 + 护甲），严格排除过量伤害；插件直伤仅按 ev.source 单源归因。
        if (ev.target.kind === 'hero' && ev.target.side === 'enemy') {
          const totalPool = enemyHeroPool.hp + enemyHeroPool.armor;
          const effective = Math.max(0, Math.min(ev.amount, totalPool));
          const armorLoss = Math.min(enemyHeroPool.armor, effective);
          enemyHeroPool.armor -= armorLoss;
          enemyHeroPool.hp = Math.max(0, enemyHeroPool.hp - (effective - armorLoss));
          if (effective > 0) {
            if (activeSide === 'player') {
              stats.turnDamage += effective;
              if (stats.turnDamage > stats.maxTurnDamage) {
                stats.maxTurnDamage = stats.turnDamage;
                stats.maxTurnDamageTurn = currentTurn;
              }
            }
            if (Object.hasOwn(RELICS_BY_ID, ev.source)) {
              creditRelicMetric(stats, ev.source, { damage: effective });
            }
          }
        } else if (ev.target.kind === 'unit' && enemyUnits.has(ev.target.uid)) {
          const entryUnit = enemyUnits.get(ev.target.uid)!;
          const effective = Math.max(0, Math.min(ev.amount, entryUnit.hp));
          entryUnit.hp = Math.max(0, entryUnit.hp - effective);
          if (effective > 0) {
            if (activeSide === 'player') {
              stats.turnDamage += effective;
              if (stats.turnDamage > stats.maxTurnDamage) {
                stats.maxTurnDamage = stats.turnDamage;
                stats.maxTurnDamageTurn = currentTurn;
              }
            }
            if (Object.hasOwn(RELICS_BY_ID, ev.source)) {
              creditRelicMetric(stats, ev.source, { damage: effective });
            }
          }
        } else if (ev.target.kind === 'hero' && ev.target.side === 'player') {
          if (ev.remainingHp < stats.minPlayerHp) stats.minPlayerHp = ev.remainingHp;
          if (ev.remainingHp * 4 < stateAfter.player.maxHp) stats.dippedBelowQuarterHp = true;
        }
        break;
      }
    }
  }

  if (stateAfter.load && stateAfter.load.value > stats.peakLoad) stats.peakLoad = stateAfter.load.value;
  if (stateAfter.player.cardsPlayedThisTurn > stats.maxCardsInTurn) {
    stats.maxCardsInTurn = stateAfter.player.cardsPlayedThisTurn;
    stats.maxCardsInTurnTurn = stateBefore.turn;
  }
  if (stateAfter.player.hp < stats.minPlayerHp) stats.minPlayerHp = stateAfter.player.hp;
  if (stateAfter.player.hp * 4 < stateAfter.player.maxHp) stats.dippedBelowQuarterHp = true;
  if (stateBefore.activeSide === 'player' && stateAfter.activeSide !== 'player') {
    stats.turnDamage = 0;
  }
}

/** 战后幂等合并单场有界统计至征程汇总：同一节点 ID 仅累计一次，刷新绝不重复叠加。 */
export function mergeBattleStatsIntoRun(
  existing: RunStoryStats | undefined,
  nodeId: string,
  layer: number,
  winner: 'player' | 'enemy',
  live: BattleLiveStats | undefined,
): RunStoryStats {
  const base = existing ? structuredClone(existing) : createInitialRunStoryStats();
  if (!live || base.settledNodeIds.includes(nodeId)) return base;
  base.settledNodeIds.push(nodeId);
  if (live.maxTurnDamage > base.maxTurnDamage) {
    base.maxTurnDamage = live.maxTurnDamage;
    base.maxTurnDamageLayer = layer;
    if (live.maxTurnDamageTurn !== undefined) base.maxTurnDamageTurn = live.maxTurnDamageTurn;
    else delete base.maxTurnDamageTurn;
  }
  if (live.maxCardsInTurn > base.maxCardsInTurn) {
    base.maxCardsInTurn = live.maxCardsInTurn;
    base.maxCardsInTurnLayer = layer;
    if (live.maxCardsInTurnTurn !== undefined) base.maxCardsInTurnTurn = live.maxCardsInTurnTurn;
    else delete base.maxCardsInTurnTurn;
  }
  if (live.peakLoad > base.peakLoad) base.peakLoad = live.peakLoad;
  base.meltdownCount += live.meltdownCount;
  base.allyDeaths += live.allyDeaths;
  base.shieldBreaks += live.shieldBreaks;
  base.enemyFreezes += live.enemyFreezes;
  base.spellsCast += live.spellsCast;
  base.totalArmorGained += live.totalArmorGained;
  if (winner === 'player' && live.dippedBelowQuarterHp) {
    base.comebackWin = true;
    if (!base.comebackLayers.includes(layer)) base.comebackLayers.push(layer);
  }
  for (const [relicId, m] of Object.entries(live.relicMetrics)) {
    const dst = touchRelic(base.relicMetrics, relicId);
    dst.triggers += m.triggers;
    if (m.damage) dst.damage = (dst.damage ?? 0) + m.damage;
    if (m.heal) dst.heal = (dst.heal ?? 0) + m.heal;
    if (m.draw) dst.draw = (dst.draw ?? 0) + m.draw;
    if (m.energySaved) dst.energySaved = (dst.energySaved ?? 0) + m.energySaved;
    if (m.overdrafted) dst.overdrafted = (dst.overdrafted ?? 0) + m.overdrafted;
    if (m.armor) dst.armor = (dst.armor ?? 0) + m.armor;
  }
  for (const [branch, count] of Object.entries(live.branchCounts)) {
    base.branchCounts[branch] = (base.branchCounts[branch] ?? 0) + count;
  }
  return base;
}

export interface RunStoryRecap {
  readonly archetype: string;
  readonly lines: readonly string[];
  readonly copyText: string;
  readonly comebackWin: boolean;
}

/** 依据实际出牌与触发统计生成战后构筑故事总结及可复制纯文本战报。 */
export function buildRunStoryRecap(
  run: RunState,
  labels: {
    campaignName: string;
    className: string;
    loadoutName?: string;
    challengeName?: string;
    relicName: (id: string) => string;
  },
): RunStoryRecap {
  const stats = run.storyStats ?? createInitialRunStoryStats();
  const sortedBranches = Object.entries(stats.branchCounts).sort((a, b) => b[1] - a[1]);
  const archetype = sortedBranches[0]?.[0] ?? '均衡架构';

  const lines: string[] = [];
  const headlineDetail =
    archetype === '回收联动' && stats.allyDeaths > 0
      ? `共触发 ${stats.allyDeaths} 次节点宕机回收`
      : archetype === '破盾反击' && stats.shieldBreaks > 0
        ? `累计触发 ${stats.shieldBreaks} 次护盾吸收反击`
        : archetype === '叠甲重炮' && stats.totalArmorGained > 0
          ? `累计叠起 ${stats.totalArmorGained} 点可用性护甲`
          : archetype === '冰冻碎甲' && stats.enemyFreezes > 0
            ? `累计冻结敌方节点 ${stats.enemyFreezes} 次`
            : archetype === '脚本连招' && stats.spellsCast > 0
              ? `共施放 ${stats.spellsCast} 张架构指令`
              : stats.peakLoad > 0
                ? `系统负载峰值达到 ${stats.peakLoad}/10`
                : '稳健推进完成本局征程';
  lines.push(`本局以「${archetype}」为核心，${headlineDetail}。`);

  if (stats.maxCardsInTurn > 0 || stats.maxTurnDamage > 0) {
    const sameLayer = stats.maxCardsInTurnLayer === stats.maxTurnDamageLayer;
    const sameExactTurn = sameLayer &&
      stats.maxCardsInTurnTurn !== undefined &&
      stats.maxTurnDamageTurn !== undefined &&
      stats.maxCardsInTurnTurn === stats.maxTurnDamageTurn;
    if (sameExactTurn) {
      lines.push(
        `在第 ${stats.maxTurnDamageLayer} 层单回合连续打出 ${stats.maxCardsInTurn} 张牌，造成 ${stats.maxTurnDamage} 点有效伤害。`,
      );
    } else if (sameLayer) {
      lines.push(
        `在第 ${stats.maxCardsInTurnLayer} 层分别打出单回合最高 ${stats.maxCardsInTurn} 连牌与单回合最高 ${stats.maxTurnDamage} 点有效伤害。`,
      );
    } else {
      lines.push(
        `在第 ${stats.maxCardsInTurnLayer} 层单回合连续打出 ${stats.maxCardsInTurn} 张牌，在第 ${stats.maxTurnDamageLayer} 层单回合打出 ${stats.maxTurnDamage} 点有效伤害。`,
      );
    }
  }

  // 挑出贡献最显著的 1 件插件（核心插件优先，否则取触发+收益最高者）
  const relicEntries = Object.entries(stats.relicMetrics)
    .filter(([, m]) => m.triggers > 0 || (m.damage ?? 0) > 0 || (m.energySaved ?? 0) > 0 || (m.overdrafted ?? 0) > 0 || (m.draw ?? 0) > 0 || (m.armor ?? 0) > 0 || (m.heal ?? 0) > 0)
    .sort((a, b) => {
      const scoreOf = (id: string, m: RelicContribution) =>
        (RELICS_BY_ID[id]?.tier === 'core' ? 100 : 0) +
        (m.damage ?? 0) * 3 + (m.energySaved ?? 0) * 4 + (m.overdrafted ?? 0) * 3 + (m.draw ?? 0) * 5 + (m.armor ?? 0) * 2 + (m.heal ?? 0) * 2 + m.triggers;
      return scoreOf(b[0], b[1]) - scoreOf(a[0], a[1]);
    });
  if (relicEntries.length > 0) {
    const [topId, m] = relicEntries[0];
    const parts: string[] = [];
    if (m.energySaved) parts.push(`节省 ${m.energySaved} 点算力`);
    if (m.overdrafted) parts.push(`应急透支 ${m.overdrafted} 点算力`);
    if (m.damage) parts.push(`贡献 ${m.damage} 点有效伤害`);
    if (m.draw) parts.push(`额外抽牌 ${m.draw} 张`);
    if (m.armor) parts.push(`提供 ${m.armor} 点护甲`);
    if (m.heal) parts.push(`恢复 ${m.heal} 点可用性`);
    const summary = parts.length > 0 ? parts.join('、') : `稳定触发 ${m.triggers} 次`;
    lines.push(`${labels.relicName(topId)}为你${summary}。`);
  }

  if (stats.comebackWin) {
    lines.push(`关键逆转：曾在第 ${stats.comebackLayers.join(' / ')} 层跌破 25% 血线后翻盘取胜。`);
  } else if (stats.meltdownCount > 0) {
    lines.push(`高压考验：全程承受 ${stats.meltdownCount} 次满载熔断，峰值负载 ${stats.peakLoad}/10。`);
  }

  const outcomeTag = run.status === 'victory' ? '通关成功' : `止步第 ${run.stage} 层`;
  const tags = [
    labels.campaignName,
    `${labels.className}${labels.loadoutName ? `（${labels.loadoutName}）` : ''}`,
    `L${run.ascensionLevel ?? 0}`,
    ...(labels.challengeName ? [labels.challengeName] : []),
    ...(run.dailyDate ? [`每日 ${run.dailyDate}`] : []),
  ];
  const copyLines = [
    `【iRogue 架构实战战报】${outcomeTag} · ${tags.join(' · ')}`,
    ...lines,
    `统计：峰值负载 ${stats.peakLoad}/10｜满载熔断 ${stats.meltdownCount} 次｜总回合 ${run.totalBattleTurns ?? 0}｜剩余可用性 ${run.playerHp}/${run.playerMaxHp}`,
  ];
  return {
    archetype,
    lines,
    copyText: copyLines.join('\n'),
    comebackWin: stats.comebackWin,
  };
}
