import { CanvasTextMetrics, Container, Graphics, Text, Texture, TextureSource, type Renderer } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Effects, ParticlePool, computeVfxScale, wrapSpeechKinsoku } from '../Effects';
import { SoundEngine } from '../Sound';
import { voiceTextsForRole } from '../VoicePlayer';
import { computeLayout, type Rect } from '../Layout';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { mockTextMetrics } from './fixtures';
beforeEach(() => mockTextMetrics());
afterEach(() => vi.restoreAllMocks());

// 调度器与对象池不依赖 GPU；纹理生成边界用实际 Texture 对象替代 WebGL 上传。
const renderer = { generateTexture: () => new Texture({ source: new TextureSource({ width: 32, height: 32 }) }) } as unknown as Renderer;
async function advance(fx: Effects, duration: number): Promise<void> {
  for (let i = 0; i < duration; i += 10) { fx.update(10); await Promise.resolve(); }
}
function setup() {
  const layer = new Container(), board = new Container(), sound = new SoundEngine();
  const fx = new Effects(renderer, layer, board, sound);
  return { layer, board, sound, fx, destroy() { fx.destroy(); layer.destroy({ children: true }); board.destroy({ children: true }); sound.destroy(); } };
}
describe('动画调度与粒子生命周期', () => {
  it('反复发射和更新始终复用固定180个粒子 Sprite', () => {
    const layer = new Container(), pool = new ParticlePool(renderer, layer);
    const sprites = [...layer.children];
    for (let i = 0; i < 100; i++) { pool.emit({ x: 40, y: 40 }, 0xffffff, 50, 'shard'); pool.update(16); }
    expect(layer.children).toHaveLength(180); expect(layer.children).toEqual(sprites);
    pool.update(1000); expect(layer.children.every(c => !c.visible)).toBe(true);
    pool.destroy(); expect(layer.children).toHaveLength(0);
  });
  it('命中在185ms后发生，45ms顿帧结束后归位，回弹不改变初始缩放', async () => {
    const s = setup(), attacker = new Container(); s.board.addChild(attacker); attacker.position.set(20, 30); attacker.scale.set(.8);
    let hits = 0;
    const sequence = s.fx.playAttackSequence({ attacker, target: { x: 200, y: 100 }, damage: 5, onImpact: () => { hits++; } });
    await advance(s.fx, 180); expect(hits).toBe(0);
    await advance(s.fx, 20); expect(hits).toBe(1);
    const hitX = attacker.x; await advance(s.fx, 20); expect(attacker.x).toBe(hitX);
    await advance(s.fx, 220); await sequence;
    expect(attacker.x).toBe(20); expect(attacker.y).toBe(30); expect(attacker.scale.x).toBe(.8); s.destroy();
  });
  it('真实45ms命中顿帧同时暂停粒子/跳字，结束后斩击与弹性数字继续', async () => {
    const s = setup(), attacker = new Container(), play = vi.spyOn(s.sound, 'play'); s.board.addChild(attacker);
    const job = s.fx.playAttackSequence({ attacker, target: { x: 200, y: 100 }, damage: 9, onImpact: () => s.fx.hit({ x: 200, y: 100 }, 9) });
    await advance(s.fx, 200); expect(s.fx.isHitStopped).toBe(true); expect(play).toHaveBeenCalledWith('slash');
    const active = s.layer.children.find(c => c.visible && c.x === 200 && c.y === 100)!; const y = active.y;
    await advance(s.fx, 20); expect(active.y).toBe(y); expect(s.fx.isHitStopped).toBe(true);
    await advance(s.fx, 30); expect(s.fx.isHitStopped).toBe(false); await advance(s.fx, 400); await job; s.destroy();
  });
  it('省电模式粒子数量减半，重砸保留基础冲击波并释放对象', async () => {
    const s = setup(); s.fx.setVisualOptions({ quality: 'eco' });
    s.fx.particles.emit({ x: 10, y: 20 }, 0xffffff, 20); expect(s.layer.children.filter(c => c.visible && c.x === 10)).toHaveLength(10);
    s.fx.particles.clear(); const baseline = s.layer.children.length;
    s.fx.summon({ x: 100, y: 300 }, false, undefined, true); expect(s.layer.children.length).toBe(baseline + 1);
    await advance(s.fx, 700); expect(s.layer.children.length).toBe(baseline); s.destroy();
  });
  it('抽牌从右侧沿弧线飞入精确扇形位置，取消同样恢复落位', async () => {
    const s = setup(), card = new Container(); s.board.addChild(card);
    const job = s.fx.drawCard(card, { x: 450, y: 600 }, { x: 120, y: 740 }, .1);
    expect(card.x).toBe(450); await advance(s.fx, 90); expect(card.x).toBeGreaterThan(120); expect(card.y).toBeLessThan(700);
    await advance(s.fx, 90); await job; expect(card.position).toMatchObject({ x: 120, y: 740 }); expect(card.rotation).toBe(.1);
    const next = s.fx.drawCard(card, { x: 450, y: 600 }, { x: 200, y: 740 }, -.1); s.fx.cancel(); await next;
    expect(card.x).toBe(200); expect(card.scale.x).toBe(1); s.destroy();
  });
  it('命中前取消会恢复攻击者并结清Promise，不触发伤害', async () => {
    const s = setup(), attacker = new Container(); s.board.addChild(attacker); attacker.position.set(12, 24);
    let hits = 0;
    const promise = s.fx.playAttackSequence({ attacker, target: { x: 200, y: 100 }, damage: 3, onImpact: () => hits++ });
    await advance(s.fx, 40); s.fx.cancel(); await promise;
    expect(hits).toBe(0); expect(attacker.position.x).toBe(12); expect(attacker.position.y).toBe(24); s.destroy();
  });
  for (const defId of ['spell_destroy_5', 'spell_aoe_freeze_4', 'spell_big_burst_6', 'spell_instant_rollback_2', 'spell_cryo_shatter_4']) {
    it(`${defId} 卸载时结清Promise并停止后续阶段`, async () => {
      const s = setup();
      const promise = s.fx.spell(defId, { x: 10, y: 400 }, { x: 100, y: 100 }, { x: 150, y: 200 }, 390);
      await advance(s.fx, 20); s.destroy(); await expect(promise).resolves.toBeUndefined(); s.fx.destroy();
    });
  }
  it('跳字、震动、白闪和横幅在销毁后无等待任务', async () => {
    const s = setup(), flashLayer = new Graphics(); s.layer.addChild(flashLayer);
    s.fx.hit({ x: 100, y: 100 }, 4, { flashLayer }); s.fx.buff({ x: 100, y: 100 }, 2, 2);
    const banner = s.fx.banner('你的回合', { x: 100, y: 100 }, 220);
    await advance(s.fx, 20); s.destroy(); await expect(banner).resolves.toBe(false);
    expect(s.board.destroyed).toBe(true);
  });
  it('1.5 倍速缩短动画实际耗时，关闭震屏时位置始终保持原位', async () => {
    const s = setup(); s.fx.setVisualOptions({ speedMultiplier: 1.5, screenShake: false });
    let progress = 0; const job = s.fx.animate(300, t => { progress = t; });
    s.fx.shake(9); await advance(s.fx, 190); expect(progress).toBeCloseTo(.95); expect(s.board.x).toBe(0);
    await advance(s.fx, 10); await expect(job).resolves.toBe(true); expect(progress).toBe(1); s.destroy();
  });
  it('大卡落地从1.35回弹，重震动发声；取消后恢复缩放、拒绝摇晃和白闪', async () => {
    const s = setup(), target = new Container(), flashLayer = new Graphics(); s.board.addChild(target, flashLayer);
    const haptic = vi.spyOn(s.sound, 'haptic'), play = vi.spyOn(s.sound, 'play');
    s.fx.summon({ x: 20, y: 30 }, true, target, true); expect(target.scale.x).toBe(1.35);
    await advance(s.fx, 80); expect(play).not.toHaveBeenCalledWith('playHeavy', expect.anything());
    await advance(s.fx, 10);
    expect(haptic).toHaveBeenCalledWith('heavy'); expect(play).toHaveBeenCalledWith('playHeavy', { comboIndex: 0 });
    s.fx.reject(target); s.fx.flash({ flashLayer }); await advance(s.fx, 70); s.fx.cancel(); await Promise.resolve();
    expect(target.scale.x).toBe(1); expect(target.rotation).toBe(0); expect(flashLayer.alpha).toBe(0); s.destroy();
  });
  it.each(['titanium-bronze', 'cyber-cyan'] as const)('%s 战场气泡的侧尾和下尾沿用主体的深底与 1px 圆角描边', visualTheme => {
    const s = setup(), layout = computeLayout(1280, 800);
    s.fx.setVisualOptions({ visualTheme });
    const stroke = vi.spyOn(Graphics.prototype, 'stroke'), fill = vi.spyOn(Graphics.prototype, 'fill');
    for (const above of [false, true]) {
      stroke.mockClear(); fill.mockClear();
      s.fx.showBossSpeech('选择目标', above ? layout.playerHero : layout.enemyHero, layout.width, 1800, above, layout);
      const ink = above ? (visualTheme === 'titanium-bronze' ? 0x171822 : 0x081825) : 0x211021;
      expect(fill.mock.calls[0][0]).toBe(ink);
      expect(stroke.mock.calls[0][0]).toMatchObject({ width: 1, join: 'round' });
    }
    s.destroy();
  });

  it.each([[390, 844], [402, 714]])('竖屏 %i×%i 己方气泡的尾尖在头像上方，收起动作保留敌方气泡', async (width, height) => {
    const s = setup(), l = computeLayout(width, height);
    s.fx.showBossSpeech('这次，轮到我们接管战场。', l.playerHero, l.width, 2200, true, l);
    await advance(s.fx, 200);
    const speech = s.layer.children.find(v => v instanceof Container && v.children.some(c => c instanceof Text && c.text.startsWith('这次')))!;
    expect(speech.visible).toBe(true);
    expect(s.fx.playerSpeechVisible).toBe(true);
    expect(speech.y + speech.getLocalBounds().minY).toBeGreaterThan(l.playerSlots[0].y + l.unitHeight / 2);
    expect(speech.y + speech.getLocalBounds().maxY).toBeLessThan(l.playerHero.y - l.heroRadius);
    s.fx.dismissPlayerSpeech();
    expect(s.fx.playerSpeechVisible).toBe(false);
    await advance(s.fx, 200);
    expect(speech.visible).toBe(false);
    s.fx.showBossSpeech('还没结束', l.enemyHero, l.width, 2200, false, l);
    s.fx.dismissPlayerSpeech();
    expect(speech.visible).toBe(true);
    s.destroy();
  });

  it('Boss 气泡按字数自适应停留且不受 1.5 倍速缩水；新气泡即时覆盖且销毁不残留', async () => {
    const s = setup(); s.fx.setVisualOptions({ speedMultiplier: 1.5 });
    s.fx.showBossSpeech('开场台词', { x: 195, y: 100 }, 390);
    const speech = s.layer.children.find(v => v instanceof Container && v.children.some(c => 'text' in c && c.text === '开场台词'))!;
    // 默认按字数至少停留 2800ms，开启 1.5× 倍速后经过 2400ms 真实时间仍全亮可读
    await advance(s.fx, 2400); expect(speech.visible).toBe(true); expect(speech.alpha).toBeCloseTo(1, 2);
    await advance(s.fx, 500); expect(speech.visible).toBe(false);
    s.fx.showBossSpeech('技能台词', { x: 195, y: 100 }, 390); await advance(s.fx, 1000); s.fx.showBossSpeech('第二阶段', { x: 195, y: 100 }, 390);
    await advance(s.fx, 500); expect(speech.visible).toBe(true); s.destroy();
  });
  it('致命演出有短暂慢动作并触发胜利震动；连击向音频传递伤害和索引', async () => {
    const s = setup(), play = vi.spyOn(s.sound, 'play'), haptic = vi.spyOn(s.sound, 'haptic');
    s.fx.hit({ x: 20, y: 30 }, 2); s.fx.hit({ x: 20, y: 30 }, 7);
    expect(play).toHaveBeenLastCalledWith('hit', { damage: 7, comboIndex: 1 });
    s.fx.finisher({ x: 20, y: 30 }); expect(haptic).toHaveBeenCalledWith('victory');
    let t = 0; const job = s.fx.animate(100, p => { t = p; }); await advance(s.fx, 60); expect(t).toBe(0);
    await advance(s.fx, 200); expect(t).toBeCloseTo(.8);
    await advance(s.fx, 100); await job; expect(t).toBe(1); s.destroy();
  });

});

