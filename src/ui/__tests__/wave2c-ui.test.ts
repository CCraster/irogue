import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BootSplash, BOOT_CARD_ARTS, bootAssets } from '../BootSplash';
import { getSceneColors, SCENE_COLORS, syncSceneChrome } from '../sceneChrome';
import { GameCard } from '../GameCard';
import { Modal } from '../Modal';
import { HoverCardOverlay } from '../HoverCardOverlay';
import { DeckViewerModal } from '../DeckViewerModal';
import { DEFAULT_SETTINGS } from '../settingsStore';
import { DEFAULT_AUDIO_SETTINGS } from '../../renderer/Sound';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
const sources = import.meta.glob<string>(['../../styles.css', '../BootSplash.tsx'], { eager: true, query: '?raw', import: 'default' });
const css = sources['../../styles.css'];
afterEach(() => vi.unstubAllGlobals());

describe('scene chrome and boot presentation', () => {
  it.each(Object.keys(SCENE_COLORS) as (keyof typeof SCENE_COLORS)[])('syncs %s system chrome and both page roots', scene => {
    const meta = { content: '' }, doc = { querySelector: () => meta, documentElement: { style: { backgroundColor: '', setProperty: vi.fn() } }, body: { style: { backgroundColor: '' } } };
    vi.stubGlobal('document', doc); syncSceneChrome(scene);
    expect(doc.documentElement.style.setProperty).toHaveBeenCalledWith('--scene-edge', SCENE_COLORS[scene]);
    expect(meta.content).toBe(SCENE_COLORS[scene]); expect(doc.documentElement.style.backgroundColor).toBe(meta.content); expect(doc.body.style.backgroundColor).toBe(meta.content);
  });
  it('creates the theme meta when absent and switches both visual themes cleanly', () => {
    const appendChild = vi.fn(), meta = { name: '', content: '' };
    const dataset: Record<string, string> = {};
    vi.stubGlobal('document', { querySelector: () => null, createElement: () => meta, head: { appendChild }, documentElement: { dataset, style: {} }, body: { style: {} } });
    syncSceneChrome('boot'); expect(meta).toEqual({ name:'theme-color', content:'#070a13' }); expect(dataset.visualTheme).toBe('titanium-bronze'); expect(appendChild).toHaveBeenCalledWith(meta);
    syncSceneChrome('boot', 'cyber-cyan'); expect(meta.content).toBe('#050914'); expect(dataset.visualTheme).toBe('cyber-cyan');
  });
  it('双视觉外观七个场景各自使用统一边缘色', () => {
    expect(SCENE_COLORS).toEqual({
      boot: '#070a13', home: '#070a13', map: '#080b14', battle: '#070a13',
      event: '#080b14', camp: '#0b0e16', reward: '#080b14',
    });
    expect(getSceneColors('cyber-cyan')).toEqual({
      boot: '#050914', home: '#050a16', map: '#060c1a', battle: '#070b14',
      event: '#060b18', camp: '#0a1019', reward: '#060c19',
    });
  });
  it('开场按扇形顺序预热三张实卡，展示一条技术提示并自动进入', () => {
    const html = renderToStaticMarkup(createElement(BootSplash, { theme, onComplete: () => {} }));
    expect(html).toContain('boot-fan');
    expect(html.match(/class="boot-card"/g)).toHaveLength(3);
    expect(html.match(/class="boot-caption">[^<]+</g)).toHaveLength(1);
    const ids = ['spell_instant_rollback_2', 'unit_tank_6_4_8', 'spell_flamegraph_probe_2'];
    expect(BOOT_CARD_ARTS).toEqual(ids.map(id => theme.cards[id].artPath));
    for (const src of BOOT_CARD_ARTS) { expect(html).toContain(src); expect(bootAssets(theme)).toContain(src); }
    expect(sources['../BootSplash.tsx']).not.toMatch(/sharedSound\.isRunning|轻触进入机房|boot-enter/);
    expect(css).not.toMatch(/boot-art-cycle|boot-enter/);
  });
  it('临时零费显示翡翠水晶，同时保留攻击与生命', () => {
    const props = { theme, defId: 'unit_tank_6_4_8' };
    const full = renderToStaticMarkup(createElement(GameCard, props));
    const zero = renderToStaticMarkup(createElement(GameCard, { ...props, cost: 0 }));
    expect(full).toContain('rarity-legendary');
    expect(full).not.toContain('discounted');
    expect(zero).toContain('cost-gem discounted');
    expect(zero).toContain('cost-facets');
    expect(zero).toContain('<span>0</span>');
    expect(zero).toContain('card-attack');
    expect(zero).toContain('card-health');
  });
  it('shares calibrated first-run volume across settings and audio engine', () => {
    expect(DEFAULT_SETTINGS.sfxVolume).toBe(.55); expect(DEFAULT_SETTINGS.bgmVolume).toBe(.26);
    expect(DEFAULT_SETTINGS.sfxVolume).toBe(DEFAULT_AUDIO_SETTINGS.sfxVolume); expect(DEFAULT_SETTINGS.bgmVolume).toBe(DEFAULT_AUDIO_SETTINGS.bgmVolume);
  });
});

