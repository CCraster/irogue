import { Children, isValidElement, type CSSProperties, type ReactNode, type ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const hooks = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0, effects: [] as (() => (() => void) | void)[] }));
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  useState: <T,>(initial: T | (() => T)) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [hooks.slots[i], (next: T | ((old: T) => T)) => { hooks.slots[i] = typeof next === 'function' ? (next as (old: T) => T)(hooks.slots[i] as T) : next; }];
  },
  useEffect: (effect: () => (() => void) | void) => hooks.effects.push(effect),
  useRef: <T,>(initial: T) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = { current: initial };
    return hooks.slots[i] as { current: T };
  },
}));
import { BossCutscene } from '../BossCutscene';
import { HoverCardOverlay } from '../HoverCardOverlay';
import { MulliganOverlay } from '../MulliganOverlay';
import { ToggleSwitch } from '../ToggleSwitch';
import { MicroButton } from '../MicroButton';
import { MICRO_FRENZY_QUIPS, MICRO_TEASE_QUIPS } from '../../renderer/HeroQuips';
import { bindAudioGestures, bindCheckpoint } from '../appLifecycle';
import { sharedSound } from '../../renderer/Sound';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { createBattle } from '../../engine/reducer';
import { ENCOUNTERS } from '../../engine/encounters';
const sources = import.meta.glob<string>(['../../styles.css'], { eager: true, query: '?raw', import: 'default' });
const css = sources['../../styles.css'];
function render<T>(component: () => T): T { hooks.cursor = 0; hooks.effects = []; return component(); }
const elements = (tree: ReactNode): ReactElement<Record<string, unknown>>[] => Children.toArray(tree).flatMap(child =>
  isValidElement<Record<string, unknown>>(child) ? [child, ...elements(child.props.children as ReactNode)] : []);
