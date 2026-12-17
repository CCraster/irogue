/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { tauntShieldMetrics } from '../CardSprite';

const sources = import.meta.glob<string>('../**/*.ts', { eager: true, query: '?raw', import: 'default' });
describe('渲染器图形资源契约', () => {
  it('所有源码与测试使用矢量图形和文案，禁止原生图形符号及Emoji', () => {
    const forbidden = /[\u2190-\u21ff\u25a0-\u27bf]|\p{Extended_Pictographic}/u;
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    for (const [path, source] of Object.entries(sources)) expect(source, path).not.toMatch(forbidden);
  });

  it('嘲讽纹章浮雕盾框按卡高自适应比例，兼具优雅盾肩与紧凑底弧不越界', () => {
    for (const [w, h] of [[62, 78], [74, 92], [94, 118]] as const) {
      const m = tauntShieldMetrics(w, h, 0);
      expect(m.halfW - w / 2).toBeLessThanOrEqual(8);
      expect(-h / 2 - m.topPeakY).toBeGreaterThanOrEqual(7);
      expect(-h / 2 - m.topPeakY).toBeLessThanOrEqual(11.5);
      expect(m.topPeakY).toBeLessThan(m.topShoulderY);
      expect(m.botKeelY - h / 2).toBeGreaterThanOrEqual(9);
      expect(m.botKeelY - h / 2).toBeLessThanOrEqual(14);
    }
  });
});
