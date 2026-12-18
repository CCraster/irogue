import { formatCard } from '../themes/formatCard';
import { VISUAL_TOKENS, type PixiPalette } from '../themeTokens';
import { Container, Graphics, Sprite, Text } from 'pixi.js';
import type { BoardUnit, CardDef, CardLabMod, RulesVersion } from '../engine/types';
import { CARDS_BY_ID } from '../engine/cards';
import { getPrimaryBranchForCard, type ArchetypeBranchName } from '../engine/draftHints';
import type { CardPresentation, ThemePack } from '../themes/types';
import { loadTexture } from './Textures';
import { CardArt, polygon } from './CardArt';

const defaultPalette = VISUAL_TOKENS.pixi;
const { hostile: defaultHostileMetal, ...RARITY_METALS } = defaultPalette.rarity;
export { RARITY_METALS };
const cardText = 0xeef8ff;
const bronzeCardText = 0xf6f0e4;
const emerald = 0x72ffab;
const upgradeGold = 0xe8c468;
const upgradeGoldLight = 0xfff0be;

const BRANCH_CREST_COLORS: Record<ArchetypeBranchName, number> = {
  铺场扩容: 0x55dfff,
  回收联动: 0x5be7c4,
  破盾反击: 0x72e7a8,
  叠甲重炮: 0xf2c46d,
  冰冻碎甲: 0x7ce8ff,
  脚本连招: 0xd5a8ff,
};

/** 6 种构筑分支的统一矢量微徽标（单卡最多 1 枚，位于手牌卡画右下内角）。 */
function drawBranchCrest(g: Graphics, branch: ArchetypeBranchName, cx: number, cy: number, r: number): void {
  const color = BRANCH_CREST_COLORS[branch];
  g.circle(cx, cy + 0.6, r + 1.4).fill({ color: 0x050912, alpha: 0.9 });
  g.circle(cx, cy, r).fill({ color: 0x0e1828, alpha: 0.95 }).stroke({ color, width: 1.05, alpha: 0.9 });
  switch (branch) {
    case '铺场扩容':
      g.moveTo(cx - r * 0.45, cy).lineTo(cx + r * 0.35, cy - r * 0.38)
        .moveTo(cx - r * 0.45, cy).lineTo(cx + r * 0.35, cy + r * 0.38)
        .stroke({ color, width: 1.15 });
      g.circle(cx - r * 0.45, cy, 1.35).fill(0xffffff)
        .circle(cx + r * 0.38, cy - r * 0.38, 1.3).fill(color)
        .circle(cx + r * 0.38, cy + r * 0.38, 1.3).fill(color);
      break;
    case '回收联动':
      g.arc(cx, cy, r * 0.48, -Math.PI * 0.75, Math.PI * 0.65).stroke({ color, width: 1.25 });
      g.poly([cx + r * 0.56, cy - r * 0.12, cx + r * 0.25, cy - r * 0.46, cx + r * 0.58, cy - r * 0.46]).fill(color);
      g.poly([cx - r * 0.56, cy + r * 0.12, cx - r * 0.25, cy + r * 0.46, cx - r * 0.58, cy + r * 0.46]).fill(color);
      break;
    case '破盾反击':
      g.poly([cx, cy - r * 0.58, cx + r * 0.46, cy - r * 0.34, cx + r * 0.38, cy + r * 0.22, cx, cy + r * 0.58, cx - r * 0.38, cy + r * 0.22, cx - r * 0.46, cy - r * 0.34])
        .stroke({ color, width: 1.1 });
      g.moveTo(cx + r * 0.12, cy - r * 0.42).lineTo(cx - r * 0.12, cy).lineTo(cx + r * 0.14, cy + r * 0.08).lineTo(cx - r * 0.12, cy + r * 0.46)
        .stroke({ color: 0xfff0c2, width: 1.05 });
      break;
    case '叠甲重炮':
      g.roundRect(cx - r * 0.52, cy - r * 0.28, r * 0.76, r * 0.56, 1.4).fill({ color, alpha: 0.32 }).stroke({ color, width: 1.1 });
      g.moveTo(cx + r * 0.24, cy).lineTo(cx + r * 0.6, cy).stroke({ color: 0xfff0c2, width: 1.5 });
      break;
    case '冰冻碎甲':
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        g.moveTo(cx - Math.cos(a) * r * 0.56, cy - Math.sin(a) * r * 0.56)
          .lineTo(cx + Math.cos(a) * r * 0.56, cy + Math.sin(a) * r * 0.56)
          .stroke({ color, width: 1.1 });
      }
      g.circle(cx, cy, 1.35).fill(0xffffff);
      break;
    case '脚本连招':
      g.moveTo(cx - r * 0.46, cy - r * 0.34).lineTo(cx - r * 0.1, cy).lineTo(cx - r * 0.46, cy + r * 0.34)
        .moveTo(cx + r * 0.04, cy - r * 0.34).lineTo(cx + r * 0.42, cy).lineTo(cx + r * 0.04, cy + r * 0.34)
        .stroke({ color, width: 1.25 });
      break;
  }
}

/** 将轴对齐矩形裁剪到斜向扫光带 x - k*y ∈ [lo, hi]，避免 iOS WebGL 模板遮罩与加色混合冲突。 */
function clipSheenBand(rx: number, ry: number, cx: number, halfWidth: number, slope = 0.42): number[] {
  let pts: [number, number][] = [[-rx, -ry], [rx, -ry], [rx, ry], [-rx, ry]];
  const clipHalfPlane = (bound: number, keepGreater: boolean) => {
    const out: [number, number][] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const da = (a[0] - slope * a[1]) - bound;
      const db = (b[0] - slope * b[1]) - bound;
      const inA = keepGreater ? da >= 0 : da <= 0;
      const inB = keepGreater ? db >= 0 : db <= 0;
      if (inA !== inB) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      if (inB) out.push(b);
    }
    pts = out;
  };
  clipHalfPlane(cx - halfWidth, true);
  if (pts.length < 3) return [];
  clipHalfPlane(cx + halfWidth, false);
  if (pts.length < 3) return [];
  const flat: number[] = [];
  for (const [x, y] of pts) flat.push(x, y);
  return flat;
}

export interface CardViewOptions {
  def: CardDef; theme: ThemePack; art: CardArt; mode: 'hand' | 'board'; width: number; height: number;
  unit?: BoardUnit; upgraded?: boolean; labMod?: CardLabMod; overdraftAmount?: number; cost?: number; canPlay?: boolean; canAttack?: boolean; comboActive?: boolean;
  rulesVersion?: RulesVersion;
}
export function label(text: string, size: number, fill = cardText, variant: 'title' | 'body' | 'speech' = 'title'): Text {
  const fontFamily = /^[+-]?\d+$/.test(text) ? 'ui-monospace, Menlo, monospace'
    : 'Inter, "PingFang SC", "SF Pro Display", "Microsoft YaHei", system-ui, sans-serif';
  // 牌桌最多以 2× 渲染。只提高文字纹理的采样率，避免放大整个画布或随手牌缩放反复生成纹理。
  return new Text({ text, resolution: 2, roundPixels: true, style: { fontFamily,
    fontSize: size, fontWeight: variant === 'speech' ? '600' : variant === 'body' ? '400' : '700', fill,
    stroke: variant === 'speech' ? undefined : { color: 0x060b1a, width: size >= 20 ? 3.5 : 2 }, align: 'center' } });
}
export function accentFor(def: CardDef, palette: PixiPalette = defaultPalette): number {
  if (def.archetype === 'defense') return palette.rarity.common.light;
  if (def.archetype === 'control') return palette.moteIce;
  if (def.archetype === 'enemy') return (palette.rarity.hostile ?? defaultHostileMetal).gem;
  if (def.type === 'spell') return palette.riftViolet;
  return palette.riftCyan;
}

