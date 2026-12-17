import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { sharedSound } from '../../renderer/Sound';
import { createDebugEncounter } from '../debugPresets';
import { readBoardTelemetry } from '../DebugPerformance';
import { buildDebugPreviewFallbackBattle, dispatchDebugFxAction, resolveDebugBattlePatch } from '../debugActions';
import type { BoardApp, DebugFxKind } from '../../renderer/BoardApp';

it('棋盘创建中、初始化失败或已销毁时，实验室与性能浮窗都跳过 Pixi 画布读取', () => {
  const getTelemetry = vi.fn<BoardApp['getTelemetry']>();
  expect(readBoardTelemetry(null)).toBeUndefined();
  expect(readBoardTelemetry({ isReadyForFx: () => false, getTelemetry })).toBeUndefined();
  expect(getTelemetry).not.toHaveBeenCalled();
  readBoardTelemetry({ isReadyForFx: () => true, getTelemetry });
  expect(getTelemetry).toHaveBeenCalledOnce();
});

const hooks = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0 }));
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useState: <T,>(initial: T | (() => T)) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [hooks.slots[i], (next: T | ((old: T) => T)) => {
      hooks.slots[i] = typeof next === 'function' ? (next as (old: T) => T)(hooks.slots[i] as T) : next;
    }];
  },
  useRef: <T,>(initial: T) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = { current: initial };
    return hooks.slots[i];
  },
  useEffect: () => {},
  useCallback: <T,>(fn: T) => fn,
}));

import DebugPanel from '../DebugPanel';

const sources = import.meta.glob<string>(['../../App.tsx', '../../renderer/BoardApp.ts', '../../styles.css'], {
  eager: true,
  query: '?raw',
  import: 'default',
});

function render<T>(component: () => T): T { hooks.cursor = 0; return component(); }
function elements(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(tree).flatMap(child => (isValidElement<Record<string, unknown>>(child)
    ? [child, ...elements(child.props.children as ReactNode)]
    : []));
}
function buttonText(el: ReactElement<Record<string, unknown>>): string {
  const ch = el.props.children;
  if (typeof ch === 'string' || typeof ch === 'number') return String(ch);
  if (Array.isArray(ch)) return ch.filter(c => typeof c === 'string' || typeof c === 'number').join('');
  return String(el.props['aria-label'] ?? el.props.className ?? 'button');
}

