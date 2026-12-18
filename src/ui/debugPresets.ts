import { createV4RunMap } from '../engine/legacy';
import {
  ALL_KEYWORDS,
  BOSS_VARIANTS,
  CAMPAIGNS,
  CARDS_BY_ID,
  ENCOUNTERS,
  ENCOUNTERS_BY_ID,
  EVENTS_BY_ID,
  HERO_CLASS_IDS,
  MAX_ASCENSION_LEVEL,
  applyCampHeal,
  chooseMapNode,
  createNewRun,
  getEffectiveCardDef,
  getEventDef,
  getReleaseDrillTempChoices,
  getRulesVersion,
  hasSystemLoad,
  leaveLab,
  leaveMarket,
  pickRewardRelic,
  resolveBattleOutcome,
  resolveEventChoice,
  selectAdaptiveMode,
  skipReward,
  startCurrentBattle,
  type BattleState,
  type BoardUnit,
  type CampaignId,
  type CardInstance,
  type EncounterDef,
  type HeroClassId,
  type Keyword,
  type RunState,
  type Side,
} from '../engine';
import { DEBUG_FX_KINDS, type DebugFxKind } from '../renderer/debugFx';
import voiceManifest from '../renderer/voice-manifest.json';
import type { ThemePack } from '../themes/types';

export type DebugScene = 'home' | 'map' | 'battle1' | 'battle4' | 'battle6' | 'battle8' | 'camp' | 'event' | 'market' | 'lab' | 'reward' | 'victory';
export interface DebugSceneState { run: RunState | null; battle?: BattleState; screen: 'home' | 'run' }
export interface DebugContextOptions {
  classId?: HeroClassId;
  ascensionLevel?: number;
  campaignId?: CampaignId;
}

export const DEBUG_VISUAL_STATE_TAGS = [
  'comboReady',
  'buffedAttack',
  'aura',
  'bossPhaseTwo',
  'lowHp',
  'fullHand',
] as const;
export type DebugVisualStateTag = (typeof DEBUG_VISUAL_STATE_TAGS)[number];

export interface DebugBattlePreset {
  id: string;
  label: string;
  description: string;
  coveredKeywords: readonly Keyword[];
  coveredStates: readonly DebugVisualStateTag[];
  build: (options?: DebugContextOptions) => DebugSceneState;
}

/** 所有动效类型均由 DEBUG_FX_KINDS 驱动，新增特效类型时编译期与单测同步强制补齐中文标签。 */
export const DEBUG_FX_LABELS: Readonly<Record<DebugFxKind, string>> = {
  attackHitstop: '攻击顿帧',
  heavySlam: '重砸冲击',
  armorGain: '护甲增长',
  shieldBreak: '护盾破裂',
  freeze: '冻结',
  shatter: '碎冰',
  heal: '治疗',
  aoeLightning: '全场雷击',
  legendary: '传说演出 · 轮换',
  epic: '史诗演出 · 轮换',
  enemyReveal: '敌方亮牌',
  rollback: '一键回滚',
  frostNova: '全场冰封',
  bossSpeech: 'Boss 台词',
  bossPhase2: 'Boss 二阶段',
  playerBreakout: '己方破框大招',
  enemyBreakout: '敌方破框技能',
  frameCrack: '边框受击裂纹',
  frameShatter: 'Boss 碎框过载',
  finisher: '终结爆发',
  turnPlayer: '玩家回合',
  turnEnemy: '敌方回合',
  cardDraw: '抽牌弧线',
  relicPulse: '插件脉冲',
  gadgetTurbine: '涡轮彩蛋',
  gadgetScope: '示波器彩蛋',
};

// Debug 模块按需加载。分组只建立一次，定时刷新的音频面板只渲染当前角色的选项。
const cueTitles: Record<string, string> = {
  intro: '登场', select: '出征', skill: '技能', lowHp: '残血', heavyHit: '重击', phase2: '二阶段',
  tap: '轻拍', quip: '闲聊', tease: '连点', frenzy: '高频连点',
  sit_enemy_crisis: '敌方危急', sit_player_crisis: '我方危急', sit_player_dominating: '我方优势', sit_hand_stuck: '卡手',
};
const roleLines = new Map<string, { cue: string; text: string; label: string }[]>();
for (const [key, { text }] of Object.entries(voiceManifest)) {
  const [id, cue] = key.split('/');
  const lines = roleLines.get(id) ?? [];
  const title = cue.startsWith('leg_') ? '传说法术' : cue.startsWith('tac_') ? '战术'
    : cue.startsWith('camp_') ? '营地' : cue.startsWith('emote_') ? '互动'
    : cue.startsWith('legendary_drop') ? '开箱' : cue === 'victory_boss' ? '胜利' : cue === 'banter_reply' ? '回应'
    : id === 'system' ? '操作提示' : cueTitles[cue.replace(/_\d+$/, '')] ?? '轻拍';
  lines.push({ cue, text, label: title + ' · ' + text });
  roleLines.set(id, lines);
}

