import { backendCyberTheme } from './backend-cyber';
import { DEFAULT_THEME_ID } from './gameRegistry';
import type { KnowledgeEntry, ThemePack } from './types';

export { DEFAULT_THEME_ID, THEME_STORAGE_KEY, loadThemeId, saveThemeId } from './gameRegistry';
/** 离线校验与图鉴共用完整的主题数据，首页只加载 gameRegistry。 */
export const THEMES: Readonly<Record<string, ThemePack<KnowledgeEntry>>> = {
  [backendCyberTheme.id]: backendCyberTheme,
};
export function getThemePack(id: string = DEFAULT_THEME_ID): ThemePack<KnowledgeEntry> {
  return THEMES[Object.hasOwn(THEMES, id) ? id : DEFAULT_THEME_ID];
}
