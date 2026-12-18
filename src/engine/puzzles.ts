import { CARDS_BY_ID, getEffectiveCardDef } from './cards';
import { ENCOUNTERS_BY_ID } from './encounters';
import { createBattle, createSeededRng, getLegalActions } from './reducer';
import type { BattleState, BoardUnit, HeroClassId, LoadoutId, PlayerAction, RulesVersion } from './types';

export interface PuzzleUnitSpec {
  readonly defId: string;
  readonly attack?: number;
  readonly health?: number;
  readonly attacksRemaining?: number;
  readonly hasShield?: boolean;
  readonly hasTaunt?: boolean;
  readonly frozenTurns?: number;
}

export interface Puzzle {
  readonly id: string;
  readonly encounterId: string;
  readonly name: string;
  readonly category: 'boss' | 'mechanic';
  readonly goalKind: 'lethal' | 'tcc_commit';
  readonly goalText: string;
  readonly hint: string;
  readonly insight: string;
  readonly allowEndTurn?: boolean;
  readonly rulesVersion?: RulesVersion;
  readonly classId?: HeroClassId;
  readonly loadoutId?: LoadoutId;
  readonly relicIds?: readonly string[];
  readonly initialLoad?: number;
  readonly playerHp: number;
  readonly enemyHp?: number;
  readonly energy?: number;
  readonly heroPowerReady?: boolean;
  readonly heroPowerFreeFirst?: boolean;
  readonly playerDeckIds?: readonly string[];
  readonly playerHandIds: readonly string[];
  readonly playerBoard: readonly PuzzleUnitSpec[];
  readonly enemyBoard?: readonly PuzzleUnitSpec[];
}

