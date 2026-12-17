import { Container, Graphics } from 'pixi.js';
import type { BattleState } from '../engine/types';
import { contains, type Rect } from './Layout';
import type { Effects } from './Effects';
import { DEFAULT_VISUAL_THEME, getVisualTokens, type VisualThemeId } from '../themeTokens';
interface Gadget {
  root: Container; rotor: Container; wave: Container; pulse: Graphics; rim: Graphics; rect: Rect;
  speed: number; boost: number; mode: number;
}
const TURBINE_QUIPS = [
  '散热涡轮已超频，但算力上限不会因此 +1',
  '转速拉满 · 机柜温度下降 3 度，心情舒畅 +1',
  '风力全开 · 差点把对面手牌吹翻',
  '涡轮发出高频啸叫，好在轴承刚做过压测',
  '物理降温完成，但写崩的循环还是得靠代码修',
  '机房风道已打通 · 协程们表示很凉快',
  '再猛点就要起飞了，请先专心出牌',
  '涡轮进入静音巡航，随时待命再次超频',
] as const;
const SCOPE_MODE_QUIPS: readonly (readonly string[])[] = [
  ['正弦波锁定 · 延迟心率平稳如线', '基线恢复平稳 · 链路信号干净透亮', '正弦巡航模式 · 节奏稳稳拿捏'],
  ['方波采样 · 抓到一波流量毛刺！', '方波跳变 · 监测到高并发突刺脉冲！', '触发阶跃采样 · 盯紧敌方下一手动作'],
  ['频谱告警 · 峰值指针直接拉满！', '全频段过载 · 牌桌能量流飙升！', '频谱爆表 · 看来准备要打大招了！'],
];
/** 桌面环境装置。移动端不创建任何子节点；波形与扇叶只在初始化生成。 */
export class Gadgets extends Container {
  private items: Gadget[] = [];
  private baseSpeed = 1.2;
  private overheated = false;
  private rotorTint = 0x63d9e5;
  private activity = 0;
  private activityTint = 0x73f6df;
  private clicks = 0;
  private firstClick = 0;
  private scopeClicks = 0;
  private scopeFirstClick = 0;
  private turbineQuipIndex = 0;
  private scopeModeCursors = [0, 0, 0];
  private steamAt = 0;
  constructor(rects: Rect[], private fx: Effects,
    private onEasterEgg?: (text: string) => void, visualTheme: VisualThemeId = DEFAULT_VISUAL_THEME,
    private onRiftSurge?: (intensity: number) => void) {
    super(); this.eventMode = 'none';
    const palette = getVisualTokens(visualTheme).pixi;
    rects.slice(0, 2).forEach((rect, index) => {
      const root = new Container(), rotor = new Container(), wave = new Container();
      root.position.set(rect.x + rect.width / 2, rect.y + rect.height / 2);
      const w = rect.width / 2, h = rect.height / 2;
      const frame = new Graphics();
      if (index === 0) {
        frame.circle(0, 0, w).fill(palette.gadgetFrame).stroke({ color: palette.gadgetBorder, width: 2 })
          .circle(0, 0, w - 5).fill(palette.boardFallback).stroke({ color: palette.gadgetInner, width: 2 });
        for (let i = 0; i < 6; i++) {
          const blade = new Graphics().poly([0, -4, 7, -w + 9, w - 10, -13, 7, 3]).fill(0x52b6c8).stroke({ color: 0x9be4ff, width: .7 });
          blade.rotation = i * Math.PI / 3; rotor.addChild(blade);
        }
        rotor.addChild(new Graphics().circle(0, 0, 5).fill(palette.gadgetRivet).stroke({ color: 0xd6fcff, width: .8 }));
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          frame.circle(Math.cos(a) * (w - 3), Math.sin(a) * (w - 3), 1.3).fill(palette.gadgetRivet);
        }
      } else {
        frame.poly([-w, -h + 7, -w + 7, -h, w - 7, -h, w, -h + 7, w, h - 7, w - 7, h, -w + 7, h, -w, h - 7])
          .fill(palette.gadgetFrame).stroke({ color: palette.gadgetBorder, width: 1.5 });
        frame.roundRect(-w + 6, -h + 6, rect.width - 12, rect.height - 12, 4).fill(0x05121e);
        for (let y = -h + 12; y < h - 6; y += 8) frame.moveTo(-w + 7, y).lineTo(w - 7, y).stroke({ color: 0x38f2e6, alpha: .14, width: .6 });
        for (let mode = 0; mode < 3; mode++) {
          const trace = new Graphics();
          if (mode === 2) {
            for (let x = -w + 9; x < w - 7; x += 5) {
              const amplitude = 4 + (Math.sin(x * .23) * .5 + .5) * 8;
              trace.rect(x, -amplitude, 3, amplitude * 2).fill(0xffffff);
            }
          } else {
            trace.moveTo(-w + 8, 0);
            for (let x = -w + 8; x <= w - 8; x++) trace.lineTo(x, mode === 0 ? Math.sin(x * .22) * 7 : Math.floor(x / 4) % 2 ? -8 : 8);
            trace.stroke({ color: 0xffffff, width: 1.4 });
          }
          trace.visible = mode === 0; wave.addChild(trace);
        }
      }
      const pulse = new Graphics().circle(0, 0, Math.min(w, h) - 3).stroke({ color: 0xffffff, width: 2 }); pulse.alpha = 0;
      const rim = new Graphics().roundRect(-w, -h, rect.width, rect.height, 10).stroke({ color: palette.gadgetRim, width: 1.5 }); rim.alpha = 0;
      root.addChild(frame, rotor, wave, pulse, rim); this.addChild(root);
      if (index === 1) {
        const mask = new Graphics().rect(-w + 7, -h + 7, rect.width - 14, rect.height - 14).fill(0xffffff);
        root.addChild(mask); wave.mask = mask;
      }
      this.items.push({ root, rotor, wave, pulse, rim, rect, speed: 1.2, boost: 0, mode: 0 });
    });
  }
  syncBattleState(state?: BattleState): void {
    if (!this.items.length) return;
    const ratio = state ? Math.max(0, Math.min(1, state.enemy.hp / state.enemy.maxHp)) : 1;
    this.overheated = !!state && (state.enemy.board.length >= 5 || ratio <= .5 || state.enemyPhaseTwoTriggered);
    this.baseSpeed = this.overheated ? 6.5 + (1 - ratio) * 3 : 1.2 + (1 - ratio) * 2.2;
    this.rotorTint = this.overheated ? 0xff627c : 0x63d9e5;
  }
  pulseActivity(intensity: number, tint = 0xb3a0ff): void {
    if (!this.items.length) return;
    this.activity = Math.max(this.activity, Math.max(0, Math.min(2, intensity))); this.activityTint = tint;
  }
  hit(point: { x: number; y: number }): number | undefined { const i = this.items.findIndex(g => contains(g.rect, point)); return i < 0 ? undefined : i; }
  hover(index?: number): void { for (let i = 0; i < this.items.length; i++) this.items[i].rim.alpha = index === i ? 1 : 0; }
  activate(index: number): void {
    const g = this.items[index]; if (!g) return;
    const impact = this.fx.impactEnabled;
    g.boost = impact ? 1 : 0; g.pulse.scale.set(1); g.pulse.alpha = g.boost;
    if (index === 0) {
      if (impact) { g.speed += 13; this.onRiftSurge?.(.45); }
      const now = performance.now();
      if (!this.clicks || now - this.firstClick > 3000) { this.firstClick = now; this.clicks = 0; }
      const overload = ++this.clicks === 3;
      this.fx.gadgetTurbine(g.root.position, overload ? 'overload' : 'spin');
      if (overload) {
        this.clicks = 0;
        if (impact) this.onRiftSurge?.(1.35);
        this.onEasterEgg?.(TURBINE_QUIPS[this.turbineQuipIndex++ % TURBINE_QUIPS.length]);
      }
    } else {
      g.mode = (g.mode + 1) % 3;
      const tint = [0x73f6df, 0x56c2ff, 0xffd166][g.mode];
      this.pulseActivity(g.mode === 2 ? 1.5 : 1, tint);
      this.fx.gadgetScope(g.root.position, g.mode === 2 ? 'alarm' : 'switch', tint);
      for (let i = 0; i < g.wave.children.length; i++) g.wave.children[i].visible = i === g.mode;
      // 每次切换示波器波形档位即给出清晰带情绪的仪态反馈，三连切换追加能量裂隙联动脉冲。
      const pool = SCOPE_MODE_QUIPS[g.mode];
      const msg = pool[this.scopeModeCursors[g.mode]++ % pool.length];
      this.onEasterEgg?.(msg);
      const now = performance.now();
      if (!this.scopeClicks || now - this.scopeFirstClick > 3000) { this.scopeFirstClick = now; this.scopeClicks = 0; }
      if (++this.scopeClicks === 3) {
        this.scopeClicks = 0;
        if (impact) {
          this.fx.particles.emit(g.root.position, 0x79ffe6, 16, 'shard');
          this.onRiftSurge?.(.7);
        }
      }
    }
  }
  tick(time: number, ms: number): void {
    if (!this.items.length) return;
    const dt = Math.min(ms, 50) / 1000; this.activity = Math.max(0, this.activity - dt * 1.6);
    for (let i = 0; i < this.items.length; i++) {
      const g = this.items[i]; g.boost = Math.max(0, g.boost - dt * .85);
      g.pulse.alpha = g.boost; g.pulse.scale.set(1 + (1 - g.boost) * .3);
      if (i === 0) {
        g.speed = this.baseSpeed + (g.speed - this.baseSpeed) * Math.exp(-dt * 2.5);
        g.rotor.rotation += g.speed * dt; g.rotor.tint = g.pulse.tint = this.rotorTint;
        if (this.overheated && time >= this.steamAt) { this.steamAt = time + 1100; this.fx.particles.emit(g.root.position, 0xc8d5d9, 3, 'rise'); }
      } else {
        g.wave.scale.y = .85 + Math.sin(time * .007) * .12 + this.activity * .48;
        g.wave.tint = this.activity > .05 ? this.activityTint : 0x73f6df;
        g.wave.alpha = .65 + this.activity * .17; g.pulse.tint = this.activityTint;
      }
    }
  }
}
