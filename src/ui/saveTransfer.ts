import {
  clearRun,
  getRulesVersion,
  isCampaignId,
  loadRun,
  MAX_ASCENSION_LEVEL,
  migrateRunData,
  RUN_STORAGE_KEY,
  type BattleState,
  type CampaignId,
  type HeroClassId,
  type RunState,
} from '../engine';
import { APP_VERSION } from '../version';
import {
  GALLERY_IDS,
  loadCollection,
  mergeCollection,
  overwriteCollection,
  type Collection,
} from '../themes/collectionStore';
import { DEFAULT_THEME_ID, getThemePack, loadThemeId, saveThemeId, THEMES } from '../themes/gameRegistry';
import {
  loadLearningProgress,
  saveLearningProgress,
  type KnowledgeStatus,
  type LearningProgress,
} from '../themes/learningStore';
import {
  loadAscension,
  loadClassRecords,
  saveAscension,
  saveClassRecords,
  type ClassRecords,
} from './ascensionStore';
import {
  loadCampaignProgress,
  saveCampaignProgress,
  type CampaignProgress,
} from './campaignStore';
import {
  loadChallengeRecords,
  mergeChallengeRecords,
  sanitizeChallengeRecords,
  saveChallengeRecords,
  type ChallengeRecords,
} from './challengeStore';
import {
  loadDailyRecords,
  mergeDailyRecords,
  sanitizeDailyRecords,
  saveDailyRecords,
  type DailyRecords,
} from './dailyStore';
import {
  loadOnboarding,
  mergeOnboarding,
  sanitizeOnboarding,
  saveOnboarding,
  type OnboardingProgress,
} from './onboardingStore';
import { loadMuted, saveMuted } from './mutedStore';
import {
  beginRunLearning,
  clearRunLearning,
  readRawRunLearning,
} from './runLearningStore';
import {
  ACTIVE_RUN_KEY,
  clearActiveRun,
  loadActiveRunAndSession,
  matchingBattle,
  requiresBattleSnapshot,
  saveActiveRunAndSession,
  SESSION_KEY,
  type GameSession,
} from './sessionStore';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  parseSettings,
  saveSettings,
  type GameSettings,
} from './settingsStore';

export const SAVE_FORMAT = 'irogue-save' as const;
export const SAVE_SCHEMA_VERSION = 1;
export const SAVE_CODE_PREFIX_RAW = 'IROGUE1:';
export const SAVE_CODE_PREFIX_ZLIB = 'IROGUE1Z:';
export const PRE_IMPORT_BACKUP_KEY = 'irogue.backup.pre-import.v1';

/** 未来卡牌、插件、遭遇或知识词条改名/合并时在此登记旧 ID 映射，旧存档导入时自动重定向，进度零丢失。 */
export const LEGACY_ID_ALIASES: Readonly<{
  cards: Readonly<Record<string, string>>;
  relics: Readonly<Record<string, string>>;
  encounters: Readonly<Record<string, string>>;
  knowledge: Readonly<Record<string, string>>;
}> = {
  cards: {},
  relics: {},
  encounters: {},
  knowledge: {},
};

export type SaveTransferPort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type SaveImportMode = 'replace' | 'merge';

export interface SavePayloadV1 {
  learning: LearningProgress;
  collection: Collection;
  campaigns: CampaignProgress;
  ascension: number;
  classRecords: ClassRecords;
  challengeRecords?: ChallengeRecords;
  dailyRecords?: DailyRecords;
  onboarding?: OnboardingProgress;
  themeId: string;
  settings: GameSettings;
  muted: boolean;
  run: RunState | null;
  session: GameSession | null;
  runLearning: { seed: number; progress: LearningProgress } | null;
}

export interface SaveArchiveV1 {
  format: typeof SAVE_FORMAT;
  schemaVersion: 1;
  minReaderVersion: 1;
  appVersion: string;
  exportedAt: number;
  checksum: string;
  payload: SavePayloadV1;
}

export interface SaveImportStats {
  learningDiscovered: number;
  learningMastered: number;
  collectionCards: number;
  collectionRelics: number;
  collectionEncounters: number;
  campaignClears: number;
  clearedCampaignCount: number;
  ascension: number;
  hasRun: boolean;
  hasBattleSnapshot: boolean;
}

export interface ParsedSavePreview {
  sourceAppVersion: string;
  sourceSchemaVersion: number;
  exportedAt: number | null;
  migratedFromVersion?: number;
  newerMinorVersion?: boolean;
  payload: SavePayloadV1;
  stats: SaveImportStats;
  warnings: string[];
}

