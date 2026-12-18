import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIO_LIMITS, BGM_DECODE_BUDGET_BYTES, bgmUrl, DEFAULT_AUDIO_SETTINGS, SoundEngine, type SoundKind } from '../Sound';
import { BOSS_BGM_BY_ENCOUNTER, BOSS_SCORES, musicStep, SCORES, MUSIC_STEPS } from '../Music';
import * as dialogue from '../VoicePlayer';
class Param { value = 0; cancelAndHoldAtTime = vi.fn(); cancelScheduledValues = vi.fn(); linearRampToValueAtTime = vi.fn(); setTargetAtTime = vi.fn(); setValueAtTime = vi.fn(); exponentialRampToValueAtTime = vi.fn(); }
class Node {
  gain = new Param(); frequency = new Param(); threshold = new Param(); ratio = new Param(); knee = new Param(); attack = new Param(); release = new Param(); detune = new Param(); Q = new Param(); pan = new Param(); delayTime = new Param();
  constructor(readonly kind: string = '') {}
  connect = vi.fn(); disconnect = vi.fn(); start = vi.fn(); stop = vi.fn(); onended: (() => void) | null = null;
  type = ''; buffer: unknown; loop = false;
}
class Audio {
  static instances: Audio[] = [];
  state = 'suspended'; sampleRate = 1000; onstatechange: (() => void) | null = null;
  private origin = Date.now();
  private offset = 0;
  get currentTime() { return (Date.now() - this.origin) / 1000 + this.offset; }
  set currentTime(value: number) { this.offset = value - (Date.now() - this.origin) / 1000; } destination = new Node(); nodes: Node[] = [];
  constructor() { Audio.instances.push(this); }
  private node = (kind: string) => { const n = new Node(kind); this.nodes.push(n); return n; };
  createGain = () => this.node('gain'); createDynamicsCompressor = () => this.node('compressor'); createBiquadFilter = () => this.node('filter');
  createOscillator = () => this.node('osc'); createBufferSource = () => this.node('noise'); createConvolver = () => this.node('convolver');
  createDelay = () => this.node('delay'); createStereoPanner = () => this.node('pan');
  createBuffer = (channels: number, length: number) => {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, getChannelData: (channel: number) => data[channel] };
  };
  resume = vi.fn(async () => { this.state = 'running'; });
  suspend = vi.fn(async () => { this.state = 'suspended'; });
  close = vi.fn(async () => { this.state = 'closed'; });
}
let doc: EventTarget & { hidden: boolean }, sound: SoundEngine;
beforeEach(() => {
  vi.useFakeTimers(); Audio.instances = []; doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', doc); vi.stubGlobal('window', Object.assign(new EventTarget(), { AudioContext: Audio }));
  sound = new SoundEngine();
});
afterEach(() => { sound.destroy(); vi.runOnlyPendingTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe('分层音频、后台暂停与节点清理', () => {
  it.each(['interrupted', 'suspended', 'closed'])('调度时发现 %s 即停播，未收到状态事件也不继续排队', async state => {
    sound.setAmbience('battle'); await sound.unlock();
    const audio = Audio.instances[0], count = audio.nodes.length;
    audio.state = state; // 模拟状态通知晚于定时器的 WebKit。
    vi.advanceTimersByTime(1000);
    expect(audio.nodes).toHaveLength(count); expect(vi.getTimerCount()).toBe(0);
    if (state !== 'closed') {
      sound.unlockSync(); await Promise.resolve();
      expect(audio.state).toBe('running'); expect(vi.getTimerCount()).toBe(1);
    }
  });
  it('30 种音效均包含多个声部，滑牌音高随索引提升', async () => {
    await sound.unlock(); const audio = Audio.instances[0];
    const kinds: SoundKind[] = ['draw', 'hover', 'playUnit', 'playHeavy', 'playSpell', 'attack', 'hit', 'armorGain', 'shatter', 'shieldBreak', 'freeze', 'heal', 'heroHit', 'turnChange', 'gadgetFan', 'gadgetSwitch', 'gadgetScope', 'gadgetZap', 'upgrade', 'vsTransition', 'chestOpen', 'victory', 'defeat', 'uiClick', 'cardPick', 'reject', 'cardScrub', 'targetLock', 'toggle', 'slash'];
    for (const kind of kinds) {
      const before = audio.nodes.length; audio.currentTime += 1;
      sound.play(kind, { damage: 9, comboIndex: 3, pitchIndex: 4 });
      const nodes = audio.nodes.slice(before), voices = nodes.filter(n => n.start.mock.calls.length);
      expect(voices.length, kind).toBeGreaterThanOrEqual(2);
      // 模拟自然结束，让下一种音效不受声部上限影响。
      voices.forEach(n => n.onended?.());
    }
    sound.play('hover', 0); const first = audio.nodes.filter(n => n.frequency.setValueAtTime.mock.calls.length).at(-2)!;
    audio.currentTime++; sound.play('hover', 7); const last = audio.nodes.filter(n => n.frequency.setValueAtTime.mock.calls.length).at(-2)!;
    expect(last.frequency.setValueAtTime.mock.calls[0][0]).toBeGreaterThan(first.frequency.setValueAtTime.mock.calls[0][0]);
  });
  it('立体声1.3秒混响和双延迟在主音量之前汇总，反馈衰减且全部节点可释放', async () => {
    await sound.unlock(); const audio = Audio.instances[0];
    const convolver = audio.nodes.find(n => n.kind === 'convolver')!;
    const impulse = convolver.buffer as { numberOfChannels: number; length: number; getChannelData: (i: number) => Float32Array };
    expect(impulse.numberOfChannels).toBe(2); expect(impulse.length / audio.sampleRate).toBe(1.3);
    expect(impulse.getChannelData(0)).not.toEqual(impulse.getChannelData(1));
    for (let i = 0; i < 2; i++) {
      const samples = impulse.getChannelData(i);
      expect(Math.abs(samples.reduce((a, b) => a + b, 0) / samples.length)).toBeLessThan(.00001);
      expect(samples.slice(-100).reduce((a, b) => a + b * b, 0)).toBeLessThan(samples.slice(0, 100).reduce((a, b) => a + b * b, 0));
    }
    const delays = audio.nodes.filter(n => n.kind === 'delay'); expect(delays.map(n => n.delayTime.value)).toEqual([.237, .353]);
    const feedbacks = audio.nodes.filter(n => n.gain.value === .22 && n.connect.mock.calls.some(([dest]) => delays.includes(dest)));
    expect(feedbacks).toHaveLength(2);
    sound.destroy(); vi.advanceTimersByTime(70); expect(audio.nodes.every(n => n.disconnect.mock.calls.length)).toBe(true);
  });
  it('有限包络逐拍调度；场景切换、静音、零音量、后台和销毁均清理调度', async () => {
    sound.setAmbience('home'); await sound.unlock(); const audio = Audio.instances[0];
    const sources = () => audio.nodes.filter(n => n.start.mock.calls.length);
    expect(sources().length).toBeGreaterThan(6);
    const before = sources().length; vi.advanceTimersByTime(400); expect(sources().length).toBeGreaterThan(before);
    const homeSources = sources().filter(n => n.kind === 'osc' || n.kind === 'noise' && !!n.stop.mock.calls.length); const switchTime = audio.currentTime; sound.setAmbience('battle');
    expect(homeSources.every(n => n.stop.mock.calls.at(-1)?.[0] === switchTime + .045)).toBe(true);
    const count = sources().length; sound.setAmbience('battle'); expect(sources()).toHaveLength(count);
    sound.setMuted(true); expect(vi.getTimerCount()).toBe(0); vi.advanceTimersByTime(5000); expect(sources()).toHaveLength(count);
    sound.setMuted(false); expect(vi.getTimerCount()).toBe(1);
    sound.setSettings({ bgmVolume: 0 }); expect(vi.getTimerCount()).toBe(0);
    sound.setSettings({ bgmVolume: .35, bgmEnabled: false }); expect(vi.getTimerCount()).toBe(0);
    sound.setSettings({ bgmEnabled: true }); expect(vi.getTimerCount()).toBe(1);
    doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); expect(audio.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(70); expect(audio.suspend).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
    const nodeCount = audio.nodes.length; sound.play('hit'); vi.advanceTimersByTime(60000); expect(audio.nodes).toHaveLength(nodeCount);
    doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange')); expect(audio.resume).toHaveBeenCalledTimes(2); expect(vi.getTimerCount()).toBe(1);
    sound.destroy(); vi.advanceTimersByTime(70); expect(vi.getTimerCount()).toBe(0); expect(audio.close).toHaveBeenCalledOnce();
    expect(audio.nodes.every(n => n.disconnect.mock.calls.length > 0)).toBe(true);
    doc.dispatchEvent(new Event('visibilitychange')); expect(audio.resume).toHaveBeenCalledTimes(2); sound.destroy(); expect(audio.close).toHaveBeenCalledOnce();
  });
  it.each(['home', 'map', 'battle', 'event', 'camp'] as const)('%s 32小节A/B/Bridge/Climax独立编曲与五声部包络均有有限停止时间', async scene => {
    const score = SCORES[scene], notes = Array.from({ length: MUSIC_STEPS }, (_, i) => musicStep(scene, i, 'normal')).flat();
    expect(MUSIC_STEPS / 8).toBe(32);
    expect(MUSIC_STEPS * 30 / score.bpm).toBeGreaterThanOrEqual(44);
    expect(MUSIC_STEPS * 30 / score.bpm).toBeLessThanOrEqual(scene === 'battle' ? 60 : 125);
    expect(musicStep(scene, MUSIC_STEPS, 'normal')).toEqual(musicStep(scene, 0, 'normal'));
    expect(new Set([0, 64, 128, 192].map(i => JSON.stringify(Array.from({ length: 64 }, (_, j) => musicStep(scene, i + j, 'normal'))))).size).toBe(4);
    expect(score.melody).toHaveLength(MUSIC_STEPS); expect(score.melody.slice(0, 16)).not.toEqual(score.melody.slice(16));
    expect(new Set(notes.map(n => n.voice))).toEqual(new Set(scene === 'map' || scene === 'battle' ? ['pad', 'bass', 'arp', 'lead', 'kick', 'rim', 'hat'] : ['pad', 'bass', 'arp', 'lead']));
    for (const i of [0, 8, 16, 24]) expect(musicStep(scene, i, 'normal').filter(n => n.voice === 'pad')).toHaveLength(3);
    sound.setAmbience(scene); await sound.unlock(); const audio = Audio.instances[0];
    vi.advanceTimersByTime(MUSIC_STEPS * 30000 / score.bpm);
    const sources = audio.nodes.filter(n => n.start.mock.calls.length && n.stop.mock.calls.length);
    for (const voice of sources) {
      const start = voice.start.mock.calls[0][0] as number, stop = voice.stop.mock.calls[0][0] as number;
      expect(stop).toBeGreaterThan(start); expect(stop - start).toBeLessThan(4);
    }
    const envelopes = audio.nodes.filter(n => n.gain.exponentialRampToValueAtTime.mock.calls.length);
    expect(envelopes.every(n => n.gain.setValueAtTime.mock.calls.at(-1)?.[0] === 0)).toBe(true);
    expect(audio.nodes.filter(n => n.kind === 'pan').some(n => n.pan.value < 0)).toBe(true);
    sound.setAmbience('none'); expect(vi.getTimerCount()).toBe(0);
  });
  it('四位首领在 Music.ts 回退编曲中拥有独立 32 小节主题动机与合理时长（45-60秒）', () => {
    const bossKeys = Object.keys(BOSS_SCORES) as (keyof typeof BOSS_SCORES)[];
    expect(bossKeys.sort()).toEqual(['chaos', 'deadlock', 'partition', 'spike']);
    const fingerprints = new Set<string>();
    for (const [encounterId, key] of Object.entries(BOSS_BGM_BY_ENCOUNTER)) {
      const score = BOSS_SCORES[key];
      const durSec = (MUSIC_STEPS * 30) / score.bpm;
      expect(durSec, encounterId).toBeGreaterThanOrEqual(45);
      expect(durSec, encounterId).toBeLessThanOrEqual(60);
      expect(score.melody).toHaveLength(MUSIC_STEPS);
      const p1 = JSON.stringify(Array.from({ length: 32 }, (_, s) => musicStep('battle', s, 'boss', encounterId)));
      const p2 = JSON.stringify(Array.from({ length: 32 }, (_, s) => musicStep('battle', s, 'boss_phase2', encounterId)));
      expect(p1).not.toBe(p2);
      fingerprints.add(p1);
    }
    expect(fingerprints.size).toBe(4);
  });
  it('Boss加速并加底鼓，二阶段双击军鼓与高八度旋律自动叠加；舒缓场景保持无鼓', async () => {
    const normal = musicStep('battle', 2, 'normal'), boss = musicStep('battle', 6, 'boss'), phase = musicStep('battle', 2, 'boss_phase2');
    expect(boss.some(n => n.voice === 'kick')).toBe(true);
    expect(phase.filter(n => n.voice === 'snare')).toHaveLength(2);
    const leads = musicStep('battle', 0, 'boss_phase2').filter(n => n.voice === 'lead'); expect(leads[1].midi - leads[0].midi).toBe(12);
    expect(normal.some(n => n.voice === 'snare')).toBe(false);
    for (const scene of ['event', 'camp', 'home'] as const) expect(musicStep(scene, 2, 'boss_phase2').some(n => ['snare', 'kick', 'hat', 'rim'].includes(n.voice))).toBe(false);
    sound.setBattleIntensity('boss_phase2'); sound.setAmbience('battle'); await sound.unlock();
    vi.advanceTimersByTime(450); expect(Audio.instances[0].nodes.some(n => n.kind === 'noise' && n.start.mock.calls.length)).toBe(true);
  });
  it('设置独立控制两条音量总线，拒绝非有限音量并限制范围', async () => {
    expect(sound.getSettings()).toEqual(DEFAULT_AUDIO_SETTINGS); await sound.unlock(); const audio = Audio.instances[0];
    sound.setSettings({ sfxVolume: 2, bgmVolume: -1 }); expect(sound.getSettings()).toMatchObject({ sfxVolume: 1, bgmVolume: 0 });
    sound.setSettings({ sfxVolume: NaN, sfxEnabled: false }); sound.play('playHeavy');
    expect(audio.nodes.some(n => n.kind === 'osc' && n.start.mock.calls.length)).toBe(false);
    sound.setSettings({ sfxEnabled: true }); sound.play('playHeavy'); expect(audio.nodes.some(n => n.start.mock.calls.length)).toBe(true);
  });
  it('震动遵守设置并静默处理缺少 API 和设备拒绝', () => {
    const vibrate = vi.fn(); vi.stubGlobal('navigator', { vibrate });
    for (const pattern of ['light', 'heavy', 'break', 'victory'] as const) sound.haptic(pattern);
    expect(vibrate.mock.calls.map(c => c[0])).toEqual([24, [48, 26, 36], [36, 28, 55], [40, 35, 65, 35, 85]]);
    sound.setSettings({ hapticsEnabled: false }); sound.haptic('light'); expect(vibrate).toHaveBeenCalledTimes(4);
    sound.setSettings({ hapticsEnabled: true }); vibrate.mockImplementation(() => { throw new Error('denied'); });
    expect(() => sound.haptic('heavy')).not.toThrow(); vi.stubGlobal('navigator', {}); expect(() => sound.haptic('light')).not.toThrow();
  });
});

it('运行态与调试信息反映恢复、静音和销毁；解锁以350ms淡入BGM', async () => {
  expect(sound.isRunning()).toBe(false); expect(sound.getDebugInfo().contextState).toBe('uninitialized');
  sound.setAmbience('battle'); sound.setBattleIntensity('boss_phase2'); await sound.unlock();
  const audio = Audio.instances[0], bgm = audio.nodes[1].gain;
  expect(sound.isRunning()).toBe(true); expect(sound.getDebugInfo()).toMatchObject({ contextState: 'running', scene: 'battle', intensity: 'boss_phase2', muted: false });
  expect(bgm.setValueAtTime).toHaveBeenLastCalledWith(0, 0); expect(bgm.linearRampToValueAtTime).toHaveBeenLastCalledWith(DEFAULT_AUDIO_SETTINGS.bgmVolume * .42, .35);
  const fades = bgm.linearRampToValueAtTime.mock.calls.length; await sound.unlock(); expect(bgm.linearRampToValueAtTime).toHaveBeenCalledTimes(fades);
  audio.state = 'suspended'; audio.currentTime = 2; await sound.unlock(); expect(bgm.linearRampToValueAtTime).toHaveBeenLastCalledWith(DEFAULT_AUDIO_SETTINGS.bgmVolume * .42, 2.35);
  sound.setMuted(true); expect(sound.getDebugInfo().muted).toBe(true); sound.destroy(); vi.advanceTimersByTime(70); expect(sound.isRunning()).toBe(false);
});
it('触觉检测排除全部 iOS 与桌面 UA 的 iPad，Android 执行真实波形并返回设备结果', () => {
  const vibrate = vi.fn(() => true);
  for (const device of [
    { userAgent: 'iPhone AppleWebKit', maxTouchPoints: 5 },
    { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', maxTouchPoints: 5 },
    { userAgent: 'Macintosh AppleWebKit', maxTouchPoints: 5 },
  ]) {
    vi.stubGlobal('navigator', { ...device, vibrate }); expect(sound.supportsHaptics()).toBe(false); expect(sound.testHaptic()).toBe(false);
  }
  expect(vibrate).not.toHaveBeenCalled(); vi.stubGlobal('navigator', { userAgent: 'Android Chrome', maxTouchPoints: 5, vibrate });
  expect(sound.supportsHaptics()).toBe(true); expect(sound.getDebugInfo().supportsHaptics).toBe(true); expect(sound.testHaptic()).toBe(true);
  expect(vibrate).toHaveBeenLastCalledWith([48, 26, 36]); vibrate.mockReturnValue(false); expect(sound.testHaptic('light')).toBe(false);
});
  it('70ms内快速切回前台也恢复配乐，并重新平滑淡入', async () => {
    sound.setAmbience('battle'); await sound.unlock(); const audio = Audio.instances[0], bgm = audio.nodes[1].gain;
    doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); vi.advanceTimersByTime(30);
    doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange'));
    expect(audio.suspend).not.toHaveBeenCalled(); expect(bgm.linearRampToValueAtTime).toHaveBeenLastCalledWith(DEFAULT_AUDIO_SETTINGS.bgmVolume * .42, .38);
    vi.advanceTimersByTime(100); expect(audio.state).toBe('running'); expect(vi.getTimerCount()).toBe(1);
  });
  it('切后台 blur / pagehide 在 15ms 内线性归零主总线，避免 iOS 断音前残留缓冲嘟声', async () => {
    sound.setAmbience('home'); await sound.unlock();
    const audio = Audio.instances[0], bgm = audio.nodes[1].gain, master = audio.nodes[2].gain;
    window.dispatchEvent(new Event('blur'));
    expect(master.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, audio.currentTime + .015);
    expect(bgm.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, audio.currentTime + .015);
    window.dispatchEvent(new Event('focus'));
    expect(master.setValueAtTime).toHaveBeenLastCalledWith(AUDIO_LIMITS.master, audio.currentTime);
    window.dispatchEvent(new Event('pagehide'));
    expect(master.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, audio.currentTime + .01);
    vi.advanceTimersByTime(15);
    expect(audio.suspend).not.toHaveBeenCalled();
  });


describe('同步解锁、时钟恢复、平滑停音与混音余量', () => {
  it('同一调用栈创建上下文、启动单采样静音并立即 resume', () => {
    sound.unlockSync(true);
    const audio = Audio.instances[0];
    expect(audio).toBeDefined(); expect(audio.resume).toHaveBeenCalledOnce();
    const silent = audio.nodes.find(n => n.kind === 'noise' && (n.buffer as { length?: number })?.length === 1)!;
    expect(silent.start).toHaveBeenCalledWith(0); expect(silent.connect).toHaveBeenCalledWith(audio.destination);
    expect(silent.start.mock.invocationCallOrder[0]).toBeLessThan(audio.resume.mock.invocationCallOrder[0]);
    expect(audio.nodes[1].gain.linearRampToValueAtTime).toHaveBeenCalledWith(.26 * .42, .35);
  });
  it('主线程时钟跳跃五秒后重锚，单次最多调度三步', () => {
    sound.setAmbience('battle'); sound.unlockSync();
    const audio = Audio.instances[0];
    const note = vi.spyOn(sound as unknown as { musicNote: (note: unknown, time: number) => void }, 'musicNote');
    audio.currentTime += 5; vi.advanceTimersByTime(25);
    const times = [...new Set(note.mock.calls.map(c => c[1]))];
    expect(times.length).toBeGreaterThan(0); expect(times.length).toBeLessThanOrEqual(3);
    expect(Math.min(...times)).toBeCloseTo(audio.currentTime + .03);
  });
  it('场景切换与单个音效停止先 ramp，45ms 后停源，onended 才断开', () => {
    sound.setAmbience('home'); sound.unlockSync(); const audio = Audio.instances[0];
    const source = audio.nodes.find(n => n.kind === 'osc')!;
    const nodes = audio.nodes.slice(audio.nodes.indexOf(source) + 1), gain = nodes.find(n => n.kind === 'gain')!;
    sound.setAmbience('none');
    expect(gain.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(.0001, .035);
    expect(source.stop).toHaveBeenLastCalledWith(.045);
    expect(gain.gain.linearRampToValueAtTime.mock.invocationCallOrder.at(-1)).toBeLessThan(source.stop.mock.invocationCallOrder.at(-1)!);
    expect(source.disconnect).not.toHaveBeenCalled(); source.onended?.(); expect(source.disconnect).toHaveBeenCalled();
    sound.play('hit'); const sfx = audio.nodes.filter(n => n.kind === 'osc').at(-1)!;
    const stop = sound as unknown as { stop: (source: unknown) => void }; stop.stop(sfx);
    expect(sfx.stop).toHaveBeenLastCalledWith(.045); expect(sfx.disconnect).not.toHaveBeenCalled();
  });
  it('默认音量、主总线余量、压缩器和低通形成完整输出链，保守叠加峰值小于0.92', () => {
    sound.unlockSync(); const audio = Audio.instances[0];
    expect(DEFAULT_AUDIO_SETTINGS.sfxVolume).toBeLessThanOrEqual(.6); expect(DEFAULT_AUDIO_SETTINGS.bgmVolume).toBeLessThanOrEqual(.3);
    const master = audio.nodes.find(n => n.kind === 'gain' && n.gain.value === .5)!;
    const compressor = audio.nodes.find(n => n.kind === 'compressor')!;
    const lowpass = audio.nodes.find(n => n.kind === 'filter' && n.frequency.value === 11000)!;
    expect(audio.nodes[0].connect).toHaveBeenCalledWith(master);
    const duck = audio.nodes[1].connect.mock.calls[0][0] as Node;
    expect(duck).not.toBe(master);
    expect(duck.connect).toHaveBeenCalledWith(master);
    expect(audio.nodes.filter(node => node.connect.mock.calls.some(args => args[0] === master))).toHaveLength(3);
    expect(master.connect).toHaveBeenCalledWith(compressor); expect(compressor.connect).toHaveBeenCalledWith(lowpass); expect(lowpass.connect).toHaveBeenCalledWith(audio.destination);
    expect([compressor.threshold.value, compressor.knee.value, compressor.ratio.value, compressor.attack.value, compressor.release.value]).toEqual([-10,18,8,.003,.15]);
    // 所有声部相位一致的上界；额外按2倍滤波增益和完整混响/反馈尾音估算，不依赖压缩器压限。
    const peak = AUDIO_LIMITS.master * (DEFAULT_AUDIO_SETTINGS.voiceVolume * .35 + AUDIO_LIMITS.sfxVoices * AUDIO_LIMITS.sfxPeak * .55 * .48 +
      AUDIO_LIMITS.musicVoices * AUDIO_LIMITS.musicPeak * .26 * .42 * 10 ** (-4 / 20) * 2 * (1 + .22 + .2 / (1 - .22)));
    expect(peak).toBeLessThan(.92);
    for (let i = 0; i < 20; i++) sound.play('playHeavy');
    expect(audio.nodes.filter(n => n.kind === 'osc' || n.kind === 'noise' && n.stop.mock.calls.length).length).toBeLessThanOrEqual(AUDIO_LIMITS.sfxVoices);
  });
});

it('future music and delayed effect envelopes start at silence before any cancellation', () => {
  sound.setAmbience('home'); sound.unlockSync(); const audio = Audio.instances[0];
  const scheduled = audio.nodes.filter(n => n.kind === 'gain' && n.gain.exponentialRampToValueAtTime.mock.calls.length);
  expect(scheduled.length).toBeGreaterThan(0);
  expect(scheduled.every(n => n.gain.value === .0001)).toBe(true);
  for (const gain of scheduled) for (const [value] of gain.gain.exponentialRampToValueAtTime.mock.calls) expect(value).toBeLessThanOrEqual(AUDIO_LIMITS.musicPeak);
  sound.setAmbience('none'); sound.play('victory');
  const future = audio.nodes.filter(n => n.kind === 'osc' && n.start.mock.calls[0]?.[0] > audio.currentTime);
  expect(future.length).toBeGreaterThan(0);
  const stop = sound as unknown as { stop: (source: unknown) => void };
  for (const source of future) stop.stop(source);
  expect(future.every(n => n.stop.mock.calls.at(-1)?.[0] === audio.currentTime + .045)).toBe(true);
});

it('noise buffers remove DC and remain within the unit peak used by the mixing budget', () => {
  let sample = 0; vi.spyOn(Math, 'random').mockImplementation(() => sample++ % 1000 < 500 ? 1 : 0);
  sound.unlockSync(); sound.play('draw'); sound.play('slash');
  const buffers = Audio.instances[0].nodes.filter(n => n.kind === 'noise').map(n => n.buffer as { length: number; getChannelData: (i: number) => Float32Array });
  expect(buffers.filter(b => b.length > 1)).toHaveLength(2);
  for (const buffer of buffers) {
    const data = buffer.getChannelData(0);
    expect(Math.max(...data.map(Math.abs))).toBeLessThanOrEqual(1);
    expect(Math.abs(data.reduce((a,b) => a+b,0)/data.length)).toBeLessThan(.00001);
  }
});


describe('WebKit interrupted 恢复与噪声瞬态', () => {
  it.each(['visibilitychange', 'pageshow', 'focus'])('%s 恢复被拒后，下一次手势淡入并恢复配乐', async trigger => {
    sound.setAmbience('battle'); await sound.unlock(); const audio = Audio.instances[0], gain = audio.nodes[1].gain;
    doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); vi.advanceTimersByTime(70);
    audio.state = 'interrupted'; audio.resume.mockRejectedValueOnce(new Error('gesture required'));
    const fades = gain.linearRampToValueAtTime.mock.calls.length;
    doc.hidden = false;
    (trigger === 'visibilitychange' ? doc : window).dispatchEvent(new Event(trigger));
    await Promise.resolve();
    expect(sound.getDebugInfo()).toMatchObject({ contextState: 'interrupted', pendingResume: true });
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledTimes(fades);
    expect(vi.getTimerCount()).toBe(0);
    sound.unlockSync();
    expect(sound.getDebugInfo()).toMatchObject({ contextState: 'running', pendingResume: false });
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(DEFAULT_AUDIO_SETTINGS.bgmVolume * .42, audio.currentTime + .35);
    expect(vi.getTimerCount()).toBe(1); expect(Audio.instances).toHaveLength(1);
    const count = audio.nodes.length; vi.advanceTimersByTime(450); expect(audio.nodes.length).toBeGreaterThan(count);
  });
  it.each(['blur', 'pagehide'])('%s 后遗漏回前台事件，可见页面第一次手势恢复两条总线', async event => {
    sound.setAmbience('battle'); await sound.unlock();
    const audio = Audio.instances[0];
    window.dispatchEvent(new Event(event));
    doc.hidden = true;
    sound.unlockSync();
    expect(sound.getDebugInfo().pendingResume).toBe(true);
    const count = audio.nodes.length;
    sound.play('attack');
    expect(audio.nodes).toHaveLength(count);
    doc.hidden = false;
    sound.unlockSync();
    expect(sound.getDebugInfo().pendingResume).toBe(false);
    expect(audio.nodes[2].gain.setValueAtTime).toHaveBeenLastCalledWith(AUDIO_LIMITS.master, audio.currentTime);
    expect(audio.nodes[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(.55 * .48, audio.currentTime, .025);
    expect(audio.nodes[1].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(.26 * .42, audio.currentTime + .35);
    for (const kind of ['uiClick', 'playUnit', 'attack'] as const) {
      const before = audio.nodes.length;
      sound.play(kind);
      expect(audio.nodes.length).toBeGreaterThan(before);
    }
  });

  it('重复切换前后台后保留静音，取消静音后仍尊重独立音效开关', async () => {
    sound.setSettings({ sfxEnabled: false, bgmVolume: .4 });
    sound.setAmbience('battle'); await sound.unlock(); sound.setMuted(true);
    const audio = Audio.instances[0];
    for (let round = 0; round < 3; round++) {
      window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('pageshow')); window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(600); sound.unlockSync();
    }
    expect(Audio.instances).toHaveLength(1);
    expect(sound.isMuted()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    sound.setMuted(false);
    expect(audio.nodes[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(0, audio.currentTime, .025);
    expect(audio.nodes[1].gain.setTargetAtTime).toHaveBeenLastCalledWith(.4 * .42, audio.currentTime, .025);
  });

  it('WebKit 显示 running 但时钟停滞时，在手势中关闭旧上下文并恢复当前场景', async () => {
    sound.setAmbience('battle'); sound.setBattleIntensity('boss'); await sound.unlock();
    const audio = Audio.instances[0];
    window.dispatchEvent(new Event('pagehide')); window.dispatchEvent(new Event('pageshow'));
    vi.spyOn(audio, 'currentTime', 'get').mockReturnValue(.06);
    vi.advanceTimersByTime(600); sound.unlockSync();
    sound.play('hover');
    expect(Audio.instances).toHaveLength(1);
    for (let i = 0; i < 6; i++) { vi.advanceTimersByTime(100); sound.unlockSync(); }
    expect(Audio.instances).toHaveLength(2);
    expect(audio.close).toHaveBeenCalledOnce();
    expect(audio.onstatechange).toBeNull();
    const replacement = Audio.instances[1];
    expect(replacement.resume).toHaveBeenCalledOnce();
    const before = replacement.nodes.length;
    sound.play('hover');
    expect(replacement.nodes.length).toBeGreaterThan(before);
    expect(sound.getDebugInfo()).toMatchObject({ contextState: 'running', scene: 'battle', intensity: 'boss', pendingResume: false });
    expect(vi.getTimerCount()).toBe(1);
  });

  it('resume 完成但状态仍中断时等待，statechange 确认 running 才启动淡入', async () => {
    sound.setAmbience('home'); await sound.unlock(); const audio = Audio.instances[0], gain = audio.nodes[1].gain;
    audio.state = 'interrupted'; audio.resume.mockImplementationOnce(async () => {});
    const fades = gain.linearRampToValueAtTime.mock.calls.length;
    audio.onstatechange?.(); await Promise.resolve();
    expect(sound.getDebugInfo().pendingResume).toBe(true); expect(vi.getTimerCount()).toBe(0);
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledTimes(fades);
    audio.state = 'running'; audio.onstatechange?.();
    expect(sound.getDebugInfo().pendingResume).toBe(false); expect(vi.getTimerCount()).toBe(1);
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledTimes(fades + 1);
    sound.destroy(); expect(audio.onstatechange).toBeNull();
    const resumes = audio.resume.mock.calls.length;
    window.dispatchEvent(new Event('pageshow')); window.dispatchEvent(new Event('focus'));
    expect(audio.resume).toHaveBeenCalledTimes(resumes);
  });
  it('尚未完成的 resume 不提前取消静音，异步成功后淡入', async () => {
    sound.setAmbience('battle'); await sound.unlock(); const audio = Audio.instances[0], gain = audio.nodes[1].gain;
    let finish!: () => void;
    audio.state = 'interrupted'; audio.resume.mockImplementationOnce(() => new Promise<void>(resolve => { finish = () => { audio.state = 'running'; resolve(); }; }));
    const fades = gain.linearRampToValueAtTime.mock.calls.length;
    const task = sound.unlock();
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledTimes(fades);
    finish(); await task;
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledTimes(fades + 1);
  });
  it('已结束声部拒绝 stop 后仍清理其余配乐源', async () => {
    sound.setAmbience('home'); await sound.unlock(); const audio = Audio.instances[0];
    const sources = audio.nodes.filter(n => n.kind === 'osc');
    sources[0].stop.mockImplementationOnce(() => { throw new Error('ended'); });
    expect(() => sound.setAmbience('none')).not.toThrow();
    expect(sources[0].disconnect).toHaveBeenCalled();
    expect(sources.slice(1).every(s => s.stop.mock.calls.at(-1)?.[0] === audio.currentTime + .045)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('每个噪声音效保留 4ms 起音，军鼓与踩镲采用低增益温暖带通', async () => {
    await sound.unlock(); const audio = Audio.instances[0], start = audio.nodes.length;
    sound.play('draw'); sound.play('slash');
    const gains = audio.nodes.slice(start).filter(n => n.gain.linearRampToValueAtTime.mock.calls.length);
    expect(gains).toHaveLength(2);
    for (const n of gains) {
      expect(n.gain.setValueAtTime).toHaveBeenCalledWith(.0001, audio.currentTime);
      expect(n.gain.linearRampToValueAtTime.mock.calls[0][1]).toBe(audio.currentTime + .004);
    }
    const internal = sound as unknown as { musicNote: (note: { voice: string; midi: number; duration: number; volume: number; pan: number }, time: number) => void };
    for (const [voice, cutoff] of [['hat', 3200], ['snare', 1700]] as const) {
      const offset = audio.nodes.length;
      internal.musicNote({ voice, midi: 69, duration: .1, volume: .1, pan: 0 }, audio.currentTime);
      const nodes = audio.nodes.slice(offset), filter = nodes.find(n => n.kind === 'filter')!, gain = nodes.find(n => n.kind === 'gain')!;
      expect(filter.type).toBe('bandpass'); expect(filter.frequency.setValueAtTime).toHaveBeenCalledWith(cutoff, audio.currentTime);
      expect(gain.gain.exponentialRampToValueAtTime.mock.calls[0][0]).toBeCloseTo(.028);
    }
  });
});


it('连续百次恢复被拒仍限制静音解锁源数量，旧恢复回调保持新源有效', async () => {
  sound.unlockSync(); const audio = Audio.instances[0];
  audio.state = 'interrupted'; audio.resume.mockRejectedValue(new Error('gesture required'));
  const internals = sound as unknown as { voices: Map<unknown, unknown>; unlockSource?: unknown };
  for (let i = 0; i < 100; i++) {
    sound.unlockSync(); expect(internals.voices.size).toBeLessThanOrEqual(1);
  }
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  expect(sound.getDebugInfo().pendingResume).toBe(true);
  expect(internals.voices.size).toBe(0);
  expect(audio.nodes.filter(n => n.kind === 'noise').every(n => n.disconnect.mock.calls.length)).toBe(true);
  audio.resume.mockImplementation(async () => { audio.state = 'running'; });
  await sound.unlock(); expect(sound.isRunning()).toBe(true); expect(internals.voices.size).toBeLessThanOrEqual(1);
});

it('旧 resume 完成时不清理更新手势的静音源，新恢复成功后清除 pendingResume', async () => {
  await sound.unlock(); const audio = Audio.instances[0];
  const internals = sound as unknown as { unlockSource?: Node; voices: Map<unknown, unknown> };
  let first!: () => void, second!: () => void;
  audio.state = 'interrupted';
  audio.resume.mockImplementationOnce(() => new Promise<void>(resolve => { first = resolve; }))
    .mockImplementationOnce(() => new Promise<void>(resolve => { second = () => { audio.state = 'running'; resolve(); }; }));
  sound.unlockSync(); const oldSource = internals.unlockSource!;
  sound.unlockSync(); const currentSource = internals.unlockSource!;
  expect(oldSource.disconnect).toHaveBeenCalled(); expect(currentSource).not.toBe(oldSource);
  first(); await Promise.resolve(); await Promise.resolve();
  expect(internals.unlockSource).toBe(currentSource); expect(currentSource.disconnect).not.toHaveBeenCalled();
  second(); await Promise.resolve(); await Promise.resolve();
  expect(sound.getDebugInfo().pendingResume).toBe(false); expect(internals.voices.size).toBe(1);
});

it('异步解锁保留主动试听与 350ms 内的开场对白，跳过后保持安静', async () => {
  await sound.unlock();
  const audio = Audio.instances[0];
  vi.spyOn(dialogue, 'voiceLine').mockImplementation((id, cue) => ({ url: id + '/' + cue, text: id, leadInMs: 0 }));
  const play = vi.spyOn(dialogue.VoicePlayer.prototype, 'play').mockReturnValue(undefined);
  const interrupt = () => {
    audio.state = 'interrupted';
    audio.resume.mockImplementationOnce(async () => {
      await new Promise(resolve => setTimeout(resolve, 350));
      audio.state = 'running';
    });
    sound.unlockSync();
  };
  interrupt();
  sound.playVoice('knight', '1', 0, true);
  sound.playVoice('ops', 'select', 0, true);
  await vi.advanceTimersByTimeAsync(351);
  expect(play).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: 'ops/select' }), 0, 200, 'tap', undefined);
  interrupt();
  sound.playVoice('enemy', 'intro');
  await vi.advanceTimersByTimeAsync(351);
  expect(play).toHaveBeenLastCalledWith(expect.objectContaining({ url: 'enemy/intro' }), 0, 200, 'event', undefined);
  interrupt();
  sound.playVoice('knight', '1', 0, true);
  sound.stopVoice();
  await vi.advanceTimersByTimeAsync(351);
  expect(play).toHaveBeenCalledTimes(2);
});

describe('M4A 配乐和打击音效', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  // 模拟浏览器能力与解码结果，所有请求都在进程内完成。
  function browserAudio() {
    const decode = vi.fn(async (data: ArrayBuffer) => ({ url: new TextDecoder().decode(data) }));
    class SampleAudio extends Audio { decodeAudioData = decode; }
    Object.assign(window, { AudioContext: SampleAudio });
    const request = vi.fn(async (url: string) => ({
      ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer,
    }));
    vi.stubGlobal('fetch', request);
    return { request, decode };
  }
  const loops = () => Audio.instances[0].nodes.filter(n => n.loop && n.start.mock.calls.length);
  const gainFor = (source: Node): Node => source.connect.mock.calls[0][0];

  it('十三首曲目在非战斗场景忽略强度，战斗场景按 encounterId 精准映射四位首领双阶段音轨', () => {
    for (const scene of ['home', 'map', 'event', 'camp'] as const) {
      expect(bgmUrl(scene, 'boss_phase2', 'enc_boss_abyss')).toBe(`/audio/${scene}.m4a`);
    }
    expect(bgmUrl('battle', 'normal')).toBe('/audio/battle.m4a');
    expect(bgmUrl('battle', 'boss')).toBe('/audio/boss_deadlock.m4a');
    expect(bgmUrl('battle', 'boss_phase2')).toBe('/audio/boss_deadlock_p2.m4a');
    expect(bgmUrl('battle', 'boss', 'enc_boss_deadlock')).toBe('/audio/boss_deadlock.m4a');
    expect(bgmUrl('battle', 'boss_phase2', 'enc_boss_deadlock')).toBe('/audio/boss_deadlock_p2.m4a');
    expect(bgmUrl('battle', 'boss', 'enc_boss_partition')).toBe('/audio/boss_partition.m4a');
    expect(bgmUrl('battle', 'boss_phase2', 'enc_boss_partition')).toBe('/audio/boss_partition_p2.m4a');
    expect(bgmUrl('battle', 'boss', 'enc_5_spike')).toBe('/audio/boss_spike.m4a');
    expect(bgmUrl('battle', 'boss_phase2', 'enc_5_spike')).toBe('/audio/boss_spike_p2.m4a');
    expect(bgmUrl('battle', 'boss', 'enc_boss_abyss')).toBe('/audio/boss_chaos.m4a');
    expect(bgmUrl('battle', 'boss_phase2', 'enc_boss_abyss')).toBe('/audio/boss_chaos_p2.m4a');
    expect(bgmUrl('none', 'normal')).toBeUndefined();
  });

  it('单测有完整浏览器 API 也跳过所有请求', async () => {
    const { request, decode } = browserAudio();
    sound.setAmbience('home'); await sound.unlock(); sound.play('draw');
    expect(request).not.toHaveBeenCalled(); expect(decode).not.toHaveBeenCalled();
    expect(Audio.instances[0].nodes.some(n => n.kind === 'osc')).toBe(true);
  });

  it('强度变化懒加载新曲，淡出一秒后释放，场景清理与后续选择合并', async () => {
    vi.stubEnv('MODE', 'production');
    const { request } = browserAudio();
    sound.setAmbience('battle');
    expect(request).not.toHaveBeenCalled();
    await sound.unlock(); await vi.advanceTimersByTimeAsync(0);
    const audio = Audio.instances[0], first = loops()[0];
    expect(request).toHaveBeenCalledTimes(7);
    expect(first.buffer).toEqual({ url: '/audio/battle.m4a' });
    expect(gainFor(first).connect).toHaveBeenCalledWith(audio.nodes[1]);
    expect(gainFor(first).gain.setValueAtTime).toHaveBeenCalledWith(.0001, 0);
    expect(gainFor(first).gain.linearRampToValueAtTime).toHaveBeenCalledWith(1, 1);
    expect(audio.nodes.some(n => n.kind === 'osc')).toBe(false);
    await vi.advanceTimersByTimeAsync(1500);
    sound.setBattleIntensity('boss'); sound.setBattleIntensity('boss');
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledTimes(8);
    const boss = loops()[1];
    expect(boss.buffer).toEqual({ url: '/audio/boss_deadlock.m4a' });
    expect(gainFor(first).gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(.0001, 2.5);
    expect(gainFor(boss).gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(1, 2.5);
    expect(first.stop).toHaveBeenCalledWith(2.55);
    expect(first.disconnect).not.toHaveBeenCalled();
    sound.setBattleIntensity('boss_phase2'); await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledWith('/audio/boss_deadlock_p2.m4a', { priority: 'low' });
    expect(loops()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1050); first.onended?.();
    expect(first.disconnect).toHaveBeenCalledOnce(); expect(gainFor(first).disconnect).toHaveBeenCalledOnce();
    const phase = loops()[2];
    expect(phase.buffer).toEqual({ url: '/audio/boss_deadlock_p2.m4a' });
    await vi.advanceTimersByTimeAsync(1050); boss.onended?.();
    sound.setAmbience('none'); sound.setAmbience('map'); await vi.advanceTimersByTimeAsync(0);
    expect(loops()[3].buffer).toEqual({ url: '/audio/map.m4a' });
    expect(phase.stop.mock.calls[0][0]).toBeCloseTo(audio.currentTime + 1.05, 6);
    expect(Audio.instances).toHaveLength(1);
  });

  it.each(['fetch', 'decodeAudioData'])('浏览器缺少 %s 时整条链路直接合成', async missing => {
    vi.stubEnv('MODE', 'production');
    const { request } = browserAudio();
    if (missing === 'fetch') vi.stubGlobal('fetch', undefined);
    else Object.assign(window, { AudioContext: Audio });
    sound.setAmbience('home'); await sound.unlock();
    expect(request).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(1);
    expect(Audio.instances[0].nodes.some(n => n.kind === 'osc')).toBe(true);
  });

  it.each(['解码失败', '网络拒绝', 'HTTP 404'])('%s 时配乐和音效均回退，合成音效无需等待', async failure => {
    vi.stubEnv('MODE', 'production');
    const { request, decode } = browserAudio();
    if (failure === '解码失败') decode.mockRejectedValue(new Error('unsupported AAC'));
    if (failure === '网络拒绝') request.mockRejectedValue(new Error('offline'));
    if (failure === 'HTTP 404') request.mockResolvedValue({ ok: false, arrayBuffer: vi.fn() });
    sound.setAmbience('camp'); sound.unlockSync();
    const audio = Audio.instances[0];
    sound.play('draw');
    expect(audio.nodes.some(n => n.kind === 'osc')).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    if (failure === '解码失败') expect(decode).toHaveBeenCalledTimes(7);
    else expect(decode).not.toHaveBeenCalled();
    expect(loops()).toHaveLength(0); expect(vi.getTimerCount()).toBe(1);
    const offset = audio.nodes.length;
    expect(() => sound.play('playHeavy')).not.toThrow();
    expect(audio.nodes.slice(offset).filter(n => n.kind === 'osc').length).toBeGreaterThan(1);
  });

  it('慢请求只加载一次，晚到配乐仅缓存，返回该场景复用，销毁后丢弃解码结果', async () => {
    vi.stubEnv('MODE', 'production');
    const { request, decode } = browserAudio();
    let finish!: () => void;
    decode.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ url: '/audio/home.m4a' }); }));
    sound.setAmbience('home'); await sound.unlock(); await vi.advanceTimersByTimeAsync(510);
    expect(Audio.instances[0].nodes.some(n => n.kind === 'osc')).toBe(true);
    sound.setAmbience('map'); sound.setAmbience('home'); sound.setAmbience('event');
    await vi.advanceTimersByTimeAsync(0);
    finish(); await vi.advanceTimersByTimeAsync(0);
    expect(loops().map(n => n.buffer)).toEqual([{ url: '/audio/event.m4a' }]);
    sound.setAmbience('home'); await vi.advanceTimersByTimeAsync(0);
    expect(loops().at(-1)?.buffer).toEqual({ url: '/audio/home.m4a' });
    expect(request.mock.calls.filter(([url]) => url === '/audio/home.m4a')).toHaveLength(1);
    decode.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ url: '/audio/camp.m4a' }); }));
    sound.setAmbience('camp'); await vi.advanceTimersByTimeAsync(0);
    sound.destroy(); finish(); await vi.advanceTimersByTimeAsync(100);
    expect(loops()).toHaveLength(2);
    expect((sound as unknown as { buffers: Map<string, AudioBuffer> }).buffers.size).toBe(0);
    expect(loops().every(n => n.disconnect.mock.calls.length > 0)).toBe(true);
  });

  it('弱网先合成，后台停源，WebKit 中断恢复时从原进度续播且只有一个活动循环源', async () => {
    vi.stubEnv('MODE', 'production');
    const { decode } = browserAudio();
    let finish!: () => void;
    decode.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ url: '/audio/home.m4a' }); }));
    sound.setAmbience('home'); await sound.unlock(); await vi.advanceTimersByTimeAsync(600);
    expect(loops()).toHaveLength(0); expect(vi.getTimerCount()).toBe(1);
    finish(); await vi.advanceTimersByTimeAsync(1100);
    expect(loops()).toHaveLength(1); expect(vi.getTimerCount()).toBe(0);
    const audio = Audio.instances[0], original = loops()[0];
    // 模拟一秒循环，退到后台时已播放 1.1 秒。
    Object.assign(original.buffer as object, { duration: 1 });
    doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(70);
    expect(original.stop).toHaveBeenCalledOnce();
    expect(audio.suspend).not.toHaveBeenCalled();
    audio.state = 'interrupted'; audio.onstatechange?.();
    await vi.advanceTimersByTimeAsync(3000);
    expect(audio.state).toBe('interrupted');
    doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow')); window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(loops()).toHaveLength(2);
    const resumed = loops()[1];
    expect(resumed.stop).not.toHaveBeenCalled();
    expect(resumed.buffer).toBe(original.buffer);
    expect(resumed.start.mock.calls[0][1]).toBeCloseTo(.1);
    expect(audio.state).toBe('running'); expect(Audio.instances).toHaveLength(1);
    sound.setMuted(true); expect(resumed.stop).toHaveBeenCalled();
  });

  it('循环源意外结束会重播当前配乐，正常停音不会重新启动', async () => {
    vi.stubEnv('MODE', 'production');
    browserAudio();
    sound.setAmbience('home'); await sound.unlock(); await vi.advanceTimersByTimeAsync(0);
    loops()[0].onended?.();
    expect(loops()).toHaveLength(2);
    expect(loops()[1].buffer).toBe(loops()[0].buffer);
    sound.setMuted(true);
    loops()[1].onended?.();
    expect(loops()).toHaveLength(2);
  });

  it('同一波碎冰同时触发法术和暴击只启动一份采样，60ms 后允许下次碎裂', async () => {
    vi.stubEnv('MODE', 'production');
    browserAudio();
    await sound.unlock(); await vi.advanceTimersByTimeAsync(0);
    const audio = Audio.instances[0];
    const started = () => audio.nodes.filter(node => (node.buffer as { url?: string } | undefined)?.url === '/audio/sfx_shield_break.m4a'
      && node.start.mock.calls.length).length;
    sound.play('shatter');
    await vi.advanceTimersByTimeAsync(55);
    sound.play('shatter');
    expect(started()).toBe(1);
    await vi.advanceTimersByTimeAsync(8);
    sound.play('shatter');
    expect(started()).toBe(2);
  });

  it('六个采样预载去重，别名只占一个音效声部，受总线、静音、开关和预算控制', async () => {
    vi.stubEnv('MODE', 'production');
    const { request } = browserAudio();
    await sound.unlock(); await vi.advanceTimersByTimeAsync(0);
    const audio = Audio.instances[0], haptic = vi.spyOn(sound, 'haptic');
    expect(request).toHaveBeenCalledTimes(6);
    audio.nodes.find(n => n.kind === 'noise')!.onended?.();
    for (const [kind, name] of [
      ['draw', 'draw'], ['playUnit', 'play'], ['cardPick', 'play'], ['playHeavy', 'heavy'],
      ['shieldBreak', 'shield_break'], ['shatter', 'shield_break'], ['playSpell', 'lightning'],
      ['gadgetZap', 'lightning'], ['victory', 'finisher'],
    ] as const) {
      const offset = audio.nodes.length;
      sound.play(kind);
      const sources = audio.nodes.slice(offset).filter(n => n.start.mock.calls.length);
      expect(sources, kind).toHaveLength(1);
      const source = sources[0], gain = gainFor(source);
      expect(source.buffer).toEqual({ url: `/audio/sfx_${name}.m4a` }); expect(source.loop).toBe(false);
      expect(gain.gain.value).toBe(AUDIO_LIMITS.sfxSampleGain); expect(gain.connect).toHaveBeenCalledWith(audio.nodes[0]);
      source.onended?.(); expect(gain.disconnect).toHaveBeenCalledOnce();
    }
    expect(haptic).toHaveBeenCalledExactlyOnceWith('break');
    const offset = audio.nodes.length;
    sound.setMuted(true); sound.play('draw'); sound.setMuted(false);
    sound.setSettings({ sfxEnabled: false }); sound.play('playUnit');
    sound.setSettings({ sfxEnabled: true, sfxVolume: 0 }); sound.play('shatter');
    sound.play('shieldBreak');
    expect(haptic).toHaveBeenCalledTimes(2);
    expect(audio.nodes).toHaveLength(offset);
    sound.setSettings({ sfxVolume: .4 });
    expect(audio.nodes[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(.4 * .48, audio.currentTime, .025);
    for (let i = 0; i < 40; i++) sound.play('playHeavy');
    expect(audio.nodes.slice(offset).filter(n => n.start.mock.calls.length)).toHaveLength(AUDIO_LIMITS.sfxVoices);
  });
});

