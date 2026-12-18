import type { DraftSlotKind } from './draftHints';
import type { CampaignId } from './campaigns';
import type { RulesVersion } from './rules';
export type { RulesVersion } from './rules';
export type Side = 'player' | 'enemy';
export type HeroClassId = 'concurrency' | 'resilience' | 'ops';
export type LoadoutId =
  | 'concurrency_default'
  | 'concurrency_recycle'
  | 'resilience_default'
  | 'resilience_counter'
  | 'ops_default'
  | 'ops_script';
export type BossVariantId =
  | 'deadlock_circular_wait'
  | 'partition_dual_write'
  | 'spike_sustained_surge'
  | 'chaos_adaptive_shift';
export type ChallengeModeId = 'extreme_load' | 'zero_downtime' | 'tight_budget';
export type FsmUnitState = 'idle' | 'ready' | 'completed';
export type EffectOrigin = 'manual' | 'triggered' | 'replay' | 'generated';
export type CardRarity = 'common' | 'rare' | 'epic' | 'legendary';
export type LoadChangeReason =
  | 'play_card'
  | 'hero_power'
  | 'card_effect'
  | 'class_trait'
  | 'fsm_engine'
  | 'relic'
  | 'boss_variant'
  | 'turn_decay'
  | 'meltdown_reset';
export interface PendingTransaction {
  upgraded: boolean;
}
export interface LoadState {
  value: number;
  classBonusUsed: boolean;
  playedDefIds: string[];
  idempotentActive: boolean;
  pendingTransactions: PendingTransaction[];
}
export const ALL_KEYWORDS = ['taunt', 'shield', 'rush', 'onPlay', 'onDeath', 'freeze', 'overload'] as const;
export type Keyword = (typeof ALL_KEYWORDS)[number];
export type CardType = 'unit' | 'spell';
export type ArchetypeId = 'starter' | 'swarm' | 'defense' | 'control' | 'data' | 'token' | 'enemy';
export type TargetSpec = 'none' | 'any_unit' | 'enemy_unit' | 'ally_unit' | 'any_character' | 'enemy_character';
export type Target = { kind: 'unit'; uid: string } | { kind: 'hero'; side: Side };
export type CardEffect =
  | { type: 'sacrifice_ally'; draw?: number; gainEnergy?: number }
  | { type: 'scale_self_by_allies'; atkPerAlly: number; hpPerAlly: number; thresholdForSummon?: number; summonDefId?: string }
  | { type: 'if_allies_at_least'; count: number; draw?: number; gainEnergy?: number }
  | { type: 'reaper_entry_burst'; aoePerDeath: number; selfBuffPerDeath: number; shieldIfDeathsAtLeast?: number }
  | { type: 'if_shield_broken_this_turn'; damageAllEnemies: number; draw?: number }
  | { type: 'damage_equal_armor'; minDamage: number; halfAoe?: boolean; roundUpHalf?: boolean; onKillLoadDelta?: number }
  | { type: 'cryo_shatter_all'; frozenDamage: number; energyPerHit: number; loadReductionPerFrozen?: number; maxLoadReduction?: number }
  | { type: 'discount_spells_this_turn'; amount: number; drawIfSpellPlayed?: number }
  | { type: 'spell_chain_random_hits'; damagePerHit: number; minHits: number; maxHits: number }
  | { type: 'damage'; amount: number; doubleIfFrozen?: boolean }
  | { type: 'damage_all_enemies' | 'heal_hero' | 'draw' | 'gain_energy' | 'gain_armor' | 'gain_armor_per_shield' | 'damage_random_enemy' | 'combo_damage' | 'combo_draw' | 'combo_gain_energy'; amount: number }
  | { type: 'combo_buff_unit'; attack: number; health: number }
  | { type: 'summon'; defId: string; count: number }
  | { type: 'buff_unit' | 'buff_all_allies'; attack: number; health: number; otherOnly?: boolean; grantRush?: boolean }
  | { type: 'give_shield' | 'give_shield_all_allies' | 'freeze_unit' | 'freeze_all_enemies' | 'freeze_random_enemy' | 'freeze_highest_enemy' | 'destroy_unit' }
  | { type: 'change_load'; delta: number }
  | { type: 'high_load_taunt_hp'; healthBonus: number }
  | { type: 'bounce_unit'; costModifier?: number }
  | { type: 'aura_ally_atk'; amount: number }
  | { type: 'on_kill_draw' | 'on_kill_gain_energy'; amount: number }
  | { type: 'idempotent_mark'; loadReduction?: number }
  | { type: 'tcc_transaction'; upgraded?: boolean }
  | { type: 'cas_verify'; successAtk: number; successHp?: number; failAtk: number; failLoadReduction: number };