export function getDebugVoices(theme: ThemePack) {
  const roles = [
    { id: 'knight', label: '地鼠骑士' },
    { id: 'system', label: '机房中枢系统' },
    { id: 'card', label: '卡牌登场' }, { id: 'card_atk', label: '随从攻击' },
    ...HERO_CLASS_IDS.map(id => ({ id, label: '职业 · ' + theme.heroClasses[id].name })),
    ...ENCOUNTERS.map(({ id, tier }) => ({
      id, label: (tier === 'boss' ? '首领' : tier === 'elite' ? '精英' : '普通') + ' · ' + theme.encounters[id].name,
    })),
  ];
  return roles.flatMap(role => {
    const group = roleLines.get(role.id);
    const lines = role.id === 'card' || role.id === 'card_atk'
      ? group?.map(line => ({ ...line, label: theme.cards[line.cue].name + ' · ' + line.text }))
      : group;
    return lines ? [{ ...role, lines }] : [];
  });
}

export const DEBUG_ASCENSION_LEVELS = Array.from({ length: MAX_ASCENSION_LEVEL + 1 }, (_, i) => i);
export function debugAscensionLabel(level: number): string {
  return level === 0 ? '标准难度' : `压测 ${level} 级`;
}
export { ALL_KEYWORDS, HERO_CLASS_IDS };

function pathToNode(run: RunState, targetId: string): string[] {
  const walk = (id: string): string[] => {
    if (id === run.map.startNodeId) return [id];
    const parent = run.map.nodes.find(n => n.nextIds.includes(id));
    return parent ? [...walk(parent.id), id] : [id];
  };
  return walk(targetId);
}

function advanceRunToNode(runInput: RunState, targetId: string): RunState {
  let run = runInput;
  for (const id of pathToNode(run, targetId)) {
    run = chooseMapNode(run, id);
    if (id === targetId) break;
    if (run.status === 'in_battle') {
      run = startCurrentBattle(run).run;
      run = resolveBattleOutcome(run, 'player', {
        playerHp: run.playerHp,
        turns: 3,
        cardsPlayed: 4,
        encounteredCardIds: run.encounteredCardIds,
      });
      if (run.rewardOffer) {
        run = skipReward(run);
        if (run.rewardOffer) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]);
      }
    } else if (run.status === 'camp') {
      run = applyCampHeal(run);
    } else if (run.status === 'market') {
      run = leaveMarket(run);
    } else if (run.status === 'lab') {
      run = leaveLab(run);
    } else if (run.status === 'event') {
      const eventId = run.map.nodes.find(n => n.id === id)!.eventId!;
      const def = getEventDef(eventId, getRulesVersion(run));
      const safe = def.options.findIndex(o => o.effects.every(e =>
        e.type !== 'lose_hp' && e.type !== 'remove_card' && e.type !== 'remove_chosen_card' &&
        e.type !== 'spend_budget' && e.type !== 'upgrade_chosen_card' && e.type !== 'choose_temp_upgraded_card' &&
        !(e.type === 'add_timed_effect' && e.requiresTargetCard)));
      if (safe >= 0) {
        run = resolveEventChoice(run, safe);
      } else {
        const tempChoice = getReleaseDrillTempChoices(run, id)[0];
        run = resolveEventChoice(run, 0, run.deck[0]?.uid, tempChoice);
      }
    }
  }
  return run;
}