export const PUZZLES: readonly Puzzle[] = [
  {
    id: 'enc_boss_deadlock',
    encounterId: 'enc_boss_deadlock',
    name: '破锁',
    category: 'boss',
    goalKind: 'lethal',
    goalText: '一回合内击败首领',
    hint: '先让攻击最高的单位行动。它被冻住后，另外两位依然可以攻击。',
    insight: '打破循环等待的关键是释放占用的资源。先用掉即将被冻结的攻击机会，就能避免整条链路停住。',
    playerHp: 19,
    playerHandIds: [],
    playerBoard: [
      { defId: 'unit_rush_1_1', attack: 8 },
      { defId: 'unit_taunt_3_2_5', attack: 7 },
      { defId: 'unit_van_2_3', attack: 6 },
    ],
  },
  {
    id: 'enc_boss_partition',
    encounterId: 'enc_boss_partition',
    name: '双主',
    category: 'boss',
    goalKind: 'lethal',
    goalText: '一回合内击败首领',
    hint: '让一个单位先攻击首领，等两个嘲讽出现后，再打出群体伤害清除守卫。',
    insight: '出现双主时，清理旧副本还要配合仲裁。先看清分裂产生的两个目标，再一次清除它们。',
    playerHp: 19,
    playerHandIds: ['spell_aoe_3_2'],
    playerBoard: [
      { defId: 'unit_rush_1_1', attack: 10 },
      { defId: 'unit_taunt_3_2_5', attack: 9 },
    ],
  },
  {
    id: 'enc_5_spike',
    encounterId: 'enc_5_spike',
    name: '洪峰',
    category: 'boss',
    goalKind: 'lethal',
    goalText: '一回合内击败首领',
    hint: '转阶段会立即造成 2 点伤害。先打出手牌获得护甲，再进攻。',
    insight: '容量要在洪峰到来前预留。先准备足够的缓冲，才能承受流量突增。',
    playerHp: 2,
    playerHandIds: ['unit_taunt_heal_2_1_4'],
    playerBoard: [
      { defId: 'unit_rush_1_1', attack: 10 },
      { defId: 'unit_taunt_3_2_5', attack: 10 },
    ],
  },
  {
    id: 'enc_boss_abyss',
    encounterId: 'enc_boss_abyss',
    name: '反制',
    category: 'boss',
    goalKind: 'lethal',
    goalText: '一回合内击败首领',
    hint: '先用只有 1 点生命的单位进攻，再用群体伤害清掉嘲讽，最后让其余两位进攻。',
    insight: '当系统可能过载时，优先完成最容易中断的任务。保留后续处理能力，才能完成恢复。',
    playerHp: 19,
    playerHandIds: ['spell_aoe_3_2'],
    playerBoard: [
      { defId: 'unit_rush_1_1', attack: 6 },
      { defId: 'unit_taunt_3_2_5', attack: 10 },
      { defId: 'unit_van_2_3', attack: 6 },
    ],
  },
  {
    id: 'puzzle_load_critical',
    encounterId: 'enc_1_script',
    name: '临界调度',
    category: 'mechanic',
    goalKind: 'lethal',
    goalText: '利用负载区间与技能降载一回合斩杀',
    rulesVersion: 3,
    classId: 'concurrency',
    loadoutId: 'concurrency_default',
    relicIds: ['relic_class_concurrency'],
    initialLoad: 8,
    playerHp: 10,
    enemyHp: 8,
    energy: 3,
    heroPowerReady: true,
    heroPowerFreeFirst: true,
    playerDeckIds: ['unit_taunt_3_2_5', 'unit_taunt_3_2_5'],
    playerHandIds: ['spell_buff_2', 'spell_buff_2'],
    playerBoard: [{ defId: 'unit_van_2_3', attack: 4, health: 3 }],
    enemyBoard: [{ defId: 'enemy_full_scan_2_1_4', attack: 1, health: 1, hasTaunt: true }],
    hint: '当前负载为 8，直接出牌会跳过 6～9 高负载区。先用免费的英雄技能降载到 5 并派出 1/1 突袭清掉嘲讽，再连续强化主力节点触发高负载回能。',
    insight: '把系统负载精准控制在 6～9 区间，既能避开满载惩罚，又能白拿高吞吐回能打开原本不够费用的斩杀线。',
  },
  {
    id: 'puzzle_reclaim_drain',
    encounterId: 'enc_2_leak',
    name: '优雅回收',
    category: 'mechanic',
    goalKind: 'lethal',
    goalText: '通过牺牲、宕机、回能和清道夫一回合斩杀',
    rulesVersion: 3,
    classId: 'concurrency',
    loadoutId: 'concurrency_recycle',
    relicIds: ['relic_loadout_recycle'],
    initialLoad: 4,
    playerHp: 10,
    enemyHp: 6,
    energy: 4,
    heroPowerReady: false,
    playerDeckIds: ['unit_taunt_3_2_5', 'unit_taunt_3_2_5'],
    playerHandIds: ['spell_graceful_drain_1', 'unit_gc_reaper_5_4_4'],
    playerBoard: [
      { defId: 'unit_death_aoe_4_3_2', attack: 2, health: 2, attacksRemaining: 0 },
      { defId: 'unit_van_2_3', attack: 6, health: 3, attacksRemaining: 1 },
    ],
    enemyBoard: [{ defId: 'enemy_full_scan_2_1_4', attack: 1, health: 3, hasTaunt: true }],
    hint: '对带宕机群伤的友方节点使用「优雅下线」触发 2 点群伤并返还 1 算力，同时让清道夫减费至 4 费并入场补上最后 1 点群伤，为 6 攻主力清出直击路径。',
    insight: '主动回收即将退役的宕机节点，能把单一牺牲转化为群伤、降载、回能与减费的多重联动。',
  },
  {
    id: 'puzzle_ops_freeze',
    encounterId: 'enc_3_slow_query',
    name: '故障反灌',
    category: 'mechanic',
    goalKind: 'lethal',
    goalText: '选对冻结目标并触发运维高负载收益一回合斩杀',
    rulesVersion: 3,
    classId: 'ops',
    loadoutId: 'ops_default',
    relicIds: ['relic_class_ops'],
    initialLoad: 4,
    playerHp: 10,
    enemyHp: 8,
    energy: 3,
    heroPowerReady: false,
    playerDeckIds: ['unit_taunt_3_2_5', 'unit_taunt_3_2_5'],
    playerHandIds: ['spell_freeze_dmg_2', 'spell_dmg_1_2'],
    playerBoard: [{ defId: 'unit_van_2_3', attack: 6, health: 3, attacksRemaining: 1 }],
    enemyBoard: [
      { defId: 'enemy_full_scan_2_1_4', attack: 1, health: 4, hasTaunt: true },
      { defId: 'enemy_zombie_coro_1_2_1', attack: 2, health: 1 },
    ],
    hint: '先对 1/4 嘲讽施放冻结伤害指令：它会存活并处于冻结状态，正好在负载升至 6 时触发运维「故障反灌」对敌方英雄造成 2 点直伤；随后再用连击指令享冻结增伤补刀嘲讽。',
    insight: '故障反灌要求敌方场上保留存活的冻结节点。如果打在 1 血小兵上直接击杀，反而会错失高负载直伤与后续增伤。',
  },
  {
    id: 'puzzle_tcc_commit',
    encounterId: 'enc_1_script',
    name: '事务提交',
    category: 'mechanic',
    goalKind: 'tcc_commit',
    goalText: '安全提交待确认事务、清空敌方场面并避免满载熔断',
    allowEndTurn: true,
    rulesVersion: 3,
    classId: 'resilience',
    loadoutId: 'resilience_default',
    relicIds: [],
    initialLoad: 8,
    playerHp: 3,
    enemyHp: 10,
    energy: 7,
    heroPowerReady: true,
    playerDeckIds: ['unit_taunt_1_3', 'unit_taunt_1_3'],
    playerHandIds: ['spell_tcc_combo_5'],
    playerBoard: [
      { defId: 'unit_van_2_3', attack: 2, health: 3, attacksRemaining: 0 },
      { defId: 'unit_taunt_1_3', attack: 1, health: 3, attacksRemaining: 0 },
    ],
    enemyBoard: [
      { defId: 'enemy_zombie_coro_1_2_1', attack: 2, health: 1 },
      { defId: 'enemy_zombie_coro_1_2_1', attack: 2, health: 1 },
    ],
    hint: '直接打出 TCC 事务会让负载冲到 10，回合末反而触发「满载取消」与熔断。配合英雄技能降载 3 点，使回合结束时负载低于 10，即可安全提交事务强化全队并零伤进入下回合。',
    insight: '满载虽然可以用 TCC 取消换护甲兜底，但主动留出技能降温窗口，才能在清场的同时把分布式事务稳定提交。',
  },
];

