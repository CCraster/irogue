import { describe, expect, it } from 'vitest';
import { advise } from '../advisor';
import {
  applyCampHeal,
  applyLabRemove,
  BOSS_VARIANTS,
  BOSS_VARIANTS_BY_CAMPAIGN,
  buildMarketInventory,
  buildRunStoryRecap,
  buyMarketRemove,
  CAMPAIGNS,
  CHALLENGE_MODES,
  chooseAiAction,
  chooseMapNode,
  compareDailyResults,
  createInitialBattleLiveStats,
  createNewRun,
  createSeededRng,
  CURRENT_RULES_VERSION,
  findLethal,
  getBattleBudgetReward,
  getCardCost,
  getCardRemovePrice,
  getDailyChallengeSpec,
  getDefaultLoadoutId,
  getLoadoutsForClass,
  getMarketRemovePrice,
  getStartBudget,
  isBattleState,
  isLoadoutUnlocked,
  isRunState,
  LOAD_EXTREME_MELTDOWN_DAMAGE,
  LOAD_EXTREME_START,
  LOADOUTS,
  mergeBattleStatsIntoRun,
  previewEndTurnLoadOutcome,
  recordBattleEventsToLiveStats,
  reduceBattle,
  resolveBattleOutcome,
  runAiTurn,
  skipCamp,
  startCurrentBattle,
  type BattleState,
  type CampaignId,
  type GameEvent,
  type LoadoutId,
  type RunState,
} from '../index';

function advanceToNode(runInput: RunState, targetNodeId: string): RunState {
  let run = runInput;
  const walk = (id: string): string[] => {
    if (id === run.map.startNodeId) return [id];
    const parent = run.map.nodes.find(n => n.nextIds.includes(id));
    return parent ? [...walk(parent.id), id] : [id];
  };
  for (const id of walk(targetNodeId)) {
    run = chooseMapNode(run, id);
    if (id === targetNodeId) break;
    if (run.status === 'in_battle') {
      const started = startCurrentBattle(run);
      run = resolveBattleOutcome(started.run, 'player', {
        playerHp: started.state.player.hp,
        turns: 3,
        cardsPlayed: 4,
        encounteredCardIds: started.run.encounteredCardIds,
        liveStats: started.state.liveStats,
      });
      if (run.rewardOffer) {
        run = { ...run, status: 'map', rewardOffer: undefined };
      }
    } else if (run.status === 'camp' || run.status === 'market' || run.status === 'lab' || run.status === 'event') {
      run = { ...run, status: 'map', marketState: undefined, labState: undefined };
    }
  }
  return run;
}