/** 构造任意指定遭遇的合法调试对局：优先沿当前十层战役星图直达，仅对历史遗留遭遇回退兼容地图，确保 100% 满足 isRunState 契约。 */
export function createDebugEncounter(
  encounterId: string,
  options: DebugContextOptions & { phaseTwo?: boolean } = {},
): DebugSceneState {
  const encounter = ENCOUNTERS_BY_ID[encounterId];
  if (!encounter) throw new Error(`Unknown debug encounter: ${encounterId}`);
  const campaignWithEncounter = options.campaignId && Object.values(CAMPAIGNS.find(c => c.id === options.campaignId)!.encounterByLayer).includes(encounterId)
    ? options.campaignId
    : CAMPAIGNS.find(c => Object.values(c.encounterByLayer).includes(encounterId))?.id;
  let run = createNewRun(20261212, {
    campaignId: campaignWithEncounter ?? options.campaignId ?? 'campaign_genesis',
    classId: options.classId ?? 'concurrency',
    ascensionLevel: options.ascensionLevel ?? 0,
    debug: true,
  });
  let targetNode = run.map.nodes.find(n => n.encounterId === encounterId);
  if (!targetNode) {
    // 兼容历史遗留遭遇（如 enc_4_avalanche、深渊随机未抽中精英）：同步对齐 map.campaignId 保持 validMap 严格通过。
    run.map = createV4RunMap(run.seed);
    run.campaignId = run.map.campaignId;
    targetNode = run.map.nodes.find(n => n.encounterId === encounterId);
  }
  if (!targetNode) throw new Error(`No reachable map node for debug encounter: ${encounterId}`);
  run = advanceRunToNode(run, targetNode.id);
  const started = startCurrentBattle(run);
  const battle = started.state;
  battle.mulliganDone = true;
  if (options.phaseTwo && encounter.hasPhaseTwo) {
    const threshold = battle.enemyPhaseTwoHpThreshold ?? encounter.phaseTwoHpThreshold ?? Math.ceil(encounter.maxHp / 2);
    battle.enemy.hp = Math.min(battle.enemy.hp, Math.max(1, threshold));
    battle.enemyPhaseTwoTriggered = true;
    if (encounter.phaseTwoStyle === 'abyss_adaptive') battle.enemyAdaptiveMode = selectAdaptiveMode(battle);
  }
  return { run: started.run, battle, screen: 'run' };
}

/** 自动从引擎遭遇表与战役表派生所有 Boss 与精英压测清单，后续版本新增 Boss 自动出现。 */
export function getDebugBossAndEliteEncounters(): { bosses: EncounterDef[]; elites: EncounterDef[] } {
  const bossIds = new Set<string>(CAMPAIGNS.map(c => c.encounterByLayer.l10Boss));
  const eliteIds = new Set<string>(CAMPAIGNS.flatMap(c => [c.encounterByLayer.l4Elite, c.encounterByLayer.l7Elite]));
  const bosses: EncounterDef[] = [];
  const elites: EncounterDef[] = [];
  for (const enc of ENCOUNTERS) {
    if (bossIds.has(enc.id) || enc.hasPhaseTwo || enc.stage >= 8) bosses.push(enc);
    else if (eliteIds.has(enc.id) || enc.isElite) elites.push(enc);
  }
  return { bosses, elites };
}

/** 兼容既有快捷场景演示，底层统一使用当前十层战役地图与真实引擎契约。 */
export function createDebugScene(scene: DebugScene, options: DebugContextOptions = {}): DebugSceneState {
  if (scene === 'home') return { run: null, screen: 'home' };
  const campaignId = options.campaignId ?? 'campaign_genesis';
  if (scene === 'map') {
    const run = createNewRun(20261212, { campaignId, classId: options.classId, ascensionLevel: options.ascensionLevel, debug: true });
    return { run, screen: 'run' };
  }
  const encounterMap: Partial<Record<DebugScene, string>> = {
    battle1: 'enc_1_script',
    battle4: 'enc_4_avalanche',
    battle6: 'enc_elite_split_brain',
    battle8: 'enc_5_spike',
  };
  if (encounterMap[scene]) return createDebugEncounter(encounterMap[scene]!, options);

  let run = createNewRun(20261212, {
    campaignId: scene === 'victory' ? 'campaign_incident' : campaignId,
    classId: options.classId,
    ascensionLevel: options.ascensionLevel,
    debug: true,
  });
  const targetNode = scene === 'camp'
    ? run.map.nodes.find(n => n.type === 'camp')!
    : scene === 'market'
      ? run.map.nodes.find(n => n.type === 'market')!
      : scene === 'lab'
        ? run.map.nodes.find(n => n.type === 'lab')!
        : scene === 'event'
          ? run.map.nodes.find(n => n.type === 'event' && n.eventId && EVENTS_BY_ID[n.eventId].kind !== 'diagnostic')!
          : scene === 'victory'
            ? run.map.nodes.find(n => n.type === 'boss')!
            : run.map.nodes.find(n => n.id === run.map.startNodeId)!;
  run = advanceRunToNode(run, targetNode.id);
  if (scene === 'market' || scene === 'lab') {
    run.budget = Math.max(run.budget ?? 0, 16);
    if (run.marketState) run.marketState.entryBudget = run.budget;
    return { run, screen: 'run' };
  }
  if (scene === 'camp' || scene === 'event') return { run, screen: 'run' };
  const started = startCurrentBattle(run);
  return {
    run: resolveBattleOutcome(started.run, 'player', {
      playerHp: started.state.player.hp,
      turns: 8,
      cardsPlayed: 12,
      encounteredCardIds: started.run.encounteredCardIds,
    }),
    screen: 'run',
  };
}

