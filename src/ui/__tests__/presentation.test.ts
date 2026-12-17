import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HoverCardOverlay } from '../HoverCardOverlay';
import { SettingsModal } from '../SettingsModal';
import { DEFAULT_SETTINGS } from '../settingsStore';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import type { AnchoredCardPreview } from '../../renderer/BoardApp';
afterEach(() => vi.unstubAllGlobals());
const preview: AnchoredCardPreview = { kind: 'card', defId: 'spell_draw_2', upgraded: false, cost: 2, source: 'hand', unitWidth: 116, x: 600, y: 450 };
describe('预览定位与设置呈现契约', () => {
  it('手牌预览居中于顶部锚点，左右边缘防裁切，操作栏保持完整', () => {
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800 });
    const render = (x: number) => renderToStaticMarkup(createElement(HoverCardOverlay, { preview: { ...preview, x }, theme }));
    expect(render(600)).toContain('left:476px;top:58px');
    expect(render(40)).toContain('left:16px'); expect(render(40)).not.toContain('--pointer-x');
    expect(render(1250)).toContain('left:1016px');
  });
  it('随从预览紧贴空间更宽的一侧，按随从宽度避让', () => {
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800 });
    const render = (x: number) => renderToStaticMarkup(createElement(HoverCardOverlay, { preview: { ...preview, source: 'unit', x }, theme }));
    expect(render(300)).toContain('left:374px'); expect(render(900)).toContain('left:578px');
  });
  it('设置使用五组卡片、八个语义开关和透明盾徽，单主题隐藏主题分组', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    vi.stubGlobal('navigator', { userAgent: 'Desktop', platform: 'MacIntel', maxTouchPoints: 0 });
    vi.stubGlobal('document', { documentElement: { requestFullscreen: () => {} } });
    const noop = () => {};
    const html = renderToStaticMarkup(createElement(SettingsModal, { theme, muted: false, settings: DEFAULT_SETTINGS, onChange: noop, onClose: noop, onTheme: noop, onClearRun: noop, onResetLearning: noop, onFullscreen: noop }));
    expect(html.match(/class="settings-group"/g)).toHaveLength(5);
    expect(html.match(/role="switch" aria-label=/g)).toHaveLength(8);
    expect(html).toContain('aria-label="战术参谋" aria-checked="true"');
    expect(html).toContain('角色语音音量'); expect(html).toContain('试听');
    expect(html).toContain('/icon-192.png'); expect(html).toContain('brand-emblem-wrap'); expect(html).not.toContain('theme-picker');
    expect(html).toContain('界面风格'); expect(html).toContain('金青双极'); expect(html).toContain('电光赛博');
    expect(html).toContain('音效音量'); expect(html).toContain('氛围音乐音量');
  });
});
