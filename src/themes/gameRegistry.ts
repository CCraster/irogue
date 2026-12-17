import { loadMigrated } from '../storageMigration';
import { gameTheme } from './backend-cyber/gameTheme';
import { getThemeStorage } from './storage';
import type { ThemeStorage } from './storage';
import type { ThemePack } from './types';

export const DEFAULT_THEME_ID = 'backend-cyber';
export const THEME_STORAGE_KEY = 'irogue.theme.v2';
/** 新主题在此显式注册；注册不会修改引擎中的卡牌定义。 */
export const THEMES: Readonly<Record<string, ThemePack>> = {
  [gameTheme.id]: gameTheme,
};

function isRegistered(id: string): boolean {
  return Object.hasOwn(THEMES, id);
}

export function getThemePack(id: string = DEFAULT_THEME_ID): ThemePack {
  return THEMES[isRegistered(id) ? id : DEFAULT_THEME_ID];
}

export function loadThemeId(storage: ThemeStorage | undefined = getThemeStorage()): string {
  if (!storage) return DEFAULT_THEME_ID;
  try {
    return loadMigrated(storage, THEME_STORAGE_KEY, 'deck-rogue.theme.v1', value => typeof value === 'string' && isRegistered(value) ? value : undefined) ?? DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

/** false 表示选择未能持久化；调用方仍可在当前页面展示所选主题。 */
export function saveThemeId(id: string, storage: ThemeStorage | undefined = getThemeStorage()): boolean {
  if (!isRegistered(id)) throw new TypeError(`Unknown theme: ${id}`);
  if (!storage) return false;
  try {
    storage.setItem(THEME_STORAGE_KEY, JSON.stringify(id));
    return true;
  } catch {
    return false;
  }
}