export interface CardDef {
  id: string; type: CardType; cost: number; archetype: ArchetypeId; isToken?: boolean;
  /** 场面减费与空场入场护盾在打牌前读取己方场面。 */
  costReductionPerAllyUnit?: number; shieldIfSolo?: boolean;
  costReductionPerAllyDiedThisTurn?: number;
  passiveTrigger?: 'on_ally_shield_break' | 'on_enemy_frozen';
  /** 规则版本 2+ 升级破盾反击节点：每回合首次触发破盾反击时额外降低的负载值。 */
  shieldBreakFirstLoadReduction?: number;
  /** 规则版本 1+ 的三态负载联动节点标记；离场后重打重新从待机开始。 */
  fsmEngine?: boolean;
  attack?: number; health?: number; keywords: Keyword[]; overload?: number; targetSpec: TargetSpec;
  /** 仅在没有合法目标时允许跳过目标效果。 */
  targetOptionalWhenEmpty?: boolean;
  onPlayEffects?: CardEffect[]; onDeathEffects?: CardEffect[]; aura?: { allyAtkBonus: number };
}
export type CardLabMod =
  | { kind: 'keyword'; keyword: 'rush' | 'taunt' }
  | { kind: 'cost_minus_1' };
export interface DeckCardEntry {
  uid: string;
  defId: string;
  upgraded?: boolean;
  /** 规则版本 2+ 实验室永久改造，每张牌至多一项；与营地升级可共存。 */
  labMod?: CardLabMod;
  /** 规则版本 2+ 临时卡牌剩余战斗场次；归零后自动移除，不可复制/改造/删牌。 */
  temporaryBattlesLeft?: number;
}
export interface CardInstance extends DeckCardEntry {
  costModifier?: number;
  tempCostDiscountThisTurn?: number;
  /** 战斗内由核心插件生成的复制牌标记；不可再次作为回收复制源，费用修改仅本场有效。 */
  generated?: boolean;
  /** 来源长期效果：本场首次抽到该牌时触发的临时减费。 */
  firstDrawDiscount?: number;
  /** 关联征程牌组 UID，用于首抽减费识别。 */
  deckCardUid?: string;
  /** 规则版本 2+ 玩家出牌写入弃牌堆时的回合号，用于区分本回合手打实例与历史弃牌/爆牌。 */
  playedTurn?: number;
}
export interface BoardUnit {
  uid: string; defId: string; owner: Side; upgraded?: boolean;
  labMod?: CardLabMod;
  generated?: boolean;
  baseAttack: number; baseHealth: number; attack: number; health: number; maxHealth: number;
  keywords: Keyword[]; hasShield: boolean; hasTaunt: boolean; hasRush: boolean;
  summonedThisTurn: boolean; attacksRemaining: number; frozenTurns: number; auraAtkBonus: number;
  /** 冻结需要跳过的所属方回合；区分本回合施放与下一所属方回合。 */
  frozenOnTurn?: number;
  /** 当前提供给其他友方随从的攻击光环；与自身收到的 auraAtkBonus 分开。 */
  allyAtkAura?: number;
  /** 只读取场上实例的被动，移除后立即失效。 */
  passiveTrigger?: CardDef['passiveTrigger'];
  /** 规则版本 2+ 升级破盾反击节点每回合首次触发时的额外降载量。 */
  shieldBreakFirstLoadReduction?: number;
  /** 仅三态负载联动节点在规则版本 1+ 上写入。 */
  fsmState?: FsmUnitState;
}
export interface RelicDef {
  id: string;
  trigger: string;
  starterClass?: HeroClassId;
  tier?: 'starter' | 'normal' | 'core';
  classAffinity?: HeroClassId;
}
export interface EncounterDef {
  id: string; stage: number; maxHp: number; heroPowerCooldown: number; heroPowerId: string;
  tier?: 'normal' | 'elite' | 'boss';
  phaseTwoStyle?: 'deadlock_chains' | 'partition_split' | 'spike_flood' | 'abyss_adaptive';
  isElite?: boolean; deckCardIds: string[]; hasPhaseTwo?: boolean; phaseTwoHpThreshold?: number;
}
export interface SideState {
  hp: number; armor: number; maxHp: number; energy: number; maxEnergy: number;
  lockedEnergyNextTurn: number; lockedEnergyThisTurn: number;
  heroPowerCost: number; heroPowerUsedThisTurn: boolean; heroPowerCooldownLeft: number;
  fatigueCount: number; deck: CardInstance[]; hand: CardInstance[]; board: BoardUnit[];
  /** 本场已用牌、非衍生随从阵亡与爆牌记录；旧快照省略时视为空。 */
  discardPile?: CardInstance[];
  cardsPlayedThisBattle: number; cardsPlayedThisTurn: number;
  heroPowerUsedThisBattle: boolean; shieldBrokenThisTurn: boolean; instructionPlayedThisBattle: boolean; unitsSummonedThisTurn: number;
  /** “打出”与效果召唤分别计数，首个随从护盾只由打牌消耗。 */
  unitsPlayedThisTurn: number;
  /** 双方换回合时同时清零，旧快照缺省为零。 */
  unitsDiedThisTurn?: number;
  spellsPlayedThisTurn?: number;
  turnSpellCostDiscount?: number;
}
export interface RecordedSpellCast {
  cardUid?: string;
  defId: string;
  upgraded?: boolean;
  target?: Target;
}
export interface CoreRelicState {
  gcTriggers: number;
  allyDeathsTotal: number;
  lastNonTokenAllyDead?: { defId: string; upgraded?: boolean; labMod?: CardLabMod };
  eventSourcingUsedThisTurn: boolean;
  firstEligibleSpellThisTurn?: RecordedSpellCast;
  occUsedThisTurn: boolean;
  occBuffSourcesByUnit: Record<string, string[]>;
  activeClusterUsed: boolean;
  overloadSchedulerUsedThisTurn: boolean;
  hotColdUsedThisTurn: boolean;
  reflectorLoadUsedThisTurn: boolean;
  /** 独立于原有算力过载免疫的透支债务，避免组合形成永久免费借款。 */
  overdraftLockedNextTurn: number;
  overdraftLockedThisTurn: number;
  /** 长期决策事件进入本场战斗后固化的只读/消耗状态。 */
  turn2EnergyPenalty?: number;
  firstCardExtraLoad?: number;
  enemyFirstPowerCdReduction?: number;
  enemyFirstPowerCdConsumed?: boolean;
  firstDrawDiscountedUids?: string[];
}
export interface LoadoutRuntimeState {
  recycleUsedThisTurn: boolean;
  counterUsedThisTurn: boolean;
  scriptUsedThisTurn: boolean;
  nextSpellDiscountThisTurn: number;
}
export interface BossVariantRuntimeState {
  dualWriteShieldUsed: boolean;
  chaosShiftEnemyTurns: number;
}
export interface RelicContribution {
  triggers: number;
  damage?: number;
  heal?: number;
  draw?: number;
  energySaved?: number;
  overdrafted?: number;
  armor?: number;
}
export interface BattleLiveStats {
  turnDamage: number;
  maxTurnDamage: number;
  maxTurnDamageTurn?: number;
  maxCardsInTurn: number;
  maxCardsInTurnTurn?: number;
  peakLoad: number;
  meltdownCount: number;
  allyDeaths: number;
  shieldBreaks: number;
  enemyFreezes: number;
  spellsCast: number;
  totalArmorGained: number;
  minPlayerHp: number;
  dippedBelowQuarterHp: boolean;
  relicMetrics: Record<string, RelicContribution>;
  branchCounts: Record<string, number>;
}
export interface RunStoryStats {
  settledNodeIds: string[];
  maxTurnDamage: number;
  maxTurnDamageLayer: number;
  maxTurnDamageTurn?: number;
  maxCardsInTurn: number;
  maxCardsInTurnLayer: number;
  maxCardsInTurnTurn?: number;
  peakLoad: number;
  meltdownCount: number;
  allyDeaths: number;
  shieldBreaks: number;
  enemyFreezes: number;
  spellsCast: number;
  totalArmorGained: number;
  comebackWin: boolean;
  comebackLayers: number[];
  relicMetrics: Record<string, RelicContribution>;
  branchCounts: Record<string, number>;
}
export interface BattleState {
  version: 1;
  /** 省略时视为历史兼容规则 0；新征程由创建边界显式写入。 */
  rulesVersion?: RulesVersion;
  /** 规则版本 1+ 必填的系统负载状态；旧版快照省略。 */
  load?: LoadState;
  /** 规则版本 2+ 必填的核心插件与长期修正局内状态；旧版快照省略。 */
  coreRelic?: CoreRelicState;
  /** 规则版本 3+ 必填的开局配置、首领变体与挑战模式运行状态；旧版快照省略。 */
  playerLoadoutId?: LoadoutId;
  bossVariantId?: BossVariantId;
  challengeMode?: ChallengeModeId;
  loadoutState?: LoadoutRuntimeState;
  bossVariantState?: BossVariantRuntimeState;
  liveStats?: BattleLiveStats;
  turn: number; activeSide: Side; phase: 'playing' | 'ended'; winner: Side | null;
  player: SideState; enemy: SideState; relicIds: string[]; cheatDeathUsed: boolean;
  encounterId: string; enemyPhaseTwoTriggered: boolean; nextUid: number;
  playerClassId?: HeroClassId;
  /** 省略时沿用遭遇定义，允许难度规则覆盖本场阈值。 */
  enemyPhaseTwoHpThreshold?: number;
  /** 进入二阶段时确定，本场保持不变。 */
  enemyAdaptiveMode?: 'anti_swarm' | 'anti_armor' | 'anti_spell';
  mulliganDone?: boolean;
}
export type PlayerAction =
  | { type: 'PLAY_CARD'; cardUid: string; target?: Target; position?: number }
  | { type: 'ATTACK'; attackerUid: string; target: Target }
  | { type: 'USE_HERO_POWER' } | { type: 'END_TURN' };
