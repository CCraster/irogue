import { CAMPAIGNS, type CampaignId } from './campaigns';
import { deriveSeed } from './random';
import { CURRENT_RULES_VERSION, type RulesVersion } from './rules';
import type { BossVariantId, ChallengeModeId, HeroClassId, LoadoutId } from './types';

export interface LoadoutDef {
  readonly id: LoadoutId;
  readonly classId: HeroClassId;
  readonly isAlternate: boolean;
  readonly starterRelicId: string;
  readonly heroPowerId: 'default' | 'recycle' | 'counter' | 'script';
  readonly name: string;
  readonly heroPowerName: string;
  readonly heroPowerDesc: string;
  readonly unlockHint: string;
}

export const LOADOUTS: readonly LoadoutDef[] = [
  {
    id: 'concurrency_default',
    classId: 'concurrency',
    isAlternate: false,
    starterRelicId: 'relic_class_concurrency',
    heroPowerId: 'default',
    name: '弹性调度',
    heroPowerName: 'go func()',
    heroPowerDesc: '召唤 1 个 1/1 突袭协程，系统负载 −3。',
    unlockHint: '默认解锁',
  },
  {
    id: 'concurrency_recycle',
    classId: 'concurrency',
    isAlternate: true,
    starterRelicId: 'relic_loadout_recycle',
    heroPowerId: 'recycle',
    name: '回收调度',
    heroPowerName: '优雅回收',
    heroPowerDesc: '2 算力：回收最左侧友方节点并使其本场费用 −2（最低 0），牌库充足时抽 1 张牌，对生命最低的敌方节点（无则敌方英雄）造成 2 点伤害，系统负载 −3（己方空场不可用）。',
    unlockHint: '使用并发流通关任意战役后解锁',
  },
  {
    id: 'resilience_default',
    classId: 'resilience',
    isAlternate: false,
    starterRelicId: 'relic_class_resilience',
    heroPowerId: 'default',
    name: '防线兜底',
    heroPowerName: '熔断护体',
    heroPowerDesc: '2 算力：己方英雄获得 1 点可用性护甲，并使首个存活友方节点 +0/+1，系统负载 −3。',
    unlockHint: '默认解锁',
  },
  {
    id: 'resilience_counter',
    classId: 'resilience',
    isAlternate: true,
    starterRelicId: 'relic_loadout_counter',
    heroPowerId: 'counter',
    name: '反击壁垒',
    heroPowerName: '壁垒反击',
    heroPowerDesc: '2 算力：获得 1 点护甲，对攻击最高的敌方节点造成 1 点伤害（敌方空场仍获护甲），系统负载 −3。',
    unlockHint: '使用容灾流通关任意战役后解锁',
  },
  {
    id: 'ops_default',
    classId: 'ops',
    isAlternate: false,
    starterRelicId: 'relic_class_ops',
    heroPowerId: 'default',
    name: '定点止血',
    heroPowerName: '链路探针',
    heroPowerDesc: '2 算力：对生命最低的敌方节点（无则敌方英雄）造成 3 点伤害并获 1 点护甲；击杀节点回 1 算力，系统负载 −3。',
    unlockHint: '默认解锁',
  },
  {
    id: 'ops_script',
    classId: 'ops',
    isAlternate: true,
    starterRelicId: 'relic_loadout_script',
    heroPowerId: 'script',
    name: '脚本编排',
    heroPowerName: '脚本管线',
    heroPowerDesc: '2 算力：本回合下一张指令费用 −2（最低 0，回合末失效），对生命最低的敌方节点（无则敌方英雄）造成 2 点伤害，系统负载 −3。',
    unlockHint: '使用运维流通关任意战役后解锁',
  },
];

export const LOADOUTS_BY_ID: Readonly<Record<LoadoutId, LoadoutDef>> = Object.fromEntries(
  LOADOUTS.map(item => [item.id, item]),
) as Readonly<Record<LoadoutId, LoadoutDef>>;

export const LOADOUT_IDS: readonly LoadoutId[] = LOADOUTS.map(item => item.id);

export function isLoadoutId(value: unknown): value is LoadoutId {
  return typeof value === 'string' && Object.hasOwn(LOADOUTS_BY_ID, value);
}

export function getDefaultLoadoutId(classId: HeroClassId): LoadoutId {
  return `${classId}_default` as LoadoutId;
}

export function getLoadoutsForClass(classId: HeroClassId): readonly LoadoutDef[] {
  return LOADOUTS.filter(item => item.classId === classId);
}

export function getLoadoutStarterRelicId(classId: HeroClassId, loadoutId?: LoadoutId): string {
  const resolved = loadoutId && LOADOUTS_BY_ID[loadoutId]?.classId === classId
    ? LOADOUTS_BY_ID[loadoutId]
    : LOADOUTS_BY_ID[getDefaultLoadoutId(classId)];
  return resolved.starterRelicId;
}

