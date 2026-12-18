import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { limitPreloads, preloadAssets, signalActivity, type WarmAsset } from '../AssetPreloader';
import { preloadScene } from '../../ui/sceneAssets';
import { sharedSound } from '../Sound';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { createNewRun, chooseMapNode, startCurrentBattle } from '../../engine';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('navigator', {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('进场并发两项且按地址去重；普通交互仅延后下一项不腰斩在途预热，紧急前景下载才会让出带宽', async () => {
  const trace: string[] = [];
  const pending = new Map<string, () => void>();
  const asset = (url: string): WarmAsset => ({ url, load: signal => new Promise(resolve => {
    trace.push(url);
    pending.set(url, () => resolve(undefined));
    signal.addEventListener('abort', () => { trace.push('取消' + url); resolve(undefined); });
  }) });
  const stop = preloadAssets(['1', '1', '2', '3'].map(asset), ['2', '4', '5'].map(asset));
  expect(trace).toEqual(['1', '2']);
  pending.get('1')!();
  await vi.advanceTimersByTimeAsync(1);
  expect(trace).toEqual(['1', '2', '3']);
  pending.get('2')!(); pending.get('3')!();
  await vi.advanceTimersByTimeAsync(400);
  signalActivity();
  await vi.advanceTimersByTimeAsync(750);
  expect(trace).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(160);
  expect(trace.at(-1)).toBe('4');
  // 非紧急普通交互不会中断正在下载的小资源
  signalActivity();
  expect(trace.at(-1)).toBe('4');
  // 紧急前景请求（如主动点播语音/拉卡面）才会让闲时队列让出带宽
  signalActivity('/urgent.m4a', true);
  expect(trace.at(-1)).toBe('取消4');
  await vi.advanceTimersByTimeAsync(950);
  expect(trace.at(-1)).toBe('4');
  stop();
  await vi.advanceTimersByTimeAsync(4000);
  expect(trace).not.toContain('5');
});

it('空闲回调与切页竞态也遵守最近一次操作时间', async () => {
  let idle!: () => void;
  vi.stubGlobal('requestIdleCallback', (fn: () => void) => { idle = fn; return 5; });
  const cancel = vi.fn();
  vi.stubGlobal('cancelIdleCallback', cancel);
  const load = vi.fn();
  const stop = preloadAssets([], [{ url: 'slow', load }]);
  await vi.advanceTimersByTimeAsync(850);
  signalActivity(); idle();
  expect(load).not.toHaveBeenCalled();
  stop();
  expect(cancel).toHaveBeenCalledWith(5);
  await vi.advanceTimersByTimeAsync(3000);
  expect(load).not.toHaveBeenCalled();
});

it.each([{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }])('省流网络 %j 关闭闲时预取', connection => {
  vi.stubGlobal('navigator', { connection });
  expect(limitPreloads(false)).toBe(true);
});

const defaults = { theme, run: null, battle: null, voice: true, eco: false };
it('开场即预热首页全量 10 条骑士台词，首页/选角/营地/领奖按场景精准预热，静音和省电跳过', async () => {
  const prefetch = vi.spyOn(sharedSound, 'prefetchVoice').mockResolvedValue(undefined);
  vi.spyOn(sharedSound, 'prefetchAmbience').mockResolvedValue(undefined);
  vi.spyOn(sharedSound, 'prefetchCoreSfx').mockResolvedValue(undefined);
  for (const [scene, count] of [['boot', 10], ['home', 10], ['setup', 6], ['camp', 4], ['reward', 2]] as const) {
    for (const overrides of [{}, { voice: false }, { eco: true }]) {
      const stop = preloadScene({ ...defaults, scene, classId: 'ops', ...overrides });
      await vi.advanceTimersByTimeAsync(200);
      expect(prefetch).toHaveBeenCalledTimes(Object.keys(overrides).length ? 0 : count);
      stop?.();
      prefetch.mockClear();
    }
  }
  // 通关胜利界面会额外预热职业通关语音 victory_boss
  const wonRun = { ...createNewRun(9, { classId: 'resilience' }), status: 'victory' as const };
  const stopWin = preloadScene({ ...defaults, scene: 'reward', run: wonRun });
  await vi.advanceTimersByTimeAsync(200);
  expect(prefetch.mock.calls.map(([id, cue]) => id + '/' + cue)).toContain('resilience/victory_boss');
  stopWin?.();
});

it('星图立即前瞻预热下一可达节点的 Boss 入场语音与战斗配乐，无需等待闲时', async () => {
  const run = createNewRun(15);
  const startNode = run.map.nodes.find(n => n.id === run.map.startNodeId)!;
  const prefetch = vi.spyOn(sharedSound, 'prefetchVoice').mockResolvedValue(undefined);
  const prefetchBgm = vi.spyOn(sharedSound, 'prefetchAmbience').mockResolvedValue(undefined);
  vi.spyOn(sharedSound, 'prefetchCoreSfx').mockResolvedValue(undefined);
  const stop = preloadScene({ ...defaults, scene: 'map', run });
  await vi.advanceTimersByTimeAsync(50);
  expect(prefetch.mock.calls.map(([id, cue]) => id + '/' + cue)).toContain(startNode.encounterId + '/intro');
  expect(prefetchBgm).toHaveBeenCalledWith('battle', 'normal', expect.any(AbortSignal), undefined);
  stop?.();
});

it('首页与出征配置页不触发任何战斗音乐预下载（首屏 0 新增战斗音轨预算）', async () => {
  const prefetchBgm = vi.spyOn(sharedSound, 'prefetchAmbience').mockResolvedValue(undefined);
  vi.spyOn(sharedSound, 'prefetchVoice').mockResolvedValue(undefined);
  vi.spyOn(sharedSound, 'prefetchCoreSfx').mockResolvedValue(undefined);
  const stopHome = preloadScene({ ...defaults, scene: 'home', run: null, battle: null });
  await vi.advanceTimersByTimeAsync(1500);
  expect(prefetchBgm.mock.calls.some(([ambience]) => ambience === 'battle')).toBe(false);
  stopHome?.();
  prefetchBgm.mockClear();
  const stopSetup = preloadScene({ ...defaults, scene: 'setup', classId: 'concurrency', run: null, battle: null });
  await vi.advanceTimersByTimeAsync(1500);
  expect(prefetchBgm.mock.calls.some(([ambience]) => ambience === 'battle')).toBe(false);
  stopSetup?.();
});

it('起手调度预热三张卡图，恢复已开战的牌局时由画布加载纹理', async () => {
  const run = createNewRun(15);
  const battle = startCurrentBattle(chooseMapNode(run, run.map.startNodeId)).state;
  const urls: string[] = [];
  vi.stubGlobal('Image', class {
    onload?: () => void;
    set src(url: string) { urls.push(url); this.onload?.(); }
  });
  for (const mulliganDone of [false, true]) {
    const stop = preloadScene({ ...defaults, voice: false, scene: 'battle', battle: { ...battle, mulliganDone } });
    await vi.advanceTimersByTimeAsync(1);
    const opening = battle.player.hand.slice(0, 3).map(c => theme.cards[c.defId].artPath);
    expect(urls).toEqual(mulliganDone ? [] : [...new Set(opening)]);
    stop?.();
    urls.length = 0;
  }
});

it('战斗立即预热当前手牌出牌与随从攻击台词，牌库与扩展互动等空闲再拉；省电只拉手牌与遭遇核心', async () => {
  const run = createNewRun(15);
  const battle = startCurrentBattle(chooseMapNode(run, run.map.startNodeId)).state;
  const prefetch = vi.spyOn(sharedSound, 'prefetchVoice').mockResolvedValue(undefined);
  vi.spyOn(sharedSound, 'prefetchAmbience').mockResolvedValue(undefined);
  for (const eco of [true, false]) {
    const stop = preloadScene({ ...defaults, scene: 'battle', battle, eco });
    await vi.advanceTimersByTimeAsync(200);
    const keys = () => prefetch.mock.calls.map(([id, cue]) => id + '/' + cue);
    expect(keys()).toContain(battle.encounterId + '/intro');
    expect(keys().includes('system/no_energy')).toBe(!eco);
    expect(keys().includes('concurrency/tap_2')).toBe(!eco);
    expect(keys()).not.toContain('concurrency/emote_steady');
    await vi.advanceTimersByTimeAsync(12000);
    expect(keys().includes('concurrency/emote_steady')).toBe(!eco);
    expect(keys().includes('concurrency/tap_4')).toBe(!eco);
    expect(keys().includes(battle.encounterId + '/quip_1')).toBe(!eco);
    stop?.();
    prefetch.mockClear();
  }
});

it('网络恢复触发 online 事件后自动重新预热当前场景语音', async () => {
  const win = new EventTarget();
  vi.stubGlobal('window', win);
  const prefetch = vi.spyOn(sharedSound, 'prefetchVoice').mockResolvedValue(undefined);
  vi.spyOn(sharedSound, 'prefetchAmbience').mockResolvedValue(undefined);
  const stop = preloadScene({ ...defaults, scene: 'home' });
  await vi.advanceTimersByTimeAsync(200);
  const firstCount = prefetch.mock.calls.length;
  expect(firstCount).toBeGreaterThan(0);
  prefetch.mockClear();
  win.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(200);
  expect(prefetch.mock.calls.length).toBeGreaterThan(0);
  stop?.();
});
