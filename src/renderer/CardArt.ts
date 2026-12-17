import { Color, Graphics, Rectangle, type Renderer, type Texture } from 'pixi.js';

export const CARD_ART_KEYS = [
  'goroutine-spark', 'goroutine-blade', 'gmp-scheduler', 'concurrency-wave', 'channel-bus', 'waitgroup-gate',
  'hertz-gate', 'rate-limit-valve', 'kitex-call', 'rpc-wrapper-bolt', 'sonic-vector', 'netpoll-reactor', 'generic-cannon',
  'redis-cache', 'kafka-inbox', 'canary-lane', 'config-sliders', 'trace-eye', 'context-cancel', 'k8s-replicaset',
  'container-copy', 'replica-beacon', 'mesh-sidecar', 'singleflight-merge', 'mysql-replication', 'kv-shard',
  'mutex-fortress', 'rollback-loop', 'circuit-isolator', 'gc-stopwatch', 'sigkill-switch', 'dirty-packet', 'traffic-pulse',
] as const;
export function color(value: string): number { return new Color(value).toNumber(); }
export function polygon(cx: number, cy: number, radius: number, count = 6, rotation = -Math.PI / 2): number[] {
  const points: number[] = [];
  for (let i = 0; i < count; i++) points.push(cx + Math.cos(rotation + i * Math.PI * 2 / count) * radius,
    cy + Math.sin(rotation + i * Math.PI * 2 / count) * radius);
  return points;
}
/** 128px 原画，分别绘制底盘、主体、高光。缓存归棋盘所有，销毁不影响其他实例。 */
export function drawCardArt(g: Graphics, key: string, accent: number): void {
  const white = 0xe8ffff;
  const line = (points: number[], width = 2, tint = accent, alpha = 1) => {
    g.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1]);
    g.stroke({ color: tint, width, alpha, cap: 'round', join: 'round' });
  };
  const ring = (x: number, y: number, r: number, tint = accent, width = 2, alpha = 1) =>
    g.circle(x, y, r).stroke({ color: tint, width, alpha });
  const hex = (x: number, y: number, r: number, tint = accent, alpha = .15) =>
    g.poly(polygon(x, y, r)).fill({ color: tint, alpha }).stroke({ color: tint, width: 2 });
  const node = (x: number, y: number, r = 3) => {
    g.circle(x, y, r + 4).fill({ color: accent, alpha: .12 });
    g.circle(x, y, r).fill(white);
  };
  const arrow = (x: number, y: number, direction = 1) => line([x - direction * 12, y - 10, x, y, x - direction * 12, y + 10], 3, white);
  const box = (x: number, y: number, w: number, h: number) =>
    g.roundRect(x, y, w, h, 4).fill({ color: accent, alpha: .17 }).stroke({ color: accent, width: 2 });
  const database = (x: number, y: number) => {
    box(x - 15, y - 22, 30, 44);
    for (let j = -1; j <= 1; j++) g.ellipse(x, y + j * 13, 15, 5).stroke({ color: accent, width: 2 });
    node(x + 9, y + 15, 2);
  };
  // 低对比细网格、嵌套圆盘和四角短刻度构成所有卡画的共同材质。
  g.roundRect(0, 0, 128, 128, 14).fill({ color: 0x070e23 });
  for (let r = 52; r >= 28; r -= 8) g.circle(64, 64, r).fill({ color: accent, alpha: .025 });
  for (let x = 16; x < 128; x += 16) line([x, 8, x, 120], .6, accent, .09);
  for (let y = 16; y < 128; y += 16) line([8, y, 120, y], .6, accent, .09);
  ring(64, 64, 51, accent, 1, .22);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    line([64 + Math.cos(a) * 49, 64 + Math.sin(a) * 49, 64 + Math.cos(a) * 57, 64 + Math.sin(a) * 57], 2, accent, .65);
  }
  switch (key) {
    case 'goroutine-spark':
      for (const offset of [-13, 13]) {
        g.moveTo(64 + offset, 23).bezierCurveTo(110 + offset, 42, 18 + offset, 86, 64 + offset, 105)
          .stroke({ color: accent, width: 4 });
      }
      for (let i = 0; i < 5; i++) { const y = 30 + i * 17; line([47, y, 81, y + 5], 1, white, .65); }
      line([70, 38, 54, 65, 70, 65, 58, 90], 3, white); break;
    case 'goroutine-blade':
      for (let i = -1; i <= 1; i++) {
        const x = 64 + i * 25, y = Math.abs(i) * 15;
        g.poly([x, 22 + y, x + 10, 54 + y, x + 4, 80 + y, x - 7, 69 + y]).fill({ color: accent, alpha: .4 });
        line([x, 25 + y, x - 3, 85 + y], 3, white); node(x - 4, 95 + y, 2);
      } break;
    case 'gmp-scheduler':
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        line([64 + Math.cos(a) * 34, 64 + Math.sin(a) * 34, 64 + Math.cos(a) * 43, 64 + Math.sin(a) * 43], 6);
      }
      hex(64, 64, 30);
      for (const [x, y] of [[51, 53], [77, 53], [64, 77]]) { box(x - 7, y - 7, 14, 14); node(x, y, 2); } break;
    case 'concurrency-wave':
      for (let i = 0; i < 4; i++) g.moveTo(20, 36 + i * 19).bezierCurveTo(50, 3 + i * 19, 78, 69 + i * 19, 109, 32 + i * 19)
        .stroke({ color: i % 2 ? white : accent, width: i % 2 ? 2 : 4, alpha: .9 }); break;
    case 'channel-bus':
      box(51, 23, 26, 82);
      for (let i = 0; i < 3; i++) { const y = 38 + i * 27; line([23, y, 105, y], 2); arrow(98, y); node(29, y); }
      line([59, 30, 59, 98], 2, white); break;
    case 'waitgroup-gate':
      hex(64, 64, 39); hex(64, 64, 30, white, .03);
      for (let i = 0; i < 3; i++) { line([43 + i * 21, 46, 43 + i * 21, 79], 3); node(43 + i * 21, 46); }
      line([42, 84, 86, 84], 3, white); break;
    case 'hertz-gate':
      box(31, 25, 66, 81); box(43, 37, 42, 69);
      for (let y = 46; y < 100; y += 13) line([46, y, 82, y], 1, accent, .6);
      line([27, 104, 101, 104], 4, white); node(64, 29); break;
    case 'rate-limit-valve':
      ring(64, 64, 38); ring(64, 64, 27, white, 1);
      g.poly([32, 46, 60, 58, 60, 94, 41, 83]).fill({ color: accent, alpha: .6 });
      g.poly([96, 82, 68, 70, 68, 34, 87, 45]).fill({ color: accent, alpha: .6 });
      node(64, 64, 6); line([64, 15, 64, 29, 77, 29], 3); break;
    case 'kitex-call':
      hex(29, 64, 16); hex(99, 64, 16);
      line([39, 50, 83, 50], 3); arrow(85, 50);
      line([89, 78, 45, 78], 3); arrow(43, 78, -1);
      node(29, 64); node(99, 64); break;
    case 'rpc-wrapper-bolt':
      g.poly([72, 18, 37, 68, 60, 68, 48, 111, 94, 54, 71, 54]).fill({ color: accent, alpha: .38 })
        .stroke({ color: white, width: 2 });
      line([28, 81, 17, 91], 2); line([97, 34, 110, 22], 2); break;
    case 'sonic-vector':
      for (let i = 0; i < 3; i++) {
        line([26 + i * 15, 34, 58 + i * 15, 64, 26 + i * 15, 94], 4 - i, i === 2 ? white : accent);
      } line([17, 64, 103, 64], 1); break;
    case 'netpoll-reactor':
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, x = 64 + Math.cos(a) * 43, y = 64 + Math.sin(a) * 43;
        line([64, 64, x, y], 2); node(x, y);
      } hex(64, 64, 28); hex(64, 64, 15, white); break;
    case 'generic-cannon':
      ring(64, 64, 34); ring(64, 64, 22, white);
      line([64, 13, 64, 46], 4); line([64, 82, 64, 115], 4);
      line([13, 64, 46, 64], 4); line([82, 64, 115, 64], 4);
      g.poly([64, 51, 77, 64, 64, 77, 51, 64]).fill(white); break;
    case 'redis-cache':
      for (let i = 2; i >= 0; i--) {
        const y = 37 + i * 24;
        g.poly([24, y, 64, y - 15, 104, y, 64, y + 18]).fill({ color: i % 2 ? 0xff526e : accent, alpha: .5 })
          .stroke({ color: i % 2 ? 0xff728d : white, width: 2 });
      } node(64, 32); break;
    case 'kafka-inbox':
      box(22, 59, 84, 39); line([22, 70, 47, 70, 53, 83, 75, 83, 81, 70, 106, 70], 3, white);
      for (let i = 0; i < 3; i++) { box(33 + i * 24, 28 + i * 5, 16, 20); node(41 + i * 24, 34 + i * 5, 2); } break;
    case 'canary-lane':
      for (let i = 0; i < 3; i++) {
        const x = 36 + i * 28; box(x - 7, 22, 14, 84);
        line([x, 32, x, 95], i === 1 ? 4 : 1, i === 1 ? 0xffa5fb : accent); arrow(x, 94);
      } break;
    case 'config-sliders':
      for (let i = 0; i < 3; i++) {
        const x = 35 + i * 29, y = 39 + (i * 21) % 49;
        line([x, 23, x, 105], 3); box(x - 10, y, 20, 13); node(x, y + 6, 2);
      } break;
    case 'trace-eye':
      g.moveTo(15, 64).bezierCurveTo(42, 24, 86, 24, 113, 64).bezierCurveTo(86, 104, 42, 104, 15, 64)
        .stroke({ color: accent, width: 3 });
      ring(64, 64, 23); node(64, 64, 8);
      line([64, 64, 86, 43, 103, 43], 1, white); node(103, 43, 2); break;
    case 'context-cancel':
      line([64, 23, 64, 52, 29, 52, 29, 91], 3);
      line([64, 52, 99, 52, 99, 91], 3); line([64, 52, 64, 96], 3);
      for (const x of [29, 64, 99]) { ring(x, 94, 11); line([x - 6, 88, x + 6, 100], 3, white); } node(64, 25); break;
    case 'k8s-replicaset': case 'container-copy':
      if (key === 'k8s-replicaset') { box(21, 22, 86, 86); line([29, 99, 99, 99], 2, white); }
      box(30, 32, 43, 51); box(55, 47, 43, 51);
      line([34, 43, 68, 43], 2, white); line([59, 58, 93, 58], 2, white);
      node(64, 73, 5); node(86, 86, 3); break;
    case 'replica-beacon':
      hex(64, 78, 25); line([64, 74, 64, 26], 4, white); node(64, 27, 5);
      for (const r of [15, 27, 39]) g.arc(64, 30, r, Math.PI * 1.1, Math.PI * 1.9).stroke({ color: accent, width: 2 }); break;
    case 'mesh-sidecar':
      hex(64, 64, 43); hex(64, 64, 32, white, .04);
      box(44, 43, 23, 41); box(71, 51, 14, 28); line([50, 63, 78, 63], 2, white); break;
    case 'singleflight-merge':
      for (const y of [30, 64, 98]) { line([23, y, 44, y, 67, 64, 102, 64], 3); node(23, y); }
      arrow(104, 64); ring(67, 64, 13, white); break;
    case 'mysql-replication':
      database(36, 59); database(92, 72);
      line([48, 38, 80, 38, 80, 45], 2, white); arrow(80, 45);
      line([80, 98, 47, 98], 2); arrow(46, 98, -1); break;
    case 'kv-shard':
      for (const [x, y] of [[64, 31], [31, 80], [97, 80]]) { line([64, 64, x, y], 3); hex(x, y, 18); node(x, y); }
      hex(64, 64, 10, white); break;
    case 'mutex-fortress':
      g.poly([27, 32, 64, 20, 101, 32, 96, 82, 64, 110, 32, 82]).fill({ color: accent, alpha: .19 })
        .stroke({ color: accent, width: 4 });
      g.arc(64, 54, 14, Math.PI, Math.PI * 2).stroke({ color: white, width: 5 });
      box(45, 54, 38, 29); node(64, 64, 4); line([64, 65, 64, 76], 3, white); break;
    case 'rollback-loop':
      g.arc(64, 64, 36, -.8, Math.PI * 1.5).stroke({ color: accent, width: 5 });
      g.poly([63, 14, 63, 42, 44, 28]).fill(white);
      line([82, 64, 49, 64, 60, 52], 3, white); line([49, 64, 60, 77], 3, white); break;
    case 'circuit-isolator':
      line([20, 82, 44, 82, 44, 63], 4); line([84, 63, 84, 82, 108, 82], 4);
      line([45, 60, 78, 32], 5, white); ring(44, 63, 5); ring(84, 63, 5);
      line([78, 32, 91, 42, 77, 48, 92, 58], 2, 0xffb769); break;
    case 'gc-stopwatch':
      ring(64, 70, 35); ring(64, 70, 28, white, 1);
      box(53, 19, 22, 10); line([64, 29, 64, 35], 3); line([64, 47, 64, 70, 82, 79], 3, white);
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; node(64 + Math.cos(a) * 30, 70 + Math.sin(a) * 30, 1.5); } break;
    case 'sigkill-switch':
      hex(64, 64, 42, 0xff4d6d);
      g.roundRect(43, 38, 42, 41, 13).fill({ color: 0xff4d6d, alpha: .6 }).stroke({ color: white, width: 2 });
      g.circle(54, 56, 6).fill(0x081022).circle(74, 56, 6).fill(0x081022);
      line([54, 79, 54, 91, 74, 91, 74, 79], 3, white);
      line([20, 101, 108, 23], 4, 0xff7c91); break;
    case 'dirty-packet':
      box(29, 30, 70, 69); line([30, 35, 64, 65, 98, 35], 2, white);
      line([72, 23, 58, 53, 74, 67, 55, 101], 4, 0xff697d);
      for (let i = 0; i < 4; i++) box(16 + i * 29, 101 - i * 25, 5, 5); break;
    case 'traffic-pulse':
      line([15, 69, 33, 69, 40, 43, 51, 91, 63, 22, 76, 104, 86, 53, 94, 69, 114, 69], 4);
      line([16, 77, 111, 77], 1, white, .3); node(63, 22, 4); break;
    default:
      hex(64, 64, 36); hex(64, 64, 22, white); node(64, 64, 7);
      for (const x of [22, 106]) { line([x, 43, x, 85], 3); node(x, 64); }
  }
  // 高亮能量节点和局部反射始终保持在最上层。
  g.circle(104, 20, 2).fill(white).circle(24, 108, 1.5).fill(accent);
  line([18, 16, 37, 16], 1, white, .65);
}
export class CardArt {
  private cache = new Map<string, Texture>();
  constructor(private renderer: Renderer) {}
  get(iconKey: string, accent: number): Texture {
    const key = `${iconKey}:${accent}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const g = new Graphics(); drawCardArt(g, iconKey, accent);
    const texture = this.renderer.generateTexture({ target: g, frame: new Rectangle(0, 0, 128, 128), resolution: 2 });
    g.destroy(); this.cache.set(key, texture); return texture;
  }
  destroy(): void { for (const texture of this.cache.values()) texture.destroy(true); this.cache.clear(); }
}
