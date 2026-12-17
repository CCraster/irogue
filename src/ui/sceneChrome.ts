import { getDisplayMode, isIosDevice } from './settingsStore';
import { DEFAULT_VISUAL_THEME, VISUAL_THEMES, type VisualThemeId } from '../themeTokens';

export type SceneChromeKey = keyof typeof VISUAL_THEMES['titanium-bronze']['sceneColors'];

/** 默认视觉外观（金青双极）的七场景边缘与系统栏底色。 */
export const SCENE_COLORS = VISUAL_THEMES[DEFAULT_VISUAL_THEME].sceneColors;

export function getSceneColors(visualTheme: VisualThemeId = DEFAULT_VISUAL_THEME) {
  return (VISUAL_THEMES[visualTheme] ?? VISUAL_THEMES[DEFAULT_VISUAL_THEME]).sceneColors;
}

/** 系统栏、页面根底色、视觉外观属性、独立全屏类和场景边缘使用同一个来源。 */
export function syncSceneChrome(scene: SceneChromeKey, visualTheme: VisualThemeId = DEFAULT_VISUAL_THEME): void {
  const color = getSceneColors(visualTheme)[scene];
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
  meta.content = color;
  if (document.documentElement.dataset) document.documentElement.dataset.visualTheme = visualTheme;
  document.documentElement.style.backgroundColor = color;
  document.documentElement.style.setProperty?.('--scene-edge', color);
  document.body.style.backgroundColor = color;
  if (typeof window !== 'undefined') {
    document.documentElement.classList?.toggle('ios-standalone', getDisplayMode() === 'standalone' && isIosDevice());
  }
}
