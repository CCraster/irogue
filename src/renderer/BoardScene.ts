import { Container, Graphics, Rectangle, Sprite, type Renderer, type Texture } from 'pixi.js';
import type { BattleState } from '../engine/types';
import type { ThemePack } from '../themes/types';
import type { BoardLayout } from './Layout';
import { loadTexture } from './Textures';
import { DEFAULT_VISUAL_THEME, getVisualTokens, type PixiPalette, type VisualThemeId } from '../themeTokens';

interface Mote { sprite: Sprite; seed: number }

/** 八角倒角矩形顶点，营造硬朗赛博战术面板轮廓。 */
function chamferRect(x: number, y: number, w: number, h: number, c: number): number[] {
  const cut = Math.min(c, w * .25, h * .25);
  return [
    x + cut, y,
    x + w - cut, y,
    x + w, y + cut,
    x + w, y + h - cut,
    x + w - cut, y + h,
    x + cut, y + h,
    x, y + h - cut,
    x, y + cut,
  ];
}

/** 绘制槽位四角光学锁定括号。 */
function drawCornerBrackets(g: Graphics, x: number, y: number, w: number, h: number, arm: number, strokeColor: number, width: number, alpha: number): void {
  const r = x + w, b = y + h;
  g.moveTo(x, y + arm).lineTo(x, y).lineTo(x + arm, y)
    .moveTo(r - arm, y).lineTo(r, y).lineTo(r, y + arm)
    .moveTo(r, b - arm).lineTo(r, b).lineTo(r - arm, b)
    .moveTo(x + arm, b).lineTo(x, b).lineTo(x, b - arm)
    .stroke({ color: strokeColor, width, alpha });
}

