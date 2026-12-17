import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyMulligan, chooseMapNode, createNewRun, reduceBattle, resolveBattleOutcome, runAiTurn, createSeededRng, saveRun, startCurrentBattle, type RunState } from '../../engine';
import { clearSessionBattle, getStorageSummary, initialSession, loadSession, saveSession, SESSION_KEY } from '../sessionStore';
import { DEFAULT_SETTINGS, loadSettings, parseSettings, saveSettings } from '../settingsStore';
function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
}
const binding = (run: RunState) => ({ runSeed: run.seed, nodeId: run.currentNodeId, playerMaxHp: run.playerMaxHp });
const entering = () => { const run = createNewRun(123); return chooseMapNode(run, run.map.startNodeId); };
afterEach(() => vi.unstubAllGlobals());
describe('启动设置的外部数据边界', () => {
  it('旧版与损坏值补齐默认，两个新字段只接受布尔值', () => {
    expect(parseSettings({ bgmEnabled: false })).toMatchObject({ bgmEnabled: false, autoResume: true, alwaysShowBootSplash: false });
    expect(parseSettings({ autoResume: 'false', alwaysShowBootSplash: 1 })).toMatchObject({ autoResume: true, alwaysShowBootSplash: false });
    const storage = memoryStorage();
    expect(saveSettings({ ...DEFAULT_SETTINGS, autoResume: false, alwaysShowBootSplash: true }, storage)).toBe(true);
    expect(loadSettings(storage)).toMatchObject({ autoResume: false, alwaysShowBootSplash: true });
  });
});
describe('实时战斗断点续玩', () => {
  it('起手、完成换牌、结束回合及 AI 结束快照完整往返', () => {
    const storage = memoryStorage(), run = entering(); saveRun(run, storage);
    const start = startCurrentBattle(run).state;
    const mulligan = applyMulligan(start, [start.player.hand[0].uid]).state;
    const enemy = reduceBattle(mulligan, { type: 'END_TURN' }).state;
    const player = runAiTurn(enemy, createSeededRng(123)).state;
    for (const battleState of [start, mulligan, enemy, player]) {
      expect(saveSession({ screen: 'run', ...binding(run), battleState, hintDismissed: true, updatedAt: 100 }, storage)).toBe(true);
      const saved = loadSession(storage);
      expect(saved?.battleState).toEqual(battleState); expect(saved?.hintDismissed).toBe(true);
      expect(initialSession(DEFAULT_SETTINGS, run, saved)).toEqual({ screen: 'run', skipBoot: true });
    }
  });
  it('旧征程缺省职业沿用引擎的并发职业，仍可保存并恢复实时快照', () => {
    const storage = memoryStorage(), run = entering();
    delete run.classId;
    const battleState = startCurrentBattle(run).state;
    saveSession({ screen: 'run', ...binding(run), battleState, updatedAt: 1 }, storage);
    expect(loadSession(storage, run)?.battleState).toEqual(battleState);
  });
  it('损坏快照、错关卡、错职业与非战斗征程均忽略快照并保留页面恢复', () => {
    const storage = memoryStorage(), run = entering(), state = startCurrentBattle(run).state;
    for (const battleState of [{ ...state, player: { ...state.player, hp: '30' } }, { ...state, encounterId: 'enc_5_spike' }, { ...state, playerClassId: 'ops' }, { ...state, version: 99 }]) {
      storage.setItem(SESSION_KEY, JSON.stringify({ screen: 'run', ...binding(run), battleState, updatedAt: 100 }));
      expect(loadSession(storage, run)).toEqual({ screen: 'run', updatedAt: 100 });
    }
    saveSession({ screen: 'run', ...binding(run), battleState: state, updatedAt: 100 }, storage);
    for (const status of ['map', 'camp', 'event', 'reward', 'victory', 'defeat'] as const) expect(loadSession(storage, { ...run, status })?.battleState).toBeUndefined();
    expect(loadSession(storage, null)?.battleState).toBeUndefined();
  });
  it('快照严格绑定种子、地图节点和可用性上限，旧版未绑定快照仅恢复页面', () => {
    const storage = memoryStorage(), run = entering(), battleState = startCurrentBattle(run).state;
    const valid = { screen: 'run' as const, ...binding(run), battleState, updatedAt: 1 };
    saveSession(valid, storage);
    expect(loadSession(storage, run)?.battleState).toEqual(battleState);
    // 同遭遇、同职业依旧可能属于另一条征程或另一张地图节点。
    for (const other of [{ ...run, seed: run.seed + 1 }, { ...run, currentNodeId: `${run.currentNodeId}-other`, map: { ...run.map, nodes: [...run.map.nodes, { ...run.map.nodes.find(n => n.id === run.currentNodeId)!, id: `${run.currentNodeId}-other` }] } }, { ...run, playerMaxHp: run.playerMaxHp + 1 }]) {
      expect(loadSession(storage, other)?.battleState).toBeUndefined();
    }
    for (const invalid of [
      { ...valid, runSeed: undefined }, { ...valid, nodeId: undefined }, { ...valid, playerMaxHp: undefined },
      { ...valid, runSeed: String(run.seed) }, { ...valid, nodeId: 1 }, { ...valid, playerMaxHp: String(run.playerMaxHp) },
      { ...valid, battleState: { ...battleState, player: { ...battleState.player, maxHp: run.playerMaxHp + 1 } } },
    ]) {
      storage.setItem(SESSION_KEY, JSON.stringify(invalid));
      expect(loadSession(storage, run)).toEqual({ screen: 'run', updatedAt: 1 });
    }
  });
  it('损坏会话和存储拒绝均安全返回，不会抛出', () => {
    const storage = memoryStorage();
    for (const raw of ['{bad', 'null', '[]', '{}', '{"screen":"run","updatedAt":"1"}', '{"screen":"other","updatedAt":1}']) { storage.setItem(SESSION_KEY, raw); expect(loadSession(storage)).toBeNull(); }
    const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('quota'); }, removeItem() { throw Error('blocked'); } };
    expect(loadSession(blocked)).toBeNull(); expect(saveSession({ screen: 'home', updatedAt: 1 }, blocked)).toBe(false);
    expect(clearSessionBattle(blocked)).toBe(false);
    vi.stubGlobal('localStorage', blocked); expect(getStorageSummary()).toMatchObject({ run: null, hasBattleSnapshot: false, discovered: 0, keys: [] });
  });
  it('清理战斗快照保留页面与教程偏好，战后重复刷新不会再结算战斗', () => {
    const storage = memoryStorage(), run = entering(), state = startCurrentBattle(run).state;
    saveRun(run, storage); saveSession({ screen: 'run', ...binding(run), battleState: state, hintDismissed: true, updatedAt: 1 }, storage);
    expect(clearSessionBattle(storage)).toBe(true); expect(loadSession(storage)).toMatchObject({ screen: 'run', hintDismissed: true });
    expect(loadSession(storage)?.battleState).toBeUndefined();
    const reward = resolveBattleOutcome(run, 'player', { playerHp: 20, turns: 3, cardsPlayed: 5, encounteredCardIds: [] });
    saveRun(reward, storage); saveSession({ screen: 'run', ...binding(run), battleState: { ...state, enemy: { ...state.enemy, hp: 0 }, phase: 'ended', winner: 'player' }, updatedAt: 2 }, storage);
    expect(loadSession(storage)?.battleState).toBeUndefined();
  });
  it('所有征程页面均恢复，自动恢复与每次开场开关相互独立', () => {
    const run = createNewRun(2), session = { screen: 'run' as const, updatedAt: 1 };
    for (const status of ['map', 'camp', 'event', 'reward', 'in_battle', 'victory', 'defeat'] as RunState['status'][]) expect(initialSession(DEFAULT_SETTINGS, { ...run, status }, session)).toEqual({ screen: 'run', skipBoot: true });
    expect(initialSession({ ...DEFAULT_SETTINGS, autoResume: false }, run, session)).toEqual({ screen: 'home', skipBoot: false });
    expect(initialSession({ ...DEFAULT_SETTINGS, alwaysShowBootSplash: true }, run, session)).toEqual({ screen: 'run', skipBoot: false });
    expect(initialSession(DEFAULT_SETTINGS, null, session).screen).toBe('home');
    expect(initialSession(DEFAULT_SETTINGS, run, { screen: 'home', updatedAt: 1 }).screen).toBe('home');
  });
});
