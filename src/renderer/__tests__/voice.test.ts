import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TAP_COLD_FETCH_WINDOW_MS, VoicePlayer, voiceLine, VOICE_START_MS, type VoiceLine } from '../VoicePlayer';
import { readableMessageMs } from '../HeroQuips';
import { DEFAULT_SETTINGS, parseSettings } from '../../ui/settingsStore';

function fixture(frames = 96000) {
  const node = () => ({
    connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(),
    onended: null as (() => void) | null, gain: { value: 1, setTargetAtTime: vi.fn() },
  });
  const sources: ReturnType<typeof node>[] = [], gains: ReturnType<typeof node>[] = [];
  const ctx = {
    currentTime: 0, state: 'running',
    createGain() { const result = node(); gains.push(result); return result; },
    createBufferSource() { const result = node(); sources.push(result); return result; },
    decodeAudioData: vi.fn(async () => ({ length: frames, numberOfChannels: 1 })),
  };
  const request = vi.fn(async (_url: string, _options: RequestInit): Promise<{ ok: boolean; headers?: Headers; arrayBuffer: () => Promise<ArrayBuffer> }> => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }));
  vi.stubGlobal('fetch', request);
  const voice = new VoicePlayer(ctx as unknown as AudioContext, node() as unknown as GainNode, node() as unknown as GainNode);
  voice.setVolume(.65);
  return { voice, request, sources, ctx, bus: gains[0].gain, duck: gains[1].gain };
}
const line = (url: string, leadInMs = 0): VoiceLine => ({ url, text: '测试', leadInMs });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('登场气泡能覆盖慢语速台词，短句和静默台词沿用原有阅读时间', () => {
  const text = '事务还开着，队伍已经排远了。';
  expect(readableMessageMs(text, 3960)).toBe(4360);
  expect(readableMessageMs(text, 1900)).toBe(readableMessageMs(text));
  expect(readableMessageMs(text, 4800)).toBe(5200);
});

it('旧配置补齐语音，零音量、静音和越界值独立解析', () => {
  expect(parseSettings({ sfxEnabled: false })).toMatchObject({ voiceEnabled: true, voiceVolume: .65, sfxEnabled: false });
  expect(parseSettings({ voiceVolume: 0 }).voiceVolume).toBe(0);
  expect(parseSettings({ voiceEnabled: false, voiceVolume: 2 })).toMatchObject({ voiceEnabled: false, voiceVolume: 1 });
  expect(parseSettings({ voiceEnabled: 1, voiceVolume: NaN })).toEqual(DEFAULT_SETTINGS);
});
it('仅最后一次选角起声，按原定延迟播放，旧回调不能解除新语音的压低', async () => {
  const { voice, sources, request, bus, duck } = fixture();
  voice.prefetch(line('a')); voice.play(line('a'), 150); voice.play(line('b'), 150); voice.play(line('a'), 150);
  await vi.advanceTimersByTimeAsync(149);
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0][1].priority).toBe('low');
  expect(sources).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  expect(sources[0].start).toHaveBeenCalledOnce();
  voice.setVolume(.3);
  expect(bus.setTargetAtTime).toHaveBeenLastCalledWith(.3 * .35, 0, .012);
  voice.play(line('b')); await vi.advanceTimersByTimeAsync(1);
  expect(sources[0].stop).toHaveBeenCalledOnce();
  sources[0].onended?.();
  expect(duck.setTargetAtTime).toHaveBeenLastCalledWith(10 ** (-4 / 20), 0, .02);
  sources[1].onended?.();
  expect(duck.setTargetAtTime).toHaveBeenLastCalledWith(1, 0, .09);
});
it('选角稳定后才请求并解码，过场语音在重击期间预加载', async () => {
  const { voice, request, ctx, sources } = fixture();
  voice.play(line('first'), 150);
  await vi.advanceTimersByTimeAsync(75);
  voice.play(line('last'), 150);
  await vi.advanceTimersByTimeAsync(149);
  expect(request).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(request.mock.calls.map(([url]) => url)).toEqual(['last']);
  expect(request.mock.calls[0][1].priority).toBe('auto');
  expect(ctx.decodeAudioData).toHaveBeenCalledOnce();
  expect(sources).toHaveLength(1);
  voice.play(line('phase2', 500));
  await vi.advanceTimersByTimeAsync(499);
  expect(request.mock.calls[1][0]).toBe('phase2');
  expect(ctx.decodeAudioData).toHaveBeenCalledTimes(2);
  expect(sources).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(sources).toHaveLength(2);
});

