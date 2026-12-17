import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import type { HeroClassId, Side, SideState } from '../engine/types';
import type { ThemePack } from '../themes/types';
import { polygon } from './CardArt';
import { DEFAULT_VISUAL_THEME, getVisualTokens, type VisualThemeId } from '../themeTokens';
import { label } from './CardSprite';

export type HeroBreakoutTier = 'normal' | 'elite' | 'boss' | 'player';
export type BreakoutStyle =
  | 'tentacles'
  | 'frost'
  | 'chains'
  | 'twin'
  | 'flood'
  | 'radar'
  | 'glitch'
  | 'concurrency'
  | 'resilience'
  | 'ops';

export interface HeroViewOptions {
  tier?: HeroBreakoutTier;
  breakoutStyle?: BreakoutStyle;
  compact?: boolean;
}

interface ShatterShard {
  gfx: Graphics;
  baseAngle: number;
  baseDist: number;
  spin: number;
  bobPhase: number;
}

const POP_FACTOR: Record<HeroBreakoutTier, { desktop: number; compact: number }> = {
  normal: { desktop: 1.12, compact: 1.07 },
  player: { desktop: 1.22, compact: 1.15 },
  elite: { desktop: 1.30, compact: 1.20 },
  boss: { desktop: 1.44, compact: 1.27 },
};

const BREAKOUT_DRAMA: Record<HeroBreakoutTier, { scaleBoost: number; lungeY: number; durationMs: number }> = {
  normal: { scaleBoost: 0.16, lungeY: 8, durationMs: 560 },
  player: { scaleBoost: 0.22, lungeY: 13, durationMs: 650 },
  elite: { scaleBoost: 0.34, lungeY: 16, durationMs: 740 },
  boss: { scaleBoost: 0.50, lungeY: 23, durationMs: 880 },
};

export class HeroView extends Container {
  readonly nameplate = new Container();
  readonly flashLayer = new Graphics();
  readonly targetRing = new Graphics();
  readonly power = new Container();
  readonly powerGlow = new Graphics();
  readonly armorShell = new Graphics();
  readonly tier: HeroBreakoutTier;
  readonly breakoutStyle: BreakoutStyle;
  private readonly compact: boolean;
  private readonly idleRing = new Graphics();
  private readonly enemy: boolean;
  private readonly tapRing = new Graphics();
  private readonly frameBack = new Graphics();
  private readonly frameRim = new Graphics();
  private readonly bossAura = new Graphics();
  private readonly crackLayer = new Graphics();
  private readonly breakoutFxLayer = new Graphics();
  private readonly shatterLayer = new Container();
  private readonly shatterShards: ShatterShard[] = [];
  private readonly hpGroup = new Container();
  private readonly bodyContainer = new Container();
  private readonly portrait = new Container();
  private bodySprite?: Sprite;
  private bodyBaseScale = 1;
  private bodyBaseY = 0;
  private radius: number;
  private texture?: Texture;
  private bodyTexture?: Texture;
  private phaseTwo: boolean;
  private lowHp: boolean;
  private crackLevel = 0;
  private shattered = false;

  // 动效时间戳与弹簧态，全部在 tick 中零分配更新
  private lastTickTime = 0;
  private tapStarted = -Infinity;
  private tapDirection = 1;
  private tapFrenzy = false;
  private breakoutStarted = -Infinity;
  private breakoutDuration = 650;
  private breakoutHeroic = false;
  private activeBreakoutStyle: BreakoutStyle;
  private hitStarted = -Infinity;
  private aimStareTarget = 0;
  private aimStareCurrent = 0;
  private aimStareDx = 0;
  private hpTiltStarted = -Infinity;
  private hpTiltDir = 1;
  private hpTiltAmp = 0;

