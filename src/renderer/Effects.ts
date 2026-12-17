import { Container, Graphics, Rectangle, Sprite, Texture, type Renderer, type Text } from 'pixi.js';
import type { BoardLayout, Point } from './Layout';
import { CYBER_A_TOKENS, DEFAULT_VISUAL_THEME, getVisualTokens, type VisualThemeId } from '../themeTokens';
import { label } from './CardSprite';
import { polygon } from './CardArt';
import { CARDS_BY_ID } from '../engine/cards';
import { signatures, epicMotif, trajectory } from './CardPerformance';
import { CombatArt } from './CombatArt';
import { SoundEngine } from './Sound';
import { readableMessageMs } from './HeroQuips';

const palette = CYBER_A_TOKENS.pixi;

// 与 CombatArt 中双刃交汇、盾片闭合、第三环展开、星轨加速的时刻对应。
const epicImpacts = {
  blades: { at: 138, sound: 'slash', shake: 4.5, particle: 'shard' },
  aegis: { at: 186, sound: 'armorGain', shake: 3.5, particle: 'burst' },
  shock: { at: 166, sound: 'hit', shake: 4, particle: 'arc' },
  relay: { at: 154, sound: 'gadgetScope', shake: 2.5, particle: 'rise' },
} as const;

export function computeVfxScale(layout: Pick<BoardLayout, 'width' | 'portrait' | 'compactLandscape' | 'unitWidth'>): number {
  if (layout.portrait || layout.compactLandscape) return 1;
  const byUnit = layout.unitWidth / 64;
  const byWidth = layout.width / 820;
  return Math.max(1.35, Math.min(1.65, byUnit * .5 + byWidth * .38));
}