export function isLoadoutUnlocked(
  loadoutId: LoadoutId,
  classRecords: Partial<Record<HeroClassId, number>>,
  debug = false,
): boolean {
  const def = LOADOUTS_BY_ID[loadoutId];
  if (!def || !def.isAlternate) return true;
  if (debug) return true;
  return typeof classRecords[def.classId] === 'number';
}

export interface BossVariantDef {
  readonly id: BossVariantId;
  readonly encounterId: string;
  readonly campaignId: CampaignId;
  readonly name: string;
  readonly badge: string;
  readonly summary: string;
  readonly detail: string;
}

export const BOSS_VARIANTS: readonly BossVariantDef[] = [
  {
    id: 'deadlock_circular_wait',
    encounterId: 'enc_boss_deadlock',
    campaignId: 'campaign_genesis',
    name: '循环等待',
    badge: '变体 · 循环等待',
    summary: '敌方回合开始时，若我方有被冻结节点则负载 +1。',
    detail: '每个敌方回合开始时，若场上存在处于冻结状态的玩家节点，玩家系统负载额外 +1。',
  },
  {
    id: 'partition_dual_write',
    encounterId: 'enc_boss_partition',
    campaignId: 'campaign_surge',
    name: '双写冲突',
    badge: '变体 · 双写冲突',
    summary: '二阶段首次复制节点时，复制体额外获得护盾。',
    detail: '分区脑裂双魂进入二阶段后，首次复制产生的新节点额外获得护盾保护。',
  },
  {
    id: 'spike_sustained_surge',
    encounterId: 'enc_5_spike',
    campaignId: 'campaign_incident',
    name: '持续洪峰',
    badge: '变体 · 持续洪峰',
    summary: '二阶段每个玩家回合开始时，系统负载 +1。',
    detail: '十倍流量洪峰进入二阶段后，每个玩家回合开始时系统负载自动 +1，需主动规划降载。',
  },
  {
    id: 'chaos_adaptive_shift',
    encounterId: 'enc_boss_abyss',
    campaignId: 'campaign_abyss',
    name: '自适应切换',
    badge: '变体 · 自适应切换',
    summary: '二阶段每两个敌方回合重新判定一次反制模式。',
    detail: '混沌仲裁者进入二阶段后，每经过两个敌方回合根据当前场面重新切换反制策略。',
  },
];

export const BOSS_VARIANTS_BY_ID: Readonly<Record<BossVariantId, BossVariantDef>> = Object.fromEntries(
  BOSS_VARIANTS.map(v => [v.id, v]),
) as Readonly<Record<BossVariantId, BossVariantDef>>;

export const BOSS_VARIANTS_BY_ENCOUNTER: Readonly<Record<string, BossVariantDef>> = Object.fromEntries(
  BOSS_VARIANTS.map(v => [v.encounterId, v]),
);

export const BOSS_VARIANTS_BY_CAMPAIGN: Readonly<Record<CampaignId, BossVariantDef>> = Object.fromEntries(
  BOSS_VARIANTS.map(v => [v.campaignId, v]),
) as Readonly<Record<CampaignId, BossVariantDef>>;

export function isBossVariantId(value: unknown): value is BossVariantId {
  return typeof value === 'string' && Object.hasOwn(BOSS_VARIANTS_BY_ID, value);
}

/** 章节首次征程固定基础首领；通关后再开局按确定性种子 50% 遇到专属变体，建图即锁定。 */
export function resolveBossVariantForRun(
  campaignId: CampaignId,
  seed: number,
  campaignClearedBefore: boolean,
  explicitVariant?: BossVariantId | null,
): BossVariantId | undefined {
  const matching = BOSS_VARIANTS_BY_CAMPAIGN[campaignId];
  if (!matching) return undefined;
  if (explicitVariant === null) return undefined;
  if (explicitVariant !== undefined) {
    return explicitVariant === matching.id ? explicitVariant : undefined;
  }
  if (!campaignClearedBefore) return undefined;
  const roll = deriveSeed(seed, 'boss_variant', campaignId) % 2;
  return roll === 1 ? matching.id : undefined;
}

export interface ChallengeModeDef {
  readonly id: ChallengeModeId;
  readonly name: string;
  readonly badge: string;
  readonly summary: string;
  readonly rules: readonly string[];
}