  constructor(
    side: Side,
    state: SideState,
    theme: ThemePack,
    radius: number,
    phaseTwo: boolean,
    powerReady: boolean,
    classId: HeroClassId = 'concurrency',
    phaseTwoThreshold?: number,
    powerCost = state.heroPowerCost,
    visualTheme: VisualThemeId = DEFAULT_VISUAL_THEME,
    options: HeroViewOptions = {},
  ) {
    super();
    this.radius = radius;
    this.phaseTwo = phaseTwo;
    this.compact = !!options.compact;
    const palette = getVisualTokens(visualTheme).pixi;
    this.enemy = side === 'enemy';
    this.tier = options.tier ?? (this.enemy ? (phaseTwo || phaseTwoThreshold !== undefined ? 'boss' : 'normal') : 'player');
    this.breakoutStyle = options.breakoutStyle ?? (this.enemy ? 'glitch' : classId);
    this.activeBreakoutStyle = this.breakoutStyle;
    this.lowHp = state.maxHp > 0 && state.hp / state.maxHp <= (this.tier === 'boss' ? 0.5 : 0.4);
    const tint = this.enemy ? palette.riftAlert : palette.heroFrameOuter;
    const secondary = this.enemy ? palette.riftViolet : palette.heroFrameInner;

    // 1. 底层光晕 + 终局 Boss 专属双环仪式光阵
    const haloLayers = this.tier === 'boss'
      ? [[radius + 16, .08], [radius + 10, .14], [radius + 4, .28]]
      : this.tier === 'elite'
        ? [[radius + 12, .06], [radius + 7, .11], [radius + 3, .22]]
        : [[radius + 10, .05], [radius + 6, .08], [radius + 2, .2]];
    for (const [r, alpha] of haloLayers) this.frameBack.circle(0, 0, r).fill({ color: tint, alpha });
    this.frameBack.poly(polygon(0, 0, radius + 3)).fill(palette.costOuter);
    this.addChild(this.frameBack);

    if (this.tier === 'boss' || this.tier === 'elite') {
      const auraR = radius + (this.tier === 'boss' ? 11 : 7);
      this.bossAura.poly(polygon(0, 0, auraR, 6)).stroke({ color: tint, width: this.tier === 'boss' ? 2.2 : 1.4, alpha: .55 });
      if (this.tier === 'boss') {
        this.bossAura.circle(0, 0, auraR + 4).stroke({ color: secondary, width: 1.2, alpha: .45 });
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i;
          this.bossAura.moveTo(Math.cos(a) * (radius + 4), Math.sin(a) * (radius + 4))
            .lineTo(Math.cos(a) * (auraR + 7), Math.sin(a) * (auraR + 7))
            .stroke({ color: tint, width: 1.8, alpha: .68 });
        }
      }
      this.addChild(this.bossAura);
    }

    // 2. 完整六边形边框（Boss 二阶段碎框时隐藏上沿并替换为漂浮碎片）
    this.frameRim.poly(polygon(0, 0, radius + 3)).stroke({ color: tint, width: this.tier === 'boss' ? 2.6 : 2 });
    this.frameRim.circle(0, 0, radius - 2).stroke({ color: secondary, width: 1.5, alpha: .85 });
    this.addChild(this.frameRim);

    // 3. 圆形兜底头像层（未加载透明立绘时显示）
    this.addChild(this.portrait);
    const mask = new Graphics().circle(0, 0, radius - 3).fill(0xffffff);
    this.addChild(mask);
    this.portrait.mask = mask;
    this.fallback(tint);

    // 4. 破框立绘层（UNCLIPPED，允许头盔/双翼/盾牌/利爪自然突破六边形边框）
    this.addChild(this.bodyContainer);

    // 5. 脉冲光环、点击扩散环、裂纹层、二阶段碎框碎片、技能破框特效层
    this.idleRing.circle(0, 0, radius - 3).fill({ color: tint, alpha: .20 })
      .circle(0, 0, radius + 4).stroke({ color: tint, width: 8, alpha: .22 })
      .circle(0, 0, radius + 4).stroke({ color: tint, width: 2 })
      .circle(0, 0, radius + 8).stroke({ color: secondary, width: 1.5 });
    this.idleRing.alpha = 0;
    this.addChild(this.idleRing);

    this.tapRing.circle(0, 0, radius + 5).stroke({ color: tint, width: 2 })
      .circle(0, 0, radius + 9).stroke({ color: secondary, width: 1, alpha: .7 });
    this.tapRing.alpha = 0;
    this.addChild(this.tapRing);

    this.addChild(this.crackLayer, this.shatterLayer, this.breakoutFxLayer);

    // 6. 受击闪白
    this.flashLayer.circle(0, 0, radius).fill(0xffffff);
    this.flashLayer.alpha = 0;
    this.addChild(this.flashLayer);

    // 7. 血量铭牌（位于立绘腰部前方形成 3D 前后景深；连点狂躁或大招会拍歪后弹回）
    const hpBack = new Graphics().roundRect(-27, -13, 54, 27, 8).fill(palette.hpBg).stroke({ color: palette.hpBorder, width: 1.5 });
    const hp = label(String(state.hp), 23, state.hp < state.maxHp ? palette.hpText : 0xf6faff);
    hp.anchor.set(.5);
    this.hpGroup.position.set(0, radius + 8);
    this.hpGroup.addChild(hpBack, hp);
    this.addChild(this.hpGroup);

