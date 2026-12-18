import { VoiceBytes } from './VoiceBytes';
import { signalActivity } from './AssetPreloader';
import type { SystemPrompt } from './Interaction';
import { loadVoiceManifest, acceptsVoice, VoicePlayer, voiceLine, voiceLineByText, VOICE_DEFAULTS, VOICE_START_MS, type VoiceKind, type VoiceLine, type VoiceStart } from './VoicePlayer';
import { BOSS_BGM_BY_ENCOUNTER, musicStep, resolveScore, type MusicNote } from './Music';
export { BOSS_BGM_BY_ENCOUNTER, type BossThemeKey } from './Music';
export interface AudioSettings {
  voiceEnabled: boolean; voiceVolume: number;
  sfxEnabled: boolean; sfxVolume: number; bgmEnabled: boolean; bgmVolume: number; hapticsEnabled: boolean;
}
export type AmbienceScene = 'none' | 'home' | 'map' | 'battle' | 'event' | 'camp';
export type BattleIntensity = 'normal' | 'boss' | 'boss_phase2';
export type HapticPattern = 'light' | 'heavy' | 'break' | 'victory';
export type SoundKind = 'draw' | 'hover' | 'playUnit' | 'playHeavy' | 'playSpell' | 'attack' | 'hit' |
  'armorGain' | 'shatter' | 'shieldBreak' | 'freeze' | 'heal' | 'heroHit' | 'turnChange' | 'gadgetFan' | 'gadgetSwitch' |
  'gadgetScope' | 'gadgetZap' | 'upgrade' | 'vsTransition' | 'chestOpen' | 'victory' | 'defeat' | 'uiClick' | 'cardPick' | 'reject' | 'cardScrub' | 'targetLock' | 'toggle' | 'slash' | 'triad' | 'fanfare' | 'shuffle' | 'taunt' | 'rush' | 'lastWord' | 'endTurn' |
  'heroPower' | 'comboChain' | 'loadDanger' | 'loadRelease' | 'lethalFinish' | 'comebackTriumph';
export interface SoundParams { pitchIndex?: number; damage?: number; comboIndex?: number }
export interface BattleDynamicAudioState { highLoad?: boolean; lowHpRatio?: number; fullLoadSting?: boolean }
export const DEFAULT_AUDIO_SETTINGS: Readonly<AudioSettings> = { ...VOICE_DEFAULTS, sfxEnabled: true, sfxVolume: .55, bgmEnabled: true, bgmVolume: .26, hapticsEnabled: true };
// 声部预算与峰值上限共同约束混音；压缩器只承担额外瞬态保护。
export const AUDIO_LIMITS = { master: .5, sfxVoices: 24, musicVoices: 48, sfxPeak: .1, sfxSampleGain: .55, musicPeak: .06 } as const;
/** BGM 解码后 PCM 内存预算：48 MiB，按实际声道×采样点×4 字节精确计量并受控淘汰。 */
export const BGM_DECODE_BUDGET_BYTES = 48 * 1024 * 1024;
type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

const sfxUrls: Partial<Record<SoundKind, string>> = {
  draw: '/audio/sfx_draw.m4a',
  playUnit: '/audio/sfx_play.m4a', cardPick: '/audio/sfx_play.m4a',
  playHeavy: '/audio/sfx_heavy.m4a',
  shieldBreak: '/audio/sfx_shield_break.m4a', shatter: '/audio/sfx_shield_break.m4a',
  playSpell: '/audio/sfx_lightning.m4a', gadgetZap: '/audio/sfx_lightning.m4a',
  victory: '/audio/sfx_finisher.m4a',
};
const samples = new Set(Object.values(sfxUrls));
const crossfadeSeconds = 1;
interface MusicTrack { url: string; source: AudioBufferSourceNode; gain: GainNode; startedAt: number }

export function estimateAudioBufferBytes(buffer: Pick<AudioBuffer, 'numberOfChannels' | 'length'>): number {
  const channels = Math.max(1, Number.isFinite(buffer.numberOfChannels) ? buffer.numberOfChannels : 2);
  const length = Math.max(0, Number.isFinite(buffer.length) ? buffer.length : 0);
  return channels * length * 4;
}

export function bgmUrl(scene: AmbienceScene, intensity: BattleIntensity = 'normal', encounterId?: string): string | undefined {
  if (scene === 'none') return;
  if (scene === 'battle') {
    if (intensity === 'normal') return '/audio/battle.m4a';
    const bossKey = (encounterId ? BOSS_BGM_BY_ENCOUNTER[encounterId] : undefined) ?? 'deadlock';
    return intensity === 'boss_phase2' ? `/audio/boss_${bossKey}_p2.m4a` : `/audio/boss_${bossKey}.m4a`;
  }
  return `/audio/${scene}.m4a`;
}
function canLoadAudio(ctx: AudioContext): boolean {
  return import.meta.env.MODE !== 'test' && typeof fetch === 'function' && typeof ctx.decodeAudioData === 'function';
}

