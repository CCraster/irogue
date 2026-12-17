import type { Point } from './Layout';

/** 高拱三次曲线；采样同时返回切线，让每枚分段箭头沿轨迹前进。 */
export function aimCurve(start: Point, end: Point) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const bend = Math.min(155, Math.hypot(dx, dy) * .28 + 35);
  return { start, end, c1: { x: start.x + dx * .16, y: start.y + dy * .25 - bend },
    c2: { x: start.x + dx * .78, y: start.y + dy * .72 - bend } };
}
export function sampleAim(curve: ReturnType<typeof aimCurve>, t: number): Point & { angle: number } {
  const { start: a, end: b, c1, c2 } = curve, u = 1 - t;
  const x = u ** 3 * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * b.x;
  const y = u ** 3 * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * b.y;
  const vx = 3 * u * u * (c1.x - a.x) + 6 * u * t * (c2.x - c1.x) + 3 * t * t * (b.x - c2.x);
  const vy = 3 * u * u * (c1.y - a.y) + 6 * u * t * (c2.y - c1.y) + 3 * t * t * (b.y - c2.y);
  return { x, y, angle: Math.atan2(vy, vx) };
}
export const AIM_SEGMENTS = 14;
/** 投影与 PLAY_CARD.position 共用此查询；两侧边界为行首/行尾空位。 */
export function insertionSlot(points: readonly Point[], x: number, center: Point, spacing: number) {
  const position = points.filter(p => p.x < x).length;
  const left = points[position - 1], right = points[position];
  return { position, x: left && right ? (left.x + right.x) / 2 : left ? left.x + spacing / 2 : right ? right.x - spacing / 2 : center.x, y: center.y };
}

/** 每段曲线、准星弧线和刻度都显式声明起点，避免连接上一子路径或原点。 */
export function drawTargetAim(g: import('pixi.js').Graphics, start: Point, end: Point, clock: number, locked: boolean, friendly: boolean): void {
  const tint = locked ? friendly ? 0x50efad : 0xff4d6d : 0x56c2ff, light = locked ? (friendly ? 0xd6fcff : 0xffb8c8) : 0xe4fcff;
  const curve = aimCurve(start, end), { c1, c2 } = curve;
  for (const [width, alpha] of [[24, .055], [12, .12], [4, .65]]) g.moveTo(start.x, start.y)
    .bezierCurveTo(c1.x, c1.y, c2.x, c2.y, end.x, end.y).stroke({ color: tint, width, alpha });
  for (let i = 0; i < AIM_SEGMENTS; i++) {
    const t = (i / AIM_SEGMENTS + clock / 2200) % 1;
    const p = sampleAim(curve, t), size = 4 + t * 8, c = Math.cos(p.angle), s = Math.sin(p.angle);
    const vertex = (x: number, y: number) => [p.x + x * c - y * s, p.y + x * s + y * c];
    g.poly([...vertex(size, 0), ...vertex(-size * .55, -size * .65), ...vertex(-size * .1, 0), ...vertex(-size * .55, size * .65)])
      .fill({ color: t > .75 ? light : tint, alpha: .4 + t * .6 });
  }
  const angle = sampleAim(curve, 1).angle, c = Math.cos(angle), s = Math.sin(angle);
  const tip = (x: number, y: number) => [end.x + x * c - y * s, end.y + x * s + y * c];
  g.poly([...tip(8, 0), ...tip(-24, -15), ...tip(-17, 0), ...tip(-24, 15)]).fill(tint).stroke({ color: light, width: 1.5 });
  g.poly([...tip(8, 0), ...tip(-24, -15), ...tip(-17, 0)]).fill({ color: light, alpha: .7 });
  const radius = locked ? 17 + Math.sin(clock * .022) * 2 : 27;
  for (let i = 0; i < 4; i++) {
    const a = clock * .0018 + i * Math.PI / 2;
    g.moveTo(end.x + Math.cos(a) * radius, end.y + Math.sin(a) * radius)
      .arc(end.x, end.y, radius, a, a + .85).stroke({ color: light, width: locked ? 3 : 2, alpha: .9 });
    g.moveTo(end.x + Math.cos(a) * (radius + 7), end.y + Math.sin(a) * (radius + 7))
      .lineTo(end.x + Math.cos(a) * (radius - 3), end.y + Math.sin(a) * (radius - 3)).stroke({ color: tint, width: 2 });
  }
}

/** 指向牌停留在原手牌上方，瞄准指针独立移动。 */
export function dockedHandPosition(home: Point): Point { return { x: home.x, y: home.y - 28 }; }
