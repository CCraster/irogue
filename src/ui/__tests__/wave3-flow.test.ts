import { Children, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Node 下只驱动组件状态和事件，效果由用例显式触发，不创建浏览器或画布。
const hooks = vi.hoisted(() => {
  vi.stubGlobal('window', { location: { search: '?debug=1' } });
  return { slots: [] as unknown[], cursor: 0, effects: [] as (() => void)[] };
});
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useState: <T,>(initial: T | (() => T)) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [hooks.slots[i], (next: T | ((old: T) => T)) => { hooks.slots[i] = typeof next === 'function' ? (next as (old: T) => T)(hooks.slots[i] as T) : next; }];
  },
  useRef: <T,>(initial: T) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = { current: initial };
    return hooks.slots[i];
  },
  useCallback: <T,>(callback: T) => callback,
  useLayoutEffect: (effect: () => void) => { hooks.effects.push(effect); },
  useEffect: (effect: () => void) => { hooks.effects.push(effect); },
}));
import App from '../../App';
import { createNewRun, saveRun } from '../../engine';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { LEARNING_STORAGE_KEY, loadLearningProgress } from '../../themes/learningStore';
import { HomeView } from '../HomeView';
import { RewardOverlay } from '../RewardOverlay';
import { RunSetupModal } from '../RunSetupModal';
import { SettingsModal } from '../SettingsModal';
import { CodexModal } from '../CodexModal';
import { FullscreenButton } from '../FullscreenButton';
import { FullscreenGuideModal, InstallGuideSteps } from '../InstallGuide';
import { bindDisableZoom } from '../appLifecycle';
import { detectMobileBrowserKind } from '../settingsStore';
import { createDebugScene, type DebugSceneState } from '../DebugPanel';
import { RUN_LEARNING_KEY } from '../runLearningStore';
function render<T>(component: () => T): T { hooks.cursor = 0; hooks.effects = []; return component(); }
function elements(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(tree).flatMap(child => isValidElement<Record<string, unknown>>(child) ? [child, ...elements(child.props.children as ReactNode)] : []);
}
function props<T>(tree: ReactNode, component: unknown): T {
  const found = elements(tree).find(el => el.type === component);
  if (!found) throw Error('Missing component');
  return found.props as T;
}
function scene(tree: ReactNode, value: DebugSceneState) {
  const panel = elements(tree).find(el => typeof el.props.onScene === 'function');
  if (!panel) throw Error('Missing debug panel');
  (panel.props.onScene as (value: DebugSceneState) => void)(value);
}
let values: Map<string, string>;
beforeEach(() => {
  hooks.slots = []; hooks.cursor = 0; hooks.effects = [];
  values = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) });
  vi.stubGlobal('window', { location: { search: '?debug=1' }, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('document', { fullscreenElement: null });
  vi.stubGlobal('navigator', {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('演示学习进度的完整退出流程', () => {
  it.each(['start', 'home'] as const)('多次演示后经 %s 退出，恢复真实学习状态并保留真实存储', exit => {
    const [realId, demoId, inspectId] = Object.keys(theme.knowledgeEntries);
    const real = { [realId]: 'review' as const };
    values.set(LEARNING_STORAGE_KEY, JSON.stringify(real));
    const realRun = createNewRun(72); saveRun(realRun);
    let tree = render(App);
    scene(tree, createDebugScene('reward')); tree = render(App);
    let reward = props<ComponentProps<typeof RewardOverlay>>(tree, RewardOverlay);
    reward.onMark(demoId, 'mastered'); reward.onInspect({ kind: 'knowledge', knowledgeId: inspectId });
    tree = render(App);
    expect(props<ComponentProps<typeof RewardOverlay>>(tree, RewardOverlay).progress).toMatchObject({ ...real, [demoId]: 'mastered', [inspectId]: 'seen' });
    expect(loadLearningProgress()).toEqual(real);
    // 第二次切场景继续沿用首次进入演示前的真实快照。
    scene(tree, createDebugScene('reward')); tree = render(App);
    reward = props<ComponentProps<typeof RewardOverlay>>(tree, RewardOverlay);
    reward.onMark(realId, 'unseen');
    if (exit === 'home') {
      reward.onHome(); tree = render(App);
      const home = props<ComponentProps<typeof HomeView>>(tree, HomeView);
      expect(home.progress).toEqual(real); expect(home.savedRun).toEqual(realRun);
    } else {
      reward.onRestart(); tree = render(App);
      props<ComponentProps<typeof RunSetupModal>>(tree, RunSetupModal).onStart({ classId: 'ops', ascensionLevel: 0 });
      tree = render(App);
      const map = elements(tree).find(el => typeof el.props.onNode === 'function')!;
      (map.props.onCodex as () => void)(); tree = render(App);
      expect((elements(tree).find(el => el.props.onMark && !el.props.onInspect)!.props as ComponentProps<typeof CodexModal>).progress).toEqual(real);
      expect(JSON.parse(values.get(RUN_LEARNING_KEY)!)).toMatchObject({ progress: real });
      (elements(tree).find(el => el.props.onMark && !el.props.onInspect)!.props as ComponentProps<typeof CodexModal>).onMark(demoId, 'seen');
      expect(loadLearningProgress()).toEqual({ ...real, [demoId]: 'seen' });
    }
  });
  it('演示内重置图鉴保持在内存，返回主菜单仍恢复真实进度', () => {
    const real = { [Object.keys(theme.knowledgeEntries)[0]]: 'mastered' as const };
    values.set(LEARNING_STORAGE_KEY, JSON.stringify(real));
    let tree = render(App); scene(tree, createDebugScene('home')); tree = render(App);
    props<ComponentProps<typeof HomeView>>(tree, HomeView).onSettings(); tree = render(App);
    (elements(tree).find(el => el.props.onResetLearning)!.props as ComponentProps<typeof SettingsModal>).onResetLearning();
    expect(loadLearningProgress()).toEqual(real);
    tree = render(App); scene(tree, createDebugScene('reward')); tree = render(App);
    props<ComponentProps<typeof RewardOverlay>>(tree, RewardOverlay).onHome(); tree = render(App);
    expect(props<ComponentProps<typeof HomeView>>(tree, HomeView).progress).toEqual(real);
  });
});
it('保留网页全屏退出入口，系统全屏隐藏入口，受限浏览器展示对应安装指引', () => {
  const onClick = vi.fn();
  let tree = render(() => FullscreenButton({ label: '沉浸全屏', onClick }));
  expect(tree).not.toBeNull();
  expect(tree!.props.children[1].props.children).toBe('沉浸全屏');
  tree!.props.onClick({ currentTarget: { blur: vi.fn() } }); expect(onClick).toHaveBeenCalledOnce();
  hooks.slots = []; vi.stubGlobal('document', { fullscreenElement: {} });
  tree = render(() => FullscreenButton({ label: '沉浸全屏', onClick }));
  expect(tree).not.toBeNull();
  expect(tree!.props.children[1].props.children).toBe('退出全屏');
  hooks.slots = [];
  vi.stubGlobal('document', { fullscreenElement: null });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  expect(render(() => FullscreenButton({ label: '沉浸全屏', onClick }))).toBeNull();
  hooks.slots = [];
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', platform: 'iPhone', maxTouchPoints: 5 });
  vi.stubGlobal('document', { documentElement: {}, fullscreenEnabled: false });
  const iosBtn = render(() => FullscreenButton({ label: '沉浸全屏', onClick }));
  expect(iosBtn).not.toBeNull();
  for (const [userAgent, kind, copy] of [
    ['iPhone Version/18.0 Mobile Safari/604.1', 'safari', '添加到主屏幕'],
    ['iPhone CriOS/130.0 Mobile Safari/604.1', 'ios-chrome', 'IOS CHROME'],
    ['iPhone Mobile MicroMessenger/8.0', 'in-app', 'Safari 中打开'],
    ['iPhone Mobile Lark/7.0', 'in-app', 'Safari 中打开'],
    ['Android Chrome/130 Mobile Safari/537', 'android', '安装应用'],
    ['Android Mobile Lark/7.0', 'android-in-app', '在浏览器中打开'],
    ['Macintosh Safari/604.1', 'other', '浏览器全屏'],
  ]) {
    vi.stubGlobal('navigator', { userAgent });
    expect(detectMobileBrowserKind()).toBe(kind);
    expect(JSON.stringify(render(() => InstallGuideSteps({})))).toContain(copy);
  }
  const safariGuide = render(() => InstallGuideSteps({ browserKind: 'safari' }));
  expect(JSON.stringify(safariGuide)).toContain('添加到主屏幕');
  const inAppGuide = render(() => InstallGuideSteps({ browserKind: 'in-app' }));
  expect(JSON.stringify(inAppGuide)).toContain('在 Safari 中打开');
  const inAppModal = render(() => FullscreenGuideModal({ browserKind: 'in-app', onClose: vi.fn() }));
  expect(JSON.stringify(inAppModal)).toContain('"title":"开启沉浸全屏"');
  expect(JSON.stringify(inAppModal)).toContain('"browserKind":"in-app"');
});
it('关联词条解除筛选后将左栏目标滚入视野，右栏回到正文开头', () => {
  let tree = render(() => CodexModal({ theme, progress: {}, onMark: vi.fn(), onClose: vi.fn() }));
  const first = Object.values(theme.knowledgeEntries)[0], target = first.relatedIds[0];
  const detail = elements(tree).find(el => typeof el.props.onRelated === 'function')!;
  (detail.props.onRelated as (id: string) => void)(target);
  tree = render(() => CodexModal({ theme, progress: {}, onMark: vi.fn(), onClose: vi.fn() }));
  const selected = elements(tree).find(el => el.type === 'button' && el.props['aria-pressed'] === true && elements(el.props.children as ReactNode).some(child => child.props.children === theme.knowledgeEntries[target].title));
  expect(selected).toBeDefined();
  const scrollIntoView = vi.fn(), detailElement = { scrollTop: 500 };
  const list = elements(tree).find(el => el.props.className === 'entry-list')!;
  const body = elements(tree).find(el => el.props.className === 'codex-detail')!;
  (list.props.ref as { current: unknown }).current = { querySelector: () => ({ scrollIntoView }) };
  (body.props.ref as { current: unknown }).current = detailElement;
  hooks.effects.forEach(effect => effect());
  expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' }); expect(detailElement.scrollTop).toBe(0);
});
it('领奖切换战报时效果重置页面滚动位置', () => {
  const run = createDebugScene('victory').run!, noop = vi.fn();
  const tree = render(() => RewardOverlay({ run, theme, progress: {}, onPack: noop, onRelic: noop, onSkip: noop, onInspect: noop, onMark: noop, onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop }));
  const scrollTo = vi.fn(); (tree.props.ref as { current: unknown }).current = { scrollTo };
  hooks.effects.forEach(effect => effect()); expect(scrollTo).toHaveBeenCalledWith(0, 0);
});
it('领奖页选中一个卡包后仅高亮该卡包，其余卡包标记为未选择', () => {
  const run = createDebugScene('reward').run!;
  run.rewardOffer = { ...run.rewardOffer!, relicIds: Object.keys(theme.relics).slice(0, 3), relicPicked: false, cardPicked: false };
  const onPack = vi.fn(() => { run.rewardOffer = { ...run.rewardOffer!, cardPicked: true }; });
  const noop = vi.fn();
  const renderView = () => render(() => RewardOverlay({ run, theme, progress: {}, onPack, onRelic: noop, onSkip: noop, onInspect: noop, onMark: noop, onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop }));
  let tree = renderView();
  const packButtons = elements(tree).filter(el => el.type === 'button' && el.props.children === '收入卡组');
  expect(packButtons).toHaveLength(3);
  (packButtons[1].props.onClick as () => void)();
  tree = renderView();
  const serialized = JSON.stringify(tree);
  expect(serialized).toContain('已收入卡组');
  expect(serialized).toContain('未选择');
  expect(serialized).not.toContain('已选择卡包');
});
it('禁用双指缩放拦截 WebKit gesture 和多指触控，同时保留单指操作', () => {
  const target = new EventTarget();
  const unbind = bindDisableZoom(target as unknown as Document);
  const gesture = new Event('gesturestart', { cancelable: true });
  target.dispatchEvent(gesture);
  expect(gesture.defaultPrevented).toBe(true);
  const twoFinger = Object.assign(new Event('touchmove', { cancelable: true }), { touches: [{}, {}] });
  target.dispatchEvent(twoFinger);
  expect(twoFinger.defaultPrevented).toBe(true);
  const oneFinger = Object.assign(new Event('touchmove', { cancelable: true }), { touches: [{}] });
  target.dispatchEvent(oneFinger);
  expect(oneFinger.defaultPrevented).toBe(false);
  unbind();
});
