import { describe, expect, it } from 'vitest';
import { AIM_SEGMENTS, aimCurve, insertionSlot, sampleAim } from '../Aim';
describe('弧线箭头与插入位', () => {
  it('14段箭纹沿高拱曲线切线前进，端点精确落在目标', () => {
    const start = { x: 200, y: 650 }, end = { x: 310, y: 280 }, curve = aimCurve(start, end);
    expect(AIM_SEGMENTS).toBe(14); expect(sampleAim(curve, 0)).toMatchObject(start); expect(sampleAim(curve, 1)).toMatchObject(end);
    expect(sampleAim(curve, .5).y).toBeLessThan((start.y + end.y) / 2 - 60);
    for (let i = 0; i < 14; i++) {
      const t = i / 14, p = sampleAim(curve, t), next = sampleAim(curve, t + .0001);
      expect(p.angle).toBeCloseTo(Math.atan2(next.y - p.y, next.x - p.x), 2);
    }
  });
  it('空场、两牌之间和首尾空位投影与插入序号一致', () => {
    const center = { x: 195, y: 400 }, points = [{ x: 110, y: 400 }, { x: 210, y: 400 }];
    expect(insertionSlot([], 20, center, 100)).toEqual({ ...center, position: 0 });
    expect(insertionSlot(points, 160, center, 100)).toEqual({ x: 160, y: 400, position: 1 });
    expect(insertionSlot(points, 50, center, 100)).toEqual({ x: 60, y: 400, position: 0 });
    expect(insertionSlot(points, 300, center, 100)).toEqual({ x: 260, y: 400, position: 2 });
  });
});

describe('瞄准绘图路径', () => {
  it.each([0, 250, 1200, 4000])('旋转到 %ims 时所有弧线和线段均有独立起点，图形不延伸至原点', async clock => {
    const { Graphics } = await import('pixi.js');
    const { vi } = await import('vitest');
    const { drawTargetAim } = await import('../Aim');
    for (const locked of [false, true]) {
      const g = new Graphics(), moves = vi.spyOn(g, 'moveTo'), arcs = vi.spyOn(g, 'arc'), lines = vi.spyOn(g, 'lineTo'), curves = vi.spyOn(g, 'bezierCurveTo');
      drawTargetAim(g, { x: 240, y: 650 }, { x: 310, y: 280 }, clock, locked, false);
      expect(arcs).toHaveBeenCalledTimes(4); expect(curves).toHaveBeenCalledTimes(3);
      for (const [i, [x,y,r,a]] of arcs.mock.calls.entries()) {
        const previous = moves.mock.invocationCallOrder.filter(order => order < arcs.mock.invocationCallOrder[i]).length - 1;
        expect(moves.mock.calls[previous][0]).toBeCloseTo(x + Math.cos(a) * r);
        expect(moves.mock.calls[previous][1]).toBeCloseTo(y + Math.sin(a) * r);
      }
      for (const order of [...lines.mock.invocationCallOrder, ...curves.mock.invocationCallOrder]) expect(moves.mock.invocationCallOrder).toContain(order - 1);
      const bounds = g.getLocalBounds(); expect(bounds.x).toBeGreaterThan(150); expect(bounds.y).toBeGreaterThan(150);
      g.destroy(); vi.restoreAllMocks();
    }
  });
});