    // 8. 顶部状态文字（带深色半透明微底胶囊，保证高耸 Boss 破框角饰不遮挡字迹）
    const statusStr = side === 'enemy'
      ? phaseTwo ? '第二阶段 · 过载' : `技能冷却 ${state.heroPowerCooldownLeft}`
      : theme.hero.name;
    const status = label(statusStr, 9, this.enemy ? (phaseTwo ? 0xffd17a : tint) : palette.heroNameColor);
    status.anchor.set(.5);
    const statusY = -radius - (this.tier === 'boss' && !this.compact ? 16 : 11);
    const pillW = Math.max(54, status.width + 14);
    const statusPill = new Graphics()
      .roundRect(-pillW / 2, statusY - 7, pillW, 14, 7)
      .fill({ color: 0x070d18, alpha: .74 })
      .stroke({ color: this.enemy ? tint : secondary, width: 0.9, alpha: .48 });
    status.y = statusY;
    this.nameplate.addChild(statusPill, status);
    this.addChild(this.nameplate);

    // 9. 护甲外壳与盾牌读数（置于血牌左侧，避免在紧凑移动端与右侧英雄技能名重叠）
    if (state.armor > 0) {
      for (const [extra, width, alpha] of [[9, 7, .1], [6, 2, .9], [3, 1, .6]])
        this.armorShell.poly(polygon(0, 0, radius + extra, 6)).stroke({ color: extra === 6 ? palette.atkBorder : palette.costRim, width, alpha });
      this.addChildAt(this.armorShell, 1);
      const armorBadge = new Container();
      const bx = -(this.compact ? 37 : 43), by = radius + 8;
      armorBadge.position.set(bx, by);
      armorBadge.scale.set(this.compact ? .84 : 1);
      const shield = new Graphics().poly([-12, -13, 0, -17, 12, -13, 10, 5, 0, 16, -10, 5])
        .fill(palette.atkBg).stroke({ color: palette.atkBorder, width: 1.5 });
      shield.poly([0, -12, 8, -9, 6, 3, 0, 10]).fill({ color: palette.moteIce, alpha: .4 });
      const armor = label(String(state.armor), 18, palette.atkText); armor.anchor.set(.5);
      armorBadge.addChild(shield, armor);
      this.addChild(armorBadge);
    }

    // 10. Boss 二阶段血量阈值槽
    if (side === 'enemy' && !phaseTwo && phaseTwoThreshold !== undefined && phaseTwoThreshold > 0) {
      const y = radius + 28, w = 68, barHeight = 6, ratio = Math.max(0, Math.min(1, state.hp / state.maxHp));
      const tick = -w / 2 + w * phaseTwoThreshold / state.maxHp;
      const bar = new Graphics().roundRect(-w / 2, y, w, barHeight, 2).fill(palette.slotFill).stroke({ color: palette.trackStroke, width: 1 })
        .roundRect(-w / 2, y, w * ratio, barHeight, 2).fill(palette.riftAlert)
        .moveTo(tick, y - 3).lineTo(tick, y + barHeight + 3).stroke({ color: palette.riftCyan, width: 2 });
      const caption = label(`二阶段 ≤${phaseTwoThreshold}`, 9, palette.riftCyan); caption.anchor.set(.5); caption.y = y + 17;
      this.addChild(bar, caption);
    }