it('连续发射和高画质切入省电后，活跃粒子及复用游标始终限制在前90个', () => {
  const layer = new Container(), pool = new ParticlePool(renderer, layer);
  pool.emit({ x: 1, y: 1 }, 0xffffff, 180);
  expect(layer.children.filter(c => c.visible)).toHaveLength(180);
  pool.setQuality('eco');
  expect(layer.children.filter(c => c.visible)).toHaveLength(90);
  for (let i = 0; i < 20; i++) pool.emit({ x: i + 5, y: 3 }, 0xffffff, 300);
  expect(layer.children.filter(c => c.visible)).toHaveLength(90);
  expect(layer.children.slice(90).every(c => !c.visible && c.x === 1)).toBe(true);
  pool.setQuality('high'); pool.emit({ x: 10, y: 10 }, 0xffffff, 180);
  expect(layer.children.filter(c => c.visible)).toHaveLength(180);
  pool.destroy(); layer.destroy();
});

it('护甲、碎冰、重砸和遗物提示生命周期有限；粒子遥测与90上限一致', async () => {
  const s = setup(), play = vi.spyOn(s.sound, 'play'), haptic = vi.spyOn(s.sound, 'haptic');
  s.fx.setVisualOptions({ quality: 'eco' }); s.fx.setRelicPosition({ x: 195, y: 80 });
  const baseline = s.layer.children.length;
  s.fx.armorGain({ x: 100, y: 300 }); s.fx.shatter({ x: 100, y: 200 }, 8); s.fx.heavySlam({ x: 150, y: 300 });
  s.fx.relicPulse('染色护符 · 触发');
  expect(s.fx.isHitStopped).toBe(true); expect(s.fx.particles.activeCount()).toBeGreaterThan(0); expect(s.fx.particles.activeCount()).toBeLessThanOrEqual(90);
  expect(play.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining(['armorGain', 'shatter', 'playHeavy'])); expect(haptic).toHaveBeenCalledWith('heavy');
  await advance(s.fx, 1900); expect(s.fx.particles.activeCount()).toBe(0); expect(s.layer.children.length).toBe(baseline);
  s.fx.relicPulse('第二次触发'); s.fx.cancel(); await Promise.resolve();
  expect(s.layer.children.filter(c => c instanceof Container && c.visible && c.children.some(t => 'text' in t && t.text === '第二次触发'))).toHaveLength(0);
  s.destroy();
});

