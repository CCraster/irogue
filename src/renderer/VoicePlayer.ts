import { VoiceBytes } from './VoiceBytes';

export const VOICE_DEFAULTS = { voiceEnabled: true, voiceVolume: .65 };
type AutoVoice = 'reaction' | 'idle';
export type VoiceKind = 'event' | 'tap' | 'system' | AutoVoice | 'phase' | 'boss' | 'legend' | 'card' | 'attack' | 'command' | 'emote';
export const VOICE_START_MS = { event: 550, tap: 550, reaction: 900, idle: 900, system: 900,
  phase: 550, boss: 550, legend: 1200, card: 900, attack: 400, command: 450, emote: 1200 };
/** 主动点击头像/台词在弱网冷加载时的起播容忍窗口，与 WebKit 解锁等待窗口解耦。 */
export const TAP_COLD_FETCH_WINDOW_MS = 1200;
const STALE_DECODE_MS = 1500;

/** 解锁、解码和播放使用同一优先级。连拍允许同类替换，绝不排队补读。 */
export function acceptsVoice(active: VoiceKind | undefined, next: VoiceKind) {
  if (!active || next === 'phase') return true;
  if (active === 'phase') return false;
  if (next === 'legend') return true;
  if (active === 'boss' || active === 'legend') return false;
  if (next === 'system') return active === 'system';
  if (next === 'attack') return active === 'attack' || active === 'system' || active === 'command' || active === 'idle';
  return next !== 'command' && next !== 'idle' && next !== 'reaction';
}
export type VoiceStart = (durationMs?: number) => void;
export interface VoiceLine { url: string; text: string; leadInMs: number; durationMs?: number }
let manifest: Record<string, VoiceLine> = {};
let loading: Promise<boolean> | undefined;
export const voiceLine = (id: string, cue: string): VoiceLine | undefined => manifest[id + '/' + cue];
// 同一句情景台词可由不同角色说出。使用原文匹配，避免轮播顺序变化时串音。
const byRole = new Map<string, Map<string, VoiceLine>>();
/** Chromium 会在本页保留失败的动态模块。首次导入失败后走独立的同源数据文件，允许恢复。 */
async function recoverManifest() {
  const response = await fetch(new URL('./voice-manifest.json', import.meta.url));
  if (!response.ok) throw new Error('voice-manifest HTTP ' + response.status);
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.hasOwn(data, 'knight/1') ||
    !Object.values(data).every(line => line && typeof line.text === 'string' && typeof line.url === 'string' &&
      /^\/audio\/voice\/[a-z0-9_]+\/[\w.]+\.m4a$/.test(line.url) && Number.isFinite(line.durationMs) && Number.isFinite(line.leadInMs)))
    throw new Error('Invalid voice-manifest');
  return { default: data as Record<string, VoiceLine> };
}

/** 同一个异步模块同时供对白、图鉴和 Debug 使用。下载失败时文字照常展示，下一次进入场景可重试。 */
export function loadVoiceManifest(): Promise<boolean> {
  return loading ??= import('./voice-manifest.json').catch(recoverManifest).then(({ default: entries }) => {
    manifest = entries;
    for (const [key, line] of Object.entries(manifest)) {
      const id = key.slice(0, key.indexOf('/'));
      const lines = byRole.get(id) ?? new Map<string, VoiceLine>();
      lines.set(line.text, line);
      byRole.set(id, lines);
    }
    return true;
  }).catch(error => {
    loading = undefined;
    console.warn('[iRogue] 语音清单暂时不可用', error);
    return false;
  });
}
export function voiceCues(id: string) {
  const prefix = id + '/';
  return Object.keys(manifest).filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
}
export const voiceLineByText = (id: string, text: string) => byRole.get(id)?.get(text);
export const voiceTextsForRole = (id: string) => Array.from(byRole.get(id)?.keys() ?? []);

const duckLevel = 10 ** (-4 / 20);
const pcmSize = (buffer: AudioBuffer) => buffer.length * buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;