export type SaveImportParseResult =
  | { ok: true; preview: ParsedSavePreview }
  | {
    ok: false;
    code: 'empty' | 'malformed' | 'checksum_mismatch' | 'unsupported_future_version';
    message: string;
  };

export interface ApplySaveResult {
  ok: boolean;
  persisted: boolean;
  payload: SavePayloadV1;
  warnings: string[];
  canRollback: boolean;
}

const STATUS_RANK: Record<KnowledgeStatus, number> = {
  unseen: 0,
  seen: 1,
  review: 2,
  mastered: 3,
};

const VALID_HERO_CLASSES: readonly HeroClassId[] = ['concurrency', 'resilience', 'ops'];
const LEGACY_RUN_KEY = 'deck-rogue.run.v2';

function defaultStorage(): SaveTransferPort | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isKnowledgeId(id: string): boolean {
  return /^[a-z][a-z0-9_-]{0,127}$/.test(id) && id !== 'constructor' && id !== 'prototype';
}

function isKnowledgeStatus(value: unknown): value is KnowledgeStatus {
  return value === 'unseen' || value === 'seen' || value === 'review' || value === 'mastered';
}

function emptyCollection(): Collection {
  return { cards: [], relics: [], encounters: [] };
}

/** 递归按字典序序列化对象键，确保 JSON 美化重排后校验和依旧完全一致。 */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(item => (item === undefined ? 'null' : canonicalStringify(item))).join(',') + ']';
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + canonicalStringify(v)).join(',') + '}';
}

/** FNV-1a 32-bit 校验和，用于即时发现粘贴截断、少字或损坏的存档码。 */
export function computePayloadChecksum(payload: unknown): string {
  const input = canonicalStringify(payload);
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function compressDeflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'function') throw new Error('CompressionStream unavailable');
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const payloadCopy = new Uint8Array(bytes.byteLength);
  payloadCopy.set(bytes);
  void writer.write(payloadCopy);
  void writer.close();
  const response = new Response(cs.readable);
  return new Uint8Array(await response.arrayBuffer());
}

async function decompressDeflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') throw new Error('DecompressionStream unavailable');
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const payloadCopy = new Uint8Array(bytes.byteLength);
  payloadCopy.set(bytes);
  void writer.write(payloadCopy);
  void writer.close();
  const response = new Response(ds.readable);
  return new Uint8Array(await response.arrayBuffer());
}

export function buildSaveArchive(storage: SaveTransferPort | undefined = defaultStorage(), now = Date.now()): SaveArchiveV1 {
  const themeId = loadThemeId(storage);
  const theme = getThemePack(themeId);
  const learning = loadLearningProgress(storage);
  const { run, session } = loadActiveRunAndSession(storage);
  const collection = loadCollection(theme, learning, run, session?.battleState ?? null, storage);
  const campaigns = loadCampaignProgress(storage);
  const ascension = loadAscension(storage);
  const classRecords = loadClassRecords(storage);
  const challengeRecords = loadChallengeRecords(storage);
  const dailyRecords = loadDailyRecords(storage);
  const onboarding = loadOnboarding(storage);
  const settings = loadSettings(storage);
  const muted = loadMuted(storage);
  const rawRunLearning = run ? readRawRunLearning(storage) : null;
  const runLearning = run && rawRunLearning && rawRunLearning.seed === run.seed ? rawRunLearning : null;

  const payload: SavePayloadV1 = {
    learning,
    collection,
    campaigns,
    ascension,
    classRecords,
    ...(Object.keys(challengeRecords).length ? { challengeRecords } : {}),
    ...(Object.keys(dailyRecords).length ? { dailyRecords } : {}),
    ...(onboarding.seen.length || onboarding.skippedAll ? { onboarding } : {}),
    themeId,
    settings,
    muted,
    run,
    session,
    runLearning,
  };
  return {
    format: SAVE_FORMAT,
    schemaVersion: SAVE_SCHEMA_VERSION,
    minReaderVersion: SAVE_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    exportedAt: now,
    checksum: computePayloadChecksum(payload),
    payload,
  };
}

export function exportSaveJson(storage: SaveTransferPort | undefined = defaultStorage(), now = Date.now()): string {
  return JSON.stringify(buildSaveArchive(storage, now), null, 2);
}

