import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearRun } from '../../engine';
import { saveLearningProgress } from '../../themes/learningStore';
import { clearSessionBattle } from '../sessionStore';
import { dismissInstallHint, loadInstallHint, MOBILE_INSTALL_HINT_KEY, parseInstallHint, recordInstallHintShown, scheduleMobileInstallHint, shouldShowInstallHint } from '../mobileInstallHint';

const day = 86400000;
const first = 1800000000000;
const empty = { version: 1, shownCount: 0, lastShownAt: 0, dismissedForever: false } as const;

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(first);
  const localStorage = storage();
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('window', { localStorage, sessionStorage: storage() });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, querySelector: () => null }));
  vi.stubGlobal('navigator', { userAgent: 'Android' });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('按首次、满 3 天、再满 7 天展示，累计三次或不再提醒后结束', () => {
  const due = (shownCount: number, elapsed: number) =>
    shouldShowInstallHint({ ...empty, shownCount, lastShownAt: first }, first + elapsed, true, false);
  expect(due(0, 0)).toBe(true);
  expect(due(1, 2 * day)).toBe(false);
  expect(due(1, 3 * day - 1)).toBe(false);
  expect(due(1, 3 * day)).toBe(true);
  expect(due(2, 6 * day)).toBe(false);
  expect(due(2, 7 * day - 1)).toBe(false);
  expect(due(2, 7 * day)).toBe(true);
  expect(due(3, 999 * day)).toBe(false);
  expect(shouldShowInstallHint({ ...empty, dismissedForever: true }, first, true, false)).toBe(false);
  expect(shouldShowInstallHint(empty, first, false, false)).toBe(false);
  expect(shouldShowInstallHint(empty, first, true, true)).toBe(false);
});

it('首次展示即计数，重新挂载和清档保留进度，永久关闭后不再计数', () => {
  recordInstallHintShown();
  recordInstallHintShown();
  expect(loadInstallHint()).toEqual({ ...empty, shownCount: 1, lastShownAt: first });
  expect(clearRun()).toBe(true);
  expect(saveLearningProgress({})).toBe(true);
  expect(clearSessionBattle()).toBe(true);
  expect(JSON.parse(localStorage.getItem(MOBILE_INSTALL_HINT_KEY)!)).toEqual(loadInstallHint());
  vi.setSystemTime(first + 3 * day);
  recordInstallHintShown();
  dismissInstallHint();
  vi.setSystemTime(first + 100 * day);
  recordInstallHintShown();
  expect(loadInstallHint()).toEqual({ ...empty, shownCount: 2, lastShownAt: first + 3 * day, dismissedForever: true });
});

it('首页空闲 450ms 后才请求展示，切后台或打开其他窗口时取消', () => {
  const show = vi.fn();
  const stop = scheduleMobileInstallHint(show);
  vi.advanceTimersByTime(449);
  expect(show).not.toHaveBeenCalled();
  Object.assign(document, { hidden: true });
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(1000);
  expect(show).not.toHaveBeenCalled();
  Object.assign(document, { hidden: false });
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(450);
  expect(show).toHaveBeenCalledOnce();
  expect(loadInstallHint()).toEqual(empty);
  stop?.();
  scheduleMobileInstallHint(show)?.();
  vi.advanceTimersByTime(500);
  expect(show).toHaveBeenCalledOnce();
});

it('未知版本、损坏字段和无效 JSON 隔离，保留有效的不再提醒偏好', () => {
  expect(parseInstallHint({ ...empty, version: 2, shownCount: 2 })).toEqual(empty);
  expect(parseInstallHint({ version: 1, shownCount: 2.5, lastShownAt: -1, dismissedForever: true })).toEqual({ ...empty, dismissedForever: true });
  localStorage.setItem(MOBILE_INSTALL_HINT_KEY, '{');
  expect(loadInstallHint()).toEqual(empty);
});

it('本地存储不可写时在标签页保留展示记录', () => {
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  recordInstallHintShown();
  expect(JSON.parse(window.sessionStorage.getItem(MOBILE_INSTALL_HINT_KEY)!)).toEqual({ ...empty, shownCount: 1, lastShownAt: first });
  expect(scheduleMobileInstallHint(vi.fn())).toBeUndefined();
});
