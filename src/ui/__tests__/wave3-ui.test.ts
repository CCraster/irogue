import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { SettingsModal } from '../SettingsModal';
import { DEFAULT_SETTINGS } from '../settingsStore';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';

const sources = import.meta.glob<string>(['../../styles.css', '../../App.tsx', '../HoverCardOverlay.tsx'], { eager: true, query: '?raw', import: 'default' });
const css = sources['../../styles.css'];
const rules = (selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter(m => m[1].replace(/\/\*[\s\S]*?\*\//g, '').split(',').some(s => s.trim() === selector))
  .map(m => m[2].replace(/\s+/g, '')).join(';');
afterEach(() => vi.unstubAllGlobals());

it('WebKit 换牌双面保持独立深度，选中和取消均按侧面时机切换可见性', () => {
  expect(rules('.mulligan-choice')).toContain('transform-style:flat');
  expect(rules('.mulligan-stage')).toContain('-webkit-perspective:1100px');
  expect(rules('.mulligan-flipper')).toContain('-webkit-transform-style:preserve-3d');
  for (const [face, rotation, z] of [['front', 0, 2], ['back', 180, 1]] as const) {
    expect(rules(`.mulligan-face-${face}`)).toContain(`rotateY(${rotation}deg)translateZ(2px)`);
    expect(rules(`.mulligan-face-${face}`)).toContain(`z-index:${z}`);
  }
  expect(rules('.mulligan-face-front')).toContain('backface-visibility:hidden');
  expect(rules('.mulligan-face-back')).toContain('backface-visibility:hidden');
});

it('地图与战斗的手机覆盖规则完整保留四边安全区', () => {
  const bars = rules('.run-bar');
  expect(bars).toContain('padding:max(8px,var(--safe-top-resolved))max(8px,var(--safe-right-resolved))8pxmax(8px,var(--safe-left-resolved))');
  expect(bars).not.toMatch(/(?:^|;)padding:8px;/);
  for (const side of ['left', 'right']) expect(rules('.hud-bar')).toContain(`padding-${side}:max(4px,var(--safe-${side}-resolved))`);
  for (const side of ['bottom', 'right']) expect(rules('.version-tag')).toContain(`${side}:max(10px,var(--safe-${side}-resolved))`);
});

it('系统震动不可用时仍展示完整降级说明、独立开关与音量标签', () => {
  vi.stubGlobal('navigator', { userAgent: 'iPhone', platform: 'iPhone' });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('document', { fullscreenElement: null });
  const noop = () => {};
  const html = renderToStaticMarkup(createElement(SettingsModal, { theme, muted: false, settings: { ...DEFAULT_SETTINGS }, storageSummary: { run: null, discovered: 0, hasBattleSnapshot: false, keys: [] }, onChange: noop, onClose: noop, onTheme: noop, onClearRun: noop, onResetLearning: noop, onFullscreen: noop }));
  expect(html).toContain('当前设备或浏览器不支持系统震动，已自动禁用。保留视觉微震与低频打击反馈。');
  for (const name of ['音效', '氛围音乐', '角色语音']) expect(html).toContain(`aria-label="${name}开关" aria-checked="false" disabled=""`);
  expect(html).toContain('aria-label="屏幕震动" aria-checked="true" aria-disabled="false"');
  expect(html).toContain('aria-label="震动反馈" aria-checked="false" disabled="" aria-disabled="true"');
  expect(html).not.toContain('>试震<');
  for (const declaration of ['min-width:0', 'flex:1', 'white-space:normal']) expect(rules('.setting-label')).toContain(declaration);
  for (const declaration of ['white-space:normal', 'overflow-wrap:anywhere', 'line-height:1.45']) expect(rules('.setting-label small')).toContain(declaration);
  for (const declaration of ['min-width:0', 'gap:12px']) expect(rules('.setting-line')).toContain(declaration);
  expect(rules('.settings-group')).toContain('overflow:visible');
  expect(rules('.settings-body')).toContain('grid-auto-rows:max-content');
  expect(rules('.audio-row .setting-label')).toContain('min-width:76px');
  expect(rules('.audio-row .setting-label')).toContain('white-space:nowrap');
  expect(rules('.segmented')).toContain('max-width:100%');
});

it('新版 iOS 设置页保持诚实降级不显示试震按钮；顶栏无硬底边且轻预览无闪烁切换', () => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', platform: 'iPhone', maxTouchPoints: 5 });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('document', { fullscreenElement: null, createElement: () => ({}) });
  const noop = () => {};
  const html = renderToStaticMarkup(createElement(SettingsModal, { theme, muted: false, settings: { ...DEFAULT_SETTINGS }, storageSummary: { run: null, discovered: 0, hasBattleSnapshot: false, keys: [] }, onChange: noop, onClose: noop, onTheme: noop, onClearRun: noop, onResetLearning: noop, onFullscreen: noop }));
  expect(html).toContain('当前设备或浏览器不支持系统震动，已自动禁用。保留视觉微震与低频打击反馈。');
  expect(html).toContain('aria-label="震动反馈" aria-checked="false" disabled="" aria-disabled="true"');
  expect(html).not.toContain('>试震<');
  for (const bar of ['.hud-bar', '.run-bar']) {
    const decl = rules(bar);
    expect(decl).toContain('var(--scene-edge');
    expect(decl).toContain('transparent100%');
    expect(decl).toContain('border-bottom:none');
    expect(decl).toContain('box-shadow:none');
  }
  expect(rules('.hover-preview.scrubbing')).not.toContain('animation:none');
  expect(rules('.hover-preview.aiming .preview-inspect')).toContain('pointer-events:auto');
});

it('首页背景保持稳态并分层承载骑士立绘，竖屏略偏右完整展示且底部柔和羽化', () => {
  const image = rules('.scene-home .scene-image');
  expect(image).not.toContain('height:70%');
  for (const declaration of ['height:100%', 'width:100%', 'object-fit:cover', 'object-position:62%22%']) expect(image).toContain(declaration);
  expect(rules('.home .scene-image')).toContain('animation:none');
  expect(rules('.home-knight-motion')).toContain('animation:knight-breathe');
  expect(rules('.home-knight-stage')).toContain('left:55%');
  expect(rules('.scene-home .scene-shade')).toContain('transparent55%');
  expect(rules('.micro-hint')).toContain('white-space:normal');
  expect(rules('.micro-hint')).toContain('text-wrap:balance');
  expect(rules('.micro-hint-frame')).toContain('overflow:visible');
  expect(rules('.micro-hint-frame')).toContain('pointer-events:none');
  expect(rules('.micro-hint-tail')).toBe('');
  expect(rules('.micro-hint-copy')).toContain('text-wrap:balance');
  expect(rules('.micro-hint')).toContain('max-width:min(320px,100%,var(--hint-column,100%))');
  expect(rules('.setup-footer')).toContain('padding:12px22px');
  expect(rules('.setup-footer .launch')).toContain('white-space:nowrap');
});

it('星图路径位于节点下方、手机线宽1.8且高亮动画上限0.85', () => {
  expect(rules('.map-routes')).toContain('z-index:0');
  expect(rules('.map-routes')).toContain('pointer-events:none');
  expect(rules('.map-node')).toContain('z-index:2');
  expect(rules('.map-routes .route')).toContain('stroke-width:1.8');
  expect(rules('.route')).toContain('opacity:.42');
  const animation = css.slice(css.indexOf('@keyframes route-pulse'), css.indexOf('@keyframes ', css.indexOf('@keyframes route-pulse') + 1));
  expect(animation).toContain('opacity: .85'); expect(animation).not.toMatch(/opacity:\s*1\b/);
});

it('弹窗尊重安全区父容器，紧凑菜单及详情允许纵向手势，掩膜均有WebKit前缀', () => {
  for (const selector of ['.modal-panel', '.modal-panel.wide']) {
    expect(rules(selector)).toContain('max-height:100%');
    expect(rules(selector)).not.toContain('max-height:calc(100dvh');
  }
  for (const selector of ['.compact-menu', '.hover-details', '.modal-panel > :last-child']) {
    expect(rules(selector)).toContain('touch-action:pan-y'); expect(rules(selector)).toContain('overflow-x:hidden');
  }
  for (const m of css.matchAll(/(?<!-webkit-)mask-image:\s*([^;]+);/g)) expect(css).toContain(`-webkit-mask-image: ${m[1]};`);
  for (const path of ['../../App.tsx', '../HoverCardOverlay.tsx']) expect(sources[path]).toContain("{ box: 'border-box' }");
});


it('紧凑横屏的图鉴标签和搜索框共用宽度，完整保留玩法图解触摸区', () => {
  expect(rules('.codex-modes')).toContain('width:var(--modes-width)');
  expect(rules('.codex-toolbar')).toContain('left:calc(112px+var(--modes-width))');
});