const preview = { kind: 'card' as const, source: 'hand' as const, defId: 'spell_big_burst_6', cost: 6, upgraded: false, x: 400, y: 250, unitWidth: 70, pinned: true };
let page: EventTarget & { innerWidth: number; innerHeight: number }, doc: EventTarget & { hidden: boolean };
beforeEach(() => {
  hooks.slots = []; hooks.cursor = 0; hooks.effects = [];
  page = Object.assign(new EventTarget(), { innerWidth: 844, innerHeight: 390 });
  doc = Object.assign(new EventTarget(), { hidden: false, querySelector: () => null });
  vi.stubGlobal('window', page); vi.stubGlobal('document', doc);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each(['自然结束', '点击跳过', '中途卸载'])('二阶段%s时按退出原因处理语音', reason => {
  vi.useFakeTimers();
  const stop = vi.spyOn(sharedSound, 'stopCue').mockImplementation(() => {});
  const play = vi.spyOn(sharedSound, 'playCue').mockReturnValue(undefined);
  const complete = vi.fn();
  const scene = render(() => BossCutscene({
    theme, request: { encounterId: 'enc_boss_deadlock', phaseTwoStyle: 'deadlock_chains' }, onComplete: complete,
  }));
  const cleanup = hooks.effects[0]();
  expect(play).toHaveBeenCalledWith('enc_boss_deadlock', 'phase2', 'phase');
  if (reason === '自然结束') vi.advanceTimersByTime(2500);
  if (reason === '点击跳过') scene.props.onClick();
  cleanup?.();
  vi.advanceTimersByTime(3000);
  expect(complete).toHaveBeenCalledTimes(reason === '中途卸载' ? 0 : 1);
  expect(stop).toHaveBeenCalledTimes(reason === '自然结束' ? 0 : 1);
});
it.each([[390,844,59,34,0],[844,390,0,21,44],[667,375,0,21,0],[1280,800,0,0,0]])('预览在 %sx%s 的四边安全区内限高，只有查看原理按钮进入详情', (width,height,top,bottom,side) => {
  page.innerWidth = width; page.innerHeight = height;
  const inspect = vi.fn(), tree = render(() => HoverCardOverlay({ preview, theme, safeInsets: { top, bottom, left:side, right:side }, onInspect: inspect }))!;
  const style = tree.props.style as CSSProperties;
  expect(Number(style.top)).toBeGreaterThanOrEqual(top + 12);
  expect(Number(style.top) + Number(style.maxHeight)).toBeLessThanOrEqual(height - bottom - 12);
  expect(Number(style.left)).toBeGreaterThanOrEqual(Math.max(side,12));
  expect(Number(style.left) + Number(style.width)).toBeLessThanOrEqual(width - Math.max(side,12));
  const content = elements(tree).find(e => e.props.className === 'preview-card-content')!;
  expect(content.props.onClick).toBeUndefined(); expect(tree.props.onClick).toBeUndefined(); expect(inspect).not.toHaveBeenCalled();
  const action = elements(tree).find(e => String(e.props.className).includes('preview-inspect'))!;
  (action.props.onClick as () => void)(); expect(inspect).toHaveBeenCalledOnce();
});
it('预览保持挂载时，方向和安全区探针变化重新定位，卸载释放监听', () => {
  const probe = {}, observe = vi.fn(), disconnect = vi.fn(); let probeResize!: () => void;
  Object.assign(doc, { querySelector: () => probe });
  Object.assign(page, { getComputedStyle: () => ({ paddingTop:'0px', paddingBottom:'21px', paddingLeft:'44px', paddingRight:'44px' }) });
  vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { probeResize = callback; } observe = observe; disconnect = disconnect; });
  const component = () => HoverCardOverlay({ preview, theme }); render(component);
  const cleanup = hooks.effects[0]()!;
  expect(observe).toHaveBeenCalledWith(probe, { box: 'border-box' });
  page.innerWidth = 390; page.innerHeight = 844;
  Object.assign(page, { getComputedStyle: () => ({ paddingTop:'59px', paddingBottom:'34px', paddingLeft:'0px', paddingRight:'0px' }) });
  page.dispatchEvent(new Event('orientationchange')); probeResize();
  const tree = render(component)!; expect(tree.props.className).not.toContain('compact-preview');
  const style = tree.props.style as CSSProperties;
  expect(Number(style.top)).toBeGreaterThanOrEqual(71); expect(Number(style.top) + Number(style.maxHeight)).toBe(798);
  cleanup(); expect(disconnect).toHaveBeenCalledOnce();
});
it('预览扣除 visualViewport 偏移与可见区域高度', () => {
  Object.assign(page, { visualViewport: { width: 390, height: 500, offsetLeft: 0, offsetTop: 70 } });
  const tree = render(() => HoverCardOverlay({ preview, theme }))!;
  const style = tree.props.style as CSSProperties;
  expect(Number(style.top)).toBeGreaterThanOrEqual(82); expect(Number(style.top) + Number(style.maxHeight)).toBe(558);
});
it('六类解锁手势在捕获阶段同步执行，卸载全部解绑', () => {
  const unlockSync = vi.fn(), add = vi.spyOn(doc, 'addEventListener');
  const cleanup = bindAudioGestures({ unlockSync }, doc as unknown as Document);
  for (const gesture of ['touchstart', 'pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    expect(add).toHaveBeenCalledWith(gesture, expect.any(Function), { capture: true, passive: true });
    const before = unlockSync.mock.calls.length; doc.dispatchEvent(new Event(gesture)); expect(unlockSync).toHaveBeenCalledTimes(before + 1);
  }
  cleanup(); doc.dispatchEvent(new Event('touchstart')); doc.dispatchEvent(new Event('touchend')); doc.dispatchEvent(new Event('click')); expect(unlockSync).toHaveBeenCalledTimes(6);
});
it('切后台和 pagehide 同步保存最新快照，前台变化不额外写入且卸载解绑', () => {
  let battle = 'turn-1', run = 'node-1'; const saved: string[] = [];
  const save = vi.fn(() => saved.push(`${run}/${battle}`));
  const cleanup = bindCheckpoint(save, doc as unknown as Document, page as unknown as Window);
  doc.dispatchEvent(new Event('visibilitychange')); expect(save).not.toHaveBeenCalled();
  battle = 'turn-2'; run = 'node-2'; doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange'));
  expect(saved).toEqual(['node-2/turn-2']);
  page.dispatchEvent(new Event('pagehide')); expect(saved).toHaveLength(2);
  cleanup(); doc.dispatchEvent(new Event('visibilitychange')); page.dispatchEvent(new Event('pagehide')); expect(save).toHaveBeenCalledTimes(2);
});
it('Mulligan 真双面结构随点选翻转，取消后回正，音效和提交名单同步', () => {
  const state = createBattle(ENCOUNTERS[0]).state, confirm = vi.fn(), play = vi.spyOn(sharedSound, 'play').mockImplementation(() => {});
  const component = () => MulliganOverlay({ state, theme, onConfirm: confirm });
  let tree = render(component);
  let choice = elements(tree).find(e => String(e.props.className).includes('mulligan-choice'))!;
  expect(choice.type).toBe('button');
  for (const name of ['mulligan-stage', 'mulligan-flipper']) {
    const layer = elements(choice).filter(e => e.props.className === name);
    expect(layer).toHaveLength(1); expect(layer[0].type).toBe('div');
  }
  (choice.props.onClick as () => void)(); tree = render(component);
  choice = elements(tree).find(e => String(e.props.className).includes('mulligan-choice'))!;
  expect(choice.props['aria-pressed']).toBe(true); expect(play).toHaveBeenLastCalledWith('draw');
  expect(elements(choice).find(e => e.props.className === 'mulligan-face-back')?.props['aria-hidden']).toBe(false);
  const launch = elements(tree).find(e => e.props.className === 'primary launch')!;
  (launch.props.onClick as () => void)(); expect(confirm).toHaveBeenLastCalledWith([state.player.hand[0].uid]);
  (choice.props.onClick as () => void)(); tree = render(component);
  choice = elements(tree).find(e => String(e.props.className).includes('mulligan-choice'))!;
  expect(choice.props['aria-pressed']).toBe(false); expect(play).toHaveBeenLastCalledWith('cardPick');
});
it('金属开关保留 switch 语义和中心指示灯，点击同步设置及反馈', () => {
  const change = vi.fn(), play = vi.spyOn(sharedSound, 'play').mockImplementation(() => {});
  const tree = ToggleSwitch({ checked: false, label: '音效', onChange: change });
  expect(tree.props.role).toBe('switch'); expect(tree.props['aria-checked']).toBe(false);
  expect(elements(tree).some(e => e.props.className === 'toggle-indicator')).toBe(true);
  tree.props.onClick(); expect(change).toHaveBeenCalledWith(true); expect(play).toHaveBeenCalledWith('toggle');
});
it('禁用开关也拦截直接调用，保持原设置且无音效和震感', () => {
  const change = vi.fn(), play = vi.spyOn(sharedSound, 'play'), haptic = vi.spyOn(sharedSound, 'haptic');
  const tree = ToggleSwitch({ checked: false, disabled: true, label: '震动反馈', onChange: change });
  expect(tree.props.disabled).toBe(true);
  expect(tree.props['aria-disabled']).toBe(true);
  tree.props.onClick();
  expect(change).not.toHaveBeenCalled();
  expect(play).not.toHaveBeenCalled();
  expect(haptic).not.toHaveBeenCalled();
});
it('核心选择器每个媒体条件内只有一处声明，控件和滚动保留实体约束', () => {
  // 基础块深度为零；响应式允许独立覆盖。相同媒体条件的重复覆盖由下面计数限制。
  const counts = new Map<string, number>(); let depth = 0, start = 0; const scopes: string[] = [];
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '{') {
      const selector = source.slice(start,i).trim();
      if (selector.startsWith('@media')) scopes.push(selector.replace(/\s/g,''));
      else for (const core of ['.hud-bar','.run-bar','.modal-panel','.modal-layer']) if (selector.split(',').some(s => s.trim() === core)) {
        const key = `${scopes.join('/')}/${core}`; counts.set(key,(counts.get(key) ?? 0) + 1);
      }
      depth++; start = i + 1;
    } else if (source[i] === '}') { depth--; if (depth === 0) scopes.length = 0; start = i + 1; }
  }
  for (const [key,count] of counts) expect(count,key).toBe(1);
  const audioRows = [...css.matchAll(/\.audio-row\s*\{([^}]*)\}/g)];
  expect(audioRows).toHaveLength(3);
  for (const row of audioRows) expect(row[1]).toMatch(/grid-template-columns:[^;]*48px;/);
  expect(css).toContain('translateY(1px)'); expect(css).toContain('::-webkit-slider-runnable-track'); expect(css).toContain('::-moz-range-track');
});