it.each(['coreHighlight', 'finisher', 'heavySlam'] as const)('%s freezes presentation for 60ms at every playback speed', async kind => {
  const s = setup(); s.fx.setVisualOptions({ speedMultiplier: 3 });
  s.fx[kind]({ x: 100, y: 150 }); let progress = 0;
  const job = s.fx.animate(100, t => { progress = t; });
  await advance(s.fx, 50); expect(progress).toBe(0); expect(s.fx.isHitStopped).toBe(true);
  await advance(s.fx, 10); expect(s.fx.isHitStopped).toBe(false); expect(progress).toBe(0);
  await advance(s.fx, 500); await job; expect(progress).toBe(1); s.destroy();
});

it.each([
  [1280, 800, 0, 0, 0], [1280, 600, 0, 0, 0], [390, 844, 0, 0, 0], [320, 700, 0, 0, 0],
  [393, 852, 59, 34, 0], [844, 390, 0, 21, 44], [667, 375, 0, 21, 0],
])('Boss 台词在 %sx%s 避开意图、血量、牌堆和敌方卡面', (width, height, top, bottom, side) => {
  const s = setup(), l = computeLayout(width, height, 8, { top, bottom, left: side, right: side });
  const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  const protectedRects: Rect[] = [l.enemyIntent, l.drawPile, l.discardPile,
    { x: l.enemyHero.x - 30, y: l.enemyHero.y + l.heroRadius - 7, width: 60, height: 60 },
    ...[...l.enemySlots, ...l.playerSlots].map(p => ({ x: p.x - l.unitWidth / 2, y: p.y - l.unitHeight / 2, width: l.unitWidth, height: l.unitHeight })),
  ];
  const quotes = Object.values(theme.encounters).flatMap(e => [e.introQuote, e.skillQuote, e.phaseTwoQuote, ...(e.tapQuips ?? [])]).filter((q): q is string => !!q);
  for (const quote of quotes) {
    s.fx.showBossSpeech(quote, l.enemyHero, l.width, 1800, false, l);
    const speech = s.layer.children.find(c => c instanceof Container && c.visible && c.children.some(v => v instanceof Text && v.text.replace(/\s+/g, '') === quote.replace(/\s+/g, '')))!;
    // 用完整布局边界覆盖入场偏移，包含曲线尾尖的描边。
    const speechText = (speech as Container).children.find((c): c is Text => c instanceof Text)!;
    if (l.compactLandscape) expect(Number(speechText.style.fontSize) * speechText.scale.y, quote).toBeGreaterThanOrEqual(10);
    const bounds = speech.getLocalBounds(), rect = { x: speech.x + bounds.x, y: speech.y + bounds.y, width: bounds.width, height: bounds.height };
    expect(rect.x, quote).toBeGreaterThanOrEqual(side / l.scale);
    expect(rect.x + rect.width, quote).toBeLessThanOrEqual(l.width - side / l.scale);
    expect(rect.y, quote).toBeGreaterThanOrEqual(l.hud.height);
    for (const obstacle of protectedRects) expect(overlaps(rect, obstacle), `${quote}: ${JSON.stringify({ rect, obstacle })}`).toBe(false);
  }
  s.destroy();
});