it('没有配音的关键事件随文字切换停止旧语音，静默自动事件保留当前语音', async () => {
  await sound.unlock();
  const stop = vi.spyOn(dialogue.VoicePlayer.prototype, 'stop');
  sound.playVoiceText('missing', '自动回应', 'reaction');
  expect(stop).not.toHaveBeenCalled();
  sound.playVoiceText('missing', '残血回应', 'event');
  expect(stop).toHaveBeenCalledOnce();
  sound.playVoiceText('missing', '头像互动');
  expect(stop).toHaveBeenCalledTimes(2);
});

it.each(['global', 'disabled', 'zero'] as const)('%s 静音时立即显示文字且不请求战斗语音', async mode => {
  await sound.unlock();
  const play = vi.spyOn(dialogue.VoicePlayer.prototype, 'play');
  const line = dialogue.voiceLine('enc_1_script', 'skill')!;
  if (mode === 'global') sound.setMuted(true);
  else sound.setSettings(mode === 'disabled' ? { voiceEnabled: false } : { voiceVolume: 0 });
  const show = vi.fn();
  sound.playVoiceText('enc_1_script', line.text, 'reaction', show);
  sound.playSystemPrompt('算力不足');
  expect(show).toHaveBeenCalledOnce();
  expect(play).not.toHaveBeenCalled();
});

