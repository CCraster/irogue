import { Children, isValidElement, type ReactNode, type ReactElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({
  progress: 0,
  leaving: false,
  setProgress: vi.fn(),
  setLeaving: vi.fn(),
  effects: [] as (() => (() => void) | void)[],
}));
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  useState: (initial: unknown) => {
    if (typeof initial === 'function') return [initial(), vi.fn()];
    return initial === 0 ? [hooks.progress, hooks.setProgress] : [hooks.leaving, hooks.setLeaving];
  },
  useEffect: (effect: () => (() => void) | void) => hooks.effects.push(effect),
}));
import { BootSplash } from '../BootSplash';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { sharedSound } from '../../renderer/Sound';

const elements = (node: ReactNode): ReactElement<Record<string, unknown>>[] => Children.toArray(node).flatMap(child =>
  isValidElement<Record<string, unknown>>(child) ? [child, ...elements(child.props.children as ReactNode)] : []);
function render(onComplete = vi.fn()) {
  hooks.effects = [];
  return BootSplash({ theme, onComplete });
}
afterEach(() => {
  hooks.progress = 0;
  hooks.leaving = false;
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([[0, 0], [19, 0], [20, 1], [51, 1], [52, 2], [79, 2], [80, 3], [100, 3]])(
  '进度 %i 时依次点亮 %i 张招牌卡，始终只有跳过按钮', (progress, count) => {
    hooks.progress = progress;
    const nodes = elements(render());
    const cards = nodes.filter(node => String(node.props.className).startsWith('boot-card'));
    expect(cards).toHaveLength(3);
    cards.forEach(({ props }, i) => expect(props.className).toBe(i < count ? 'boot-card lit' : 'boot-card'));
    expect(nodes.filter(node => node.type === 'button').map(node => node.props.children)).toEqual(['跳过开场']);
    expect(nodes.find(node => node.props.role === 'progressbar')?.props['aria-valuenow']).toBe(progress);
  },
);

it('音频挂起时到达 100% 即停止请求帧，淡出结束后自动进入一次', () => {
  vi.useFakeTimers();
  const running = vi.spyOn(sharedSound, 'isRunning').mockReturnValue(false);
  const unlock = vi.spyOn(sharedSound, 'unlockSync').mockImplementation(() => {});
  const nextFrame = vi.fn<(callback: FrameRequestCallback) => number>().mockReturnValue(1);
  vi.stubGlobal('requestAnimationFrame', nextFrame);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const complete = vi.fn();
  render(complete);
  const stop = hooks.effects[0]();
  const start = performance.now();
  nextFrame.mock.calls[0][0](start + 300);
  expect(hooks.setLeaving).not.toHaveBeenCalled();
  nextFrame.mock.calls[1][0](start + 1200);
  expect(hooks.setProgress).toHaveBeenLastCalledWith(100);
  expect(hooks.setLeaving).toHaveBeenCalledWith(true);
  expect(nextFrame).toHaveBeenCalledTimes(2);
  expect(running).not.toHaveBeenCalled();
  expect(unlock).not.toHaveBeenCalled();
  stop?.();

  hooks.progress = 100;
  hooks.leaving = true;
  expect(render(complete).props.className).toContain('leaving');
  for (const effect of hooks.effects) effect();
  vi.advanceTimersByTime(439);
  expect(complete).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(complete).toHaveBeenCalledOnce();
  expect(nextFrame).toHaveBeenCalledTimes(2);
});

it('跳过开场时同步解锁音频，卸载时取消淡出回调', () => {
  vi.useFakeTimers();
  const unlock = vi.spyOn(sharedSound, 'unlockSync').mockImplementation(() => {});
  const button = elements(render()).find(e => e.props.className === 'boot-skip')!;
  (button.props.onClick as () => void)();
  expect(unlock).toHaveBeenCalledWith(true);
  expect(hooks.setLeaving).toHaveBeenCalledWith(true);
  expect(unlock.mock.invocationCallOrder[0]).toBeLessThan(hooks.setLeaving.mock.invocationCallOrder[0]);
  hooks.leaving = true;
  const complete = vi.fn();
  render(complete);
  const cleanup = hooks.effects[1]();
  cleanup?.();
  vi.runAllTimers();
  expect(complete).not.toHaveBeenCalled();
});