it('程序化特效纹理高清烘焙且大屏 vfxScale 按布局平滑放大，残影跟随真实卡牌尺寸', async () => {
  const frames: Array<{ w: number; h: number }> = [];
  const spyRenderer = {
    generateTexture: ({ frame }: { frame: { width: number; height: number } }) => {
      frames.push({ w: frame.width, h: frame.height });
      return new Texture({ source: new TextureSource({ width: frame.width, height: frame.height }) });
    },
  } as unknown as Renderer;
  const layer = new Container(), board = new Container(), sound = new SoundEngine();
  const fx = new Effects(spyRenderer, layer, board, sound);
  // ParticlePool 3 张 128×128，Effects 的暗角、闪光、圆环与六边形各一张 256×256
  expect(frames).toEqual([
    { w: 128, h: 128 }, { w: 128, h: 128 }, { w: 128, h: 128 },
    { w: 256, h: 256 }, { w: 256, h: 256 }, { w: 256, h: 256 }, { w: 256, h: 256 },
  ]);

  const phonePortrait = computeLayout(390, 844, 5);
  const phoneLandscape = computeLayout(844, 390, 5);
  const desktop = computeLayout(1440, 900, 5);
  expect(computeVfxScale(phonePortrait)).toBe(1);
  expect(computeVfxScale(phoneLandscape)).toBe(1);
  expect(computeVfxScale(desktop)).toBeGreaterThanOrEqual(1.35);
  expect(computeVfxScale(desktop)).toBeLessThanOrEqual(1.65);

  // 对比手机端与 PC 大屏冲击波直径和残影尺寸
  fx.setLayout(phonePortrait);
  expect(fx.getVfxScale()).toBe(1);
  const beforePhone = layer.children.length;
  fx.wave({ x: 200, y: 200 }, 0x38f2e6, 100);
  const phoneWave = layer.children[beforePhone]!;
  fx.update(170);
  const phoneWaveSize = phoneWave.width;
  await advance(fx, 300);

  fx.setLayout(desktop);
  expect(fx.getVfxScale()).toBeGreaterThan(1.4);
  const beforePc = layer.children.length;
  fx.wave({ x: 600, y: 400 }, 0x38f2e6, 100);
  const pcWave = layer.children[beforePc]!;
  fx.update(170);
  expect(pcWave.width).toBeGreaterThan(phoneWaveSize * 1.35);
  await advance(fx, 300);

  // 冲锋残影跟随桌面真实 unitWidth × unitHeight（约 116×145），不再停留在 64×86
  const attacker = new Container(); board.addChild(attacker); attacker.position.set(300, 500);
  const roundRect = vi.spyOn(Graphics.prototype, 'roundRect');
  const job = fx.playAttackSequence({ attacker, target: { x: 600, y: 260 }, damage: 6, onImpact: () => {} });
  expect(roundRect).toHaveBeenCalledWith(-desktop.unitWidth / 2, -desktop.unitHeight / 2, desktop.unitWidth, desktop.unitHeight, expect.any(Number));
  await advance(fx, 450); await job;
  fx.destroy(); layer.destroy({ children: true }); board.destroy({ children: true }); sound.destroy();
});

