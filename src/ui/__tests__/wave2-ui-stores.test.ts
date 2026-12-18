import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BOSS_VARIANTS_BY_CAMPAIGN,
  chooseMapNode,
  createNewRun,
  getDailyChallengeSpec,
  resolveBattleOutcome,
  startCurrentBattle,
  type RunState,
} from '../../engine';
import type { StoragePort } from '../../storageMigration';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { loadAscension, loadClassRecords } from '../ascensionStore';
import { loadCampaignProgress } from '../campaignStore';
import { loadChallengeRecords, recordChallengeRunResult } from '../challengeStore';
import { loadDailyRecords, markDailyAttemptStarted, recordDailyRunResult } from '../dailyStore';
import { EventView } from '../EventView';
import { GuideContent } from '../GuideModal';
import { HoverCardOverlay } from '../HoverCardOverlay';
import { MapView } from '../MapView';
import { loadOnboarding, markOnboardingSeen, resetOnboarding, shouldShowOnboardingStep, skipAllOnboarding } from '../onboardingStore';
import { RewardOverlay } from '../RewardOverlay';
import { applySaveImport, buildSaveArchive, encodeSaveCode, parseSaveImport } from '../saveTransfer';
import { loadActiveRunAndSession, matchingBattle, saveActiveRunAndSession } from '../sessionStore';
const appSources = import.meta.glob<string>(['../../App.tsx'], { eager: true, query: '?raw', import: 'default' });
afterEach(() => vi.unstubAllGlobals());

class MemoryStorage implements StoragePort {
  private map = new Map<string, string>();
  getItem(key: string) { return this.map.get(key) ?? null; }
  setItem(key: string, value: string) { this.map.set(key, value); }
  removeItem(key: string) { this.map.delete(key); }
}