/** 四章演示沿合法十层路径到达诊断房或星图，全部变化保留在调试内存。 */
export function createDebugCampaign(
  campaignId: CampaignId,
  diagnostic = false,
  options: Omit<DebugContextOptions, 'campaignId'> = {},
): DebugSceneState {
  let run = createNewRun(20261212, {
    campaignId,
    classId: options.classId,
    ascensionLevel: options.ascensionLevel,
    debug: true,
  });
  if (!diagnostic) return { run, screen: 'run' };
  const target = run.map.nodes.find(node => node.eventId && EVENTS_BY_ID[node.eventId].kind === 'diagnostic')!;
  run = advanceRunToNode(run, target.id);
  return { run, screen: 'run' };
}

function makeDebugUnit(
  battle: BattleState,
  defId: string,
  owner: Side,
  overrides: Partial<BoardUnit> = {},
): BoardUnit {
  const def = getEffectiveCardDef(defId, overrides.upgraded, getRulesVersion(battle));
  const attack = overrides.attack ?? def.attack ?? 2;
  const health = overrides.health ?? def.health ?? 3;
  const maxHealth = overrides.maxHealth ?? Math.max(health, def.health ?? health);
  return {
    uid: `entity_${battle.nextUid++}`,
    defId,
    owner,
    ...(overrides.upgraded !== undefined ? { upgraded: overrides.upgraded } : {}),
    baseAttack: def.attack ?? attack,
    baseHealth: def.health ?? maxHealth,
    attack,
    health,
    maxHealth,
    ...(def.passiveTrigger && { passiveTrigger: def.passiveTrigger }),
    ...(def.fsmEngine && hasSystemLoad(battle) ? { fsmState: overrides.fsmState ?? 'idle' } : {}),
    keywords: [...def.keywords],
    hasShield: overrides.hasShield ?? def.keywords.includes('shield'),
    hasTaunt: overrides.hasTaunt ?? def.keywords.includes('taunt'),
    hasRush: overrides.hasRush ?? def.keywords.includes('rush'),
    summonedThisTurn: overrides.summonedThisTurn ?? false,
    attacksRemaining: overrides.attacksRemaining ?? (owner === 'player' ? 1 : 0),
    frozenTurns: overrides.frozenTurns ?? 0,
    auraAtkBonus: overrides.auraAtkBonus ?? 0,
    ...((overrides.allyAtkAura ?? def.aura?.allyAtkBonus) !== undefined ? { allyAtkAura: overrides.allyAtkAura ?? def.aura?.allyAtkBonus } : {}),
  };
}

function makeDebugHandCard(battle: BattleState, defId: string, upgraded = false): CardInstance {
  if (!CARDS_BY_ID[defId]) throw new Error(`Unknown debug hand card: ${defId}`);
  return { uid: `entity_${battle.nextUid++}`, defId, ...(upgraded ? { upgraded } : {}) };
}

interface ArchetypeDemo {
  id: string;
  label: string;
  description: string;
  classId: HeroClassId;
  relicId: string;
  hand: string[];
  board: string[];
  armor?: number;
  frozenEnemy?: boolean;
}

