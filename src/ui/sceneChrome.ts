import { getDisplayMode, isIosDevice } from './settingsStore';
import { VISUAL_TOKENS } from '../themeTokens';

export type SceneChromeKey = keyof typeof VISUAL_TOKENS['sceneColors'];

/** 唯一视觉外观（金青双极）的七场景边缘与系统栏底色。 */
export const SCENE_COLORS = VISUAL_TOKENS.sceneColors;

export function getSceneColors() {
  return VISUAL_TOKENS.sceneColors;
}

/** 系统栏、页面根底色、独立全屏类和场景边缘使用同一个来源。 */
export function syncSceneChrome(scene: SceneChromeKey): void {
  const color = SCENE_COLORS[scene];
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
  meta.content = color;
  document.documentElement.style.backgroundColor = color;
  document.documentElement.style.setProperty?.('--scene-edge', color);
  document.body.style.backgroundColor = color;
  if (typeof window !== 'undefined') {
    document.documentElement.classList?.toggle('ios-standalone', getDisplayMode() === 'standalone' && isIosDevice());
  }
}