it.each(['spell_instant_rollback_2', 'spell_aoe_freeze_4'])('%s 完播与取消均释放法阵，省电模式跳过法阵', async id => {
  const s = setup(), point = { x: 90, y: 130 };
  const graphics = () => s.layer.children.filter(node => node instanceof Graphics).length;
  const initial = graphics();
  for (const cancel of [true, false]) {
    const done = s.fx.spell(id, point, point, point, 390);
    await advance(s.fx, 40);
    expect(graphics()).toBe(initial + 1);
    if (cancel) s.fx.cancel();
    await advance(s.fx, 600);
    await done;
    expect(graphics()).toBe(initial);
  }
  s.fx.setVisualOptions({ quality: 'eco' });
  const done = s.fx.spell(id, point, point, point, 390);
  expect(graphics()).toBe(initial);
  await advance(s.fx, 600);
  await done;
  s.destroy();
});

it.each([[667, 375], [844, 390], [320, 700], [320, 844], [375, 812]])('敌方对白在 %sx%s 保持文字原始比例', (width, height) => {
  // 常规测试用平均字宽模拟拉丁字母。这里按全角中文换行，并计入 Pixi 实际使用的行高。
  vi.mocked(CanvasTextMetrics.measureText).mockImplementation((text, style) => {
    const size = Number(style.fontSize), lineHeight = style.lineHeight || size;
    const perLine = Math.max(1, Math.floor(style.wordWrapWidth / size));
    const lines = text.split('\n').flatMap(seg =>
      Array.from({ length: Math.max(1, Math.ceil(seg.length / perLine)) }, (_, i) => seg.slice(i * perLine, (i + 1) * perLine)),
    );
    const widths = lines.map(line => line.length * size), maxWidth = Math.max(0, ...widths);
    return new CanvasTextMetrics(text, style, maxWidth, lineHeight * lines.length, lines, widths, lineHeight, maxWidth,
      { ascent: size, descent: 0, fontSize: size });
  });
  const s = setup(), l = computeLayout(width, height);
  const quotes = new Set(Object.keys(theme.encounters).flatMap(voiceTextsForRole));
  expect(quotes.size).toBeGreaterThan(0);
  for (const quote of quotes) {
    s.fx.showBossSpeech(quote, l.enemyHero, l.width, 1800, false, l);
    const bubble = s.layer.children.find(c => c instanceof Container && c.children.some(v => v instanceof Text && v.text.replace(/\s+/g, '') === quote.replace(/\s+/g, ''))) as Container;
    const text = bubble.children.find((v): v is Text => v instanceof Text)!;
    expect([text.scale.x, text.scale.y], quote).toEqual([1, 1]);
    expect(text.height, quote).toBeLessThan(bubble.getLocalBounds().height);
  }
  s.destroy();
});