describe('readable styles and safe dialog budgets', () => {
  it('keeps every rule multiline, removes the truncated HUD, and centralizes safe-area sizing', () => {
    expect(Math.max(...css.split('\n').map(line => line.length))).toBeLessThan(300);
    expect(css).not.toMatch(/\.hud-bar\s*\{[^}]*max-height:\s*52px/s);
    expect(css).not.toMatch(/min\(env\(safe-area-inset-top\),\s*15px\)/);
    for (const side of ['top','bottom','left','right']) expect(css).toContain(`--safe-${side}-resolved: max(env(safe-area-inset-${side}, 0px), var(--safe-${side}, 0px))`);
    expect(css).toContain('padding-top: max(8px, var(--safe-top-resolved))'); expect(css).toContain('min-height: calc(46px + var(--safe-top-resolved))');
    const layerRules = [...css.matchAll(/(?:^|\n)\.modal-layer\s*\{([^}]*)\}/g)].map(m=>m[1]);
    expect(layerRules.join('')).not.toMatch(/padding:\s*0/);
    expect(layerRules).toHaveLength(1);
    for (const side of ['top', 'bottom']) expect(layerRules[0]).toContain(`calc(var(--safe-${side}-resolved) + 18px)`);
    for (const side of ['left', 'right']) expect(layerRules[0]).toContain(`max(18px, var(--safe-${side}-resolved))`);
  });
  it('确认、常规、重内容弹窗使用互斥的尺寸类', () => {
    const render = (compact: boolean, wide: boolean) => renderToStaticMarkup(createElement(Modal, {
      title: '系统设置', onClose: () => {}, children: '内容', compact, wide,
    }));
    expect(render(true, false)).toContain('modal-panel compact');
    expect(render(false, true)).toContain('modal-panel wide');
    expect(render(false, false)).not.toMatch(/modal-panel (compact|wide)/);
  });
});

it.each([[390,844],[844,390],[667,375],[1280,800]])('keeps explicit preview action and full rules within %sx%s height budget', (width,height) => {
  vi.stubGlobal('window', { innerWidth:width, innerHeight:height });
  const html = renderToStaticMarkup(createElement(HoverCardOverlay, { theme, preview: { kind:'card',source:'hand', defId:'spell_big_burst_6',upgraded:false,cost:6,x:width/2,y:height-140,unitWidth:70,pinned:true,safeTop:height>width?59:0,safeBottom:21 } }));
  expect(html).toContain('查看原理'); expect(html).toContain('preview-inspect'); expect(html).not.toContain('role="button"');
  const maxHeight = Number(html.match(/max-height:([\d.]+)px/)![1]);
  if (height<=520) { expect(html).toContain('compact-preview'); expect(maxHeight).toBeGreaterThan(250); }
  expect(maxHeight).toBeLessThan(height);
});

