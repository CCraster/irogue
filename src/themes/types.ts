import type { CampaignId } from '../engine/campaigns';
import type { HeroClassId, Keyword, MapNodeType } from '../engine/types';

export interface CardCopyVariant {
  rulesText: string;
  shortEffect: string;
  upgradeSummary?: string;
}

export interface CardPresentation {
  name: string;
  /** 固定的卡框等级，与卡牌升级状态分别表达。 */
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  /** 印在卡面效果盒中的短句；完整规则仍由 rulesText 表达。 */
  shortEffect: string;
  artPath: string;
  /** 只描述可计算的战斗效果；工程类比放在 analogy 中。 */
  rulesText: string;
  /** 规则版本 1+ 的重做卡面展示文案；旧规则 0 沿用 rulesText / shortEffect。 */
  v1Copy?: {
    base: CardCopyVariant;
    upgraded: CardCopyVariant;
  };
  /** 规则版本 2+ 的基础平衡校准展示文案，旧规则 0/1 沿用 rulesText / shortEffect。 */
  v2BaseCopy?: {
    rulesText: string;
    shortEffect: string;
  };
  /** 规则版本 2+ 的专项机制升级展示文案，覆盖通用属性升级文案。 */
  v2UpgradeCopy?: CardCopyVariant;
  analogy: string;
  flavorText: string;
  iconKey: string;
  accentTag: string;
  knowledgeId: string;
}

export interface RelicPresentation {
  name: string;
  rulesText: string;
  /** 规则版本 2+ 的平衡校准展示文案；旧规则 0/1 沿用 rulesText。 */
  v2RulesText?: string;
  analogy: string;
  iconKey: string;
  knowledgeId: string;
}

export interface EncounterPresentation {
  bodyArtPath?: string;
  heavyHitQuote?: string;
  lowHpQuote?: string;
  phaseTwoTitle?: string;
  breakoutStyle?: 'tentacles' | 'frost' | 'chains' | 'twin' | 'flood' | 'radar' | 'glitch';
  knowledgeId?: string;
  tapQuips?: string[];
  /** 自动闲聊仅使用日常台词，避免重复登场、技能或转阶段宣言。 */
  idleQuips?: readonly string[];
  knowledgeIds?: string[];
  name: string;
  stageLabel: string;
  subtitle: string;
  avatarPath: string;
  heroPowerName: string;
  heroPowerDesc: string;
  phaseTwoDesc?: string;
  introQuote: string;
  skillQuote: string;
  phaseTwoQuote?: string;
  postBattleQuiz: {
    question: string; options: { id: string; text: string }[]; correctOptionId: string;
    explanation: string; knowledgeId: string;
  };
  postBattleInsight: { title: string; summary: string; keyPoints: string[]; knowledgeId: string };
}

export interface EventPresentation {
  knowledgeIds?: string[];
  diagnostic?: { incidentCode: string; severity: 'P0' | 'P1' | 'P2'; signals: { metric: string; value: string; level: 'ok' | 'warn' | 'crit'; clue?: string }[]; optimalTip: string; optimalCodeSnippet: string };
  title: string;
  subtitle: string;
  description: string;
  knowledgeId: string;
  /** 键对应引擎事件选项 ID，展示顺序沿用引擎定义。 */
  options: Record<string, { label: string; effectSummary: string; insightHint: string }>;
  /** 规则版本 2+ 的新版决策事件或非程序员友好化诊断展示文案；旧规则 0/1 沿用基础字段。 */
  v2?: {
    title?: string;
    subtitle?: string;
    description: string;
    diagnostic?: EventPresentation['diagnostic'];
    options: Record<string, { label: string; effectSummary: string; insightHint: string }>;
  };
}

export interface ConfusedTermPair {
  id: string;
  title: string;
  oneLineDiff: string;
  items: { term: string; meaning: string }[];
  relatedKnowledgeIds: string[];
}

export interface KnowledgeEntry {
  campaignId?: CampaignId;
  /** 跨主题共用一个进度存档；不同知识使用不同 ID，发布后保持稳定。 */
  id: string;
  domainId: string;
  title: string;
  badge: string;
  oneLiner: string;
  painPoint: string;
  workingPrinciple: string[];
  tradeoffsAndPitfalls: string[];
  relatedIds: string[];
  plainExplanation: string;
  mechanicLink: string;
  goPracticeTip: string;
  /** 可选的 8 至 15 行 Go 核心示例；片段所需的标准库导入由展示方说明。 */
  codeSnippet?: string;
}
export interface HeroPresentation {
  bodyArtPath?: string;
  tapQuips?: string[];
  name: string; title: string; avatarPath: string;
  heroPowerName: string; heroPowerDesc: string; knowledgeId: string;
}
export interface HeroLoadTraitPresentation {
  name: string;
  shortDesc: string;
  popoverRule: string;
  fullDesc: string;
}
export interface HeroClassPresentation extends HeroPresentation {
  tagline: string;
  starterRelicId: string;
  strategyDescription: string;
  /** 规则版本 2+ 的英雄技能与策略描述；旧规则 0/1 沿用基础字段。 */
  v2HeroPowerDesc?: string;
  v2StrategyDescription?: string;
  loadTrait: HeroLoadTraitPresentation;
}

/** 主题只映射引擎 ID 与展示内容，不参与战斗结算。 */
export interface CampaignPresentation {
  name: string; chapterTag: string; subtitle: string; description: string; themeColor: string;
  stageFocus: string; learningGoals: string[]; unlockHint: string;
}
type KnowledgeSummary = Pick<KnowledgeEntry, 'id' | 'title'>;
export interface ThemePack<Entry extends KnowledgeSummary = KnowledgeSummary> {
  campaigns: Record<CampaignId, CampaignPresentation>;
  id: string;
  name: string;
  subtitle: string;
  description: string;
  badgeText: string;
  terminology: {
    energyName: string; energyUnit: string; hpName: string;
    unitTypeName: string; spellTypeName: string; relicName: string;
    overloadName: string; codexName: string;
    keywords: Record<Keyword, { label: string; shortDesc: string }>;
    mapNodeLabels: Record<MapNodeType, string>;
    archetypeLabels: Record<'swarm' | 'defense' | 'control' | 'starter' | 'data', { name: string; tagline: string }>;
  };
  /** 各项均为可直接用于 CSS 或由渲染层转换的颜色字符串。 */
  palette: Record<
    'boardBgTop' | 'boardBgBottom' | 'gridLine' | 'laneGlow' | 'playerAccent' | 'enemyAccent' |
    'energyColor' | 'shieldColor' | 'tauntColor' | 'freezeColor' | 'dangerColor' | 'healColor' |
    'cardBg' | 'cardBorder', string>;
  /** 旧展示入口保持默认英雄；职业选择使用 heroClasses。 */
  hero: HeroPresentation;
  heroClasses: Record<HeroClassId, HeroClassPresentation>;
  scenes: {
    homeBg: string; homeKnight?: string; boardDesktop: string; boardPortrait: string;
    eventBg: string; campBg: string; rewardBg?: string; logoEmblem: string;
  };
  events: Record<string, EventPresentation>;
  confusedPairs: ConfusedTermPair[];
  cards: Record<string, CardPresentation>;
  relics: Record<string, RelicPresentation>;
  encounters: Record<string, EncounterPresentation>;
  knowledgeDomains: { id: string; name: string; description: string; color: string }[];
  knowledgeEntries: Record<string, Entry>;
}