/** 场景纹理和几何仅在 resize / theme / quality 时生成；动态层全部复用。 */
export class BoardScene extends Container {
  private glow: Texture;
  private motes: Mote[] = [];
  private nodes: Sprite[] = [];
  private rift = new Graphics();
  private riftCore = new Container();
  private riftCoreOuter = new Graphics();
  private riftCoreInner = new Graphics();
  private alarms: Sprite[] = [];
  private photo = new Sprite();
  private readonly palette: PixiPalette;
  private riftSurge = 0;
  private riftSurgeAt = 0;
  constructor(renderer: Renderer, private layout: BoardLayout, theme: ThemePack | undefined, quality: 'high' | 'eco', visualTheme: VisualThemeId = DEFAULT_VISUAL_THEME) {
    super(); this.eventMode = 'none';
    const tokens = getVisualTokens(visualTheme);
    const palette = this.palette = tokens.pixi;
    const topEdgeColor = Number.parseInt(tokens.sceneColors.battle.slice(1), 16) || palette.boardFallback;
    const l = layout, width = l.handZone.width;
    // 预留 28px 外扩出血区，确保全屏重击震动时不露边缝。
    const bleed = 28;
    const fallback = new Graphics().rect(-bleed, -bleed, l.width + bleed * 2, l.height + bleed * 2).fill(palette.boardFallback);
    for (let y = l.hud.height; y < l.height + bleed; y += 32) {
      fallback.rect(-bleed, y, l.width + bleed * 2, 16).fill({ color: palette.trackStroke, alpha: .04 });
    }
    this.photo.tint = palette.photoTint;
    this.photo.alpha = palette.photoAlpha;
    this.addChild(fallback, this.photo);
    const url = l.portrait ? theme?.scenes.boardPortrait : theme?.scenes.boardDesktop;
    if (url) void loadTexture(url).then(texture => {
      if (!texture || this.destroyed) return;
      this.photo.texture = texture;
      const needHalfH = Math.max(l.center.y, l.height - l.center.y) + bleed;
      const scale = Math.max((l.width + bleed * 2) / texture.width, (needHalfH * 2) / texture.height);
      this.photo.scale.set(scale); this.photo.anchor.set(.5); this.photo.position.set(l.width / 2, l.center.y);
    });
    const vignette = new Graphics();
    for (let i = 0; i < 10; i++) {
      const edge = 8 + i * 6;
      vignette.rect(-bleed, -bleed, l.width + bleed * 2, edge + bleed)
        .rect(-bleed, l.height - edge, l.width + bleed * 2, edge + bleed)
        .rect(-bleed, edge, edge + bleed, l.height - edge * 2)
        .rect(l.width - edge, edge, edge + bleed, l.height - edge * 2)
        .fill({ color: 0x020308, alpha: .035 });
    }
    // 顶部与状态栏底色保持同色温并平滑向下羽化，消融牌桌原图上沿暖色边框，不压暗角色与棋子层。
    const topFeather = new Graphics();
    const solidTopEnd = Math.max(0, l.hud.height * .48);
    const featherEnd = l.hud.height + (l.compactLandscape ? 24 : 52);
    const featherSpan = Math.max(24, featherEnd - solidTopEnd);
    topFeather.rect(-bleed, -bleed, l.width + bleed * 2, solidTopEnd + bleed).fill(topEdgeColor);
    let topPrev = 0;
    for (let i = 1; i <= 24; i++) {
      const t = i / 24, opacity = t * t * (3 - 2 * t);
      const depth = featherSpan * (1 - (i - 1) / 24);
      topFeather.rect(-bleed, solidTopEnd, l.width + bleed * 2, depth)
        .fill({ color: topEdgeColor, alpha: (opacity - topPrev) / (1 - topPrev) });
      topPrev = opacity;
    }
    this.addChild(vignette, topFeather);
    const g = new Graphics();
    for (let r = 30; r >= 2; r -= 2) g.circle(32, 32, r).fill({ color: 0xffffff, alpha: .025 + (30 - r) * .002 });
    this.glow = renderer.generateTexture({ target: g, frame: new Rectangle(0, 0, 64, 64) }); g.destroy();

    // 战术部署坞：保留五槽视觉锚点（体现 5 上限），金青双极呈现「外铜内青」，电青外观呈现冰蓝全息插槽。
    const tracks = new Graphics();
    const bayX = l.handZone.x + 8, bayW = width - 16;
    const rows = [
      { slots: l.enemySlots, accent: palette.riftAlert, core: palette.riftAlert, secondary: palette.riftViolet, isPlayer: false },
      { slots: l.playerSlots, accent: palette.slotStroke, core: palette.slotCore, secondary: palette.moteIce, isPlayer: true },
    ];
    for (const { slots, accent, core, secondary, isPlayer } of rows) {
      const y = slots[0].y;
      const bayY = y - l.unitHeight / 2 - 10;
      const bayH = l.unitHeight + 20;
      // 倒角战术底盘
      tracks.poly(chamferRect(bayX, bayY, bayW, bayH, 12))
        .fill({ color: palette.boardFallback, alpha: .42 })
        .stroke({ color: palette.trackStroke, alpha: .58, width: 1 });
      // 底盘上下主发光边条与左右端盖刻度
      const trimSpan = Math.min(bayW * .42, 220);
      tracks.moveTo(l.center.x - trimSpan / 2, bayY + .5).lineTo(l.center.x + trimSpan / 2, bayY + .5)
        .moveTo(l.center.x - trimSpan / 2, bayY + bayH - .5).lineTo(l.center.x + trimSpan / 2, bayY + bayH - .5)
        .stroke({ color: accent, alpha: .44, width: 1.4 });
      for (const side of [-1, 1]) {
        const ex = side < 0 ? bayX + 4 : bayX + bayW - 4;
        tracks.moveTo(ex, y - 14).lineTo(ex, y + 14).stroke({ color: accent, alpha: .5, width: 2 });
      }
      // 横向数据总线与槽间中继菱形节点
      const firstX = slots[0].x - l.unitWidth / 2 - 4, lastX = slots[slots.length - 1].x + l.unitWidth / 2 + 4;
      tracks.moveTo(firstX, y).lineTo(lastX, y).stroke({ color: secondary, alpha: .16, width: 1.5 });
      for (let i = 0; i < slots.length - 1; i++) {
        const mx = (slots[i].x + slots[i + 1].x) / 2;
        tracks.poly([mx, y - 3.5, mx + 3.5, y, mx, y + 3.5, mx - 3.5, y])
          .fill({ color: core, alpha: .58 });
      }
      // 五座赛博全息卡槽底座
      const arm = Math.max(7, Math.min(11, l.unitWidth * .17));
      const reticleR = Math.max(7, Math.min(12, l.unitWidth * .16));
      for (let i = 0; i < slots.length; i++) {
        const p = slots[i];
        const sx = p.x - l.unitWidth / 2, sy = p.y - l.unitHeight / 2;
        const isCenter = i === 2;
        // 外框倒角玻璃垫
        tracks.poly(chamferRect(sx, sy, l.unitWidth, l.unitHeight, 7))
          .fill({ color: palette.slotFill, alpha: isCenter ? .64 : .54 })
          .stroke({ color: palette.trackStroke, alpha: isCenter ? .58 : .38, width: 1 });
        // 内凹精密战术舱室 + 顶部微高光
        tracks.poly(chamferRect(sx + 4, sy + 4, l.unitWidth - 8, l.unitHeight - 8, 5))
          .fill({ color: palette.boardFallback, alpha: .36 })
          .stroke({ color: secondary, alpha: .12, width: 1 });
        tracks.moveTo(sx + 10, sy + 1.5).lineTo(sx + l.unitWidth - 10, sy + 1.5)
          .stroke({ color: accent, alpha: isCenter ? .36 : .22, width: 1 });
        // 四角发光瞄准括号（外柔光 + 锐利光学折角）
        drawCornerBrackets(tracks, sx + 1, sy + 1, l.unitWidth - 2, l.unitHeight - 2, arm, accent, 3.2, isCenter ? .16 : .1);
        drawCornerBrackets(tracks, sx + 1, sy + 1, l.unitWidth - 2, l.unitHeight - 2, arm, accent, 1.35, isCenter ? .84 : .58);
        // 槽位中心全息准星（八角菱形 + 四向微刻度）
        tracks.poly([p.x, p.y - reticleR, p.x + reticleR, p.y, p.x, p.y + reticleR, p.x - reticleR, p.y])
          .stroke({ color: core, alpha: isCenter ? .42 : .24, width: 1.1 });
        if (isCenter) {
          const ir = reticleR * .52;
          tracks.poly([p.x, p.y - ir, p.x + ir, p.y, p.x, p.y + ir, p.x - ir, p.y])
            .fill({ color: core, alpha: .2 });
        }
        const tickIn = reticleR + 2.5, tickOut = reticleR + 6;
        tracks.moveTo(p.x - tickOut, p.y).lineTo(p.x - tickIn, p.y)
          .moveTo(p.x + tickIn, p.y).lineTo(p.x + tickOut, p.y)
          .moveTo(p.x, p.y - tickOut).lineTo(p.x, p.y - tickIn)
          .moveTo(p.x, p.y + tickIn).lineTo(p.x, p.y + tickOut)
          .stroke({ color: secondary, alpha: isCenter ? .34 : .2, width: 1 });
        // 底部/顶部微型锚点刻度（标识中心对称轴）
        const edgeY = isPlayer ? sy + l.unitHeight - 5.5 : sy + 5.5;
        tracks.moveTo(p.x - (isCenter ? 8 : 5), edgeY).lineTo(p.x + (isCenter ? 8 : 5), edgeY)
          .stroke({ color: accent, alpha: isCenter ? .58 : .3, width: 1.5 });
      }
    }

    // 中线双轨赛博能量裂隙与核心菱形节点
    const riftLeft = l.handZone.x + 16, riftRight = l.handZone.x + width - 16;
    const riftGap = 24;
    tracks.moveTo(riftLeft + 18, l.center.y - 4.5).lineTo(l.center.x - riftGap, l.center.y - 4.5)
      .moveTo(l.center.x + riftGap, l.center.y - 4.5).lineTo(riftRight - 18, l.center.y - 4.5)
      .moveTo(riftLeft + 18, l.center.y + 4.5).lineTo(l.center.x - riftGap, l.center.y + 4.5)
      .moveTo(l.center.x + riftGap, l.center.y + 4.5).lineTo(riftRight - 18, l.center.y + 4.5)
      .stroke({ color: palette.riftRail, alpha: .46, width: 1 });
    this.rift.moveTo(riftLeft, l.center.y).lineTo(riftRight, l.center.y).stroke({ color: 0xffffff, alpha: .12, width: 9 })
      .moveTo(riftLeft, l.center.y).lineTo(riftRight, l.center.y).stroke({ color: 0xffffff, alpha: .62, width: 1.35 });
    this.rift.tint = palette.riftCyan;
    this.riftCoreOuter.poly([0, -10, 14, 0, 0, 10, -14, 0])
      .fill({ color: palette.boardFallback, alpha: .9 })
      .stroke({ color: 0xffffff, width: 1.5, alpha: .85 });
    this.riftCoreOuter.moveTo(-22, 0).lineTo(-15, 0).moveTo(15, 0).lineTo(22, 0)
      .stroke({ color: 0xffffff, width: 1.3, alpha: .65 });
    this.riftCoreInner.poly([0, -5, 7, 0, 0, 5, -7, 0]).fill({ color: 0xffffff, alpha: .92 });
    this.riftCore.position.set(l.center.x, l.center.y);
    this.riftCore.addChild(this.riftCoreOuter, this.riftCoreInner);
    this.riftCoreOuter.tint = palette.riftCyan;
    this.riftCoreInner.tint = palette.costFacetLight;
    this.addChild(tracks, this.rift, this.riftCore);

    for (let i = 0; i < 12; i++) {
      const sprite = new Sprite(this.glow); sprite.anchor.set(.5); sprite.blendMode = 'add';
      sprite.width = i < 6 ? 100 : 14; sprite.height = i < 6 ? 12 : 6;
      this.addChild(sprite); this.nodes.push(sprite);
    }
    for (let i = 0; i < (quality === 'eco' ? 12 : 24); i++) {
      const sprite = new Sprite(this.glow); sprite.anchor.set(.5); sprite.width = sprite.height = 5 + i % 4;
      sprite.tint = i % 2 ? palette.moteIce : palette.moteCyan; sprite.blendMode = 'add'; this.addChild(sprite); this.motes.push({ sprite, seed: i * .618033 });
    }
    for (const top of [true, false]) {
      const alarm = new Sprite(this.glow); alarm.anchor.set(.5); alarm.width = l.width * 1.4; alarm.height = 170;
      alarm.position.set(l.width / 2, top ? l.hud.height : l.height); alarm.tint = palette.riftAlert; alarm.blendMode = 'add'; alarm.alpha = 0;
      this.alarms.push(alarm); this.addChild(alarm);
    }
    // 底部 min(12vh, 90px) 只收束背景和粒子，手牌独立绘制。按累计透明度计算每层增量。
    const fadeH = Math.min(l.height * .12, 90 / l.scale);
    const fade = new Graphics();
    let previous = 0;
    for (let i = 1; i <= 24; i++) {
      const t = i / 24, opacity = t * t * (3 - 2 * t);
      const depth = fadeH * (1 - (i - 1) / 24);
      fade.rect(-bleed, l.height - depth, l.width + bleed * 2, depth).fill({ color: palette.boardFallback, alpha: (opacity - previous) / (1 - previous) });
      previous = opacity;
    }
    this.addChild(fade);
  }
  /** 桌面散热涡轮或示波器触发时，向战场中线能量裂隙注入短促过载闪光。 */
  pulseRiftSurge(intensity = 1): void {
    this.riftSurge = Math.min(1.5, Math.max(this.riftSurge, intensity));
    this.riftSurgeAt = 0;
  }
  getRiftSurge(): number { return this.riftSurge; }
  tick(time: number, state?: BattleState): void {
    const l = this.layout, w = l.handZone.width, palette = this.palette;
    const overloaded = !!state?.enemyPhaseTwoTriggered;
    if (this.riftSurge > 0) {
      if (!this.riftSurgeAt) this.riftSurgeAt = time;
      const elapsed = Math.max(0, time - this.riftSurgeAt);
      this.riftSurge = Math.max(0, this.riftSurge - (elapsed > 0 ? elapsed * 0.0024 : 0.04));
      this.riftSurgeAt = time;
    }
    const surge = Math.min(1, this.riftSurge);
    const riftTint = surge > .35 ? palette.costFacetLight : overloaded ? palette.riftAlert : palette.riftCyan;
    this.rift.tint = riftTint;
    this.rift.alpha = Math.min(1, .82 + surge * .45);
    this.riftCoreOuter.tint = surge > .25 ? palette.atkBorder : riftTint;
    this.riftCoreInner.tint = surge > .25 ? 0xffffff : overloaded ? palette.hpText : palette.costFacetLight;
    const pulse = 1 + Math.sin(time * (overloaded ? .007 : .0032)) * (overloaded ? .1 : .055) + surge * .28;
    this.riftCore.scale.set(pulse);
    this.riftCoreInner.alpha = Math.min(1, .68 + Math.sin(time * .0045) * .28 + surge * .35);
    for (let i = 0; i < this.nodes.length; i++) {
      const s = this.nodes[i];
      const t = (time * (i < 6 ? .00012 : .0002) + i / 6) % 1;
      s.x = l.handZone.x + 18 + t * (w - 36);
      s.y = i < 6 ? l.center.y + Math.sin(t * Math.PI * 6 + i) * 3 : (i % 2 ? l.playerSlots : l.enemySlots)[0].y + (i % 3 ? 1 : -1) * (l.unitHeight / 2 + 10);
      s.tint = surge > .3 && i < 6 ? palette.atkBorder : overloaded ? (i % 2 ? palette.riftViolet : palette.riftAlert) : (i % 2 ? palette.moteIce : palette.riftCyan);
      s.alpha = Math.min(1, .35 + Math.sin(time * .004 + i) * .2 + (i < 6 ? surge * .55 : 0));
    }
    for (let i = 0; i < this.motes.length; i++) {
      const { sprite: s, seed } = this.motes[i];
      s.tint = overloaded ? (i % 2 ? palette.riftViolet : palette.riftAlert) : (i % 2 ? palette.moteIce : palette.moteCyan);
      s.x = (seed % 1) * l.width + Math.sin(time * .0005 + seed) * 8;
      s.y = l.hud.height + (1 - (time * .000025 + seed) % 1) * (l.height - l.hud.height); s.alpha = .4 + Math.sin(time * .001 + seed) * .2;
    }
    this.alarms[0].alpha = state && state.enemy.hp <= 8 ? .12 + Math.sin(time * .003) * .07 : 0;
    this.alarms[1].alpha = state && state.player.hp <= 8 ? .16 + Math.sin(time * .003) * .09 : 0;
  }
  override destroy(): void { super.destroy({ children: true }); this.glow.destroy(true); }
}
