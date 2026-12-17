import { VOICE_DEFAULTS } from '../renderer/VoicePlayer';
import { loadMigrated } from '../storageMigration';
import { DEFAULT_VISUAL_THEME, type VisualThemeId } from '../themeTokens';
export interface GameSettings {
  tacticalAdvisorEnabled: boolean;
  voiceEnabled: boolean; voiceVolume: number;
  sfxEnabled: boolean; sfxVolume: number; bgmEnabled: boolean; bgmVolume: number;
  hapticsEnabled: boolean; screenShake: boolean; speedMultiplier: 1 | 1.5; quality: 'high' | 'eco';
  visualTheme: VisualThemeId;
  autoResume: boolean; alwaysShowBootSplash: boolean;
}
export const SETTINGS_KEY = 'irogue.settings.v3';
export const DEFAULT_SETTINGS: Readonly<GameSettings> = { ...VOICE_DEFAULTS, tacticalAdvisorEnabled: true, sfxEnabled: true, sfxVolume: .55, bgmEnabled: true, bgmVolume: .26, hapticsEnabled: true, screenShake: true, speedMultiplier: 1, quality: 'high', visualTheme: DEFAULT_VISUAL_THEME, autoResume: true, alwaysShowBootSplash: false };
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
/** 存储是外部边界，逐字段解析；损坏字段恢复默认，有限数值限制在合法音量范围。 */
export function parseSettings(value: unknown): GameSettings {
  const next = { ...DEFAULT_SETTINGS };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return next;
  const record = value as Record<string, unknown>;
  for (const key of ['tacticalAdvisorEnabled', 'sfxEnabled', 'bgmEnabled', 'voiceEnabled', 'hapticsEnabled', 'screenShake', 'autoResume', 'alwaysShowBootSplash'] as const) if (typeof record[key] === 'boolean') next[key] = record[key];
  for (const key of ['sfxVolume', 'bgmVolume', 'voiceVolume'] as const) { const v = record[key]; if (typeof v === 'number' && Number.isFinite(v)) next[key] = Math.max(0, Math.min(1, v)); }
  if (record.speedMultiplier === 1 || record.speedMultiplier === 1.5) next.speedMultiplier = record.speedMultiplier;
  if (record.quality === 'high' || record.quality === 'eco') next.quality = record.quality;
  if (record.visualTheme === 'titanium-bronze' || record.visualTheme === 'cyber-cyan') next.visualTheme = record.visualTheme;
  return next;
}
export function loadSettings(storage?: StoragePort): GameSettings { try { return loadMigrated(storage ?? localStorage, SETTINGS_KEY, 'deck-rogue.settings.v2', value => value && typeof value === 'object' && !Array.isArray(value) ? parseSettings(value) : undefined) ?? { ...DEFAULT_SETTINGS }; } catch { return { ...DEFAULT_SETTINGS }; } }
export function saveSettings(settings: GameSettings, storage?: StoragePort): boolean { try { (storage ?? localStorage).setItem(SETTINGS_KEY, JSON.stringify(parseSettings(settings))); return true; } catch { return false; } }
export type MobileBrowserKind = 'safari' | 'ios-chrome' | 'in-app' | 'android' | 'android-in-app' | 'other';
export function isIosDevice(): boolean { return /iPad|iPhone|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1; }
export function isMobileBrowser(): boolean {
  return typeof navigator !== 'undefined' && (isIosDevice() || /Android/i.test(navigator.userAgent));
}