export const CHALLENGE_MODES: readonly ChallengeModeDef[] = [
  {
    id: 'extreme_load',
    name: '极限压测',
    badge: '挑战 · 极限压测',
    summary: '初始负载 5，满载熔断伤害升至 5。',
    rules: ['每场战斗开局系统负载为 5（常规为 2）', '回合末满载熔断伤害提升至 5 点（常规为 3 点）'],
  },
  {
    id: 'zero_downtime',
    name: '零停机',
    badge: '挑战 · 零停机',
    summary: '禁止英雄生命恢复，仅靠护甲、护盾与免死撑局。',
    rules: ['英雄生命不可通过卡牌、技能、插件、营地或事件恢复', '护甲、护盾与免死保护依然完全生效'],
  },
  {
    id: 'tight_budget',
    name: '预算紧缩',
    badge: '挑战 · 预算紧缩',
    summary: '开局 0 预算、普通战预算降为 2、市场全商品涨价 1。',
    rules: ['征程初始预算降为 0（常规为 2）', '普通战胜利预算降为 2（常规为 3）', '资源市场全部商品与删牌服务价格 +1'],
  },
];

export const CHALLENGE_MODES_BY_ID: Readonly<Record<ChallengeModeId, ChallengeModeDef>> = Object.fromEntries(
  CHALLENGE_MODES.map(m => [m.id, m]),
) as Readonly<Record<ChallengeModeId, ChallengeModeDef>>;

export const CHALLENGE_MODE_IDS: readonly ChallengeModeId[] = CHALLENGE_MODES.map(m => m.id);

export function isChallengeModeId(value: unknown): value is ChallengeModeId {
  return typeof value === 'string' && Object.hasOwn(CHALLENGE_MODES_BY_ID, value);
}

/** 获取北京时间（UTC+8）日期字符串 YYYY-MM-DD，不依赖客户端本地时区。 */
export function getUtc8DateString(now: Date = new Date()): string {
  const utc8Ms = now.getTime() + 8 * 60 * 60 * 1000;
  const d = new Date(utc8Ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isValidDailyDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

export interface DailyChallengeSpec {
  readonly date: string;
  readonly rulesVersion: RulesVersion;
  readonly seed: number;
  readonly campaignId: CampaignId;
  readonly classId: HeroClassId;
  readonly loadoutId: LoadoutId;
  readonly bossVariantId?: BossVariantId;
  readonly challengeMode?: ChallengeModeId;
}

const DAILY_NAMESPACE = 'irogue.daily.utc8.v1';

/** 根据 UTC+8 日期、规则版本与固定命名空间生成完全确定性的当日挑战配置。 */
export function getDailyChallengeSpec(
  dateStr: string = getUtc8DateString(),
  rulesVersion: RulesVersion = CURRENT_RULES_VERSION,
): DailyChallengeSpec {
  const baseSeed = deriveSeed(0x9e3779b9, 'daily', `${DAILY_NAMESPACE}:${dateStr}`, rulesVersion);
  const campaign = CAMPAIGNS[deriveSeed(baseSeed, 'daily', 'campaign', 1) % CAMPAIGNS.length];
  const loadout = LOADOUTS[deriveSeed(baseSeed, 'daily', 'loadout', 2) % LOADOUTS.length];
  const variantRoll = deriveSeed(baseSeed, 'boss_variant', campaign.id, 3) % 2;
  const bossVariantId = variantRoll === 1 ? BOSS_VARIANTS_BY_CAMPAIGN[campaign.id]?.id : undefined;
  // 每日约 75% 概率附带一项挑战模式（3 种均等），25% 为标准每日规则，保证每日策略多样性。
  const challengeRoll = deriveSeed(baseSeed, 'daily', 'challenge', 4) % 4;
  const challengeMode = challengeRoll < CHALLENGE_MODES.length ? CHALLENGE_MODES[challengeRoll].id : undefined;
  return {
    date: dateStr,
    rulesVersion,
    seed: baseSeed,
    campaignId: campaign.id,
    classId: loadout.classId,
    loadoutId: loadout.id,
    ...(bossVariantId ? { bossVariantId } : {}),
    ...(challengeMode ? { challengeMode } : {}),
  };
}

export interface DailyAttemptResult {
  readonly won: boolean;
  readonly layer: number;
  readonly elitesDefeated: number;
  readonly totalTurns: number;
  readonly remainingHp: number;
}

/** 每日成绩确定性排序：返回值 > 0 表示 a 优于 b，< 0 表示 b 优于 a，0 表示完全并列。 */
export function compareDailyResults(a: DailyAttemptResult, b: DailyAttemptResult): number {
  if (a.won !== b.won) return a.won ? 1 : -1;
  if (a.layer !== b.layer) return a.layer - b.layer;
  if (a.elitesDefeated !== b.elitesDefeated) return a.elitesDefeated - b.elitesDefeated;
  if (a.totalTurns !== b.totalTurns) return b.totalTurns - a.totalTurns;
  return a.remainingHp - b.remainingHp;
}