describe('Wave 2 局外存储隔离、每日跨日归属、渐进引导与 saveTransfer 往返', () => {
  it('挑战模式成绩独立落盘，不污染普通战役通关、职业记录与压测解锁', () => {
    const storage = new MemoryStorage();
    const chRun: RunState = {
      ...createNewRun(501, { challengeMode: 'extreme_load' }),
      status: 'victory',
      totalBattleTurns: 28,
      budget: 0,
    };
    expect(recordChallengeRunResult(chRun, storage)).toBe(true);
    expect(loadChallengeRecords(storage).extreme_load?.clears).toBe(1);
    expect(loadCampaignProgress(storage)).toEqual({});
    expect(loadAscension(storage)).toBe(0);
    expect(loadClassRecords(storage)).toEqual({});
  });

  it('每日挑战支持同日同种子多次冲击更新最佳、刷新幂等且跨日归属开局日期', () => {
    const storage = new MemoryStorage();
    const spec = getDailyChallengeSpec('2026-12-17');
    const attempt1: RunState = {
      ...createNewRun(spec.seed, {
        campaignId: spec.campaignId,
        classId: spec.classId,
        loadoutId: spec.loadoutId,
        bossVariantId: spec.bossVariantId ?? null,
        challengeMode: spec.challengeMode,
        dailyDate: '2026-12-17',
      }),
      status: 'defeat',
      stage: 4,
      playerHp: 0,
      totalBattleTurns: 14,
      budget: 0,
    };
    recordDailyRunResult(attempt1, storage, 1000);
    // 刷新页面同结果幂等
    recordDailyRunResult(attempt1, storage, 1100);
    expect(loadDailyRecords(storage)['2026-12-17']?.attempts).toBe(1);
    expect(loadDailyRecords(storage)['2026-12-17']?.best.won).toBe(false);

    // 同日二次冲击胜利，且跨日归属仍锁定在 2026-12-17
    markDailyAttemptStarted('2026-12-17', storage);
    const attempt2: RunState = {
      ...attempt1,
      status: 'victory',
      stage: 10,
      playerHp: 18,
      totalBattleTurns: 36,
    };
    recordDailyRunResult(attempt2, storage, 2000);
    const rec = loadDailyRecords(storage)['2026-12-17']!;
    expect(rec.attempts).toBe(2);
    expect(rec.best.won).toBe(true);
    expect(rec.best.remainingHp).toBe(18);
    expect(rec.firstClearAt).toBe(2000);
    expect(loadDailyRecords(storage)['2026-12-18']).toBeUndefined();
    expect(loadCampaignProgress(storage)).toEqual({});
    expect(loadAscension(storage)).toBe(0);
  });

  it('matchingBattle 校验 v3 loadoutId / challengeMode / bossVariantId 一致性', () => {
    const run = createNewRun(909, {
      campaignId: 'campaign_genesis',
      classId: 'concurrency',
      loadoutId: 'concurrency_recycle',
      challengeMode: 'extreme_load',
      bossVariantId: BOSS_VARIANTS_BY_CAMPAIGN.campaign_genesis.id,
      debug: true,
    });
    const started = startCurrentBattle(chooseMapNode(run, run.map.startNodeId));
    expect(matchingBattle(started.state, started.run)).toBe(true);
    expect(matchingBattle({ ...started.state, playerLoadoutId: 'concurrency_default' }, started.run)).toBe(false);
    expect(matchingBattle({ ...started.state, challengeMode: undefined }, started.run)).toBe(false);
  });

  it('onboarding 生命周期与 saveTransfer 导出导入完整往返（replace 与 merge 均保留全部 Wave 2 记录）', async () => {
    const srcStorage = new MemoryStorage();
    let ob = loadOnboarding(srcStorage);
    expect(shouldShowOnboardingStep(ob, 'battle_basics')).toBe(true);
    ob = markOnboardingSeen(ob, 'battle_basics', srcStorage);
    expect(shouldShowOnboardingStep(ob, 'battle_basics')).toBe(false);
    ob = skipAllOnboarding(ob, srcStorage);
    expect(shouldShowOnboardingStep(ob, 'high_load')).toBe(false);
    ob = resetOnboarding(srcStorage);
    expect(shouldShowOnboardingStep(ob, 'high_load')).toBe(true);
    ob = markOnboardingSeen(ob, 'high_load', srcStorage);

    const chRun: RunState = {
      ...createNewRun(808, { challengeMode: 'zero_downtime' }),
      status: 'victory',
      totalBattleTurns: 25,
      budget: 0,
    };
    recordChallengeRunResult(chRun, srcStorage);
    const dSpec = getDailyChallengeSpec('2026-12-18');
    const dRun: RunState = {
      ...createNewRun(dSpec.seed, {
        campaignId: dSpec.campaignId,
        classId: dSpec.classId,
        loadoutId: dSpec.loadoutId,
        bossVariantId: dSpec.bossVariantId ?? null,
        challengeMode: dSpec.challengeMode,
        dailyDate: '2026-12-18',
      }),
      status: 'victory',
      stage: 10,
      playerHp: 22,
      totalBattleTurns: 30,
      budget: 0,
    };
    recordDailyRunResult(dRun, srcStorage, 5000);

    const archive = buildSaveArchive(srcStorage);
    const code = await encodeSaveCode(archive);
    const parsed = await parseSaveImport(code);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const dstStorage = new MemoryStorage();
    const applied = applySaveImport(parsed.preview, 'replace', dstStorage);
    expect(applied.persisted).toBe(true);
    expect(loadChallengeRecords(dstStorage).zero_downtime?.clears).toBe(1);
    expect(loadDailyRecords(dstStorage)['2026-12-18']?.best.won).toBe(true);
    expect(loadOnboarding(dstStorage).seen).toContain('high_load');
  });

  it('P0-01: 智能合并导入已结算每日挑战存档后保留去重签名，绝不重复累计 attempts，新开同日重玩仍正常递增', async () => {
    const srcStorage = new MemoryStorage();
    const dSpec = getDailyChallengeSpec('2026-12-18');
    const baseDaily = createNewRun(dSpec.seed, {
      campaignId: dSpec.campaignId,
      classId: dSpec.classId,
      loadoutId: dSpec.loadoutId,
      bossVariantId: dSpec.bossVariantId ?? null,
      challengeMode: dSpec.challengeMode,
      dailyDate: '2026-12-18',
    });
    const startedDaily = startCurrentBattle(chooseMapNode(baseDaily, baseDaily.map.startNodeId));
    const settledDailyRun = resolveBattleOutcome(startedDaily.run, 'enemy', {
      playerHp: 0,
      turns: 8,
      cardsPlayed: 12,
      encounteredCardIds: startedDaily.run.encounteredCardIds,
      liveStats: startedDaily.state.liveStats,
    });
    expect(saveActiveRunAndSession(settledDailyRun, { screen: 'run', updatedAt: 6000 }, srcStorage)).toBe(true);
    expect(recordDailyRunResult(settledDailyRun, srcStorage, 6000)).toBe(true);
    expect(loadDailyRecords(srcStorage)['2026-12-18']?.attempts).toBe(1);

    const archive = buildSaveArchive(srcStorage);
    const code = await encodeSaveCode(archive);
    const parsed = await parseSaveImport(code);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const dstStorage = new MemoryStorage();
    const merged = applySaveImport(parsed.preview, 'merge', dstStorage);
    expect(merged.persisted).toBe(true);
    const importedRun = loadActiveRunAndSession(dstStorage).run!;
    expect(importedRun.status).toBe('defeat');
    // 模拟刷新后再次进入终局结算 effect：attempts 必须保持 1
    expect(recordDailyRunResult(importedRun, dstStorage, 6500)).toBe(true);
    expect(loadDailyRecords(dstStorage)['2026-12-18']?.attempts).toBe(1);

    // 显式开启第二次同日重玩并打出相同结果：attempts 必须正常递增至 2
    expect(markDailyAttemptStarted('2026-12-18', dstStorage)).toBe(true);
    expect(recordDailyRunResult(settledDailyRun, dstStorage, 7000)).toBe(true);
    expect(loadDailyRecords(dstStorage)['2026-12-18']?.attempts).toBe(2);
  });

  it('P1-R2-01: 重玩进行中合并旧备份（双侧与单侧记录）均保持签名已清除，打出同战果正常计为新尝试且刷新幂等', async () => {
    const backupStorage = new MemoryStorage();
    const dSpec = getDailyChallengeSpec('2026-12-18');
    const makeDailyBase = () => createNewRun(dSpec.seed, {
      campaignId: dSpec.campaignId,
      classId: dSpec.classId,
      loadoutId: dSpec.loadoutId,
      bossVariantId: dSpec.bossVariantId ?? null,
      challengeMode: dSpec.challengeMode,
      dailyDate: '2026-12-18',
    });
    const run1Start = startCurrentBattle(chooseMapNode(makeDailyBase(), makeDailyBase().map.startNodeId));
    const run1Settled = resolveBattleOutcome(run1Start.run, 'enemy', {
      playerHp: 0,
      turns: 5,
      cardsPlayed: 8,
      encounteredCardIds: run1Start.run.encounteredCardIds,
      liveStats: run1Start.state.liveStats,
    });
    expect(saveActiveRunAndSession(run1Settled, { screen: 'run', updatedAt: 1000 }, backupStorage)).toBe(true);
    expect(recordDailyRunResult(run1Settled, backupStorage, 1000)).toBe(true);

    const backupCode = await encodeSaveCode(buildSaveArchive(backupStorage));
    const parsedBackup = await parseSaveImport(backupCode);
    expect(parsedBackup.ok).toBe(true);
    if (!parsedBackup.ok) return;

    // 场景 A（双侧记录）：本机先合并备份 -> 开启同日第二局（进行中）-> 再次智能合并旧备份 -> 打出同战果
    const localStorage = new MemoryStorage();
    expect(applySaveImport(parsedBackup.preview, 'merge', localStorage).persisted).toBe(true);
    expect(markDailyAttemptStarted('2026-12-18', localStorage)).toBe(true);
    const run2InProgress = startCurrentBattle(chooseMapNode(makeDailyBase(), makeDailyBase().map.startNodeId));
    expect(saveActiveRunAndSession(run2InProgress.run, { screen: 'run', updatedAt: 2000, battleState: run2InProgress.state }, localStorage)).toBe(true);

    const mergedDuringReplay = applySaveImport(parsedBackup.preview, 'merge', localStorage);
    expect(mergedDuringReplay.persisted).toBe(true);
    expect(loadDailyRecords(localStorage)['2026-12-18']?.lastRecordedSignature).toBeUndefined();

    const run2Settled = resolveBattleOutcome(run2InProgress.run, 'enemy', {
      playerHp: 0,
      turns: 5,
      cardsPlayed: 8,
      encounteredCardIds: run2InProgress.run.encounteredCardIds,
      liveStats: run2InProgress.state.liveStats,
    });
    expect(recordDailyRunResult(run2Settled, localStorage, 3000)).toBe(true);
    expect(loadDailyRecords(localStorage)['2026-12-18']?.attempts).toBe(2);
    // 终局刷新保持幂等
    expect(recordDailyRunResult(run2Settled, localStorage, 3100)).toBe(true);
    expect(loadDailyRecords(localStorage)['2026-12-18']?.attempts).toBe(2);

    // 场景 B（单侧记录直接复制分支）：本机尚无当日记录但正进行当日第二局，合并含旧签名的备份同样不得带入旧签名
    const freshDevice = new MemoryStorage();
    expect(saveActiveRunAndSession(run2InProgress.run, { screen: 'run', updatedAt: 2500, battleState: run2InProgress.state }, freshDevice)).toBe(true);
    expect(applySaveImport(parsedBackup.preview, 'merge', freshDevice).persisted).toBe(true);
    expect(loadDailyRecords(freshDevice)['2026-12-18']?.lastRecordedSignature).toBeUndefined();
    expect(recordDailyRunResult(run2Settled, freshDevice, 3500)).toBe(true);
    expect(loadDailyRecords(freshDevice)['2026-12-18']?.attempts).toBe(2);
  });

  it('P1-07 & P2-04 & P2-07: 首领变体仅在首领战展示，地图徽章类名与样式一致，特殊模式文案与职业压测隔离准确', () => {
    vi.stubGlobal('window', { innerWidth: 390, innerHeight: 844 });
    // 1. App.tsx 禁止将 run?.bossVariantId 兜底传给普通战 HoverCardOverlay
    expect(appSources['../../App.tsx']).not.toContain('bossVariantId={battleState?.bossVariantId ?? run?.bossVariantId}');
    expect(appSources['../../App.tsx']).toContain('bossVariantId={battleState?.bossVariantId}');

    const normalPreview = renderToStaticMarkup(createElement(HoverCardOverlay, {
      theme,
      bossVariantId: undefined,
      preview: { kind: 'boss_skill', source: 'hero', encounterId: 'enc_1_script', cooldownLeft: 1, phaseTwo: false, x: 200, y: 120, unitWidth: 54, pinned: true },
    }));
    expect(normalPreview).not.toContain('循环等待');

    const bossPreview = renderToStaticMarkup(createElement(HoverCardOverlay, {
      theme,
      bossVariantId: 'deadlock_circular_wait',
      preview: { kind: 'boss_skill', source: 'hero', encounterId: 'enc_boss_deadlock', cooldownLeft: 1, phaseTwo: false, x: 200, y: 120, unitWidth: 54, pinned: true },
    }));
    expect(bossPreview).toContain('循环等待');

    // 2. MapView 徽章使用已定义的 map-run-badge + 修饰类
    const dSpec = getDailyChallengeSpec('2026-12-18');
    const dailyRun = createNewRun(dSpec.seed, {
      campaignId: dSpec.campaignId,
      classId: dSpec.classId,
      loadoutId: dSpec.loadoutId,
      bossVariantId: BOSS_VARIANTS_BY_CAMPAIGN[dSpec.campaignId].id,
      challengeMode: 'extreme_load',
      dailyDate: '2026-12-18',
      debug: true,
    });
    const mapHtml = renderToStaticMarkup(createElement(MapView, {
      run: dailyRun, theme,
      onNode: () => {}, onDeck: () => {}, onCodex: () => {}, onSettings: () => {}, onHome: () => {}, onInspect: () => {},
    }));
    expect(mapHtml).toContain('map-run-badge is-daily');
    expect(mapHtml).toContain('map-run-badge is-challenge');
    expect(mapHtml).toContain('map-run-badge is-variant');

    // 3. GuideContent 在极限负载挑战下动态展示 5 点初始与 5 点熔断伤害
    const guideHtml = renderToStaticMarkup(createElement(GuideContent, { theme, challengeMode: 'extreme_load' }));
    expect(guideHtml).toContain('开战初始 5 点');
    expect(guideHtml).toContain('受 5 点伤');

    // 4. EventView 在零停机挑战下明确提示生命恢复已禁用
    const zdRun = structuredClone(createNewRun(818, { challengeMode: 'zero_downtime' }));
    const eventNode = zdRun.map.nodes.find(n => n.type === 'event')!;
    eventNode.eventId = 'event_hot_key';
    const atEvent: RunState = { ...zdRun, status: 'event', currentNodeId: eventNode.id };
    const eventHtml = renderToStaticMarkup(createElement(EventView, {
      run: atEvent, theme, quality: 'high', onChoice: () => atEvent, onKnowledge: () => {},
    }));
    expect(eventHtml).toContain('零停机禁回血');
    expect(eventHtml).toContain('实际恢复 0 点可用性');

    // 5. RewardOverlay 在每日/挑战胜利页不冒充普通职业压测纪录
    const chVictory: RunState = { ...createNewRun(819, { challengeMode: 'extreme_load' }), status: 'victory', budget: 0 };
    const rewardHtml = renderToStaticMarkup(createElement(RewardOverlay, {
      run: chVictory, theme, progress: {}, campaignProgress: {},
      onReroll: () => {}, onQuiz: () => {},
      onPack: () => {}, onRelic: () => {}, onSkip: () => {}, onInspect: () => {},
      onMark: () => {}, onCodex: () => {}, onHome: () => {}, onRestart: () => {},
    }));
    expect(rewardHtml).toContain('尚未通关');
  });
});