export type ActionPreview = { type: 'PLAY_CARD'; cardUid: string } | { type: 'ATTACK'; attackerUid: string };
export type GameEvent =
  | { type: 'TURN_START'; side: Side; turn: number; maxEnergy: number; energy: number; lockedEnergy: number }
  | { type: 'ENERGY_CHANGE'; side: Side; energy: number; maxEnergy: number; lockedNextTurn: number }
  | { type: 'CARD_DRAWN'; side: Side; cardUid: string; defId: string }
  | { type: 'CARD_BURNED'; side: Side; defId: string }
  | { type: 'ENEMY_CARD_REMOVED'; sourceEventId: string; requestedDefId: string; defId: string; reason: 'specified' | 'highest_cost' }
  | { type: 'CARD_PLAYED'; side: Side; cardUid: string; defId: string; costPaid: number; target?: Target }
  | { type: 'UNIT_SUMMONED'; side: Side; unit: BoardUnit }
  | { type: 'SPELL_CAST'; side: Side; defId: string; target?: Target }
  | { type: 'ATTACK_DECLARED'; attackerUid: string; attackerSide: Side; target: Target }
  | { type: 'DAMAGE_DEALT'; target: Target; amount: number; source: string; remainingHp: number }
  | { type: 'SHIELD_BROKEN'; unitUid: string; side: Side }
  | { type: 'ARMOR_GAINED'; side: Side; amount: number; totalArmor: number }
  | { type: 'HEAL_APPLIED'; target: Target; amount: number; remainingHp: number }
  | { type: 'UNIT_BUFFED'; unitUid: string; attackDelta: number; healthDelta: number }
  | { type: 'UNIT_FROZEN'; unitUid: string; side: Side }
  | { type: 'UNIT_BOUNCED'; unitUid: string; owner: Side; defId: string }
  | { type: 'UNIT_DIED'; unitUid: string; side: Side; defId: string }
  | { type: 'RELIC_TRIGGERED'; relicId: string }
  | { type: 'HERO_POWER_USED'; side: Side }
  | { type: 'FATIGUE_DAMAGE'; side: Side; amount: number; remainingHp: number }
  | { type: 'BOSS_PHASE_SHIFT'; encounterId: string; newPhase: number;
      phaseTwoStyle?: EncounterDef['phaseTwoStyle']; adaptiveMode?: BattleState['enemyAdaptiveMode'] }
  | { type: 'BOSS_VARIANT_TRIGGERED'; variantId: BossVariantId; adaptiveMode?: BattleState['enemyAdaptiveMode'] }
  | { type: 'LOAD_CHANGED'; before: number; after: number; delta: number; source: string; reason: LoadChangeReason }
  | { type: 'LOAD_CLASS_TRIGGERED'; classId: HeroClassId; loadValue: number }
  | { type: 'LOAD_TRIPPED'; damage: number; loadBefore: number; loadAfter: number }
  | { type: 'TRANSACTION_RESOLVED'; outcome: 'commit' | 'cancel'; upgraded: boolean; loadValue: number }
  | { type: 'UNIT_STATE_CHANGED'; unitUid: string; defId: string; from: FsmUnitState; to: FsmUnitState }
  | { type: 'CARD_GENERATED'; side: Side; cardUid?: string; defId: string; source: string; failed?: 'hand_full' }
  | { type: 'SPELL_REPLAYED'; side: Side; defId: string; source: string; target?: Target }
  | { type: 'OVERDRAFT_USED'; side: Side; amount: number; extraLoad: number }
  | { type: 'BATTLE_ENDED'; winner: Side; reason: string };