describe('Phase 4 & Wave 2 引擎层 · 六配置、四首领变体、三挑战、每日挑战、战报复盘与版本冻结', () => {
  it('六套开局配置解锁校验、专属插件与英雄技能完整可执行', () => {
    expect(CURRENT_RULES_VERSION).toBe(3);
    expect(LOADOUTS).toHaveLength(6);
    for (const classId of ['concurrency', 'resilience', 'ops'] as const) {
      const pair = getLoadoutsForClass(classId);
      expect(pair).toHaveLength(2);
      expect(isLoadoutUnlocked(pair[0].id, {})).toBe(true);
      expect(isLoadoutUnlocked(pair[1].id, {})).toBe(false);
      expect(isLoadoutUnlocked(pair[1].id, { [classId]: 0 })).toBe(true);
      expect(() => createNewRun(101, { classId, loadoutId: pair[1].id, classRecords: {} })).toThrow('Loadout is locked');
      const dailyAllowed = createNewRun(101, { classId, loadoutId: pair[1].id, dailyDate: '2026-12-18', classRecords: {} });
      expect(dailyAllowed.loadoutId).toBe(pair[1].id);
      const unlockedRun = createNewRun(101, { classId, loadoutId: pair[1].id, classRecords: { [classId]: 0 } });
      expect(unlockedRun.loadoutId).toBe(pair[1].id);
      expect(getDefaultLoadoutId(classId)).toBe(pair[0].id);
    }

    // 1. concurrency_recycle: 回收最左侧友方、触发优雅停机阀并抽 1 牌且造成 2 点伤害
    const recRun = createNewRun(201, { classId: 'concurrency', loadoutId: 'concurrency_recycle', debug: true });
    expect(recRun.relicIds).toEqual(['relic_loadout_recycle']);
    expect(isRunState(recRun)).toBe(true);
    const recBattle = startCurrentBattle(chooseMapNode(recRun, recRun.map.startNodeId)).state;
    recBattle.mulliganDone = true;
    recBattle.player.energy = 10;
    const enemyHpBefore = recBattle.enemy.hp;
    recBattle.player.board = [{
      uid: `entity_${recBattle.nextUid++}`, defId: 'unit_rush_1_1', owner: 'player', baseAttack: 2, baseHealth: 1,
      attack: 2, health: 1, maxHealth: 1, keywords: ['rush'], hasShield: false, hasTaunt: false, hasRush: true,
      summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
    }];
    const handBefore = recBattle.player.hand.length;
    const recRes = reduceBattle(recBattle, { type: 'USE_HERO_POWER' }, createSeededRng(1));
    expect(recRes.events.some(e => e.type === 'UNIT_BOUNCED')).toBe(true);
    expect(recRes.events.some(e => e.type === 'RELIC_TRIGGERED' && e.relicId === 'relic_loadout_recycle')).toBe(true);
    expect(recRes.state.player.board).toHaveLength(1);
    expect(recRes.state.player.board[0].defId).toBe('token_rush_1_1');
    expect(recRes.state.player.board[0].attack).toBe(2);
    expect(recRes.state.enemy.hp).toBe(enemyHpBefore - 2);
    expect(recRes.state.player.hand.length).toBeGreaterThanOrEqual(handBefore + 1);
    expect(isBattleState(recRes.state)).toBe(true);

    // 2. resilience_counter: +2 护甲并对最高攻敌方节点造成 1 点伤害
    const cntRun = createNewRun(202, { classId: 'resilience', loadoutId: 'resilience_counter', debug: true });
    expect(cntRun.relicIds).toEqual(['relic_loadout_counter']);
    const cntBattle = startCurrentBattle(chooseMapNode(cntRun, cntRun.map.startNodeId)).state;
    cntBattle.mulliganDone = true;
    cntBattle.player.energy = 10;
    cntBattle.enemy.board = [{
      uid: 'entity_9002', defId: 'enemy_full_scan_2_1_4', owner: 'enemy', baseAttack: 3, baseHealth: 4,
      attack: 3, health: 4, maxHealth: 4, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
      summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 0, auraAtkBonus: 0,
    }];
    const cntRes = reduceBattle(cntBattle, { type: 'USE_HERO_POWER' }, createSeededRng(2));
    expect(cntRes.state.player.armor).toBe(1);
    expect(cntRes.state.enemy.board[0].health).toBe(3);

    // 3. ops_script: 本回合下一张指令费用 -2
    const scrRun = createNewRun(203, { classId: 'ops', loadoutId: 'ops_script', debug: true });
    expect(scrRun.relicIds).toEqual(['relic_loadout_script']);
    const scrBattle = startCurrentBattle(chooseMapNode(scrRun, scrRun.map.startNodeId)).state;
    scrBattle.mulliganDone = true;
    scrBattle.player.energy = 10;
    scrBattle.player.hand = [{ uid: 'entity_9010', defId: 'spell_aoe_3_2' }];
    const costBefore = getCardCost(scrBattle, 'player', scrBattle.player.hand[0]);
    const scrRes = reduceBattle(scrBattle, { type: 'USE_HERO_POWER' }, createSeededRng(3));
    expect(scrRes.state.loadoutState?.nextSpellDiscountThisTurn).toBe(2);
    expect(getCardCost(scrRes.state, 'player', scrRes.state.player.hand[0])).toBe(Math.max(0, costBefore - 2));

    // 4. 回归测试：零开销编排器直伤触发混沌仲裁者二阶段 anti_swarm 群伤击杀友方时，必须完整结算死亡并返回合法快照
    const abyssRun = createNewRun(204, { classId: 'ops', loadoutId: 'ops_script', campaignId: 'campaign_abyss', debug: true });
    const abyssBoss = abyssRun.map.nodes.find(n => n.type === 'boss')!;
    const abyssAtBoss = advanceToNode(abyssRun, abyssBoss.id);
    const abyssBattle = startCurrentBattle(abyssAtBoss).state;
    abyssBattle.mulliganDone = true;
    abyssBattle.player.energy = 10;
    abyssBattle.enemy.hp = (abyssBattle.enemyPhaseTwoHpThreshold ?? 22) + 1;
    abyssBattle.loadoutState!.nextSpellDiscountThisTurn = 2;
    const spellUid = `entity_${abyssBattle.nextUid++}`;
    const raceUid = `entity_${abyssBattle.nextUid++}`;
    const van1Uid = `entity_${abyssBattle.nextUid++}`;
    const van2Uid = `entity_${abyssBattle.nextUid++}`;
    const foeUid = `entity_${abyssBattle.nextUid++}`;
    abyssBattle.player.hand = [{ uid: spellUid, defId: 'spell_freeze_dmg_2' }];
    abyssBattle.player.board = [
      {
        uid: raceUid, defId: 'unit_race_detector_2_2_2', owner: 'player', baseAttack: 2, baseHealth: 2,
        attack: 2, health: 2, maxHealth: 2, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
        summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
      },
      {
        uid: van1Uid, defId: 'unit_van_2_3', owner: 'player', baseAttack: 2, baseHealth: 3,
        attack: 2, health: 3, maxHealth: 3, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
        summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
      },
      {
        uid: van2Uid, defId: 'unit_van_2_3', owner: 'player', baseAttack: 2, baseHealth: 3,
        attack: 2, health: 3, maxHealth: 3, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
        summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
      },
    ];
    abyssBattle.enemy.board = [{
      uid: foeUid, defId: 'enemy_full_scan_2_1_4', owner: 'enemy', baseAttack: 1, baseHealth: 4,
      attack: 1, health: 4, maxHealth: 4, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
      summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 0, auraAtkBonus: 0,
    }];
    const scriptPhaseRes = reduceBattle(
      abyssBattle,
      { type: 'PLAY_CARD', cardUid: spellUid, target: { kind: 'unit', uid: foeUid } },
      createSeededRng(4),
    );
    expect(scriptPhaseRes.state.enemyPhaseTwoTriggered).toBe(true);
    expect(scriptPhaseRes.state.enemyAdaptiveMode).toBe('anti_swarm');
    expect(scriptPhaseRes.state.player.board.some(u => u.health <= 0)).toBe(false);
    expect(scriptPhaseRes.state.player.board.find(u => u.uid === raceUid)).toBeUndefined();
    expect(isBattleState(scriptPhaseRes.state)).toBe(true);
  });

  it('首领变体首次锁定基础版，通关后约 50% 确定性触发并跨存档锁定不重抽，四个变体机制均正确生效', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const fresh = createNewRun(seed, { campaignId: 'campaign_genesis', clearedCampaignIds: [] });
      expect(fresh.bossVariantId).toBeUndefined();
    }
    let hits = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r1 = createNewRun(seed, { campaignId: 'campaign_genesis', clearedCampaignIds: ['campaign_genesis'] });
      const r2 = createNewRun(seed, { campaignId: 'campaign_genesis', clearedCampaignIds: ['campaign_genesis'] });
      expect(r1.bossVariantId).toBe(r2.bossVariantId);
      if (r1.bossVariantId) hits++;
    }
    expect(hits).toBeGreaterThanOrEqual(70);
    expect(hits).toBeLessThanOrEqual(130);

    const campaigns: CampaignId[] = ['campaign_genesis', 'campaign_surge', 'campaign_incident', 'campaign_abyss'];
    for (const cid of campaigns) {
      const variant = BOSS_VARIANTS_BY_CAMPAIGN[cid];
      expect(variant).toBeDefined();
      const run = createNewRun(404, { campaignId: cid, bossVariantId: variant.id, debug: true });
      expect(run.bossVariantId).toBe(variant.id);
      const bossNode = run.map.nodes.find(n => n.type === 'boss')!;
      const atBoss = advanceToNode(run, bossNode.id);
      const started = startCurrentBattle(atBoss);
      const battle = started.state;
      battle.mulliganDone = true;
      expect(battle.bossVariantId).toBe(variant.id);
      expect(isBattleState(battle)).toBe(true);

      if (variant.id === 'deadlock_circular_wait') {
        battle.player.board = [{
          uid: 'entity_9101', defId: 'unit_van_2_3', owner: 'player', baseAttack: 2, baseHealth: 3,
          attack: 2, health: 3, maxHealth: 3, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
          summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 1, frozenOnTurn: battle.turn, auraAtkBonus: 0,
        }];
        battle.load!.value = 4;
        const preview = previewEndTurnLoadOutcome(battle);
        expect(preview).not.toBeNull();
        expect(preview!.willMeltdown).toBe(false);
        const endRes = reduceBattle(battle, { type: 'END_TURN' }, createSeededRng(9));
        expect(endRes.events.some(e => e.type === 'BOSS_VARIANT_TRIGGERED' && e.variantId === 'deadlock_circular_wait')).toBe(true);
        expect(endRes.state.load!.value).toBe(4);
      } else if (variant.id === 'partition_dual_write') {
        battle.enemy.hp = (battle.enemyPhaseTwoHpThreshold ?? 17) + 1;
        battle.enemy.board = [{
          uid: 'entity_9102', defId: 'enemy_mem_leak_3_2_4', owner: 'enemy', baseAttack: 2, baseHealth: 4,
          attack: 2, health: 4, maxHealth: 4, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
          summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 0, auraAtkBonus: 0,
        }];
        battle.player.hand = [{ uid: 'entity_9103', defId: 'spell_dmg_1_2' }];
        battle.player.energy = 10;
        const res = reduceBattle(battle, { type: 'PLAY_CARD', cardUid: 'entity_9103', target: { kind: 'hero', side: 'enemy' } }, createSeededRng(9));
        expect(res.state.enemyPhaseTwoTriggered).toBe(true);
        expect(res.events.some(e => e.type === 'BOSS_VARIANT_TRIGGERED' && e.variantId === 'partition_dual_write')).toBe(true);
        expect(res.state.enemy.board.some(u => u.hasShield)).toBe(true);
      } else if (variant.id === 'spike_sustained_surge') {
        battle.enemyPhaseTwoTriggered = true;
        battle.load!.value = 3;
        const afterEnd = reduceBattle(battle, { type: 'END_TURN' }, createSeededRng(9)).state;
        const afterAi = runAiTurn(afterEnd, createSeededRng(10));
        expect(afterAi.events.some(e => e.type === 'BOSS_VARIANT_TRIGGERED' && e.variantId === 'spike_sustained_surge')).toBe(true);
      } else if (variant.id === 'chaos_adaptive_shift') {
        battle.enemyPhaseTwoTriggered = true;
        battle.enemyAdaptiveMode = 'anti_armor';
        battle.bossVariantState!.chaosShiftEnemyTurns = 1;
        battle.player.board = Array.from({ length: 4 }, (_, i) => ({
          uid: `entity_920${i}`, defId: 'unit_van_2_3', owner: 'player' as const, baseAttack: 2, baseHealth: 3,
          attack: 2, health: 3, maxHealth: 3, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
          summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
        }));
        const endRes = reduceBattle(battle, { type: 'END_TURN' }, createSeededRng(11));
        expect(endRes.events.some(e => e.type === 'BOSS_VARIANT_TRIGGERED' && e.variantId === 'chaos_adaptive_shift')).toBe(true);
        expect(endRes.state.enemyAdaptiveMode).toBe('anti_swarm');
      }
    }
    expect(BOSS_VARIANTS).toHaveLength(4);
  });

  it('三项挑战模式引擎规则精准生效', () => {
    expect(CHALLENGE_MODES).toHaveLength(3);

    // extreme_load
    const exRun = createNewRun(501, { challengeMode: 'extreme_load' });
    const exBattle = startCurrentBattle(chooseMapNode(exRun, exRun.map.startNodeId)).state;
    expect(exBattle.load?.value).toBe(LOAD_EXTREME_START);
    exBattle.load!.value = 10;
    exBattle.mulliganDone = true;
    const exPreview = previewEndTurnLoadOutcome(exBattle);
    expect(exPreview).not.toBeNull();
    expect(exPreview!.willMeltdown).toBe(true);
    expect(exPreview!.hpLoss).toBe(LOAD_EXTREME_MELTDOWN_DAMAGE);
    const exEnd = reduceBattle(exBattle, { type: 'END_TURN' }, createSeededRng(1));
    expect(exEnd.events).toContainEqual(expect.objectContaining({ type: 'LOAD_TRIPPED', damage: 5 }));

    // zero_downtime
    const zdRun = createNewRun(502, { challengeMode: 'zero_downtime' });
    const zdBattle = startCurrentBattle(chooseMapNode(zdRun, zdRun.map.startNodeId)).state;
    zdBattle.mulliganDone = true;
    zdBattle.player.hp = 15;
    zdBattle.player.energy = 10;
    zdBattle.player.hand = [{ uid: 'entity_9301', defId: 'unit_taunt_heal_2_1_4' }];
    const zdPlay = reduceBattle(zdBattle, { type: 'PLAY_CARD', cardUid: 'entity_9301' }, createSeededRng(2));
    expect(zdPlay.state.player.hp).toBe(15);
    const campNode = zdRun.map.nodes.find(n => n.type === 'camp')!;
    const atCamp = advanceToNode(zdRun, campNode.id);
    expect(() => applyCampHeal(atCamp)).toThrow();
    const skippedCamp = skipCamp({ ...atCamp, playerHp: 15 });
    expect(skippedCamp.status).toBe('map');
    expect(skippedCamp.playerHp).toBe(15);

    // tight_budget
    const tbRun = createNewRun(503, { challengeMode: 'tight_budget' });
    expect(getStartBudget('tight_budget')).toBe(0);
    expect(tbRun.budget).toBe(0);
    expect(getBattleBudgetReward('battle', 'tight_budget')).toBe(2);
    expect(getBattleBudgetReward('elite', 'tight_budget')).toBe(5);
    expect(getMarketRemovePrice(0, 'tight_budget')).toBe(getCardRemovePrice(0) + 1);
    const stdRun = createNewRun(503);
    const marketNode = tbRun.map.nodes.find(n => n.type === 'market')!;
    const tbInv = buildMarketInventory({ ...tbRun, budget: 20 }, marketNode.id);
    const stdInv = buildMarketInventory({ ...stdRun, budget: 20 }, marketNode.id);
    expect(tbInv.removePrice).toBe(stdInv.removePrice + 1);
    expect(tbInv.cards[0].price).toBe(stdInv.cards[0].price + 1);
    expect(tbInv.normalRelic!.price).toBe(stdInv.normalRelic!.price + 1);
  });

  it('UTC+8 每日固定种子在连续 365 天保持完全可复现与确定性排序', () => {
    const startMs = Date.UTC(2026, 0, 1, 0, 0, 0);
    const seeds = new Set<number>();
    const campaigns = new Set<string>();
    const loadouts = new Set<LoadoutId>();
    for (let day = 0; day < 365; day++) {
      const d = new Date(startMs + day * 86400_000);
      const dateStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      const a = getDailyChallengeSpec(dateStr, CURRENT_RULES_VERSION);
      const b = getDailyChallengeSpec(dateStr, CURRENT_RULES_VERSION);
      expect(a).toEqual(b);
      seeds.add(a.seed);
      campaigns.add(a.campaignId);
      loadouts.add(a.loadoutId);
    }
    expect(seeds.size).toBe(365);
    expect(campaigns.size).toBe(CAMPAIGNS.length);
    expect(loadouts.size).toBe(LOADOUTS.length);

    expect(compareDailyResults(
      { won: true, layer: 10, elitesDefeated: 0, totalTurns: 60, remainingHp: 1 },
      { won: false, layer: 10, elitesDefeated: 2, totalTurns: 20, remainingHp: 30 },
    )).toBeGreaterThan(0);
    expect(compareDailyResults(
      { won: true, layer: 10, elitesDefeated: 2, totalTurns: 30, remainingHp: 10 },
      { won: true, layer: 10, elitesDefeated: 1, totalTurns: 20, remainingHp: 30 },
    )).toBeGreaterThan(0);
    expect(compareDailyResults(
      { won: true, layer: 10, elitesDefeated: 2, totalTurns: 24, remainingHp: 10 },
      { won: true, layer: 10, elitesDefeated: 2, totalTurns: 29, remainingHp: 28 },
    )).toBeGreaterThan(0);
    expect(compareDailyResults(
      { won: true, layer: 10, elitesDefeated: 2, totalTurns: 24, remainingHp: 22 },
      { won: true, layer: 10, elitesDefeated: 2, totalTurns: 24, remainingHp: 12 },
    )).toBeGreaterThan(0);
  });

  it('战后构筑故事统计在固定事件序列下 100% 准确、单源不重复计数且跨刷新幂等', () => {
    const run = createNewRun(606, { classId: 'concurrency' });
    const started = startCurrentBattle(chooseMapNode(run, run.map.startNodeId));
    const before = structuredClone(started.state);
    before.enemy.hp = 5;
    before.enemy.armor = 2;
    before.player.hp = 6; // 6/30 <= 25% 低血逆转
    const after = structuredClone(before);
    after.player.cardsPlayedThisTurn = 6;
    after.load!.value = 10;

    const live = createInitialBattleLiveStats(before.load?.value ?? 2, before.player.hp, before.player.maxHp);
    const fixedEvents: GameEvent[] = [
      { type: 'CARD_PLAYED', side: 'player', cardUid: 'c1', defId: 'unit_rush_draw_2_2_1', costPaid: 2 },
      { type: 'UNIT_DIED', unitUid: 'u1', side: 'player', defId: 'unit_rush_draw_2_2_1' },
      // 过量伤害 12 点打在 5 血 + 2 护甲首领上 -> 有效非过量伤害严格为 7
      { type: 'DAMAGE_DEALT', target: { kind: 'hero', side: 'enemy' }, amount: 12, source: 'relic_class_resilience', remainingHp: 0 },
      { type: 'RELIC_TRIGGERED', relicId: 'relic_gc_collector' },
      { type: 'CARD_GENERATED', side: 'player', cardUid: 'g1', defId: 'unit_rush_draw_2_2_1', source: 'relic_gc_collector' },
      { type: 'LOAD_TRIPPED', damage: 3, loadBefore: 10, loadAfter: 2 },
    ];
    recordBattleEventsToLiveStats(live, before, after, fixedEvents);

    expect(live.maxTurnDamage).toBe(7);
    expect(live.maxCardsInTurn).toBe(6);
    expect(live.peakLoad).toBe(10);
    expect(live.meltdownCount).toBe(1);
    expect(live.allyDeaths).toBe(1);
    expect(live.dippedBelowQuarterHp).toBe(true);
    expect(live.relicMetrics.relic_class_resilience?.damage).toBe(7);
    expect(live.relicMetrics.relic_gc_collector?.energySaved).toBe(2);
    expect(live.relicMetrics.relic_gc_collector?.damage).toBeUndefined();

    const merged1 = mergeBattleStatsIntoRun(undefined, 'n_1', 7, 'player', live);
    const merged2 = mergeBattleStatsIntoRun(merged1, 'n_1', 7, 'player', live);
    expect(merged2).toEqual(merged1);
    expect(merged2.comebackWin).toBe(true);
    expect(merged2.comebackLayers).toEqual([7]);

    const summaryRun: RunState = { ...started.run, status: 'victory', budget: 0, storyStats: merged2 };
    const recap = buildRunStoryRecap(summaryRun, {
      campaignName: '测试战役',
      className: '并发架构师',
      relicName: id => `插件:${id}`,
    });
    expect(recap.comebackWin).toBe(true);
    expect(recap.lines.length).toBeGreaterThanOrEqual(2);
    expect(recap.copyText).toContain('iRogue');
    expect(recap.copyText).toContain(recap.archetype);
  });

  it('严格冻结 v0/v1/v2 旧存档校验，拒绝在旧规则中混入 v3 字段', () => {
    for (const rv of [0, 1, 2] as const) {
      const legacyRun = createNewRun(77, { rulesVersion: rv });
      expect(isRunState(legacyRun)).toBe(true);
      expect(isRunState({ ...legacyRun, loadoutId: 'concurrency_default' })).toBe(false);
      expect(isRunState({ ...legacyRun, challengeMode: 'extreme_load' })).toBe(false);
      expect(isRunState({ ...legacyRun, dailyDate: '2026-12-18' })).toBe(false);
      const legacyBattle = startCurrentBattle(chooseMapNode(legacyRun, legacyRun.map.startNodeId)).state;
      expect(isBattleState(legacyBattle)).toBe(true);
      expect(isBattleState({ ...legacyBattle, playerLoadoutId: 'concurrency_default' } as BattleState)).toBe(false);
    }
  });

  it('P1-01: 牌面回手友方同样单次触发优雅停机阀，回手敌方不触发，满手转阵亡不双触发', () => {
    const run = createNewRun(711, { classId: 'concurrency', loadoutId: 'concurrency_recycle', debug: true });
    const base = startCurrentBattle(chooseMapNode(run, run.map.startNodeId)).state;
    base.mulliganDone = true;
    base.player.energy = 10;
    base.load!.value = 4;
    base.player.board = [{
      uid: 'entity_9401', defId: 'unit_van_2_3', owner: 'player', baseAttack: 2, baseHealth: 3,
      attack: 2, health: 3, maxHealth: 3, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
      summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
    }];
    base.enemy.board = [{
      uid: 'entity_9402', defId: 'enemy_mem_leak_3_2_4', owner: 'enemy', baseAttack: 2, baseHealth: 4,
      attack: 2, health: 4, maxHealth: 4, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
      summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 0, auraAtkBonus: 0,
    }];
    base.player.hand = [
      { uid: 'entity_9403', defId: 'spell_bounce_1' },
      { uid: 'entity_9404', defId: 'spell_bounce_1' },
    ];

    // 1. 回手敌方单位绝不触发己方优雅停机阀
    const bounceEnemy = reduceBattle(base, { type: 'PLAY_CARD', cardUid: 'entity_9403', target: { kind: 'unit', uid: 'entity_9402' } }, createSeededRng(1));
    expect(bounceEnemy.events.some(e => e.type === 'RELIC_TRIGGERED' && e.relicId === 'relic_loadout_recycle')).toBe(false);
    expect(bounceEnemy.state.loadoutState?.recycleUsedThisTurn).toBe(false);

    // 2. 回手友方单位单次触发优雅停机阀（降载 1、回能 1、招 1/1 突袭并强化首个存活友方）
    const bounceAlly = reduceBattle(bounceEnemy.state, { type: 'PLAY_CARD', cardUid: 'entity_9404', target: { kind: 'unit', uid: 'entity_9401' } }, createSeededRng(2));
    const recycleTriggers = bounceAlly.events.filter(e => e.type === 'RELIC_TRIGGERED' && e.relicId === 'relic_loadout_recycle');
    expect(recycleTriggers).toHaveLength(1);
    expect(bounceAlly.state.loadoutState?.recycleUsedThisTurn).toBe(true);
    expect(bounceAlly.state.player.board.some(u => u.defId === 'token_rush_1_1' && u.attack === 2)).toBe(true);

    // 3. 满手时回手友方转为阵亡，同样严格单次触发
    const fullHand = structuredClone(base);
    fullHand.player.hand = Array.from({ length: 8 }, (_, i) => ({ uid: `entity_942${i}`, defId: 'unit_van_2_3' }));
    expect(fullHand.player.hand).toHaveLength(8);
    const fullBounce = reduceBattle(fullHand, { type: 'USE_HERO_POWER' }, createSeededRng(3));
    expect(fullBounce.events.filter(e => e.type === 'RELIC_TRIGGERED' && e.relicId === 'relic_loadout_recycle')).toHaveLength(1);
  });

  it('P1-02 & P2-02: 三套新开局套组斩杀与建议引擎全覆盖，升级 0 费脉冲也触发极速脚本芯片', () => {
    // Case A: 反击壁垒满载护甲熔断反伤 1 点直杀，findLethal / chooseAiAction / advise 一致选择 END_TURN
    const cRun = createNewRun(721, { classId: 'resilience', loadoutId: 'resilience_counter', debug: true });
    const cBattle = startCurrentBattle(chooseMapNode(cRun, cRun.map.startNodeId)).state;
    cBattle.mulliganDone = true;
    cBattle.player.hp = 20;
    cBattle.player.armor = 1;
    cBattle.player.energy = 0;
    cBattle.player.hand = [];
    cBattle.player.board = [];
    cBattle.enemy.board = [];
    cBattle.enemy.hp = 1;
    cBattle.enemy.armor = 0;
    cBattle.load!.value = 10;
    expect(findLethal(cBattle)).toEqual([{ type: 'END_TURN' }]);
    expect(chooseAiAction(cBattle)).toEqual({ type: 'END_TURN' });
    expect(advise(cBattle)?.action).toEqual({ type: 'END_TURN' });

    // Case B: 负载 8 + 1 护甲 + 1 费非伤害牌推送到负载 10 -> END_TURN 反伤 1 点直杀
    const cBattle2 = structuredClone(cBattle);
    cBattle2.load!.value = 8;
    cBattle2.player.energy = 1;
    cBattle2.player.hand = [{ uid: 'entity_9501', defId: 'unit_taunt_1_3' }];
    const lethalB = findLethal(cBattle2);
    expect(lethalB).not.toBeNull();
    expect(lethalB![0].type).toBe('PLAY_CARD');
    expect(lethalB![lethalB!.length - 1]).toEqual({ type: 'END_TURN' });
    expect(advise(cBattle2)?.action.type).toBe('PLAY_CARD');

    // Case C: 自动化脚本（英雄技能 2 伤 + 下张指令 -2 费 -> 0 费抽牌触发芯片 2 伤 = 4 血斩杀）
    const sRun = createNewRun(722, { classId: 'ops', loadoutId: 'ops_script', debug: true });
    const sBattle = startCurrentBattle(chooseMapNode(sRun, sRun.map.startNodeId)).state;
    sBattle.mulliganDone = true;
    sBattle.player.energy = 2;
    sBattle.player.board = [];
    sBattle.enemy.board = [];
    sBattle.enemy.hp = 4;
    sBattle.enemy.armor = 0;
    sBattle.player.hand = [{ uid: 'entity_9502', defId: 'spell_draw_2' }];
    const lethalC = findLethal(sBattle);
    expect(lethalC).not.toBeNull();
    expect(lethalC![0]).toEqual({ type: 'USE_HERO_POWER' });
    expect(lethalC![1]).toMatchObject({ type: 'PLAY_CARD', cardUid: 'entity_9502' });

    // P2-02: 升级为 0 费的 spell_dmg_1_2（原基础费 1）打出同样触发 relic_loadout_script
    const sBattleUp = structuredClone(sBattle);
    sBattleUp.player.energy = 0;
    sBattleUp.enemy.hp = 10;
    sBattleUp.player.hand = [{ uid: 'entity_9503', defId: 'spell_dmg_1_2', upgraded: true }];
    const upRes = reduceBattle(sBattleUp, { type: 'PLAY_CARD', cardUid: 'entity_9503', target: { kind: 'hero', side: 'enemy' } }, createSeededRng(4));
    expect(upRes.events.some(e => e.type === 'RELIC_TRIGGERED' && e.relicId === 'relic_loadout_script')).toBe(true);

    // Case D: 并发回收英雄技能回手最左非就绪友方 -> +1 攻给可攻击友方并造成 2 伤 + 1/1 突袭完成斩杀
    const rRun = createNewRun(723, { classId: 'concurrency', loadoutId: 'concurrency_recycle', debug: true });
    const rBattle = startCurrentBattle(chooseMapNode(rRun, rRun.map.startNodeId)).state;
    rBattle.mulliganDone = true;
    rBattle.player.energy = 2;
    rBattle.player.hand = [];
    rBattle.enemy.board = [];
    rBattle.enemy.hp = 5;
    rBattle.enemy.armor = 0;
    rBattle.player.board = [
      {
        uid: 'entity_9510', defId: 'unit_van_2_3', owner: 'player', baseAttack: 2, baseHealth: 3,
        attack: 2, health: 3, maxHealth: 3, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
        summonedThisTurn: true, attacksRemaining: 0, frozenTurns: 0, auraAtkBonus: 0,
      },
      {
        uid: 'entity_9511', defId: 'unit_van_2_3', owner: 'player', baseAttack: 2, baseHealth: 3,
        attack: 2, health: 3, maxHealth: 3, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
        summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
      },
    ];
    const lethalD = findLethal(rBattle);
    expect(lethalD).not.toBeNull();
    expect(lethalD![0]).toEqual({ type: 'USE_HERO_POWER' });
  });

  it('P1-03: v3 存档关系校验拒绝伪造 loadoutState、bossVariantState、dailyDate 与未访问 settledNodeIds', () => {
    const run = createNewRun(731, { classId: 'concurrency', loadoutId: 'concurrency_default' });
    const battle = startCurrentBattle(chooseMapNode(run, run.map.startNodeId)).state;
    expect(isBattleState(battle)).toBe(true);
    // 非 ops_script 套组或超出 0/2 范围的 nextSpellDiscountThisTurn 均拒绝
    expect(isBattleState({ ...battle, loadoutState: { ...battle.loadoutState!, nextSpellDiscountThisTurn: 20 } })).toBe(false);
    expect(isBattleState({ ...battle, loadoutState: { ...battle.loadoutState!, nextSpellDiscountThisTurn: 2 } })).toBe(false);
    expect(isBattleState({ ...battle, loadoutState: { ...battle.loadoutState!, recycleUsedThisTurn: true } })).toBe(false);

    // 非二阶段伪造 bossVariantState 拒绝
    const bossRun = createNewRun(732, { campaignId: 'campaign_surge', bossVariantId: 'partition_dual_write', debug: true });
    const bossNode = bossRun.map.nodes.find(n => n.type === 'boss')!;
    const bossBattle = startCurrentBattle(advanceToNode(bossRun, bossNode.id)).state;
    expect(isBattleState(bossBattle)).toBe(true);
    expect(isBattleState({ ...bossBattle, bossVariantState: { dualWriteShieldUsed: true, chaosShiftEnemyTurns: 0 } })).toBe(false);
    expect(isBattleState({ ...bossBattle, bossVariantState: { dualWriteShieldUsed: false, chaosShiftEnemyTurns: 2 } })).toBe(false);

    // dailyDate 必须与当日固定种子/战役/职业/套组/压测 L0 精确一致
    const dailySpec = getDailyChallengeSpec('2026-12-18', CURRENT_RULES_VERSION);
    const validDaily = createNewRun(dailySpec.seed, {
      campaignId: dailySpec.campaignId,
      classId: dailySpec.classId,
      loadoutId: dailySpec.loadoutId,
      bossVariantId: dailySpec.bossVariantId ?? null,
      challengeMode: dailySpec.challengeMode,
      dailyDate: '2026-12-18',
    });
    expect(isRunState(validDaily)).toBe(true);
    expect(isRunState({ ...validDaily, seed: dailySpec.seed + 1 })).toBe(false);
    expect(isRunState({ ...validDaily, ascensionLevel: 1 })).toBe(false);

    // storyStats.settledNodeIds 拒绝未访问节点或进行中战斗当前节点
    const inBattleRun = chooseMapNode(run, run.map.startNodeId);
    expect(isRunState({
      ...inBattleRun,
      storyStats: {
        settledNodeIds: [inBattleRun.currentNodeId!],
        maxTurnDamage: 5, maxTurnDamageLayer: 1, maxCardsInTurn: 2, maxCardsInTurnLayer: 1,
        peakLoad: 4, meltdownCount: 0, allyDeaths: 0, shieldBreaks: 0, enemyFreezes: 0,
        spellsCast: 0, totalArmorGained: 0, comebackWin: false, comebackLayers: [], relicMetrics: {}, branchCounts: {},
      },
    })).toBe(false);
    const unvisited = run.map.nodes.find(n => n.type === 'boss')!.id;
    expect(isRunState({
      ...run,
      storyStats: {
        settledNodeIds: [unvisited],
        maxTurnDamage: 5, maxTurnDamageLayer: 1, maxCardsInTurn: 2, maxCardsInTurnLayer: 1,
        peakLoad: 4, meltdownCount: 0, allyDeaths: 0, shieldBreaks: 0, enemyFreezes: 0,
        spellsCast: 0, totalArmorGained: 0, comebackWin: false, comebackLayers: [], relicMetrics: {}, branchCounts: {},
      },
    })).toBe(false);
  });

  it('P1-04: 预算紧缩下实验室删牌按基础价扣费，市场删牌加价 1', () => {
    const tbRun = createNewRun(741, { challengeMode: 'tight_budget' });
    const baseRemove = getCardRemovePrice(0);
    const labNode = tbRun.map.nodes.find(n => n.type === 'lab')!;
    const atLab: RunState = { ...advanceToNode(tbRun, labNode.id), budget: baseRemove };
    const afterLab = applyLabRemove(atLab, atLab.deck[0].uid);
    expect(afterLab.budget).toBe(0);
    expect(afterLab.cardRemoveCount).toBe(1);

    const marketNode = tbRun.map.nodes.find(n => n.type === 'market')!;
    const atMarket: RunState = { ...advanceToNode(tbRun, marketNode.id), budget: baseRemove };
    expect(() => buyMarketRemove(atMarket, atMarket.deck[0].uid)).toThrow();
    const afterMarket = buyMarketRemove({ ...atMarket, budget: baseRemove + 1 }, atMarket.deck[0].uid);
    expect(afterMarket.budget).toBe(0);
  });

  it('P1-05: 精确单源插件归因（不串台、不虚记 0 收益、透支独立记账、同层不同回合不误合并）', () => {
    // 1. 回收电容抽牌归属 relic_reclaim_capacitor，不会误记到 relic_loadout_recycle
    const rRun = createNewRun(751, { classId: 'concurrency', loadoutId: 'concurrency_recycle', debug: true });
    const rBattle = startCurrentBattle(chooseMapNode(rRun, rRun.map.startNodeId)).state;
    rBattle.mulliganDone = true;
    rBattle.relicIds = ['relic_loadout_recycle', 'relic_reclaim_capacitor'];
    rBattle.player.energy = 10;
    rBattle.player.board = [{
      uid: 'entity_9601', defId: 'unit_van_2_3', owner: 'player', baseAttack: 2, baseHealth: 3,
      attack: 2, health: 3, maxHealth: 3, keywords: [], hasShield: false, hasTaunt: false, hasRush: false,
      summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
    }];
    rBattle.player.hand = [{ uid: 'entity_9602', defId: 'spell_graceful_drain_1' }];
    const sacRes = reduceBattle(rBattle, { type: 'PLAY_CARD', cardUid: 'entity_9602', target: { kind: 'unit', uid: 'entity_9601' } }, createSeededRng(1));
    expect(sacRes.state.liveStats?.relicMetrics.relic_reclaim_capacitor?.draw).toBe(1);
    expect(sacRes.state.liveStats?.relicMetrics.relic_loadout_recycle?.draw).toBeUndefined();

    // 2. ops_script 已把 1 费指令减至 0 费时，relic_spell_discount 实际边际节省为 0（不虚记）
    const sRun = createNewRun(752, { classId: 'ops', loadoutId: 'ops_script', debug: true });
    const sBattle = startCurrentBattle(chooseMapNode(sRun, sRun.map.startNodeId)).state;
    sBattle.mulliganDone = true;
    sBattle.relicIds = ['relic_loadout_script', 'relic_spell_discount'];
    sBattle.player.energy = 10;
    sBattle.player.hand = [{ uid: 'entity_9603', defId: 'spell_dmg_1_2' }];
    const afterPower = reduceBattle(sBattle, { type: 'USE_HERO_POWER' }, createSeededRng(2)).state;
    const afterSpell = reduceBattle(afterPower, { type: 'PLAY_CARD', cardUid: 'entity_9603', target: { kind: 'hero', side: 'enemy' } }, createSeededRng(3)).state;
    expect(afterSpell.liveStats?.relicMetrics.relic_spell_discount?.energySaved).toBeUndefined();

    // 3. 过载透支记入 overdrafted 而非 energySaved，故事文案准确写“应急透支”
    const oBattle = structuredClone(sBattle);
    oBattle.relicIds = ['relic_overload_scheduler'];
    oBattle.player.energy = 1;
    oBattle.player.hand = [{ uid: 'entity_9604', defId: 'spell_draw_2' }];
    const afterOverdraft = reduceBattle(oBattle, { type: 'PLAY_CARD', cardUid: 'entity_9604' }, createSeededRng(4)).state;
    expect(afterOverdraft.liveStats?.relicMetrics.relic_overload_scheduler?.overdrafted).toBe(1);
    expect(afterOverdraft.liveStats?.relicMetrics.relic_overload_scheduler?.energySaved).toBeUndefined();

    // 4. 同层不同回合的高峰伤害与高连牌不误合并为“同回合”
    const liveSplit = createInitialBattleLiveStats(2, 24, 30);
    liveSplit.maxTurnDamage = 14;
    liveSplit.maxTurnDamageTurn = 3;
    liveSplit.maxCardsInTurn = 6;
    liveSplit.maxCardsInTurnTurn = 7;
    liveSplit.relicMetrics.relic_overload_scheduler = { triggers: 2, overdrafted: 3 };
    const mergedSplit = mergeBattleStatsIntoRun(undefined, 'n_1', 4, 'player', liveSplit);
    const recap = buildRunStoryRecap({ ...sRun, status: 'victory', budget: 0, storyStats: mergedSplit }, {
      campaignName: '测试战役',
      className: '系统运维官',
      relicName: id => `插件:${id}`,
    });
    expect(recap.lines.join('\n')).not.toContain('同回合打满');
    expect(recap.lines.join('\n')).toContain('应急透支 3 点算力');
  });

  it('P1-R2-02: 反击壁垒零护甲负载 6 借容灾高负载特性获甲 -> 满载熔断反伤三步斩杀，findLethal/chooseAiAction/advise 全一致', () => {
    const run = createNewRun(761, { classId: 'resilience', loadoutId: 'resilience_counter', debug: true });
    const battle = startCurrentBattle(chooseMapNode(run, run.map.startNodeId)).state;
    battle.mulliganDone = true;
    battle.turn = 3;
    battle.nextUid = 9900;
    battle.player.hp = 30;
    battle.player.armor = 0;
    battle.player.maxEnergy = 2;
    battle.player.energy = 2;
    battle.player.board = [];
    battle.enemy.board = [];
    battle.enemy.hp = 1;
    battle.enemy.armor = 0;
    battle.load!.value = 6;
    battle.load!.classBonusUsed = false;
    battle.loadoutState!.counterUsedThisTurn = false;
    battle.player.hand = [
      { uid: 'entity_9701', defId: 'unit_taunt_1_3' },
      { uid: 'entity_9702', defId: 'unit_rush_1_1' },
      { uid: 'entity_9703', defId: 'unit_shield_2_2' },
    ];
    expect(isBattleState(battle)).toBe(true);

    const lethal = findLethal(battle);
    expect(lethal).toBeDefined();
    expect(lethal!.length).toBe(3);
    expect(lethal![2]).toEqual({ type: 'END_TURN' });

    const aiAction = chooseAiAction(battle);
    const advisorRec = advise(battle);
    expect(advisorRec?.kind).toBe('lethal');
    expect(aiAction?.type).toBe('PLAY_CARD');
    expect(advisorRec?.action.type).toBe('PLAY_CARD');
    if (aiAction?.type === 'PLAY_CARD') {
      expect(['entity_9701', 'entity_9702']).toContain(aiAction.cardUid);
    }

    // 逐步执行参谋建议直达获胜（验证参谋自身每一步均收敛至胜局）
    let curAdv = structuredClone(battle);
    for (let step = 0; step < 5 && curAdv.phase === 'playing'; step++) {
      const rec = advise(curAdv);
      expect(rec).not.toBeNull();
      expect(rec!.kind).toBe('lethal');
      curAdv = reduceBattle(curAdv, rec!.action, createSeededRng(step + 1)).state;
      expect(isBattleState(curAdv)).toBe(true);
    }
    expect(curAdv.winner).toBe('player');

    // P1-R3-01: 反击壁垒零护甲、负载 9、4 算力（唯一斩杀起手为 USE_HERO_POWER 降载获甲 -> 出两张 1 费推满载 -> END_TURN 反伤）
    const p9 = structuredClone(battle);
    p9.player.maxEnergy = 4;
    p9.player.energy = 4;
    p9.load!.value = 9;
    expect(isBattleState(p9)).toBe(true);
    expect(findLethal(p9)?.[0]).toEqual({ type: 'USE_HERO_POWER' });
    expect(chooseAiAction(p9)).toEqual({ type: 'USE_HERO_POWER' });
    const p9First = advise(p9);
    expect(p9First?.kind).toBe('lethal');
    expect(p9First?.action).toEqual({ type: 'USE_HERO_POWER' });

    let curP9 = structuredClone(p9);
    for (let step = 0; step < 6 && curP9.phase === 'playing'; step++) {
      const rec = advise(curP9);
      expect(rec).not.toBeNull();
      expect(rec!.kind).toBe('lethal');
      curP9 = reduceBattle(curP9, rec!.action, createSeededRng(step + 11)).state;
      expect(isBattleState(curP9)).toBe(true);
    }
    expect(curP9.winner).toBe('player');
  });

  it('P1-R2-03: 事件溯源升级 0 费重放不虚记省算力且精确记伤害/抽牌，回合末伤害归属本回合而非下回合', () => {
    // 1. 升级 0 费 spell_dmg_1_2 重放造成 3 点伤害：triggers=1, damage=3, energySaved=undefined
    const sRun = createNewRun(771, { classId: 'ops', loadoutId: 'ops_script', debug: true });
    let b1 = startCurrentBattle(chooseMapNode(sRun, sRun.map.startNodeId)).state;
    b1.mulliganDone = true;
    b1.relicIds = ['relic_loadout_script', 'relic_event_sourcing'];
    b1.player.energy = 10;
    b1.enemy.board = [];
    b1.enemy.hp = 20;
    b1.player.hand = [
      { uid: 'entity_9801', defId: 'spell_dmg_1_2', upgraded: true },
      { uid: 'entity_9802', defId: 'spell_pipeline_zero_0' },
      { uid: 'entity_9803', defId: 'spell_draw_2' },
    ];
    b1 = reduceBattle(b1, { type: 'PLAY_CARD', cardUid: 'entity_9801', target: { kind: 'hero', side: 'enemy' } }, createSeededRng(1)).state;
    b1 = reduceBattle(b1, { type: 'PLAY_CARD', cardUid: 'entity_9802' }, createSeededRng(2)).state;
    b1 = reduceBattle(b1, { type: 'PLAY_CARD', cardUid: 'entity_9803' }, createSeededRng(3)).state;
    expect(b1.liveStats?.relicMetrics.relic_event_sourcing).toEqual({
      triggers: 1,
      damage: 3,
    });

    // 2. spell_draw_2（2 费）作为首张指令被重放，精确记录 draw=2 与 energySaved=2
    let b2 = startCurrentBattle(chooseMapNode(sRun, sRun.map.startNodeId)).state;
    b2.mulliganDone = true;
    b2.relicIds = ['relic_loadout_script', 'relic_event_sourcing'];
    b2.player.energy = 10;
    b2.enemy.board = [];
    b2.enemy.hp = 20;
    b2.player.hand = [
      { uid: 'entity_9811', defId: 'spell_draw_2' },
      { uid: 'entity_9812', defId: 'spell_pipeline_zero_0' },
      { uid: 'entity_9813', defId: 'spell_dmg_1_2' },
    ];
    b2 = reduceBattle(b2, { type: 'PLAY_CARD', cardUid: 'entity_9811' }, createSeededRng(4)).state;
    b2 = reduceBattle(b2, { type: 'PLAY_CARD', cardUid: 'entity_9812' }, createSeededRng(5)).state;
    b2 = reduceBattle(b2, { type: 'PLAY_CARD', cardUid: 'entity_9813', target: { kind: 'hero', side: 'enemy' } }, createSeededRng(6)).state;
    expect(b2.liveStats?.relicMetrics.relic_event_sourcing).toEqual({
      triggers: 1,
      energySaved: 2,
      draw: 2,
    });

    // 3. 回合 1 打出一张随从后结束回合，relic_armor_forge_coil 回合末非致死 3 伤严格归属回合 1（而非回合 2）
    const rRun = createNewRun(772, { classId: 'resilience', loadoutId: 'resilience_default', debug: true });
    let b3 = startCurrentBattle(chooseMapNode(rRun, rRun.map.startNodeId)).state;
    b3.mulliganDone = true;
    b3.relicIds = ['relic_class_resilience', 'relic_armor_forge_coil'];
    b3.player.armor = 4;
    b3.player.energy = 5;
    b3.enemy.board = [];
    b3.enemy.hp = 20;
    b3.player.hand = [{ uid: 'entity_9821', defId: 'unit_taunt_1_3' }];
    b3 = reduceBattle(b3, { type: 'PLAY_CARD', cardUid: 'entity_9821', position: 0 }, createSeededRng(7)).state;
    b3 = reduceBattle(b3, { type: 'END_TURN' }, createSeededRng(8)).state;
    expect(b3.turn).toBe(2);
    expect(b3.liveStats?.maxCardsInTurn).toBe(1);
    expect(b3.liveStats?.maxCardsInTurnTurn).toBe(1);
    expect(b3.liveStats?.maxTurnDamage).toBe(3);
    expect(b3.liveStats?.maxTurnDamageTurn).toBe(1);
  });
});