/** 同步编码为未压缩存档码，用于不支持 CompressionStream 的兜底环境或测试。 */
export function encodeSaveCodeSync(archive: SaveArchiveV1): string {
  const bytes = new TextEncoder().encode(JSON.stringify(archive));
  return SAVE_CODE_PREFIX_RAW + bytesToBase64Url(bytes);
}

/** 优先使用 deflate-raw 压缩存档码（缩短约 70%），环境不支持时无感回落到未压缩格式。 */
export async function encodeSaveCode(archive: SaveArchiveV1): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(archive));
  try {
    const compressed = await compressDeflateRaw(bytes);
    return SAVE_CODE_PREFIX_ZLIB + bytesToBase64Url(compressed);
  } catch {
    return SAVE_CODE_PREFIX_RAW + bytesToBase64Url(bytes);
  }
}

export function buildSaveFilename(now = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `irogue-save-v${APP_VERSION}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
}

function parseJsonLoose(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch { return raw; }
}

/**
 * 链式结构迁移注册表：未来新增 schemaVersion N+1 时，只需在此登记 migrations[N] 的纯转换函数。
 * v0 -> v1 支持将早期散落的 localStorage 键值导出对象自动收拢为统一信封格式。
 */
type SchemaMigrationFn = (payload: Record<string, unknown>) => Record<string, unknown>;

const SCHEMA_MIGRATIONS: Readonly<Record<number, SchemaMigrationFn>> = {
  0: raw => ({
    learning: parseJsonLoose(raw.learning ?? raw['irogue.learning.v2'] ?? raw['deck-rogue.learning.v1']),
    collection: parseJsonLoose(raw.collection ?? raw['irogue.collection.v1']),
    campaigns: parseJsonLoose(raw.campaigns ?? raw['irogue.campaigns.v1']),
    ascension: parseJsonLoose(raw.ascension ?? raw['irogue.ascension.v2'] ?? raw['deck-rogue.ascension.v1']),
    classRecords: parseJsonLoose(raw.classRecords ?? raw['irogue.class-records.v1']),
    themeId: parseJsonLoose(raw.themeId ?? raw['irogue.theme.v2'] ?? raw['deck-rogue.theme.v1']),
    settings: parseJsonLoose(raw.settings ?? raw['irogue.settings.v3'] ?? raw['deck-rogue.settings.v2']),
    muted: parseJsonLoose(raw.muted ?? raw['irogue.muted.v1'] ?? raw['deck-rogue.muted']),
    run: parseJsonLoose(raw.run ?? raw['irogue.run.v3'] ?? raw['deck-rogue.run.v2']),
    session: parseJsonLoose(raw.session ?? raw['irogue.session.v1']),
    runLearning: parseJsonLoose(raw.runLearning ?? raw['irogue.run-learning.v1']),
  }),
};

const RECOGNIZED_LEGACY_KEYS = [
  'learning', 'collection', 'campaigns', 'ascension', 'classRecords', 'themeId', 'settings', 'muted', 'run', 'session',
  'irogue.learning.v2', 'deck-rogue.learning.v1', 'irogue.collection.v1', 'irogue.campaigns.v1',
  'irogue.ascension.v2', 'deck-rogue.ascension.v1', 'irogue.class-records.v1', 'irogue.theme.v2',
  'irogue.settings.v3', 'deck-rogue.settings.v2', 'irogue.muted.v1', 'irogue.run.v3', 'deck-rogue.run.v2', 'irogue.session.v1',
];

function sanitizeLearning(raw: unknown, warnings: string[]): LearningProgress {
  const result: LearningProgress = {};
  if (!isRecord(raw)) return result;
  let dropped = 0;
  for (const [origKey, val] of Object.entries(raw)) {
    const mapped = LEGACY_ID_ALIASES.knowledge[origKey] ?? origKey;
    if (!isKnowledgeId(mapped) || !isKnowledgeStatus(val)) {
      dropped++;
      continue;
    }
    const prev = result[mapped];
    if (!prev || STATUS_RANK[val] > STATUS_RANK[prev]) result[mapped] = val;
  }
  if (dropped > 0) warnings.push(`已跳过 ${dropped} 条无效的历史图鉴状态，其余学习记录完整保留。`);
  return result;
}

function sanitizeCollection(raw: unknown, warnings: string[]): Collection {
  if (!isRecord(raw)) return emptyCollection();
  const remapped: Partial<Collection> = {};
  let retiredCount = 0;
  for (const group of ['cards', 'relics', 'encounters'] as const) {
    const list = raw[group];
    if (!Array.isArray(list)) continue;
    const allowed = new Set(GALLERY_IDS[group]);
    const aliasMap = LEGACY_ID_ALIASES[group];
    const kept: string[] = [];
    for (const item of list) {
      if (typeof item !== 'string') { retiredCount++; continue; }
      const target = aliasMap[item] ?? item;
      if (allowed.has(target)) kept.push(target);
      else retiredCount++;
    }
    remapped[group] = kept;
  }
  if (retiredCount > 0) warnings.push(`已自动过滤 ${retiredCount} 条已下线或失效的历史收集条目，其余收集完整保留。`);
  return mergeCollection(emptyCollection(), remapped);
}

function sanitizeCampaigns(raw: unknown, warnings: string[]): CampaignProgress {
  const result: CampaignProgress = {};
  if (!isRecord(raw)) return result;
  let dropped = 0;
  for (const [id, record] of Object.entries(raw)) {
    if (!isCampaignId(id) || !isRecord(record)) { dropped++; continue; }
    const clears = record.clears;
    const fastestTurns = record.fastestTurns;
    const highestAscension = record.highestAscension;
    const seeds = record.completedRunSeeds;
    if (!isInteger(clears, 1, 1000000) ||
      (fastestTurns !== undefined && !isInteger(fastestTurns, 1, 1000000)) ||
      !isInteger(highestAscension, 0, MAX_ASCENSION_LEVEL) ||
      !Array.isArray(seeds) || !seeds.every(s => isInteger(s, 0, 0xffffffff)) ||
      new Set(seeds).size !== seeds.length || clears !== seeds.length) {
      dropped++;
      continue;
    }
    result[id] = {
      clears,
      ...(fastestTurns !== undefined ? { fastestTurns } : {}),
      highestAscension,
      completedRunSeeds: [...seeds],
    };
  }
  if (dropped > 0) warnings.push(`已跳过 ${dropped} 条与当前版本不兼容的章节记录，其余通关成绩完整保留。`);
  return result;
}

function sanitizeClassRecords(raw: unknown): ClassRecords {
  const result: ClassRecords = {};
  if (!isRecord(raw)) return result;
  for (const id of VALID_HERO_CLASSES) {
    const n = raw[id];
    if (isInteger(n, 0, MAX_ASCENSION_LEVEL)) result[id] = n;
  }
  return result;
}

function sanitizeAscension(raw: unknown): number {
  if (!isInteger(raw, 0, MAX_ASCENSION_LEVEL)) return 0;
  return raw;
}

function sanitizeSession(raw: unknown, run: RunState | null, warnings: string[]): { session: GameSession | null; hadInvalidBattleSnapshot: boolean } {
  if (!isRecord(raw)) return { session: null, hadInvalidBattleSnapshot: false };
  if ((raw.screen !== 'home' && raw.screen !== 'run') || typeof raw.updatedAt !== 'number' || !Number.isFinite(raw.updatedAt) || raw.updatedAt < 0) {
    return { session: null, hadInvalidBattleSnapshot: raw.battleState !== undefined };
  }
  const base: GameSession = {
    screen: run ? raw.screen : 'home',
    updatedAt: raw.updatedAt,
    ...(typeof raw.hintDismissed === 'boolean' ? { hintDismissed: raw.hintDismissed } : {}),
  };
  let hadInvalidBattleSnapshot = false;
  if (raw.battleState !== undefined) {
    const matches = !!run && raw.runSeed === run.seed && raw.nodeId === run.currentNodeId &&
      raw.playerMaxHp === run.playerMaxHp && matchingBattle(raw.battleState, run);
    if (matches && run) {
      base.battleState = raw.battleState as BattleState;
      base.runSeed = run.seed;
      base.nodeId = run.currentNodeId;
      base.playerMaxHp = run.playerMaxHp;
    } else {
      hadInvalidBattleSnapshot = true;
      if (run && !requiresBattleSnapshot(run) && !(getRulesVersion(run) >= 2 && run.status === 'in_battle')) {
        warnings.push('进行中的征程已完整保留，但战斗实时快照与当前规则不兼容，恢复后将从当前关卡开战前重新进入。');
      }
    }
  }
  return { session: base, hadInvalidBattleSnapshot };
}

function sanitizeRunLearning(raw: unknown, run: RunState | null): { seed: number; progress: LearningProgress } | null {
  if (!run || !isRecord(raw) || raw.seed !== run.seed || !isRecord(raw.progress)) return null;
  const progress: LearningProgress = {};
  for (const [k, v] of Object.entries(raw.progress)) {
    if (isKnowledgeId(k) && isKnowledgeStatus(v)) progress[k] = v;
  }
  return { seed: run.seed, progress };
}

export function computeSaveStats(payload: SavePayloadV1): SaveImportStats {
  const statuses = Object.values(payload.learning);
  const campaignEntries = Object.values(payload.campaigns).filter(Boolean);
  return {
    learningDiscovered: statuses.filter(s => s !== 'unseen').length,
    learningMastered: statuses.filter(s => s === 'mastered').length,
    collectionCards: payload.collection.cards.length,
    collectionRelics: payload.collection.relics.length,
    collectionEncounters: payload.collection.encounters.length,
    campaignClears: campaignEntries.reduce((sum, entry) => sum + (entry?.clears ?? 0), 0),
    clearedCampaignCount: campaignEntries.filter(entry => (entry?.clears ?? 0) > 0).length,
    ascension: payload.ascension,
    hasRun: !!payload.run,
    hasBattleSnapshot: !!payload.session?.battleState,
  };
}

function parseDecodedObject(decoded: unknown): SaveImportParseResult {
  if (!isRecord(decoded)) {
    return { ok: false, code: 'malformed', message: '未识别到有效的 IROGUE 存档内容，请确认粘贴的是完整存档码或导出的 .json 文件。' };
  }
  const warnings: string[] = [];
  let sourceAppVersion = '未知旧版';
  let sourceSchemaVersion = 0;
  let exportedAt: number | null = null;
  let newerMinorVersion = false;
  let rawPayload: Record<string, unknown>;

  if (decoded.format === SAVE_FORMAT) {
    sourceAppVersion = typeof decoded.appVersion === 'string' && decoded.appVersion.trim() ? decoded.appVersion.trim() : '未知版本';
    sourceSchemaVersion = isInteger(decoded.schemaVersion, 0, 9999) ? decoded.schemaVersion : 1;
    const minReader = isInteger(decoded.minReaderVersion, 1, 9999) ? decoded.minReaderVersion : sourceSchemaVersion;
    exportedAt = typeof decoded.exportedAt === 'number' && Number.isFinite(decoded.exportedAt) && decoded.exportedAt > 0 ? decoded.exportedAt : null;

    if (minReader > SAVE_SCHEMA_VERSION) {
      return {
        ok: false,
        code: 'unsupported_future_version',
        message: `该存档由更新版本（v${sourceAppVersion}，协议 v${sourceSchemaVersion}）导出，当前游戏版本（v${APP_VERSION}，最高支持协议 v${SAVE_SCHEMA_VERSION}）无法安全读取。请刷新或升级到最新版本后再导入。`,
      };
    }
    if (!isRecord(decoded.payload)) {
      return { ok: false, code: 'malformed', message: '存档文件缺少有效的数据载荷，无法导入。' };
    }
    if (typeof decoded.checksum === 'string' && decoded.checksum.length > 0) {
      const expected = computePayloadChecksum(decoded.payload);
      if (decoded.checksum.toLowerCase() !== expected) {
        return {
          ok: false,
          code: 'checksum_mismatch',
          message: '存档码校验未通过，可能是复制不完整、夹带多余字符或文件已损坏，请重新导出后再试。',
        };
      }
    }
    if (sourceSchemaVersion > SAVE_SCHEMA_VERSION) {
      newerMinorVersion = true;
      warnings.push(`该存档由更新版本（v${sourceAppVersion}）导出，已恢复当前版本兼容的全部进度，新增扩展字段已安全忽略。`);
    }
    rawPayload = { ...decoded.payload };
  } else {
    // 兼容早期未封装的键值导出 JSON（作为 schemaVersion 0 走链式迁移管线）。
    const hasKnownKey = RECOGNIZED_LEGACY_KEYS.some(k => Object.hasOwn(decoded, k));
    if (!hasKnownKey) {
      return { ok: false, code: 'malformed', message: '未识别到有效的 IROGUE 存档内容，请确认粘贴的是完整存档码或导出的 .json 文件。' };
    }
    sourceSchemaVersion = 0;
    rawPayload = { ...decoded };
  }

  let currentVersion = sourceSchemaVersion;
  while (currentVersion < SAVE_SCHEMA_VERSION) {
    const migrate = SCHEMA_MIGRATIONS[currentVersion];
    if (!migrate) {
      return {
        ok: false,
        code: 'malformed',
        message: `缺少从协议 v${currentVersion} 升级的迁移规则，无法解析该旧版存档。`,
      };
    }
    rawPayload = migrate(rawPayload);
    currentVersion++;
  }

  const learning = sanitizeLearning(rawPayload.learning, warnings);
  const collection = sanitizeCollection(rawPayload.collection, warnings);
  const campaigns = sanitizeCampaigns(rawPayload.campaigns, warnings);
  const ascension = sanitizeAscension(rawPayload.ascension);
  const classRecords = sanitizeClassRecords(rawPayload.classRecords);
  const challengeRecords = sanitizeChallengeRecords(rawPayload.challengeRecords);
  const dailyRecords = sanitizeDailyRecords(rawPayload.dailyRecords);
  const onboarding = sanitizeOnboarding(rawPayload.onboarding);

  const rawThemeId = rawPayload.themeId;
  let themeId = DEFAULT_THEME_ID;
  if (typeof rawThemeId === 'string' && Object.hasOwn(THEMES, rawThemeId)) {
    themeId = rawThemeId;
  } else if (typeof rawThemeId === 'string' && rawThemeId.length > 0) {
    warnings.push(`存档中的主题包「${rawThemeId}」当前不可用，已切换为默认主题。`);
  }

  const settings = parseSettings(rawPayload.settings ?? DEFAULT_SETTINGS);
  const muted = typeof rawPayload.muted === 'boolean' ? rawPayload.muted : false;

  // 征程与战局按规则严格校验；若因跨大版本规则变更不兼容，优雅降级跳过旧局并保住全部永久元进度。
  let run: RunState | null = null;
  if (rawPayload.run !== null && rawPayload.run !== undefined) {
    run = migrateRunData(rawPayload.run);
    if (!run) {
      warnings.push('旧版本进行中的征程与当前版本规则不兼容，已安全跳过旧局并完整保留全部图鉴、收集、通关记录与设置。');
    }
  }
  const { session: parsedSession, hadInvalidBattleSnapshot } = sanitizeSession(rawPayload.session, run, warnings);
  let session = parsedSession;
  const mustRejectStartedBattle = !!run && (requiresBattleSnapshot(run) || (getRulesVersion(run) >= 2 && run.status === 'in_battle' && hadInvalidBattleSnapshot)) && !session?.battleState;
  if (mustRejectStartedBattle) {
    // 已开战或携带损坏战斗快照的 v2 征程无法安全重建已消费效果，放弃该场未完成征程，永久进度全部保留。
    warnings.push('进行中的在途战斗快照缺失、损坏或与当前征程不匹配，已跳过该场未完成征程以避免长期效果重复扣减，全部图鉴、收集、通关记录与设置已完整保留。');
    run = null;
    if (session) {
      session = {
        screen: 'home',
        updatedAt: session.updatedAt,
        ...(session.hintDismissed !== undefined ? { hintDismissed: session.hintDismissed } : {}),
      };
    }
  }
  const runLearning = sanitizeRunLearning(rawPayload.runLearning, run);

  const payload: SavePayloadV1 = {
    learning,
    collection,
    campaigns,
    ascension,
    classRecords,
    ...(Object.keys(challengeRecords).length ? { challengeRecords } : {}),
    ...(Object.keys(dailyRecords).length ? { dailyRecords } : {}),
    ...(onboarding.seen.length || onboarding.skippedAll ? { onboarding } : {}),
    themeId,
    settings,
    muted,
    run,
    session,
    runLearning,
  };

  return {
    ok: true,
    preview: {
      sourceAppVersion,
      sourceSchemaVersion,
      exportedAt,
      ...(sourceSchemaVersion < SAVE_SCHEMA_VERSION ? { migratedFromVersion: sourceSchemaVersion } : {}),
      ...(newerMinorVersion ? { newerMinorVersion: true } : {}),
      payload,
      stats: computeSaveStats(payload),
      warnings,
    },
  };
}

/** 解析粘贴的存档码（IROGUE1Z / IROGUE1）或导入的 .json 文件文本，返回带兼容报告的预览对象。 */
export async function parseSaveImport(rawInput: string): Promise<SaveImportParseResult> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, code: 'empty', message: '请先粘贴存档码，或选择一个导出的 .json 存档文件。' };
  }
  const compact = trimmed.replace(/\s+/g, '');
  try {
    let jsonText = trimmed;
    if (compact.startsWith(SAVE_CODE_PREFIX_ZLIB)) {
      const bytes = base64UrlToBytes(compact.slice(SAVE_CODE_PREFIX_ZLIB.length));
      const inflated = await decompressDeflateRaw(bytes);
      jsonText = new TextDecoder().decode(inflated);
    } else if (compact.startsWith(SAVE_CODE_PREFIX_RAW)) {
      const bytes = base64UrlToBytes(compact.slice(SAVE_CODE_PREFIX_RAW.length));
      jsonText = new TextDecoder().decode(bytes);
    }
    const parsed: unknown = JSON.parse(jsonText);
    return parseDecodedObject(parsed);
  } catch {
    return {
      ok: false,
      code: 'malformed',
      message: '存档码格式无效或内容已截断，请确认完整复制了以 IROGUE1 开头的整段字符，或改用导出的 .json 文件。',
    };
  }
}

function mergePayloads(local: SavePayloadV1, incoming: SavePayloadV1): { merged: SavePayloadV1; warnings: string[] } {
  const warnings: string[] = [];
  const learning: LearningProgress = { ...local.learning };
  for (const [id, status] of Object.entries(incoming.learning)) {
    const prev = learning[id];
    if (!prev || STATUS_RANK[status] > STATUS_RANK[prev]) learning[id] = status;
  }
  const collection = mergeCollection(local.collection, incoming.collection);
  const campaigns: CampaignProgress = { ...local.campaigns };
  for (const [id, rec] of Object.entries(incoming.campaigns) as [CampaignId, NonNullable<CampaignProgress[CampaignId]>][]) {
    if (!rec) continue;
    const prev = campaigns[id];
    if (!prev) {
      campaigns[id] = { ...rec, completedRunSeeds: [...rec.completedRunSeeds] };
      continue;
    }
    const seeds = Array.from(new Set([...prev.completedRunSeeds, ...rec.completedRunSeeds]));
    const fastest = prev.fastestTurns !== undefined && rec.fastestTurns !== undefined
      ? Math.min(prev.fastestTurns, rec.fastestTurns)
      : (prev.fastestTurns ?? rec.fastestTurns);
    campaigns[id] = {
      clears: seeds.length,
      ...(fastest !== undefined ? { fastestTurns: fastest } : {}),
      highestAscension: Math.max(prev.highestAscension, rec.highestAscension),
      completedRunSeeds: seeds,
    };
  }
  const ascension = Math.max(local.ascension, incoming.ascension);
  const classRecords: ClassRecords = { ...local.classRecords };
  for (const id of VALID_HERO_CLASSES) {
    const a = local.classRecords[id], b = incoming.classRecords[id];
    if (a !== undefined || b !== undefined) classRecords[id] = Math.max(a ?? 0, b ?? 0);
  }

  let run = local.run;
  let session = local.session;
  let runLearning = local.runLearning;
  if (!local.run && incoming.run) {
    run = incoming.run;
    session = incoming.session;
    runLearning = incoming.runLearning;
  } else if (local.run && incoming.run) {
    warnings.push('本机已有进行中的征程，智能合并已保留本机当前战局（如需改用导入征程，请选择「覆盖恢复」）。');
  }

  const challengeRecords = mergeChallengeRecords(local.challengeRecords ?? {}, incoming.challengeRecords ?? {});
  const dailyRecords = mergeDailyRecords(local.dailyRecords ?? {}, incoming.dailyRecords ?? {}, run);
  const onboarding = mergeOnboarding(
    local.onboarding ?? { seen: [], skippedAll: false },
    incoming.onboarding ?? { seen: [], skippedAll: false },
  );

  return {
    merged: {
      learning,
      collection,
      campaigns,
      ascension,
      classRecords,
      ...(Object.keys(challengeRecords).length ? { challengeRecords } : {}),
      ...(Object.keys(dailyRecords).length ? { dailyRecords } : {}),
      ...(onboarding.seen.length || onboarding.skippedAll ? { onboarding } : {}),
      // 智能合并保留当前设备的音量、画质与主题偏好。
      themeId: local.themeId,
      settings: local.settings,
      muted: local.muted,
      run,
      session,
      runLearning,
    },
    warnings,
  };
}

function writePayloadToStorage(payload: SavePayloadV1, storage: SaveTransferPort | undefined): boolean {
  if (!storage) return false;
  let persisted = true;
  persisted = saveLearningProgress(payload.learning, storage) && persisted;
  persisted = overwriteCollection(payload.collection, storage) && persisted;
  persisted = saveCampaignProgress(payload.campaigns, storage) && persisted;
  persisted = saveAscension(payload.ascension, storage) && persisted;
  persisted = saveClassRecords(payload.classRecords, storage) && persisted;
  persisted = saveChallengeRecords(payload.challengeRecords ?? {}, storage) && persisted;
  persisted = saveDailyRecords(payload.dailyRecords ?? {}, storage) && persisted;
  persisted = saveOnboarding(payload.onboarding ?? { seen: [], skippedAll: false }, storage) && persisted;
  persisted = saveThemeId(payload.themeId, storage) && persisted;
  persisted = saveSettings(payload.settings, storage) && persisted;
  persisted = saveMuted(payload.muted, storage) && persisted;

  if (payload.run) {
    if (payload.runLearning && payload.runLearning.seed === payload.run.seed) {
      persisted = beginRunLearning(payload.runLearning.seed, payload.runLearning.progress, storage) && persisted;
    } else {
      clearRunLearning(storage);
    }
    const nextSession: GameSession = payload.session ?? { screen: 'run', updatedAt: Date.now() };
    persisted = saveActiveRunAndSession(payload.run, nextSession, storage) && persisted;
  } else {
    persisted = clearActiveRun(storage) && persisted;
    clearRunLearning(storage);
    try {
      storage.setItem(SESSION_KEY, JSON.stringify({
        screen: 'home',
        ...(payload.session?.hintDismissed !== undefined ? { hintDismissed: payload.session.hintDismissed } : {}),
        updatedAt: Date.now(),
      }));
    } catch {
      persisted = false;
    }
  }
  return persisted;
}

/**
 * 将解析并核对后的存档写入本地存储。
 * 写入前自动在 PRE_IMPORT_BACKUP_KEY 留存本机快照，支持一键撤销本次导入。
 */
export function applySaveImport(
  preview: ParsedSavePreview,
  mode: SaveImportMode,
  storage: SaveTransferPort | undefined = defaultStorage(),
  options: { saveRollbackBackup?: boolean } = {},
): ApplySaveResult {
  const saveBackup = options.saveRollbackBackup !== false;
  const localArchive = buildSaveArchive(storage);
  let canRollback = false;
  if (saveBackup && storage) {
    try {
      storage.setItem(PRE_IMPORT_BACKUP_KEY, JSON.stringify(localArchive));
      canRollback = true;
    } catch {
      canRollback = false;
    }
  }

  let finalPayload = preview.payload;
  const warnings = [...preview.warnings];
  if (mode === 'merge') {
    const merged = mergePayloads(localArchive.payload, preview.payload);
    finalPayload = merged.merged;
    warnings.push(...merged.warnings);
  }

  const persisted = writePayloadToStorage(finalPayload, storage);
  return { ok: true, persisted, payload: finalPayload, warnings, canRollback };
}

export function hasImportRollback(storage: SaveTransferPort | undefined = defaultStorage()): boolean {
  try {
    return !!storage?.getItem(PRE_IMPORT_BACKUP_KEY);
  } catch {
    return false;
  }
}

/** 撤销最近一次存档导入，完整还原导入前的本机快照。 */
export async function rollbackLastImport(storage: SaveTransferPort | undefined = defaultStorage()): Promise<ApplySaveResult | null> {
  if (!storage) return null;
  let raw: string | null = null;
  try { raw = storage.getItem(PRE_IMPORT_BACKUP_KEY); } catch { return null; }
  if (!raw) return null;
  const parsed = await parseSaveImport(raw);
  if (!parsed.ok) return null;
  const result = applySaveImport(parsed.preview, 'replace', storage, { saveRollbackBackup: false });
  try { storage.removeItem(PRE_IMPORT_BACKUP_KEY); } catch { /* 忽略清理异常。 */ }
  return { ...result, canRollback: false };
}

/**
 * 启动期检测：若本地存在旧版本留下的不兼容征程记录，仅清理损坏的旧局，
 * 完整保留全部图鉴、收集与通关成就，并向玩家返回清晰提示。
 */
export function cleanupIncompatibleLocalRun(storage: SaveTransferPort | undefined = defaultStorage()): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ACTIVE_RUN_KEY) ?? storage.getItem(RUN_STORAGE_KEY) ?? storage.getItem(LEGACY_RUN_KEY);
    if (!raw) return null;
    if (loadActiveRunAndSession(storage).run || loadRun(storage)) return null;
    clearActiveRun(storage);
    clearRun(storage);
    clearRunLearning(storage);
    return '检测到旧版本未完成的征程与当前规则不兼容，已安全清理旧局并完整保留你的图鉴、收集与通关记录。';
  } catch {
    return null;
  }
}
