import { describe, expect, it } from 'vitest';
import {
  chooseMapNode,
  createNewRun,
  RUN_STORAGE_KEY,
  saveRun,
  startCurrentBattle,
} from '../../engine';
import {
  COLLECTION_KEY,
  GALLERY_IDS,
  overwriteCollection,
} from '../../themes/collectionStore';
import {
  LEARNING_STORAGE_KEY,
  loadLearningProgress,
  saveLearningProgress,
} from '../../themes/learningStore';
import {
  ASCENSION_KEY,
  loadAscension,
  loadClassRecords,
  saveAscension,
  saveClassRecords,
} from '../ascensionStore';
import {
  CAMPAIGN_PROGRESS_KEY,
  loadCampaignProgress,
  saveCampaignProgress,
} from '../campaignStore';
import { loadMuted, saveMuted } from '../mutedStore';
import { beginRunLearning, readRunLearning } from '../runLearningStore';
import { loadSession, saveSession } from '../sessionStore';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../settingsStore';
import {
  applySaveImport,
  buildSaveArchive,
  cleanupIncompatibleLocalRun,
  computePayloadChecksum,
  encodeSaveCode,
  encodeSaveCodeSync,
  exportSaveJson,
  hasImportRollback,
  parseSaveImport,
  rollbackLastImport,
  SAVE_CODE_PREFIX_RAW,
  SAVE_CODE_PREFIX_ZLIB,
  SAVE_FORMAT,
  SAVE_SCHEMA_VERSION,
  type SaveTransferPort,
} from '../saveTransfer';

function createMemoryStorage(): SaveTransferPort & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
  };
}

function seedRichStorage(storage: SaveTransferPort) {
  const run = chooseMapNode(createNewRun(42, { classId: 'resilience', ascensionLevel: 2 }), createNewRun(42, { classId: 'resilience', ascensionLevel: 2 }).map.startNodeId);
  const battleState = startCurrentBattle(run).state;
  saveLearningProgress({ goroutine: 'mastered', mutex: 'review', cache: 'seen' }, storage);
  overwriteCollection({
    cards: [GALLERY_IDS.cards[0], GALLERY_IDS.cards[1]],
    relics: [GALLERY_IDS.relics[0]],
    encounters: [GALLERY_IDS.encounters[0]],
  }, storage);
  saveCampaignProgress({
    campaign_genesis: { clears: 2, fastestTurns: 18, highestAscension: 2, completedRunSeeds: [101, 202] },
  }, storage);
  saveAscension(3, storage);
  saveClassRecords({ concurrency: 2, resilience: 1 }, storage);
  saveSettings({ ...DEFAULT_SETTINGS, quality: 'eco', speedMultiplier: 1.5, visualTheme: 'cyber-cyan' }, storage);
  saveMuted(true, storage);
  saveRun(run, storage);
  saveSession({
    screen: 'run',
    battleState,
    runSeed: run.seed,
    nodeId: run.currentNodeId,
    playerMaxHp: run.playerMaxHp,
    hintDismissed: true,
    updatedAt: 1700000000000,
  }, storage);
  beginRunLearning(run.seed, { goroutine: 'seen' }, storage);
  return { run, battleState };
}