/** 外圈倒角下移两像素形成厚度，折射面和高光由同一组八角顶点定位。 */
function costCrystal(cx: number, cy: number, radius: number, discounted: boolean, palette: PixiPalette): Graphics {
  const rim = discounted ? emerald : palette.costRim;
  const glow = discounted ? emerald : palette.riftCyan;
  const vertices = polygon(cx, cy, radius - 2, 8);
  const gem = new Graphics()
    .poly(polygon(cx, cy, radius + 5, 8)).fill({ color: glow, alpha: .09 })
    .poly(polygon(cx, cy, radius + 3, 8)).fill({ color: glow, alpha: .28 })
    .poly(polygon(cx, cy + 2, radius, 8)).fill(palette.costOuter).stroke({ color: palette.costOuterStroke, width: 2 })
    .poly(polygon(cx, cy, radius, 8)).fill(palette.costOuter).stroke({ color: palette.costOuterStroke, width: 1 })
    .poly(vertices).fill(discounted ? palette.costMidDiscount : palette.costMid)
    .poly(polygon(cx, cy, radius - 6, 8)).fill(discounted ? 0x064947 : palette.costInner);
  const refraction = [.68, .26, .29, .54, .22, .42, .52, .15];
  for (let i = 0; i < 8; i++) {
    const a = i * 2, b = (a + 2) % 16;
    gem.poly([cx, cy, vertices[a], vertices[a + 1], vertices[b], vertices[b + 1]])
      .fill({ color: i % 2 ? palette.costFacetDark : palette.costFacetLight, alpha: refraction[i] });
  }
  gem.poly(vertices).stroke({ color: rim, width: 1.5 })
    .moveTo(cx - 9, cy - 9).lineTo(cx, cy - 13).lineTo(cx + 6, cy - 10).stroke({ color: palette.costFacetLight, width: 1.4 })
    .circle(cx - 6, cy - 10, 1.8).fill(0xffffff);
  return gem;
}
/** 方案 3 · 精致纹章浮雕大盾尺寸指标（按卡高自适应比例，桌面还原精致盾形，手机竖屏不越槽位戳下方标签）。 */
export function tauntShieldMetrics(w: number, h: number, pad = 0) {
  const s = Math.min(1, h / 110);
  const halfW = w / 2 + (5.5 * s + 2) + pad;
  const topPeakY = -h / 2 - (9.5 * s + 1.5) - pad * 1.05;
  const topShoulderY = -h / 2 - (2.8 * s + 0.6) - pad * 0.85;
  const sideTopY = topShoulderY + 4.8;
  const botCurveStartY = h / 2 - 14 * s;
  const botCtrlY = h / 2 + (5.5 * s + 0.8) + pad * 0.8;
  const botMidY = h / 2 + (8.8 * s + 1.5) + pad;
  const botKeelY = h / 2 + (11 * s + 2.5) + pad * 1.05;
  return { halfW, topPeakY, topShoulderY, sideTopY, botCurveStartY, botCtrlY, botMidY, botKeelY };
}

/** 方案 3 · 纹章浮雕大盾路径：顶部双侧优雅凹弧盾肩 + 垂直装甲侧翼 + 底部贝塞尔流线盾弧。 */
function traceTauntShieldPath(target: Graphics, w: number, h: number, pad = 0, offsetX = 0, offsetY = 0): Graphics {
  const m = tauntShieldMetrics(w, h, pad);
  const ox = offsetX, oy = offsetY;
  const shoulderCorner = Math.min(4.2, m.halfW * 0.09);
  const dipCtrlX = m.halfW * 0.44;
  const dipCtrlY = m.topShoulderY + 2.4;
  const botCtrlX = m.halfW * 0.48;
  return target
    .moveTo(ox, m.topPeakY + oy)
    .quadraticCurveTo(-dipCtrlX + ox, dipCtrlY + oy, -m.halfW + shoulderCorner + ox, m.topShoulderY + oy)
    .quadraticCurveTo(-m.halfW + ox, m.topShoulderY + oy, -m.halfW + ox, m.sideTopY + oy)
    .lineTo(-m.halfW + ox, m.botCurveStartY + oy)
    .bezierCurveTo(-m.halfW + ox, m.botCtrlY + oy, -botCtrlX + ox, m.botMidY + oy, ox, m.botKeelY + oy)
    .bezierCurveTo(botCtrlX + ox, m.botMidY + oy, m.halfW + ox, m.botCtrlY + oy, m.halfW + ox, m.botCurveStartY + oy)
    .lineTo(m.halfW + ox, m.sideTopY + oy)
    .quadraticCurveTo(m.halfW + ox, m.topShoulderY + oy, m.halfW - shoulderCorner + ox, m.topShoulderY + oy)
    .quadraticCurveTo(dipCtrlX + ox, dipCtrlY + oy, ox, m.topPeakY + oy)
    .closePath();
}

/** 绘制多层递减透明度的柔和外羽化光晕，避免单层硬边描边在遮挡或边缘处产生生硬截断。 */
function drawFeatheredGlow(
  target: Graphics, w: number, h: number, taunt: boolean,
  outerColor: number, coreColor: number,
  layers: readonly (readonly [pad: number, width: number, alpha: number, core?: boolean])[],
): void {
  for (const [pad, width, alpha, core] of layers) {
    const color = core ? coreColor : outerColor;
    if (taunt) {
      traceTauntShieldPath(target, w, h, pad).stroke({ color, width, alpha, join: 'round' });
    } else {
      target.roundRect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2, 10 + pad * .9)
        .stroke({ color, width, alpha });
    }
  }
}

