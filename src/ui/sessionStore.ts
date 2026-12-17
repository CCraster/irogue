import { isBattleState, loadRun, type BattleState, type RunState } from '../engine';
import { loadLearningProgress } from '../themes/learningStore';
import type { GameSettings } from './settingsStore';

export const SESSION_KEY = 'irogue.session.v1';
export interface GameSession {
  screen: 'home' | 'run'; battleState?: BattleState; hintDismissed?: boolean; updatedAt: number;
  /** 战斗快照绑定征程和地图节点，防止其他标签页的快照串用。 */
  runSeed?: number; nodeId?: string; playerMaxHp?: number;
}
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** 快照只能恢复到当前征程的同一场遭遇，不能替代征程存档本身。 */
export function matchingBattle(value: unknown, run: RunState | null): value is BattleState {
  return run?.status === 'in_battle' && isBattleState(value) &&
    value.encounterId === run.map.nodes.find(n => n.id === run.currentNodeId)?.encounterId &&
    value.player.maxHp === run.playerMaxHp &&
    (value.playerClassId ?? 'concurrency') === (run.classId ?? 'concurrency');
}
export function loadSession(storage?: StoragePort, run = loadRun(storage)): GameSession | null {
  try {
    const value: unknown = JSON.parse((storage ?? localStorage).getItem(SESSION_KEY) ?? 'null');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const r = value as Record<string, unknown>;
    if ((r.screen !== 'home' && r.screen !== 'run') || typeof r.updatedAt !== 'number' || !Number.isFinite(r.updatedAt) || r.updatedAt < 0) return null;
    return { screen: r.screen, updatedAt: r.updatedAt,
      ...(typeof r.hintDismissed === 'boolean' ? { hintDismissed: r.hintDismissed } : {}),
      ...(run && r.runSeed === run.seed && r.nodeId === run.currentNodeId && r.playerMaxHp === run.playerMaxHp && matchingBattle(r.battleState, run)
        ? { battleState: r.battleState, runSeed: run.seed, nodeId: run.currentNodeId, playerMaxHp: run.playerMaxHp } : {}) };
  } catch { return null; }
}
export function saveSession(session: GameSession, storage?: StoragePort): boolean {
  try { (storage ?? localStorage).setItem(SESSION_KEY, JSON.stringify(session)); return true; } catch { return false; }
}
export function clearSessionBattle(storage?: StoragePort): boolean {
  const saved = loadSession(storage);
  return saveSession({ screen: saved?.screen ?? 'home', hintDismissed: saved?.hintDismissed, updatedAt: Date.now() }, storage);
}
export function initialSession(settings: GameSettings, run: RunState | null, session: GameSession | null) {
  const resume = settings.autoResume && !!run && session?.screen === 'run';
  return { screen: resume ? 'run' as const : 'home' as const, skipBoot: resume && !settings.alwaysShowBootSplash };
}
export function getStorageSummary() {
  const run = loadRun(), session = loadSession(undefined, run), progress = loadLearningProgress();
  return { run, hasBattleSnapshot: !!session?.battleState,
    discovered: Object.values(progress).filter(s => s !== 'unseen').length,
    keys: storageKeys() };
}
function storageKeys(): string[] {
  try { return Object.keys(localStorage).filter(k => k.startsWith('irogue.') || k.startsWith('deck-rogue.')).sort(); } catch { return []; }
}