it('退出或关闭时中止请求，禁止新请求与解码，重新开启后不重放旧句', async () => {
  const { voice, request, sources, ctx } = fixture();
  voice.play(line('first'));
  const { signal } = request.mock.calls[0][1];
  voice.setVolume(0);
  expect(signal?.aborted).toBe(true);
  voice.prefetch(line('second')); voice.play(line('third'));
  voice.setVolume(.55);
  await vi.advanceTimersByTimeAsync(900);
  expect(request).toHaveBeenCalledOnce();
  expect(ctx.decodeAudioData).not.toHaveBeenCalled();
  expect(sources).toHaveLength(0);
});
it('慢解码和后台时返回的结果不补读，旧句不改变配乐', async () => {
  const { voice, sources, ctx, duck } = fixture();
  let finish!: () => void;
  ctx.decodeAudioData.mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ length: 48000, numberOfChannels: 1 });
  }));
  voice.play(line('slow'));
  await vi.advanceTimersByTimeAsync(1201); finish(); await vi.advanceTimersByTimeAsync(1);
  voice.play(line('hidden'));
  await vi.advanceTimersByTimeAsync(1); voice.cancel(); finish(); await vi.advanceTimersByTimeAsync(1);
  expect(sources).toHaveLength(0);
  expect(duck.setTargetAtTime).not.toHaveBeenCalled();
});
it.each(['event', 'reaction', 'idle'] as const)('%s 冷加载在时限内起播才通知，超时或取消不补播', async kind => {
  const { voice, sources, ctx } = fixture();
  const show = vi.fn();
  let finish!: () => void;
  ctx.decodeAudioData.mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ length: 48000, numberOfChannels: 1 });
  }));
  const ms = VOICE_START_MS[kind];
  expect(ms).toBe(kind === 'event' ? 550 : 900);
  for (const [url, wait] of [['late', ms + 1], ['cancel', 200], ['cold', 350]] as const) {
    voice.play({ ...line(url), durationMs: 1770 }, 0, ms, kind, show);
    await vi.advanceTimersByTimeAsync(wait);
    expect(show).not.toHaveBeenCalled();
    if (url === 'cancel') voice.stop();
    finish();
    await vi.advanceTimersByTimeAsync(1);
  }
  expect(sources[0].start).toHaveBeenCalledOnce();
  expect(show).toHaveBeenCalledExactlyOnceWith(1770);
  voice.play(line('busy'), 0, 900, 'reaction', show);
  expect(show).toHaveBeenCalledOnce();
});

it.each([[96000, 16], [240000, 8]])('PCM 为 %i 帧时缓存不超过 %i 条且保留最近使用项', async (frames, max) => {
  const { voice, request, ctx } = fixture(frames);
  async function get(id: number) { voice.play(line(String(id))); await vi.advanceTimersByTimeAsync(1); }
  for (let i = 0; i < max; i++) await get(i);
  await get(0); await get(max); await get(0);
  expect(request).toHaveBeenCalledTimes(max + 1);
  await get(1);
  expect(ctx.decodeAudioData).toHaveBeenCalledTimes(max + 2);
  expect(request).toHaveBeenCalledTimes(max + 1); // 从压缩缓存再次解码
});
it('上下文关闭后收到自然结束事件，只断开音源，不再调节配乐', async () => {
  const { voice, sources, ctx, duck } = fixture();
  voice.play(line('intro'));
  await vi.advanceTimersByTimeAsync(1);
  duck.setTargetAtTime.mockClear();
  ctx.state = 'closed';
  sources[0].onended?.();
  expect(sources[0].disconnect).toHaveBeenCalledOnce();
  expect(duck.setTargetAtTime).not.toHaveBeenCalled();
});