/** 应用内置浏览器须先跳到对应系统浏览器，安卓与 iOS 使用不同的菜单。 */
export function detectMobileBrowserKind(): MobileBrowserKind {
  if (!isMobileBrowser()) return 'other';
  const ua = navigator.userAgent;
  const embedded = /MicroMessenger|Lark|Feishu|Weibo|QQ\/|DingTalk|FBAN|FBAV|Instagram|Line\/|; wv\)/i.test(ua);
  if (/Android/i.test(ua)) return embedded ? 'android-in-app' : 'android';
  if (embedded) return 'in-app';
  return /CriOS/i.test(ua) ? 'ios-chrome' : 'safari';
}
/** 独立窗口仍可能保留系统栏。全屏显示模式也可能来自用户刚刚发起的全屏请求。 */
export function getDisplayMode(): 'browser' | 'standalone' | 'fullscreen' {
  if (window.matchMedia?.('(display-mode: fullscreen)').matches) return 'fullscreen';
  if (window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone) return 'standalone';
  return 'browser';
}

type WebkitDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};
type WebkitRoot = HTMLElement & { webkitRequestFullscreen?: () => void };

function fullscreenElement() {
  return document.fullscreenElement ?? (document as WebkitDocument).webkitFullscreenElement;
}

function fullscreenRequest() {
  const root = document.documentElement as WebkitRoot;
  if (document.fullscreenEnabled === false) return;
  if (root?.requestFullscreen) return () => root.requestFullscreen({ navigationUI: 'hide' });
  if (root?.webkitRequestFullscreen && (document as WebkitDocument).webkitFullscreenEnabled !== false) {
    return root.webkitRequestFullscreen.bind(root);
  }
}

/** 只有页面自己请求的全屏才能通过 exitFullscreen 退出，优先于媒体查询判断。 */
export function getFullscreenControl(): 'enter' | 'exit' | 'guide' | 'standalone' | 'fullscreen' {
  if (fullscreenElement()) return 'exit';
  const mode = getDisplayMode();
  if (mode === 'fullscreen') return 'fullscreen';
  if (mode === 'standalone' && isIosDevice()) return 'standalone';
  if (fullscreenRequest()) return 'enter';
  return mode === 'standalone' ? 'standalone' : 'guide';
}

type LockableOrientation = ScreenOrientation & { lock?: (direction: OrientationType) => Promise<void> };

/** 部分安卓浏览器会在进入全屏时自动转向。只校正入场期间的转向，正常设备仍按系统设置旋转。 */
function restoreEntryOrientation(orientation: LockableOrientation, before: OrientationType) {
  const lock = orientation.lock?.bind(orientation);
  if (!lock || typeof orientation.unlock !== 'function') return;
  let requested = false;
  const stopWatching = () => {
    clearTimeout(timer);
    orientation.removeEventListener('change', correct);
    if (!requested) removeExitListeners();
  };
  const removeExitListeners = () => {
    document.removeEventListener('fullscreenchange', onExit);
    document.removeEventListener('webkitfullscreenchange', onExit);
  };
  const onExit = () => {
    if (fullscreenElement()) return;
    stopWatching();
    removeExitListeners();
    if (requested) orientation.unlock();
  };
  const correct = () => {
    if (!fullscreenElement() || orientation.type === before) return;
    requested = true;
    stopWatching();
    void lock(before).catch(error => {
      removeExitListeners();
      if (fullscreenElement()) console.warn('[iRogue fullscreen] 无法恢复进入前的屏幕方向', error);
    });
  };
  // 全屏 Promise 和系统旋转事件的先后顺序取决于浏览器。
  const timer = setTimeout(stopWatching, 750);
  document.addEventListener('fullscreenchange', onExit);
  document.addEventListener('webkitfullscreenchange', onExit);
  orientation.addEventListener('change', correct);
  correct();
}

export async function toggleFullscreen(action: 'enter' | 'exit'): Promise<void> {
  if (action === 'exit') {
    if (document.exitFullscreen) return document.exitFullscreen();
    return (document as WebkitDocument).webkitExitFullscreen?.();
  }
  const request = fullscreenRequest();
  if (!request) throw new Error('浏览器未开放全屏接口');
  const orientation = /Android/i.test(navigator.userAgent) ? screen.orientation : undefined;
  const before = orientation?.type;
  await request();
  if (orientation && before) restoreEntryOrientation(orientation, before);
}
