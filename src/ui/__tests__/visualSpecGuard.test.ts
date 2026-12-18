/// <reference types="vite/client" />
import { VISUAL_TOKENS as tokens } from '../../themeTokens';
import { expect, it } from 'vitest';

// 原文导入会遍历新增文件；排除测试本身，避免示例字符触发玩家可见层守卫。
const sources = import.meta.glob<string>([
  '../**/*', '../../renderer/**/*', '../../themes/**/*', '../../App.tsx', '../../themeTokens.ts',
  '../../styles.css', '../../expedition.css', '../../../index.html', '../../../public/404.html', '!**/__tests__/**',
], { eager: true, query: '?raw', import: 'default' });
it('玩家界面与调试实验室统一使用自定义选择器和开关', () => {
  const components = import.meta.glob<string>('../../**/*.tsx', { eager: true, query: '?raw', import: 'default' });
  // 入口与调试面板都必须参与扫描，防止调整目录后空集合误通过。
  expect(Object.keys(components)).toEqual(expect.arrayContaining(['../../App.tsx', '../DebugPanel.tsx']));
  const native = /<\s*select\b|\btype\s*=\s*\{?\s*['"`]checkbox['"`]/i;
  expect(Object.entries(components).filter(([, source]) => native.test(source)).map(([file]) => file)).toEqual([]);
});

const forbidden = /[\p{Extended_Pictographic}\u2190-\u21FF\u25A0-\u27BF\u2B00-\u2BFF\u2039\u203A]/u;
it('玩家可见源码严格使用 SVG、CSS 几何或文字，禁止 Emoji 与系统图形符号', () => {
  const paths = Object.keys(sources);
  expect(paths.length).toBeGreaterThan(50);
  for (const path of ['../../styles.css', '../../expedition.css', '../../../public/404.html', '../Icons.tsx', '../../renderer/BoardApp.ts', '../../themes/types.ts']) expect(paths).toContain(path);
  expect(paths.every(path => !path.includes('__tests__'))).toBe(true);
  for (const [path, source] of Object.entries(sources)) expect(source.trim().length, path).toBeGreaterThan(0);
  expect(sources['../../styles.css']).toContain('.app-shell');
  const violations = Object.entries(sources).flatMap(([path, source]) => source.split('\n').flatMap((line, i) =>
    forbidden.test(line) ? [`${path}:${i + 1}: ${line.match(forbidden)?.[0]}`] : []));
  expect(violations).toEqual([]);
});

it('单一视觉主题色板与共享 Token 一致，清除旧黄铜、宋体、扁平费用徽章与已下线主题残留', () => {
  const css = [sources['../../styles.css'], sources['../../expedition.css']].join('\n');
  for (const old of ['#b18b51', '#745631', '#80633e', '#c19b5d', '#b58a4e', '#9c8056', '#5c462a', '#665033', '#6e4f2c', '#967442']) {
    expect(css.toLowerCase()).not.toContain(old);
  }
  expect(css).not.toMatch(/Noto Serif SC|Songti SC|Georgia|(?:^|[\s,])serif\b/i);
  expect(css).toContain('Inter, "PingFang SC", "SF Pro Display", "Microsoft YaHei", system-ui, sans-serif');
  expect(css).toContain('font-variant-numeric: tabular-nums');
  expect(css).toContain('--panel: rgba(14, 20, 34, 0.94)');
  const palette = {
    space: tokens.bg, card: tokens.bgCard, border: tokens.border, cyan: tokens.accentCyan,
    ice: tokens.accentIce, violet: tokens.accentViolet, danger: tokens.danger, success: tokens.success,
    text: tokens.text, muted: tokens.textMuted, dim: tokens.textDim,
  };
  for (const [property, value] of Object.entries(palette)) expect(css).toContain(`--${property}: ${value};`);
  expect(css).toMatch(/\.rarity-legendary\s*\{[^}]*--rarity-gem: #e6cd8a/);
  expect(css).not.toContain('cyber-cyan');
  expect(css).not.toContain('data-visual-theme');
  for (const required of ['../../../index.html', '../../App.tsx', '../../themeTokens.ts']) {
    expect(sources[required], `静态守卫必须纳入入口文件: ${required}`).toBeTruthy();
  }
  for (const [path, source] of Object.entries(sources)) {
    expect(source, `残留已下线主题标识: ${path}`).not.toContain('cyber-cyan');
    expect(source, `残留已下线外观属性: ${path}`).not.toContain('data-visual-theme');
  }
  expect(css).toContain('--bronze: #dfb36c;');
  expect(css.match(/--octagon: polygon\(([^;]*)\);/)?.[1].split(',')).toHaveLength(8);
  expect(css).toMatch(/\.cost-facets\s*\{[^}]*conic-gradient/);
  expect(css).toMatch(/conic-gradient\(from var\(--ring-angle\),[^;]*#38f2e6[^;]*#56c2ff[^;]*#8b6eff[^;]*#38f2e6/);
  expect(css).toMatch(/conic-gradient\(from var\(--ring-angle\),[^;]*#dfb36c[^;]*#f5dfb2[^;]*#38f2e6[^;]*#dfb36c/);
});
