import { getDisplayMode, isMobileBrowser } from './settingsStore';

// 独立于征程、图鉴和战斗快照。只统计自动展示，手动打开帮助不占次数。
export const MOBILE_INSTALL_HINT_KEY = 'irogue.mobileInstallHint.v1';
const DAY = 24 * 60 * 60 * 1000;
const delays = [0, 3 * DAY, 7 * DAY];
interface InstallHintState {
  version: 1;
  shownCount: number;
  lastShownAt: number;
  dismissedForever: boolean;
}

export function parseInstallHint(value: unknown): InstallHintState {
  const state: InstallHintState = { version: 1, shownCount: 0, lastShownAt: 0, dismissedForever: false };
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1) return state;
  for (const field of ['shownCount', 'lastShownAt'] as const) {
    const n = (value as Record<string, unknown>)[field];
    if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) state[field] = n;
  }
  state.dismissedForever = 'dismissedForever' in value && value.dismissedForever === true;
  return state;
}

export function shouldShowInstallHint(state: InstallHintState, now: number, mobile: boolean, standalone: boolean) {
  return mobile && !standalone && !state.dismissedForever && state.shownCount < delays.length &&
    (state.shownCount === 0 || now - state.lastShownAt >= delays[state.shownCount]);
}

let pageFallback: InstallHintState | undefined;
function read(key: 'localStorage' | 'sessionStorage') {
  try {
    const raw = window[key].getItem(MOBILE_INSTALL_HINT_KEY);
    return raw ? parseInstallHint(JSON.parse(raw)) : undefined;
  } catch { return undefined; }
}

export function loadInstallHint(): InstallHintState {
  const stored = read('localStorage');
  const fallback = pageFallback ?? read('sessionStorage');
  if (fallback && !stored?.dismissedForever && (fallback.dismissedForever || fallback.lastShownAt >= (stored?.lastShownAt ?? 0))) return fallback;
  return stored ?? parseInstallHint(null);
}

function save(state: InstallHintState) {
  const data = JSON.stringify(state);
  try { window.localStorage.setItem(MOBILE_INSTALL_HINT_KEY, data); }
  catch {
    // 本地存储写满或受限时，尽量在当前标签页内跨刷新保留冷却。
    pageFallback = state;
    try { window.sessionStorage.setItem(MOBILE_INSTALL_HINT_KEY, data); }
    catch { /* 两种存储都被禁用时，保留当前页面的记录。 */ }
  }
}

export function dismissInstallHint() {
  save({ ...loadInstallHint(), dismissedForever: true });
}

export function recordInstallHintShown() {
  const state = loadInstallHint(), now = Date.now();
  // 挂载时才计数，同一次展示的重复挂载也遵守冷却。
  if (shouldShowInstallHint(state, now, isMobileBrowser(), getDisplayMode() !== 'browser')) {
    save({ ...state, shownCount: state.shownCount + 1, lastShownAt: now });
  }
}

/** 仅在首页空闲时调用。切入后台时取消计时，避免用户没看到弹窗就被记为已读。 */
export function scheduleMobileInstallHint(show: () => void) {
  const due = () => shouldShowInstallHint(loadInstallHint(), Date.now(), isMobileBrowser(), getDisplayMode() !== 'browser');
  if (!due()) return;
  let timeout: ReturnType<typeof setTimeout>;
  const schedule = () => {
    clearTimeout(timeout);
    if (!document.hidden) timeout = setTimeout(() => {
      if (due() && !document.querySelector('[role="dialog"], .debug-lab.open')) show();
    }, 450);
  };
  schedule();
  document.addEventListener('visibilitychange', schedule);
  return () => {
    clearTimeout(timeout);
    document.removeEventListener('visibilitychange', schedule);
  };
}
