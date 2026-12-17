import { Container, Graphics } from 'pixi.js';
import type { Point } from './Layout';
import { polygon } from './CardArt';

const TAU = Math.PI * 2;
const gold = 0xffd67e, ice = 0x80eaff, white = 0xf6ffff, jade = 0x61ffb4;
type Animate = (ms: number, frame: (t: number) => void) => Promise<boolean>;

/** 一次绘制几何，逐帧只改变变换和透明度。并发超限只省略装饰。 */
export class CombatArt {
  private pool: Graphics[] = [];
  private active = new Set<Graphics>();
  constructor(private layer: Container, private animate: Animate) {}
  take() {
    if (this.active.size >= 48) return;
    const g = this.pool.pop() ?? new Graphics();
    g.clear(); g.scale.set(1); g.rotation = 0; g.alpha = 1; g.visible = true;
    g.position.set(0); g.blendMode = 'add';
    this.active.add(g);
    this.layer.addChild(g);
    return g;
  }
  release(g: Graphics) {
    if (!this.active.delete(g)) return;
    g.removeFromParent(); this.pool.push(g);
  }
  destroy() {
    for (const g of [...this.active, ...this.pool]) g.destroy();
    this.active.clear(); this.pool = [];
  }
  run(p: Point, ms: number, paint: (g: Graphics) => void, step: (g: Graphics, t: number) => void) {
    const g = this.take();
    if (!g) return;
    paint(g); g.position.copyFrom(p);
    void this.animate(ms, t => step(g, t)).then(() => this.release(g));
  }
  armor(p: Point, scale: number) {
    for (let i = 0; i < 3; i++) {
      const angle = i * TAU / 3 - Math.PI / 2;
      this.run(p, 420, g => {
        g.poly(polygon(0, 0, 18, 6)).fill({ color: 0x368cbe, alpha: .58 }).stroke({ color: gold, width: 2.4 });
        g.poly(polygon(0, 0, 13, 6)).stroke({ color: ice, width: 1.4 });
        g.moveTo(-13,-7).lineTo(0,-15).lineTo(13,-7).stroke({ color: white, width: 3 });
      }, (g,t) => {
        const v = Math.max(0, 1 - t / .62) ** 3, a = angle - v * .9, r = (18 + v * 55) * scale;
        g.position.set(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
        g.rotation = a + Math.PI / 2; g.scale.set(scale * (1 - v * .45));
        g.alpha = Math.min(1, t * 9, (1 - t) * 4);
      });
    }
    this.run(p, 420, g => { g.moveTo(-12,24).lineTo(12,-24).stroke({ color:white, width:4 }); }, (g,t) => {
      g.x = p.x + (t - .79) * 260 * scale; g.alpha = Math.max(0,1 - Math.abs(t - .79) * 6);
    });
  }
  bolt(origin: Point, end: Point, scale: number) {
    const dx = end.x - origin.x, dy = end.y - origin.y;
    this.run(origin, 280, g => {
      const path = [0,0];
      for (let n = 1; n < 10; n++) {
        const z = (Math.random() - .5) * 32 * scale;
        path.push(dx * n / 10 + z, dy * n / 10 - z * .43);
      }
      path.push(dx,dy);
      for (const [width,color,alpha] of [[12,0x884cff,.32],[5,ice,.72],[2,white,1]]) {
        g.poly(path, false).stroke({ width: width * scale, color, alpha, join: 'round' });
      }
      g.circle(dx,dy,8 * scale).fill(white).circle(dx,dy,16 * scale).stroke({color:ice,width:2});
    }, (g,t) => { g.alpha = (1 - t * t) * (.77 + .23 * Math.cos(t * TAU * 2)); });
  }
  crystal(p: Point, scale: number, breaking: boolean) {
    for (let i = 0; i < 6; i++) {
      const angle = i * TAU / 6;
      this.run(p, breaking ? 370 : 460, g => {
        g.poly([0,-25, 9,-3, 0,14, -9,-3]).fill({color:0x54bbff,alpha:.65}).stroke({color:ice,width:1.8});
        g.poly([0,-25, 9,-3, 0,12]).fill({color:white,alpha:.62});
        g.moveTo(0,-25).lineTo(-3,-8).lineTo(0,-3).lineTo(-7,0).stroke({color:white,width:1.6});
      }, (g,t) => {
        const r = scale * (breaking ? 12 + 72 * (1 - (1-t)**2) : 15 + 34 * (1-t)**6);
        g.position.set(p.x + Math.sin(angle)*r,p.y - Math.cos(angle)*r + (breaking ? t*t*36 : 0));
        g.rotation = angle + (breaking ? t*3 : 0); g.scale.set((breaking ? 1 - t*.7 : .85) * scale);
        g.alpha = Math.min(1,(1-t)*3);
      });
    }
  }
  rise(p: Point, scale: number, heal: boolean) {
    for (let i = 0; i < 2; i++) {
      this.run(p, 440, g => {
        const path: number[] = [];
        for (let n=0;n<=20;n++) path.push(Math.sin(n*.25 + i*Math.PI)*23, 25 - n*2);
        g.poly(path,false).stroke({color:heal ? jade : gold,width:2.5,alpha:.7});
        if (heal) g.rect(-9,-4,18,8).rect(-4,-9,8,18).fill(jade);
        else g.poly([-10,2,0,-10,10,2,4,2,4,10,-4,10,-4,2]).fill(gold);
      }, (g,t) => {
        g.position.set(p.x + (i ? -1 : 1)*Math.cos(t*4)*14*scale,p.y + (18 - 68*t + i*12)*scale);
        g.alpha = Math.sin(t*Math.PI); g.scale.set(scale);
      });
    }
  }
  /** 各部件单独运动，先在约 200ms 内交汇，再与规则结算并行消散。 */
  motif(p: Point, key: string, size: number, epic = false) {
    const scale = size * (epic ? .72 : 1);
    const metal = epic ? 0xe4a7ff : gold;
    const part = (paint: (g: Graphics) => void, move: (g: Graphics, t: number) => void, ms = 520, delay = 0) => {
      this.run(p, ms + delay, paint, (g, progress) => {
        const t = Math.max(0, (progress * (ms + delay) - delay) / ms);
        g.alpha = Math.min(1, t * 12, (1 - t) * 3);
        g.scale.set(scale);
        move(g, t);
      });
    };
    const settle = (t: number) => (1 - Math.min(1, t * 2.8)) ** 2;
    if (key === 'scythes' || key === 'blades') {
      for (const d of [-1, 1]) part(g => {
        g.moveTo(-63, 14).quadraticCurveTo(12, -48, 70, 4).quadraticCurveTo(18, -18, -63, 14)
          .fill({ color: ice, alpha: .48 }).stroke({ color: white, width: 2 });
        g.moveTo(-74, 21).quadraticCurveTo(0, -25, 60, 6).stroke({ color: metal, width: 3 });
        g.moveTo(4, -14).lineTo(-30, 38).stroke({ color: metal, width: 5 });
      }, (g, t) => {
        const v = 1 - (1 - t) ** 2;
        g.position.set(p.x + d * (v - .57) * 172 * scale, p.y + (v - .57) * 108 * scale);
        g.scale.x *= d;
        g.rotation = d * (v * 1.55 - .4);
      }, 344, d < 0 ? 0 : 58);
    } else if (key === 'rail' || key === 'cannons') {
      part(g => {
        for (const r of [24, 35]) g.circle(0, 0, r).stroke({ color: r === 24 ? ice : metal, width: 2 });
        for (const d of [-1, 1]) g.moveTo(0, d * 12).lineTo(0, d * 48).moveTo(d * 12, 0).lineTo(d * 48, 0).stroke({ color: white, width: 3 });
      }, (g, t) => { g.scale.set(scale * (.86 + 1.6 * (1 - Math.min(1, t * 4)) ** 2)); g.rotation = (1 - t) ** 3; }, 360);
      for (const d of key === 'rail' ? [0] : [-1, 1]) part(g => {
        for (const [w, color, alpha] of [[43, metal, .16], [20, ice, .42], [7, white, 1]]) {
          g.moveTo(0, -Math.max(360, p.y / scale + 80)).lineTo(0, 9).stroke({ width: w, color, alpha });
        }
      }, (g, t) => { g.rotation = d * .23; g.scale.x *= 1.5 * (1 - t) ** 2; }, 286, 90);
    } else if (['mutex', 'gateway', 'domes', 'aegis'].includes(key)) {
      for (const d of [-1, 1]) part(g => {
        if (key === 'domes') {
          g.arc(21, 14, 32, Math.PI, TAU).stroke({ color: white, width: 3 });
          g.arc(0, 14, 65, -Math.PI / 2, 0).stroke({ color: ice, width: 6 });
          g.moveTo(0, 14).lineTo(67, 14).stroke({ color: metal, width: 4 });
        } else {
          g.poly([0,-53, 44,-26, 44,25, 0,53, 0,32, 25,14, 25,-14, 0,-32])
            .fill({ color: 0x1878a0, alpha: .38 }).stroke({ color: metal, width: 3 });
          if (key === 'gateway') {
            for (const n of [-1, 0, 1]) g.moveTo(0, 14*n).quadraticCurveTo(50, 16*n, 69, -26+14*n).stroke({ color: ice, width: 3 });
          } else if (key === 'mutex') {
            g.arc(0, -8, 13, -Math.PI/2, 0).stroke({ color: ice, width: 5 });
            g.rect(0, -8, 19, 27).fill({ color: metal, alpha: .55 }).stroke({ color: white, width: 2 });
          }
        }
      }, (g, t) => { g.scale.x *= d; g.x = p.x + d * 84 * settle(t) * scale; });
    } else if (key === 'trinity' || key === 'shock') {
      for (let i = 0; i < 3; i++) part(g => {
        const color = (epic ? [0xff759e, metal, 0xca6aff] : [ice, metal, 0xff6978])[i], r = 26 + 16 * i;
        g.circle(0, 0, r).stroke({ color, width: 3 });
        if (key === 'trinity') g.poly(polygon(0, 0, r, 3, i * TAU / 9)).stroke({ color, width: 2 });
      }, (g, t) => { g.rotation = (i % 2 ? 1 : -1) * t; g.scale.set(scale * (1 - .8 * settle(t) + .2 * t)); }, 410, i * (epic ? 40 : 80));
    } else if (key === 'gears') {
      for (const d of [-1, 1]) part(g => {
        const teeth = Array.from({ length: 40 }, (_, i) => {
          const a = TAU * i / 40, r = i % 4 < 2 ? 31 : 24;
          return [r * Math.cos(a), r * Math.sin(a)];
        }).flat();
        g.poly(teeth).stroke({ color: d === 1 ? jade : gold, width: 3 });
        g.circle(0, 0, 10).stroke({ color: white, width: 3 });
        for (let i = 0; i < 6; i++) g.circle(17*Math.cos(i*TAU/6), 17*Math.sin(i*TAU/6), 2).fill(ice);
      }, (g, t) => {
        g.x = p.x + d * (28 + 27 * settle(t)) * scale;
        g.rotation = d * (1 - (1 - t) ** 2) * 3.4 + (d > 0 ? .16 : 0);
      }, 640);
    } else if (key === 'orbit' || key === 'relay') {
      for (let i = 0; i < 3; i++) {
        const tilt = i * Math.PI / 3, color = [metal, ice, epic ? gold : jade][i];
        part(g => { g.ellipse(0, 0, 61, 19).stroke({ color, width: 2 }); },
          (g, t) => { g.rotation = tilt + t * .7; }, 640);
        for (let trail = 0; trail < 5; trail++) part(g => {
          g.circle(0, 0, 5 - trail * .8).fill(trail ? color : white);
        }, (g, t) => {
          const a = (i === 1 ? -1 : 1) * (t * 11 - trail * .11) + tilt;
          const x = 61 * Math.cos(a), y = 19 * Math.sin(a), angle = tilt + t * .7;
          g.position.set(p.x + (x*Math.cos(angle) - y*Math.sin(angle))*scale, p.y + (y*Math.cos(angle) + x*Math.sin(angle))*scale);
          g.alpha *= 1 - trail * .16;
        }, 640);
      }
    } else if (key === 'scales') {
      part(g => { g.moveTo(0, -40).lineTo(0, 42).moveTo(-26, 42).lineTo(26, 42).stroke({ color: gold, width: 5 }); }, () => {});
      const tilt = (t: number) => .52 * Math.cos(t * 13) * Math.max(0, 1 - t * 2.5);
      part(g => { g.moveTo(-48, 0).lineTo(48, 0).stroke({ color: gold, width: 4 }); },
        (g, t) => { g.y = p.y - 22 * scale; g.rotation = tilt(t); });
      for (const d of [-1, 1]) part(g => {
        g.poly([0,0, -19,35, 19,35]).stroke({ color: ice, width: 2 });
        g.arc(0,35,19,0,Math.PI).stroke({ color: white, width: 4 });
      }, (g,t) => { g.position.set(p.x + d * 43 * Math.cos(tilt(t)) * scale, p.y + (-22 + d*43*Math.sin(tilt(t))) * scale); });
    } else if (key === 'crystal') {
      part(g => {
        g.poly([0,-72,30,-12,0,56,-30,-12]).fill({ color: ice, alpha: .28 }).stroke({ color: white, width: 2 });
        g.poly([0,-72,12,-23,-6,-12,8,0,0,56],false).stroke({ color: gold, width: 4 });
      }, (g, t) => { g.rotation = -.5 * settle(t); g.scale.set(scale * (1 - .8 * settle(t))); });
    }
  }
  turbine(p: Point, hologram: boolean, charged: boolean) {
    if (hologram) this.run(p, 650, g => {
      // 六片弯叶共用转轴，沿外缘切线收窄。
      for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6;
        const x = (r: number, d: number) => Math.cos(a + d) * r;
        const y = (r: number, d: number) => Math.sin(a + d) * r;
        g.moveTo(x(12, 0), y(12, 0)).quadraticCurveTo(x(31, -.4), y(31, -.4), x(55, .48), y(55, .48))
          .lineTo(x(50, .87), y(50, .87)).quadraticCurveTo(x(28, .37), y(28, .37), x(12, .62), y(12, .62))
          .closePath().fill({ color: 0x209be4, alpha: .65 }).stroke({ color: ice, width: 2 });
      }
      g.circle(0, 0, 12).stroke({ color: gold, width: 3 }).circle(0, 0, 6).fill(white);
      g.circle(0, 0, 57).stroke({ color: ice, width: 1.4 });
    }, (g, t) => {
      g.rotation = 10 * (1 - (1 - t) ** 2);
      g.scale.set(.55 + .45 * Math.min(1, t * 5));
      g.alpha = Math.min(1, t * 10, (1 - t) * 3);
    });
    this.run(p, 550, g => {
      for (let i = 0; i < 3; i++) {
        const path: number[] = [];
        for (let n = 0; n <= 24; n++) {
          const a = i * TAU / 3 + n * .095, r = hologram ? 25 + n * 1.3 : 26 + n * .6;
          path.push(r * Math.cos(a), r * Math.sin(a));
        }
        g.poly(path, false).stroke({ color: 0x3097ff, width: 8, alpha: .28 });
        g.poly(path, false).stroke({ color: charged && i === 1 ? gold : ice, width: 2.2 });
      }
    }, (g, t) => {
      g.rotation = t * 5.4;
      g.scale.set(hologram ? 1.35 * (.7 + t * 1.2) : .76 + t * .31);
      g.alpha = Math.min(1, (1 - t) ** 2 * 3);
    });
    if (charged) this.run(p, 420, g => {
      // 实体涡轮距左边缘只有 48px，过载电弧从外圈朝棋盘内侧释放。
      for (let i = 0; i < (hologram ? 6 : 5); i++) {
        const a = hologram ? i * TAU / 6 : (i - 2) * .73, c = Math.cos(a), s = Math.sin(a);
        const path = [32*c, 32*s, 61*c-9*s, 61*s+9*c, 55*c+6*s, 55*s-6*c, 82*c, 82*s];
        g.poly(path, false).stroke({ color: 0x409cff, width: 7, alpha: .32 });
        g.poly(path, false).stroke({ color: i % 2 ? gold : ice, width: 2 });
      }
    }, (g, t) => { g.rotation = hologram ? t * .95 : (t - .5) * .32; g.scale.set(.62 + t); g.alpha = Math.sin(Math.PI * t); });
  }
  scope(p: Point, halfWidth: number, tint: number, wide: boolean) {
    const amplitude = wide ? 44 : 18;
    this.run(p, 510, g => {
      const path: number[] = [];
      for (let n = -72; n <= 72; n++) {
        const x = n / 72, envelope = (.32 + .68 * Math.cos(x * TAU) ** 8) * (1 - x ** 4);
        path.push(x * halfWidth, Math.sin(x * TAU * 9) * amplitude * envelope);
      }
      g.poly(path, false).stroke({ color: tint, width: 8, alpha: .18 });
      g.poly(path, false).stroke({ color: tint, width: 2 });
      for (const x of [-.5, 0, .5]) g.circle(x * halfWidth, 0, wide ? 4 : 2).fill(wide ? gold : white);
    }, (g, t) => {
      g.scale.y = .48 + Math.sin(t * Math.PI) * .64;
      g.alpha = Math.min(1, t * 12, (1 - t) * 3);
    });
    this.run(p, 460, g => {
      for (const [w, alpha] of [[24,.12],[9,.26],[2,1]]) {
        g.moveTo(0, -amplitude).lineTo(0, amplitude).stroke({ color: wide ? gold : tint, width: w, alpha });
      }
      g.moveTo(-24, 0).lineTo(0, 0).stroke({ color: white, width: 2 });
    }, (g, t) => {
      g.x = p.x + halfWidth * (2 * t - 1);
      g.alpha = Math.min(1, t * 8, (1 - t) * 8);
    });
  }
  ray(from: Point, to: Point, color: number, ms = 190) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const length = Math.hypot(dx,dy), angle = Math.atan2(dy,dx);
    this.run(from,ms,g => {
      g.poly([0,0,length,-5,length,5]).fill({color,alpha:.62});
      g.moveTo(0,0).lineTo(length,0).stroke({color:white,width:2});
      g.moveTo(length,-14).lineTo(length,14).stroke({color,width:3});
    }, (g,t) => { g.rotation=angle; g.scale.x=Math.min(1,t*1.45); g.alpha=Math.min(1,(1-t)*4); });
  }
  portal(p: Point, n: number) {
    for (let i=0;i<n;i++) {
      const x = p.x + (i-(n-1)/2)*48;
      this.run({x,y:p.y},320,g => {
        g.ellipse(0,0,26,9).stroke({color:gold,width:3});
        g.poly([-22,0,-9,-97,9,-97,22,0]).fill({color:ice,alpha:.42});
        g.moveTo(0,0).lineTo(0,-91).stroke({color:white,width:3});
      }, (g,t) => {
        const k=Math.max(0,Math.sin(Math.PI*(t-i*.1)));
        g.scale.set(k,k*k); g.alpha=k;
      });
    }
  }
}