it('回合横幅和遗物提示使用双倍采样并对齐像素', () => {
  const s = setup();
  void s.fx.banner('你的回合', { x: 100, y: 100 }, 220);
  s.fx.relicPulse('护符触发');
  const labels = s.layer.children.flatMap(child => [child, ...child.children]).filter(child => child instanceof Text);
  for (const text of ['你的回合', '护符触发']) {
    expect(labels.find(label => label.text === text)).toMatchObject({ resolution: 2, roundPixels: true });
  }
  s.destroy();
});

it('对白停稳后使用整数位置与原始比例，深底小字使用双倍采样并去掉描边', async () => {
  const s = setup(), layout = computeLayout(393, 852, 3);
  const quote = '机房温度正常。';
  s.fx.showBossSpeech(quote, { x: 196.5, y: 140.5 }, layout.width, 2200, false, layout);
  await advance(s.fx, 180);
  const bubble = s.layer.children.find(c => c instanceof Container && c.children.some(v => v instanceof Text && v.text === quote)) as Container;
  const label = bubble.children.find((child): child is Text => child instanceof Text)!;
  expect(label.resolution).toBe(2);
  expect(label.roundPixels).toBe(true);
  expect(label.style.fontWeight).toBe('600');
  expect(label.style.stroke).toBeFalsy();
  expect([bubble.x, bubble.y].every(Number.isInteger)).toBe(true);
  expect([bubble.scale.x, bubble.scale.y]).toEqual([1, 1]);
  s.destroy();
});

it.each(['spell_cryo_shatter_4', 'spell_aoe_freeze_4'])('%s 只向实际目标扩散冰霜，施法与命中都使用冰系声效', async id => {
  const s = setup(), play = vi.spyOn(s.sound, 'play'), lightning = vi.spyOn(s.fx, 'aoeLightning');
  const targets = [{ x: 50, y: 165 }, { x: 225, y: 165 }];
  const job = s.fx.spell(id, { x: 150, y: 300 }, undefined, { x: 150, y: 165 }, 390, targets);
  await advance(s.fx, 150);
  expect(s.fx.isHitStopped).toBe(true);
  expect(lightning).not.toHaveBeenCalled();
  expect(play.mock.calls.map(([kind]) => kind)).toEqual(['freeze', 'shatter']);
  for (const point of targets) expect(s.layer.children.some(child => child.x === point.x && child.y === point.y)).toBe(true);
  await advance(s.fx, 800);
  await job;
  s.destroy();
});

it('三拍传说按战场时钟推进，跳过不会补播尾拍，关闭震屏时暗角和闪光保持隐藏', async () => {
  const s = setup(), play = vi.spyOn(s.sound, 'play'), p = { x: 180, y: 260 };
  const tones = () => play.mock.calls.filter(([kind]) => kind === 'triad').length;
  s.fx.setVisualOptions({ screenShake: false });
  s.fx.highlightCard('spell_tcc_combo_5', p, true);
  expect(tones()).toBe(1);
  await advance(s.fx, 80); expect(tones()).toBe(2);
  expect(s.layer.children[0].alpha).toBe(0);
  s.fx.cancel();
  await advance(s.fx, 350);
  expect(tones()).toBe(2);
  s.fx.highlightCard('spell_tcc_combo_5', p, true);
  await advance(s.fx, 200);
  expect(tones()).toBe(5);
  expect(s.board.position).toMatchObject({ x: 0, y: 0 });
  s.destroy();
});

