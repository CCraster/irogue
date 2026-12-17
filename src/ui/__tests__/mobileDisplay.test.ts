import { afterEach, expect, it, vi } from 'vitest';
import { getDisplayMode, getFullscreenControl, toggleFullscreen } from '../settingsStore';
import { syncSceneChrome } from '../sceneChrome';
import { scheduleMobileInstallHint } from '../mobileInstallHint';

function mockDisplay(mode: 'browser' | 'standalone' | 'fullscreen') {
  const lock = vi.fn(async (_direction: OrientationType) => {}), unlock = vi.fn(), toggle = vi.fn();
  const root = { requestFullscreen: vi.fn(async () => {}), style: {}, classList: { toggle } };
  const doc = Object.assign(new EventTarget(), {
    documentElement: root, body: { style: {} }, querySelector: () => ({}),
    fullscreenEnabled: true, fullscreenElement: null as typeof root | null, exitFullscreen: vi.fn(async () => {}),
  });
  vi.stubGlobal('navigator', { userAgent: 'Android' });
  vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(display-mode: ' + mode + ')' }) });
  vi.stubGlobal('document', doc);
  const orientation = Object.assign(new EventTarget(), { type: 'portrait-primary', lock, unlock });
  vi.stubGlobal('screen', { orientation });
  return { doc, root, lock, unlock, toggle, orientation };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each(['portrait-primary', 'landscape-secondary'])('安卓浏览器进入全屏时自动旋转，恢复 %s，系统手势退出后解锁', async before => {
  const { doc, root, lock, unlock, orientation } = mockDisplay('browser');
  orientation.type = before;
  root.requestFullscreen.mockImplementation(async () => {
    doc.fullscreenElement = root;
    if (before === 'portrait-primary') orientation.type = 'landscape-primary';
  });
  await toggleFullscreen('enter');
  orientation.type = before === 'portrait-primary' ? 'landscape-primary' : 'portrait-primary';
  orientation.dispatchEvent(new Event('change'));
  expect(lock).toHaveBeenCalledExactlyOnceWith(before);
  doc.fullscreenElement = null;
  doc.dispatchEvent(new Event('fullscreenchange'));
  expect(unlock).toHaveBeenCalledOnce();
});

it('旧版安卓全屏接口可用，入场完成后的手动旋转保留系统行为', async () => {
  vi.useFakeTimers();
  const { doc, root, orientation, lock } = mockDisplay('browser');
  Object.assign(root, { requestFullscreen: undefined, webkitRequestFullscreen: () => Object.assign(doc, { webkitFullscreenElement: root }) });
  Object.assign(doc, { exitFullscreen: undefined, webkitExitFullscreen: () => Object.assign(doc, { webkitFullscreenElement: null }) });
  expect(getFullscreenControl()).toBe('enter');
  await toggleFullscreen('enter');
  expect(getFullscreenControl()).toBe('exit');
  vi.advanceTimersByTime(1000);
  orientation.type = 'landscape-primary';
  orientation.dispatchEvent(new Event('change'));
  expect(lock).not.toHaveBeenCalled();
  await toggleFullscreen('exit');
  expect(getFullscreenControl()).toBe('enter');
});

it.each(['browser', 'standalone'] as const)('%s 可进入和退出全屏，保持设备方向策略', async mode => {
  const { doc, root, lock, unlock } = mockDisplay(mode);
  expect(getDisplayMode()).toBe(mode);
  expect(getFullscreenControl()).toBe('enter');
  await toggleFullscreen('enter');
  expect(root.requestFullscreen).toHaveBeenCalledOnce();
  doc.fullscreenElement = root;
  vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query.includes('fullscreen') }) });
  expect(getFullscreenControl()).toBe('exit');
  await toggleFullscreen('exit');
  expect(doc.exitFullscreen).toHaveBeenCalledOnce();
  expect(lock).not.toHaveBeenCalled();
  expect(unlock).not.toHaveBeenCalled();
});

it('安卓应用全屏启动时隐藏手动入口和安装提示，保留设备方向', () => {
  const { toggle } = mockDisplay('fullscreen');
  expect(getFullscreenControl()).toBe('fullscreen');
  expect(scheduleMobileInstallHint(vi.fn())).toBeUndefined();
  syncSceneChrome('home');
  expect(toggle).toHaveBeenCalledWith('ios-standalone', false);
});

it('独立窗口仅在 iOS 启用状态栏取色，浏览器仍保留安装指引', () => {
  const { doc, toggle } = mockDisplay('browser');
  doc.fullscreenEnabled = false;
  expect(getFullscreenControl()).toBe('guide');
  vi.stubGlobal('navigator', { standalone: true, userAgent: 'iPhone' });
  doc.fullscreenEnabled = true;
  expect(getFullscreenControl()).toBe('standalone');
  syncSceneChrome('camp');
  expect(toggle).toHaveBeenCalledWith('ios-standalone', true);
  expect(doc.body.style).toMatchObject({ backgroundColor: '#0b0e16' });
  syncSceneChrome('home', 'cyber-cyan');
  expect(doc.body.style).toMatchObject({ backgroundColor: '#050a16' });
});

it('浏览器拒绝请求时保留进入按钮，并向调用方传递错误', async () => {
  const { root } = mockDisplay('standalone');
  const denied = new TypeError('Permission denied');
  root.requestFullscreen.mockRejectedValueOnce(denied);
  await expect(toggleFullscreen('enter')).rejects.toBe(denied);
  expect(getFullscreenControl()).toBe('enter');
});
