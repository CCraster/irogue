import type { DraftSlotKind } from './draftHints';
import type { CampaignId } from './campaigns';
export type Side = 'player' | 'enemy';
export type HeroClassId = 'concurrency' | 'resilience' | 'ops';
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
  | { type: 'reaper_entry_burst'; aoePerDeath: number; selfBuffPerDeath: number }
  | { type: 'if_shield_broken_this_turn'; damageAllEnemies: number; draw?: number }
  | { type: 'damage_equal_armor'; minDamage: number; halfAoe?: boolean }
  | { type: 'cryo_shatter_all'; frozenDamage: number; energyPerHit: number }
  | { type: 'discount_spells_this_turn'; amount: number; drawIfSpellPlayed?: number }
  | { type: 'spell_chain_random_hits'; damagePerHit: number; minHits: number; maxHits: number }
  | { type: 'damage'; amount: number; doubleIfFrozen?: boolean }
  | { type: 'damage_all_enemies' | 'heal_hero' | 'draw' | 'gain_energy' | 'gain_armor' | 'gain_armor_per_shield' | 'damage_random_enemy' | 'combo_damage' | 'combo_draw' | 'combo_gain_energy'; amount: number }
  | { type: 'combo_buff_unit'; attack: number; health: number }
  | { type: 'summon'; defId: string; count: number }
  | { type: 'buff_unit' | 'buff_all_allies'; attack: number; health: number; otherOnly?: boolean; grantRush?: boolean }
  | { type: 'give_shield' | 'give_shield_all_allies' | 'freeze_unit' | 'freeze_all_enemies' | 'freeze_random_enemy' | 'destroy_unit' }
  | { type: 'bounce_unit'; costModifier?: number }
  | { type: 'aura_ally_atk'; amount: number }
  | { type: 'on_kill_draw' | 'on_kill_gain_energy'; amount: number };
export interface CardDef {
  id: string; type: CardType; cost: number; archetype: ArchetypeId; isToken?: boolean;
  /** 场面减费与空场入场护盾在打牌前读取己方场面。 */
  costReductionPerAllyUnit?: number; shieldIfSolo?: boolean;
  costReductionPerAllyDiedThisTurn?: number;
  passiveTrigger?: 'on_ally_shield_break' | 'on_enemy_frozen';
  attack?: number; health?: number; keywords: Keyword[]; overload?: number; targetSpec: TargetSpec;
  /** 仅在没有合法目标时允许跳过目标效果。 */
  targetOptionalWhenEmpty?: boolean;
  onPlayEffects?: CardEffect[]; onDeathEffects?: CardEffect[]; aura?: { allyAtkBonus: number };
}
export interface DeckCardEntry { uid: string; defId: string; upgraded?: boolean }
export interface CardInstance extends DeckCardEntry { costModifier?: number; tempCostDiscountThisTurn?: number }
export interface BoardUnit {
  uid: string; defId: string; owner: Side; upgraded?: boolean;
  baseAttack: number; baseHealth: number; attack: number; health: number; maxHealth: number;
  keywords: Keyword[]; hasShield: boolean; hasTaunt: boolean; hasRush: boolean;
  summonedThisTurn: boolean; attacksRemaining: number; frozenTurns: number; auraAtkBonus: number;
  /** 冻结需要跳过的所属方回合；区分本回合施放与下一所属方回合。 */
  frozenOnTurn?: number;
  /** 当前提供给其他友方随从的攻击光环；与自身收到的 auraAtkBonus 分开。 */
  allyAtkAura?: number;
  /** 只读取场上实例的被动，移除后立即失效。 */
  passiveTrigger?: CardDef['passiveTrigger'];
}
export interface RelicDef { id: string; trigger: string; starterClass?: HeroClassId }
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
export interface BattleState {
  version: 1;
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
  | { type: 'BATTLE_ENDED'; winner: Side; reason: string };
export interface BattleResult { state: BattleState; events: GameEvent[] }
export interface BattleStats { playerHp: number; cardsPlayed: number; turns: number; encounteredCardIds: string[] }
export type RewardArchetype = 'swarm' | 'defense' | 'control' | 'data';
export interface RewardOffer {
  rerollsRemaining: number; quizAnswered?: boolean; quizCorrect?: boolean;
  /** 卡包重随次数只影响卡包种子，遗物选项保持稳定。 */
  rerollCount?: number;
  /** 本轮奖励从首次展示到当前卡包的去重记录。 */
  seenCardIds?: string[];
  /** 仅保留迁移时尚未领取的旧奖励序列。 */
  generation?: 'legacy-v3';
  draftMode?: 'single' | 'synergy_pack';
  cardPacks: { slotKind?: DraftSlotKind; archetype: RewardArchetype; cardIds: string[] }[];
  relicIds: string[]; cardPicked: boolean; relicPicked: boolean;
}
export type MapNodeType = 'battle' | 'elite' | 'event' | 'camp' | 'boss';
export interface MapNode {
  id: string; layer: number; act: 1 | 2 | 3 | 4; type: MapNodeType; nextIds: string[];
  encounterId?: string; eventId?: string;
  /** 高层普通战的额外生命与起始能量。 */
  empowered?: boolean;
}
export interface RunMap { campaignId: CampaignId; layoutVersion?: 3 | 4 | 5 | 6 | 7; nodes: MapNode[]; startNodeId: string }
export type BattleModifier =
  | { kind: 'weaken_enemy_hp'; amount: number; sourceEventId: string }
  | { kind: 'strip_enemy_card'; defId: string; sourceEventId: string }
  | { kind: 'player_start_armor' | 'player_start_draw'; amount: number; sourceEventId: string };
export type EventEffect =
  | { type: 'next_battle_modifier'; modifier: BattleModifier }
  | { type: 'heal' | 'lose_hp' | 'upgrade_random'; amount: number }
  | { type: 'gain_relic' }
  | { type: 'remove_card' | 'add_card'; defId: string };
export interface EventOption { id: string; isOptimalDiagnosis?: boolean; effects: EventEffect[] }
export interface EventDef { id: string; kind?: 'decision' | 'diagnostic'; options: EventOption[] }
export interface RunState {
  campaignId: CampaignId;
  nextBattleModifiers?: BattleModifier[];
  lastEventOutcome?: { eventId: string; optionId: string; isOptimal?: boolean; appliedModifiers?: BattleModifier[] };
  /** 累计战斗回合用于战役最快通关记录。 */
  totalBattleTurns?: number;
  version: 2; seed: number; stage: number; playerHp: number; playerMaxHp: number;
  deck: DeckCardEntry[]; relicIds: string[];
  /** 旧存档省略时分别采用 concurrency 和 0。 */
  classId?: HeroClassId; ascensionLevel?: number;
  status: 'map' | 'in_battle' | 'reward' | 'event' | 'camp' | 'victory' | 'defeat';
  map: RunMap;
  /** 已选择的连通路径；当前节点始终为路径末项，返回地图后也保留。 */
  visitedNodeIds: string[]; currentNodeId?: string;
  /** 单调递增，移除卡牌后也不复用 uid。 */
  nextCardUid: number;
  rewardOffer?: RewardOffer; lastBattleQuizCorrect?: boolean; lastQuizRerollConverted?: true; lastBattleStats?: BattleStats;
  encounteredCardIds: string[]; defeatedEncounterIds: string[];
}