const archetypeDemos: ArchetypeDemo[] = [
  {
    id: 'elastic_swarm', label: '弹性铺场扩容', classId: 'concurrency', relicId: 'relic_swarm_elastic_core',
    description: '先打出双节点，再部署扩容节点触发第三次召唤增益，最后施放灰度扇出。',
    hand: ['unit_onplay_spawn_2_1_1', 'unit_hpa_autoscaler_3_2_3', 'spell_canary_fanout_2', 'spell_team_buff_4'],
    board: [],
  },
  {
    id: 'ally_reclaim', label: '协程回收献祭', classId: 'concurrency', relicId: 'relic_reclaim_capacitor',
    description: '先回收带宕机效果的节点，观察抽牌、算力与清道夫费用，再打出清道夫。',
    hand: ['spell_graceful_drain_1', 'spell_graceful_drain_1', 'unit_gc_reaper_5_4_4', 'spell_spawn_two_3'],
    board: ['unit_rush_draw_2_2_1', 'unit_death_summon_4_3_3'],
  },
  {
    id: 'shield_counter', label: '破盾反击链', classId: 'resilience', relicId: 'relic_shield_prism_array',
    description: '用带盾节点攻击敌方前排，观察哨卫反击，再用回响重新获得护盾。',
    hand: ['spell_circuit_counter_3', 'spell_shield_all_3', 'unit_shield_reflector_3_2_4', 'spell_give_shield_heal_2'],
    board: ['unit_shield_reflector_3_2_4', 'unit_shield_2_2'],
  },
  {
    id: 'armor_burst', label: '叠甲重炮', classId: 'resilience', relicId: 'relic_armor_forge_coil',
    description: '先部署堡垒炮台叠甲清场，再施放护甲重炮，结束回合触发线圈。',
    hand: ['unit_taunt_heal_2_1_4', 'unit_fortress_bastion_5_3_7', 'spell_armor_slam_2', 'spell_reconcile_audit_4'],
    board: ['unit_shield_taunt_3_2_3'], armor: 4,
  },
  {
    id: 'frost_shatter', label: '冰冻碎甲终结', classId: 'ops', relicId: 'relic_cryo_resonance_lens',
    description: '直接施放零度事务碎裂，观察已冻结目标受伤、其余目标冻结和哨卫成长。',
    hand: ['spell_cryo_shatter_4', 'spell_debuff_draw_1', 'spell_freeze_dmg_2', 'spell_big_burst_6'],
    board: ['unit_frost_sentinel_2_2_3'], frozenEnemy: true,
  },
  {
    id: 'spell_chain', label: '连续指令脚本', classId: 'ops', relicId: 'relic_script_macro_engine',
    description: '先打出一张指令，再用热键脚本减费并抽牌，第三张指令触发宏引擎后部署执行器。',
    hand: ['spell_dmg_1_2', 'spell_pipeline_zero_0', 'spell_dmg_draw_2_1', 'spell_debuff_draw_1', 'unit_script_runner_3_2_3'],
    board: [],
  },
];

/** 预设中的手牌和场上节点都来自同一副演示卡组，切换牌库和征程详情时保持一致。 */
function archetypePreset(demo: ArchetypeDemo): DebugBattlePreset {
  const cards = [...demo.hand, ...demo.board];
  return {
    id: demo.id, label: demo.label, description: demo.description,
    coveredKeywords: [...new Set(cards.flatMap(id => CARDS_BY_ID[id].keywords))], coveredStates: [],
    build(options = {}) {
      const campaign = CAMPAIGNS.find(c => c.id === options.campaignId) ?? CAMPAIGNS[0];
      const scene = createDebugEncounter(campaign.encounterByLayer.l1, { ...options, classId: demo.classId });
      const run = scene.run!, battle = scene.battle!, own = battle.player;
      run.relicIds.push(demo.relicId);
      battle.relicIds = [...run.relicIds];
      const drawPile = run.deck.map(entry => entry.defId);
      for (const defId of cards) {
        const index = drawPile.indexOf(defId);
        if (index >= 0) drawPile.splice(index, 1);
        else run.deck.push({ uid: `card_${run.nextCardUid++}`, defId });
      }
      run.encounteredCardIds = [...new Set(run.deck.map(c => c.defId))];
      battle.turn = 19;
      own.energy = own.maxEnergy = 10;
      own.hp -= 5;
      if (demo.armor !== undefined) own.armor = demo.armor;
      own.hand = demo.hand.map(id => makeDebugHandCard(battle, id));
      own.board = demo.board.map(id => makeDebugUnit(battle, id, 'player'));
      own.deck = drawPile.map(id => makeDebugHandCard(battle, id));
      battle.enemy.board = [
        makeDebugUnit(battle, 'enemy_full_scan_2_1_4', 'enemy', { frozenTurns: demo.frozenEnemy ? 1 : 0 }),
        makeDebugUnit(battle, 'enemy_mem_leak_3_2_4', 'enemy'),
      ];
      return scene;
    },
  };
}