function makeBoardUnit(state: BattleState, spec: PuzzleUnitSpec, owner: 'player' | 'enemy', rv: RulesVersion): BoardUnit {
  const card = getEffectiveCardDef(spec.defId, false, rv);
  const atk = spec.attack ?? card.attack ?? 1;
  const hp = spec.health ?? card.health ?? 1;
  const hasShield = spec.hasShield ?? card.keywords.includes('shield');
  const hasTaunt = spec.hasTaunt ?? card.keywords.includes('taunt');
  const hasRush = card.keywords.includes('rush');
  const keywords = [...new Set([
    ...card.keywords,
    ...(hasShield ? (['shield'] as const) : []),
    ...(hasTaunt ? (['taunt'] as const) : []),
  ])];
  return {
    uid: `entity_${state.nextUid++}`,
    defId: spec.defId,
    owner,
    baseAttack: card.attack ?? atk,
    baseHealth: card.health ?? hp,
    attack: atk,
    health: hp,
    maxHealth: hp,
    keywords,
    hasShield,
    hasTaunt,
    hasRush,
    ...(card.passiveTrigger ? { passiveTrigger: card.passiveTrigger } : {}),
    summonedThisTurn: false,
    attacksRemaining: spec.attacksRemaining ?? (owner === 'player' ? 1 : 0),
    frozenTurns: spec.frozenTurns ?? 0,
    auraAtkBonus: 0,
  };
}