it('浏览器回收旧源后仍能断开连接，跳过转场不会触发延迟语音', async () => {
  const { voice, sources } = fixture();
  voice.play(line('a')); await vi.advanceTimersByTimeAsync(1);
  sources[0].stop.mockImplementation(() => { throw new Error('closed'); });
  voice.stop(); expect(sources[0].disconnect).toHaveBeenCalledOnce();
  voice.play(line('b', 500)); voice.cancel();
  await vi.advanceTimersByTimeAsync(600);
  expect(sources).toHaveLength(1);
});

it('自动语音不会抢占选角、加载、过场前奏或播放中的对白，主动操作可以打断', async () => {
  const { voice, sources, request } = fixture();
  const auto = () => voice.play(line('hit'), 0, 400, 'reaction');
  voice.play(line('select'), 150);
  auto();
  expect(request).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(150);
  auto();
  voice.play(line('phase', 500));
  auto();
  await vi.advanceTimersByTimeAsync(500);
  auto();
  expect(sources).toHaveLength(2);
  expect(sources[1].stop).not.toHaveBeenCalled();
  voice.play(line('tap'));
  auto();
  await vi.advanceTimersByTimeAsync(1);
  expect(request.mock.calls.map(([url]) => url)).toEqual(['select', 'phase', 'tap']);
  expect(sources[1].stop).toHaveBeenCalledOnce();
  expect(sources[2].start).toHaveBeenCalledOnce();
});

it('重击与技能共用八秒起播间隔，闲聊从上一句实际结束起等待十二秒', async () => {
  const { voice, sources, request } = fixture();
  const auto = (url: string, kind: 'idle' | 'reaction' = 'reaction') => voice.play(line(url), 0, 400, kind);
  auto('skill');
  await vi.advanceTimersByTimeAsync(1500);
  sources[0].onended?.();
  await vi.advanceTimersByTimeAsync(6499);
  auto('hit');
  expect(request).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  auto('hit');
  await vi.advanceTimersByTimeAsync(1);
  expect(sources).toHaveLength(2);
  voice.play(line('intro'));
  await vi.advanceTimersByTimeAsync(3000);
  sources[2].onended?.();
  await vi.advanceTimersByTimeAsync(11999);
  auto('chat', 'idle');
  expect(request).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1);
  auto('chat', 'idle');
  await vi.advanceTimersByTimeAsync(1);
  expect(sources).toHaveLength(4);
  expect(request.mock.calls.map(([url]) => url)).toEqual(['skill', 'hit', 'intro', 'chat']);
});

it('加载失败不会消耗自动台词冷却，过期请求不阻塞下一条', async () => {
  const { voice, request, sources } = fixture();
  request.mockResolvedValueOnce({ ok: false, arrayBuffer: async () => new ArrayBuffer(0) })
    .mockImplementationOnce(() => new Promise(() => {}));
  voice.play(line('missing'), 0, 400, 'reaction');
  await vi.advanceTimersByTimeAsync(1);
  voice.play(line('offline'), 0, 400, 'reaction');
  await vi.advanceTimersByTimeAsync(401);
  voice.play(line('next'), 0, 400, 'reaction');
  await vi.advanceTimersByTimeAsync(1);
  expect(request).toHaveBeenCalledTimes(3);
  expect(sources).toHaveLength(1);
});

it.each(['tap', 'event'] as const)('系统播报在 %s 解码和播放期间让出通道，之后由角色直接打断', async kind => {
  const { voice, request, sources } = fixture();
  const spoken = line('actor'), prompt = voiceLine('system', 'no_energy')!;
  voice.play(spoken, 0, 1200, kind);
  voice.play(prompt, 0, 900, 'system');
  await vi.advanceTimersByTimeAsync(1);
  voice.play(prompt, 0, 900, 'system');
  expect(request).toHaveBeenCalledOnce();
  expect(sources[0].stop).not.toHaveBeenCalled();
  sources[0].onended!();
  voice.play(prompt, 0, 900, 'system');
  await vi.advanceTimersByTimeAsync(1);
  expect(voice.activeKind).toBe('system');
  voice.play(spoken, 0, 1200, kind);
  await vi.advanceTimersByTimeAsync(1);
  expect(sources[1].stop).toHaveBeenCalledOnce();
  expect(voice.activeKind).toBe(kind);
});

