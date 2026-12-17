/** 调试模式本地开关与 URL 参数解析；关闭调试时同步清理 ?debug=1 避免刷新复现。 */
export const DEBUG_MODE_KEY = 'irogue.debugMode.v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function isUrlDebugEnabled(search = typeof window !== 'undefined' ? window.location.search : ''): boolean {
  try {
    return new URLSearchParams(search).get('debug') === '1';
  } catch {
    return false;
  }
}

export function loadDebugMode(storage?: StorageLike): boolean {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    return store?.getItem(DEBUG_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function loadInitialDebugEnabled(storage?: StorageLike, search?: string): boolean {
  return isUrlDebugEnabled(search) || loadDebugMode(storage);
}

export function saveDebugMode(enabled: boolean, storage?: StorageLike): boolean {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return false;
    if (enabled) store.setItem(DEBUG_MODE_KEY, '1');
    else store.removeItem(DEBUG_MODE_KEY);
    return true;
  } catch {
    return false;
  }
}

/** 温和移除地址栏中的 debug=1 参数，不刷新页面且保留其余查询串与哈希。 */
export function clearUrlDebugParam(win: Pick<Window, 'location' | 'history'> | undefined = typeof window !== 'undefined' ? window : undefined): void {
  if (!win) return;
  try {
    const url = new URL(win.location.href);
    if (!url.searchParams.has('debug')) return;
    url.searchParams.delete('debug');
    const query = url.searchParams.toString();
    const next = `${url.pathname}${query ? `?${query}` : ''}${url.hash}`;
    win.history.replaceState(win.history.state, '', next);
  } catch {
    /* 非标准协议或受限沙箱静默跳过 */
  }
}