describe('saveTransfer: 存档码导入导出与跨版本兼容迁移', () => {
  it('完整往返：压缩存档码、未压缩存档码与 JSON 文件均可无损还原全部数据', async () => {
    const src = createMemoryStorage();
    const { run, battleState } = seedRichStorage(src);

    const archive = buildSaveArchive(src, 1700000001000);
    const compressedCode = await encodeSaveCode(archive);
    const rawCode = encodeSaveCodeSync(archive);
    const jsonText = exportSaveJson(src, 1700000001000);

    expect(compressedCode.startsWith(SAVE_CODE_PREFIX_ZLIB) || compressedCode.startsWith(SAVE_CODE_PREFIX_RAW)).toBe(true);
    expect(rawCode.startsWith(SAVE_CODE_PREFIX_RAW)).toBe(true);
    if (compressedCode.startsWith(SAVE_CODE_PREFIX_ZLIB)) {
      expect(compressedCode.length).toBeLessThan(rawCode.length);
    }

    // 模拟聊天工具粘贴带换行空格的存档码
    const pastedWithBreaks = compressedCode.slice(0, 40) + '\n  ' + compressedCode.slice(40) + '\n';
    for (const sample of [pastedWithBreaks, rawCode, jsonText]) {
      const parsed = await parseSaveImport(sample);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) continue;
      expect(parsed.preview.warnings).toEqual([]);
      expect(parsed.preview.stats).toMatchObject({
        learningDiscovered: 3,
        learningMastered: 1,
        collectionCards: archive.payload.collection.cards.length,
        collectionRelics: archive.payload.collection.relics.length,
        collectionEncounters: archive.payload.collection.encounters.length,
        campaignClears: 2,
        clearedCampaignCount: 1,
        ascension: 3,
        hasRun: true,
        hasBattleSnapshot: true,
      });
      expect(parsed.preview.stats.collectionCards).toBeGreaterThanOrEqual(2);
      expect(parsed.preview.stats.collectionRelics).toBeGreaterThanOrEqual(1);

      const dst = createMemoryStorage();
      const applied = applySaveImport(parsed.preview, 'replace', dst);
      expect(applied.ok && applied.persisted).toBe(true);
      expect(loadLearningProgress(dst)).toEqual({ goroutine: 'mastered', mutex: 'review', cache: 'seen' });
      expect(loadCampaignProgress(dst).campaign_genesis).toMatchObject({ clears: 2, fastestTurns: 18, highestAscension: 2 });
      expect(loadAscension(dst)).toBe(3);
      expect(loadClassRecords(dst)).toEqual({ concurrency: 2, resilience: 1 });
      expect(loadSettings(dst)).toMatchObject({ quality: 'eco', speedMultiplier: 1.5, visualTheme: 'cyber-cyan' });
      expect(loadMuted(dst)).toBe(true);
      expect(loadSession(dst)?.battleState).toEqual(battleState);
      expect(readRunLearning(run.seed, dst)).toEqual({ goroutine: 'seen' });
    }
  });

  it('校验和保护：截断或被篡改的存档码会被明确拒绝，绝不静默覆盖', async () => {
    const src = createMemoryStorage();
    seedRichStorage(src);
    const archive = buildSaveArchive(src);
    const tampered = { ...archive, payload: { ...archive.payload, ascension: 5 } };
    const parsedTampered = await parseSaveImport(JSON.stringify(tampered));
    expect(parsedTampered.ok).toBe(false);
    if (!parsedTampered.ok) expect(parsedTampered.code).toBe('checksum_mismatch');

    const truncated = encodeSaveCodeSync(archive).slice(0, -10);
    const parsedTruncated = await parseSaveImport(truncated);
    expect(parsedTruncated.ok).toBe(false);
    if (!parsedTruncated.ok) expect(parsedTruncated.code).toBe('malformed');
  });

  it('未来高版本保护：minReaderVersion 高于当前协议时硬拒绝；向后兼容高版本允许导入并提示', async () => {
    const src = createMemoryStorage();
    seedRichStorage(src);
    const base = buildSaveArchive(src);

    const breakingFuture = {
      ...base,
      schemaVersion: SAVE_SCHEMA_VERSION + 2,
      minReaderVersion: SAVE_SCHEMA_VERSION + 1,
      appVersion: '0.99.0',
    };
    const rejected = await parseSaveImport(JSON.stringify(breakingFuture));
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.code).toBe('unsupported_future_version');
      expect(rejected.message).toContain('0.99.0');
    }

    const compatibleFuture = {
      ...base,
      schemaVersion: SAVE_SCHEMA_VERSION + 1,
      minReaderVersion: SAVE_SCHEMA_VERSION,
      appVersion: '0.18.0',
    };
    const accepted = await parseSaveImport(JSON.stringify(compatibleFuture));
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(accepted.preview.newerMinorVersion).toBe(true);
      expect(accepted.preview.warnings.some(w => w.includes('0.18.0'))).toBe(true);
    }
  });

  it('链式迁移：支持 v0 早期散落键值导出自动迁移至当前协议', async () => {
    const legacyDump = {
      'deck-rogue.learning.v1': JSON.stringify({ goroutine: 'mastered' }),
      'deck-rogue.ascension.v1': '4',
      'irogue.collection.v1': JSON.stringify({ version: 1, cards: [GALLERY_IDS.cards[0]], relics: [], encounters: [] }),
    };
    const parsed = await parseSaveImport(JSON.stringify(legacyDump));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.preview.migratedFromVersion).toBe(0);
    expect(parsed.preview.payload.learning).toEqual({ goroutine: 'mastered' });
    expect(parsed.preview.payload.ascension).toBe(4);
    expect(parsed.preview.payload.collection.cards).toEqual([GALLERY_IDS.cards[0]]);
  });

  it('跨大版本优雅降级：旧版征程或战局快照不兼容时，100% 保留永久元进度并给出清晰中文说明', async () => {
    const src = createMemoryStorage();
    seedRichStorage(src);
    const base = buildSaveArchive(src);

    // 场景 A：旧版本进行中征程因规则变更不兼容（如版本字段/已删除卡牌）
    const brokenRunPayload = {
      ...base.payload,
      run: { ...base.payload.run!, version: 999, deck: [{ uid: 'x', defId: 'deleted_legacy_card_999' }] },
    };
    const archiveBrokenRun = {
      format: SAVE_FORMAT,
      schemaVersion: SAVE_SCHEMA_VERSION,
      minReaderVersion: SAVE_SCHEMA_VERSION,
      appVersion: '0.10.0',
      exportedAt: 1700000000000,
      checksum: computePayloadChecksum(brokenRunPayload),
      payload: brokenRunPayload,
    };
    const resA = await parseSaveImport(JSON.stringify(archiveBrokenRun));
    expect(resA.ok).toBe(true);
    if (!resA.ok) return;
    expect(resA.preview.payload.run).toBeNull();
    expect(resA.preview.payload.learning).toEqual({ goroutine: 'mastered', mutex: 'review', cache: 'seen' });
    expect(resA.preview.payload.campaigns.campaign_genesis?.clears).toBe(2);
    expect(resA.preview.payload.ascension).toBe(3);
    expect(resA.preview.warnings.some(w => w.includes('已安全跳过旧局并完整保留全部图鉴'))).toBe(true);

    // 场景 B：征程有效，但战斗实时快照不兼容 + 夹带已下线卡牌 ID 与已下线章节
    const brokenBattlePayload = {
      ...base.payload,
      collection: {
        cards: [GALLERY_IDS.cards[0], 'retired_card_v0_1'],
        relics: [GALLERY_IDS.relics[0], 'retired_relic_v0_1'],
        encounters: [GALLERY_IDS.encounters[0]],
      },
      campaigns: {
        ...base.payload.campaigns,
        retired_campaign_x: { clears: 1, highestAscension: 0, completedRunSeeds: [999] },
      },
      session: {
        ...base.payload.session!,
        battleState: { ...base.payload.session!.battleState!, version: 999 },
      },
    };
    const archiveBrokenBattle = {
      format: SAVE_FORMAT,
      schemaVersion: SAVE_SCHEMA_VERSION,
      minReaderVersion: SAVE_SCHEMA_VERSION,
      appVersion: '0.12.0',
      exportedAt: 1700000000000,
      checksum: computePayloadChecksum(brokenBattlePayload),
      payload: brokenBattlePayload,
    };
    const resB = await parseSaveImport(JSON.stringify(archiveBrokenBattle));
    expect(resB.ok).toBe(true);
    if (!resB.ok) return;
    expect(resB.preview.payload.run).not.toBeNull();
    expect(resB.preview.payload.session?.battleState).toBeUndefined();
    expect(resB.preview.payload.collection.cards).toEqual([GALLERY_IDS.cards[0]]);
    expect(resB.preview.payload.campaigns.campaign_genesis?.clears).toBe(2);
    expect(resB.preview.warnings.some(w => w.includes('战斗实时快照与当前规则不兼容'))).toBe(true);
    expect(resB.preview.warnings.some(w => w.includes('已下线或失效的历史收集条目'))).toBe(true);
    expect(resB.preview.warnings.some(w => w.includes('不兼容的章节记录'))).toBe(true);
  });

  it('覆盖恢复、智能合并与一键撤销导入', async () => {
    const local = createMemoryStorage();
    saveLearningProgress({ goroutine: 'seen', deadlock: 'mastered' }, local);
    overwriteCollection({ cards: [GALLERY_IDS.cards[0]], relics: [], encounters: [] }, local);
    saveCampaignProgress({
      campaign_genesis: { clears: 1, fastestTurns: 25, highestAscension: 1, completedRunSeeds: [101] },
    }, local);
    saveAscension(1, local);
    saveSettings({ ...DEFAULT_SETTINGS, visualTheme: 'titanium-bronze', quality: 'high' }, local);

    const incomingStorage = createMemoryStorage();
    saveLearningProgress({ goroutine: 'mastered', deadlock: 'seen', cache: 'review' }, incomingStorage);
    overwriteCollection({ cards: [GALLERY_IDS.cards[1]], relics: [GALLERY_IDS.relics[0]], encounters: [] }, incomingStorage);
    saveCampaignProgress({
      campaign_genesis: { clears: 2, fastestTurns: 19, highestAscension: 3, completedRunSeeds: [101, 303] },
    }, incomingStorage);
    saveAscension(3, incomingStorage);
    saveSettings({ ...DEFAULT_SETTINGS, visualTheme: 'cyber-cyan', quality: 'eco' }, incomingStorage);

    const parsed = await parseSaveImport(exportSaveJson(incomingStorage));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // 1. 智能合并：保留双方最高学习度、收集并集、去重种子合并与本机画质主题偏好
    const merged = applySaveImport(parsed.preview, 'merge', local);
    expect(merged.canRollback).toBe(true);
    expect(hasImportRollback(local)).toBe(true);
    expect(loadLearningProgress(local)).toEqual({ goroutine: 'mastered', deadlock: 'mastered', cache: 'review' });
    expect(loadCampaignProgress(local).campaign_genesis).toMatchObject({ clears: 2, fastestTurns: 19, highestAscension: 3 });
    expect(loadAscension(local)).toBe(3);
    expect(loadSettings(local)).toMatchObject({ visualTheme: 'titanium-bronze', quality: 'high' });

    // 2. 一键撤销导入：完整还原导入前的本机状态（包括精准还原收集集合，不残留合并项）
    const undone = await rollbackLastImport(local);
    expect(undone?.ok).toBe(true);
    expect(hasImportRollback(local)).toBe(false);
    expect(loadLearningProgress(local)).toEqual({ goroutine: 'seen', deadlock: 'mastered' });
    expect(JSON.parse(local.values.get(COLLECTION_KEY)!).cards).toEqual([GALLERY_IDS.cards[0]]);
    expect(loadAscension(local)).toBe(1);

    // 3. 覆盖恢复：精准替换全部集合与设置（不与本地旧集合做并集泄漏）
    const replaced = applySaveImport(parsed.preview, 'replace', local);
    expect(replaced.ok).toBe(true);
    expect(JSON.parse(local.values.get(COLLECTION_KEY)!).cards).toEqual([GALLERY_IDS.cards[1]]);
    expect(loadSettings(local)).toMatchObject({ visualTheme: 'cyber-cyan', quality: 'eco' });
  });

  it('启动期本地旧版不兼容征程清理：仅清理坏征程并完整保住图鉴与通关记录', () => {
    const s = createMemoryStorage();
    s.setItem(LEARNING_STORAGE_KEY, JSON.stringify({ goroutine: 'mastered' }));
    s.setItem(ASCENSION_KEY, '2');
    s.setItem(CAMPAIGN_PROGRESS_KEY, JSON.stringify({
      campaign_genesis: { clears: 1, fastestTurns: 20, highestAscension: 1, completedRunSeeds: [77] },
      retired_chapter: { clears: 1, highestAscension: 0, completedRunSeeds: [88] },
    }));
    s.setItem(RUN_STORAGE_KEY, JSON.stringify({ version: 99, broken: true }));

    const notice = cleanupIncompatibleLocalRun(s);
    expect(notice).toContain('已安全清理旧局并完整保留你的图鉴、收集与通关记录');
    expect(s.getItem(RUN_STORAGE_KEY)).toBeNull();
    expect(loadLearningProgress(s)).toEqual({ goroutine: 'mastered' });
    expect(loadAscension(s)).toBe(2);
    // 单章节隔离：失效章节被跳过，合法章节完整保留
    expect(loadCampaignProgress(s)).toEqual({
      campaign_genesis: { clears: 1, fastestTurns: 20, highestAscension: 1, completedRunSeeds: [77] },
    });
    // 第二次启动不再重复提醒
    expect(cleanupIncompatibleLocalRun(s)).toBeNull();
  });
});