it.each([
  ['unit_rush_big_5_5_3', 'slash', 4.5, 'shard'],
  ['enemy_lock_table_tx_4_2_6', 'armorGain', 3.5, 'burst'],
  ['unit_death_buff_4_3_4', 'hit', 4, 'arc'],
  ['unit_onplay_heal_4_3_4', 'gadgetScope', 2.5, 'rise'],
] as const)('史诗 %s 在图形交汇时同步发声、扩散与轻震，强度低于传说', async (id, sound, power, particle) => {
  const s = setup(), p = { x: 213, y: 312 }, count = s.layer.children.length;
  const play = vi.spyOn(s.sound, 'play'), shake = vi.spyOn(s.fx, 'shake');
  const emit = vi.spyOn(s.fx.particles, 'emit'), wave = vi.spyOn(s.fx, 'wave');
  expect(theme.cards[id].rarity).toBe('epic');
  s.fx.highlightCard(id, p, false);
  await advance(s.fx, 120);
  expect(play).not.toHaveBeenCalled();
  expect(shake).not.toHaveBeenCalled();
  await advance(s.fx, 80);
  expect(s.layer.children[0].alpha).toBe(0);
  expect(s.layer.children[1].visible).toBe(true);
  expect(emit).toHaveBeenCalledWith(p, 0xe4a7ff, 12, particle);
  expect(wave).toHaveBeenCalledExactlyOnceWith(p, 0xe4a7ff, 64, false, sound === 'armorGain');
  expect(play).toHaveBeenCalledExactlyOnceWith(sound);
  expect(shake).toHaveBeenCalledExactlyOnceWith(power);
  expect(s.fx.isHitStopped).toBe(false);
  await advance(s.fx, 700);
  expect(s.layer.children).toHaveLength(count);
  s.fx.highlightCard('unit_gc_reaper_5_4_4', p, true);
  await advance(s.fx, 180);
  expect(shake.mock.calls[1][0]).toBeGreaterThan(power);
  s.destroy();
});

it('跳过史诗演出会取消尚未交汇的声画反馈', async () => {
  const s = setup(), play = vi.spyOn(s.sound, 'play'), shake = vi.spyOn(s.fx, 'shake');
  s.fx.highlightCard('unit_rush_big_5_5_3', { x: 100, y: 100 }, false);
  await advance(s.fx, 90);
  s.fx.cancel();
  await advance(s.fx, 500);
  expect(play).not.toHaveBeenCalled();
  expect(shake).not.toHaveBeenCalled();
  s.destroy();
});

it.each([[390, 844], [844, 390]])('无装置的 %i×%i 棋盘可播放并回收涡轮与示波器', async (width, height) => {
  const s = setup(), l = computeLayout(width, height), count = s.layer.children.length;
  const play = vi.spyOn(s.sound, 'play'), shake = vi.spyOn(s.fx, 'shake');
  s.fx.setLayout(l);
  s.fx.gadgetTurbine(l.center, 'hologram');
  await advance(s.fx, 150);
  expect(s.layer.children.length).toBeGreaterThan(count);
  await advance(s.fx, 650);
  expect(s.layer.children).toHaveLength(count);
  s.fx.gadgetScope(l.center, 'hologram');
  await advance(s.fx, 150);
  expect(s.layer.children.length).toBeGreaterThan(count);
  expect(play.mock.calls.map(([name]) => name)).toEqual(['gadgetFan', 'gadgetScope']);
  expect(shake.mock.calls).toEqual([[3.5], [2.5]]);
  await advance(s.fx, 550);
  expect(s.layer.children).toHaveLength(count);
  expect(s.fx.particles.activeCount()).toBe(0);
  s.destroy();
});

it.each(['eco', 'reduced', 'shakeOff'])('%s 下史诗与装置保留音效，关闭震屏和闪光', async option => {
  const s = setup(), p = { x: 180, y: 210 };
  const play = vi.spyOn(s.sound, 'play'), haptic = vi.spyOn(s.sound, 'haptic');
  vi.stubGlobal('matchMedia', () => ({ matches: option === 'reduced' }));
  try {
    s.fx.setVisualOptions({ screenShake: option !== 'shakeOff', quality: option === 'eco' ? 'eco' : 'high' });
    s.fx.gadgetTurbine(p, 'overload');
    s.fx.gadgetScope(p, 'alarm');
    s.fx.highlightCard('unit_death_buff_4_3_4', p, false);
    for (let i = 0; i < 12; i++) {
      await advance(s.fx, 20);
      expect(s.board.position).toMatchObject({ x: 0, y: 0 });
      expect(s.layer.children[1].visible).toBe(false);
    }
    expect(play.mock.calls.map(([kind]) => kind)).toEqual(['gadgetFan', 'gadgetZap', 'gadgetScope', 'hit']);
    expect(haptic).not.toHaveBeenCalled();
  } finally { s.destroy(); vi.unstubAllGlobals(); }
});