it('同原因拒绝冷却 3 秒，异原因至少相隔 1 秒', async () => {
  const { voice, sources } = fixture();
  const play = (cue: string) => voice.play(voiceLine('system', cue), 0, 900, 'system');
  play('no_energy'); await vi.advanceTimersByTimeAsync(999);
  play('power_used'); expect(sources).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1); play('power_used'); await vi.advanceTimersByTimeAsync(1999);
  play('no_energy'); expect(sources).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1); play('no_energy'); await vi.advanceTimersByTimeAsync(1);
  expect(sources).toHaveLength(3);
});

it('连拍四张随从和两张传说均可切换，攻击与口令让位，二阶段最高优先', async () => {
  const { voice, sources } = fixture();
  for (const kind of ['card','card','card','card','legend','legend','phase'] as const) {
    voice.play(line(kind), 0, 900, kind); await vi.advanceTimersByTimeAsync(1);
    for (const low of ['attack','command','system'] as const) voice.play(line(low), 0, 900, low);
  }
  voice.play(line('last'), 0, 900, 'legend'); await vi.advanceTimersByTimeAsync(1);
  expect(sources).toHaveLength(7);
  expect(sources[0].stop).toHaveBeenCalledWith(.04);
  expect(sources[6].stop).not.toHaveBeenCalled();
});

it('超时与取消都不能触发起播回调', async () => {
  const { voice, request } = fixture(), show = vi.fn();
  request.mockImplementation(() => new Promise(() => {}));
  voice.play(line('tap'), 0, 550, 'tap', show); await vi.advanceTimersByTimeAsync(551);
  expect(show).not.toHaveBeenCalled();
  voice.play(line('cut'), 0, 550, 'phase', show); voice.stop(); await vi.advanceTimersByTimeAsync(551);
  expect(show).not.toHaveBeenCalled();
});

it('预热只存压缩数据，播放才解码，命中 PCM 时同帧起声', async () => {
  const { voice, ctx, request, sources } = fixture();
  await voice.prefetch(line('a'));
  expect(ctx.decodeAudioData).not.toHaveBeenCalled();
  voice.play(line('a'));
  await vi.advanceTimersByTimeAsync(1);
  voice.play(line('a'));
  expect(sources).toHaveLength(2);
  expect(request).toHaveBeenCalledOnce();
  expect(ctx.decodeAudioData).toHaveBeenCalledOnce();
});

it('压缩缓存按实际字节淘汰，保留最近访问的 6 MiB', async () => {
  const { voice, request } = fixture();
  request.mockImplementation(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(2 * 1024 * 1024) }));
  for (const key of ['a', 'b', 'c', 'a', 'd', 'a', 'b']) await voice.prefetch(line(key));
  expect(request.mock.calls.map(([key]) => key)).toEqual(['a', 'b', 'c', 'd', 'b']);
});

it('热台词预热在上下文已运行且空闲时主动预解码，点击同帧直出无需再解码', async () => {
  const { voice, ctx, sources } = fixture();
  await voice.prefetch(line('hot'), undefined, true);
  await vi.advanceTimersByTimeAsync(1);
  expect(ctx.decodeAudioData).toHaveBeenCalledOnce();
  voice.play(line('hot'));
  expect(sources).toHaveLength(1);
  expect(ctx.decodeAudioData).toHaveBeenCalledOnce();
});

it('预取被点播复用后切页不会取消该次播放，下一条实时请求优先取消后台任务', async () => {
  const { voice, request } = fixture();
  const controller = new AbortController();
  request.mockImplementation(() => new Promise(() => {}));
  void voice.prefetch(line('a'), controller.signal);
  void voice.prefetch(line('b'));
  voice.play(line('a'));
  controller.abort();
  voice.play(line('c'));
  expect(request.mock.calls.map(([, init]) => init.signal?.aborted)).toEqual([false, true, false]);
  voice.cancel();
});

