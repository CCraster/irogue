import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const hooks = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0 }));
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  useState: <T,>(initial: T | (() => T)) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [hooks.slots[i], (next: T | ((old: T) => T)) => { hooks.slots[i] = typeof next === 'function' ? (next as (old: T) => T)(hooks.slots[i] as T) : next; }];
  },
  useRef: <T,>(initial: T) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = { current: initial };
    return hooks.slots[i] as { current: T };
  },
  useEffect: () => {},
  useCallback: <T,>(fn: T) => fn,
  useMemo: <T,>(fn: () => T) => fn(),
}));
vi.mock('../../renderer/Textures', () => ({ loadTexture: vi.fn(async () => undefined) }));

import { Container } from 'pixi.js';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { clearUrlDebugParam, DEBUG_MODE_KEY, loadInitialDebugEnabled, saveDebugMode } from '../debugStore';
import { HomeView } from '../HomeView';
import { CodexModal } from '../CodexModal';
import { SettingsModal } from '../SettingsModal';
import { BattleHUD } from '../BattleHUD';
import { GuideContent, GuideModal } from '../GuideModal';
import { LoadingCurtain } from '../LoadingCurtain';
import DebugPanel, { createDebugCampaign, createDebugScene } from '../DebugPanel';
import { buildSignalClue, EventView } from '../EventView';
import { RewardOverlay } from '../RewardOverlay';
import { MicroButton } from '../MicroButton';
import { DEFAULT_SETTINGS } from '../settingsStore';
import { BoardScene } from '../../renderer/BoardScene';
import { Gadgets } from '../../renderer/Gadgets';
import { Effects } from '../../renderer/Effects';
import { computeLayout } from '../../renderer/Layout';
import { SoundEngine } from '../../renderer/Sound';
import { mockTextMetrics, renderer } from '../../renderer/__tests__/fixtures';

function resetHooks() { hooks.slots = []; hooks.cursor = 0; }
function render<T>(fn: () => T): T { hooks.cursor = 0; return fn(); }
const elements = (tree: ReactNode): ReactElement<Record<string, unknown>>[] => Children.toArray(tree).flatMap(child =>
  isValidElement<Record<string, unknown>>(child) ? [child, ...elements(child.props.children as ReactNode)] : []);
const textOf = (tree: ReactNode): string => Children.toArray(tree).map(child =>
  typeof child === 'string' || typeof child === 'number' ? String(child) : isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : '').join(' ');
const noop = () => {};

