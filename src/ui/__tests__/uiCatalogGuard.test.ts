/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import catalog from '../../../qa/ui-catalog.json';
import uiCatalogRunnerSource from '../../../qa/ui-catalog.mjs?raw';

/** 仅作为子原子控件嵌入页面/弹窗的 UI 文件，不作为独立整页场景登记。 */
const PRIMITIVE_UI_FILES = new Set([
  'anchoredHint.tsx',
  'CardRulesText.tsx',
  'ErrorBoundary.tsx',
  'FullscreenButton.tsx',
  'GameCard.tsx',
  'Icons.tsx',
  'lazyModal.tsx',
  'MicroButton.tsx',
  'Modal.tsx',
  'Scene.tsx',
]);

const uiModules = import.meta.glob<string>('../*.tsx', { eager: true, query: '?raw', import: 'default' });
const repoModules = new Set([
  ...Object.keys(import.meta.glob('../../**/*.{ts,tsx,css}', { query: '?raw' })).map(p =>
    p.startsWith('../../')
      ? p.replace('../../', 'apps/irogue/src/')
      : p.replace('../', 'apps/irogue/src/ui/'),
  ),
  ...Object.keys(import.meta.glob('../../../qa/*.{json,mjs}', { query: '?raw' })).map(p => p.replace('../../../', 'apps/irogue/')),
  'apps/irogue/index.html',
  'apps/irogue/public/404.html',
]);

describe('UI 回归基准画廊防漏守卫（ui-catalog.json）', () => {
  it('声明全部 6 个规范视口且场景 ID 唯一', () => {
    const vpIds = catalog.viewports.map(v => v.id);
    expect(vpIds).toEqual([
      'safari-390x664',
      'se-375x667',
      'pwa-390x844',
      'land-844x390',
      'land-667x375',
      'desktop-1280x800',
    ]);
    const sceneIds = catalog.scenes.map(s => s.id);
    expect(new Set(sceneIds).size).toBe(sceneIds.length);
    expect(sceneIds.length).toBeGreaterThanOrEqual(30);
  });

  it('每个场景登记的 components 与 triggers 路径均真实存在且视口合法', () => {
    const validVps = new Set(catalog.viewports.map(v => v.id));
    for (const trig of catalog.globalTriggers) {
      expect(repoModules.has(trig), `globalTrigger missing: ${trig}`).toBe(true);
    }
    for (const scene of catalog.scenes) {
      expect(scene.title.trim().length, scene.id).toBeGreaterThan(0);
      expect(scene.components.length, `${scene.id} components`).toBeGreaterThan(0);
      expect(scene.triggers.length, `${scene.id} triggers`).toBeGreaterThan(0);
      for (const p of [...scene.components, ...scene.triggers]) {
        expect(repoModules.has(p), `${scene.id} missing path ${p}`).toBe(true);
      }
      if (scene.viewports !== 'all') {
        expect(Array.isArray(scene.viewports) && scene.viewports.length > 0, `${scene.id} viewports`).toBe(true);
        for (const vp of scene.viewports) expect(validVps.has(vp), `${scene.id} unknown vp ${vp}`).toBe(true);
      }
    }
  });

  it('src/ui 下全部页面、弹窗与浮层组件均已纳入 ui-catalog.json（新增组件漏登记直接红灯）', () => {
    const covered = new Set<string>(catalog.scenes.flatMap(s => s.components));
    const missing: string[] = [];
    for (const key of Object.keys(uiModules).sort()) {
      const file = key.replace('../', '');
      if (PRIMITIVE_UI_FILES.has(file)) continue;
      const rel = `apps/irogue/src/ui/${file}`;
      if (!covered.has(rel)) missing.push(rel);
    }
    expect(missing, '发现未在 qa/ui-catalog.json 登记的 UI 组件').toEqual([]);
  });

  it('全仓包含 <Modal 挂载点的非原子组件均已被 ui-catalog.json 覆盖', () => {
    const covered = new Set<string>(catalog.scenes.flatMap(s => s.components));
    const missingModalHosts: string[] = [];
    for (const [key, src] of Object.entries(uiModules)) {
      const file = key.replace('../', '');
      if (PRIMITIVE_UI_FILES.has(file)) continue;
      if (src.includes('<Modal')) {
        const rel = `apps/irogue/src/ui/${file}`;
        if (!covered.has(rel)) missingModalHosts.push(rel);
      }
    }
    expect(missingModalHosts, '发现含 <Modal 但未在 qa/ui-catalog.json 登记的组件').toEqual([]);
  });

  it('ui-catalog.json 登记的每个场景均已在 qa/ui-catalog.mjs 中实现采集驱动（防止只登记不采集）', () => {
    const missingDrivers: string[] = [];
    for (const scene of catalog.scenes) {
      const hasDriver = uiCatalogRunnerSource.includes(`shoot('${scene.id}',`);
      expect(uiCatalogRunnerSource, scene.id).toContain(`'${scene.id}':`);
      if (!hasDriver) missingDrivers.push(scene.id);
    }
    expect(missingDrivers, '发现已在 ui-catalog.json 登记但缺少 qa/ui-catalog.mjs 采集驱动的场景').toEqual([]);
  });

  it('强制覆盖动态敌方结算态、常规开局手牌与非 Debug 新手引导/负载弹层，且启用全量浮层扫描与字形级截断检测', () => {
    const byId = new Map(catalog.scenes.map(s => [s.id, s]));
    expect(byId.get('battle-opening-hand')?.crossLayer).toBe('battle');
    expect(byId.get('battle-enemy-turn')?.crossLayer).toBe('battle');
    expect(byId.has('reward-onboarding')).toBe(true);
    expect(byId.has('battle-load-popover')).toBe(true);
    expect(uiCatalogRunnerSource).toContain('handRatio < minHandRatio');
    expect(uiCatalogRunnerSource).toContain('dom:battleStatus');
    expect(uiCatalogRunnerSource).toContain('dom:auto(');
    expect(uiCatalogRunnerSource).toContain('createTreeWalker(btn, NodeFilter.SHOW_TEXT)');
    expect(uiCatalogRunnerSource).toContain('房间新手引导条');
  });
});