/** 音频只在手势中解锁；SFX 和环境音独立总线，共用压限器控制多声部峰值。 */
export class SoundEngine {
  private context?: AudioContext;
  private sfx?: GainNode;
  private bgm?: GainNode;
  private musicInput?: GainNode;
  private spatialNodes: AudioNode[] = [];
  private nextStepTime = 0;
  private intensity: BattleIntensity = 'normal';
  private battleEncounterId?: string;
  private dynamicHighLoad = false;
  private dynamicLowHp = false;
  private dynamicTimer?: ReturnType<typeof setInterval>;
  private dynamicIntervalMs = 0;
  private dynamicBeat = 0;
  private masterGain?: GainNode;
  private outputFilter?: BiquadFilterNode;
  private compressor?: DynamicsCompressorNode;
  private white?: AudioBuffer;
  private pink?: AudioBuffer;
  private voices = new Map<AudioScheduledSourceNode, AudioNode[]>();
  private musicSources = new Set<AudioScheduledSourceNode>();
  private ambience = new Set<AudioScheduledSourceNode>();
  private musicTimer?: ReturnType<typeof setTimeout>;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly bgmBuffers = new Map<string, { buffer: AudioBuffer; bytes: number }>();
  private bgmDecodedBytes = 0;
  private readonly rawAudio = new Map<string, ArrayBuffer>();
  private readonly rawLoads = new Map<string, Promise<ArrayBuffer | undefined>>();
  private rawAudioBytes = 0;
  private readonly loads = new Map<string, Promise<AudioBuffer | undefined>>();
  private bgmToken = 0;
  private requestedBgm?: string;
  private currentTrack?: MusicTrack;
  private fadingTrack?: MusicTrack;
  private fallbackTimer?: ReturnType<typeof setTimeout>;
  private fallbackRequested = false;
  private scoreFadeEnd = Infinity;
  private noteIndex = 0;
  private pausedTrack?: { url: string; offset: number };
  private clockSample?: { wall: number; audio: number };
  private voiceGains = new Map<AudioScheduledSourceNode, GainNode>();
  private settings: AudioSettings = { ...DEFAULT_AUDIO_SETTINGS };
  private muted = false;
  private disposed = false;
  private inactive = false;
  private listening = false;
  private pendingResume = false;
  private resumeTask?: Promise<void>;
  private unlockSource?: AudioBufferSourceNode;
  private lastHover = -Infinity;
  private lastFreeze = -Infinity;
  private lastShatter = -Infinity;
  private readonly voiceBytes = new VoiceBytes();
  private dialogue?: VoicePlayer;
  private waitingLine?: { line: VoiceLine; started: number; delay: number; kind: VoiceKind; onStart?: VoiceStart };
  private waitingExpiry?: ReturnType<typeof setTimeout>;
  private sampleWarmTimer?: ReturnType<typeof setTimeout>;
  private clearWaitingLine() {
    clearTimeout(this.waitingExpiry);
    this.waitingLine = undefined;
  }
  get activeVoiceKind() {
    const waiting = this.waitingLine;
    if (waiting && performance.now() - waiting.started <= waiting.delay + VOICE_START_MS[waiting.kind]) return waiting.kind;
    return this.dialogue?.activeKind;
  }
  prefetchVoice(id: string, cue: string, signal = new AbortController().signal, decodeIfReady = false) {
    if (this.inactive || this.disposed || this.muted || !this.settings.voiceEnabled || !this.settings.voiceVolume || !this.supportsAudio()) return;
    const line = voiceLine(id, cue);
    if (!line) return;
    return this.dialogue ? this.dialogue.prefetch(line, signal, decodeIfReady) : this.voiceBytes.read(line.url, signal);
  }
  private cloneRawAudio(data: ArrayBuffer | undefined): ArrayBuffer | undefined {
    return data && typeof data.slice === 'function' ? data.slice(0) : data;
  }
  /** 统一拉取压缩音频字节并在任意发起顺序下共享在途请求，避免预热与即时播放重复下载。 */
  private fetchRawAudio(url: string, priority?: 'low'): Promise<ArrayBuffer | undefined> {
    const cached = this.rawAudio.get(url);
    if (cached) return Promise.resolve(this.cloneRawAudio(cached));
    const existing = this.rawLoads.get(url);
    if (existing) return existing.then(buf => this.cloneRawAudio(buf));
    const init = priority ? { priority } : undefined;
    const task = fetch(url, init).then(res => res.ok ? res.arrayBuffer() : undefined)
      .then(data => {
        if (!data || this.disposed) return undefined;
        const byteLength = typeof data.byteLength === 'number' ? data.byteLength : -1;
        if (byteLength === 0) return undefined;
        if (byteLength > 0) this.rememberRawAudio(url, data);
        return data;
      }).catch(() => undefined)
      .finally(() => {
        if (this.rawLoads.get(url) === task) this.rawLoads.delete(url);
      });
    this.rawLoads.set(url, task);
    return task.then(buf => this.cloneRawAudio(buf));
  }
  /** 提前预热即将进入场景的配乐或打击音效，在 AudioContext 解锁前也能把压缩字节留进内存缓存。 */
  prefetchAudio(url: string, signal?: AbortSignal): Promise<unknown> | undefined {
    if (this.inactive || this.disposed || this.muted || !this.supportsAudio() || signal?.aborted) return;
    if (import.meta.env.MODE === 'test' || typeof fetch !== 'function') return;
    const isSfx = samples.has(url);
    if (isSfx && (!this.settings.sfxEnabled || !this.settings.sfxVolume)) return;
    if (!isSfx && (!this.settings.bgmEnabled || !this.settings.bgmVolume)) return;
    if (this.getCachedBuffer(url) || this.rawAudio.has(url)) return;
    if (isSfx && this.context && this.isRunning() && canLoadAudio(this.context)) {
      return this.loadBuffer(this.context, url);
    }
    return this.fetchRawAudio(url, 'low');
  }
  prefetchAmbience(scene: AmbienceScene, intensity: BattleIntensity = 'normal', signal?: AbortSignal, encounterId?: string): Promise<unknown> | undefined {
    const url = bgmUrl(scene, intensity, encounterId);
    return url ? this.prefetchAudio(url, signal) : undefined;
  }
  getBgmDecodedBytes(): number { return this.bgmDecodedBytes; }
  getBgmCacheKeys(): string[] { return [...this.bgmBuffers.keys()]; }
  getBattleDynamicsState(): { highLoad: boolean; lowHp: boolean } {
    return { highLoad: this.dynamicHighLoad, lowHp: this.dynamicLowHp };
  }
  getBattleDynamicsBeatMs(): number { return this.dynamicIntervalMs; }
  private isBgmDecodeDeferred(url: string, decodedBytes?: number): boolean {
    if (samples.has(url)) return false;
    if (this.getCachedBuffer(url)) return false;
    if (!this.fadingTrack || !this.currentTrack || url === this.currentTrack.url || url === this.fadingTrack.url) return false;
    const currentBytes = this.bgmBuffers.get(this.currentTrack.url)?.bytes ?? 0;
    const fadingBytes = this.bgmBuffers.get(this.fadingTrack.url)?.bytes ?? 0;
    const incomingBytes = decodedBytes ?? Math.max(currentBytes, fadingBytes);
    // 交叉淡出期间仅当当前双轨 + 新轨 PCM 会突破 48 MiB 预算时推迟解码，等淡出轨回收后再解。
    return currentBytes + fadingBytes + incomingBytes > BGM_DECODE_BUDGET_BYTES;
  }
  /** 解码新 BGM 前主动清理非受保护的闲置 PCM，确保峰值始终处于 48 MiB 预算内。 */
  private evictIdleBgmBeforeDecode(incomingUrl: string): void {
    const protectedUrls = new Set<string>([incomingUrl]);
    if (this.currentTrack?.url) protectedUrls.add(this.currentTrack.url);
    if (this.fadingTrack?.url) protectedUrls.add(this.fadingTrack.url);
    for (const [url, entry] of this.bgmBuffers) {
      if (protectedUrls.has(url)) continue;
      this.bgmBuffers.delete(url);
      this.bgmDecodedBytes = Math.max(0, this.bgmDecodedBytes - entry.bytes);
    }
  }
  private getCachedBuffer(url: string): AudioBuffer | undefined {
    if (samples.has(url)) return this.buffers.get(url);
    const entry = this.bgmBuffers.get(url);
    if (!entry) return undefined;
    // LRU 命中后移至末尾，避免热点音轨被误淘汰。
    this.bgmBuffers.delete(url);
    this.bgmBuffers.set(url, entry);
    return entry.buffer;
  }
  private storeDecodedBuffer(url: string, buffer: AudioBuffer): void {
    if (samples.has(url)) {
      this.buffers.set(url, buffer);
      return;
    }
    const prev = this.bgmBuffers.get(url);
    if (prev) {
      this.bgmDecodedBytes = Math.max(0, this.bgmDecodedBytes - prev.bytes);
      this.bgmBuffers.delete(url);
    }
    const bytes = estimateAudioBufferBytes(buffer);
    this.bgmBuffers.set(url, { buffer, bytes });
    this.bgmDecodedBytes += bytes;
    this.evictBgmCache();
  }
  /** 按实际 PCM 字节数管理 BGM 解码缓存，受保护的播放中/淡出中音轨永不被提前回收，且同一时刻最多保护两条。 */
  private evictBgmCache(): void {
    if (this.bgmDecodedBytes <= BGM_DECODE_BUDGET_BYTES) return;
    const protectedUrls = new Set<string>();
    if (this.currentTrack?.url) protectedUrls.add(this.currentTrack.url);
    if (this.fadingTrack?.url) protectedUrls.add(this.fadingTrack.url);
    if (!this.fadingTrack && this.requestedBgm) protectedUrls.add(this.requestedBgm);
    for (const [url, entry] of this.bgmBuffers) {
      if (this.bgmDecodedBytes <= BGM_DECODE_BUDGET_BYTES) break;
      if (protectedUrls.has(url)) continue;
      this.bgmBuffers.delete(url);
      this.bgmDecodedBytes = Math.max(0, this.bgmDecodedBytes - entry.bytes);
    }
  }
  prefetchCoreSfx(signal?: AbortSignal): Promise<unknown> | undefined {
    if (this.inactive || this.disposed || this.muted || !this.settings.sfxEnabled || !this.settings.sfxVolume) return;
    const tasks = [...samples].map(url => this.prefetchAudio(url, signal)).filter(Boolean);
    return tasks.length ? Promise.all(tasks) : undefined;
  }
  private rememberRawAudio(url: string, data: ArrayBuffer) {
    const prev = this.rawAudio.get(url);
    if (prev) this.rawAudioBytes = Math.max(0, this.rawAudioBytes - prev.byteLength);
    this.rawAudio.delete(url);
    this.rawAudio.set(url, data);
    this.rawAudioBytes += data.byteLength;
    for (const [k, buf] of this.rawAudio) {
      if (this.rawAudioBytes <= 3 * 1024 * 1024) break;
      this.rawAudioBytes -= buf.byteLength;
      this.rawAudio.delete(k);
    }
  }
  playVoice(id: string, cue: string, delayMs?: number, interactive = false) {
    this.scheduleVoice(voiceLine(id, cue), interactive ? 'tap' : 'event', delayMs);
  }
  playCue(id: string, cue: string, kind: VoiceKind, onStart?: VoiceStart) {
    return this.scheduleVoice(voiceLine(id, cue), kind, kind === 'tap' ? 0 : undefined, onStart);
  }
  prepareReply(role: string, text: string) {
    if (this.inactive || this.disposed || this.muted || !this.settings.voiceEnabled || !this.settings.voiceVolume) return;
    this.dialogue?.prepareReply(voiceLineByText(role, text));
  }
  onVoiceEnd(after: () => void) { this.dialogue?.onNaturalEnd(after); }
  stopCue(kind: VoiceKind) { if (this.activeVoiceKind === kind) this.stopVoice(); }
  /** 操作提示保留原有文字与音效，播报复用角色语音通道。 */
  playSystemPrompt(text: SystemPrompt) {
    const line = voiceLineByText('system', text);
    if (line?.url === voiceLine('system', 'pick_target')?.url || line === voiceLine('system', 'need_target')) return;
    this.scheduleVoice(line, 'system');
  }
  /** 操作文字随输入立即显示。自动闲聊等到实际发声，避免忙碌时冒出无声气泡。 */
  playVoiceText(role: string, text: string, kind: VoiceKind = 'tap', onCaption?: VoiceStart, onAudioStart?: VoiceStart) {
    const line = voiceLineByText(role, text);
    if (!line && (kind === 'event' || kind === 'tap') && acceptsVoice(this.activeVoiceKind, kind)) this.stopVoice();
    if (!line || !this.dialogue || this.muted || !this.settings.voiceEnabled || !this.settings.voiceVolume || !this.supportsAudio()) {
      onCaption?.();
      return;
    }
    const automatic = kind === 'idle' || kind === 'reaction';
    const delay = kind === 'tap' ? 0 : line.leadInMs;
    // 预留冷启动和前奏，整句只创建一次气泡，避免起声时重置文字动画。
    if (!automatic) onCaption?.(line.durationMs && line.durationMs + delay + VOICE_START_MS[kind]);
    return this.scheduleVoice(line, kind, delay, automatic ? onCaption : onAudioStart);
  }
  private scheduleVoice(line: VoiceLine | undefined, kind: VoiceKind, delayMs?: number, onStart?: VoiceStart) {
    if (!this.dialogue || this.inactive || this.muted || this.disposed || !this.settings.voiceEnabled || !this.settings.voiceVolume) return;
    if (!line) {
      if (kind === 'tap' || kind === 'event') this.stopVoice();
      return;
    }
    signalActivity(line.url, true);
    if (this.waitingLine && !acceptsVoice(this.activeVoiceKind, kind)) return;
    this.clearWaitingLine();
    const delay = delayMs ?? line.leadInMs;
    // 首次手势同步发起 resume，WebKit 可能在点击回调结束后才进入 running；同步并行拉取该条语音字节，消除串行等待。
    if (this.pendingResume && !this.isRunning()) {
      this.dialogue.stop();
      if (typeof fetch === 'function' && /^\/audio\//.test(line.url)) void this.voiceBytes.read(line.url);
      this.waitingLine = { line, started: performance.now(), delay, kind, onStart };
      this.waitingExpiry = setTimeout(() => this.clearWaitingLine(), delay + VOICE_START_MS[kind]);
      return line.durationMs;
    }
    return this.dialogue.play(line, delay, delay + VOICE_START_MS[kind], kind, onStart);
  }
  stopVoice() { this.clearWaitingLine(); this.dialogue?.stop(); }
  cancelVoices() { this.clearWaitingLine(); this.voiceBytes.cancel(); this.dialogue?.cancel(); }
  private scene: AmbienceScene = 'none';
  getSettings(): AudioSettings { return { ...this.settings }; }
  setSettings(opts: Partial<AudioSettings>): void {
    for (const key of ['sfxEnabled', 'bgmEnabled', 'voiceEnabled', 'hapticsEnabled'] as const) if (typeof opts[key] === 'boolean') this.settings[key] = opts[key];
    for (const key of ['sfxVolume', 'bgmVolume', 'voiceVolume'] as const) if (typeof opts[key] === 'number' && Number.isFinite(opts[key])) this.settings[key] = Math.max(0, Math.min(1, opts[key]));
    if (!this.settings.voiceEnabled || !this.settings.voiceVolume) this.cancelVoices();
    this.updateGains();
  }
  isRunning(): boolean { return this.context?.state === 'running'; }
  private get audioConstructor() {
    return typeof window === 'undefined' ? undefined : window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
  }
  supportsAudio(): boolean { return typeof this.audioConstructor === 'function'; }
  supportsHaptics(): boolean {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
    // iOS / iPadOS WebKit 不向网页开放 Vibration API，此处诚实降级为视觉微震与低频音效。
    return !(/iPad|iPhone|iPod/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  }
  getDebugInfo(): { contextState: string; scene: AmbienceScene; intensity: BattleIntensity; supportsHaptics: boolean; muted: boolean; pendingResume: boolean } {
    return { contextState: this.context?.state ?? 'uninitialized', scene: this.scene, intensity: this.intensity,
      supportsHaptics: this.supportsHaptics(), muted: this.muted, pendingResume: this.pendingResume };
  }
  /** iOS 要求创建、静音采样启动和 resume 全部发生在同一次用户手势调用栈。 */
  unlockSync(fadeIn = false): void {
    if (this.disposed || typeof window === 'undefined' || typeof document === 'undefined' || document.hidden) return;
    // 页面重新可见时可能只收到用户手势，不能一直等窗口的 focus 事件。
    this.inactive = false;
    if (!this.muted && this.settings.voiceEnabled && this.settings.voiceVolume) void loadVoiceManifest();
    try {
      const ctx = this.context;
      if (ctx && (ctx.state === 'closed' || this.clockStalled(ctx))) {
        this.rememberTrackPosition();
        this.pauseAmbience();
        this.releaseContext(ctx);
      }
      const needsFade = fadeIn || this.pendingResume || this.context?.state !== 'running';
      if (!this.context) {
        const Audio = this.audioConstructor;
        if (!Audio) return;
        const ctx = this.context = new Audio();
        this.sfx = ctx.createGain(); this.bgm = ctx.createGain();
        this.sfx.gain.value = 0; this.bgm.gain.value = 0;
        this.masterGain = ctx.createGain(); this.masterGain.gain.value = AUDIO_LIMITS.master;
        this.compressor = ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -10; this.compressor.knee.value = 18; this.compressor.ratio.value = 8;
        this.compressor.attack.value = .003; this.compressor.release.value = .15;
        this.outputFilter = ctx.createBiquadFilter(); this.outputFilter.type = 'lowpass';
        this.outputFilter.frequency.value = 11000; this.outputFilter.Q.value = .5;
        this.sfx.connect(this.masterGain);
        this.dialogue = new VoicePlayer(ctx, this.masterGain, this.bgm, this.voiceBytes);
        this.masterGain.connect(this.compressor); this.compressor.connect(this.outputFilter); this.outputFilter.connect(ctx.destination);
        this.createSpace(ctx);
        this.white = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); this.pink = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        let smooth = 0;
        const w = this.white.getChannelData(0), p = this.pink.getChannelData(0);
        for (let i = 0; i < w.length; i++) { w[i] = Math.random() * 2 - 1; smooth = .97 * smooth + .03 * w[i]; p[i] = smooth * 4; }
        // 统一去除噪声直流分量并归一化，混音预算可按每个源峰值不超过1计算。
        for (const data of [w, p]) {
          const mean = data.reduce((sum, value) => sum + value, 0) / data.length;
          let peak = 1;
          for (let i = 0; i < data.length; i++) { data[i] -= mean; peak = Math.max(peak, Math.abs(data[i])); }
          for (let i = 0; i < data.length; i++) data[i] /= peak;
        }
        ctx.onstatechange = this.stateChange;
        if (!this.listening) {
          document.addEventListener('visibilitychange', this.visibility);
          window.addEventListener('pageshow', this.foreground); window.addEventListener('focus', this.foreground);
          window.addEventListener('blur', this.backgroundBlur); window.addEventListener('pagehide', this.pageHide);
          window.addEventListener('online', this.networkOnline);
          this.listening = true;
        }
        this.bgm.gain.value = 0;
      }
      if (needsFade) {
        this.clearUnlockSource();
        const silent = this.unlockSource = this.context.createBufferSource();
        silent.buffer = this.context.createBuffer(1, 1, this.context.sampleRate);
        silent.connect(this.context.destination); silent.start(0);
        // 单采样源自然结束后即可释放，避免每次手势都留在空间效果节点集合中。
        this.track(silent, []);
        const ctx = this.context;
        this.resumeTask = this.resumePlayback().then(() => {
          if (ctx.state !== 'running' && this.unlockSource === silent) this.clearUnlockSource();
        });
      }
    } catch (error) { console.warn('[iRogue audio unlock]', error); }
  }
  async unlock(fadeIn = false): Promise<void> { this.unlockSync(fadeIn); await this.resumeTask; }
  /** WebKit 返回 running 后时钟仍可能停住。仅在手势中检查，给正常的音频启动留出时间。 */
  private clockStalled(ctx: AudioContext): boolean {
    const sample = this.clockSample;
    const wall = performance.now();
    if (!sample || ctx.state !== 'running' || wall - sample.wall < 500) return false;
    // 快速连点共用起点，避免频繁手势掩盖停滞。一次缓冲更新也可能只前进几毫秒。
    const audio = ctx.currentTime;
    this.clockSample = { wall, audio };
    return audio - sample.audio < .05;
  }
  /** resume 必须同步发起；只有运行态确认后才淡入和启动调度。拒绝时保留下一次手势重试。 */
  private resumePlayback(): Promise<void> {
    const ctx = this.context;
    if (!ctx || this.disposed || this.inactive || ctx.state === 'closed') return Promise.resolve();
    this.pendingResume = true;
    if (ctx.state !== 'running') this.pauseAmbience();
    try {
      const task = ctx.resume();
      this.completeResume(ctx);
      return task.then(() => this.completeResume(ctx), () => {
        if (ctx === this.context && !this.disposed && ctx.state !== 'closed' && ctx.state !== 'running') this.pendingResume = true;
      });
    } catch {
      return Promise.resolve();
    }
  }
  private completeResume(ctx: AudioContext): void {
    if (this.context === ctx && !this.disposed && !this.inactive && ctx.state === 'running' && this.pendingResume) {
      this.clockSample = { wall: performance.now(), audio: ctx.currentTime };
      this.pendingResume = false;
      const waiting = this.waitingLine;
      this.clearWaitingLine();
      if (waiting) {
        // 首次手势触发人声时，先将人声送入 WebKit 解码队列首位，再淡入背景配乐，避免配乐和打击音效抢占首击解码。
        const silent = this.muted || this.inactive;
        this.dialogue?.setVolume(silent || !this.settings.voiceEnabled ? 0 : this.settings.voiceVolume);
        const remaining = waiting.delay - (performance.now() - waiting.started);
        const windowMs = remaining + VOICE_START_MS[waiting.kind];
        if (windowMs > 0) this.dialogue?.play(waiting.line, Math.max(0, remaining), windowMs, waiting.kind, waiting.onStart);
      }
      this.updateGains(true);
      if (canLoadAudio(ctx)) {
        const loadSamples = () => {
          if (this.context === ctx && !this.disposed && !this.inactive && canLoadAudio(ctx)) {
            for (const url of samples) void this.loadBuffer(ctx, url);
          }
        };
        clearTimeout(this.sampleWarmTimer);
        if (waiting) this.sampleWarmTimer = setTimeout(loadSamples, 250);
        else loadSamples();
      }
    }
  }
  private stateChange = (): void => {
    const ctx = this.context;
    if (!ctx || this.disposed) return;
    if (ctx.state === 'running') this.completeResume(ctx);
    else {
      this.dialogue?.setVolume(0);
      this.pendingResume = ctx.state !== 'closed'; this.pauseAmbience();
      if (ctx.state === 'closed') this.clearBuffers();
      if (!this.inactive && this.pendingResume) this.resumeTask = this.resumePlayback();
    }
  };
  /** 后台切换或页面失焦时以极短线性斜坡归零全部总线，避免 iOS CoreAudio 冻结前重放末帧发出「嘟」声。 */
  private silenceImmediate(duration = .015): void {
    const ctx = this.context; if (!ctx || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    for (const node of [this.masterGain, this.bgm, this.sfx]) {
      if (!node) continue;
      const param = node.gain;
      const current = Number.isFinite(param.value) ? param.value : 0;
      if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
      else { param.cancelScheduledValues(now); param.setValueAtTime(current, now); }
      param.linearRampToValueAtTime(0, now + duration);
    }
  }
  // 让浏览器管理 AudioContext 的挂起。主动 suspend 再 resume 在 WebKit 上可能只恢复状态，
  // 播放时钟仍然停住。后台直接停掉各声源，循环配乐按音频时钟记录进度。
  private background(duration: number): void {
    if (this.disposed || this.inactive) return;
    this.inactive = true;
    this.clearWaitingLine();
    this.pendingResume = true;
    this.dialogue?.setVolume(0);
    this.silenceImmediate(duration);
    this.rememberTrackPosition();
    this.stopAmbience();
    for (const source of this.voices.keys()) {
      if (!this.musicSources.has(source)) this.stop(source);
    }
  }
  private rememberTrackPosition(): void {
    const track = this.currentTrack;
    if (track && this.context) {
      this.pausedTrack = { url: track.url, offset: this.context.currentTime - track.startedAt };
    }
  }
  private networkOnline = (): void => {
    // 弱网或离线切回 4G/Wi-Fi 时主动中止挂起中的旧语音连接，避免后续点击继续复用旧的超时请求。
    this.dialogue?.abortPending();
    this.voiceBytes.cancel();
  };
  private backgroundBlur = (): void => this.background(.015);
  private pageHide = (): void => this.background(.01);
  private foreground = (): void => {
    if (this.disposed || document.hidden) return;
    this.inactive = false;
    if (this.pendingResume || this.context?.state !== 'running') this.resumeTask = this.resumePlayback();
  };
  private visibility = (): void => {
    if (document.hidden) this.background(.015);
    else this.foreground();
  };
  private updateGains(fadeIn = false): void {
    const ctx = this.context; if (!ctx) return;
    if (ctx.state !== 'running') { this.pauseAmbience(); return; }
    const silent = this.muted || this.inactive;
    if (this.masterGain) {
      const mg = this.masterGain.gain;
      mg.cancelScheduledValues(ctx.currentTime);
      if (silent) {
        mg.setValueAtTime(Number.isFinite(mg.value) ? mg.value : AUDIO_LIMITS.master, ctx.currentTime);
        mg.linearRampToValueAtTime(0, ctx.currentTime + .015);
      } else {
        mg.setValueAtTime(AUDIO_LIMITS.master, ctx.currentTime);
      }
    }
    this.dialogue?.setVolume(silent || !this.settings.voiceEnabled ? 0 : this.settings.voiceVolume);
    this.sfx?.gain.cancelScheduledValues(ctx.currentTime);
    this.sfx?.gain.setTargetAtTime(silent || !this.settings.sfxEnabled ? 0 : this.settings.sfxVolume * .48, ctx.currentTime, .025);
    const gain = this.bgm?.gain, target = silent || !this.settings.bgmEnabled ? 0 : this.settings.bgmVolume * .42;
    if (gain) {
      gain.cancelScheduledValues(ctx.currentTime);
      if (fadeIn && !silent) { gain.setValueAtTime(0, ctx.currentTime); gain.linearRampToValueAtTime(target, ctx.currentTime + .35); }
      else if (silent) { gain.setValueAtTime(Number.isFinite(gain.value) ? gain.value : 0, ctx.currentTime); gain.linearRampToValueAtTime(0, ctx.currentTime + .015); }
      else gain.setTargetAtTime(target, ctx.currentTime, .025);
    }
    if (this.muted || !this.settings.bgmEnabled || this.settings.bgmVolume === 0) this.stopAmbience();
    else if (this.inactive) this.pauseAmbience();
    else this.startAmbience();
  }
  setMuted(value: boolean): void { this.muted = value; if (value) this.cancelVoices(); this.updateGains(); }
  isMuted(): boolean { return this.muted; }
  setAmbience(scene: AmbienceScene): void {
    if (this.scene === scene || this.disposed) return;
    this.scene = scene;
    this.pauseAmbience();
    if (scene !== 'none') this.startAmbience();
    else if (this.currentTrack) {
      // React effect 清理和下一场景在同一轮内依次执行，等新场景确定再决定是否单独淡出。
      void Promise.resolve().then(() => { if (this.scene === 'none') this.fadeOutTrack(); });
    }
  }
  private releaseVoice(source: AudioScheduledSourceNode): void {
    const nodes = this.voices.get(source) ?? [];
    this.voices.delete(source); this.ambience.delete(source); this.musicSources.delete(source); this.voiceGains.delete(source);
    if (this.unlockSource === source) this.unlockSource = undefined;
    source.onended = null; source.disconnect(); for (const node of nodes) node.disconnect();
    // 循环源被系统意外结束后，不能继续把它当作正在播放的曲目。
    if (source === this.currentTrack?.source) {
      this.currentTrack = undefined;
      this.evictBgmCache();
      this.playRequestedTrack();
    } else if (source === this.fadingTrack?.source) {
      this.fadingTrack = undefined;
      this.evictBgmCache();
      this.playRequestedTrack();
    }
  }
  private clearUnlockSource(): void {
    const source = this.unlockSource; if (!source) return;
    try { source.stop(0); } catch { /* WebKit 可能已经回收单采样源。 */ }
    this.releaseVoice(source);
  }
  private track(source: AudioScheduledSourceNode, nodes: AudioNode[], ambient = false): void {
    this.voices.set(source, nodes); if (ambient) { this.ambience.add(source); this.musicSources.add(source); }
    source.onended = () => this.releaseVoice(source);
  }
  setBattleIntensity(level: BattleIntensity): void {
    if (this.intensity === level || this.disposed) return;
    this.intensity = level;
    if (this.scene === 'battle') this.startAmbience();
  }
  /** 绑定当前战斗遭遇与强度，使四位首领各自切入专属 32 小节主题与二阶段变奏。 */
  setBattleTheme(encounterId: string | undefined, level: BattleIntensity): void {
    if (this.disposed) return;
    const encounterChanged = this.battleEncounterId !== encounterId;
    this.battleEncounterId = encounterId;
    if (this.intensity !== level) {
      this.setBattleIntensity(level);
    } else if (encounterChanged && this.scene === 'battle') {
      this.startAmbience();
    }
  }
  /** 实时合成战斗附加张力层（高负载节奏层 + 低生命滞回心跳），不中断当前完整 BGM 播放。 */
  setBattleDynamics(update: BattleDynamicAudioState): void {
    if (this.disposed) return;
    if (update.highLoad !== undefined) this.dynamicHighLoad = update.highLoad;
    if (update.lowHpRatio !== undefined) {
      if (!this.dynamicLowHp && update.lowHpRatio <= 0.25) this.dynamicLowHp = true;
      else if (this.dynamicLowHp && update.lowHpRatio >= 0.35) this.dynamicLowHp = false;
    }
    if (update.fullLoadSting) this.play('loadDanger');
    this.syncDynamicLayer();
  }
  clearBattleDynamics(): void {
    this.dynamicHighLoad = false;
    this.dynamicLowHp = false;
    this.stopDynamicLayer();
  }
  private stopDynamicLayer(): void {
    clearInterval(this.dynamicTimer);
    this.dynamicTimer = undefined;
    this.dynamicIntervalMs = 0;
  }
  private syncDynamicLayer(restartPhase = false): void {
    const shouldRun =
      !this.disposed &&
      !this.inactive &&
      !this.muted &&
      this.scene === 'battle' &&
      this.settings.bgmEnabled &&
      this.settings.bgmVolume > 0 &&
      (this.dynamicHighLoad || this.dynamicLowHp) &&
      this.context?.state === 'running';
    if (!shouldRun) {
      this.stopDynamicLayer();
      return;
    }
    const activeScore = resolveScore('battle', this.intensity, this.battleEncounterId);
    // 录音 BGM 已按目标乐谱 BPM 固定录制（不叠合成兜底的 1.06 加速倍率），避免二阶段节拍漂移。
    const tension = this.currentTrack ? 1 : (this.intensity === 'boss_phase2' ? 1.06 : 1);
    const beatMs = Math.max(220, Math.round(60000 / (activeScore.bpm * tension)));
    if (!restartPhase && this.dynamicTimer !== undefined && this.dynamicIntervalMs === beatMs) return;
    this.stopDynamicLayer();
    this.dynamicIntervalMs = beatMs;
    this.dynamicBeat = 0;
    const tick = () => {
      const ctx = this.context;
      if (!ctx || ctx.state !== 'running' || this.disposed || this.inactive || this.muted || this.scene !== 'battle') {
        this.stopDynamicLayer();
        return;
      }
      const beat = this.dynamicBeat++;
      if (this.dynamicHighLoad && this.bgm && this.white && this.musicSources.size < AUDIO_LIMITS.musicVoices) {
        // 高负载轻节奏脉冲：柔和高频节拍，紧贴当前乐曲不遮蔽主旋律。
        const now = ctx.currentTime + 0.01;
        const src = ctx.createBufferSource();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        src.buffer = this.white;
        filter.type = 'bandpass';
        filter.frequency.value = beat % 2 === 0 ? 4400 : 3200;
        filter.Q.value = 1.6;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(beat % 2 === 0 ? 0.032 : 0.018, now + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
        src.connect(filter); filter.connect(gain); gain.connect(this.bgm);
        this.track(src, [filter, gain], true); this.voiceGains.set(src, gain);
        src.start(now); src.stop(now + 0.055);
      }
      if (this.dynamicLowHp && beat % 2 === 0 && this.bgm && this.musicSources.size < AUDIO_LIMITS.musicVoices) {
        // 低生命低频心跳：双脉冲 56Hz -> 42Hz，低电平保持警示感与混音通透。
        const now = ctx.currentTime + 0.01;
        for (const offset of [0, 0.14]) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(58, now + offset);
          osc.frequency.exponentialRampToValueAtTime(40, now + offset + 0.11);
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.linearRampToValueAtTime(offset === 0 ? 0.045 : 0.028, now + offset + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.12);
          osc.connect(gain); gain.connect(this.bgm);
          this.track(osc, [gain], true); this.voiceGains.set(osc, gain);
          osc.start(now + offset); osc.stop(now + offset + 0.13);
        }
      }
    };
    this.dynamicTimer = setInterval(tick, beatMs);
  }
  /** 共用同一 URL 的下载与解码。旧上下文的晚到结果不能重新写入缓存。 */
  private loadBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | undefined> {
    const cached = this.getCachedBuffer(url);
    if (cached) return Promise.resolve(cached);
    const loading = this.loads.get(url);
    if (loading) return loading;
    const task = this.decodeSample(ctx, url).finally(() => {
      if (this.loads.get(url) === task) this.loads.delete(url);
    });
    this.loads.set(url, task);
    return task;
  }
  private async decodeSample(ctx: AudioContext, url: string): Promise<AudioBuffer | undefined> {
    try {
      const data = await this.fetchRawAudio(url, samples.has(url) ? undefined : 'low');
      if (!data || (typeof data.byteLength === 'number' && data.byteLength === 0) || this.disposed || this.context !== ctx || (ctx.state as AudioContextState) === 'closed') return;
      if (this.isBgmDecodeDeferred(url)) {
        // 压缩字节已保存在 rawAudio，待淡出音轨回收后由 playRequestedTrack 触发解码。
        return;
      }
      if (!samples.has(url)) {
        this.evictIdleBgmBeforeDecode(url);
      }
      const buffer = await ctx.decodeAudioData(data);
      if (this.disposed || this.context !== ctx || ctx.state === 'closed' || !buffer) return;
      if (!samples.has(url) && this.isBgmDecodeDeferred(url, estimateAudioBufferBytes(buffer))) {
        // 极端竞态下若解码期间出现新的淡出双轨且总 PCM 超预算，不写入第三条以守住 48 MiB 硬预算。
        return;
      }
      this.storeDecodedBuffer(url, buffer);
      return buffer;
    } catch {
      // 离线和不支持 AAC 的浏览器使用合成音频，下一次进入场景可以重新加载。
      this.rawAudio.delete(url);
      return;
    }
  }
  private clearBuffers(): void {
    this.loads.clear(); this.buffers.clear(); this.bgmBuffers.clear(); this.bgmDecodedBytes = 0;
    this.currentTrack = this.fadingTrack = undefined;
  }
  /** 空间效果在主音量之前汇总，关闭BGM/切后台也会静音混响和反馈尾音。 */
  private createSpace(ctx: AudioContext): void {
    const input = this.musicInput = ctx.createGain(), highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass'; highpass.frequency.value = 32; input.connect(highpass); highpass.connect(this.bgm!);
    const reverb = ctx.createConvolver(), wet = ctx.createGain(), warm = ctx.createBiquadFilter();
    const impulse = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * 1.3), ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel); let smooth = 0, mean = 0;
      for (let i = 0; i < data.length; i++) {
        smooth = smooth * .55 + (Math.random() * 2 - 1) * .45;
        data[i] = smooth * Math.exp(-6 * i / data.length) * (1 - i / data.length); mean += data[i];
      }
      // 去除脉冲直流偏置；两声道独立噪声使空间自然展开。
      mean /= data.length; for (let i = 0; i < data.length; i++) data[i] -= mean;
    }
    reverb.buffer = impulse; warm.type = 'lowpass'; warm.frequency.value = 4200; wet.gain.value = .22;
    highpass.connect(reverb); reverb.connect(warm); warm.connect(wet); wet.connect(this.bgm!);
    const delays = [ctx.createDelay(1), ctx.createDelay(1)];
    const feedbacks = [ctx.createGain(), ctx.createGain()];
    const filters = [ctx.createBiquadFilter(), ctx.createBiquadFilter()];
    const pans = [ctx.createStereoPanner(), ctx.createStereoPanner()];
    for (let i = 0; i < 2; i++) {
      const send = ctx.createGain(); send.gain.value = .1;
      delays[i].delayTime.value = i === 0 ? .237 : .353; feedbacks[i].gain.value = .22;
      filters[i].type = 'lowpass'; filters[i].frequency.value = 2800; pans[i].pan.value = i === 0 ? -.65 : .65;
      highpass.connect(send); send.connect(delays[i]); delays[i].connect(filters[i]); filters[i].connect(pans[i]); pans[i].connect(this.bgm!);
      filters[i].connect(feedbacks[i]); feedbacks[i].connect(delays[1 - i]);
      this.spatialNodes.push(send, delays[i], feedbacks[i], filters[i], pans[i]);
    }
    this.spatialNodes.push(input, highpass, reverb, warm, wet);
  }
  private startAmbience(): void {
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running' || this.disposed || this.inactive || this.muted ||
      !this.settings.bgmEnabled || !this.settings.bgmVolume || this.scene === 'none') {
      this.stopDynamicLayer();
      return;
    }
    this.syncDynamicLayer();
    if (!canLoadAudio(ctx)) { this.startScore(); return; }
    const url = bgmUrl(this.scene, this.intensity, this.battleEncounterId)!;
    if (url === this.requestedBgm) return;
    const token = ++this.bgmToken;
    clearTimeout(this.fallbackTimer);
    this.requestedBgm = url;
    this.fallbackRequested = false;
    if (this.currentTrack?.url === url) return;
    if (this.getCachedBuffer(url)) { this.playRequestedTrack(); return; }

    // 首次弱网先由合成配乐接续；切场景时允许旧曲留到新曲可播，超时同样回退。
    const fallback = () => {
      if (token !== this.bgmToken) return;
      this.fallbackRequested = true;
      this.playRequestedTrack();
    };
    this.fallbackTimer = setTimeout(fallback, this.currentTrack ? 3000 : 500);
    if (this.isBgmDecodeDeferred(url)) {
      // 淡出中的旧轨尚未释放前仅预取压缩字节，待 releaseVoice 清理后再解码，杜绝三轨 PCM 同时驻留超 48 MiB。
      void this.prefetchAudio(url);
      return;
    }
    this.beginBgmLoad(ctx, url, token, fallback);
  }
  private beginBgmLoad(ctx: AudioContext, url: string, token: number, fallback: () => void): void {
    void this.loadBuffer(ctx, url).then(buffer => {
      if (token !== this.bgmToken || ctx !== this.context) return;
      if (buffer) {
        clearTimeout(this.fallbackTimer);
        this.playRequestedTrack();
      } else if (!this.isBgmDecodeDeferred(url)) {
        clearTimeout(this.fallbackTimer);
        fallback();
      }
    });
  }
  private playRequestedTrack(): void {
    const ctx = this.context, url = this.requestedBgm;
    if (!ctx || ctx.state !== 'running' || this.disposed || !url || url === this.currentTrack?.url) return;
    // 连续换曲时只留当前曲和一条淡出曲。旧源结束后再取最新目标，跳过已过期的场景。
    if (this.fadingTrack) return;
    const buffer = this.getCachedBuffer(url);
    if (!buffer) {
      if (this.fallbackRequested) {
        this.fadeOutTrack();
        this.startScore();
      } else if (!this.loads.has(url) && canLoadAudio(ctx)) {
        const token = this.bgmToken;
        this.beginBgmLoad(ctx, url, token, () => {
          if (token !== this.bgmToken) return;
          this.fallbackRequested = true;
          this.playRequestedTrack();
        });
      }
      return;
    }
    const now = ctx.currentTime;
    this.fadeOutTrack();
    if (this.musicTimer !== undefined) {
      this.ramp(this.musicInput!.gain, .0001, now, crossfadeSeconds);
      this.scoreFadeEnd = now + crossfadeSeconds + .05;
    }
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer; source.loop = true;
    // 同一首曲目续播时由配乐总线统一淡入，避免与换曲的交叉淡入叠加。
    const resume = this.pausedTrack?.url === url ? this.pausedTrack : undefined;
    if (!resume) {
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.linearRampToValueAtTime(1, now + crossfadeSeconds);
    }
    source.connect(gain); gain.connect(this.bgm!);
    this.track(source, [gain]);
    this.musicSources.add(source); this.voiceGains.set(source, gain);
    const offset = resume ? resume.offset % buffer.duration : 0;
    this.pausedTrack = undefined;
    this.currentTrack = { source, gain, url, startedAt: now - offset };
    source.start(now, offset);
    this.syncDynamicLayer(true);
  }
  private fadeOutTrack(): void {
    const track = this.currentTrack;
    if (!track) return;
    const now = this.context!.currentTime;
    this.currentTrack = undefined;
    this.fadingTrack = track;
    this.ramp(track.gain.gain, .0001, now, crossfadeSeconds);
    track.source.stop(now + crossfadeSeconds + .05);
  }
  /** 音频时钟提前100ms调度；卡顿后从当前时钟续播，后台不会积压补播。 */
  private startScore(): void {
    if (!this.context || this.context.state !== 'running' || !this.musicInput || this.scene === 'none' || this.inactive || this.muted || !this.settings.bgmEnabled || this.settings.bgmVolume === 0 || this.disposed) return;
    const scene = this.scene, ctx = this.context;
    const input = this.musicInput.gain;
    if (this.musicTimer !== undefined) {
      // 合成配乐在淡出途中可能再次被选中，例如二阶段曲目解码失败。沿用节拍并撤回淡出。
      if (this.scoreFadeEnd !== Infinity) {
        this.scoreFadeEnd = Infinity;
        this.ramp(input, 1, ctx.currentTime, crossfadeSeconds);
      }
      return;
    }
    input.cancelScheduledValues(ctx.currentTime);
    input.setValueAtTime(this.fadingTrack ? .0001 : 1, ctx.currentTime);
    if (this.fadingTrack) input.linearRampToValueAtTime(1, ctx.currentTime + crossfadeSeconds);
    this.nextStepTime = ctx.currentTime + .025;
    const schedule = () => {
      if (this.disposed || this.inactive || ctx.state !== 'running') { this.stopAmbience(); return; }
      if (ctx.currentTime >= this.scoreFadeEnd) { this.stopScore(); return; }
      if (this.nextStepTime < ctx.currentTime - .06) this.nextStepTime = ctx.currentTime + .03;
      let steps = 0;
      while (this.nextStepTime < ctx.currentTime + .1 && steps++ < 3) {
        const activeScore = resolveScore(scene, this.intensity, this.battleEncounterId);
        for (const note of musicStep(scene, this.noteIndex++, this.intensity, this.battleEncounterId)) this.musicNote(note, this.nextStepTime);
        const tension = scene === 'battle' && this.intensity === 'boss_phase2' ? 1.06 : 1;
        this.nextStepTime += 30 / activeScore.bpm / tension;
      }
      this.musicTimer = setTimeout(schedule, 25);
    };
    schedule();
  }
  private musicNote(note: MusicNote, time: number): void {
    const ctx = this.context!, now = time + (note.delay ?? 0), frequency = 440 * 2 ** ((note.midi - 69) / 12);
    const percussion = ['kick', 'rim', 'hat', 'snare'].includes(note.voice);
    const noise = note.voice === 'hat' || note.voice === 'snare';
    const count = note.voice === 'pad' || note.voice === 'lead' ? 2 : 1;
    for (let i = 0; i < count; i++) {
      if (this.musicSources.size >= AUDIO_LIMITS.musicVoices) return;
      const source = noise ? ctx.createBufferSource() : ctx.createOscillator();
      const filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
      gain.gain.value = .0001;
      if (!noise) {
        const osc = source as OscillatorNode;
        osc.type = note.voice === 'bass' || note.voice === 'pad' && i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(note.voice === 'kick' ? 125 : frequency, now);
        osc.detune.value = count === 2 ? (i === 0 ? -5 : 5) : 0;
        if (note.voice === 'kick') osc.frequency.exponentialRampToValueAtTime(44, now + note.duration);
        if (note.voice === 'rim') osc.frequency.exponentialRampToValueAtTime(420, now + note.duration);
      } else (source as AudioBufferSourceNode).buffer = this.white!;
      filter.type = noise ? 'bandpass' : 'lowpass'; filter.Q.value = note.voice === 'lead' ? 1.8 : .65;
      const cutoff = note.voice === 'pad' ? 650 : noise ? (note.voice === 'hat' ? 3200 : 1700) : note.voice === 'bass' ? 700 : 4200;
      filter.frequency.setValueAtTime(cutoff, now);
      if (note.voice === 'pad') {
        filter.frequency.exponentialRampToValueAtTime(1800, now + note.duration * .45);
        filter.frequency.exponentialRampToValueAtTime(500, now + note.duration);
      }
      const attack = note.voice === 'pad' ? .2 : percussion ? .004 : .012;
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.min(note.volume * (noise ? .28 : 1), AUDIO_LIMITS.musicPeak) / count, now + Math.min(attack, note.duration * .3));
      gain.gain.exponentialRampToValueAtTime(.0001, now + note.duration); gain.gain.setValueAtTime(0, now + note.duration + .01);
      pan.pan.value = Math.max(-1, Math.min(1, note.pan + (count === 2 ? (i === 0 ? -.16 : .16) : 0)));
      source.connect(filter); filter.connect(gain); gain.connect(pan); pan.connect(this.musicInput!);
      this.track(source, [filter, gain, pan], true); this.voiceGains.set(source, gain);
      source.start(now); source.stop(now + note.duration + .02);
    }
  }
  private ramp(gain: AudioParam, value: number, now: number, duration: number): void {
    if (typeof gain.cancelAndHoldAtTime === 'function') gain.cancelAndHoldAtTime(now);
    else {
      const level = gain.value;
      gain.cancelScheduledValues(now); gain.setValueAtTime(level, now);
    }
    gain.linearRampToValueAtTime(value, now + duration);
  }
  private stop(source: AudioScheduledSourceNode): void {
    const now = this.context?.currentTime ?? 0, gain = this.voiceGains.get(source)?.gain;
    // 保留 onended 清理路径，等包络结束后才断开；尚未发声的预约音符也一并取消。
    if (gain) this.ramp(gain, .0001, now, .035);
    try { source.stop(now + .045); }
    catch {
      // WebKit 回收或已结束的源可能拒绝 stop；继续释放其余声部。
      this.releaseVoice(source);
    }
  }
  private stopScore(): void {
    this.scoreFadeEnd = Infinity;
    clearTimeout(this.musicTimer); this.musicTimer = undefined; this.noteIndex = 0;
    for (const source of this.ambience) this.stop(source);
    this.ambience.clear();
  }
  /** 取消旧场景的下载回调与合成配乐调度，正常换曲时保留当前循环源用于交叉淡出。 */
  private pauseAmbience(): void {
    this.bgmToken++;
    this.requestedBgm = undefined;
    this.fallbackRequested = false;
    clearTimeout(this.fallbackTimer);
    this.stopDynamicLayer();
    this.stopScore();
  }
  private stopAmbience(): void {
    this.pauseAmbience();
    if (this.currentTrack) this.stop(this.currentTrack.source);
    if (this.fadingTrack) this.stop(this.fadingTrack.source);
    this.currentTrack = this.fadingTrack = undefined;
    this.evictBgmCache();
  }
  private tone(frequency: number, end: number, duration: number, volume: number, type: OscillatorType = 'sine', delay = 0): void {
    if (this.voices.size - this.musicSources.size >= AUDIO_LIMITS.sfxVoices) return;
    const ctx = this.context!, now = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), gain = ctx.createGain(), filter = ctx.createBiquadFilter();
    gain.gain.value = .0001;
    osc.type = type; osc.frequency.setValueAtTime(frequency, now); osc.frequency.exponentialRampToValueAtTime(Math.max(18, end), now + duration);
    filter.type = 'lowpass'; filter.frequency.value = type === 'sawtooth' ? 2400 : 6500;
    gain.gain.setValueAtTime(.0001, now); gain.gain.exponentialRampToValueAtTime(Math.max(.0002, Math.min(AUDIO_LIMITS.sfxPeak, volume * (type === 'sawtooth' ? .45 : 1))), now + .006); gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
    osc.connect(filter); filter.connect(gain); gain.connect(this.sfx!); this.track(osc, [filter, gain]); this.voiceGains.set(osc, gain); osc.start(now); osc.stop(now + duration + .01);
  }
  private noise(duration: number, from: number, to: number, volume: number, pink = false): void {
    if (this.voices.size - this.musicSources.size >= AUDIO_LIMITS.sfxVoices) return;
    const ctx = this.context!, now = ctx.currentTime, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    gain.gain.value = .0001;
    source.buffer = pink ? this.pink! : this.white!; filter.type = 'lowpass'; filter.frequency.setValueAtTime(from, now); filter.frequency.exponentialRampToValueAtTime(to, now + duration);
    gain.gain.setValueAtTime(.0001, now); gain.gain.linearRampToValueAtTime(Math.min(AUDIO_LIMITS.sfxPeak, volume * .5), now + .004); gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
    source.connect(filter); filter.connect(gain); gain.connect(this.sfx!); this.track(source, [filter, gain]); this.voiceGains.set(source, gain); source.start(now); source.stop(now + duration);
  }
  play(kind: SoundKind, params: SoundParams | number = {}): void {
    if (this.disposed || this.inactive) return;
    signalActivity();
    // 破盾触觉反馈独立于音效静音与音量，确保震动开启时无声模式仍具手感。
    if (kind === 'shieldBreak') this.haptic('break');
    if (this.muted || !this.settings.sfxEnabled || !this.settings.sfxVolume || this.context?.state !== 'running') return;
    if (this.voices.size - this.musicSources.size >= AUDIO_LIMITS.sfxVoices) return;
    // 群体冰冻会在同一帧派发多个命中事件，一次和弦即可覆盖全部目标。
    if (kind === 'freeze') {
      if (this.context.currentTime - this.lastFreeze < .12) return;
      this.lastFreeze = this.context.currentTime;
    }
    if (kind === 'shatter') {
      if (this.context.currentTime - this.lastShatter < .06) return;
      this.lastShatter = this.context.currentTime;
    }
    const p = typeof params === 'number' ? { pitchIndex: params } : params;
    const rate = kind === 'freeze' || kind === 'playSpell' || kind === 'playUnit' || kind === 'playHeavy'
      ? 2 ** (Math.min(5, Math.max(0, p.comboIndex ?? 0)) / 12) : 1;
    const url = sfxUrls[kind], sample = url && this.buffers.get(url);
    if (sample) {
      const source = this.context.createBufferSource(), gain = this.context.createGain();
      if (rate !== 1) source.playbackRate.value = rate;
      source.buffer = sample; gain.gain.value = AUDIO_LIMITS.sfxSampleGain;
      source.connect(gain); gain.connect(this.sfx!);
      this.track(source, [gain]); this.voiceGains.set(source, gain);
      source.start(this.context.currentTime);
      return;
    }
    if (kind === 'hover') { if (this.context.currentTime - this.lastHover < .045) return; this.lastHover = this.context.currentTime; }
    const chord = (notes: number[], duration = .32, stagger = .04, volume = .16) => notes.forEach((f, i) => this.tone(f, f * 1.002, duration, volume, 'sine', i * stagger));
    switch (kind) {
      case 'triad': {
        const f = [392, 494, 659][p.pitchIndex ?? 0] ?? 392;
        this.tone(f, f * 1.003, .19, .16);
        this.tone(f * 2, f * 2, .095, .07);
        break;
      }
      case 'fanfare': chord([196, 294, 392, 494, 784], .68, .055, .12); break;
      case 'shuffle': for (let i = 0; i < 3; i++) this.tone(1850, 320, .09, .07, 'triangle', i * .046); break;
      case 'rush': this.noise(.12, 3800, 260, .14); break;
      case 'taunt': this.tone(142, 64, .18, .22, 'triangle'); break;
      case 'lastWord': this.tone(360, 90, .19, .21); this.tone(90, 240, .14, .11, 'sine', .1); break;
      case 'endTurn': this.noise(.055, 3100, 560, .21); this.tone(460, 118, .11, .2, 'triangle', .04); break;
      case 'cardScrub': { const f = 1350 * 2 ** ((p.pitchIndex ?? 0) / 36); this.noise(.035, 7000, 2200, .08); this.tone(f, f * .8, .045, .12, 'triangle'); break; }
      case 'targetLock': chord([1760, 2640, 3520], .13, .012, .09); break;
      case 'toggle': this.noise(.018, 6500, 1200, .22); this.tone(1100, 450, .035, .16, 'triangle', .018); break;
      case 'slash': this.noise(.14, 11000, 800, .38); this.tone(1800, 220, .13, .18, 'sawtooth'); this.tone(2600, 620, .08, .08, 'triangle', .025); break;
      case 'draw': this.noise(.11, 3500, 700, .4, true); this.tone(1200, 1600, .08, .12, 'triangle', .04); break;
      case 'hover': { const f = 1250 * 2 ** (Math.min(8, Math.max(0, p.pitchIndex ?? 0)) / 36); this.tone(f, f * .72, .035, .16, 'triangle'); this.tone(f * 2.7, f * 2, .022, .04); break; }
      case 'playUnit': this.tone(330 * rate, 220 * rate, .12, .38); this.noise(.045, 2400, 600, .2); chord([220, 440], .22); break;
      case 'playHeavy': this.tone(196 * rate, 147 * rate, .16, .45); chord([294, 440, 659], .25, .012, .14); this.noise(.09, 3200, 500, .3, true); break;
      case 'playSpell': this.tone(170 * rate, 1900 * rate, .24, .23, 'sawtooth'); chord([880, 1320, 1760], .19, .045); break;
      case 'attack': this.noise(.12, 6500, 120, .5); this.tone(370, 65, .14, .4, 'triangle'); break;
      case 'hit': { const d = Math.max(0, Math.min(30, p.damage ?? 3)), pitch = 2 ** (Math.min(12, p.comboIndex ?? 0) / 36); this.tone((294 - d * 2) * pitch, 147, .09 + d * .002, .4); this.noise(.065, 2900 * pitch, 600, .3); break; }
      case 'armorGain': chord([392, 784, 1175], .2, .018, .18); this.noise(.075, 4400, 900, .24); this.tone(180, 130, .12, .23, 'triangle'); break;
      case 'shatter': chord([2349, 3136, 4186], .21, .012, .17); this.noise(.25, 12000, 1800, .4); this.tone(196, 98, .13, .25, 'triangle'); break;
      case 'shieldBreak': chord([2093, 2794, 3520], .22, .024); this.noise(.2, 9000, 2600, .35); break;
      case 'freeze': for (let i = 0; i < 6; i++) this.tone((2300 + i % 2 * 900) * rate, (1800 + i * 180) * rate, .09, .12, 'sine', i * .03); this.noise(.1, 9000, 3000, .17); break;
      case 'heal': chord([523, 587, 659, 784, 880], .4, .055); this.tone(1568, 1760, .45, .07, 'sine', .12); break;
      case 'heroHit': this.tone(262, 174, .14, .4); this.tone(523, 349, .09, .12); this.noise(.065, 2600, 600, .22); break;
      case 'turnChange': chord([440, 880], .14, .09, .25); this.noise(.035, 3000, 700, .1); break;
      case 'gadgetFan': this.noise(.65, 400, 4000, .25, true); this.tone(196, 392, .18, .09, 'triangle'); break;
      case 'gadgetSwitch': chord([660, 990], .09, .06); this.noise(.03, 4000, 800, .2); break;
      case 'gadgetScope': this.tone(220, 1760, .25, .16, 'triangle'); chord([880, 1320], .08); break;
      case 'gadgetZap': this.noise(.22, 10000, 300, .45); this.tone(90, 800, .18, .25, 'sawtooth'); break;
      case 'upgrade': chord([440, 1175, 2349], .65, .01); chord([523, 659, 784, 1046], .6, .09); this.noise(.06, 5500, 500, .3); break;
      case 'vsTransition': this.tone(440, 294, .18, .3); this.noise(.12, 4000, 800, .18, true); chord([311, 622], .15, .13); break;
      case 'chestOpen': chord([523, 784, 1046, 1318, 1568], .7, .06); this.noise(.25, 6000, 1800, .2, true); break;
      case 'victory': chord([523, 659, 784, 1046, 1318], .6, .09, .23); break;
      case 'defeat': chord([311, 261, 207, 155], .65, .13, .23); break;
      case 'uiClick': this.tone(1400, 700, .05, .17, 'triangle'); this.noise(.025, 3500, 700, .08); break;
      case 'cardPick': chord([880, 1108, 1320], .22, .045); break;
      case 'heroPower': chord([440, 659, 880], .22, .03, .16); this.noise(.06, 4800, 1200, .16); break;
      case 'comboChain': {
        const stepPitch = 2 ** (Math.min(7, Math.max(0, p.comboIndex ?? 3)) / 12);
        chord([587 * stepPitch, 880 * stepPitch, 1175 * stepPitch], .2, .022, .14);
        break;
      }
      case 'loadDanger': this.tone(240, 180, .14, .22, 'sawtooth'); this.tone(480, 360, .12, .12, 'triangle', .04); break;
      case 'loadRelease': chord([523, 784, 1046], .24, .025, .14); this.noise(.09, 5200, 1400, .14, true); break;
      case 'lethalFinish': this.tone(110, 48, .28, .28, 'triangle'); this.noise(.18, 7200, 380, .3); chord([523, 784, 1046, 1568], .46, .028, .15); break;
      case 'comebackTriumph': chord([392, 494, 587, 784, 988, 1175], .68, .045, .18); break;
      case 'reject': this.tone(392, 330, .065, .16); this.tone(349, 294, .065, .14, 'sine', .09); break;
    }
  }
  haptic(pattern: HapticPattern): void { this.testHaptic(pattern); }
  testHaptic(pattern: HapticPattern = 'heavy'): boolean {
    if (!this.settings.hapticsEnabled || this.disposed || !this.supportsHaptics()) return false;
    try { return navigator.vibrate({ light: 24, heavy: [48, 26, 36], break: [36, 28, 55], victory: [40, 35, 65, 35, 85] }[pattern]) === true; }
    catch { return false; }
  }
  destroy(): void {
    if (this.disposed) return; this.disposed = true;
    clearTimeout(this.sampleWarmTimer);
    this.cancelVoices();
    this.pauseAmbience(); this.clearBuffers();
    if (this.listening) {
      document.removeEventListener('visibilitychange', this.visibility);
      window.removeEventListener('pageshow', this.foreground); window.removeEventListener('focus', this.foreground);
      window.removeEventListener('blur', this.backgroundBlur); window.removeEventListener('pagehide', this.pageHide);
      window.removeEventListener('online', this.networkOnline);
    }
    this.pendingResume = false; this.clearUnlockSource();
    if (this.context) this.context.onstatechange = null;
    const ctx = this.context;
    for (const source of this.voices.keys()) this.stop(source);
    if (!ctx) return;
    // 正在运行的音符保留 60ms 释放时间。销毁之后不会再创建新上下文。
    if (ctx.state === 'running' && this.voices.size) setTimeout(() => this.releaseContext(ctx), 70);
    else this.releaseContext(ctx);
  }
  /** 关闭旧上下文再按手势重建，保留用户音量、当前场景和已解码的 AudioBuffer。 */
  private releaseContext(ctx: AudioContext): void {
    ctx.onstatechange = null;
    this.clearWaitingLine();
    this.dialogue?.dispose(); this.dialogue = undefined;
    this.context = undefined;
    this.clockSample = undefined;
    this.lastHover = this.lastFreeze = this.lastShatter = -Infinity;
    this.loads.clear();
    this.currentTrack = this.fadingTrack = undefined;
    for (const source of this.voices.keys()) this.releaseVoice(source);
    this.sfx?.disconnect(); this.bgm?.disconnect(); this.compressor?.disconnect();
    this.masterGain?.disconnect(); this.outputFilter?.disconnect();
    this.spatialNodes.forEach(node => node.disconnect()); this.spatialNodes = [];
    this.white = this.pink = undefined;
    if (ctx.state !== 'closed') void ctx.close().catch(() => {});
  }
}
export const sharedSound = new SoundEngine();