/**
 * 战场状态组合验收预设：
 * - 新增卡牌关键词、战斗状态或需要多回合才能凑齐的视觉态时，必须在此补充或更新对应预设。
 * - `debugSyncGuard.test.ts` 会自动校验所有关键词与核心战斗状态均被覆盖。
 */
export const DEBUG_BATTLE_PRESETS: readonly DebugBattlePreset[] = [
  ...archetypeDemos.map(archetypePreset),
  {
    id: 'status_showcase',
    label: '状态光效满编场',
    description: '一屏集齐可打出绿光、连击金光、嘲讽盾光、暖金护盾、加攻绿字、亡语/光环徽标与冻结态',
    coveredKeywords: ['taunt', 'shield', 'rush', 'onPlay', 'onDeath', 'freeze', 'overload'],
    coveredStates: ['comboReady', 'buffedAttack', 'aura'],
    build(options = {}) {
      const state = createDebugEncounter('enc_1_script', options);
      const battle = state.battle!;
      battle.turn = 4;
      battle.player.energy = 8;
      battle.player.maxEnergy = 8;
      battle.player.cardsPlayedThisTurn = 1;
      battle.player.cardsPlayedThisBattle = Math.max(1, battle.player.cardsPlayedThisBattle);
      battle.player.heroPowerUsedThisTurn = false;
      battle.player.heroPowerCooldownLeft = 0;
      battle.player.hand = [
        makeDebugHandCard(battle, 'unit_rush_1_1'),
        makeDebugHandCard(battle, 'spell_dmg_1_2'),
        makeDebugHandCard(battle, 'unit_onplay_freeze_3_2_4'),
        makeDebugHandCard(battle, 'spell_spawn_three_4'),
        makeDebugHandCard(battle, 'unit_shield_taunt_3_2_3', true),
      ];
      battle.player.board = [
        makeDebugUnit(battle, 'unit_shield_taunt_3_2_3', 'player', { hasTaunt: true, hasShield: true, attack: 3, auraAtkBonus: 1, attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_aura_atk_3_2_3', 'player', { attack: 4, baseAttack: 2, allyAtkAura: 1, attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_death_buff_4_3_4', 'player', { attack: 4, auraAtkBonus: 1, attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_rush_draw_2_2_1', 'player', { hasRush: true, frozenTurns: 1, attacksRemaining: 0 }),
      ];
      battle.enemy.board = [
        makeDebugUnit(battle, 'enemy_lock_table_tx_4_2_6', 'enemy', { hasTaunt: true, health: 4, maxHealth: 6 }),
        makeDebugUnit(battle, 'enemy_mem_leak_3_2_4', 'enemy', { health: 2, maxHealth: 4 }),
      ];
      return state;
    },
  },
  {
    id: 'boss_phase2_showcase',
    label: 'Boss 二阶段压测场',
    description: '直达所选战役终局 Boss 半血二阶段，验证二阶段裂隙红光、重压配乐与残局攻防',
    coveredKeywords: ['taunt', 'shield', 'onDeath'],
    coveredStates: ['bossPhaseTwo'],
    build(options = {}) {
      const campaign = CAMPAIGNS.find(c => c.id === options.campaignId) ?? CAMPAIGNS[2];
      const bossId = ENCOUNTERS_BY_ID[campaign.encounterByLayer.l10Boss]?.hasPhaseTwo
        ? campaign.encounterByLayer.l10Boss
        : 'enc_5_spike';
      const state = createDebugEncounter(bossId, { ...options, phaseTwo: true });
      const battle = state.battle!;
      battle.turn = 6;
      battle.player.energy = 10;
      battle.player.maxEnergy = 10;
      battle.player.armor = 4;
      battle.player.board = [
        makeDebugUnit(battle, 'unit_shield_taunt_3_2_3', 'player', { hasTaunt: true, hasShield: true, attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_death_buff_4_3_4', 'player', { attacksRemaining: 1 }),
      ];
      battle.enemy.board = [
        makeDebugUnit(battle, 'enemy_split_pulse_5_4_5', 'enemy', { hasShield: true }),
      ];
      return state;
    },
  },
  {
    id: 'boundary_stress',
    label: '边界压测：满手牌·残血·过载',
    description: '8 张满手牌扇形、6 血红边预警、过载锁晶与 5 随从满场排布压力验收',
    coveredKeywords: ['overload', 'taunt', 'rush'],
    coveredStates: ['lowHp', 'fullHand'],
    build(options = {}) {
      const state = createDebugEncounter('enc_elite_split_brain', options);
      const battle = state.battle!;
      battle.turn = 7;
      battle.player.hp = 6;
      battle.player.energy = 7;
      battle.player.maxEnergy = 9;
      battle.player.lockedEnergyThisTurn = 2;
      battle.player.lockedEnergyNextTurn = 1;
      battle.player.heroPowerUsedThisTurn = false;
      battle.player.heroPowerCooldownLeft = 0;
      battle.player.hand = [
        makeDebugHandCard(battle, 'unit_rush_1_1'),
        makeDebugHandCard(battle, 'spell_dmg_1_2'),
        makeDebugHandCard(battle, 'unit_shield_taunt_3_2_3'),
        makeDebugHandCard(battle, 'unit_aura_atk_3_2_3'),
        makeDebugHandCard(battle, 'spell_freeze_dmg_2'),
        makeDebugHandCard(battle, 'spell_spawn_three_4'),
        makeDebugHandCard(battle, 'unit_death_buff_4_3_4'),
        makeDebugHandCard(battle, 'spell_instant_rollback_2', true),
      ];
      battle.player.board = [
        makeDebugUnit(battle, 'unit_rush_1_1', 'player', { attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_shield_taunt_3_2_3', 'player', { hasTaunt: true, hasShield: true, attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_aura_atk_3_2_3', 'player', { allyAtkAura: 1, attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_death_buff_4_3_4', 'player', { attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_rush_draw_2_2_1', 'player', { hasRush: true, attacksRemaining: 1 }),
      ];
      return state;
    },
  },
  {
    id: 'load_rework_lab',
    label: '系统负载：高载与四卡演示',
    description: '负载 6/10、已就绪状态机、同攻/增益双目标 CAS、幂等印记与 TCC 三重奏可复现场景',
    coveredKeywords: ['shield', 'freeze'],
    coveredStates: ['buffedAttack'],
    build(options = {}) {
      const state = createDebugEncounter('enc_4_avalanche', options);
      const battle = state.battle!;
      battle.turn = 5;
      battle.player.energy = 10;
      battle.player.maxEnergy = 10;
      battle.player.cardsPlayedThisTurn = 1;
      battle.player.cardsPlayedThisBattle = Math.max(battle.player.cardsPlayedThisBattle, 4);
      battle.player.heroPowerUsedThisTurn = false;
      battle.player.heroPowerCooldownLeft = 0;
      if (battle.load) {
        battle.load.value = 6;
        battle.load.classBonusUsed = false;
        battle.load.playedDefIds = ['unit_rush_1_1'];
        battle.load.idempotentActive = false;
        battle.load.pendingTransactions = [];
      }
      battle.player.hand = [
        makeDebugHandCard(battle, 'spell_idempotent_3', true),
        makeDebugHandCard(battle, 'spell_tcc_combo_5'),
        makeDebugHandCard(battle, 'spell_cas_buff_1'),
        makeDebugHandCard(battle, 'spell_cas_buff_1', true),
        makeDebugHandCard(battle, 'unit_fsm_dispatcher_5_4_5'),
        makeDebugHandCard(battle, 'unit_rush_1_1'),
      ];
      battle.player.board = [
        makeDebugUnit(battle, 'unit_van_2_3', 'player', { attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_van_2_3', 'player', { attack: 4, attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'ready', hasShield: true, attacksRemaining: 1 }),
      ];
      battle.enemy.board = [
        makeDebugUnit(battle, 'enemy_full_scan_2_1_4', 'enemy', { hasTaunt: true, frozenTurns: 1, attacksRemaining: 0 }),
        makeDebugUnit(battle, 'enemy_mem_leak_3_2_4', 'enemy'),
      ];
      return state;
    },
  },
  {
    id: 'load_meltdown_10',
    label: '系统负载：满载 10 熔断预警',
    description: '负载 10/10 满载态、待确认 TCC 事务与护甲抵扣熔断预览验证',
    coveredKeywords: ['shield'],
    coveredStates: ['lowHp'],
    build(options = {}) {
      const state = createDebugEncounter('enc_5_spike', options);
      const battle = state.battle!;
      battle.turn = 6;
      battle.player.hp = 6;
      battle.player.armor = 1;
      battle.player.energy = 6;
      battle.player.maxEnergy = 8;
      battle.player.cardsPlayedThisTurn = 2;
      battle.player.cardsPlayedThisBattle = Math.max(battle.player.cardsPlayedThisBattle, 6);
      battle.player.spellsPlayedThisTurn = 1;
      battle.player.discardPile = [{ uid: `entity_${battle.nextUid++}`, defId: 'spell_tcc_combo_5', ...(getRulesVersion(battle) >= 2 ? { playedTurn: 6 } : {}) }];
      battle.player.heroPowerUsedThisTurn = false;
      battle.player.heroPowerCooldownLeft = 0;
      if (battle.load) {
        battle.load.value = 10;
        battle.load.classBonusUsed = false;
        battle.load.playedDefIds = ['spell_tcc_combo_5'];
        battle.load.pendingTransactions = [{ upgraded: false }];
      }
      battle.player.hand = [
        makeDebugHandCard(battle, 'spell_cas_buff_1', true),
        makeDebugHandCard(battle, 'spell_idempotent_3', true),
        makeDebugHandCard(battle, 'unit_rush_1_1'),
      ];
      battle.player.board = [
        makeDebugUnit(battle, 'unit_van_2_3', 'player', { attack: 4, attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_shield_2_2', 'player', { hasShield: true, attacksRemaining: 1 }),
      ];
      battle.enemy.board = [
        makeDebugUnit(battle, 'enemy_mem_leak_3_2_4', 'enemy'),
      ];
      return state;
    },
  },
  {
    id: 'wave2_variant_challenge',
    label: 'Wave 2：配置二 · 首领变体 · 极限压测',
    description: '并发回收配置 + 洪峰持续变体 + 极限压测（初始负载 5 / 熔断 5）全量高光复现场景',
    coveredKeywords: ['onDeath', 'rush', 'shield'],
    coveredStates: ['comboReady', 'bossPhaseTwo'],
    build(options = {}) {
      const base = createDebugEncounter('enc_5_spike', { ...options, phaseTwo: true });
      const run = createNewRun(20261218, {
        campaignId: 'campaign_incident',
        classId: options.classId ?? 'concurrency',
        loadoutId: options.classId === 'resilience'
          ? 'resilience_counter'
          : options.classId === 'ops'
            ? 'ops_script'
            : 'concurrency_recycle',
        bossVariantId: BOSS_VARIANTS.find(v => v.encounterId === 'enc_5_spike')?.id,
        challengeMode: 'extreme_load',
        ascensionLevel: options.ascensionLevel ?? 0,
        debug: true,
      });
      const bossNode = run.map.nodes.find(n => n.type === 'boss')!;
      const reached = advanceRunToNode(run, bossNode.id);
      const started = startCurrentBattle(reached);
      const battle = started.state;
      battle.mulliganDone = true;
      battle.turn = 6;
      battle.player.energy = 8;
      battle.player.maxEnergy = 9;
      battle.player.cardsPlayedThisTurn = 3;
      battle.player.cardsPlayedThisBattle = Math.max(battle.player.cardsPlayedThisBattle, 8);
      battle.enemy.hp = Math.max(1, Math.min(battle.enemy.hp, battle.enemyPhaseTwoHpThreshold ?? 18));
      battle.enemyPhaseTwoTriggered = true;
      if (battle.load) {
        battle.load.value = 8;
        battle.load.classBonusUsed = false;
      }
      battle.player.hand = [
        makeDebugHandCard(battle, 'unit_race_detector_2_2_2'),
        makeDebugHandCard(battle, 'unit_rush_1_1'),
        makeDebugHandCard(battle, 'spell_dmg_1_2'),
        makeDebugHandCard(battle, 'unit_rush_draw_2_2_1'),
        makeDebugHandCard(battle, 'spell_cas_buff_1'),
      ];
      battle.player.board = [
        makeDebugUnit(battle, 'unit_rush_draw_2_2_1', 'player', { attacksRemaining: 1 }),
        makeDebugUnit(battle, 'unit_race_detector_2_2_2', 'player', { hasShield: true, attacksRemaining: 1 }),
      ];
      battle.enemy.board = base.battle?.enemy.board ?? [
        makeDebugUnit(battle, 'enemy_mem_leak_3_2_4', 'enemy'),
      ];
      return { run: started.run, battle, screen: 'run' };
    },
  },
];

export { DEBUG_FX_KINDS };