it('MicroButton 每次点击以独立 key 重启提示动画并按连点频率递进情绪台词，永不卡死隐身', () => {
  vi.useFakeTimers();
  try {
    const pool = ['常规台词 A', '常规台词 B'] as const;
    const comp = () => MicroButton({ feedback: pool, sound: false, children: '装置' });
    // 通过 hooks.slots 连续触发 6 次点击，检查 key 递增、时长自适应及情绪递进
    let tree = render(comp);
    const keys: Array<string | null> = [];
    const texts: string[] = [];
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(300);
      (tree.props.onClick as (e: unknown) => void)({});
      tree = render(comp);
      const hint = elements(tree).find(e => e.props.className === 'micro-hint')!;
      expect(hint).toBeDefined();
      keys.push(hint.key);
      texts.push(String(hint.props.children));
      const dur = Number(String((hint.props.style as Record<string, string>)['--hint-duration']).replace('ms', ''));
      expect(dur).toBeGreaterThanOrEqual(2800);
    }
    expect(new Set(keys).size).toBe(6);
    expect(pool).toContain(texts[0]);
    expect(pool).toContain(texts[1]);
    expect(texts[1]).not.toBe(texts[0]);
    expect(MICRO_TEASE_QUIPS).toContain(texts[2]);
    expect(MICRO_FRENZY_QUIPS).toContain(texts[5]);
  } finally {
    vi.useRealTimers();
  }
});