/** 同一时刻只说一句。解码缓存和播放节点均与音效声部预算分开。 */
export class VoicePlayer {
  private readonly bus: GainNode;
  private readonly duck: GainNode;
  private readonly cached = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, { controller: AbortController; task: Promise<AudioBuffer | undefined>; startedAt: number }>();
  private current?: { source: AudioBufferSourceNode; gain: GainNode; after?: () => void };
  onNaturalEnd(after: () => void) { if (this.current) this.current.after = after; }
  private enabled = false;
  private revision = 0;
  private kind?: VoiceKind;
  private pendingUntil = -Infinity;
  private lastAutoStart = -Infinity;
  private lastRejection = -Infinity;
  private readonly lastSystemStart = new Map<string, number>();
  private lastEnd = -Infinity;
  private leadTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly ctx: AudioContext, master: GainNode, music: GainNode, private readonly bytes = new VoiceBytes()) {
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(master);
    // 独立增益只控制语音期间的配乐压低，不覆盖静音、场景交叉淡入或用户音量。
    this.duck = ctx.createGain();
    music.connect(this.duck);
    this.duck.connect(master);
  }
  setVolume(value: number) {
    this.enabled = value > 0;
    this.bus.gain.setTargetAtTime(value * .35, this.ctx.currentTime, .012);
    if (!this.enabled) this.cancel();
  }
  private get ready() { return this.enabled && this.ctx.state === 'running'; }

  private remember(url: string, buffer: AudioBuffer) {
    this.cached.delete(url);
    this.cached.set(url, buffer);
    // decodeAudioData 的 PCM 采样率取决于当前上下文，按解码后的实际字节数淘汰。
    let size = 0;
    for (const entry of this.cached.values()) size += pcmSize(entry);
    for (const [key, entry] of this.cached) {
      if (this.cached.size <= 16 && size <= 8 * 1024 * 1024) break;
      this.cached.delete(key);
      size -= pcmSize(entry);
    }
  }
  private async decode(url: string, signal: AbortSignal) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let data: ArrayBuffer | undefined;
      try {
        data = await this.bytes.read(url, undefined, attempt > 0 ? { reload: true } : undefined);
        if (!data || signal.aborted || !this.ready) return;
        // Web Audio 会转移 ArrayBuffer 的所有权，保留压缩缓存供下次解码复用。
        const buffer = await this.ctx.decodeAudioData(data.slice(0));
        // Web Audio 的解码任务无法中断，已失效的结果不能进入缓存或开始播放。
        if (signal.aborted || !this.ready) return;
        this.remember(url, buffer);
        return buffer;
      } catch (error) {
        // 解码失败说明缓存或 HTTP 响应可能损坏：立刻淘汰坏缓存，首次失败自动绕开 HTTP 缓存重试一次。
        this.bytes.evict(url);
        if (signal.aborted || !this.ready || attempt > 0) {
          if (!signal.aborted) console.warn('[iRogue] 角色语音不可用', url, error);
          return;
        }
      }
    }
  }
  /** 网络从弱网/离线恢复时仅中止挂起中的解码与下载，不打断正在流畅播放的台词。 */
  abortPending() {
    for (const { controller } of this.pending.values()) controller.abort();
    this.pending.clear();
    this.bytes.cancel();
  }
  private load(url: string) {
    const hit = this.cached.get(url);
    if (hit) { this.remember(url, hit); return Promise.resolve(hit); }
    const inflight = this.pending.get(url);
    if (inflight) {
      // 弱网切到良好网络时，若前一次加载挂起超过 1.5 秒，中止旧任务并重新拉取。
      if (performance.now() - inflight.startedAt >= STALE_DECODE_MS) {
        inflight.controller.abort();
        this.pending.delete(url);
        this.bytes.evict(url);
      } else {
        return inflight.task;
      }
    }
    if (this.pending.size >= 2) {
      const oldest = this.pending.keys().next().value!;
      this.pending.get(oldest)!.controller.abort();
      this.pending.delete(oldest);
    }
    const controller = new AbortController();
    const task = this.decode(url, controller.signal).finally(() => {
      if (this.pending.get(url)?.controller === controller) this.pending.delete(url);
    });
    this.pending.set(url, { task, controller, startedAt: performance.now() });
    return task;
  }
  /** 只预解码已选定的单句回应，让它和玩家台词并行准备。 */
  prepareReply(line?: VoiceLine) {
    if (line && this.ready) void this.load(line.url);
  }
  /** 解码槽空闲时预解码热台词，确保玩家首次点击零解码等待即刻发声。 */
  warmDecode(line?: VoiceLine) {
    if (!line || !this.ready || this.cached.has(line.url) || this.pending.has(line.url) || this.pending.size > 0) return;
    void this.load(line.url);
  }
  prefetch(line?: VoiceLine, signal = new AbortController().signal, decodeIfReady = false) {
    if (!line || !this.enabled || this.cached.has(line.url)) return;
    const task = this.bytes.read(line.url, signal);
    if (decodeIfReady) void task.then(data => { if (data && !signal.aborted) this.warmDecode(line); });
    return task;
  }
  get activeKind() {
    return this.current || performance.now() <= this.pendingUntil ? this.kind : undefined;
  }
  /** 自动语音只占用空闲时间，选角防抖、过场前奏和解码期间也要给当前台词留出时间。 */
  private canPlayAutomatic(kind: AutoVoice) {
    const now = performance.now();
    return !this.activeKind &&
      (kind === 'idle' ? now - this.lastEnd >= 12000 : now - this.lastAutoStart >= 8000);
  }
  play(line?: VoiceLine, delayMs = line?.leadInMs ?? 0, startWindowMs = delayMs + VOICE_START_MS.event, kind: VoiceKind = 'event', onStart?: VoiceStart) {
    if (!line) return;
    if (!acceptsVoice(this.activeKind, kind)) return;
    if (kind === 'system') {
      const now = performance.now();
      if (now - this.lastRejection < 1000 || now - (this.lastSystemStart.get(line.url) ?? -Infinity) < 3000) return;
    }
    const automatic = kind === 'idle' || kind === 'reaction';
    if (automatic && !this.canPlayAutomatic(kind)) return;
    this.stop();
    if (!this.ready) return;
    const request = this.revision;
    const effectiveWindowMs = kind === 'tap' ? Math.max(startWindowMs, delayMs + TAP_COLD_FETCH_WINDOW_MS) : startWindowMs;
    const deadline = performance.now() + effectiveWindowMs;
    this.kind = kind;
    this.pendingUntil = deadline;
    // 选角防抖期间只等用户选定。过场的音效前奏则可用来提前下载和解码。
    const prepared = delayMs <= line.leadInMs ? this.load(line.url) : undefined;
    const begin = async () => {
      if (!this.ready || performance.now() > deadline) return;
      const buffer = this.cached.get(line.url) ?? await (prepared ?? this.load(line.url));
      if (request !== this.revision) return;
      this.pendingUntil = -Infinity;
      if (!buffer || !this.ready || performance.now() > deadline) return;
      const now = this.ctx.currentTime, source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
      source.buffer = buffer;
      source.connect(gain); gain.connect(this.bus);
      this.current = { source, gain };
      source.onended = () => {
        source.disconnect(); gain.disconnect();
        if (this.current?.source === source) {
          const after = this.current.after;
          this.current = undefined;
          this.lastEnd = performance.now();
          if (this.ctx.state !== 'closed') this.duck.gain.setTargetAtTime(1, this.ctx.currentTime, .09);
          after?.();
        }
      };
      this.duck.gain.setTargetAtTime(duckLevel, now, .02);
      source.start(now);
      if (automatic) this.lastAutoStart = performance.now();
      if (kind === 'system') this.lastSystemStart.set(line.url, this.lastRejection = performance.now());
      onStart?.(line.durationMs);
    };
    if (delayMs) this.leadTimer = setTimeout(begin, delayMs);
    else void begin();
    return line.durationMs;
  }
  stop() {
    this.revision++;
    this.pendingUntil = -Infinity;
    clearTimeout(this.leadTimer);
    if (!this.current) return;
    const now = this.ctx.currentTime;
    const { source, gain } = this.current;
    this.lastEnd = performance.now();
    this.current = undefined;
    this.duck.gain.setTargetAtTime(1, now, .09);
    gain.gain.setTargetAtTime(0, now, .008);
    try { source.stop(now + .04); }
    catch {
      // 系统可能已释放旧音源，此时仍要断开节点，保证其他音轨继续完成后台清理。
      source.onended = null;
      source.disconnect(); gain.disconnect();
    }
  }
  cancel() {
    this.stop();
    for (const { controller } of this.pending.values()) controller.abort();
    this.pending.clear();
    this.bytes.cancel();
  }
  dispose() {
    this.cancel();
    this.cached.clear();
    this.bus.disconnect();
    this.duck.disconnect();
  }
}
