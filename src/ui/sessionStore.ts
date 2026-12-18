import { clearRun, getRulesVersion, isBattleState, isRunState, loadRun, migrateRunData, saveRun, type BattleState, type RunState } from '../engine';
import { loadLearningProgress } from '../themes/learningStore';
import type { GameSettings } from './settingsStore';

export const SESSION_KEY = 'irogue.session.v1';
export const ACTIVE_RUN_KEY = 'irogue.active.v1';
export interface GameSession {
  screen: 'home' | 'run'; battleState?: BattleState; hintDismissed?: boolean; updatedAt: number;
  /** 战斗快照绑定征程和地图节点，防止其他标签页的快照串用。 */
  runSeed?: number; nodeId?: string; playerMaxHp?: number;
}
export interface ActiveRunRecord {
  version: 1;
  run: RunState;
  session: GameSession;
}
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
function resolveStorage(storage?: StoragePort): StoragePort | null {
  if (storage) return storage;
  return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
}

/** 判断征程是否已经进入并消费了当前节点的开战修正/长期效果，此时必须携带匹配且合法的战斗快照。 */
export function requiresBattleSnapshot(run: RunState | null): boolean {
  return !!run && run.status === 'in_battle' && run.battleStartedNodeId !== undefined && run.battleStartedNodeId === run.currentNodeId;
}

/** 快照只能恢复到当前征程的同一场遭遇，不能替代征程存档本身。 */
export function matchingBattle(value: unknown, run: RunState | null): value is BattleState {
  if (!run || run.status !== 'in_battle' || !isBattleState(value)) return false;
  const node = run.map.nodes.find(n => n.id === run.currentNodeId);
  const rv = getRulesVersion(run);
  return value.encounterId === node?.encounterId &&
    value.player.maxHp === run.playerMaxHp &&
    (value.playerClassId ?? 'concurrency') === (run.classId ?? 'concurrency') &&
    getRulesVersion(value) === rv &&
    (rv < 3 || (
      value.playerLoadoutId === run.loadoutId &&
      value.bossVariantId === (node?.type === 'boss' ? run.bossVariantId : undefined) &&
      value.challengeMode === run.challengeMode
    )) &&
    value.relicIds.length === run.relicIds.length &&
    value.relicIds.every((id, index) => id === run.relicIds[index]);
}
function parseSessionObject(value: unknown, run: RunState | null): GameSession | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if ((r.screen !== 'home' && r.screen !== 'run') || typeof r.updatedAt !== 'number' || !Number.isFinite(r.updatedAt) || r.updatedAt < 0) return null;
  return {
    screen: r.screen,
    updatedAt: r.updatedAt,
    ...(typeof r.hintDismissed === 'boolean' ? { hintDismissed: r.hintDismissed } : {}),
    ...(run && r.runSeed === run.seed && r.nodeId === run.currentNodeId && r.playerMaxHp === run.playerMaxHp && matchingBattle(r.battleState, run)
      ? { battleState: r.battleState, runSeed: run.seed, nodeId: run.currentNodeId, playerMaxHp: run.playerMaxHp } : {}),
  };
}
export function loadSession(storage?: StoragePort, run = loadRun(storage)): GameSession | null {
  try {
    const target = resolveStorage(storage);
    if (!target) return null;
    const value: unknown = JSON.parse(target.getItem(SESSION_KEY) ?? 'null');
    return parseSessionObject(value, run);
  } catch { return null; }
}
export function saveSession(session: GameSession, storage?: StoragePort): boolean {
  try {
    const target = resolveStorage(storage);
    if (!target) return false;
    target.setItem(SESSION_KEY, JSON.stringify(session));
    return true;
  } catch { return false; }
}
/** 单条记录原子写入当前征程与会话（含在途战斗快照），消除开战消费长期效果与落盘之间的中断窗口。 */
export function saveActiveRunAndSession(run: RunState, session: GameSession, storage?: StoragePort): boolean {
  if (!isRunState(run)) return false;
  const target = resolveStorage(storage);
  if (!target) return false;
  // 若传入了非法或不匹配的战斗快照，或当前已开战的征程缺失合法快照，拒绝覆盖最后一份有效权威存档。
  if (session.battleState !== undefined && !matchingBattle(session.battleState, run)) return false;
  if (requiresBattleSnapshot(run) && !matchingBattle(session.battleState, run)) return false;
  const normalizedSession: GameSession = session.battleState && matchingBattle(session.battleState, run)
    ? {
        screen: session.screen,
        updatedAt: session.updatedAt,
        ...(session.hintDismissed !== undefined ? { hintDismissed: session.hintDismissed } : {}),
        battleState: session.battleState,
        runSeed: run.seed,
        nodeId: run.currentNodeId,
        playerMaxHp: run.playerMaxHp,
      }
    : {
        screen: session.screen,
        updatedAt: session.updatedAt,
        ...(session.hintDismissed !== undefined ? { hintDismissed: session.hintDismissed } : {}),
      };
  const record: ActiveRunRecord = { version: 1, run, session: normalizedSession };
  try {
    target.setItem(ACTIVE_RUN_KEY, JSON.stringify(record));
  } catch {
    return false;
  }
  // 镜像写入旧键保持诊断摘要和旧调用兼容；原子权威以 ACTIVE_RUN_KEY 为准。
  try { saveRun(run, target); } catch { /* ignore mirror failure */ }
  try { saveSession(normalizedSession, target); } catch { /* ignore mirror failure */ }
  return true;
}
/** 判断原始会话对象是否声明携带了战斗快照（无论该快照是否通过校验）。 */
export function hasRawBattleSnapshot(value: unknown): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value) && (value as Record<string, unknown>).battleState !== undefined;
}