export interface BattleResult { state: BattleState; events: GameEvent[] }
export interface BattleStats { playerHp: number; cardsPlayed: number; turns: number; encounteredCardIds: string[]; liveStats?: BattleLiveStats }
export type RewardArchetype = 'swarm' | 'defense' | 'control' | 'data';
export interface RewardOffer {
  rerollsRemaining: number; quizAnswered?: boolean; quizCorrect?: boolean;
  /** 卡包重随次数只影响卡包种子，遗物选项保持稳定。 */
  rerollCount?: number;
  /** 规则版本 2+ 记录本次付费二次重随是否已使用。 */
  paidRerollUsed?: boolean;
  /** 规则版本 2+ 记录已领取的卡包序号或主动跳过状态，不再依赖牌组末尾反推。 */
  chosenPackIndex?: number;
  cardSkipped?: boolean;
  /** 本轮奖励从首次展示到当前卡包的去重记录。 */
  seenCardIds?: string[];
  /** 仅保留迁移时尚未领取的旧奖励序列。 */
  generation?: 'legacy-v3';
  draftMode?: 'single' | 'synergy_pack';
  cardPacks: { slotKind?: DraftSlotKind; archetype: RewardArchetype; cardIds: string[] }[];
  relicIds: string[]; cardPicked: boolean; relicPicked: boolean;
}
export type MapNodeType = 'battle' | 'elite' | 'event' | 'camp' | 'market' | 'lab' | 'boss';
export interface MapNode {
  id: string; layer: number; act: 1 | 2 | 3 | 4; type: MapNodeType; nextIds: string[];
  encounterId?: string; eventId?: string;
  /** 高层普通战的额外生命与起始能量。 */
  empowered?: boolean;
}
export interface RunMap { campaignId: CampaignId; layoutVersion?: 3 | 4 | 5 | 6 | 7 | 8; nodes: MapNode[]; startNodeId: string }
export type TimedRunEffectKind =
  | 'start_load_plus_2'
  | 'start_summon_rush_1_1'
  | 'turn2_energy_minus_1'
  | 'first_draw_discount_1'
  | 'enemy_start_armor_4'
  | 'first_card_extra_load_1'
  | 'start_armor_3'
  | 'enemy_first_cd_minus_1'
  | 'boss_start_load_plus_3';