it('实时播放抢占预热后让出槽位，剩余候选和被抢占项都能完成', async () => {
  const { voice, request } = fixture();
  request.mockImplementation((_url, init) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }), 100);
    init.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('cancel')); });
  }));
  const pending = ['a', 'b', 'c', 'd'].map(key => voice.prefetch(line(key)));
  voice.play(line('now'));
  expect(request.mock.calls.map(([url]) => url)).toEqual(['a', 'b', 'now']);
  await vi.advanceTimersByTimeAsync(1000);
  await Promise.all(pending);
  expect(request.mock.calls.map(([url]) => url).sort()).toEqual(['a', 'a', 'b', 'c', 'd', 'now']);
});

it('持续挂起的网络任务超过六秒会取消，下次点按可重试', async () => {
  const { voice, request } = fixture();
  request.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new Error('cancel')));
  }));
  voice.play(line('retry'));
  await vi.advanceTimersByTimeAsync(6001);
  voice.play(line('retry'));
  expect(request).toHaveBeenCalledTimes(2);
});

it('异常 HTML 或空响应不进入缓存，切回良好网络后可重新拉取并正常播音', async () => {
  const { voice, request, sources } = fixture();
  const validM4a = new Uint8Array([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]).buffer;
  const fakeHtml = new TextEncoder().encode('<html>portal</html>').buffer;
  request
    .mockResolvedValueOnce({ ok: true, headers: new Headers({ 'content-type': 'text/html' }), arrayBuffer: async () => fakeHtml })
    .mockResolvedValueOnce({ ok: true, headers: new Headers({ 'content-type': 'audio/mp4' }), arrayBuffer: async () => new ArrayBuffer(0) })
    .mockResolvedValueOnce({ ok: true, headers: new Headers({ 'content-type': 'audio/mp4' }), arrayBuffer: async () => validM4a });

  voice.play(line('/audio/voice/concurrency/tap_2.m4a'), 0, VOICE_START_MS.tap, 'tap');
  await vi.advanceTimersByTimeAsync(50);
  expect(sources).toHaveLength(0);

  voice.play(line('/audio/voice/concurrency/tap_2.m4a'), 0, VOICE_START_MS.tap, 'tap');
  await vi.advanceTimersByTimeAsync(50);
  expect(sources).toHaveLength(0);

  voice.play(line('/audio/voice/concurrency/tap_2.m4a'), 0, VOICE_START_MS.tap, 'tap');
  await vi.advanceTimersByTimeAsync(50);
  expect(sources).toHaveLength(1);
  expect(request).toHaveBeenCalledTimes(3);
});

it('解码失败时淘汰坏缓存并自动带 cache: reload 重试一次，不再永久静音', async () => {
  const { voice, request, ctx, sources } = fixture();
  ctx.decodeAudioData
    .mockRejectedValueOnce(new Error('EncodingError'))
    .mockResolvedValueOnce({ length: 48000, numberOfChannels: 1 });
  voice.play(line('corrupt-once'), 0, VOICE_START_MS.tap, 'tap');
  await vi.advanceTimersByTimeAsync(50);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1][1].cache).toBe('reload');
  expect(sources).toHaveLength(1);
});

it('前台点击遇到挂起超 1.5 秒的旧弱网连接时立刻中止并重拉，且 tap 冷加载容忍窗口为 1200ms', async () => {
  expect(TAP_COLD_FETCH_WINDOW_MS).toBe(1200);
  const { voice, request, sources } = fixture();
  request
    .mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('stale')));
    }))
    .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) });

  voice.play(line('weak-net-tap'), 0, VOICE_START_MS.tap, 'tap');
  await vi.advanceTimersByTimeAsync(1600);
  expect(sources).toHaveLength(0);

  voice.play(line('weak-net-tap'), 0, VOICE_START_MS.tap, 'tap');
  await vi.advanceTimersByTimeAsync(50);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[0][1].signal?.aborted).toBe(true);
  expect(sources).toHaveLength(1);
});