/** 显示结构只在状态/布局变化时重建；Ticker 仅更新 alpha、tint 与变换。 */
export class CardSprite extends Container {
  readonly dropShadow = new Graphics();
  readonly pulse = new Graphics();
  readonly hoverRim?: Graphics;
  readonly targetRing = new Graphics();
  readonly flashLayer = new Graphics();
  readonly body = new Container();
  /** 手牌数值独立成层，棋盘统一置顶，扇形重叠时也能读出相邻攻血。 */
  readonly stats = new Container();
  readonly statValues: number[] = [];
  private comboGlow = new Graphics();
  readonly widthPx: number;
  readonly heightPx: number;
  readonly defId: string;
  readonly taunt: boolean;
  private highlighted = false;
  readonly rarity: CardPresentation['rarity'];
  private shield?: Graphics;
  private sheen?: Graphics;
  private sheenTint = cardText;
  private artImage?: Sprite;
  private artFallback?: Sprite;
  private artFadeStart?: number;
  private damageSpark?: Graphics;
  readonly effectEmblem?: Graphics;
  private ready: boolean;
  private accent: number;
  private palette: PixiPalette;
  constructor(readonly options: CardViewOptions) {
    super();
    const { def, theme, art, mode, width: w, height: h, unit } = options;
    const palette = this.palette = VISUAL_TOKENS.pixi;
    const inkText = bronzeCardText;
    const hostileMetal = palette.rarity.hostile;
    this.widthPx = w; this.heightPx = h; this.defId = def.id; this.taunt = unit?.hasTaunt ?? false;
    this.accent = accentFor(def, palette); this.ready = !!(options.canPlay || options.canAttack);
    this.eventMode = 'none';
    const playableGlow = 0x4ef2a1;
    const playableCore = 0xb8ffdb;
    const comboAmber = 0xffc94d;
    const comboCore = 0xfff0a8;
    // 深色投影独立拆到 body 最底层（严格位于光晕之下），避免底部投影盖黑截断外圈光效。
    this.dropShadow.roundRect(-w / 2 + 1, -h / 2 + 5, w, h, 10).fill({ color: 0x000309, alpha: .78 });
    if (this.taunt) {
      traceTauntShieldPath(this.dropShadow, w, h, 0, 1, 3.5).fill({ color: 0x000309, alpha: .72 });
    }
    // 外圈呼吸光严格专属实时战斗状态：翡翠绿 = 可打出/可攻击；炽琥珀金 = 连击/条件已触发（二者互斥不叠糊）。
    // 挂入 this.body 内并采用 6 层柔化羽化，随卡面呼吸浮动/缩放/拒动抖动保持完全同步且边缘自然渐隐。
    drawFeatheredGlow(this.pulse, w, h, this.taunt, playableGlow, playableCore, [
      [7.2, 3.8, .04],
      [5.8, 4.0, .09],
      [4.4, 3.6, .18],
      [3.1, 2.8, .36],
      [2.2, 2.2, .9],
      [1.6, 1.0, .78, true],
    ]);
    drawFeatheredGlow(this.comboGlow, w, h, this.taunt, comboAmber, comboCore, [
      [7.5, 4.0, .05],
      [6.0, 4.2, .11],
      [4.6, 3.8, .21],
      [3.2, 3.0, .4],
      [2.2, 2.4, .94],
      [1.6, 1.2, .88, true],
    ]);
    this.comboGlow.visible = this.ready && !!options.comboActive;
    this.pulse.visible = this.ready && !options.comboActive;
    this.body.addChild(this.dropShadow, this.pulse, this.comboGlow);
    if (mode === 'hand') {
      this.hoverRim = new Graphics();
      const hoverColor = palette.heroFrameOuter;
      const hoverCore = 0xfff3d4;
      // Pixi 每次描边都会结束当前路径，光晕、亮边与反光各自绘制完整轮廓。
      for (const [width, color, alpha] of [[9, hoverColor, .22], [3, hoverColor, 1], [1, hoverCore, 1]]) {
        this.hoverRim.roundRect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6, 12).stroke({ color, width, alpha });
      }
      this.hoverRim.visible = false;
      this.body.addChild(this.hoverRim);
    }
    this.addChild(this.body, this.stats);
    this.rarity = theme.cards[def.id]?.rarity ?? 'common';
    const hostile = mode === 'board' && unit?.owner === 'enemy';
    const metal = hostile ? hostileMetal : palette.rarity[this.rarity];
    if (mode === 'board') {
      const shadow = new Graphics();
      for (const [r, alpha] of [[.61, .1], [.5, .2], [.39, .3]]) shadow.ellipse(0, h / 2 + 8, w * r, w * r * .26).fill({ color: 0x000207, alpha });
      this.addChildAt(shadow, 0);
    }
    const g = new Graphics();
    // 稀有度仅由卡框金属质感、翼饰、冠饰与底部宝石表达，不在卡框外围画常亮柔光以免与实时战斗状态光混淆。
    if (this.taunt) {
      const m = tauntShieldMetrics(w, h, 0);
      const baseFill = hostile ? 0x260c15 : 0x1d1915;
      const topRelief = hostile ? 0x5c2034 : 0x4a3f33;
      const outerCasing = hostile ? 0x14050a : 0x0d0a07;
      const shieldRim = hostile ? 0xf59ab2 : 0xe7d8be;
      const innerLine = hostile ? 0xb85270 : this.rarity !== 'common' ? metal.light : 0x8f7a5d;
      // 外层深铁底与厚重阴影描边。
      traceTauntShieldPath(g, w, h, 0).fill(baseFill).stroke({ color: outerCasing, width: 4.5, join: 'round' });
      // 上半盾肩浅色浮雕金属光泽层，营造自上而下的金属立体渐变质感。
      const shoulderInset = Math.min(4.2, m.halfW * 0.09);
      g.moveTo(0, m.topPeakY + 1)
        .quadraticCurveTo(-m.halfW * 0.44, m.topShoulderY + 3.2, -m.halfW + shoulderInset, m.topShoulderY + 1)
        .quadraticCurveTo(-m.halfW + 1, m.topShoulderY + 1, -m.halfW + 1, m.sideTopY)
        .lineTo(-m.halfW + 1, -h * 0.08)
        .lineTo(m.halfW - 1, -h * 0.08)
        .lineTo(m.halfW - 1, m.sideTopY)
        .quadraticCurveTo(m.halfW - 1, m.topShoulderY + 1, m.halfW - shoulderInset, m.topShoulderY + 1)
        .quadraticCurveTo(m.halfW * 0.44, m.topShoulderY + 3.2, 0, m.topPeakY + 1)
        .closePath()
        .fill({ color: topRelief, alpha: 0.72 });
      // 拉丝亮金属主轮廓 + 盾内稀有度金属嵌条（高稀有度嘲讽以盾内嵌条承接，避免外翼穿模）。
      traceTauntShieldPath(g, w, h, 0).stroke({ color: shieldRim, width: 2.1, join: 'round' });
      traceTauntShieldPath(g, w, h, -2.6).stroke({ color: innerLine, width: !hostile && this.rarity !== 'common' ? 1.3 : 1, alpha: !hostile && this.rarity !== 'common' ? 0.88 : 0.76, join: 'round' });
      // 三枚纹章盾铆钉：左右盾肩 + 底部盾尖中心；史诗与传说嵌入稀有度宝石核心。
      const studPoints: readonly [number, number][] = [
        [-m.halfW + 4, m.sideTopY + 3.5],
        [m.halfW - 4, m.sideTopY + 3.5],
        [0, m.botKeelY - 5.2],
      ];
      const jewelStud = !hostile && (this.rarity === 'epic' || this.rarity === 'legendary');
      for (const [sx, sy] of studPoints) {
        g.circle(sx, sy + 0.6, 2.4).fill(outerCasing);
        g.circle(sx, sy, jewelStud ? 1.8 : 1.5).fill(jewelStud ? metal.light : shieldRim);
        if (jewelStud) g.circle(sx, sy, 0.95).fill(metal.gem);
      }
      // 传说嘲讽盾专属：贴合盾尖的冷钛金纹章盾冠与电青菱钻，位于卡框顶沿之上，零穿模且不压标题。
      if (!hostile && this.rarity === 'legendary') {
        const crestW = Math.min(m.halfW * 0.56, 30);
        const crestTop = m.topPeakY - 3.6;
        const crestSideY = m.topShoulderY + 0.8;
        const crestInnerY = Math.min(-h / 2 - 1.5, m.topPeakY + 5.8);
        g.poly([
          0, crestTop,
          crestW * 0.44, m.topPeakY + 1.2,
          crestW, crestSideY - 1.8,
          crestW * 0.84, crestSideY + 2.2,
          crestW * 0.36, crestInnerY + 0.8,
          0, crestInnerY + 2.2,
          -crestW * 0.36, crestInnerY + 0.8,
          -crestW * 0.84, crestSideY + 2.2,
          -crestW, crestSideY - 1.8,
          -crestW * 0.44, m.topPeakY + 1.2,
        ]).fill(metal.metal).stroke({ color: metal.light, width: 1.15, join: 'round' });
        const gemCy = (crestTop + crestInnerY + 2.2) / 2;
        g.poly([0, gemCy - 3.6, 3.8, gemCy, 0, gemCy + 3.6, -3.8, gemCy])
          .fill(palette.riftCyan).stroke({ color: metal.light, width: 0.9 });
        g.circle(0, gemCy - 0.6, 1.1).fill(0xffffff);
      }
    }
    const innerFill = hostile ? 0x160812 : this.rarity === 'epic' ? 0x0b0718 : this.rarity === 'legendary' ? 0x0f0e0a : 0x11100e;
    // 多层倒角交替使用高光与暗槽，保留顶部亮边和底部投影。
    for (const [inset, fill, stroke] of [[0, metal.dark, palette.boardFallback], [2, metal.metal, metal.light], [5, metal.dark, metal.metal], [7, innerFill, metal.light]]) {
      g.roundRect(-w / 2 + inset, -h / 2 + inset, w - inset * 2, h - inset * 2, Math.max(3, 10 - inset))
        .fill(fill).stroke({ color: stroke, width: inset === 2 ? 1.5 : .85 });
    }
    g.moveTo(-w / 2 + 10, -h / 2 + 3).lineTo(w / 2 - 10, -h / 2 + 3).stroke({ color: metal.light, width: 1.7, alpha: .92 });
    g.moveTo(-w / 2 + 8, h / 2 - 3).lineTo(w / 2 - 8, h / 2 - 3).stroke({ color: 0x000000, width: 2, alpha: .6 });
    if (this.rarity === 'common') {
      g.moveTo(-w / 2 + 3.5, -10).lineTo(-w / 2 + 3.5, 10).stroke({ color: metal.light, alpha: .3, width: .8 });
      g.moveTo(w / 2 - 3.5, -10).lineTo(w / 2 - 3.5, 10).stroke({ color: metal.light, alpha: .3, width: .8 });
    }
    if (!hostile && this.rarity === 'rare') {
      // 稀有卡顶部冰蓝亮带；非嘲讽态保留左右晶棱侧标，嘲讽态收纳至盾内嵌条。
      g.moveTo(-w / 2 + 14, -h / 2 + 5.5).lineTo(w / 2 - 14, -h / 2 + 5.5).stroke({ color: metal.gem, width: 1.2, alpha: .75 });
      if (!this.taunt) {
        for (const side of [-1, 1]) {
          g.poly([side * (w / 2 - 1), -12, side * (w / 2 + 2.5), -6, side * (w / 2 + 2.5), 6, side * (w / 2 - 1), 12])
            .fill(metal.metal).stroke({ color: metal.light, width: .9 });
        }
      }
    }
    if (!hostile && this.rarity === 'epic') {
      // 史诗卡内圈霓虹紫能量轨；非嘲讽态保留外延紫翼，嘲讽态收纳至盾内嵌条与铆钉宝石。
      g.roundRect(-w / 2 + 5.5, -h / 2 + 5.5, w - 11, h - 11, 5).stroke({ color: metal.gem, width: 1, alpha: .55 });
      if (!this.taunt) {
        for (const side of [-1, 1]) {
          g.poly([side * (w / 2 - 1), -20, side * (w / 2 + 4), -11, side * (w / 2 + 2.5), 0, side * (w / 2 + 4), 11, side * (w / 2 - 1), 20])
            .fill(metal.metal).stroke({ color: metal.light, width: 1 });
          g.circle(side * (w / 2 + 1.5), 0, 1.8).fill(metal.light);
        }
      }
    }
    if (!hostile && this.rarity === 'legendary') {
      // 传说卡冷钛金双轨内框；非嘲讽态绘制收薄上移的纹章顶冠与侧翼，避免下探压盖卡名。
      g.roundRect(-w / 2 + 5.5, -h / 2 + 5.5, w - 11, h - 11, 5).stroke({ color: palette.riftCyan, width: .9, alpha: .7 });
      if (!this.taunt) {
        const crownDrop = mode === 'board' ? 1.2 : 2.6;
        const crownTop = mode === 'board' ? -h / 2 - 9.2 : -h / 2 - 11;
        const wingPeak = mode === 'board' ? -h / 2 - 6.8 : -h / 2 - 8.5;
        for (const side of [-1, 1]) {
          g.poly([side * (w / 2 - 1), -24, side * (w / 2 + 4.5), -14, side * (w / 2 + 2.5), -4, side * (w / 2 + 4.5), 4, side * (w / 2 + 4.5), 14, side * (w / 2 - 1), 24])
            .fill(metal.metal).stroke({ color: metal.light, width: 1.1 });
          g.circle(side * (w / 2 + 2), 0, 1.8).fill(palette.riftCyan);
          g.poly([
            0, crownTop,
            side * w * .15, -h / 2 - 4.4,
            side * w * .31, wingPeak,
            side * w * .39, -h / 2 - 0.5,
            side * w * .27, -h / 2 + crownDrop,
            side * w * .12, -h / 2 + crownDrop * 0.7,
            0, -h / 2 + crownDrop,
          ]).fill(metal.metal).stroke({ color: metal.light, width: 1.05, join: 'round' });
          g.circle(side * w * .23, -h / 2 - 3.6, 1.45).fill(palette.costRim);
        }
        const gemCy = -h / 2 - (mode === 'board' ? 3.4 : 4.2);
        g.poly([0, gemCy - 4.4, 4.2, gemCy, 0, gemCy + 4.4, -4.2, gemCy])
          .fill(palette.riftCyan).stroke({ color: metal.light, width: .85 });
        g.circle(0, gemCy - 0.8, 1.1).fill(0xffffff);
      }
    }
    if (options.upgraded) {
      // 全站统一暖钛金锻造强化态：保留外框稀有度本色与侧翼，通过内圈双层流金嵌线与四角星钻表达强化。
      g.roundRect(-w / 2 + 5.2, -h / 2 + 5.2, w - 10.4, h - 10.4, 6).stroke({ color: upgradeGold, width: 1.65, alpha: .98 });
      g.roundRect(-w / 2 + 7.2, -h / 2 + 7.2, w - 14.4, h - 14.4, 4.5).stroke({ color: upgradeGoldLight, width: .8, alpha: .74 });
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const px = sx * (w / 2 - 6.5), py = sy * (h / 2 - 6.5);
        g.poly([px, py - 2.9, px + 2.9, py, px, py + 2.9, px - 2.9, py]).fill(upgradeGoldLight).stroke({ color: upgradeGold, width: .65 });
      }
    }
    this.body.addChild(g);
    const presentation = formatCard(theme, def.id, options.upgraded, options.rulesVersion ?? 0);
    const compactBoard = mode === 'board' && h < 96;
    const artWindow = new Container();
    const artW = compactBoard ? w - 14 : w - 16;
    // 矮横屏先留出两行效果与底部攻血徽章，再给插画分配剩余高度。
    const handArtHeight = Math.max(12, Math.min(h * .35, h - (h < 130 ? 82 : 98)));
    const artH = mode === 'board' ? (compactBoard ? Math.max(36, h - 32) : h - 34) : handArtHeight;
    const artY = mode === 'board' ? -h / 2 + (compactBoard ? 15 : 16) : -h / 2 + (h < 130 ? 25 : 30);
    const artMask = new Graphics().roundRect(-artW / 2, artY, artW, artH, 5).fill(0xffffff);
    const fallbackTex = art.get(presentation?.iconKey ?? 'unknown', this.accent);
    const artSprite = new Sprite(fallbackTex);
    artSprite.anchor.set(.5);
    // 占位图与高清插画统一采用等比 cover + mask 裁剪，严禁非等比拉伸形变。
    const fallbackCover = Math.max(artW / Math.max(1, fallbackTex.width), artH / Math.max(1, fallbackTex.height));
    artSprite.scale.set(fallbackCover);
    artSprite.y = artY + artH / 2;
    artWindow.addChild(artSprite); artWindow.mask = artMask; this.body.addChild(artWindow, artMask);
    const artBorderColor = !hostile && this.rarity !== 'common' ? metal.light : this.accent;
    const artFrame = new Graphics().roundRect(-artW / 2, artY, artW, artH, 5).stroke({ color: artBorderColor, width: this.rarity === 'common' ? .9 : 1.2, alpha: this.rarity === 'common' ? .72 : .92 });
    for (let i = 0; i < 4; i++) artFrame.rect(-artW / 2, artY + i * 2, artW, 2).fill({ color: 0x000000, alpha: .25 - i * .05 });
    // 统一战术金属纹章风：用画框顶沿高光金属线替代赛博瞄准折角，消除混搭。
    if (!hostile && this.rarity !== 'common') {
      artFrame.moveTo(-artW / 2 + 6, artY + 1).lineTo(artW / 2 - 6, artY + 1)
        .stroke({ color: metal.light, width: 1.1, alpha: .75 });
    }
    this.body.addChild(artFrame);
    // 稀有度宝石位于卡画底沿中线，四档尺寸、翼饰与光晕递增。
    const gemY = artY + artH + 1;
    if (this.rarity === 'common') {
      const pip = new Graphics().poly([0, gemY - 3, 3.2, gemY, 0, gemY + 3, -3.2, gemY])
        .fill(metal.dark).stroke({ color: metal.metal, width: .9 });
      this.body.addChild(pip);
    } else {
      const gemScale = compactBoard ? .76 : 1;
      const r = (this.rarity === 'legendary' ? (mode === 'hand' ? 7.2 : 7.8) : this.rarity === 'epic' ? (mode === 'hand' ? 6.2 : 6.8) : (mode === 'hand' ? 5.2 : 5.8)) * gemScale;
      const wing = (this.rarity === 'legendary' ? 22 : this.rarity === 'epic' ? 16 : 12) * gemScale;
      const gem = new Graphics();
      // 视觉层级降噪：稀有度宝石仅保留克制静态晕影，让交互目标与可出牌光效占据视觉首位。
      gem.circle(0, gemY, r + 3.2).fill({ color: metal.gem, alpha: this.rarity === 'legendary' ? .22 : this.rarity === 'epic' ? .18 : .14 });
      for (const side of [-1, 1]) {
        gem.moveTo(side * (r + 2.5), gemY).lineTo(side * wing, gemY).stroke({ color: metal.light, width: 1.4, alpha: .85 });
        if (this.rarity === 'epic' || this.rarity === 'legendary') {
          gem.poly([side * (r + 2), gemY - 2.2, side * (wing - 2), gemY, side * (r + 2), gemY + 2.2]).fill({ color: metal.metal, alpha: .9 });
        }
      }
      gem.poly([0, gemY - r - 2.2, r + 2.2, gemY, 0, gemY + r + 2.2, -r - 2.2, gemY]).fill(metal.dark).stroke({ color: metal.light, width: 1.3 });
      gem.poly([0, gemY - r, r, gemY, 0, gemY + r, -r, gemY]).fill(metal.gem);
      gem.poly([0, gemY - r, 0, gemY, -r, gemY]).fill({ color: 0xffffff, alpha: .65 });
      gem.poly([0, gemY, r, gemY, 0, gemY + r]).fill({ color: 0x13061e, alpha: .45 });
      if (this.rarity === 'legendary') {
        gem.circle(0, gemY, 2.3).fill(palette.riftCyan);
        gem.circle(0, gemY, 1.1).fill(0xffffff);
      }
      this.body.addChild(gem);
    }
    if (presentation?.artPath) void loadTexture(presentation.artPath).then(texture => {
      if (!texture || this.destroyed) return;
      const image = new Sprite(texture); image.anchor.set(.5); image.position.set(0, artY + artH / 2);
      const cover = Math.max(artW / texture.width, artH / texture.height); image.scale.set(cover);
      image.alpha = 0; artWindow.addChild(image); this.artImage = image; this.artFallback = artSprite;
    });
    if (mode === 'hand') {
      const gemRadius = 16, cx = -w / 2 + 4, cy = -h / 2 + 7;
      // 按费用宝石外描边的右沿预留间距，标题始终限制在剩余卡宽内。
      const leftSafe = cx + gemRadius + 1.5 + 4;
      const rightSafe = w / 2 - (w <= 94 ? 14 : 9);
      const titleColor = options.upgraded ? upgradeGoldLight : this.rarity === 'legendary' ? metal.light : this.rarity === 'epic' ? 0xf1dcff : this.rarity === 'rare' ? 0xc2f2ff : inkText;
      const title = label(`${presentation?.name ?? def.id}${options.upgraded ? ' +' : ''}`, w < 110 ? 10 : 12, titleColor);
      title.anchor.set(.5); title.position.set((leftSafe + rightSafe) / 2, -h / 2 + 17);
      if (title.width > rightSafe - leftSafe) {
        const fit = (rightSafe - leftSafe) / title.width;
        title.scale.set(fit, Math.max(.9, fit));
      }
      this.body.addChild(title);
      const boxY = artY + artH + 6, boxH = h / 2 - 25 - boxY;
      const boxFill = this.rarity === 'epic' ? 0x0d081d : this.rarity === 'legendary' ? 0x110e08 : 0x0c0b09;
      const boxStroke = this.rarity === 'common' ? 0x5c4f3d : metal.metal;
      const box = new Graphics().roundRect(-w / 2 + 8, boxY, w - 16, boxH, 4).fill(boxFill)
        .stroke({ color: boxStroke, width: .9, alpha: .78 });
      // shortEffect 是主题的牌面契约；文字在手牌正面直显，无需打开详情。
      const short = presentation.shortEffect ?? '';
      const compactCard = h < 130;
      const effectSize = compactCard ? (short.length > 14 ? 9 : 10) : (w < 110 ? 11 : 12);
      const upgrade = options.upgraded && def.type === 'spell' ? presentation.upgradeSummary : '';
      const showDelta = upgrade && w >= 110 && short.length <= 10 && upgrade.length <= 10;
      // 紧凑横屏也保留完整短效果文案，靠字号与缩放自适应避免吃掉「突袭」「抽牌」等关键效果。
      const effect = label(showDelta ? `${short}\n${upgrade}` : short, effectSize, inkText, 'body');
      effect.style.wordWrap = true;
      effect.style.breakWords = true;
      effect.style.wordWrapWidth = w - 16;
      effect.style.lineHeight = Math.round(effectSize * 1.15);
      effect.style.fontWeight = '600';
      effect.anchor.set(.5);
      effect.position.set(0, boxY + boxH / 2);
      const fitW = (w - 18) / Math.max(1, effect.width);
      const fitH = (boxH - 2) / Math.max(1, effect.height);
      const fitScale = Math.min(1, fitW, fitH);
      if (fitScale < 1) effect.scale.set(fitScale);
      this.body.addChild(box, effect);
      const cost = options.cost ?? def.cost;
      // def 已包含升级效果，按原卡费用同时识别升级和战斗内减费。
      const discounted = cost < CARDS_BY_ID[def.id].cost;
      const costG = costCrystal(cx, cy, gemRadius, discounted, palette);
      const costText = label(String(cost), 19, discounted ? emerald : cardText);
      costText.anchor.set(.5); costText.position.set(cx, cy);
      this.body.addChild(costG, costText);
      if (def.overload) {
        // 过载勋章采用金属倒角六边盾章，与宝石和纹章盾框材质统一。
        const pillW = 24, pillH = 14, px = artW / 2 - pillW - 3, py = artY + 3, cut = 3.5;
        const debtG = new Graphics()
          .poly([px + cut, py + 1, px + pillW - cut, py + 1, px + pillW, py + pillH / 2 + 1, px + pillW - cut, py + pillH + 1, px + cut, py + pillH + 1, px, py + pillH / 2 + 1])
          .fill({ color: 0x07030f, alpha: .85 })
          .poly([px + cut, py, px + pillW - cut, py, px + pillW, py + pillH / 2, px + pillW - cut, py + pillH, px + cut, py + pillH, px, py + pillH / 2])
          .fill({ color: 0x1d0e3a, alpha: .96 }).stroke({ color: palette.rarity.epic.light, width: 1.2, join: 'round' })
          .moveTo(px + cut + 1, py + 1.5).lineTo(px + pillW - cut - 1, py + 1.5).stroke({ color: 0xffffff, width: .8, alpha: .55 });
        const debt = label(`+${def.overload}`, 9.5, palette.rarity.epic.light);
        debt.anchor.set(.5); debt.position.set(px + pillW / 2, py + pillH / 2);
        this.body.addChild(debtG, debt);
      }
      if (options.overdraftAmount && options.overdraftAmount > 0) {
        const odW = 36, odH = 14, ox = artW / 2 - odW - 3, oy = artY + (def.overload ? 19 : 3);
        const odG = new Graphics()
          .roundRect(ox, oy + 1, odW, odH, 4).fill({ color: 0x160506, alpha: .85 })
          .roundRect(ox, oy, odW, odH, 4).fill({ color: 0x4a1618, alpha: .96 }).stroke({ color: 0xffa96b, width: 1.2 });
        const odLabel = label(`透支${options.overdraftAmount}`, 8.5, 0xffe2c2);
        odLabel.anchor.set(.5); odLabel.position.set(ox + odW / 2, oy + odH / 2);
        this.body.addChild(odG, odLabel);
      }
      const primaryBranch = getPrimaryBranchForCard(def);
      if (primaryBranch && artH >= 32) {
        const crest = new Graphics();
        const cr = w < 104 ? 5.2 : 6.2;
        drawBranchCrest(crest, primaryBranch, artW / 2 - cr - 3, artY + artH - cr - 3, cr);
        this.body.addChild(crest);
      }
    } else {
      const status = unit?.frozenTurns ? '冻结' : unit?.summonedThisTurn && !unit.hasRush ? '待命' : options.canAttack ? '可攻击' : unit?.attacksRemaining === 0 ? '已行动' : '就绪';
      const title = label(presentation.name, w < 74 ? 9 : w < 90 ? 10 : 12, hostile ? palette.hpText : options.upgraded ? upgradeGoldLight : inkText);
      title.anchor.set(.5); title.y = -h / 2 + (compactBoard ? 8.5 : 9);
      if (title.width > w - 10) title.scale.set((w - 10) / title.width);
      const text = label(status, compactBoard ? 7.5 : 8, unit?.frozenTurns ? 0xacffff : 0xd9cdb8);
      text.anchor.set(.5);
      if (compactBoard || w < 88) {
        // 紧凑场上槽将状态条贴合在卡画底沿，既不遮挡卡画主体，也不与稀有度宝石及底角攻血徽章挤压。
        const stripW = Math.min(artW - 6, Math.max(30, text.width + 10)), stripH = 11;
        const stripY = artY + artH - stripH / 2 - 2.5;
        const strip = new Graphics().roundRect(-stripW / 2, stripY - stripH / 2, stripW, stripH, 3)
          .fill({ color: 0x050a14, alpha: .78 }).stroke({ color: metal.metal, width: .6, alpha: .55 });
        text.y = stripY;
        this.body.addChild(title, strip, text);
      } else {
        text.y = h / 2 - 12;
        this.body.addChild(title, text);
      }
    }
    if (unit?.summonedThisTurn && !unit.hasRush) artWindow.alpha = .58;
    if (unit?.hasShield) {
      // 暖金/香槟金护盾光罩贴合卡框，与冰蓝冻结一眼区分且不溢出压盖邻牌。
      const shield = this.shield = new Graphics();
      const sw = w - 3, sh = h - 3;
      shield.roundRect(-sw / 2, -sh / 2, sw, sh, 9)
        .fill({ color: 0xffd978, alpha: .12 })
        .stroke({ color: 0xffe08a, width: 2, alpha: .88 });
      shield.roundRect(-sw / 2 + 2.5, -sh / 2 + 2.5, sw - 5, sh - 5, 7)
        .stroke({ color: 0xfff3c4, width: .8, alpha: .52 });
      const hexR = Math.max(5.5, Math.min(8, w * .085));
      const stepX = hexR * 1.8, stepY = hexR * 1.55;
      for (let row = -1; row <= 1; row++) for (let col = -1; col <= 1; col++) {
        const hx = col * stepX + (row % 2) * (stepX * .5);
        const hy = row * stepY - 3;
        if (Math.abs(hx) + hexR <= sw / 2 - 3 && Math.abs(hy) + hexR <= sh / 2 - 4) {
          shield.poly(polygon(hx, hy, hexR)).stroke({ color: 0xffc94d, width: .75, alpha: .34 });
        }
      }
      this.body.addChild(shield);
    }
    if (unit?.frozenTurns) {
      // 晶棱冰霜镀层框：冷蓝霜冻双沿 + 裁切玻璃折射带 + 四角多面切割冰晶斜棱，对齐护盾精细度且不遮挡卡画主体。
      const ice = new Graphics();
      const iw = w - 3, ih = h - 3;
      ice.roundRect(-iw / 2, -ih / 2, iw, ih, 9)
        .fill({ color: 0x5ec8ff, alpha: .14 })
        .stroke({ color: 0x9ef0ff, width: 2.1, alpha: .92 });
      ice.roundRect(-iw / 2 + 2.5, -ih / 2 + 2.5, iw - 5, ih - 5, 7)
        .stroke({ color: 0xe6feff, width: .85, alpha: .62 });
      for (const [cxBand, bandW, alpha] of [[-w * .16, w * .11, .11], [w * .22, w * .07, .075]] as const) {
        const band = clipSheenBand(iw / 2 - 2, ih / 2 - 2, cxBand, bandW, 0.52);
        if (band.length >= 6) ice.poly(band).fill({ color: 0xdffbff, alpha });
      }
      const cLen = Math.max(11, Math.min(18, w * .17));
      const cInset = 2.5;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const ox = sx * (iw / 2 - cInset), oy = sy * (ih / 2 - cInset);
        const ax = ox - sx * cLen, ay = oy;
        const bx = ox, by = oy - sy * cLen;
        const mx = ox - sx * (cLen * .44), my = oy - sy * (cLen * .44);
        const midA = [ox - sx * (cLen * .62), oy - sy * (cLen * .14)] as const;
        const midB = [ox - sx * (cLen * .14), oy - sy * (cLen * .62)] as const;
        // 冰晶主棱体与高光切面
        ice.poly([ox, oy, ax, ay, midA[0], midA[1], mx, my, midB[0], midB[1], bx, by])
          .fill({ color: 0x7ce6ff, alpha: .42 }).stroke({ color: 0xcffaff, width: .95, alpha: .86, join: 'round' });
        ice.poly([ox, oy, ax, ay, mx, my]).fill({ color: 0xebfeff, alpha: .46 });
        ice.poly([ox, oy, mx, my, bx, by]).fill({ color: 0x389ed6, alpha: .28 });
        ice.moveTo(ox, oy).lineTo(mx, my).stroke({ color: 0xffffff, width: .9, alpha: .85 });
      }
      // 侧边微光霜棱，增强寒霜包裹感
      for (const side of [-1, 1]) {
        const ex = side * (iw / 2 - 3);
        ice.poly([ex, -5.5, ex - side * 3.2, 0, ex, 5.5, ex + side * 1.1, 0])
          .fill({ color: 0xd8fbff, alpha: .68 }).stroke({ color: 0xffffff, width: .6, alpha: .75 });
      }
      this.body.addChild(ice);
    }
    this.flashLayer.roundRect(-w / 2, -h / 2, w, h, 10).fill(0xffffff);
    this.flashLayer.alpha = 0; this.body.addChild(this.flashLayer);
    // 数值位于护盾、冰层和白闪之上；手牌底栏 [h/2 - 28, h/2 - 7] 内统一垂直居中对齐，不压边框。
    const handFooterY = h / 2 - 17.5;
    if (def.type === 'unit') {
      const attack = unit?.attack ?? def.attack ?? 0, health = unit?.health ?? def.health ?? 0;
      const badgeX = mode === 'hand' ? w / 2 - (w < 115 ? 19 : 21) : Math.max(13, w / 2 - (compactBoard ? 8 : 10));
      const badgeY = mode === 'hand' ? handFooterY : h / 2 - (compactBoard ? 7 : 8);
      if (mode === 'hand' && badgeX > 16) {
        const rule = new Graphics().moveTo(-badgeX + 13, handFooterY).lineTo(badgeX - 13, handFooterY)
          .stroke({ color: metal.metal, width: 1, alpha: .45 });
        this.body.addChild(rule);
      }
      const baseAtk = unit?.baseAttack ?? def.attack ?? 0;
      const atkColor = unit && attack > baseAtk ? 0x70f6a7 : palette.atkText;
      this.badge(-badgeX, badgeY, attack, atkColor, 'attack');
      const hpColor = unit && unit.health < unit.maxHealth ? palette.hpBorder : unit && unit.maxHealth > unit.baseHealth ? 0x70f6a7 : palette.hpText;
      this.badge(badgeX, badgeY, health, hpColor, 'health');
      // 场上带亡语/光环的随从在卡面显著位置绘制金属嵌边战术微徽章，解场换怪一眼可辨。
      const hasDeathrattle = !!def.onDeathEffects?.length;
      const hasAura = !!(def.aura || (unit?.allyAtkAura ?? 0) > 0);
      if (mode === 'board' && (hasDeathrattle || hasAura)) {
        const emblem = this.effectEmblem = new Graphics();
        const isCompact = compactBoard || w < 88;
        const r = isCompact ? 5.2 : 6.4;
        const kinds: Array<'deathrattle' | 'aura'> = [
          ...(hasDeathrattle ? ['deathrattle' as const] : []),
          ...(hasAura ? ['aura' as const] : []),
        ];
        kinds.forEach((kind, idx) => {
          const cx = isCompact
            ? -artW / 2 + r + 3 + idx * (r * 2 + 3)
            : (idx - (kinds.length - 1) / 2) * (r * 2 + 5);
          const cy = isCompact ? artY + artH - 17 : artY + artH - r - 9;
          emblem.circle(cx, cy + 0.8, r + 1.5).fill({ color: 0x050a14, alpha: .92 });
          if (kind === 'deathrattle') {
            emblem.poly([cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy])
              .fill({ color: 0x26123b, alpha: .96 }).stroke({ color: 0xe2bcff, width: 1.3, join: 'round' });
            emblem.poly([cx, cy - r * .5, cx + r * .5, cy, cx, cy + r * .5, cx - r * .5, cy])
              .fill(0xffcf78);
            emblem.poly([cx, cy - r * .5, cx, cy, cx - r * .5, cy]).fill({ color: 0xffffff, alpha: .55 });
          } else {
            emblem.circle(cx, cy, r).fill({ color: 0x092434, alpha: .96 }).stroke({ color: 0x56f5eb, width: 1.3 });
            emblem.circle(cx, cy, r * .44).fill(0xffe08a);
            emblem.circle(cx - r * .14, cy - r * .14, r * .16).fill({ color: 0xffffff, alpha: .7 });
            for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
              emblem.moveTo(cx + dx * (r * .56), cy + dy * (r * .56))
                .lineTo(cx + dx * (r + 1.8), cy + dy * (r + 1.8))
                .stroke({ color: 0x9efbff, width: 1, alpha: .88 });
            }
          }
        });
        this.body.addChild(emblem);
      }
      if (mode === 'board' && unit?.fsmState) {
        const fsmMeta = unit.fsmState === 'ready'
          ? { text: '就绪', bg: 0x0b2833, stroke: 0x38f2e6, fill: 0xa8fff9 }
          : unit.fsmState === 'completed'
            ? { text: '完成', bg: 0x2b200d, stroke: 0xe8c468, fill: 0xfff0be }
            : { text: '待机', bg: 0x131b2c, stroke: 0x6f86a8, fill: 0xc2d1e8 };
        const pw = compactBoard ? 30 : 34, ph = compactBoard ? 13 : 15;
        const py = artY + artH - ph / 2 - (compactBoard ? 2 : 3);
        const tagBg = new Graphics()
          .roundRect(-pw / 2, py - ph / 2, pw, ph, 4)
          .fill({ color: fsmMeta.bg, alpha: .94 })
          .stroke({ color: fsmMeta.stroke, width: 1.15 });
        const tagText = label(fsmMeta.text, compactBoard ? 8.5 : 9.5, fsmMeta.fill);
        tagText.anchor.set(.5);
        tagText.position.set(0, py);
        this.body.addChild(tagBg, tagText);
      }
    } else {
      const spellColor = this.rarity === 'legendary' ? palette.rarity.legendary.light : this.rarity === 'rare' ? palette.rarity.rare.light : 0xdfc1ff;
      const delta = presentation.upgradeSummary;
      const footer = options.upgraded && w < 110 && delta.length <= 7 ? delta : '指令';
      const text = label(footer, 10.5, footer === '指令' ? spellColor : upgradeGoldLight);
      text.anchor.set(.5); text.y = handFooterY;
      if (text.width > w - 19) text.scale.set((w - 19) / text.width);
      const dashG = new Graphics();
      for (const side of [-1, 1]) {
        if (text.width < 30) dashG.moveTo(side * 16, handFooterY).lineTo(side * Math.min(28, w / 2 - 14), handFooterY)
          .stroke({ color: metal.light, width: 1, alpha: .45 });
      }
      this.body.addChild(dashG, text);
    }
    if (options.upgraded) {
      // 暖钛金金属嵌边强化勋章：手牌位于卡画左下内侧，场上位于右上内侧，与攻血宝石和过载勋章同工艺。
      const x = mode === 'hand' ? -artW / 2 + 13 : artW / 2 - 15;
      const y = mode === 'hand' ? artY + artH - 9.5 : artY + 9.5;
      const left = x - 7.5, right = x + 15.5, top = y - 6.8, bot = y + 6.8, cut = 3.4;
      const pill = new Graphics()
        .poly([left + cut, top + 1, right - cut, top + 1, right, y + 1, right - cut, bot + 1, left + cut, bot + 1, left, y + 1])
        .fill({ color: 0x060402, alpha: .86 })
        .poly([left + cut, top, right - cut, top, right, y, right - cut, bot, left + cut, bot, left, y])
        .fill({ color: 0x1a1308, alpha: .95 }).stroke({ color: upgradeGold, width: 1.15, join: 'round' })
        .moveTo(left + cut + 1, top + 1.4).lineTo(right - cut - 1, top + 1.4).stroke({ color: upgradeGoldLight, width: .75, alpha: .65 });
      const star = new Graphics().poly([x, y - 4.2, x + 1.3, y - 1.3, x + 4.2, y, x + 1.3, y + 1.3,
        x, y + 4.2, x - 1.3, y + 1.3, x - 4.2, y, x - 1.3, y - 1.3]).fill(upgradeGoldLight);
      const plus = label('+', mode === 'board' ? 10 : 9, upgradeGoldLight); plus.anchor.set(.5); plus.position.set(x + 9, y);
      this.body.addChild(pill, star, plus);
    }
    if (options.upgraded || this.rarity === 'epic' || this.rarity === 'legendary') {
      // 扫光直接在卡框内按几何裁剪绘制，不使用 Graphics 遮罩或 add 混合模式，防止 iOS WebGL 花屏。
      this.sheenTint = options.upgraded ? upgradeGoldLight : metal.light;
      this.sheen = new Graphics();
      this.sheen.visible = false;
      this.body.addChild(this.sheen);
    }
    if (unit && unit.health <= 2 && unit.health < unit.maxHealth) {
      this.damageSpark = new Graphics().poly([-2, 4, 0, -5, 2, 4]).fill(palette.riftAlert);
      this.damageSpark.position.set(w * .28, h * .2); this.body.addChild(this.damageSpark);
    }
    if (this.taunt) {
      const m = tauntShieldMetrics(w, h, 3.6);
      drawFeatheredGlow(this.targetRing, w, h, true, palette.riftAlert, palette.hpText, [
        [7.8, 3.8, .14],
        [5.4, 3.0, .38],
        [3.8, 2.6, .96],
      ]);
      for (const side of [-1, 1]) this.targetRing.moveTo(side * (m.halfW + 3), m.sideTopY + 12)
        .lineTo(side * (m.halfW + 3), m.topShoulderY - 1).lineTo(side * (m.halfW - 10), m.topShoulderY - 3)
        .stroke({ color: palette.hpText, width: 2.6, join: 'round' });
    } else {
      drawFeatheredGlow(this.targetRing, w, h, false, palette.riftAlert, palette.hpText, [
        [8.5, 4.0, .14],
        [6.4, 3.2, .38],
        [5.2, 2.8, .96],
      ]);
      for (const side of [-1, 1]) this.targetRing.moveTo(side * (w / 2 + 8), -h / 2 + 11)
        .lineTo(side * (w / 2 + 8), -h / 2 - 8).lineTo(side * (w / 2 - 10), -h / 2 - 8)
        .stroke({ color: palette.hpText, width: 3 });
    }
    this.targetRing.visible = false; this.body.addChild(this.targetRing);
  }
  private badge(x: number, y: number, value: number, tint: number, kind: 'attack' | 'health'): void {
    const g = new Graphics(), hand = this.options.mode === 'hand', palette = this.palette;
    const badge = new Container(), ratio = hand
      ? (this.widthPx < 90 ? .5 : this.widthPx < 115 ? .56 : .62)
      : (this.heightPx < 92 || this.widthPx < 76 ? .74 : this.widthPx < 88 ? .8 : .92);
    badge.position.set(x, y); badge.scale.set(ratio);
    g.circle(0, 2, 14).fill(0x01040c);
    if (kind === 'attack') {
      g.poly([0, -17, 15, -9, 13, 7, 0, 17, -13, 7, -15, -9]).fill(palette.atkBg).stroke({ color: palette.atkBorder, width: 2 });
      g.poly([0, -15, 0, 14, -11, 6, -13, -8]).fill({ color: palette.rarity.common.light, alpha: .27 });
      g.poly([0, 14, 11, 6, 13, -8, 7, 4]).fill(palette.costOuter);
    } else {
      g.poly([0, -16, 14, -9, 12, 7, 0, 17, -12, 7, -14, -9]).fill(palette.hpBg).stroke({ color: palette.hpBorder, width: 2 });
      g.poly([0, -12, 10, -6, 0, 13, -10, -6]).fill(palette.rarity.hostile.metal);
      g.poly([0, -12, 0, 13, -10, -6]).fill({ color: palette.hpText, alpha: .38 });
      g.poly([0, 13, 10, -6, 10, 6]).fill({ color: palette.riftAlert, alpha: .65 });
    }
    g.moveTo(-7, -9).lineTo(4, -11).stroke({ color: 0xffffff, width: 1, alpha: .65 });
    const text = label(String(value), hand ? 27 : 22, tint); text.anchor.set(.5);
    if (text.width > 25) text.scale.set(25 / text.width);
    this.statValues.push(value);
    badge.addChild(g, text); this.stats.addChild(badge);
  }
  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    if (!this.stats.destroyed) this.stats.destroy({ children: true });
    super.destroy(options);
  }
  setHovered(active: boolean): void { if (this.hoverRim) this.hoverRim.visible = active; }
  setTarget(active: boolean): void { this.highlighted = active; this.targetRing.visible = active; }
  tick(time: number, quality: 'high' | 'eco' = 'high'): void {
    if (this.artImage && this.artImage.alpha < 1) {
      this.artFadeStart ??= time;
      this.artImage.alpha = Math.min(1, (time - this.artFadeStart) / 180);
      if (this.artFallback) this.artFallback.alpha = 1 - this.artImage.alpha;
    }
    if (this.shield) this.shield.alpha = .8 + Math.sin(time * .004) * .16;
    if (this.options.mode === 'board') this.body.y = quality === 'high' ? Math.sin(time * .002 + this.widthPx) * 1.5 : 0;
    if (this.sheen) {
      if (quality === 'eco' && !this.ready) {
        if (this.sheen.visible) { this.sheen.clear(); this.sheen.visible = false; }
      } else {
        // 非可交互态降低扫光频次与亮度，避免稀有度常驻动效抢夺战斗可操作态焦点。
        const period = this.ready ? 4600 : 6800;
        const alpha = this.ready ? .12 : .065;
        const t = (time % period) / 1100;
        if (t <= 1) {
          const cx = (t - .5) * this.widthPx * 1.8;
          const band = clipSheenBand(this.widthPx / 2 - 4, this.heightPx / 2 - 4, cx, this.widthPx * .1);
          this.sheen.clear();
          if (band.length >= 6) {
            this.sheen.poly(band).fill({ color: this.sheenTint, alpha });
            this.sheen.visible = true;
          } else {
            this.sheen.visible = false;
          }
        } else if (this.sheen.visible) {
          this.sheen.clear();
          this.sheen.visible = false;
        }
      }
    }
    if (this.damageSpark) { const t = (time % 1400) / 1400; this.damageSpark.y = this.heightPx * .2 - t * 16; this.damageSpark.alpha = Math.sin(t * Math.PI) * .8; }
    const comboOn = this.ready && !!this.options.comboActive;
    this.comboGlow.visible = comboOn;
    this.comboGlow.alpha = .68 + Math.sin(time * .006) * .28;
    this.pulse.visible = this.ready && !comboOn;
    this.pulse.alpha = .58 + Math.sin(time * .0045) * .28;
    if (this.highlighted) this.targetRing.alpha = this.taunt ? .7 + Math.sin(time * .012) * .3 : 1;
  }
}