export interface TimedRunEffect {
  id: string;
  kind: TimedRunEffectKind;
  sourceNodeId: string;
  sourceOptionId: string;
  remainingBattles: number;
  targetCardUid?: string;
  clearableNegative?: boolean;
  bossOnly?: boolean;
}
export interface MarketSessionState {
  nodeId: string;
  entryBudget: number;
  entryRelicIds: string[];
  entryCardRemoveCount: number;
  entryDeckUids: string[];
  entryEncounteredCardIds: string[];
  purchasedCardIndices: number[];
  purchasedCardUids: Partial<Record<0 | 1 | 2, string>>;
  normalRelicBought: boolean;
  coreRelicBought: boolean;
  removeBought: boolean;
  removedCardUid?: string;
  removedCardDefId?: string;
}
export interface LabSessionState {
  nodeId: string;
  completed: boolean;
}
export type BattleModifier =
  | { kind: 'weaken_enemy_hp'; amount: number; sourceEventId: string }
  | { kind: 'strip_enemy_card'; defId: string; sourceEventId: string }
  | { kind: 'player_start_armor' | 'player_start_draw'; amount: number; sourceEventId: string };
export type EventEffect =
  | { type: 'next_battle_modifier'; modifier: BattleModifier }
  | { type: 'heal' | 'lose_hp' | 'upgrade_random'; amount: number }
  | { type: 'gain_relic' }
  | { type: 'remove_card' | 'add_card'; defId: string }
  | { type: 'gain_budget' | 'spend_budget'; amount: number }
  | { type: 'add_timed_effect'; kind: TimedRunEffectKind; remainingBattles: number; clearableNegative?: boolean; requiresTargetCard?: boolean }
  | { type: 'clear_negative_timed_effect' }
  | { type: 'upgrade_chosen_card'; filter?: 'unit' | 'any' }
  | { type: 'choose_temp_upgraded_card'; battles: number }
  | { type: 'remove_chosen_card' }
  | { type: 'leave' };