    // 11. 英雄技能球
    const powerG = new Graphics().circle(0, 0, 23).fill(palette.costOuter).stroke({ color: tint, width: 2 })
      .circle(0, 0, 20).stroke({ color: secondary, width: 1, alpha: .85 });
    powerG.poly(polygon(0, 0, 16)).stroke({ color: tint, width: 1, alpha: .5 });
    if (side === 'enemy') {
      powerG.poly(polygon(0, 0, 14, 12)).fill(palette.hpBg).stroke({ color: palette.hpBorder, width: 2 });
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        powerG.moveTo(Math.cos(a) * 10, Math.sin(a) * 10).lineTo(Math.cos(a + .22) * 17, Math.sin(a + .22) * 17).stroke({ color: palette.rarity.hostile.metal, width: 3 });
      }
      powerG.poly([0, -9, 7, 0, 0, 9, -7, 0]).fill(palette.riftAlert);
    } else if (classId === 'concurrency') {
      powerG.poly([3, -15, -10, 2, -1, 2, -5, 15, 12, -5, 3, -5]).fill(0x8af7ff).stroke({ color: 0xe6ffff, width: 1 });
    } else if (classId === 'resilience') {
      powerG.poly([0, -14, 12, -9, 10, 5, 0, 15, -10, 5, -12, -9]).fill(0x246a7c).stroke({ color: 0xa2ffdf, width: 2 });
      powerG.poly([0, -10, 8, -6, 6, 4, 0, 10]).fill(0x8cf4db);
      powerG.moveTo(0, -10).lineTo(0, 10).stroke({ color: 0xcffff0, width: 1.5 });
    } else {
      powerG.circle(0, 0, 10).stroke({ color: 0xb4f4ff, width: 2 });
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) powerG.moveTo(Math.cos(a) * 5, Math.sin(a) * 5).lineTo(Math.cos(a) * 16, Math.sin(a) * 16).stroke({ color: 0xcfffff, width: 2 });
      powerG.circle(0, 0, 2).fill(palette.costRim);
    }
    const freePower = side === 'player' && classId === 'concurrency' && powerCost === 0;
    const powerRim = freePower ? 0x72ffab : tint;
    this.powerGlow.circle(0, 0, 26).stroke({ color: powerRim, width: 7, alpha: .23 })
      .circle(0, 0, 26).stroke({ color: powerRim, width: 2 })
      .poly(polygon(0, 0, 29, 8)).stroke({ color: secondary, width: 1.2, alpha: .9 });
    this.powerGlow.visible = this.enemy ? state.heroPowerCooldownLeft === 0 || phaseTwo : powerReady || freePower;
    const cost = label(side === 'player' ? String(powerCost) : phaseTwo ? 'II' : String(state.heroPowerCooldownLeft),
      13, freePower ? 0x9affb9 : this.enemy ? palette.hpText : palette.costRim);
    cost.anchor.set(.5); cost.position.set(25, 19);
    const powerLabel = label(side === 'player' ? theme.hero.heroPowerName : this.tier === 'boss' ? 'BOSS 技能' : this.tier === 'elite' ? '精英技能' : '敌方技能', 8, tint);
    powerLabel.anchor.set(.5); powerLabel.y = 40;
    const costBadge = new Graphics().poly(polygon(25, 19, 10, 8))
      .fill(freePower ? 0x08513e : this.enemy ? palette.hpBg : palette.costOuter).stroke({ color: powerRim, width: 1.5 });
    this.power.addChild(this.powerGlow, powerG, costBadge, cost, powerLabel);
    this.power.alpha = side === 'player' && !powerReady && powerCost !== 0 ? .55 : 1;
    this.addChild(this.power);

    this.targetRing.circle(0, 0, radius + 7).stroke({ color: palette.riftAlert, width: 3 });
    this.targetRing.visible = false;
    this.addChild(this.targetRing);

    // 按当前战损状态预绘制裂纹或终局 Boss 二阶段常驻碎框
    if (this.tier === 'boss' && phaseTwo) {
      this.enablePermanentPhaseTwoShatter();
    } else if (state.hp <= state.maxHp * 0.5) {
      this.setCrackLevel(this.tier === 'normal' ? 1 : 2);
    }
  }

  private fallback(tint: number): void {
    const g = new Graphics();
    g.circle(0, 0, this.radius).fill(0x0b152d);
    for (const r of [this.radius * .8, this.radius * .57]) g.poly(polygon(0, 0, r)).stroke({ color: tint, width: 2, alpha: .7 });
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * i / 3;
      g.moveTo(Math.cos(a) * 10, Math.sin(a) * 10).lineTo(Math.cos(a) * this.radius * .72, Math.sin(a) * this.radius * .72)
        .stroke({ color: tint, width: 2 });
    }
    for (const r of [12, 8, 4]) g.circle(0, 0, r).fill({ color: r === 4 ? 0xffffff : tint, alpha: r === 12 ? .15 : .8 });
    this.portrait.addChild(g);
  }

  setTexture(texture: Texture): void {
    if (this.destroyed || this.texture === texture) return;
    this.texture = texture;
    for (const child of this.portrait.removeChildren()) child.destroy();
    const sprite = new Sprite(texture); sprite.anchor.set(.5);
    const scale = this.radius * 2 / Math.min(texture.width, texture.height); sprite.scale.set(scale);
    this.portrait.addChild(sprite);
  }

  /** 绑定透明背景全/半身立绘，按常规/玩家/精英/Boss 四级破框比例突破六边形框体。 */
  setBodyTexture(texture: Texture): void {
    if (this.destroyed || this.bodyTexture === texture) return;
    this.bodyTexture = texture;
    for (const child of this.bodyContainer.removeChildren()) child.destroy();
    const sprite = new Sprite(texture);
    // 锚点落在下腹部，使双肩/头盔/武器自然探出六边形上沿，腰线稳稳收在血量牌后方
    sprite.anchor.set(0.5, 0.72);
    const pop = POP_FACTOR[this.tier][this.compact ? 'compact' : 'desktop'];
    const phaseBoost = this.tier === 'boss' && (this.phaseTwo || this.shattered) ? (this.compact ? 1.08 : 1.10) : 1;
    const targetSize = this.radius * 2 * pop * phaseBoost;
    const scale = targetSize / Math.max(texture.width, texture.height);
    this.bodyBaseScale = scale;
    this.bodyBaseY = this.radius * (this.tier === 'boss' ? 0.56 : 0.62);
    sprite.scale.set(scale);
    sprite.position.set(0, this.bodyBaseY);
    this.bodySprite = sprite;
    this.bodyContainer.addChild(sprite);
    this.portrait.visible = false;
  }

  /** 触发技能或大招破框演出：按层级拉开扑出幅度并绘制对应主题的框外程序特效。 */
  triggerSkillBreakout(style?: BreakoutStyle, heroic = false): void {
    if (this.destroyed) return;
    const cfg = BREAKOUT_DRAMA[this.tier];
    this.breakoutStarted = this.lastTickTime;
    this.breakoutDuration = heroic ? Math.max(cfg.durationMs, 780) : cfg.durationMs;
    this.breakoutHeroic = heroic;
    this.activeBreakoutStyle = style ?? this.breakoutStyle;
    this.drawBreakoutStyleFx(this.activeBreakoutStyle, heroic);
    if (this.tier === 'boss' || this.tier === 'elite' || heroic) {
      this.kickHpTilt(this.tier === 'boss' ? 0.16 : 0.11);
    }
  }

  /** 受重击产生边框裂纹并后仰回瞪；常规敌仅 1 级细裂，绝不碎框。 */
  triggerHeavyHit(amount = 4): void {
    if (this.destroyed) return;
    this.hitStarted = this.lastTickTime;
    const maxLevel = this.tier === 'normal' ? 1 : this.tier === 'boss' ? 3 : 2;
    const next = Math.min(maxLevel, Math.max(this.crackLevel + 1, amount >= 6 ? 2 : 1));
    this.setCrackLevel(next);
    if (amount >= 4) this.kickHpTilt(this.tier === 'normal' ? 0.08 : 0.15);
  }

  /** 仅终局 Boss 二阶段独享：轰碎六边形边框并转为常驻悬浮碎框过载态。 */
  triggerPhaseTwoShatter(): void {
    if (this.destroyed || this.tier !== 'boss') return;
    this.phaseTwo = true;
    this.enablePermanentPhaseTwoShatter();
    this.triggerSkillBreakout(this.breakoutStyle, true);
    this.kickHpTilt(0.20);
  }

  setAimStare(active: boolean, dx = 0): void {
    this.aimStareTarget = active ? 1 : 0;
    this.aimStareDx = Math.max(-1, Math.min(1, dx / 180));
  }

  /** 光圈在构造时创建；轻拍与逐帧更新只写数值，连续点击复用同一组显示对象。 */
  pulseTap(frenzy = false): void {
    this.tapStarted = this.lastTickTime;
    this.tapDirection = -this.tapDirection;
    this.tapFrenzy = frenzy;
    if (frenzy) this.kickHpTilt(0.21);
  }

  private kickHpTilt(amp: number): void {
    this.hpTiltStarted = this.lastTickTime;
    this.hpTiltDir = -this.hpTiltDir;
    this.hpTiltAmp = amp;
  }

  private setCrackLevel(level: number): void {
    this.crackLevel = level;
    const g = this.crackLayer.clear();
    if (level <= 0 || this.shattered) return;
    const r = this.radius;
    const crackColor = this.tier === 'boss' ? 0xff7b63 : this.enemy ? 0xff9ec2 : 0x9cf4ff;
    // 1 级：1–2 条边沿细裂
    g.moveTo(-r * 0.72, -r * 0.42).lineTo(-r * 0.46, -r * 0.24).lineTo(-r * 0.52, -r * 0.08)
      .stroke({ color: crackColor, width: 1.4, alpha: .85 });
    g.moveTo(r * 0.68, -r * 0.36).lineTo(r * 0.42, -r * 0.16)
      .stroke({ color: crackColor, width: 1.2, alpha: .72 });
    if (level >= 2) {
      g.moveTo(-r * 0.46, -r * 0.24).lineTo(-r * 0.18, -r * 0.38).lineTo(-r * 0.06, -r * 0.68)
        .moveTo(r * 0.42, -r * 0.16).lineTo(r * 0.56, r * 0.18).lineTo(r * 0.32, r * 0.46)
        .stroke({ color: crackColor, width: 1.8, alpha: .92 });
    }
    if (level >= 3) {
      g.moveTo(-r * 0.85, r * 0.12).lineTo(-r * 0.35, r * 0.26).lineTo(0, r * 0.06).lineTo(r * 0.44, -r * 0.54)
        .stroke({ color: 0xffd580, width: 2.2, alpha: .95 });
    }
  }

  private enablePermanentPhaseTwoShatter(): void {
    if (this.shattered) return;
    this.shattered = true;
    this.frameRim.visible = false;
    this.crackLayer.clear();
    // 裂隙熔光背景
    const glow = new Graphics()
      .circle(0, 0, this.radius + 14).fill({ color: 0xff3b5c, alpha: .18 })
      .poly(polygon(0, 0, this.radius + 9, 6)).stroke({ color: 0xffb35c, width: 2, alpha: .85 });
    this.shatterLayer.addChild(glow);
    // 8 块漂浮的碎裂六边形金属残片
    const count = 8;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count - Math.PI / 2;
      const shard = new Graphics();
      const s = 5 + (i % 3) * 2.4;
      shard.poly([-s, -s * 0.45, s * 0.85, -s * 0.65, s * 1.1, s * 0.4, -s * 0.55, s * 0.72])
        .fill(i % 2 === 0 ? 0x261d34 : 0x3b2530)
        .stroke({ color: i % 2 === 0 ? 0xff7b63 : 0xffd580, width: 1.4, alpha: .92 });
      const dist = this.radius + (this.compact ? 9 : 13) + (i % 2) * 5;
      shard.position.set(Math.cos(a) * dist, Math.sin(a) * dist);
      shard.rotation = a + 0.4;
      this.shatterLayer.addChild(shard);
      this.shatterShards.push({ gfx: shard, baseAngle: a, baseDist: dist, spin: (i % 2 === 0 ? 1 : -1) * 0.45, bobPhase: i * 0.9 });
    }
    if (this.bodySprite) {
      const boost = this.compact ? 1.07 : 1.09;
      this.bodyBaseScale *= boost;
      this.bodySprite.scale.set(this.bodyBaseScale);
    }
  }

  private drawBreakoutStyleFx(style: BreakoutStyle, heroic: boolean): void {
    const g = this.breakoutFxLayer.clear();
    const r = this.radius;
    const reach = this.tier === 'boss' ? r * 1.9 : this.tier === 'elite' || heroic ? r * 1.55 : r * 1.28;
    const dir = this.enemy ? 1 : -1;
    switch (style) {
      case 'chains': {
        for (const side of [-1, 1]) {
          g.moveTo(side * r * 0.75, 0).quadraticCurveTo(side * r * 1.3, dir * r * 0.7, side * r * 0.45, dir * reach)
            .stroke({ color: 0x9cf0ff, width: 3.4, alpha: .95 })
            .moveTo(side * r * 0.75, 0).quadraticCurveTo(side * r * 1.3, dir * r * 0.7, side * r * 0.45, dir * reach)
            .stroke({ color: 0xeaffff, width: 1.2, alpha: .95 });
          g.poly(polygon(side * r * 0.45, dir * reach, 6, 4)).fill(0x9cf0ff);
        }
        break;
      }
      case 'frost': {
        for (let i = -2; i <= 2; i++) {
          const ang = (dir > 0 ? Math.PI / 2 : -Math.PI / 2) + i * 0.36;
          const x1 = Math.cos(ang) * (r * 0.7), y1 = Math.sin(ang) * (r * 0.7);
          const x2 = Math.cos(ang) * reach, y2 = Math.sin(ang) * reach;
          g.moveTo(x1, y1).lineTo(x2, y2).stroke({ color: 0x96ebff, width: 3, alpha: .9 });
          g.poly([x2, y2, x2 - Math.cos(ang - 0.35) * 11, y2 - Math.sin(ang - 0.35) * 11, x2 - Math.cos(ang + 0.35) * 11, y2 - Math.sin(ang + 0.35) * 11])
            .fill({ color: 0xdffbff, alpha: .92 });
        }
        break;
      }
      case 'tentacles': {
        for (const side of [-1, -0.45, 0.45, 1]) {
          g.moveTo(side * r * 0.6, dir * r * 0.1)
            .bezierCurveTo(side * r * 1.35, dir * r * 0.45, side * r * 0.85, dir * reach * 0.85, side * r * 0.65, dir * reach)
            .stroke({ color: 0x52f2ff, width: 3, alpha: .92 });
          g.circle(side * r * 0.65, dir * reach, 4).fill(0xc4ffff);
        }
        break;
      }
      case 'twin': {
        g.poly(polygon(-r * 0.95, 0, r * 0.55, 6)).stroke({ color: 0xc57bff, width: 2.6, alpha: .9 });
        g.poly(polygon(r * 0.95, 0, r * 0.55, 6)).stroke({ color: 0xf4c56a, width: 2.6, alpha: .9 });
        g.moveTo(0, -r * 1.2).lineTo(0, dir * reach).stroke({ color: 0xffffff, width: 2.4, alpha: .9 });
        break;
      }
      case 'flood': {
        for (const k of [1.15, 1.48, 1.82]) {
          g.arc(0, 0, r * k, dir > 0 ? 0.15 : Math.PI + 0.15, dir > 0 ? Math.PI - 0.15 : Math.PI * 2 - 0.15)
            .stroke({ color: k > 1.5 ? 0xffb35c : 0xff4966, width: k > 1.5 ? 2.2 : 3.6, alpha: .9 });
        }
        break;
      }
      case 'radar': {
        g.circle(0, 0, reach * 0.78).stroke({ color: 0xb78cff, width: 2.4, alpha: .85 });
        g.circle(0, 0, reach * 0.95).stroke({ color: 0x72e8ff, width: 1.6, alpha: .75 });
        g.moveTo(-reach, 0).lineTo(reach, 0).moveTo(0, -reach * 0.7).lineTo(0, dir * reach)
          .stroke({ color: 0xe2c7ff, width: 1.5, alpha: .85 });
        break;
      }
      case 'concurrency': {
        for (const side of [-1, 1]) {
          g.poly([side * r * 0.65, 0, side * reach * 1.05, -r * 0.75, side * reach * 0.85, -r * 0.15, side * r * 0.8, r * 0.25])
            .fill({ color: 0x55e2ff, alpha: .36 }).stroke({ color: 0xaef9ff, width: 2.2, alpha: .95 });
        }
        break;
      }
      case 'resilience': {
        g.poly(polygon(0, -r * 0.25, reach * 0.86, 6)).fill({ color: 0xffe08a, alpha: .16 })
          .stroke({ color: 0xffe08a, width: 3.2, alpha: .95 });
        g.poly(polygon(0, -r * 0.25, reach * 0.68, 6)).stroke({ color: 0x7df7c4, width: 1.6, alpha: .9 });
        break;
      }
      case 'ops': {
        g.circle(0, -r * 0.2, reach * 0.72).stroke({ color: 0x7ceeff, width: 2.2, alpha: .92 });
        g.moveTo(0, -reach).lineTo(0, -r * 0.35).moveTo(-reach * 0.85, -r * 0.2).lineTo(reach * 0.85, -r * 0.2)
          .stroke({ color: 0xffd166, width: 2, alpha: .95 });
        break;
      }
      case 'glitch':
      default: {
        for (let i = 0; i < 6; i++) {
          const gy = (i - 2.5) * (r * 0.38);
          const gw = r * (0.9 + (i % 3) * 0.45);
          g.rect(-gw / 2, gy, gw, 3).fill({ color: i % 2 === 0 ? 0x62f5a8 : 0xff5e7e, alpha: .85 });
        }
        break;
      }
    }
    this.breakoutFxLayer.alpha = 1;
  }

  tick(time: number, quality: 'high' | 'eco' = 'high'): void {
    this.lastTickTime = time;
    const animated = quality === 'high';
    const startAt = this.enemy ? 2400 : 3000;
    const period = this.enemy ? 4800 : 5600;
    const duration = this.enemy ? 1050 : 1100;
    const sinceStart = time - startAt;
    const elapsed = sinceStart >= 0 ? sinceStart % period : period;
    const tTap = Math.min(1, (time - this.tapStarted) / (this.tapFrenzy ? 380 : 220));
    const remTap = 1 - tTap;
    const idle = animated && sinceStart >= 0 && elapsed < duration && this.tapStarted + 220 <= time - elapsed
      ? Math.sin(Math.PI * elapsed / duration) ** 2 : 0;
    const breathSpeed = this.lowHp || this.shattered ? 0.0046 : 0.003;
    const breathAmp = this.tier === 'boss' ? 0.015 : this.tier === 'elite' ? 0.011 : 0.008;
    const breath = animated ? breathAmp * Math.sin(time * breathSpeed) : 0;
    const direction = sinceStart >= 0 && Math.floor(sinceStart / period) % 2 ? -1 : 1;

    // 1. 瞄准注视插值（悬停攻击敌方英雄时微微前倾盯视）
    this.aimStareCurrent += (this.aimStareTarget - this.aimStareCurrent) * 0.16;

    // 2. 技能/大招破框扑出曲线（快出慢收）
    const bt = Math.min(1, Math.max(0, (time - this.breakoutStarted) / this.breakoutDuration));
    const breakoutEnv = bt < 1 ? Math.sin(Math.pow(bt, 0.55) * Math.PI) : 0;
    const drama = BREAKOUT_DRAMA[this.tier];
    const scaleBoost = (this.breakoutHeroic && this.tier === 'player' ? 0.40 : drama.scaleBoost) * (this.compact ? 0.72 : 1);
    const lungeDist = (this.breakoutHeroic && this.tier === 'player' ? 16 : drama.lungeY) * (this.compact ? 0.68 : 1);
    const dirSign = this.enemy ? 1 : -1;

    // 3. 受重击后仰回瞪
    const ht = Math.min(1, Math.max(0, (time - this.hitStarted) / 420));
    const hitRecoil = ht < 1 ? (ht < 0.35 ? -Math.sin((ht / 0.35) * Math.PI) * 9 * dirSign : Math.sin(((ht - 0.35) / 0.65) * Math.PI) * 5 * dirSign) : 0;

    // 4. 汇总位移/缩放/旋转，同时作用于透明立绘或兜底圆形头像
    const tapScale = remTap > 0 ? (this.tapFrenzy ? 0.15 : 0.07) * remTap * Math.cos(tTap * Math.PI * 1.5) : 0;
    const tapRot = remTap > 0 ? Math.sin(tTap * Math.PI * 2) * (this.tapFrenzy ? 0.11 : 0.06) * remTap * this.tapDirection : 0;
    const stareScale = this.aimStareCurrent * (this.tier === 'boss' ? 0.08 : 0.05);
    const stareY = this.aimStareCurrent * (this.compact ? 4 : 6) * dirSign;
    const finalScale = 1 + breath * (1 - idle) + (this.enemy ? .062 : .028) * idle + tapScale + breakoutEnv * scaleBoost + stareScale;
    const portraitY = (animated ? (this.enemy ? -4.5 * idle : -1.8 * idle) : 0)
      + breakoutEnv * lungeDist * dirSign + hitRecoil + stareY;
    const bodyFloatY = animated && this.shattered ? Math.sin(time * 0.0038) * 3.2 : 0;
    const finalRot = tapRot
      + (remTap <= 0 && this.enemy ? direction * .068 * idle : 0)
      + this.aimStareCurrent * this.aimStareDx * 0.08;

    this.portrait.rotation = finalRot;
    this.portrait.y = portraitY;
    this.portrait.scale.set(finalScale);

    this.bodyContainer.rotation = finalRot;
    this.bodyContainer.y = portraitY + bodyFloatY;
    this.bodyContainer.scale.set(finalScale);

    // 5. 技能框外程序特效淡出
    if (bt < 1) {
      this.breakoutFxLayer.alpha = Math.min(1, breakoutEnv * 1.25);
      this.breakoutFxLayer.scale.set(0.92 + breakoutEnv * 0.16);
    } else if (this.breakoutFxLayer.alpha > 0) {
      this.breakoutFxLayer.alpha = 0;
    }

    // 6. 血量牌被拍歪后的阻尼回弹
    const tiltT = Math.min(1, Math.max(0, (time - this.hpTiltStarted) / 680));
    if (tiltT < 1) {
      const decay = Math.exp(-tiltT * 4.2) * Math.cos(tiltT * Math.PI * 3);
      this.hpGroup.rotation = this.hpTiltAmp * this.hpTiltDir * decay;
      this.hpGroup.y = this.radius + 8 + Math.abs(decay) * 3.5;
    } else {
      this.hpGroup.rotation = 0;
      this.hpGroup.y = this.radius + 8;
    }

    // 7. 终局 Boss 二阶段常驻碎框碎片缓缓环绕悬浮
    if (this.shattered && animated) {
      for (const shard of this.shatterShards) {
        const a = shard.baseAngle + time * 0.00045 * shard.spin;
        const bob = Math.sin(time * 0.0032 + shard.bobPhase) * 2.5;
        shard.gfx.position.set(Math.cos(a) * (shard.baseDist + bob), Math.sin(a) * (shard.baseDist + bob));
        shard.gfx.rotation = a + 0.4 + Math.sin(time * 0.002 + shard.bobPhase) * 0.18;
      }
    }

    // 8. 精英 / Boss 外阵脉冲与低血量告警脉冲
    if (this.tier === 'boss' || this.tier === 'elite') {
      this.bossAura.rotation = animated ? time * (this.shattered ? 0.00055 : 0.00025) : 0;
      const lowBoost = this.lowHp && animated ? 0.25 + 0.25 * Math.sin(time * 0.009) : 0;
      this.bossAura.alpha = (this.shattered ? 0.85 : 0.52) + lowBoost;
    }

    this.idleRing.alpha = Math.max(idle * (this.enemy ? .86 : .56), breakoutEnv * .72);
    this.idleRing.scale.set(1 + idle * .075 + breakoutEnv * .12);
    this.tapRing.alpha = remTap * .8;
    this.tapRing.scale.set(1 + tTap * (this.tapFrenzy ? .58 : .4));
    const warning = this.enemy && this.powerGlow.visible;
    this.powerGlow.alpha = !animated ? .75 : warning ? .72 + Math.sin(time * .016) * .28 : .5 + Math.sin(time * .005) * .35;
    this.armorShell.alpha = animated ? .8 + Math.sin(time * .003) * .15 : .8;
  }
}