beforeEach(() => {
  hooks.slots = []; hooks.cursor = 0;
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() { return store.size; },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('折叠调试按钮单击立即展开，连续点击也不触发关闭调试', () => {
  const onDisableDebug = vi.fn();
  const view = () => DebugPanel({ theme, board: () => null, battle: () => null, onBoot: vi.fn(),
    onScene: vi.fn(), onBattle: vi.fn(), onPreview: vi.fn(), onDisableDebug });
  const fab = elements(render(view)).find(el => String(el.props.className).includes('debug-fab'))!;
  const click = fab.props.onClick as (event: { detail: number }) => void;
  click({ detail: 1 });
  expect(elements(render(view)).some(el => el.props.className === 'debug-drawer')).toBe(true);
  click({ detail: 2 });
  expect(onDisableDebug).not.toHaveBeenCalled();
  expect(fab.props.title).not.toContain('双击');
});

describe('Debug 面板零空操作契约守卫', () => {
  it('全部三个页签的所有按钮在冷态（非战斗页）与热态（战斗中）直接点击均 100% 产生真实可观测效果', async () => {
    const scenarios = ['cold_home', 'live_battle'] as const;
    const tabs = ['动效实验室', '音频与触觉', '场景与遥测'] as const;
    const battleFixture = createDebugEncounter('enc_5_spike').battle!;

    for (const scenario of scenarios) {
      for (const tabLabel of tabs) {
        hooks.slots = []; hooks.cursor = 0;
        const calls = {
          boot: 0, scene: 0, battle: 0, preview: 0, queueFx: 0,
          disable: 0, visualTheme: 0, guide: 0, fxTriggered: 0, sound: 0,
        };
        const mockBoard = scenario === 'live_battle'
          ? ({
            ready: Promise.resolve(),
            isReadyForFx: () => true,
            triggerDebugFx: () => { calls.fxTriggered++; },
            getTelemetry: () => ({ fps: 60, layoutMode: 'desktop', width: 1280, height: 800, scale: 1, activeParticles: 0, safeInsets: { top: 0, bottom: 0, left: 0, right: 0 } }),
          } as unknown as BoardApp)
          : null;

        vi.spyOn(sharedSound, 'unlockSync').mockImplementation(() => { calls.sound++; });
        vi.spyOn(sharedSound, 'unlock').mockImplementation(async () => { calls.sound++; });
        vi.spyOn(sharedSound, 'setAmbience').mockImplementation(() => { calls.sound++; });
        vi.spyOn(sharedSound, 'setBattleIntensity').mockImplementation(() => { calls.sound++; });
        vi.spyOn(sharedSound, 'playVoice').mockImplementation(() => { calls.sound++; });
        vi.spyOn(sharedSound, 'stopVoice').mockImplementation(() => { calls.sound++; });
        vi.spyOn(sharedSound, 'testHaptic').mockImplementation(() => { calls.sound++; return true; });

        const makeView = () => DebugPanel({
          theme,
          visualTheme: 'titanium-bronze',
          onVisualTheme: () => { calls.visualTheme++; },
          onGuide: () => { calls.guide++; },
          board: () => mockBoard,
          battle: () => (scenario === 'live_battle' ? battleFixture : null),
          onBoot: () => { calls.boot++; },
          onScene: () => { calls.scene++; },
          onBattle: () => { calls.battle++; },
          onPreview: () => { calls.preview++; },
          onQueueFx: () => { calls.queueFx++; },
          onDisableDebug: () => { calls.disable++; },
        });

        const openOnTab = () => {
          hooks.slots = []; hooks.cursor = 0;
          let tree = render(makeView);
          const fab = elements(tree).find(el => String(el.props.className).includes('debug-fab'))!;
          (fab.props.onClick as () => void)();
          tree = render(makeView);
          const tabBtn = elements(tree).find(el => el.type === 'button' && buttonText(el) === tabLabel)!;
          (tabBtn.props.onClick as () => void)();
          return render(makeView);
        };

        const initialTree = openOnTab();
        const tabButtons = elements(initialTree).filter(el => {
          if (el.type !== 'button') return false;
          const label = buttonText(el);
          // 跳过页签导航与面板自身控制按钮
          return !['动效实验室', '音频与触觉', '场景与遥测', '自动收起', '保持展开', '关闭调试', '收起调试面板'].includes(label);
        });
        expect(tabButtons.length, `${scenario}/${tabLabel} 应包含可执行调试用例`).toBeGreaterThan(0);

        for (let idx = 0; idx < tabButtons.length; idx++) {
          const tree = openOnTab();
          const currentButtons = elements(tree).filter(el => {
            if (el.type !== 'button') return false;
            const label = buttonText(el);
            return !['动效实验室', '音频与触觉', '场景与遥测', '自动收起', '保持展开', '关闭调试', '收起调试面板'].includes(label);
          });
          const btn = currentButtons[idx];
          const label = buttonText(btn);
          const beforeCalls = JSON.stringify(calls);
          const beforeSlots = JSON.stringify(hooks.slots);

          expect(() => (btn.props.onClick as () => void)(), `[${scenario}][${tabLabel}] 点击「${label}」不得抛异常`).not.toThrow();
          await Promise.resolve();
          await Promise.resolve();

          const afterCalls = JSON.stringify(calls);
          const afterSlots = JSON.stringify(hooks.slots);
          const isEnvConfigPill = ['性能浮窗 · 帧率与分辨率', '并发调度流', '高可用容灾流', '精准运维流', '标准难度', '压测 1 级', '压测 2 级', '压测 3 级', '压测 4 级', '压测 5 级'].includes(label);
          const hadRealEffect = afterCalls !== beforeCalls || (isEnvConfigPill && afterSlots !== beforeSlots);
          expect(hadRealEffect, `[${scenario}][${tabLabel}] 按钮「${label}」直接点击未触发真实副作用（仅修改提示文案视为无效）`).toBe(true);
        }
        vi.restoreAllMocks();
      }
    }
  });

  it('未完成首次 syncState 的棋盘必须把调试动效入队，而非触发后被 syncState 抹掉', () => {
    const queued: DebugFxKind[] = [];
    const scenes: unknown[] = [];
    const unSyncedBoard = {
      ready: Promise.resolve(),
      isReadyForFx: () => false,
      triggerDebugFx: vi.fn(),
    } as unknown as BoardApp;

    const mode = dispatchDebugFxAction({
      kind: 'bossPhase2',
      board: unSyncedBoard,
      onQueueFx: k => queued.push(k),
      onScene: s => scenes.push(s),
    });
    expect(mode).toBe('queued');
    expect(queued).toEqual(['bossPhase2']);
    expect(scenes).toHaveLength(1);
    expect(unSyncedBoard.triggerDebugFx).not.toHaveBeenCalled();

    // 静态验证 App.tsx 在 board.syncState 之后消费 pendingDebugFxRef
    const appSrc = sources['../../App.tsx'];
    const syncIdx = appSrc.indexOf('board.syncState(initial, theme, initial.encounterId)');
    const flushIdx = appSrc.indexOf('const queuedFx = pendingDebugFxRef.current');
    expect(syncIdx).toBeGreaterThan(0);
    expect(flushIdx).toBeGreaterThan(syncIdx);
    expect(sources['../../renderer/BoardApp.ts']).toContain('isReadyForFx(): boolean');
  });

  it('非战斗态点击战斗修改器自动拉起演示战场并原子应用修改；换牌预览提供合法兜底战局', () => {
    const patchedLowHp = resolveDebugBattlePatch(null, s => { s.player.hp = 6; });
    expect(patchedLowHp.mode).toBe('scene');
    if (patchedLowHp.mode === 'scene') {
      expect(patchedLowHp.scene.battle?.player.hp).toBe(6);
    }

    const patchedPhase2 = resolveDebugBattlePatch(null, s => { s.enemyPhaseTwoTriggered = true; }, { requirePhaseTwoBoss: true });
    expect(patchedPhase2.mode).toBe('scene');
    if (patchedPhase2.mode === 'scene') {
      expect(patchedPhase2.scene.battle?.encounterId).toBe('enc_5_spike');
      expect(patchedPhase2.scene.battle?.enemyPhaseTwoTriggered).toBe(true);
    }

    const fallbackBattle = buildDebugPreviewFallbackBattle({ classId: 'ops' });
    expect(fallbackBattle.player.hand.length).toBeGreaterThan(0);
  });
});