/** 优先读取原子记录；不存在或旧版存档时无缝回落到 irogue.run.v3 + irogue.session.v1。 */
export function loadActiveRunAndSession(storage?: StoragePort): { run: RunState | null; session: GameSession | null } {
  const target = resolveStorage(storage);
  if (!target) return { run: null, session: null };
  try {
    const raw = target.getItem(ACTIVE_RUN_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        if (obj.version === 1) {
          const run = migrateRunData(obj.run);
          if (run) {
            const session = parseSessionObject(obj.session, run);
            const invalidV2Battle = getRulesVersion(run) >= 2 && run.status === 'in_battle' && hasRawBattleSnapshot(obj.session) && !session?.battleState;
            if (invalidV2Battle || (requiresBattleSnapshot(run) && !session?.battleState)) {
              return { run: null, session: null };
            }
            return { run, session };
          }
        }
      }
    }
  } catch { /* fall through to legacy keys */ }
  const run = loadRun(target);
  let rawLegacySession: unknown = null;
  try {
    rawLegacySession = JSON.parse(target.getItem(SESSION_KEY) ?? 'null');
  } catch { rawLegacySession = null; }
  const session = parseSessionObject(rawLegacySession, run);
  const invalidV2LegacyBattle = !!run && getRulesVersion(run) >= 2 && run.status === 'in_battle' && hasRawBattleSnapshot(rawLegacySession) && !session?.battleState;
  if (run && (requiresBattleSnapshot(run) || invalidV2LegacyBattle) && !session?.battleState) {
    return { run: null, session: null };
  }
  return { run, session };
}
export function clearActiveRun(storage?: StoragePort): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;
  let ok = true;
  try { target.removeItem(ACTIVE_RUN_KEY); } catch { ok = false; }
  ok = clearRun(target) && ok;
  return ok;
}
export function clearSessionBattle(storage?: StoragePort): boolean {
  const { run, session } = loadActiveRunAndSession(storage);
  const next: GameSession = { screen: session?.screen ?? 'home', hintDismissed: session?.hintDismissed, updatedAt: Date.now() };
  if (run) return saveActiveRunAndSession(run, next, storage);
  return saveSession(next, storage);
}
export function initialSession(settings: GameSettings, run: RunState | null, session: GameSession | null) {
  const resume = settings.autoResume && !!run && session?.screen === 'run';
  return { screen: resume ? 'run' as const : 'home' as const, skipBoot: resume && !settings.alwaysShowBootSplash };
}
export function getStorageSummary() {
  const { run, session } = loadActiveRunAndSession(), progress = loadLearningProgress();
  return { run, hasBattleSnapshot: !!session?.battleState,
    discovered: Object.values(progress).filter(s => s !== 'unseen').length,
    keys: storageKeys() };
}
function storageKeys(): string[] {
  try { return Object.keys(localStorage).filter(k => k.startsWith('irogue.') || k.startsWith('deck-rogue.')).sort(); } catch { return []; }
}