const KINSOKU_NO_START = /^[，。！？；：、）】》」』”’,.!?;:)\]…·]$/;
const KINSOKU_NO_END = /^[（【《「『“‘(\[]$/;

function speechCharWidth(ch: string, fontSize: number): number {
  if (ch === ' ') return fontSize * 0.34;
  if (/[\u0021-\u007e]/.test(ch)) return fontSize * 0.58;
  if (KINSOKU_NO_START.test(ch) || KINSOKU_NO_END.test(ch)) return fontSize * 0.68;
  return fontSize;
}

/** 按中文避头尾规则折行：禁止标点落于行首或前引号孤悬行尾，同时避免尾行残留孤字。 */
export function wrapSpeechKinsoku(text: string, wrapWidth: number, fontSize: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || wrapWidth <= fontSize * 2) return clean;
  const tokens: string[] = [];
  for (let i = 0; i < clean.length; ) {
    if (/[A-Za-z0-9_+-]/.test(clean[i])) {
      let j = i + 1;
      while (j < clean.length && /[A-Za-z0-9_+-]/.test(clean[j])) j++;
      tokens.push(clean.slice(i, j));
      i = j;
    } else {
      tokens.push(clean[i]);
      i++;
    }
  }
  const tokenW = (tok: string) => Array.from(tok).reduce((s, c) => s + speechCharWidth(c, fontSize), 0);
  const totalW = tokens.reduce((s, t) => s + tokenW(t), 0);
  if (totalW <= wrapWidth * 0.96) return clean;

  const lines: string[][] = [[]];
  let curW = 0;
  for (const tok of tokens) {
    const w = tokenW(tok);
    const cur = lines[lines.length - 1];
    if (cur.length === 0) {
      if (tok === ' ') continue;
      cur.push(tok);
      curW = w;
      continue;
    }
    if (KINSOKU_NO_START.test(tok)) {
      if (curW + w <= wrapWidth * 1.1) {
        cur.push(tok);
        curW += w;
      } else {
        const carry: string[] = [];
        while (cur.length > 1 && KINSOKU_NO_END.test(cur[cur.length - 1])) carry.unshift(cur.pop()!);
        if (cur.length > 1) carry.unshift(cur.pop()!);
        carry.push(tok);
        lines.push(carry);
        curW = carry.reduce((s, t) => s + tokenW(t), 0);
      }
      continue;
    }
    if (curW + w > wrapWidth) {
      const carry: string[] = [];
      while (cur.length > 1 && KINSOKU_NO_END.test(cur[cur.length - 1])) carry.unshift(cur.pop()!);
      if (tok !== ' ') carry.push(tok);
      lines.push(carry);
      curW = carry.reduce((s, t) => s + tokenW(t), 0);
    } else {
      cur.push(tok);
      curW += w;
    }
  }
  if (lines.length >= 2) {
    const last = lines[lines.length - 1];
    const prev = lines[lines.length - 2];
    const lastText = last.join('');
    if (lastText.length <= 2 && prev.length >= 4) {
      let moved = 0;
      while (moved < 2 && prev.length > 3) {
        const cand = prev[prev.length - 1];
        if (KINSOKU_NO_START.test(cand) && moved > 0) break;
        const nextLastW = last.reduce((s, t) => s + tokenW(t), 0) + tokenW(cand);
        if (nextLastW > wrapWidth) break;
        last.unshift(prev.pop()!);
        moved++;
        if (!KINSOKU_NO_START.test(last[0]) && last.join('').length >= 3) break;
      }
      while (prev.length > 1 && KINSOKU_NO_END.test(prev[prev.length - 1])) last.unshift(prev.pop()!);
    }
  }
  return lines.map(l => l.join('').trim()).filter(Boolean).join('\n');
}

interface Particle { sprite: Sprite; active: boolean; age: number; life: number; vx: number; vy: number; gravity: number; size: number; spin: number }
/** 固定 180 个 Sprite；发射与逐帧更新均复用记录和纹理，池满时复用最老粒子。 */
export class ParticlePool {
  private particles: Particle[] = [];
  private cursor = 0;
  private scale = 1;
  private vfxScale = 1;
  private activeLimit: number;
  setQuality(quality: 'high' | 'eco'): void {
    this.scale = quality === 'eco' ? .5 : 1;
    this.activeLimit = Math.min(this.capacity, quality === 'eco' ? 90 : 180);
    this.cursor %= this.activeLimit;
    // 切换画质立即回收池外粒子，连续发射也只复用当前上限内的记录。
    for (let i = this.activeLimit; i < this.particles.length; i++) {
      this.particles[i].active = false; this.particles[i].sprite.visible = false;
    }
  }
  setVfxScale(scale: number): void {
    if (Number.isFinite(scale) && scale > 0) this.vfxScale = Math.max(.5, Math.min(2.5, scale));
  }
  private dot: Texture;
  private shard: Texture;
  private arc: Texture;
  constructor(renderer: Renderer, layer: Container, readonly capacity = 180) {
    this.activeLimit = Math.min(capacity, 180);
    // 128×128 高清矢量烘焙，保证大屏放大粒子时边缘锐利无锯齿。
    const dot = new Graphics();
    for (let r = 48; r >= 8; r -= 8) dot.circle(64, 64, r).fill({ color: 0xffffff, alpha: r === 8 ? 1 : .1 });
    this.dot = renderer.generateTexture({ target: dot, frame: new Rectangle(0, 0, 128, 128) }); dot.destroy();
    const shard = new Graphics().poly([64, 0, 96, 56, 64, 128, 32, 68]).fill(0xffffff);
    this.shard = renderer.generateTexture({ target: shard, frame: new Rectangle(0, 0, 128, 128) }); shard.destroy();
    const arc = new Graphics().moveTo(16, 108).lineTo(60, 72).lineTo(40, 52).lineTo(108, 16)
      .stroke({ color: 0xffffff, width: 7 });
    this.arc = renderer.generateTexture({ target: arc, frame: new Rectangle(0, 0, 128, 128) }); arc.destroy();
    for (let i = 0; i < capacity; i++) {
      const sprite = new Sprite(this.dot); sprite.anchor.set(.5); sprite.visible = false; sprite.blendMode = 'add'; layer.addChild(sprite);
      this.particles.push({ sprite, active: false, age: 0, life: 0, vx: 0, vy: 0, gravity: 0, size: 0, spin: 0 });
    }
  }
  emit(point: Point, tint: number, count = 18, style: 'burst' | 'rise' | 'shard' | 'fountain' | 'arc' = 'burst'): void {
    const vs = this.vfxScale;
    for (let i = 0; i < Math.min(Math.ceil(count * this.scale), this.activeLimit); i++) {
      const p = this.particles[this.cursor++ % this.activeLimit], angle = Math.random() * Math.PI * 2;
      const speed = (55 + Math.random() * 190) * vs;
      p.active = true; p.age = 0; p.life = 280 + Math.random() * 300;
      p.vx = style === 'rise' ? (Math.random() - .5) * 40 * vs : Math.cos(angle) * speed;
      p.vy = style === 'rise' ? (-70 - Math.random() * 120) * vs : Math.sin(angle) * speed;
      p.gravity = (style === 'rise' ? -22 : style === 'fountain' ? 460 : 180) * vs;
      if (style === 'fountain') { p.vx = (Math.random() - .5) * 260 * vs; p.vy = (-200 - Math.random() * 260) * vs; }
      p.size = (style === 'arc' ? 16 + Math.random() * 18 : style === 'shard' ? 6 + Math.random() * 8 : 7 + Math.random() * 10) * vs;
      p.spin = (Math.random() - .5) * 8;
      p.sprite.texture = style === 'arc' ? this.arc : style === 'shard' ? this.shard : this.dot;
      p.sprite.position.set(point.x, point.y); p.sprite.tint = tint;
      p.sprite.width = p.sprite.height = p.size; p.sprite.alpha = 1; p.sprite.visible = true;
    }
  }
  update(ms: number): void {
    const dt = ms / 1000;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i]; if (!p.active) continue;
      p.age += ms;
      if (p.age >= p.life) { p.active = false; p.sprite.visible = false; continue; }
      p.vy += p.gravity * dt; p.sprite.x += p.vx * dt; p.sprite.y += p.vy * dt;
      p.sprite.rotation += p.spin * dt; p.sprite.alpha = 1 - p.age / p.life;
      const size = p.size * (1 - p.age / p.life * .65); p.sprite.width = p.sprite.height = size;
    }
  }
  activeCount(): number { let count = 0; for (const p of this.particles) if (p.active) count++; return count; }
  clear(): void { for (const p of this.particles) { p.active = false; p.sprite.visible = false; } }
  destroy(): void { for (const p of this.particles) p.sprite.destroy(); this.particles.length = 0; this.dot.destroy(true); this.shard.destroy(true); this.arc.destroy(true); }
}
interface Animation { age: number; duration: number; realTime?: boolean; update: (t: number) => void; resolve: (completed: boolean) => void }
interface FloatText { text: Text; busy: boolean }
export interface AttackSequenceOptions {
  attacker: Container; target: Point; damage: number;
  /** 在冲锋命中时结算表现，保证伤害、破盾、音效与命中帧一致。 */
  onImpact: () => void;
}
/** Promise 动画只由一个 Ticker 推进；destroy 会结清所有等待中的 Promise。 */
export class Effects {
  readonly particles: ParticlePool;
  private animations: Animation[] = [];
  private texts: FloatText[] = [];
  private ring: Texture;
  private hexRing: Texture;
  private disposed = false;
  private shakeLeft = 0;
  private shakeTotal = 0;
  private shakePower = 0;
  private bannerText = label('', 24);
  private bannerBack = new Graphics();
  private bannerToken = 0;
  private speedMultiplier = 1;
  private shakeEnabled = true;
  private slowLeft = 0;
  private hitstopLeft = 0;
  private hitstopResolve?: (completed: boolean) => void;
  get isHitStopped(): boolean { return this.hitstopLeft > 0; }
  private bannerLines = new Graphics();
  private comboIndex = 0;
  private lastHit = -Infinity;
  private elapsed = 0;
  private dim: Sprite;
  private dimToken = 0;
  private flashTex: Texture;
  private impactFlash: Sprite;
  private flashToken = 0;
  private viewport = { width: 1440, height: 900 };
  private vfxScale = 1;
  private eco = false;
  cardPitch = 0;
  private readonly art: CombatArt;
  private get reduced() { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; }
  get impactEnabled() { return this.shakeEnabled && !this.eco && !this.reduced; }
  press(target: Container) {
    if (this.reduced) return;
    void this.animate(165, t => { if (!target.destroyed) target.y = 3 * Math.sin(t * Math.PI * 1.25) * (1 - t); }, true)
      .then(() => { if (!target.destroyed) target.y = 0; });
  }
  private visualTheme = DEFAULT_VISUAL_THEME;
  private unitSize = { width: 64, height: 86 };
  private speech = new Container();
  private speechBack = new Graphics();
  private speechText = label('', 13, 0xf3f8ff, 'speech');
  private speechToken = 0;
  private dismissibleSpeech = false;
  private relic = new Container();
  private relicBack = new Graphics();
  private relicText = label('', 12, 0xd6fcff);
  private relicSweep = new Graphics();
  private relicToken = 0;
  private relicPoint: Point = { x: 195, y: 78 };
  constructor(renderer: Renderer, readonly layer: Container, private board: Container, readonly sound: SoundEngine) {
    this.particles = new ParticlePool(renderer, layer);
    this.art = new CombatArt(layer, (ms, frame) => this.animate(ms, frame));
    this.relicText.anchor.set(.5); this.relic.visible = false;
    this.relic.addChild(this.relicBack, this.relicSweep, this.relicText); layer.addChild(this.relic);
    // 一次烘焙外暗内亮的遮罩，施放时只更新位置、色调与透明度。
    const shade = new Graphics();
    for (let r = 13; r < 188; r += 5) shade.circle(128, 128, r).stroke({ width: 8, color: 0xffffff, alpha: Math.min(.8, (r - 13) / 130) });
    this.dim = new Sprite(renderer.generateTexture({ target: shade, frame: new Rectangle(0, 0, 256, 256) }));
    shade.destroy();
    this.dim.anchor.set(.5);
    this.dim.alpha = 0;
    layer.addChildAt(this.dim, 0);
    // 256×256 高清矢量烘焙，保证 Retina / 2K / 4K 大屏冲击波与闪光无损锐利。
    const fg = new Graphics();
    for (let r = 120; r >= 8; r -= 8) fg.circle(128, 128, r).fill({ color: 0xffffff, alpha: .028 + (120 - r) / 4 * .0022 });
    this.flashTex = renderer.generateTexture({ target: fg, frame: new Rectangle(0, 0, 256, 256) }); fg.destroy();
    this.impactFlash = new Sprite(this.flashTex);
    this.impactFlash.anchor.set(.5); this.impactFlash.blendMode = 'add';
    this.impactFlash.alpha = 0; this.impactFlash.visible = false;
    layer.addChildAt(this.impactFlash, 1);
    this.speechText.anchor.set(.5); this.speech.visible = false;
    this.speech.addChild(this.speechBack, this.speechText); layer.addChild(this.speech);
    const g = new Graphics();
    for (const [r, alpha, width] of [[116, .08, 36], [116, .25, 18], [116, 1, 5.5]]) g.circle(128, 128, r).stroke({ color: 0xffffff, alpha, width });
    this.ring = renderer.generateTexture({ target: g, frame: new Rectangle(0, 0, 256, 256) }); g.destroy();
    const hex = new Graphics();
    for (const [width, alpha] of [[22, .12], [7, 1]]) hex.poly(polygon(128, 128, 112)).stroke({ color: 0xffffff, width, alpha });
    this.hexRing = renderer.generateTexture({ target: hex, frame: new Rectangle(0, 0, 256, 256) }); hex.destroy();
    // 跳字按 46px 高清字号栅格化并经归一化缩放显示，PC 大屏放大仍保持清晰边缘。
    for (let i = 0; i < 20; i++) { const text = label('', 46); text.anchor.set(.5); text.visible = false; layer.addChild(text); this.texts.push({ text, busy: false }); }
    this.bannerText.anchor.set(.5); this.bannerLines.visible = this.bannerText.visible = this.bannerBack.visible = false;
    layer.addChild(this.bannerBack, this.bannerLines, this.bannerText);
  }
  setVisualOptions(opts: { screenShake?: boolean; speedMultiplier?: number; quality?: 'high' | 'eco'; visualTheme?: VisualThemeId }): void {
    if (opts.visualTheme) this.visualTheme = opts.visualTheme;
    if (opts.quality) {
      this.particles.setQuality(opts.quality);
      this.eco = opts.quality === 'eco';
    }
    if (opts.screenShake !== undefined) { this.shakeEnabled = opts.screenShake; if (!opts.screenShake) { this.shakeLeft = 0; this.shakePower = 0; this.board.position.set(0, 0); } }
    if (opts.speedMultiplier !== undefined && Number.isFinite(opts.speedMultiplier)) this.speedMultiplier = Math.max(.25, Math.min(3, opts.speedMultiplier));
  }
  setViewport(width: number, height: number): void {
    if (width > 0 && height > 0) this.viewport = { width, height };
  }
  setLayout(layout: Pick<BoardLayout, 'width' | 'height' | 'portrait' | 'compactLandscape' | 'unitWidth' | 'unitHeight'>): void {
    this.setViewport(layout.width, layout.height);
    this.vfxScale = computeVfxScale(layout);
    this.unitSize = { width: Math.max(32, layout.unitWidth), height: Math.max(44, layout.unitHeight) };
    this.particles.setVfxScale(this.vfxScale);
  }
  getVfxScale(): number { return this.vfxScale; }
  /** 复用单枚径向光晕实现全屏受击/爆发闪光，零逐帧分配。 */
  screenFlash(tint: number, peakAlpha = .24, duration = 260, origin?: Point): void {
    if (this.disposed || !this.impactEnabled) return;
    const token = ++this.flashToken;
    const size = Math.max(this.viewport.width, this.viewport.height) * 1.45;
    this.impactFlash.tint = tint;
    this.impactFlash.width = this.impactFlash.height = size;
    this.impactFlash.position.set(origin?.x ?? this.viewport.width / 2, origin?.y ?? this.viewport.height / 2);
    this.impactFlash.visible = true;
    void this.animate(duration, t => {
      if (token !== this.flashToken || this.impactFlash.destroyed) return;
      const curve = t < .18 ? t / .18 : Math.pow(1 - (t - .18) / .82, 1.8);
      this.impactFlash.alpha = peakAlpha * Math.max(0, curve);
    }).then(() => {
      if (token === this.flashToken && !this.impactFlash.destroyed) {
        this.impactFlash.alpha = 0;
        this.impactFlash.visible = false;
      }
    });
  }
  spotlight(width: number, height: number, center = { x: width / 2, y: height / 2 }, tint = 0x020612): void {
    if (this.disposed || !this.impactEnabled) return;
    const token = ++this.dimToken;
    this.dim.tint = tint;
    this.dim.position.copyFrom(center);
    this.dim.width = Math.max(center.x, width - center.x) * 2;
    this.dim.height = Math.max(center.y, height - center.y) * 2;
    void this.animate(220, t => {
      if (token === this.dimToken) this.dim.alpha = Math.sin(t * Math.PI) * .58;
    }).then(() => { if (token === this.dimToken && !this.dim.destroyed) this.dim.alpha = 0; });
  }
  /** 延迟的落锁、打击和音效统一使用战场时钟。快进或销毁时随动画取消。 */
  private after(ms: number, effect: () => void) {
    void this.wait(ms).then(done => { if (done && !this.disposed) effect(); });
  }
  hideSpeech(): void { this.speechToken++; this.speech.visible = false; }
  get playerSpeechVisible() { return this.dismissibleSpeech && this.speech.visible; }
  dismissPlayerSpeech(): void {
    if (this.playerSpeechVisible) this.hideSpeech();
  }
  showBossSpeech(text: string, point: Point, width: number, durationMs = readableMessageMs(text), above = false, layout?: BoardLayout): void {
    const token = ++this.speechToken, radius = layout?.heroRadius ?? 42;
    const playerPortrait = above && !!layout?.portrait;
    const compactPlayer = above && !!layout?.compactLandscape;
    this.dismissibleSpeech = playerPortrait || compactPlayer;
    const portraitSide = !above && (layout?.portrait ?? width < 760);
    const compactSide = !above && !!layout?.compactLandscape;
    const compactBand = compactSide || compactPlayer;
    const smallSpeech = portraitSide || compactBand;
    const fontSize = smallSpeech ? 11 : 13;
    const horizontalPadding = portraitSide ? 12 : compactBand ? 18 : 28;
    const left = (layout?.safeInsets.left ?? 0) / (layout?.scale ?? 1) + 12;
    const right = width - (layout?.safeInsets.right ?? 0) / (layout?.scale ?? 1) - 12;
    // 窄竖屏在弃牌堆和头像之间至少留出四个全角字与左右内边距，尾尖仍与头像分开。
    const start = portraitSide && layout ? Math.max(left, layout.discardPile.x + layout.discardPile.width + 8) : left;
    const compactRailLeft = compactBand && layout ? Math.min(layout.enemyIntent.x, layout.controls.x) : 0;
    const space = compactBand && layout ? compactRailLeft - start : point.x - radius - start;
    const gap = portraitSide ? Math.min(18, Math.max(12, space - 4 * fontSize - horizontalPadding)) : compactBand ? 14 : 18;
    // 矮横屏两排随从之间走廊宽阔，放宽气泡宽度上限，避免长句折行挤出 28px 走廊。
    const maxW = Math.min(playerPortrait ? 336 : compactBand ? 360 : 270, above && !compactPlayer ? right - start : space - gap);
    const wrapWidth = maxW - horizontalPadding;
    const formatted = wrapSpeechKinsoku(text, wrapWidth, fontSize);
    this.speechText.scale.set(1);
    this.speechText.text = formatted; this.speechText.style.fontSize = fontSize;
    this.speechText.style.lineHeight = portraitSide && wrapWidth < 5 * fontSize ? 13 : smallSpeech ? 14 : 18;
    this.speechText.style.wordWrap = true; this.speechText.style.breakWords = true;
    this.speechText.style.wordWrapWidth = wrapWidth;
    const w = Math.min(maxW, Math.max(88, Math.ceil(this.speechText.width) + horizontalPadding));
    const naturalHeight = this.speechText.height;
    // 矮横屏两侧没有足够宽的空白，气泡放入双方卡牌行之间的真实间距，上下各保留 2px 安全间隙。
    const enemyBottom = layout ? layout.enemySlots[0].y + layout.unitHeight / 2 : 0;
    const playerTop = layout ? layout.playerSlots[0].y - layout.unitHeight / 2 : 0;
    const margin = 6;
    const maxHeight = portraitSide && layout ? layout.enemyIntent.y - layout.hud.height - 2 * margin
      : compactBand ? playerTop - enemyBottom - 4 : Infinity;
    // 竖屏己方台词落在头像上方，压缩上下留白，给随从与血量铭牌留出空间。
    const h = playerPortrait ? Math.max(24, naturalHeight + 6)
      : Math.min(Math.max(44, naturalHeight + 20), Math.max(naturalHeight + 6, maxHeight));
    // 横屏两排卡之间容下 24px 高的气泡，收窄留白并保持 14px 行高无压缩。
    const textHeight = h - (compactBand || playerPortrait ? 6 : 8);
    if (naturalHeight > textHeight) this.speechText.scale.set(textHeight / naturalHeight);
    const sideTail = !above || compactPlayer;
    const x = Math.round(compactBand && layout ? compactRailLeft - gap - w / 2
      : sideTail ? point.x - radius - w / 2 - gap : Math.max(start + w / 2, Math.min(right - w / 2, point.x)));
    const y = Math.round(playerPortrait ? point.y - radius - 10 - h / 2
      : compactBand ? (enemyBottom + playerTop) / 2
      : above ? point.y - 88
      : portraitSide && layout ? Math.max(layout.hud.height + margin + h / 2, Math.min(point.y, layout.enemyIntent.y - margin - h / 2))
      : Math.max(point.y, (layout?.hud.height ?? 0) + 12 + h / 2));
    const colors = getVisualTokens(this.visualTheme).pixi, bronze = this.visualTheme === 'titanium-bronze';
    const isEnemy = !above;
    const tint = isEnemy ? colors.riftAlert : bronze ? colors.atkBorder : colors.riftCyan;
    const ink = isEnemy ? 0x211021 : bronze ? 0x171822 : 0x081825;
    this.speechText.style.fill = isEnemy ? 0xffedf1 : bronze ? 0xfff6e5 : 0xe9fcff;
    // 圆角与尾尖根宽随真实半高自适应，确保竖向路径严格单调、杜绝矮横屏右角倒折自交。
    const r = w / 2, b = h / 2;
    const cr = Math.min(9, Math.max(4, Math.floor(b * .48)));
    const th = Math.min(7, Math.max(3, Math.floor(b - cr - 1)));
    const dx = Math.max(cr + 9 - r, Math.min(r - cr - 9, point.x - x));
    const maxDy = Math.min(8, Math.max(2, th - 1));
    const dy = Math.max(-maxDy, Math.min(maxDy, point.y - y));
    // 气泡与尾部共用一条轮廓，边框连续经过弯曲的尖端，根部保持暗底。
    const frame = this.speechBack.clear().moveTo(cr - r, -b);
    frame.lineTo(r - cr, -b).quadraticCurveTo(r, -b, r, cr - b);
    if (sideTail) frame.lineTo(r, -th)
      .bezierCurveTo(r, -th * .55, r + 5, dy - 1.8, r + 7.5, dy - .9)
      .quadraticCurveTo(r + 9, dy, r + 7.5, dy + .9)
      .bezierCurveTo(r + 5, dy + 1.8, r, th * .55, r, th);
    frame.lineTo(r, b - cr).quadraticCurveTo(r, b, r - cr, b);
    if (!sideTail) frame.lineTo(dx + 8, b)
      .bezierCurveTo(dx + 4, b, dx + 2, b + 6, dx + 1, b + 7)
      .quadraticCurveTo(dx, b + 8.5, dx - 1, b + 7)
      .bezierCurveTo(dx - 2, b + 6, dx - 4, b, dx - 8, b);
    frame.lineTo(cr - r, b).quadraticCurveTo(-r, b, -r, b - cr).lineTo(-r, cr - b)
      .quadraticCurveTo(-r, -b, cr - r, -b).closePath()
      .fill(ink).stroke({ color: tint, alpha: .84, width: 1, join: 'round' })
      .roundRect(3 - w / 2, 3 - h / 2, w - 6, h - 6, Math.max(2, cr - 3)).stroke({ color: tint, alpha: .28, width: 1 })
      .roundRect(4 - w / 2, 2 - h / 2, w - 8, Math.min(10, h / 3), Math.max(2, cr - 4)).fill({ color: 0xffffff, alpha: .06 })
      .moveTo(cr - w / 2, 1.5 - h / 2).lineTo(w / 2 - cr, 1.5 - h / 2).stroke({ color: 0xffffff, alpha: .32, width: 1 })
      .roundRect(2 - r, -h * .2, 2, h * .4, 1).fill(tint);
    if (sideTail) frame.rect(r - 4, -(th - 1), 4, Math.max(2, (th - 1) * 2)).fill(ink);
    else frame.rect(dx - 7, b - 4, 14, 3).fill(ink);
    const motion = !this.eco && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.speechBack.alpha = playerPortrait ? .93 : 1;
    this.speech.visible = true; this.layer.setChildIndex(this.speech, this.layer.children.length - 1);
    // 固定短淡入（160ms）与短淡出（280ms），且按真实时间流逝不受 1.5× 倍速缩水，保证中段全亮可读。
    const fadeIn = Math.min(160, durationMs * .2), fadeOut = Math.min(280, durationMs * .3);
    void this.animate(durationMs, t => {
      if (token !== this.speechToken) return;
      const age = t * durationMs;
      this.speech.alpha = Math.max(0, Math.min(1, age / Math.max(1, fadeIn), (durationMs - age) / Math.max(1, fadeOut)));
      const progress = motion ? Math.min(1, age / Math.max(1, fadeIn)) : 1;
      const remaining = (1 - progress) ** 2 * (1 - 1.45 * progress);
      this.speech.scale.set(1 - .06 * remaining);
      this.speech.position.set(x + (sideTail ? 4 * remaining : 0), y + (sideTail ? 0 : 4 * remaining));
    }, true).then(() => { if (token === this.speechToken && !this.speech.destroyed) this.speech.visible = false; });
  }
  setRelicPosition(point: Point): void { this.relicPoint = { ...point }; }
  relicPulse(labelText: string): void {
    if (this.disposed) return;
    const token = ++this.relicToken, p = this.relicPoint, durationMs = 1800;
    this.relicText.text = labelText;
    const w = Math.max(126, this.relicText.width + 32);
    this.relicBack.clear().roundRect(-w / 2, -15, w, 30, 15).fill({ color: 0x0b1526, alpha: .96 })
      .stroke({ color: palette.riftCyan, width: 1.2 });
    this.relicSweep.clear().roundRect(-w / 2 + 10, -13, w - 20, 2, 1).fill(0x8efaff);
    this.relic.visible = true; this.layer.setChildIndex(this.relic, this.layer.children.length - 1);
    void this.animate(durationMs, t => {
      if (token !== this.relicToken) return;
      const age = t * durationMs;
      this.relic.position.set(p.x, p.y - t * 24);
      this.relic.alpha = Math.max(0, Math.min(1, age / 160, (durationMs - age) / 280));
      this.relicSweep.scale.x = .1 + Math.sin(t * Math.PI) * .9; this.relicSweep.alpha = Math.sin(t * Math.PI) * .8;
    }, true).then(() => { if (token === this.relicToken && !this.relic.destroyed) this.relic.visible = false; });
  }
  armorGain(point: Point): void {
    if (!this.reduced && !this.eco) {
      this.art.armor(point, this.vfxScale);
      this.after(252, () => { this.shake(3.5); this.sound.play('targetLock'); });
    }
    this.wave(point, palette.atkBorder, 78, false, true); this.wave(point, 0x56c2ff, 53, false, true);
    this.particles.emit(point, palette.atkBorder, 24, 'shard'); this.sound.play('armorGain');
  }
  shatter(point: Point, damage: number): void {
    if (!this.reduced) this.art.crystal(point, this.vfxScale, true);
    this.wave(point, 0xd6ffff, 100); this.wave(point, 0x56c2ff, 68, false, true);
    this.particles.emit(point, 0xe7ffff, 8, 'arc');
    this.particles.emit(point, 0xc6faff, 42, 'shard'); this.float(point, `暴击 -${damage}`, 0xd9ffff, 1.3);
    this.screenFlash(0x56c2ff, .26, 240, point);
    this.sound.play('shatter'); this.sound.haptic('heavy'); this.shake(8); this.hitstopLeft = Math.max(this.hitstopLeft, 45);
  }
  attackHitstop(point: Point): void {
    this.hit(point, 5); this.slash(point); this.sound.play('slash'); this.hitstopLeft = Math.max(this.hitstopLeft, 45);
  }
  heavySlam(point: Point): void {
    this.column(point); this.wave(point, palette.riftCyan, 140); this.wave(point, 0x56c2ff, 94);
    this.particles.emit(point, palette.moteCyan, 28, 'burst'); this.screenFlash(palette.riftCyan, .28, 280, point);
    this.shake(10); this.hitstopLeft = Math.max(this.hitstopLeft, 60);
    this.sound.play('playHeavy', { comboIndex: this.cardPitch }); this.sound.haptic('heavy');
  }
  aoeLightning(point: Point, width: number, targets?: Point[], shake = true): void {
    const strikes = targets ?? Array.from({ length: 5 }, (_, i) => ({ x: point.x + (i - 2) * width * .15, y: point.y }));
    for (const strike of strikes) {
      if (!this.reduced) this.art.bolt({ x: point.x, y: Math.max(16, point.y - 145 * this.vfxScale) }, strike, this.eco ? .75 : this.vfxScale);
      this.particles.emit(strike, 0x7efaff, 8, 'arc'); this.wave(strike, 0x56c2ff, 48);
    }
    if (shake) this.shake(7);
    if (!targets) this.sound.play('playSpell');
  }
  coreHighlight(point: Point): void {
    this.hitstopLeft = Math.max(this.hitstopLeft, 60);
    this.wave(point, palette.riftCyan, 150); this.wave(point, palette.riftViolet, 105);
    this.particles.emit(point, 0x8efaff, 22, 'shard'); this.screenFlash(palette.riftCyan, .26, 280, point);
    this.shake(7); this.sound.haptic('heavy'); this.sound.play('playHeavy', { comboIndex: this.cardPitch });
  }
  finisher(point: Point, won = true): void {
    if (!this.reduced) this.art.crystal(point, this.vfxScale * 1.5, true);
    this.hitstopLeft = Math.max(this.hitstopLeft, 60);
    this.slowLeft = this.reduced || this.eco ? 0 : 320; this.wave(point, 0x56c2ff, 220); this.wave(point, palette.riftAlert, 145);
    this.particles.emit(point, 0x8efaff, 48, 'shard'); this.screenFlash(0x56c2ff, .36, 360, point);
    this.shake(won ? 14 : 5); this.sound.haptic(won ? 'victory' : 'light');
  }
  reject(target?: Container): void {
    this.sound.play('reject'); if (!target) return;
    const rotation = target.rotation;
    void this.animate(260, t => { if (!target.destroyed) target.rotation = rotation + Math.sin(t * Math.PI * 6) * .065 * (1 - t); }).then(() => { if (!target.destroyed) target.rotation = rotation; });
  }
  animate(duration: number, update: (progress: number) => void, realTime = false): Promise<boolean> {
    if (this.disposed) return Promise.resolve(false);
    update(0);
    return new Promise(resolve => this.animations.push({ age: 0, duration: Math.max(1, duration), realTime, update, resolve }));
  }
  wait(duration: number): Promise<boolean> { return this.animate(duration, () => {}); }
  update(ms: number): void {
    if (this.disposed) return;
    // 首屏恢复或调试断点后不执行秒级位置跳跃。
    const realDt = Math.min(ms, 50); this.elapsed += realDt;
    const stopped = this.hitstopLeft > 0;
    if (stopped) {
      this.hitstopLeft = Math.max(0, this.hitstopLeft - realDt);
      if (!this.hitstopLeft) { this.hitstopResolve?.(true); this.hitstopResolve = undefined; }
    }
    const dt = stopped ? 0 : realDt * this.speedMultiplier * (this.slowLeft > 0 ? .4 : 1);
    this.slowLeft = Math.max(0, this.slowLeft - realDt);
    for (let i = this.animations.length - 1; i >= 0; i--) {
      const a = this.animations[i]; a.age += a.realTime ? realDt : dt;
      a.update(Math.min(1, a.age / a.duration));
      if (a.age >= a.duration) { this.animations.splice(i, 1); a.resolve(true); }
    }
    this.particles.update(dt);
    if (this.shakeLeft > 0) {
      this.shakeLeft = Math.max(0, this.shakeLeft - dt);
      const ratio = this.shakeLeft / Math.max(1, this.shakeTotal);
      const power = this.shakePower * Math.pow(ratio, 1.35);
      this.board.position.set(Math.sin(this.shakeLeft * .42) * power, Math.cos(this.shakeLeft * .33) * power * .72);
      if (!this.shakeLeft) { this.shakePower = 0; this.board.position.set(0, 0); }
    }
  }
  shake(damage = 3): void {
    if (!this.impactEnabled) return;
    const duration = damage >= 10 ? 320 : damage >= 7 ? 260 : 190;
    const boost = 1 + (this.vfxScale - 1) * .55;
    this.shakeLeft = this.shakeTotal = Math.max(this.shakeLeft, duration);
    this.shakePower = Math.max(this.shakePower * .6, Math.min(20, Math.max(3.5, damage + 2.5) * boost));
  }
  float(point: Point, value: string, tint: number, scale = 1): void {
    const entry = this.texts.find(t => !t.busy); if (!entry) return;
    entry.busy = true; const text = entry.text; text.text = value; text.style.fill = tint; text.visible = true;
    const vs = this.vfxScale;
    const visualScale = (30 / 46) * scale * (1 + (vs - 1) * .72);
    const { x, y } = point;
    text.position.set(x, y - 10 * vs);
    void this.animate(560, t => {
      text.y = y - 12 * vs - Math.sin(Math.min(t * 1.3, 1) * Math.PI / 2) * 45 * vs;
      text.alpha = Math.min(1, (1 - t) * 3);
      const pop = 1 + .7 * Math.exp(-t * 9) * Math.sin(t * 24 - .8); text.scale.set(pop * visualScale);
    }).then(() => { entry.busy = false; if (!text.destroyed) text.visible = false; });
  }
  flash(target?: { flashLayer: Graphics }): void {
    if (!target) return;
    void this.animate(140, t => { if (!target.flashLayer.destroyed) target.flashLayer.alpha = (1 - t) * .85; }).then(() => { if (!target.flashLayer.destroyed) target.flashLayer.alpha = 0; });
  }
  wave(point: Point, tint: number, radius = 100, collapse = false, hex = false, scaled = true): void {
    if (this.disposed) return;
    const effectiveRadius = scaled ? radius * this.vfxScale : radius;
    const sprite = new Sprite(hex ? this.hexRing : this.ring); sprite.anchor.set(.5); sprite.position.copyFrom(point); sprite.tint = tint; sprite.blendMode = 'add';
    this.layer.addChild(sprite);
    void this.animate(340, t => { const d = (collapse ? 1 - t : t) * effectiveRadius * 2 + 8 * this.vfxScale; sprite.width = sprite.height = d; sprite.alpha = 1 - t; })
      .then(() => sprite.destroy());
  }
  hit(point: Point, amount: number, target?: { flashLayer: Graphics }, hero = false, numberAt = point): void {
    this.flash(target); this.particles.emit(point, 0xff6b8b, 20); this.shake(amount);
    if (amount >= 5 || (hero && amount >= 4)) this.screenFlash(palette.riftAlert, .18, 190, point);
    this.float(numberAt, `-${amount}`, 0xffd6e0);
    this.comboIndex = this.elapsed - this.lastHit < 650 ? this.comboIndex + 1 : 0; this.lastHit = this.elapsed;
    this.sound.play(hero ? 'heroHit' : 'hit', { damage: amount, comboIndex: this.comboIndex });
  }
  shieldBreak(point: Point): void {
    this.wave(point, 0x56c2ff, 68, false, true); this.particles.emit(point, 0xa9e4ff, 22, 'shard');
    this.screenFlash(0x56c2ff, .18, 200, point); this.shake(4); this.sound.play('shieldBreak');
  }
  async playAttackSequence({ attacker, target, damage, onImpact }: AttackSequenceOptions): Promise<void> {
    const x = attacker.x, y = attacker.y, sx = attacker.scale.x, sy = attacker.scale.y;
    const dx = target.x - x, dy = target.y - y, length = Math.max(1, Math.hypot(dx, dy));
    const vs = this.vfxScale, gw = this.unitSize.width, gh = this.unitSize.height, gr = Math.round(Math.min(gw, gh) * .15);
    this.sound.play('attack');
    if (this.reduced) { onImpact(); await this.wait(90); return; }
    const contact = Math.max(.12, 1 - Math.min(gw, gh) * .82 / length);
    const back = -9 * vs / length;
    const ghosts: Graphics[] = [];
    for (let i = 0; i < (this.eco ? 0 : 3); i++) {
      const ghost = this.art.take();
      if (!ghost) break;
      ghost.roundRect(-gw / 2, -gh / 2, gw, gh, gr).fill({ color: 0x91eaff, alpha: .14 }).stroke({ color: 0xd7ffff, width: 2 * vs, alpha: .5 });
      ghost.blendMode = 'add'; ghost.visible = false; ghosts.push(ghost);
    }
    try {
      if (!await this.animate(75, t => {
        if (attacker.destroyed) return;
        attacker.position.set(x - dx / length * 9 * vs * t, y - dy / length * 9 * vs * t); attacker.scale.set(sx * (1 + .07 * t), sy * (1 + .07 * t));
      })) return;
      if (!await this.animate(110, t => {
        if (attacker.destroyed) return;
        const p = t * t, along = back + (contact - back) * p;
        attacker.position.set(x + dx * along, y + dy * along - Math.sin(p * Math.PI) * 10 * vs);
        ghosts.forEach((ghost, i) => {
          const trail = Math.max(0, p - (i + 1) * .12);
          ghost.visible = true; ghost.position.set(x + dx * contact * trail, y + dy * contact * trail); ghost.alpha = (1 - i / 4) * .55;
          ghost.scale.set(sx * (1 - i * .08), sy * (1 - i * .08));
        });
      })) return;
      ghosts.forEach(g => { g.visible = false; });
      onImpact(); this.shake(damage); this.slash(target); this.sound.play('slash');
      // 真实时间45ms冻结表现时钟；倍速也保持同一命中重量。
      this.hitstopLeft = Math.max(this.hitstopLeft, 45);
      if (!await new Promise<boolean>(resolve => { this.hitstopResolve = resolve; })) return;
      if (!await this.animate(150, t => {
        if (attacker.destroyed) return;
        const p = 1 - Math.pow(1 - t, 3); const bounce = Math.sin(t * Math.PI * 2) * (1 - t) * 4 * vs;
        attacker.position.set(x + dx * contact * (1 - p), y + dy * contact * (1 - p) + bounce);
        attacker.scale.set(sx * (1.07 - .07 * p), sy * (1.07 - .07 * p));
      })) return;
    } finally { ghosts.forEach(g => this.art.release(g)); if (!attacker.destroyed) { attacker.position.set(x, y); attacker.scale.set(sx, sy); } }
  }
  private slash(point: Point): void {
    const arcs = new Graphics(), vs = this.vfxScale;
    arcs.position.copyFrom(point); arcs.blendMode = 'add'; this.layer.addChild(arcs);
    for (const angle of [-.65, .65]) {
      const c = Math.cos(angle), s = Math.sin(angle);
      const p = (x: number, y: number) => [(x * c - y * s) * vs, (x * s + y * c) * vs];
      arcs.poly([...p(-64, 4), ...p(-22, -8), ...p(60, -3), ...p(12, 8)]).fill(palette.riftCyan);
      arcs.poly([...p(-64, 4), ...p(60, -3), ...p(10, 2)]).fill(0xffffff);
    }
    this.particles.emit(point, 0x8efaff, 26, 'shard');
    void this.animate(180, t => { arcs.alpha = 1 - t; arcs.scale.set(.6 + t * .7); arcs.rotation = t * .15; }).then(() => arcs.destroy());
  }
  /** 从右侧牌库飞向最终扇形位置，取消后也恢复精确落位。 */
  drawCard(target: Container, from: Point, to: Point, rotation: number): Promise<void> { return this.drawArc(target, from, to, rotation); }
  drawArc(target: Container, from: Point, to: Point, rotation = 0): Promise<void> {
    return this.cardArc(target, from, to, rotation, false);
  }
  playCardArc(target: Container, from: Point, to: Point, rotation = 0): Promise<void> {
    return this.cardArc(target, from, to, rotation, true);
  }
  private cardArc(target: Container, from: Point, to: Point, rotation: number, playing: boolean): Promise<void> {
    return this.animate(playing ? 240 : 180, t => {
      if (target.destroyed) return;
      const p = 1 - (1 - t) ** 2;
      target.position.set(from.x + (to.x - from.x) * p, from.y + (to.y - from.y) * p - Math.sin(p * Math.PI) * Math.min(55, Math.hypot(to.x - from.x, to.y - from.y) * .22));
      target.rotation = -.28 * (1 - p) + rotation * p + Math.sin(t * Math.PI * 2) * .09 * (1 - t);
      target.scale.set(playing ? 1 - p * .25 + Math.sin(t * Math.PI) * .08 : .5 + .5 * p + Math.sin(t * Math.PI * 2) * .06);
    }).then(done => { if (!target.destroyed) { target.position.copyFrom(to); target.rotation = rotation; target.scale.set(1); }
      if (done && !this.disposed) this.wave(to, playing ? palette.riftCyan : 0x56c2ff, 42); });
  }
  private column(point: Point): void {
    const column = new Container(), vs = this.vfxScale;
    column.position.copyFrom(point); this.layer.addChild(column);
    const beamHeight = Math.min(this.viewport.height * .72, 330 * vs);
    for (const [width, alpha] of [[70, .08], [26, .28], [7, .85]]) {
      const beam = new Sprite(Texture.WHITE); beam.anchor.set(.5, 1); beam.tint = width === 7 ? 0xd6fcff : palette.riftCyan; beam.width = width * vs; beam.height = beamHeight; beam.alpha = alpha; column.addChild(beam);
    }
    this.particles.emit(point, 0x56c2ff, 48, 'fountain');
    void this.animate(440, t => { column.alpha = (1 - t) ** 2; column.scale.x = .5 + Math.sin(t * Math.PI) * .8; }).then(() => column.destroy({ children: true }));
  }
  summon(point: Point, taunt: boolean, target?: Container, heavy = false, legendary = false): void {
    if (target) void this.animate(360, t => {
      if (!target.destroyed) { const extra = heavy ? .35 : .22; target.scale.set(1 + extra * Math.cos(t * Math.PI * 2.5) * (1 - t) ** 2); }
    }).then(() => { if (!target.destroyed) target.scale.set(1); });
    if (heavy && !legendary) {
      if (!this.reduced && !this.eco) this.after(86, () => this.heavySlam(point));
      else this.sound.play('playHeavy', { comboIndex: this.cardPitch });
    }
    this.wave(point, palette.riftCyan, 70, true); this.particles.emit(point, 0x73fff2, 14, 'rise');
    if (taunt) this.wave(point, palette.atkBorder, 85, false, true);
  }
  heal(point: Point, amount: number): void { if (!this.reduced) this.art.rise(point, this.vfxScale, true); this.particles.emit(point, 0x34e89e, 20, 'rise'); this.float(point, `+${amount}`, 0x7bffc4); this.sound.play('heal'); }
  buff(point: Point, attack: number, health: number): void {
    if (!this.reduced) this.art.rise(point, this.vfxScale, false);
    this.particles.emit(point, palette.riftCyan, 18, 'rise'); this.wave(point, 0x34e89e, 60);
    this.float(point, `${attack >= 0 ? '+' : ''}${attack}/${health >= 0 ? '+' : ''}${health}`, 0x8efaff);
  }
  die(point: Point, tint: number, target?: Container, lastWord = false): void {
    if (lastWord) {
      this.sound.play('lastWord');
      this.wave(point, tint, 55, true);
      void this.wait(90).then(done => {
        if (done && !this.disposed) {
          this.shake(4.5); this.screenFlash(tint, .14, 150, point);
          this.wave(point, tint, 105);
          if (!this.reduced && !this.eco && this.shakeEnabled) this.particles.emit(point, tint, 28, 'arc');
        }
      });
    } else this.particles.emit(point, tint, 12, 'rise');
    this.particles.emit(point, tint, 18, 'shard');
    if (target) void this.animate(170, t => { if (!target.destroyed) { target.rotation = Math.sin(t * 25) * .05; target.alpha = 1 - t; } });
  }
  freeze(point: Point): void { if (!this.reduced && !this.eco) this.art.crystal(point, this.vfxScale, false); this.particles.emit(point, 0xcbfaff, 18, 'shard'); this.wave(point, 0xb2fbff, 65); this.sound.play('freeze'); }
  /** 回滚的逆转刻度和冰封的六棱晶体均只绘制一次，播放期间仅改变变换和透明度。 */
  private async spellSeal(center: Point, rewind: boolean, radius: number): Promise<void> {
    const seal = new Graphics();
    const count = rewind ? 12 : 6;
    const color = rewind ? 0xffcf83 : 0xacffff;
    const point = (i: number, r: number) => {
      const angle = i * Math.PI * 2 / count;
      return { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
    };
    if (rewind) {
      seal.circle(0, 0, radius).stroke({ color, width: 1.6 });
      for (const x of [-2, 9]) {
        seal.moveTo(x + 4, -8).lineTo(x - 5, 0).lineTo(x + 4, 8).stroke({ color: 0xfff5cd, width: 3 });
      }
    }
    for (let i = 0; i < count; i++) {
      const tip = point(i, radius), root = point(i, radius * (rewind ? .83 : .2));
      seal.moveTo(root.x, root.y).lineTo(tip.x, tip.y);
      if (!rewind) {
        const left = point(i - .44, radius * .46), right = point(i + .44, radius * .46);
        const joint = point(i, radius * .73);
        seal.moveTo(left.x, left.y).lineTo(joint.x, joint.y).lineTo(right.x, right.y);
      }
    }
    seal.stroke({ color, width: 2 });
    seal.position.copyFrom(center);
    seal.blendMode = 'add';
    this.layer.addChild(seal);
    try {
      await this.animate(rewind ? 250 : 305, t => {
        seal.rotation = rewind ? (1 - t) ** 2 * Math.PI : t * .25;
        seal.scale.set(rewind ? 1.15 - .78 * t ** 3 : .35 + .78 * (1 - (1 - t) ** 3));
        seal.alpha = Math.min(1, (1 - t) * 3.5);
      });
    } finally {
      if (!seal.destroyed) seal.destroy();
    }
  }

  highlightCard(defId: string, point: Point, legendary: boolean) {
    if (!legendary) {
      const motif = epicMotif(CARDS_BY_ID[defId]);
      const cue = epicImpacts[motif];
      if (this.reduced || this.eco) { this.sound.play(cue.sound); return; }
      this.art.motif(point, motif, this.vfxScale, true);
      this.after(cue.at, () => {
        this.sound.play(cue.sound);
        if (this.reduced || this.eco) return;
        this.particles.emit(point, 0xe4a7ff, 12, cue.particle);
        this.particles.emit(point, 0xffd67e, 5, 'shard');
        this.wave(point, 0xe4a7ff, 64, false, motif === 'aegis');
        this.screenFlash(0xe4a7ff, .095, 150, point);
        this.shake(cue.shake);
      });
      return;
    }
    const key = signatures[defId];
    if (!key) return;
    if (this.reduced || this.eco) { this.wave(point, palette.atkBorder, 56); return; }
    const impact = key === 'cannons' || key === 'rail';
    const blade = key === 'scythes';
    this.spotlight(this.viewport.width, this.viewport.height, point, key === 'crystal' ? 0x061f49 : 0x020612);
    this.art.motif(point, key, this.vfxScale);
    if (key === 'crystal') return;
    if (key === 'trinity') {
      this.sound.play('triad');
      this.after(80, () => this.sound.play('triad', { pitchIndex: 1 }));
    }
    this.after(impact ? 90 : blade ? 138 : key === 'trinity' ? 160 : 196, () => {
      this.sound.haptic('heavy');
      if (key === 'trinity') this.sound.play('triad', { pitchIndex: 2 });
      else if (blade) this.sound.play('slash');
      else if (impact) this.sound.play('playHeavy', { comboIndex: this.cardPitch });
      else this.sound.play('armorGain');
      if (!this.shakeEnabled || this.reduced || this.eco) return;
      if (blade) this.particles.emit(point, 0xffd985, 22, 'arc');
      if (key === 'scales') this.column(point);
      this.screenFlash(impact ? 0xffffff : palette.atkBorder, impact ? .35 : .19, 175, point);
      this.wave(point, palette.atkBorder, impact ? 124 : 84);
      this.shake(impact ? 10 : 6);
      if (impact || blade) this.hitstopLeft = Math.max(this.hitstopLeft, impact ? 60 : 45);
    });
  }
  /** 无实体装置的触屏布局在棋盘中央展示完整转子，桌面在原装置周围叠加气流。 */
  gadgetTurbine(point: Point, mode: 'spin' | 'overload' | 'hologram'): void {
    this.sound.play('gadgetFan');
    if (mode === 'overload') this.sound.play('gadgetZap');
    if (this.reduced || this.eco) return;
    const charged = mode !== 'spin';
    this.art.turbine(point, mode === 'hologram', charged);
    this.particles.emit(point, 0x79ffe6, 12, 'burst');
    if (charged) {
      this.particles.emit(point, 0x72caff, 10, 'arc');
      this.particles.emit(point, 0xffdb8b, 8, 'shard');
    }
    if (mode === 'overload' && this.shakeEnabled) this.sound.haptic('heavy');
    this.shake(mode === 'overload' ? 5 : charged ? 3.5 : 2.5);
  }
  gadgetScope(point: Point, mode: 'switch' | 'alarm' | 'hologram', tint = 0x62fff2): void {
    this.sound.play('gadgetScope');
    if (this.reduced || this.eco) return;
    const wide = mode === 'hologram';
    const halfWidth = wide ? Math.min(point.x, this.viewport.width - point.x) - 16 : 50;
    this.art.scope(point, halfWidth, tint, wide);
    if (wide) {
      for (const d of [-1, 1]) this.particles.emit({ x: point.x + d * halfWidth * .5, y: point.y }, 0xffd67e, 7, 'shard');
      this.shake(2.5);
    } else if (mode === 'alarm') {
      this.screenFlash(tint, .09, 145, point);
      this.shake(3.5);
    }
  }
  async spell(defId: string, origin: Point, target: Point | undefined, enemyCenter: Point, width: number, targets?: Point[],
    { supply, allyCenter, epic = false }: { supply?: Point; allyCenter?: Point; epic?: boolean } = {}): Promise<void> {
    const vs = this.vfxScale;
    const def = CARDS_BY_ID[defId];
    const frost = def?.onPlayEffects?.some(e => e.type === 'freeze_unit' || e.type === 'freeze_all_enemies' || e.type === 'cryo_shatter_all');
    this.sound.play(frost ? 'freeze' : 'playSpell', { comboIndex: this.cardPitch });
    const track = def ? trajectory(def) : 'beam';
    if (this.reduced) { this.wave(target ?? origin, palette.costRim, 48); await this.wait(80); return; }
    // 史诗的震屏在专属图形交汇时触发，法术轨迹只展示实际命中位置。
    if (!frost && targets?.length && (targets.length > 1 || track === 'storm')) this.aoeLightning(enemyCenter, width, targets, !epic);
    const detailed = !this.eco && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (defId === 'spell_instant_rollback_2' && target) {
      this.wave(target, 0x8efaff, 64, true, true);
      if (detailed) await this.spellSeal(target, true, 43 * vs);
      else await this.wait(160);
    } else if (defId === 'spell_destroy_5' && target) {
      this.wave(target, 0xff4869, 48, true);
      const cross = new Graphics().circle(0, 0, 26 * vs).stroke({ color: 0xff5269, width: 2 * vs })
        .moveTo(-38 * vs, 0).lineTo(38 * vs, 0).moveTo(0, -38 * vs).lineTo(0, 38 * vs).stroke({ color: 0xffb09c, width: 2 * vs });
      cross.position.copyFrom(target); this.layer.addChild(cross);
      if (!await this.wait(70) || this.disposed) { cross.destroy(); return; }
      const beam = new Sprite(Texture.WHITE); beam.tint = 0xff4869; beam.anchor.set(.5, 1); beam.position.copyFrom(target);
      beam.height = target.y + 50; this.layer.addChild(beam);
      if (!epic) {
        this.sound.play('playHeavy'); this.screenFlash(0xffebdf, .34, 168, target); this.shake(8);
        if (detailed && this.shakeEnabled) this.hitstopLeft = Math.max(this.hitstopLeft, 45);
      }
      await this.animate(160, t => { beam.width = (5 + Math.sin(t * Math.PI) * 24) * vs; beam.alpha = 1 - t; cross.rotation = t * .7; cross.alpha = 1 - t; });
      beam.destroy(); cross.destroy();
    } else if (defId === 'spell_aoe_freeze_4' || defId === 'spell_cryo_shatter_4') {
      if (detailed) {
        this.spotlight(this.viewport.width, this.viewport.height, enemyCenter, 0x05254d);
        void this.spellSeal(enemyCenter, false, 76 * vs);
        this.wave(enemyCenter, 0x54bfff, width * .54, false, false, false);
        this.after(72, () => this.wave(enemyCenter, 0xecffff, width * .44, false, false, false));
      }
      if (!await this.wait(145) || this.disposed) return;
      for (const hit of targets ?? []) {
        if (detailed) this.art.crystal(hit, vs * .78, true);
        this.wave(hit, 0xd2ffff, 46);
      }
      if (detailed && this.shakeEnabled) {
        this.particles.emit(enemyCenter, 0xc0faff, 26, 'shard');
        if (!epic) this.shake(7.5);
        this.hitstopLeft = Math.max(this.hitstopLeft, 45);
      }
      this.sound.play('shatter');
    } else if (defId === 'spell_aoe_heavy_5_4' || defId === 'spell_tcc_combo_5') {
      this.wave(enemyCenter, palette.riftCyan, width * .65, false, false, false); this.wave(enemyCenter, palette.riftViolet, width * .4, false, false, false);
      await this.wait(260);
    } else if (defId === 'spell_aoe_3_2'  || defId === 'unit_death_aoe_4_3_2') {
      this.wave(enemyCenter, 0xc695ff, width * .6, false, false, false); await this.wait(160);
    } else if (track === 'portal') {
      const summon = def.onPlayEffects?.find(e => e.type === 'summon');
      this.art.portal(allyCenter ?? origin, summon?.count ?? 1);
      await this.wait(175);
    } else if (track === 'aegis') {
      const guard = target ?? allyCenter ?? origin;
      this.art.motif(guard, 'aegis', vs);
      this.art.rise(guard, vs, false);
      await this.wait(165);
    } else if (track === 'circuit') {
      const end = supply ?? origin;
      this.art.ray(origin, end, palette.costRim);
      this.art.motif(end, 'relay', vs * .7);
      await this.wait(150);
    } else if (track === 'storm') {
      this.wave(enemyCenter, palette.riftViolet, width * .5); await this.wait(160);
    } else {
      const end = target ?? enemyCenter;
      const returning = def?.onPlayEffects?.some(e => e.type === 'bounce_unit' || e.type === 'sacrifice_ally');
      this.art.ray(returning ? end : origin, returning ? origin : end, returning ? palette.riftViolet : palette.costRim);
      if (!await this.wait(145)) return;
      this.wave(end, 0xaffaff, 58);
    }
  }
  banner(text: string, center: Point, width: number, danger = false): Promise<boolean> {
    const token = ++this.bannerToken;
    const metal = danger ? palette.riftAlert : palette.riftCyan;
    this.bannerBack.clear().poly([-width / 2, 0, -width / 2 + 22, -27, width / 2 - 22, -27, width / 2, 0, width / 2 - 22, 27, -width / 2 + 22, 27])
      .fill({ color: danger ? 0x2a0c18 : 0x09172a, alpha: .96 }).stroke({ color: metal, width: 1.8 });
    this.bannerBack.rect(-width / 2 + 24, -23, width - 48, 8).fill({ color: metal, alpha: .14 })
      .moveTo(-width / 2 + 23, 23).lineTo(width / 2 - 23, 23).stroke({ color: 0x030710, width: 2.5 });
    this.bannerLines.clear();
    for (const side of [-1, 1]) this.bannerLines.moveTo(side * width * .28, -31).lineTo(side * width * .65, -31)
      .moveTo(side * width * .28, 31).lineTo(side * width * .65, 31).stroke({ color: metal, width: 1.8, alpha: .85 });
    this.bannerLines.position.copyFrom(center); this.bannerLines.visible = true;
    this.bannerBack.position.copyFrom(center); this.bannerText.text = text; this.bannerText.position.copyFrom(center);
    this.bannerBack.visible = this.bannerText.visible = true;
    return this.animate(450, t => {
      if (token !== this.bannerToken) return;
      const alpha = Math.min(1, t * 7, (1 - t) * 7);
      this.bannerBack.alpha = this.bannerText.alpha = alpha; this.bannerBack.scale.x = Math.min(1, t * 6);
      this.bannerLines.scale.x = .3 + t * .9; this.bannerLines.alpha = Math.sin(t * Math.PI);
    }).then(done => { if (token === this.bannerToken) this.bannerLines.visible = this.bannerBack.visible = this.bannerText.visible = false; return done; });
  }
  boss(point: Point, center: Point, width: number, height: number): void {
    this.wave(point, palette.riftAlert, 120); this.wave(point, palette.riftViolet, 90);
    this.screenFlash(palette.riftAlert, .34, 340, point); this.shake(11);
    const alarm = new Sprite(Texture.WHITE); alarm.tint = palette.riftAlert; alarm.width = width; alarm.height = height; this.layer.addChildAt(alarm, 0);
    void this.animate(260, t => { alarm.alpha = Math.sin(t * Math.PI) * .18; }).then(() => alarm.destroy());
    void this.banner('警报 · BOSS 进入第二阶段', center, Math.min(width - 30, 460), true);
  }
  cancel(): void {
    for (const a of this.animations) a.resolve(false);
    this.animations.length = 0; this.hitstopLeft = 0; this.hitstopResolve?.(false); this.hitstopResolve = undefined; this.particles.clear(); this.shakeLeft = 0; this.shakePower = 0; this.board.position.set(0, 0);
    this.flashToken++; this.impactFlash.alpha = 0; this.impactFlash.visible = false;
    this.relicToken++; this.relic.visible = false;
    this.hideSpeech(); this.dimToken++; this.dim.alpha = 0; this.slowLeft = 0;
    this.bannerToken++; this.bannerLines.visible = this.bannerText.visible = this.bannerBack.visible = false;
  }
  destroy(): void {
    if (this.disposed) return;
    this.cancel();
    this.disposed = true;
    for (const a of this.animations) a.resolve(false); this.animations.length = 0;
    this.art.destroy(); this.board.position.set(0, 0); this.particles.destroy(); this.ring.destroy(true); this.hexRing.destroy(true); this.flashTex.destroy(true);
    for (const entry of this.texts) entry.text.destroy();
    this.bannerText.destroy(); this.bannerBack.destroy(); this.bannerLines.destroy(); this.dim.texture.destroy(true); this.dim.destroy(); this.impactFlash.destroy(); this.speech.destroy({ children: true }); this.relic.destroy({ children: true });
  }
}