/** 每次从固定种子重建独立战斗。练习没有征程、奖励、未知抽牌和敌方自动回合。 */
export function createPuzzle(puzzle: Puzzle): BattleState {
  const def = ENCOUNTERS_BY_ID[puzzle.encounterId];
  const rv: RulesVersion = puzzle.rulesVersion ?? 0;
  const classId: HeroClassId = puzzle.classId ?? 'concurrency';
  const { state } = createBattle(def, {
    rng: createSeededRng(50),
    rulesVersion: rv,
    playerClassId: classId,
    ...(rv >= 3 && puzzle.loadoutId ? { playerLoadoutId: puzzle.loadoutId } : {}),
    relicIds: puzzle.relicIds ? [...puzzle.relicIds] : [],
  });
  state.turn = 9;
  state.mulliganDone = true;
  state.enemy.hp = puzzle.enemyHp ?? (def.phaseTwoHpThreshold! + 1);
  state.enemy.armor = 0;
  state.enemy.hand = [];
  state.enemy.deck = [{ uid: `entity_${state.nextUid++}`, defId: 'enemy_zombie_coro_1_2_1' }];
  state.player.deck = (puzzle.playerDeckIds ?? []).map(defId => ({ uid: `entity_${state.nextUid++}`, defId }));
  state.player.hand = puzzle.playerHandIds.map(defId => ({ uid: `entity_${state.nextUid++}`, defId }));
  state.player.maxEnergy = 9;
  state.player.energy = puzzle.energy ?? puzzle.playerHandIds.reduce((sum, id) => sum + CARDS_BY_ID[id].cost, 0);
  state.player.heroPowerUsedThisTurn = !puzzle.heroPowerReady;
  state.player.heroPowerUsedThisBattle = !puzzle.heroPowerFreeFirst;
  state.player.hp = puzzle.playerHp;
  state.player.armor = 0;
  state.player.cardsPlayedThisTurn = 0;
  state.player.cardsPlayedThisBattle = 0;
  state.player.spellsPlayedThisTurn = 0;
  state.player.unitsDiedThisTurn = 0;
  state.player.unitsPlayedThisTurn = 0;
  state.player.unitsSummonedThisTurn = 0;
  if (state.load && puzzle.initialLoad !== undefined) {
    state.load.value = puzzle.initialLoad;
    state.load.classBonusUsed = false;
    state.load.playedDefIds = [];
    state.load.idempotentActive = false;
    state.load.pendingTransactions = [];
  }
  if (state.liveStats && state.load) {
    state.liveStats.peakLoad = state.load.value;
    state.liveStats.meltdownCount = 0;
  }
  state.player.board = puzzle.playerBoard.map(spec => makeBoardUnit(state, spec, 'player', rv));
  state.enemy.board = (puzzle.enemyBoard ?? []).map(spec => makeBoardUnit(state, spec, 'enemy', rv));
  return state;
}

/** 使用引擎 getLegalActions 返回当前残局全部合法行动（合并等价随从落位，保留全部真实目标选择）。 */
export function getPuzzleLegalMoves(puzzle: Puzzle, state: BattleState): PlayerAction[] {
  if (state.phase !== 'playing' || state.activeSide !== 'player') return [];
  return getLegalActions(state).filter(action => {
    if (action.type === 'END_TURN') return !!puzzle.allowEndTurn;
    if (action.type === 'PLAY_CARD' && action.position !== undefined && action.position !== 0) return false;
    return true;
  });
}

/** 评估残局当前是通关、失败还是进行中。 */
export function checkPuzzleOutcome(puzzle: Puzzle, state: BattleState): 'win' | 'fail' | 'ongoing' {
  if (puzzle.goalKind === 'tcc_commit') {
    if (state.phase === 'ended' || state.turn > 9 || state.activeSide !== 'player') {
      const committed =
        state.player.hp > 0 &&
        state.enemy.board.length === 0 &&
        state.player.board.length === puzzle.playerBoard.length &&
        state.player.board.every(u => u.attack >= u.baseAttack + 1) &&
        (state.liveStats?.meltdownCount ?? 0) === 0;
      return committed ? 'win' : 'fail';
    }
    return 'ongoing';
  }
  if (state.winner === 'player') return 'win';
  if (state.phase === 'ended' || state.activeSide !== 'player') return 'fail';
  const moves = getPuzzleLegalMoves(puzzle, state);
  return moves.length === 0 ? 'fail' : 'ongoing';
}

/** 兼容旧单测：汇总每个场上单位与首张手牌的可选合法动作。 */
export function puzzleActions(state: BattleState) {
  const actions = getLegalActions(state).filter(a => a.type !== 'PLAY_CARD' || a.position === undefined || a.position === 0);
  const attacks = actions.filter((a): a is Extract<PlayerAction, { type: 'ATTACK' }> => a.type === 'ATTACK');
  return {
    attacks: state.player.board.map(unit => {
      const legal = attacks.filter(a => a.attackerUid === unit.uid);
      return legal.find(a => a.target.kind === 'hero') ?? legal[0];
    }),
    card: actions.find((a): a is Extract<PlayerAction, { type: 'PLAY_CARD' }> => a.type === 'PLAY_CARD'),
    heroPower: actions.find((a): a is Extract<PlayerAction, { type: 'USE_HERO_POWER' }> => a.type === 'USE_HERO_POWER'),
    all: actions,
  };
}
