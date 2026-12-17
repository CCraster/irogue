import { Assets, Texture, TextureSource } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { loadTexture, preloadCardArts } from '../Textures';
import { ENEMY_CARD_IDS } from '../../engine/cards';
// 仅使用 Assets 的单 URL 重载，保留真实共享对象供模块读取。
const assets: { get: (url: string) => unknown; load: (url: string) => Promise<unknown> } = Assets;
afterEach(() => vi.restoreAllMocks());
describe('纹理异步边界', () => {
  it('缓存缺失时直接加载，跳过会打印警告的 get 调用', async () => {
    vi.spyOn(Assets.cache, 'has').mockReturnValue(false);
    const get = vi.spyOn(assets, 'get'), warn = vi.spyOn(console, 'warn');
    vi.spyOn(assets, 'load').mockResolvedValue(undefined);
    await loadTexture('/uncached.webp');
    expect(get).not.toHaveBeenCalled(); expect(warn).not.toHaveBeenCalled();
  });
  it('预热全部八张反派牌的独立 WebP 卡图', async () => {
    vi.spyOn(assets, 'get').mockReturnValue(undefined);
    const texture = new Texture({ source: new TextureSource({ width: 32, height: 32 }) });
    const load = vi.spyOn(assets, 'load').mockResolvedValue(texture);
    await preloadCardArts(ENEMY_CARD_IDS, theme);
    expect(load.mock.calls.map(([path]) => path).sort()).toEqual(ENEMY_CARD_IDS.map(id => `/assets/themes/backend-cyber/cards/${id}.webp`).sort());
    texture.destroy(true);
  });
  it('并发请求去重，Assets 缓存由全局持有', async () => {
    const texture = new Texture({ source: new TextureSource({ width: 32, height: 32 }) });
    vi.spyOn(assets, 'get').mockReturnValue(undefined); const load = vi.spyOn(assets, 'load').mockResolvedValue(texture);
    const [a, b] = await Promise.all([loadTexture('/art.webp'), loadTexture('/art.webp')]);
    expect(a).toBe(texture); expect(b).toBe(texture); expect(load).toHaveBeenCalledTimes(1);
    vi.spyOn(Assets.cache, 'has').mockReturnValue(true); vi.mocked(assets.get).mockReturnValue(texture); expect(await loadTexture('/art.webp')).toBe(texture); expect(load).toHaveBeenCalledTimes(1);
    texture.destroy(true);
  });
  it('加载失败返回 undefined，随后可重试，不产生未处理拒绝', async () => {
    vi.spyOn(assets, 'get').mockReturnValue(undefined); const load = vi.spyOn(assets, 'load').mockRejectedValue(new Error('offline')); vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadTexture('/missing.webp')).toBeUndefined(); expect(await loadTexture('/missing.webp')).toBeUndefined(); expect(load).toHaveBeenCalledTimes(2);
  });
  it('预热仅加载已知卡牌路径，最大同时解码 3 张', async () => {
    vi.spyOn(assets, 'get').mockReturnValue(undefined);
    const texture = new Texture({ source: new TextureSource({ width: 32, height: 32 }) }); let active = 0, peak = 0;
    const load = vi.spyOn(assets, 'load').mockImplementation(async () => { active++; peak = Math.max(active, peak); await Promise.resolve(); active--; return texture; });
    const ids = Object.keys(theme.cards).slice(0, 12);
    await preloadCardArts([...ids, ids[0], 'unknown'], theme);
    expect(load).toHaveBeenCalledTimes(new Set(ids.map(id => theme.cards[id].artPath)).size); expect(peak).toBeLessThanOrEqual(3); texture.destroy(true);
  });
});