it('系统播报在 WebKit 解锁时限内可以恢复，等待中的角色和已取消的选目标优先', async () => {
  await sound.unlock();
  const audio = Audio.instances[0];
  const play = vi.spyOn(dialogue.VoicePlayer.prototype, 'play').mockReturnValue(undefined);
  const interrupt = () => {
    audio.state = 'interrupted';
    audio.resume.mockImplementationOnce(async () => {
      await new Promise(resolve => setTimeout(resolve, 650));
      audio.state = 'running';
    });
    sound.unlockSync();
  };
  interrupt();
  sound.playSystemPrompt('算力不足');
  await vi.advanceTimersByTimeAsync(651);
  expect(play).toHaveBeenCalledExactlyOnceWith(dialogue.voiceLine('system', 'no_energy'), 0, 250, 'system', undefined);
  interrupt();
  sound.playVoice('knight', '1', 0, true);
  sound.playSystemPrompt('算力不足');
  await vi.advanceTimersByTimeAsync(651);
  expect(play).toHaveBeenCalledOnce(); // 650ms 时主动语音已过期
  interrupt();
  sound.playSystemPrompt('拖至目标松开 · 移至空白处取消');
  await vi.advanceTimersByTimeAsync(651);
  expect(play).toHaveBeenCalledOnce();
});

