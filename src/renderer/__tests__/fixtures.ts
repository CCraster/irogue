import { CanvasTextMetrics, Texture, TextureSource, type Renderer } from 'pixi.js';
import { vi } from 'vitest';
/** 用可预测的测量隔离 Node 缺少 Canvas 的边界，展示对象仍为真实 Pixi 对象。 */
export function mockTextMetrics(): void {
  vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation((text, style) => {
    const fontSize = Number(style.fontSize), raw = text.length * fontSize * .65;
    const width = style.wordWrap ? Math.min(style.wordWrapWidth, raw) : raw;
    const lines = style.wordWrap ? Math.max(1, Math.ceil(raw / style.wordWrapWidth)) : 1;
    return new CanvasTextMetrics(text, style, width, fontSize * lines, [text], [width], fontSize, width, { ascent: fontSize, descent: 0, fontSize });
  });
}
export const renderer = { generateTexture: () => new Texture({ source: new TextureSource({ width: 32, height: 32 }) }) as Texture } as unknown as Renderer;
