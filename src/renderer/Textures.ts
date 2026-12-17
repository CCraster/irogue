import { signalActivity } from './AssetPreloader';
import { Assets, Texture } from 'pixi.js';
import type { ThemePack } from '../themes/types';
const pending = new Map<string, Promise<Texture | undefined>>();
/** Assets 按 URL 共用纹理；加载失败保留矢量图，失败项可由下一次预热重试。 */
export function loadTexture(url: string): Promise<Texture | undefined> {
  const cached = Assets.cache.has(url) ? Assets.get<Texture>(url) : undefined; if (cached) return Promise.resolve(cached);
  const existing = pending.get(url); if (existing) return existing;
  signalActivity(url, true);
  const task = Assets.load<Texture>(url).catch((error: unknown) => {
    console.warn('[iRogue texture fallback]', url, error); return undefined;
  }).finally(() => pending.delete(url));
  pending.set(url, task); return task;
}
/** 限制同时解码数，避免首次进入战斗时 50 张图片一起占用主线程。 */
export async function preloadCardArts(defIds: readonly string[], theme: ThemePack): Promise<void> {
  const urls = [...new Set(defIds.map(id => theme.cards[id]?.artPath).filter((url): url is string => !!url))];
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(3, urls.length) }, async () => {
    while (cursor < urls.length) await loadTexture(urls[cursor++]);
  }));
}