it('恢复挂起时两次点击和回怼都同步出字，过期清理且恢复后不补播', async () => {
  await sound.unlock();
  const audio = Audio.instances[0];
  const play = vi.spyOn(dialogue.VoicePlayer.prototype, 'play');
  audio.state = 'interrupted';
  audio.resume.mockImplementationOnce(() => new Promise(() => {}));
  sound.unlockSync();
  const show = vi.fn(), start = vi.fn();
  for (const cue of ['1', '2']) sound.playVoiceText('knight', dialogue.voiceLine('knight', cue)!.text, 'tap', show, start);
  expect(show).toHaveBeenCalledTimes(2);
  expect(sound.activeVoiceKind).toBe('tap');
  await vi.advanceTimersByTimeAsync(551);
  expect(sound.activeVoiceKind).toBeUndefined();
  sound.playVoiceText('knight', dialogue.voiceLine('knight', '3')!.text, 'command', show, start);
  expect(show).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(451);
  audio.state = 'running';
  sound.unlockSync();
  expect(play).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
  expect(show).toHaveBeenCalledTimes(3);
});

it('下载挂起时主动点击次次立即出字，自动闲聊保持安静，过期音频不触发起播回调', async () => {
  await sound.unlock();
  const show = vi.fn(), start = vi.fn();
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  for (const cue of ['1', '2']) sound.playVoiceText('knight', dialogue.voiceLine('knight', cue)!.text, 'tap', show, start);
  expect(show).toHaveBeenCalledTimes(2);
  sound.playVoiceText('knight', dialogue.voiceLine('knight', '3')!.text, 'idle', show);
  await vi.advanceTimersByTimeAsync(1500);
  expect(show).toHaveBeenCalledTimes(2);
  expect(start).not.toHaveBeenCalled();
});