beforeEach(() => {
  resetHooks();
  mockTextMetrics();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 1280, innerHeight: 800, location: { href: 'https://irogue.pages.dev/?debug=1&foo=bar#map', search: '?debug=1&foo=bar' }, history: { state: null, replaceState: vi.fn() } }));
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, fullscreenElement: null }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('v0.8.3 调试暗门、玩法图解与微互动升级', () => {
  it('debugStore 持久化开关并温和清理 ?debug=1 且保留其余参数', () => {
    const map = new Map<string, string>();
    const store = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
      removeItem: (k: string) => { map.delete(k); },
    };
    expect(loadInitialDebugEnabled(store, '')).toBe(false);
    expect(loadInitialDebugEnabled(store, '?debug=1')).toBe(true);
    expect(saveDebugMode(true, store)).toBe(true);
    expect(map.get(DEBUG_MODE_KEY)).toBe('1');
    expect(loadInitialDebugEnabled(store, '')).toBe(true);
    expect(saveDebugMode(false, store)).toBe(true);
    expect(map.has(DEBUG_MODE_KEY)).toBe(false);
    const replaceState = vi.fn();
    clearUrlDebugParam({ location: { href: 'https://irogue.pages.dev/?debug=1&foo=bar#map' } as Location, history: { state: { a: 1 }, replaceState } as unknown as History });
    expect(replaceState).toHaveBeenCalledWith({ a: 1 }, '', '/?foo=bar#map');
  });

  it('首页 Logo 3.5 秒内连点 7 次开关调试模式，第 5/6 次显示倒数提示，超时重置计数', () => {
    vi.useFakeTimers();
    try {
      const onToggleDebug = vi.fn();
      let debugEnabled = false;
      const view = () => HomeView({ theme, savedRun: null, progress: {}, muted: false, quality: 'eco', debugEnabled, onMute: noop, onStart: noop, onContinue: noop, onCodex: noop, onGuide: noop, onSettings: noop, onFullscreen: noop, onToggleDebug });
      let tree = render(view);
      const clickLogo = () => {
        const logo = elements(tree).find(el => el.props['aria-label'] === 'iRogue 徽章')!;
        (logo.props.onClick as () => void)();
        tree = render(view);
      };
      for (let i = 0; i < 4; i++) { vi.advanceTimersByTime(200); clickLogo(); }
      expect(elements(tree).some(el => el.props.className === 'logo-secret-toast')).toBe(false);
      vi.advanceTimersByTime(200); clickLogo();
      expect(textOf(elements(tree).find(el => el.props.className === 'logo-secret-toast'))).toContain('再点 2 次开启调试模式');
      vi.advanceTimersByTime(200); clickLogo();
      expect(textOf(elements(tree).find(el => el.props.className === 'logo-secret-toast'))).toContain('再点 1 次开启调试模式');
      vi.advanceTimersByTime(200); clickLogo();
      expect(onToggleDebug).toHaveBeenLastCalledWith(true);
      expect(textOf(elements(tree).find(el => el.props.className === 'logo-secret-toast'))).toContain('已开启调试模式');

      // 超过 3.5 秒窗口后重置连点，再连点 7 次可关闭调试
      debugEnabled = true;
      vi.advanceTimersByTime(4000);
      for (let i = 0; i < 5; i++) { vi.advanceTimersByTime(150); clickLogo(); }
      expect(textOf(elements(tree).find(el => el.props.className === 'logo-secret-toast'))).toContain('再点 2 次关闭调试模式');
      vi.advanceTimersByTime(150); clickLogo();
      vi.advanceTimersByTime(150); clickLogo();
      expect(onToggleDebug).toHaveBeenLastCalledWith(false);
      expect(textOf(elements(tree).find(el => el.props.className === 'logo-secret-toast'))).toContain('已关闭调试模式');
    } finally {
      vi.useRealTimers();
    }
  });

  it('DebugPanel 头部提供「关闭调试」按钮，点击后调用 onDisableDebug 并收起抽屉', () => {
    const onDisableDebug = vi.fn();
    const view = () => DebugPanel({ theme, board: () => null, battle: () => null, onBoot: noop, onScene: noop, onBattle: noop, onPreview: noop, onDisableDebug });
    let tree = render(view);
    const fab = elements(tree).find(el => String(el.props.className).includes('debug-fab'))!;
    (fab.props.onClick as () => void)();
    tree = render(view);
    const disableBtn = elements(tree).find(el => el.props.className === 'debug-disable-btn')!;
    expect(textOf(disableBtn)).toContain('关闭调试');
    (disableBtn.props.onClick as () => void)();
    expect(onDisableDebug).toHaveBeenCalledOnce();
    tree = render(view);
    expect(elements(tree).some(el => el.props.className === 'debug-drawer')).toBe(false);
  });

  it('GuideModal 与四处 Plan A 入口（首页、图鉴标签、设置快捷、战斗提示条）全部贯通', () => {
    // 1. GuideModal 四个分页均可切换且呈现核心图解文案
    const modalView = () => GuideContent({ theme });
    let guideTree = render(modalView);
    expect(textOf(guideTree)).toContain('点击直接施放');
    expect(textOf(guideTree)).toContain('统一查看详情');
    const tabs = elements(guideTree).filter(el => el.props.role === 'tab');
    expect(tabs).toHaveLength(4);
    (tabs[1].props.onClick as () => void)(); guideTree = render(modalView);
    expect(textOf(guideTree)).toContain('翡翠绿外圈呼吸光');
    expect(textOf(guideTree)).toContain('炽琥珀金外圈光');
    (tabs[2].props.onClick as () => void)(); guideTree = render(modalView);
    expect(textOf(guideTree)).toContain('暖香槟金穹顶');
    expect(textOf(guideTree)).toContain('亡语 · 紫金双菱徽标');
    (tabs[3].props.onClick as () => void)(); guideTree = render(modalView);
    expect(textOf(guideTree)).toContain('压测等级');
    expect(GuideModal({ theme, onClose: noop })).toBeTruthy();

    // 2. 首页入口
    resetHooks();
    const onGuide = vi.fn();
    const homeTree = render(() => HomeView({ theme, savedRun: null, progress: {}, muted: false, quality: 'eco', onMute: noop, onStart: noop, onContinue: noop, onCodex: noop, onGuide, onSettings: noop, onFullscreen: noop }));
    const homeGuideBtn = elements(homeTree).find(el => el.type === 'button' && textOf(el).includes('玩法图解'))!;
    (homeGuideBtn.props.onClick as () => void)();
    expect(onGuide).toHaveBeenCalledTimes(1);

    // 3. 架构图鉴顶栏切换至「玩法图解」视角
    resetHooks();
    const codexView = () => CodexModal({ theme, progress: {}, onMark: noop, onClose: noop });
    let codexTree = render(codexView);
    const guideModeBtn = elements(codexTree).find(el => el.type === 'button' && textOf(el).trim() === '玩法图解')!;
    (guideModeBtn.props.onClick as () => void)();
    codexTree = render(codexView);
    expect(elements(codexTree).some(el => el.props.className === 'codex-guide-host')).toBe(true);

    // 4. 设置弹窗顶部快捷入口（先关闭设置再打开图解）
    resetHooks();
    const onCloseSettings = vi.fn();
    const settingsTree = render(() => SettingsModal({ theme, muted: false, settings: DEFAULT_SETTINGS, onChange: noop, onClose: onCloseSettings, onTheme: noop, onClearRun: noop, onResetLearning: noop, onFullscreen: noop, onGuide }));
    const settingsGuideBtn = elements(settingsTree).find(el => el.props.className === 'settings-guide-btn')!;
    (settingsGuideBtn.props.onClick as () => void)();
    expect(onCloseSettings).toHaveBeenCalledOnce();
    expect(onGuide).toHaveBeenCalledTimes(2);

    // 5. 战斗提示条内嵌「机制图解」入口且点击不触发关闭提示条
    resetHooks();
    const onHint = vi.fn();
    const scene = createDebugScene('battle1');
    const hudTree = render(() => BattleHUD({ theme, run: scene.run!, state: scene.battle!, busy: false, review: 0, hint: true, onHint, onGuide, onHome: noop, onCodex: noop, onInspect: noop, onSkip: noop, onDeck: noop, onHistory: noop, onSettings: noop, onFullscreen: noop }));
    const hintGuideBtn = elements(hudTree).find(el => el.props.className === 'battle-hint-guide')!;
    const stopPropagation = vi.fn();
    (hintGuideBtn.props.onClick as (e: { stopPropagation: () => void }) => void)({ stopPropagation });
    expect(stopPropagation).toHaveBeenCalledOnce();
    expect(onGuide).toHaveBeenCalledTimes(3);
    expect(onHint).not.toHaveBeenCalled();
  });

  it('线上诊断台信号卡提供真实排障线索，全息终端触发扫描波纹与场景定制提示', () => {
    const diagRun = createDebugCampaign('campaign_genesis', true).run!;
    const view = () => EventView({ run: diagRun, theme, quality: 'high', onChoice: () => diagRun, onKnowledge: noop });
    let tree = render(view);
    const signalCards = elements(tree).filter(el => el.type === MicroButton && String(el.props.className).includes('signal-card'));
    expect(signalCards.length).toBeGreaterThanOrEqual(4);
    for (const card of signalCards) {
      const fb = String(card.props.feedback);
      const label = String(card.props['aria-label']);
      expect(fb.length).toBeGreaterThan(10);
      expect(fb).not.toMatch(/^[^·]+ · [^\s]+$/);
      expect(label).toContain('扫描');
    }
    expect(buildSignalClue({ metric: 'CPU', value: '18%', level: 'ok' })).toContain('暂非主要瓶颈');
    const holo = elements(tree).find(el => el.type === MicroButton && el.props.className === 'hologram-terminal')!;
    expect(Array.isArray(holo.props.feedback)).toBe(true);
    expect((holo.props.feedback as string[])[0]).toContain('高危红灯聚焦');
    (holo.props.onClick as () => void)();
    tree = render(view);
    expect(elements(tree).some(el => el.props.className === 'holo-scan-ring')).toBe(true);
  });

  it('领奖页遗物标题改为干净直点无复读气泡，战报奖杯点击触发星芒光效与胜负差异化情绪彩蛋', () => {
    const rewardRun = createDebugScene('reward').run!;
    rewardRun.rewardOffer!.relicIds = Object.keys(theme.relics).slice(0, 3);
    const onInspect = vi.fn();
    const rewardTree = render(() => RewardOverlay({ run: rewardRun, theme, progress: {}, onPack: noop, onRelic: noop, onSkip: noop, onInspect, onMark: noop, onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop }));
    const relicTitles = elements(rewardTree).filter(el => el.props.className === 'relic-title');
    expect(relicTitles.length).toBe(3);
    for (const title of relicTitles) expect(title.type).toBe('button');
    (relicTitles[0].props.onClick as () => void)();
    expect(onInspect).toHaveBeenCalledWith({ kind: 'relic', relicId: rewardRun.rewardOffer!.relicIds[0] });

    resetHooks();
    const victoryRun = createDebugScene('victory').run!;
    const victoryView = () => RewardOverlay({ run: victoryRun, theme, progress: {}, onPack: noop, onRelic: noop, onSkip: noop, onInspect: noop, onMark: noop, onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop });
    let vTree = render(victoryView);
    const medal = elements(vTree).find(el => el.type === MicroButton && el.props.className === 'victory-medal')!;
    expect((medal.props.feedback as string[])[0]).toContain('深渊告破');
    (medal.props.onClick as () => void)();
    vTree = render(victoryView);
    expect(elements(vTree).some(el => el.props.className === 'medal-starburst')).toBe(true);
  });

  it('PC 牌桌涡轮点击与三连超频联动触发中线能量裂隙脉冲，示波器每次切换波形均即时反馈', () => {
    const layout = computeLayout(1280, 800);
    const scene = new BoardScene(renderer, layout, theme, 'high', 'titanium-bronze');
    const sound = new SoundEngine();
    const fx = new Effects(renderer, new Container(), new Container(), sound);
    const messages: string[] = [];
    const surges: number[] = [];
    const gadgets = new Gadgets(layout.gadgets, fx, msg => messages.push(msg), 'titanium-bronze', intensity => {
      surges.push(intensity);
      scene.pulseRiftSurge(intensity);
    });
    // 1. 涡轮单点与三连超频均联动触发裂隙脉冲
    gadgets.activate(0);
    expect(surges).toEqual([0.45]);
    expect(scene.getRiftSurge()).toBeCloseTo(0.45, 2);
    gadgets.activate(0);
    gadgets.activate(0);
    expect(surges).toEqual([0.45, 0.45, 0.45, 1.35]);
    expect(scene.getRiftSurge()).toBeGreaterThan(1);
    scene.tick(100);
    scene.tick(900);
    expect(scene.getRiftSurge()).toBe(0);

    // 2. 示波器每次点击切换波形都立即弹出差异化仪态反馈，不需盲点三下
    const beforeCount = messages.length;
    gadgets.activate(1);
    gadgets.activate(1);
    gadgets.activate(1);
    const scopeMsgs = messages.slice(beforeCount);
    expect(scopeMsgs).toHaveLength(3);
    expect(new Set(scopeMsgs).size).toBe(3);
    expect(scopeMsgs[0]).toContain('方波');
    expect(scopeMsgs[1]).toContain('频谱');
    expect(scopeMsgs[2]).toContain('正弦');

    gadgets.destroy({ children: true });
    scene.destroy();
    fx.destroy();
    sound.destroy();
  });

  it('LoadingCurtain 展示战场链路核心、当前遭遇信息与随机战术提示', () => {
    resetHooks();
    const tree = render(() => LoadingCurtain({ stageLabel: '第 1 层', encounterName: '脚本巡检傀儡' }));
    const txt = textOf(tree);
    expect(txt).toContain('正在连接战场');
    expect(txt).toContain('第 1 层 · 战场链路同步');
    expect(txt).toContain('脚本巡检傀儡');
    expect(elements(tree).some(el => el.props.className === 'loading-reactor')).toBe(true);
    expect(elements(tree).some(el => el.props.className === 'loading-bar-sweep')).toBe(true);
  });
});
