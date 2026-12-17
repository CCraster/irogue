/** 即时操作直接走游戏原有的加载路径；仅高优前景下载（urgent）才会打断闲时在途请求，普通交互只延后下一项避免队列饥饿。 */
const listeners = new Set<(url?: string, urgent?: boolean) => void>();
export function signalActivity(url?: string, urgent = false) {
  for (const pause of listeners) pause(url, urgent);
}

const IDLE_QUIET_MS = 800;

export interface WarmAsset {
  url: string;
  load: (signal: AbortSignal) => Promise<unknown> | undefined;
}
export function limitPreloads(eco: boolean) {
  const link = (globalThis.navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } } | undefined)?.connection;
  return eco || !!link?.saveData || link?.effectiveType === 'slow-2g' || link?.effectiveType === '2g';
}

export function warmImage(url: string): WarmAsset {
  return { url, load: signal => new Promise<void>(resolve => {
    if (signal.aborted || typeof Image === 'undefined') return resolve();
    const image = new Image();
    image.fetchPriority = 'low';
    image.decoding = 'async';
    const finish = () => { signal.removeEventListener('abort', abort); resolve(); };
    const abort = () => { image.removeAttribute('src'); finish(); };
    image.onload = image.onerror = finish;
    signal.addEventListener('abort', abort, { once: true });
    image.src = url;
  }) };
}

/** 每个场景只维护一份队列。当前场景最多并发两项，完成后才逐个预热下一步。 */
export function preloadAssets(immediate: WarmAsset[], idle: WarmAsset[], isBusy?: () => boolean) {
  const scene = new AbortController();
  const seen = new Set<string>();
  const first = ({ url }: WarmAsset) => {
    if (seen.has(url)) return false;
    seen.add(url);
    return true;
  };
  const hot = immediate.filter(first), later = idle.filter(first);
  let next = 0, cursor = 0, idleAt = performance.now() + IDLE_QUIET_MS;
  let timer: ReturnType<typeof setTimeout> | undefined, idleId: number | undefined;
  let running: AbortController | undefined;
  const pause = (url?: string, urgent = false) => {
    idleAt = performance.now() + IDLE_QUIET_MS;
    if (urgent && later[cursor]?.url !== url) running?.abort();
  };
  const step = async () => {
    if (scene.signal.aborted || cursor >= later.length) return;
    if (isBusy?.()) idleAt = performance.now() + IDLE_QUIET_MS;
    if (performance.now() < idleAt) return schedule();
    running = new AbortController();
    await later[cursor].load(running.signal);
    if (!running.signal.aborted) cursor++;
    running = undefined;
    schedule();
  };
  function schedule() {
    if (scene.signal.aborted || cursor >= later.length) return;
    timer = setTimeout(() => {
      if (typeof requestIdleCallback === 'function') idleId = requestIdleCallback(() => void step(), { timeout: 1000 });
      else timer = setTimeout(() => void step(), 80);
    }, Math.max(0, Math.ceil(idleAt - performance.now())));
  }
  const worker = async () => {
    while (!scene.signal.aborted && next < hot.length) await hot[next++].load(scene.signal);
  };
  if (later.length) listeners.add(pause);
  void Promise.all([worker(), worker()]).then(schedule);
  return () => {
    listeners.delete(pause);
    scene.abort();
    running?.abort();
    clearTimeout(timer);
    if (idleId !== undefined) cancelIdleCallback(idleId);
  };
}