it('首次手势等待 AudioContext resume 期间同步并行预拉目标语音字节，消除串行冷等待', async () => {
  const fetchMock = vi.fn(() => Promise.resolve({
    ok: true,
    headers: { get: () => 'audio/mp4' },
    arrayBuffer: () => Promise.resolve(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]).buffer),
  }));
  vi.stubGlobal('fetch', fetchMock);
  await sound.unlock();
  const audio = Audio.instances[0];
  const line = dialogue.voiceLine('knight', '1')!;
  audio.state = 'interrupted';
  audio.resume.mockImplementationOnce(() => new Promise(() => {}));
  sound.unlockSync();
  fetchMock.mockClear();
  sound.playVoiceText('knight', line.text, 'tap');
  expect(fetchMock).toHaveBeenCalledWith(line.url, expect.objectContaining({ priority: 'auto' }));
});

describe('Phase 5 PCM 缓存预算（48 MiB）、30 次高频切场与动态张力层', () => {
  it('连续切换 30 次场景与四首领主题，PCM 缓存严格不超过 48 MiB，无重复播放或永久静音', async () => {
    vi.stubEnv('MODE', 'production');
    // 每首 50s @ 48kHz stereo float32 ≈ 18.31 MiB（2 * 2_400_000 * 4 = 19_200_000 B）
    const pcmLength = 2_400_000;
    const request = vi.fn((url: string) => Promise.resolve({ ok: true, arrayBuffer: vi.fn(async () => ({ url })) }));
    const decode = vi.fn(async (data: { url: string }) => ({ url: data.url, numberOfChannels: 2, length: pcmLength }));
    vi.stubGlobal('fetch', request);
    Object.assign(window, { AudioContext: class extends Audio { decodeAudioData = decode; } });

    const playlist: Array<['home' | 'map' | 'camp' | 'event' | 'battle', 'normal' | 'boss' | 'boss_phase2', string?]> = [
      ['home', 'normal'],
      ['map', 'normal'],
      ['battle', 'normal', 'enc_1_script'],
      ['battle', 'boss', 'enc_boss_deadlock'],
      ['battle', 'boss_phase2', 'enc_boss_deadlock'],
      ['camp', 'normal'],
      ['event', 'normal'],
      ['battle', 'boss', 'enc_boss_partition'],
      ['battle', 'boss_phase2', 'enc_boss_partition'],
      ['battle', 'boss', 'enc_5_spike'],
      ['battle', 'boss_phase2', 'enc_5_spike'],
      ['battle', 'boss', 'enc_boss_abyss'],
      ['battle', 'boss_phase2', 'enc_boss_abyss'],
    ];

    sound.setAmbience('home');
    await sound.unlock();
    await vi.advanceTimersByTimeAsync(0);
    const audio = Audio.instances[0];

    for (let i = 0; i < 30; i++) {
      const [scene, intensity, encId] = playlist[i % playlist.length];
      if (scene === 'battle') sound.setBattleTheme(encId, intensity);
      sound.setAmbience(scene);
      await vi.advanceTimersByTimeAsync(0);
      // 模拟上一首淡出完成并回调 onended
      await vi.advanceTimersByTimeAsync(1100);
      for (const n of audio.nodes) {
        if (n.loop && n.stop.mock.calls.length > 0 && n.disconnect.mock.calls.length === 0) {
          n.onended?.();
        }
      }
      expect(sound.getBgmDecodedBytes()).toBeLessThanOrEqual(BGM_DECODE_BUDGET_BYTES);
    }

    const activeLoops = audio.nodes.filter(n => n.loop && n.start.mock.calls.length > 0 && n.disconnect.mock.calls.length === 0);
    expect(activeLoops.length).toBe(1);
    expect(sound.getBgmDecodedBytes()).toBeLessThanOrEqual(BGM_DECODE_BUDGET_BYTES);
    expect(sound.getBgmCacheKeys().length).toBeLessThanOrEqual(2);
    vi.unstubAllEnvs();
  });

  it('高负载与低生命滞回区间（<=25% 进入、>=35% 退出）及新增高潮音效均严格受控', async () => {
    sound.setAmbience('battle');
    await sound.unlock();

    sound.setBattleDynamics({ highLoad: true, lowHpRatio: 0.30 });
    expect(sound.getBattleDynamicsState()).toEqual({ highLoad: true, lowHp: false });

    sound.setBattleDynamics({ lowHpRatio: 0.25 });
    expect(sound.getBattleDynamicsState()).toEqual({ highLoad: true, lowHp: true });

    // 滞回区 0.30 不退出低生命
    sound.setBattleDynamics({ lowHpRatio: 0.30 });
    expect(sound.getBattleDynamicsState()).toEqual({ highLoad: true, lowHp: true });

    // 恢复至 >=35% 退出低生命
    sound.setBattleDynamics({ lowHpRatio: 0.35 });
    expect(sound.getBattleDynamicsState()).toEqual({ highLoad: true, lowHp: false });

    // 推进节拍触发实时叠加层，并验证新增高潮音效不抛错且正常清理
    vi.advanceTimersByTimeAsync(900);
    for (const kind of ['heroPower', 'comboChain', 'loadDanger', 'loadRelease', 'lethalFinish', 'comebackTriumph'] as const) {
      expect(() => sound.play(kind, { comboIndex: 5 })).not.toThrow();
    }

    sound.clearBattleDynamics();
    expect(sound.getBattleDynamicsState()).toEqual({ highLoad: false, lowHp: false });
  });

  it('P1-06: 淡出未结束前连续切入第三首 48kHz PCM 曲目时延后解码，全程峰值严格不超过 48 MiB', async () => {
    vi.stubEnv('MODE', 'production');
    // 单首约 20.73 MiB（2 声道 × 2,717,000 采样 × 4 字节 = 21,736,000 B），三轨并存将达 62.18 MiB > 48 MiB
    const pcmLength = 2_717_000;
    const rawMap = new Map<string, ArrayBuffer>();
    const request = vi.fn((url: string) => {
      const encoded = new TextEncoder().encode(url).buffer;
      rawMap.set(url, encoded);
      return Promise.resolve({ ok: true, arrayBuffer: vi.fn(async () => encoded) });
    });
    const peaks: number[] = [];
    const decode = vi.fn(async (data: ArrayBuffer) => {
      const url = new TextDecoder().decode(data);
      return { url, numberOfChannels: 2, length: url.includes('sfx_') ? 48_000 : pcmLength };
    });
    vi.stubGlobal('fetch', request);
    Object.assign(window, { AudioContext: class extends Audio { decodeAudioData = decode; } });

    sound.setAmbience('battle');
    await sound.unlock();
    await vi.advanceTimersByTimeAsync(0);
    peaks.push(sound.getBgmDecodedBytes());
    const audio = Audio.instances[0];
    const loopNodes = () => audio.nodes.filter(n => n.loop && n.start.mock.calls.length);
    const first = loopNodes()[0];
    expect((first.buffer as { url?: string }).url).toBe('/audio/battle.m4a');

    // 切入 boss_deadlock（此时 battle 正在 1s 淡出，尚未 onended）
    sound.setBattleTheme('enc_boss_deadlock', 'boss');
    await vi.advanceTimersByTimeAsync(0);
    peaks.push(sound.getBgmDecodedBytes());
    expect(loopNodes()).toHaveLength(2);
    expect(sound.getBgmDecodedBytes()).toBeLessThanOrEqual(BGM_DECODE_BUDGET_BYTES);

    // 淡出尚未完成前立即切入第三首 boss_deadlock_p2：仅预取压缩字节，不得解码第三份 20.73 MiB PCM
    sound.setBattleTheme('enc_boss_deadlock', 'boss_phase2');
    await vi.advanceTimersByTimeAsync(0);
    peaks.push(sound.getBgmDecodedBytes());
    expect(request).toHaveBeenCalledWith('/audio/boss_deadlock_p2.m4a', { priority: 'low' });
    expect(sound.getBgmDecodedBytes()).toBeLessThanOrEqual(BGM_DECODE_BUDGET_BYTES);
    expect(sound.getBgmCacheKeys()).not.toContain('/audio/boss_deadlock_p2.m4a');

    // 模拟第一首淡出结束并释放 -> 立即淘汰 battle.m4a 后再从压缩缓存解码 boss_deadlock_p2 并无缝切入
    await vi.advanceTimersByTimeAsync(1100);
    first.onended?.();
    await vi.advanceTimersByTimeAsync(0);
    peaks.push(sound.getBgmDecodedBytes());
    expect(sound.getBgmDecodedBytes()).toBeLessThanOrEqual(BGM_DECODE_BUDGET_BYTES);
    expect(loopNodes()).toHaveLength(3);
    expect((loopNodes()[2].buffer as { url?: string }).url).toBe('/audio/boss_deadlock_p2.m4a');
    expect(Math.max(...peaks)).toBeLessThanOrEqual(BGM_DECODE_BUDGET_BYTES);
    vi.unstubAllEnvs();
  });

  it('P2-05 & P2-06: 双向预热与播放共用单次 fetch，动态张力层跟随当前乐谱 BPM，lethalFinish 使用独立合成音效', async () => {
    vi.stubEnv('MODE', 'production');
    let resolveFetch!: (res: { ok: boolean; arrayBuffer: () => Promise<ArrayBuffer> }) => void;
    const request = vi.fn((url: string) => {
      if (url === '/audio/boss_chaos.m4a') {
        return new Promise(resolve => { resolveFetch = resolve; });
      }
      const encoded = new TextEncoder().encode(url).buffer;
      return Promise.resolve({ ok: true, arrayBuffer: vi.fn(async () => encoded) });
    });
    const decode = vi.fn(async (data: ArrayBuffer) => ({ url: new TextDecoder().decode(data), numberOfChannels: 2, length: 48_000 }));
    vi.stubGlobal('fetch', request);
    Object.assign(window, { AudioContext: class extends Audio { decodeAudioData = decode; } });

    sound.setAmbience('battle');
    await sound.unlock();
    await vi.advanceTimersByTimeAsync(0);

    // 先播放再预热同一音轨：fetch 必须严格仅调用一次
    sound.setBattleTheme('enc_boss_abyss', 'boss');
    sound.prefetchAmbience('battle', 'boss', undefined, 'enc_boss_abyss');
    const chaosCalls = request.mock.calls.filter(([u]) => u === '/audio/boss_chaos.m4a');
    expect(chaosCalls).toHaveLength(1);
    resolveFetch({ ok: true, arrayBuffer: async () => new TextEncoder().encode('/audio/boss_chaos.m4a').buffer });
    await vi.advanceTimersByTimeAsync(0);

    // 动态张力层节拍对齐当前战斗录音 BPM（死锁 132 BPM ≈ 455ms；切尖峰 164 BPM ≈ 366ms）
    sound.setBattleTheme('enc_boss_deadlock', 'boss');
    await vi.advanceTimersByTimeAsync(0);
    sound.setBattleDynamics({ highLoad: true, lowHpRatio: 0.8 });
    const deadlockBeatMs = sound.getBattleDynamicsBeatMs();
    expect(deadlockBeatMs).toBe(Math.round(60000 / 132));
    sound.setBattleTheme('enc_5_spike', 'boss');
    await vi.advanceTimersByTimeAsync(0);
    const spikeBeatMs = sound.getBattleDynamicsBeatMs();
    expect(spikeBeatMs).toBe(Math.round(60000 / 164));
    expect(spikeBeatMs).toBeLessThan(deadlockBeatMs);

    // lethalFinish 走独立合成声部，不与 victory 复用同一 sfx_finisher.m4a 采样
    const audio = Audio.instances[0];
    const offset = audio.nodes.length;
    sound.play('lethalFinish');
    const lethalNodes = audio.nodes.slice(offset);
    expect(lethalNodes.some(n => n.kind === 'osc')).toBe(true);
    expect(lethalNodes.some(n => (n.buffer as { url?: string } | undefined)?.url === '/audio/sfx_finisher.m4a')).toBe(false);
    vi.unstubAllEnvs();
  });
});