export interface EventOption {
  id: string;
  isOptimalDiagnosis?: boolean;
  diagnosisTier?: 'optimal' | 'steady' | 'wrong';
  effects: EventEffect[];
}
export interface EventDef { id: string; kind?: 'decision' | 'diagnostic'; options: EventOption[] }
export interface RunState {
  campaignId: CampaignId;
  /** 省略时视为历史兼容规则 0；征程开始后固定至本局结束。 */
  rulesVersion?: RulesVersion;
  /** 规则版本 2+ 预算货币，仅本局有效，非负整数，结局清零。 */
  budget?: number;
  /** 规则版本 2+ 市场与实验室共享删牌计数，首次 4 起每次 +2。 */
  cardRemoveCount?: number;
  /** 规则版本 2+ 跨战斗持续效果。 */
  timedEffects?: TimedRunEffect[];
  /** 规则版本 2+ 市场节点库存购买状态。 */
  marketState?: MarketSessionState;
  /** 规则版本 2+ 实验室节点完成状态。 */
  labState?: LabSessionState;
  nextBattleModifiers?: BattleModifier[];
  lastEventOutcome?: {
    eventId: string;
    optionId: string;
    isOptimal?: boolean;
    outcomeTier?: 'optimal' | 'steady' | 'wrong';
    budgetDelta?: number;
    appliedModifiers?: BattleModifier[];
  };
  /** 累计战斗回合用于战役最快通关记录。 */
  totalBattleTurns?: number;
  version: 2; seed: number; stage: number; playerHp: number; playerMaxHp: number;
  deck: DeckCardEntry[]; relicIds: string[];
  /** 旧存档省略时分别采用 concurrency 和 0。 */
  classId?: HeroClassId; ascensionLevel?: number;
  /** 规则版本 3+ 开局配置、首领变体、挑战模式、每日日期（UTC+8）与有界构筑故事统计。 */
  loadoutId?: LoadoutId;
  bossVariantId?: BossVariantId;
  challengeMode?: ChallengeModeId;
  dailyDate?: string;
  storyStats?: RunStoryStats;
  status: 'map' | 'in_battle' | 'reward' | 'event' | 'camp' | 'market' | 'lab' | 'victory' | 'defeat';
  map: RunMap;
  /** 已选择的连通路径；当前节点始终为路径末项，返回地图后也保留。 */
  visitedNodeIds: string[]; currentNodeId?: string;
  /** 已完成开战修正与长期效果消费的当前战斗节点 ID，用于区分“开战前”与“已开战必须携带合法战斗快照”。 */
  battleStartedNodeId?: string;
  /** 单调递增，移除卡牌后也不复用 uid。 */
  nextCardUid: number;
  rewardOffer?: RewardOffer; lastBattleQuizCorrect?: boolean; lastQuizRerollConverted?: true; lastBattleStats?: BattleStats;
  encounteredCardIds: string[]; defeatedEncounterIds: string[];
}