it.each([[844, 390], [667, 375]])('横屏 %i×%i 敌方气泡右侧尾尖路径严格单调不自交，长狂躁台词单行不越界', (width, height) => {
  const s = setup(), l = computeLayout(width, height, 8, { top: 0, bottom: 21, left: width === 844 ? 44 : 0, right: width === 844 ? 44 : 0 });
  const lineTo = vi.spyOn(Graphics.prototype, 'lineTo');
  const quadTo = vi.spyOn(Graphics.prototype, 'quadraticCurveTo');
  const longQuote = '警告！检测到人类玩家发起无意义高频点击攻击！';
  s.fx.showBossSpeech(longQuote, l.enemyHero, l.width, 2200, false, l);
  // 首段圆角终点 y = cr - b 必须 <= 尾尖上根 y = -th；尾尖下根 y = th 必须 <= 下圆角起点 y = b - cr
  const topCornerEndY = quadTo.mock.calls[0][3];
  const tailStartY = lineTo.mock.calls[1][1];
  const bottomCornerStartY = lineTo.mock.calls[2][1];
  expect(topCornerEndY).toBeLessThanOrEqual(tailStartY);
  expect(tailStartY).toBeLessThan(0);
  expect(bottomCornerStartY).toBeGreaterThanOrEqual(-tailStartY);
  const speech = s.layer.children.find(c => c instanceof Container && c.visible && c.children.some(v => 'text' in v && v.text === longQuote)) as Container;
  const bounds = speech.getLocalBounds();
  const enemyBottom = l.enemySlots[0].y + l.unitHeight / 2;
  const playerTop = l.playerSlots[0].y - l.unitHeight / 2;
  expect(speech.y + bounds.minY).toBeGreaterThan(enemyBottom);
  expect(speech.y + bounds.maxY).toBeLessThan(playerTop);
  s.destroy();
});

it('中文对白避头尾折行杜绝行首标点与尾行孤立句号', () => {
  const cases = [
    ['这波压制力，对面错误日志都要写不下了。', 242, 13],
    ['联调环境而已，顺便扫下入口。', 102, 11],
    ['稳住阵脚，一切尽在掌握！', 110, 11],
  ] as const;
  for (const [text, wrapW, size] of cases) {
    const wrapped = wrapSpeechKinsoku(text, wrapW, size);
    const lines = wrapped.split('\n');
    expect(wrapped.replace(/\n/g, '')).toBe(text);
    for (const line of lines) {
      expect(line).not.toMatch(/^[，。！？；：、）】》」』,.!?;:]/);
    }
    if (lines.length > 1) {
      expect(lines[lines.length - 1].length).toBeGreaterThanOrEqual(2);
      expect(lines[lines.length - 1]).not.toMatch(/^[，。！？；：、,.!?;:]+$/);
    }
  }
});

it.each([
  [844, 390, 0, 0],
  [844, 390, 21, 44],
  [667, 375, 21, 0],
  [932, 430, 21, 44],
])('紧凑横屏 %i×%i 我方对白落于双排走廊并严格避开结束回合、算力与弃牌堆', (width, height, bottom, side) => {
  const s = setup(), l = computeLayout(width, height, 8, { top: 0, bottom, left: side, right: side });
  const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  const quote = '这波压制力，对面错误日志都要写不下了。';
  s.fx.showBossSpeech(quote, l.playerHero, l.width, 2200, true, l);
  expect(s.fx.playerSpeechVisible).toBe(true);
  const speech = s.layer.children.find(c => c instanceof Container && c.visible && c.children.some(v => v instanceof Text && v.text.replace(/\n/g, '') === quote)) as Container;
  const b = speech.getLocalBounds();
  const rect: Rect = { x: speech.x + b.x, y: speech.y + b.y, width: b.width, height: b.height };
  const protectedRects: Rect[] = [
    l.controls, l.discardPile, l.drawPile,
    ...l.enemySlots.map(p => ({ x: p.x - l.unitWidth / 2, y: p.y - l.unitHeight / 2, width: l.unitWidth, height: l.unitHeight })),
    ...l.playerSlots.map(p => ({ x: p.x - l.unitWidth / 2, y: p.y - l.unitHeight / 2, width: l.unitWidth, height: l.unitHeight })),
  ];
  for (const obs of protectedRects) expect(overlaps(rect, obs), JSON.stringify({ rect, obs })).toBe(false);
  s.destroy();
});