it('sorts remaining deck independently of draw order and labels discard history', () => {
  const cards = [{ uid:'b',defId:'spell_big_burst_6' },{ uid:'a',defId:'spell_dmg_1_2' }];
  const render = (discard=false, reversed=false) => renderToStaticMarkup(createElement(DeckViewerModal, { theme,cards:reversed?[...cards].reverse():cards,remaining:true,discard,onInspect:()=>{},onClose:()=>{} }));
  expect(render()).toBe(render(false,true)); expect(render(true)).toContain('弃牌堆 / 本场已用牌'); expect(render(true)).not.toContain('抽取顺序隐藏');
});

it('renders lightweight boss skill & intent preview overlay with explicit archive inspect action', () => {
  vi.stubGlobal('window', { innerWidth: 390, innerHeight: 844 });
  const html = renderToStaticMarkup(createElement(HoverCardOverlay, {
    theme,
    enemyIntent: { kind: 'aoe', label: '全场冲击', detail: '下回合预计施放群体伤害或压制技能', danger: 'high' },
    preview: { kind: 'boss_skill', source: 'power', encounterId: 'enc_1_script', cooldownLeft: 1, phaseTwo: false, x: 300, y: 120, unitWidth: 54, pinned: true, safeTop: 59, safeBottom: 34 },
  }));
  expect(html).toContain('boss-skill-preview');
  expect(html).toContain(theme.encounters.enc_1_script.heroPowerName);
  expect(html).toContain('冷却 1 回合');
  expect(html).toContain('下回合威胁 · 全场冲击');
  expect(html).toContain('查看档案与原理');
});

it('renders lightweight player hero skill preview overlay with cast & inspect actions, hero archive, and target-cast hand button', () => {
  vi.stubGlobal('window', { innerWidth: 390, innerHeight: 844 });
  const html = renderToStaticMarkup(createElement(HoverCardOverlay, {
    theme,
    preview: { kind: 'player_skill', source: 'power', classId: 'concurrency', cost: 2, usable: false, reason: '算力不足（需 2 算力）', x: 180, y: 610, unitWidth: 54, pinned: true, safeTop: 59, safeBottom: 34 },
  }));
  expect(html).toContain('player-skill-preview');
  expect(html).toContain(theme.heroClasses.concurrency.name);
  expect(html).toContain(theme.heroClasses.concurrency.heroPowerName);
  expect(html).toContain(theme.heroClasses.concurrency.heroPowerDesc);
  expect(html).toContain('算力不足（需 2 算力）');
  expect(html).toContain('施放 · 2 算力');
  expect(html).toContain('width:284px');
  expect(html).toContain('disabled=""');
  expect(html).toContain('查看原理');
  const heroArchiveHtml = renderToStaticMarkup(createElement(HoverCardOverlay, {
    theme,
    preview: { kind: 'player_skill', source: 'hero', classId: 'concurrency', cost: 2, usable: true, x: 130, y: 560, unitWidth: 68, pinned: true },
  }));
  expect(heroArchiveHtml).toContain('查看档案与原理');
  const targetHandHtml = renderToStaticMarkup(createElement(HoverCardOverlay, {
    theme,
    preview: { kind: 'card', source: 'hand', cardUid: 'bolt', canTargetCast: true, defId: 'spell_dmg_1_2', upgraded: false, cost: 1, x: 196, y: 626, unitWidth: 64, pinned: true },
  }));
  expect(targetHandHtml).toContain('选目标施放');
  expect(targetHandHtml).toContain('width:236px');
  expect(targetHandHtml).toContain('查看原理');
  const aimingHtml = renderToStaticMarkup(createElement(HoverCardOverlay, {
    theme,
    preview: { kind: 'card', source: 'hand', defId: 'spell_dmg_1_2', upgraded: false, cost: 1, x: 196, y: 626, unitWidth: 64, pinned: true, aiming: true },
  }));
  expect(aimingHtml).toContain('aiming');
  expect(aimingHtml).toContain('查看原理');
  expect(aimingHtml).toContain('preview-inspect');
  expect(aimingHtml).not.toContain('preview-guide');
  expect(aimingHtml).toContain('aim-dock');
  expect(aimingHtml).not.toContain('preview-card-content');
});
