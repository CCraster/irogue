/** 压缩录音按 URL 去重，允许在用户手势解锁 Web Audio 之前预热。 */
export interface VoiceReadOptions {
  /** 绕开浏览器 HTTP 缓存重新拉取，用于解码失败后的自愈重试。 */
  reload?: boolean;
}

const STALE_PENDING_MS = 1500;

function isValidAudioBytes(response: Response, data: ArrayBuffer): boolean {
  if (data.byteLength === 0) return false;
  const contentType = response.headers?.get?.('content-type')?.toLowerCase() ?? '';
  if (contentType && (contentType.includes('text/') || contentType.includes('html') || contentType.includes('json') || contentType.includes('xml'))) {
    return false;
  }
  // 拦截返回 200 状态码但正文为 HTML 劫持页/网关报错页的响应（截断音频由 decodeAudioData 报错后立即淘汰并重载）。
  const head = new Uint8Array(data, 0, Math.min(data.byteLength, 16));
  let i = 0;
  while (i < head.length && (head[i] === 0x20 || head[i] === 0x09 || head[i] === 0x0a || head[i] === 0x0d)) i++;
  if (i < head.length && head[i] === 0x3c) return false;
  return true;
}

export class VoiceBytes {
  private cache = new Map<string, ArrayBuffer>();
  private size = 0;
  private generation = 0;
  private requests = new Map<string, { controller: AbortController; task: Promise<ArrayBuffer | undefined>; playing: boolean; startedAt: number }>();

  read(url: string, background?: AbortSignal, options?: VoiceReadOptions): Promise<ArrayBuffer | undefined> {
    const generation = this.generation;
    if (background?.aborted) return Promise.resolve(undefined);
    if (options?.reload) {
      this.evict(url);
    } else {
      const hit = this.cache.get(url);
      if (hit) {
        this.cache.delete(url);
        this.cache.set(url, hit);
        return Promise.resolve(hit);
      }
    }
    const pending = this.requests.get(url);
    if (pending) {
      // 弱网切到良好网络后，若同一条语音已有挂起过久的旧请求，前台触发时直接中止旧连接重新拉取。
      if (!background && performance.now() - pending.startedAt >= STALE_PENDING_MS) {
        this.requests.delete(url);
        pending.controller.abort('stale');
      } else {
        if (!background) pending.playing = true;
        return pending.task;
      }
    }
    // 预取让出带宽。连续点按时只保留最近的两条请求。
    if (this.requests.size >= 2) {
      // 实时请求占满两个槽位时让当前任务等待，避免队列把剩余候选误判为已加载。
      if (background) return Promise.race([...this.requests.values()].map(job => job.task))
        .then(() => generation === this.generation ? this.read(url, background) : undefined);
      const oldest = [...this.requests].find(([, job]) => !job.playing) ?? this.requests.entries().next().value!;
      this.requests.delete(oldest[0]);
      oldest[1].controller.abort('preempted');
    }
    const controller = new AbortController();
    const abort = () => {
      const current = this.requests.get(url);
      if (current?.controller !== controller || current.playing) return;
      this.requests.delete(url);
      controller.abort();
    };
    background?.addEventListener('abort', abort, { once: true });
    // 播放时限和网络时限分开。释放失去响应的连接，让后续点击可以重试。
    const timeout = setTimeout(() => controller.abort(), 6000);
    const task = this.fetchBytes(url, controller.signal, background ? 'low' : 'auto', !!options?.reload).finally(() => {
      clearTimeout(timeout);
      background?.removeEventListener('abort', abort);
      if (this.requests.get(url)?.controller === controller) this.requests.delete(url);
    });
    this.requests.set(url, { controller, task, playing: !background, startedAt: performance.now() });
    return background ? task.then(data => controller.signal.reason === 'preempted' && generation === this.generation
      ? this.read(url, background) : data) : task;
  }

  /** 解码失败或检测到异常响应时主动淘汰该条缓存并终止其旧请求，避免坏字节长期阻断后续播放。 */
  evict(url: string) {
    const old = this.cache.get(url);
    if (old) {
      this.cache.delete(url);
      this.size = Math.max(0, this.size - old.byteLength);
    }
    const pending = this.requests.get(url);
    if (pending) {
      this.requests.delete(url);
      pending.controller.abort('evicted');
    }
  }

  private async fetchBytes(url: string, signal: AbortSignal, priority: RequestPriority, reload: boolean) {
    try {
      const init: RequestInit = reload ? { priority, signal, cache: 'reload' } : { priority, signal };
      const response = await fetch(url, init);
      if (!response.ok || signal.aborted) return;
      const data = await response.arrayBuffer();
      if (signal.aborted || !isValidAudioBytes(response, data)) return;
      const prev = this.cache.get(url);
      if (prev) this.size = Math.max(0, this.size - prev.byteLength);
      this.cache.set(url, data);
      this.size += data.byteLength;
      for (const [id, bytes] of this.cache) {
        if (this.size <= 6 * 1024 * 1024) break;
        this.size -= bytes.byteLength;
        this.cache.delete(id);
      }
      return data;
    } catch (error) {
      if (!signal.aborted) console.warn('[iRogue] 语音加载失败', url, error);
    }
  }

  cancel() {
    this.generation++;
    for (const job of this.requests.values()) job.controller.abort();
    this.requests.clear();
  }
}
