/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
const cssFiles = import.meta.glob<string>('../../styles.css', { eager: true, query: '?raw', import: 'default' });
const appFiles = import.meta.glob<string>('../../App.tsx', { eager: true, query: '?raw', import: 'default' });
const css = cssFiles['../../styles.css'], app = appFiles['../../App.tsx'];
const rules = (selector: string) => Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
  .filter(m => m[1].replace(/\/\*[\s\S]*?\*\//g, '').split(',').some(s => s.trim() === selector)).map(m => m[2]).join(';').replace(/\s+/g, '');

describe('PWA 与紧凑横屏的静态布局约束', () => {
  it('独立 PWA 全链路使用 100vh，渐隐位于背景，HUD 独立合成并保留安全区', () => {
    expect(css).not.toContain('-webkit-fill-available');
    const standalone = '@media (display-mode: standalone), (display-mode: fullscreen)';
    expect(css.indexOf(standalone)).toBeGreaterThan(css.indexOf('height: 100dvh'));
    expect(css.slice(css.indexOf(standalone))).toMatch(/html, body, #root, \.app-shell, \.modal-layer\s*\{\s*height: 100vh;/);
    for (const element of ['', ' body', ' #root', ' .app-shell', ' .modal-layer']) {
      expect(rules('html.ios-standalone' + element)).toContain('height:100vh');
    }
    expect(rules('.app-shell')).toContain('height:100dvh');
    expect(rules('.app-shell')).toContain('overflow:hidden');
    expect(rules('.app-shell::after')).toBe('');
    expect(rules('.scene')).toContain('z-index:-1');
    for (const selector of ['.scene::before', '.scene::after']) {
      expect(rules(selector)).toContain('pointer-events:none');
      expect(rules(selector)).toContain('var(--scene-edge');
    }
    expect(rules('html.ios-standalone .scene::before')).toContain('linear-gradient(180deg,');
    expect(rules('html.ios-standalone .scene::before')).toContain('--standalone-top-fade:clamp(72px,23dvh,180px)');
    expect(rules('html.ios-standalone .scene::before')).toContain('linear-gradient(0deg,');
    expect(rules('html.ios-standalone .safari-top-chrome-anchor::after')).toBe('');
    for (const selector of ['html.ios-standalone .room-screen::after', 'html.ios-standalone .reward-screen::after']) {
      expect(rules(selector)).toContain('position:fixed');
      expect(rules(selector)).toContain('pointer-events:none');
    }
    expect(rules('.home-header')).toContain('z-index:21');
    expect(rules('.room-toolbar')).toContain('z-index:21');
    const top = rules('html.ios-standalone .app-shell .safari-top-chrome-anchor');
    expect(top).toContain('background:var(--scene-edge)');
    expect(top).toContain('height:max(12px,var(--safe-top-resolved))');
    expect(rules('.hud-bar')).toContain('padding-top:max(8px,var(--safe-top-resolved))');
    expect(rules('.battle-hud')).toContain('position:absolute'); expect(rules('.battle-hud')).toContain('z-index:20');
    expect(rules('.loading-curtain')).toContain('z-index:26');
    expect(app).toContain('busy={boardReady && !transition && busy}');
    const heroView = import.meta.glob<string>('../../renderer/HeroView.ts', { eager: true, query: '?raw', import: 'default' })['../../renderer/HeroView.ts'];
    expect(heroView).toContain('const bx = -(this.compact ? 37 : 43)');
    const hud = rules('.hud-bar');
    expect(hud).toContain('translate3d(0,0,0)'); expect(hud).toContain('z-index:21');
    expect(hud).toContain('height:auto'); expect(hud).toContain('max-height:none');
    for (const side of ['top', 'bottom', 'left', 'right']) expect(css).toContain(`max(env(safe-area-inset-${side}, 0px), var(--safe-${side}, 0px))`);
    for (const event of ['resize', 'orientationchange']) expect(app).toContain(`window.addEventListener('${event}', sync)`);
    expect(app).toContain('boardRef.current?.setSafeInsets(safeInsetsRef.current)');
  });
  it('Debug 滚动区为焦点和高亮留出空间，允许主题覆盖默认选中色', () => {
    const scroll = rules('.debug-scroll');
    expect(scroll).toContain('padding:7px8px10px');
    expect(scroll).toContain('scroll-padding-block:7px');
    expect(rules('.debug-drawer :focus-visible')).toContain('outline-offset:1px');
    expect(rules('button[aria-pressed=true]')).not.toContain('!important');
  });
  it('战场性能浮窗整体拖动，适应内容宽度和安全区', () => {
    const style = rules('.debug-performance');
    for (const declaration of ['width:max-content', 'pointer-events:auto', 'touch-action:none', 'cursor:grab'])
      expect(style).toContain(declaration);
    expect(css).not.toContain('.performance-grip');
    const hud = import.meta.glob<string>('../DebugPerformance.tsx', { eager: true, query: '?raw', import: 'default' })['../DebugPerformance.tsx'];
    expect(hud).toContain('setPointerCapture(e.pointerId)');
    expect(hud).toContain("sessionStorage.setItem(key + '.position'");
    expect(hud).toContain("sessionStorage.getItem(key + '.position'");
    expect(hud).toContain('clamp(var(--inset-left)');
    expect(hud).toContain('clamp(var(--inset-top)');
    expect(app).toMatch(/e\.code === 'Space' && .*closest\('button,/);
    expect(css).not.toContain('.debug-performance[data-battle');
    expect(rules('.debug-performance')).toContain('var(--inset-left)');
  });
  it('紧凑横屏覆盖战斗胶囊、折叠菜单及全部非战斗主要页面', () => {
    const landscape = css.slice(css.indexOf('@media (max-height: 520px) and (orientation: landscape)'));
    expect(landscape).toMatch(/\.hud-bar\s*\{\s*display:\s*none/);
    for (const selector of ['.compact-capsule', '.compact-menu', '.home-copy', '.run-setup', '.map-scroll', '.mulligan-cards', '.camp-choices', '.event-intro', '.reward-screen', '.settings-body', '.codex-grid', '.inspect-body', '.deck-grid']) expect(landscape).toContain(selector);
    expect(rules('.modal-panel')).toContain('max-height:100%');
    expect(rules('.modal-panel > :last-child')).toContain('overflow-y:auto');
  });
  it.each([
    ['(max-width: 768px)', '80vw, 310px', '88vw, 356px', '74dvh', '90vw, 368px', '78dvh'],
    ['(min-width: 769px)', '44vw, 420px', '72vw, 640px', '78vh', '78vw, 840px', '80vh'],
    ['(max-height: 520px) and (orientation: landscape)', '68vw, 420px', '80vw, 580px', '84dvh', '84vw, 640px', '86dvh'],
  ])('按 %s 限制三种弹窗宽高', (condition, compact, regular, height, wide, wideHeight) => {
    const blocks = css.split('@media ').filter(block => block.startsWith(condition));
    const panels = blocks.flatMap(block => [...block.matchAll(/\.modal-panel(\.wide|\.compact)?\s*\{([^}]*)\}/g)]);
    expect(panels).toHaveLength(3);
    const panel = (size = '') => panels.find(m => (m[1] ?? '') === size)?.[2];
    expect(panel('.compact')).toContain(`width: min(${compact})`);
    expect(panel()).toContain(`width: min(${regular})`);
    expect(panel()).toContain(`max-height: min(${height}, 100%)`);
    expect(panel('.wide')).toContain(`width: min(${wide})`);
    expect(panel('.wide')).toContain(`max-height: min(${wideHeight}, 100%)`);
  });

  it('换牌使用独立透视双面翻转，弹窗边框保持四边连续掩膜', () => {
    expect(rules('.mulligan-choice')).not.toContain('preserve-3d');
    expect(rules('.mulligan-stage')).toContain('perspective:1100px');
    expect(rules('.mulligan-stage')).toContain('overflow:visible');
    expect(rules('.mulligan-stage')).not.toContain('preserve-3d');
    expect(rules('.mulligan-flipper')).toContain('transform-style:preserve-3d');
    expect(rules('.mulligan-flipper')).toContain('translateZ(48px)scale(0.9564)rotateY(0deg)');
    expect(rules('.mulligan-choice.replacing .mulligan-flipper')).toContain('translateZ(48px)scale(0.9564)rotateY(180deg)');
    for (const face of ['.mulligan-face-front', '.mulligan-face-back']) {
      expect(rules(face)).toContain('backface-visibility:hidden');
      expect(rules(face)).toContain('-webkit-backface-visibility:hidden');
    }
    expect(css).not.toContain('scaleX(.86)');
    expect(css).not.toContain('.mulligan-choice.replacing::after');
    expect(css).not.toContain('.modal-heading::before');
    expect(css).toContain('@property --ring-angle'); expect(css).toContain('mask-composite: exclude');
    expect(css).toContain('conic-gradient(from var(--ring-angle)');
  });
  it('图鉴顶部完整胶囊与双栏独立滚动，出征脚栏位于滚动主体外', () => {
    const codex = rules('.codex-panel');
    for (const declaration of ['display:flex', 'flex-direction:column', 'overflow:hidden']) expect(codex).toContain(declaration);
    expect(rules('.pillar-progress')).toContain('grid-template-columns:repeat(6,minmax(0,1fr))');
    expect(rules('.pillar-progress > button')).toContain('min-height:44px');
    expect(rules('.pillar-progress > button')).toContain('white-space:normal');
    for (const declaration of ['flex:1', 'min-height:0', 'overflow:hidden']) expect(rules('.codex-panel > .codex-grid')).toContain(declaration);
    for (const selector of ['.codex-panel .entry-list', '.codex-panel .codex-detail']) {
      expect(rules(selector)).toContain('height:100%'); expect(rules(selector)).toContain('overflow-y:auto');
    }
    const setupFiles = import.meta.glob<string>('../RunSetupModal.tsx', { eager: true, query: '?raw', import: 'default' });
    expect(setupFiles['../RunSetupModal.tsx']).toMatch(/<\/div><footer className="setup-footer">/);
    expect(rules('.setup-panel > .run-setup')).toContain('overflow:hidden');
    expect(rules('.setup-scroll')).toContain('overflow-y:auto');
    const footer = rules('.setup-footer');
    expect(footer).toContain('flex:none'); expect(footer).toContain('background:#0e1924'); expect(footer).not.toContain('sticky');
  });
  it('横屏菜单锚定左侧胶囊，触控提示覆盖粗指针与矮横屏，首页入场及时可见', () => {
    expect(rules('.compact-hud')).toContain('left:max(6px,var(--inset-left))');
    expect(rules('.compact-capsule')).toContain('flex-direction:column');
    expect(rules('.compact-capsule .compact-menu-button')).not.toContain('position:absolute');
    expect(rules('.compact-menu')).toContain('left:calc(100%+6px)'); expect(rules('.compact-menu')).not.toContain('right:');
    expect(css).toContain('@media (max-width: 768px), (pointer: coarse), (max-height: 520px) and (orientation: landscape)');
    expect(rules('.setting-label')).toContain('white-space:normal');
    expect(rules('.audio-row .setting-label')).toContain('white-space:nowrap');
    expect(rules('.home-copy h1')).toContain('rise-in.36s.08sboth');
    expect(rules('.home-actions > :nth-child(1)')).toContain('rise-in.36s.12sbackwards');
  });
});

it('真实滚动容器统一横向裁剪与滚动隔离，流式子块不形成嵌套滚轮陷阱', () => {
  expect(rules('*')).not.toContain('overscroll-behavior:none');
  for (const selector of ['.entry-list', '.codex-detail', '.settings-body', '.setup-scroll', '.inspect-body', '.reward-screen', '.room-screen', '.map-scroll', '.confused-grid']) {
    expect(rules(selector), selector).toContain('overflow-x:hidden');
    expect(rules(selector), selector).toContain('touch-action:pan-y');
    expect(rules(selector), selector).toContain('overscroll-behavior:contain');
    expect(rules(selector), selector).toContain('scrollbar-color:#5d7491#0b1322');
  }
  for (const flowChild of ['.knowledge-detail', '.deck-grid', '.knowledge-detail pre', '.inspect-body pre', '.diagnosis-result pre']) {
    expect(rules(flowChild), flowChild).not.toContain('overflow-x:hidden');
    expect(rules(flowChild), flowChild).not.toContain('overscroll-behavior:contain');
  }
  expect(rules('.modal-panel')).toContain('overflow:hidden');
  expect(rules('.modal-panel > :last-child')).toContain('overflow-x:hidden');
  expect(rules('.knowledge-detail code')).toContain('white-space:pre-wrap');
  expect(rules('.knowledge-detail code')).toContain('overflow-wrap:anywhere');
  expect(rules('.diagnosis-result pre')).toContain('white-space:pre-wrap');
});
it('战斗存档返回首页时，标题与操作按钮跳过入场等待', () => {
  const home = import.meta.glob<string>('../HomeView.tsx', { eager: true, query: '?raw', import: 'default' })['../HomeView.tsx'];
  expect(home).toContain("data-battle-saved={savedRun?.status === 'in_battle' || undefined}");
  expect(css).toMatch(/\.home\[data-battle-saved\] :is\(\.home-header, \.home-copy > \*, \.home-actions > \*\)\s*\{\s*animation: none/);
});
it('单屏场景收紧实际内容尺寸，图鉴标题与控制区为阅读区保留高度', () => {
  expect(rules('.home')).not.toContain('overflow:auto');
  expect(rules('.home-copy')).not.toContain('padding:180px');
  expect(rules('.home-copy')).toContain('min-height:0');
  expect(rules('.mulligan-panel > .mulligan-body')).toContain('overflow-y:auto');
  expect(rules('.mulligan-panel > .mulligan-body')).toContain('touch-action:pan-y');
  expect(rules('.mulligan-body')).toContain('grid-template-areas:"cardshint""cardsactions"');
  expect(rules('.mulligan-choice .card-art')).toContain('aspect-ratio:1.18');
  expect(rules('.mulligan-choice .card-art')).not.toContain('max-height:10dvh');
  expect(rules('.modal-panel.mulligan-panel')).toContain('max-height:100%');
  expect(rules('.modal-heading')).toContain('position:relative');
  expect(rules('.codex-panel .codex-top')).toContain('max-height:none');
  expect(rules('.codex-panel .codex-top')).not.toContain('overflow:hidden');
  expect(rules('.codex-panel > .codex-grid')).toContain('min-height:0');
});
it('新增反馈动画仅改变 transform 和 opacity，省电模式停用持续脉冲与装饰火花', () => {
  for (const name of ['micro-ripple', 'micro-bounce', 'micro-hint', 'knight-dialogue', 'terminal-scan', 'route-pulse',
    'visor-scan', 'core-pulse', 'blade-glint', 'hologram-float', 'packet-x', 'packet-y', 'boss-pulse',
    'furnace-spark', 'furnace-pulse', 'signal-sweep', 'signal-blink']) {
    const keyframes = css.match(new RegExp(`@keyframes ${name} \\{([^]*?)\\n\\}`))![1];
    const properties = [...keyframes.matchAll(/([\w-]+)\s*:/g)].map(m => m[1]);
    expect(properties.length).toBeGreaterThan(0); expect(properties.every(p => p === 'transform' || p === 'opacity')).toBe(true);
  }
  for (const selector of ['.route-signal', '.boss-alert', '.forge-idle', '.signal-scan', '.home-lights']) {
    expect(rules(selector)).toContain('display:none');
    expect(css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))).toContain(selector);
  }
  for (const face of ['before', 'after']) expect(rules(`.quality-eco .map-node .node-emblem::${face}`)).toContain('animation:none');
  expect(rules('.quality-eco .route-focused')).toContain('animation:none');
  expect(rules('.quality-eco .core-forge .micro-flare i')).toContain('display:none');
  expect(rules('.core-forge .micro-flare i')).toContain('animation:forge-spark');
});

it('查看原理操作区底边保持平整，移除会被预览框裁去一半的菱形', () => {
  expect(css).not.toMatch(/\.hover-preview\.from-hand::?after\s*\{/);
});

it('星图与战斗按钮跟随同一档顶栏高度', () => {
  for (const height of [36, 34, 30]) expect(css).toContain('--topbar-control-h: ' + height + 'px');
  expect(css).toMatch(/:is\(\.run-bar,\.compact-capsule,\.hud-bar\) button[^{}]+\{[^}]*height: var\(--topbar-control-h\)/);
});

it('指向施放和技能浮卡共用紧凑图标间隔', () => {
  expect(rules('.preview-actions .preview-cast')).toContain('gap:4px');
  for (const selector of ['.preview-cast', '.preview-inspect'])
    expect(rules('.preview-actions.dual-actions ' + selector)).toMatch(/padding:8px(?:8px)?;/);
});

it('浮卡出现时参谋让出头像附近的点击范围', () => {
  expect(app).toContain('covered={!!preview}');
  const sheets = import.meta.glob<string>('../advisor.css', { eager: true, query: '?raw', import: 'default' });
  const advisor = sheets['../advisor.css'];
  expect(advisor).toMatch(/\.advisor \{[^}]*z-index: 9;/);
  expect(advisor).toContain('.advisor[data-open=true] { z-index: 22; }');
  expect(rules('.hover-preview')).toContain('z-index:10');
});

it('横屏托盘、菜单、战斗记录沿用主题控件，托盘和子按钮圆角匹配', () => {
  expect(rules('.compact-hud')).toContain('z-index:2');
  expect(rules('.compact-capsule')).toContain('border-radius:10px');
  expect(rules('.compact-capsule > button')).toContain('border-radius:6px');
  expect(rules('.compact-capsule .compact-menu-button')).not.toContain('border-radius:50%');
  for (const area of ['.compact-capsule', '.compact-menu', '.combat-log']) {
    expect(rules(area)).toContain('var(--trim)');
    expect(rules(area)).not.toMatch(/#487597|#0d1728|#08121d/);
  }
});

it('弱网弹窗覆盖确认框的右对齐，支持取消', () => {
  expect(rules('.modal-panel.compact .inspect-body.modal-pending')).toContain('justify-content:center');
  const files = import.meta.glob<string>('../lazyModal.tsx', { eager: true, query: '?raw', import: 'default' });
  const code = files['../lazyModal.tsx'];
  expect(code).toContain('setVisible(true), 300');
  expect(code).toContain('clearTimeout(timer)');
  expect(code).toContain('<Suspense fallback={<DelayedLoadingModal onClose={props.onClose}');
});

it('图鉴操作栏保持三列，掌握光效限制在按钮内，试听按钮随主题变色', () => {
  const sheets = import.meta.glob<string>('../../expedition.css', { eager: true, query: '?raw', import: 'default' });
  const sheet = sheets['../../expedition.css'];
  expect(sheet).toMatch(/\.codex-panel \.codex-detail > \.learning-actions \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\) auto/);
  expect(sheet).toMatch(/\.codex-panel \.codex-detail > \.learning-actions button \{[^}]*white-space: nowrap/);
  expect(sheet).toMatch(/\.voice-sample button \{[^}]*color: var\(--bronze-light, var\(--text\)\)/);
  expect(rules('.mastery-button[aria-pressed=true]::after')).toContain('inset:0;');
  expect(css).toMatch(/@keyframes mastery-pulse[^@]*?to \{[^}]*scale\(1\)/);
});

it('卡册、牌库、插件、参谋与残局使用各自的图标', () => {
  const components = import.meta.glob<string>('../*.tsx', { eager: true, query: '?raw', import: 'default' });
  const home = components['../HomeView.tsx'];
  expect(home).toContain('<GalleryCardsIcon/>');
  expect(home).toContain('<PuzzleTargetIcon/>');
  expect(home).toContain('<BattleSwordsIcon/>继续征程');
  expect(home).toContain('<BattleSwordsIcon/>踏入机房 · 开启征程');
  expect(home).toContain('<NewRunIcon/>开启新征程');
  expect(components['../RunSetupModal.tsx']).toContain('<NewRunIcon');
  expect(components['../MulliganOverlay.tsx']).toContain('<BattleSwordsIcon');
  expect(components['../MapView.tsx']).toContain('battle: BattleSwordsIcon, elite: EliteSkullIcon');
  expect(components['../BattleHUD.tsx']).toContain('<DeckIcon');
  for (const name of ['TacticalAdvisor', 'SettingsModal'])
    expect(components['../' + name + '.tsx']).toContain('<AdvisorAstrolabeIcon');
  for (const name of ['RelicBar', 'GalleryModal', 'CardInspectModal', 'RewardOverlay']) {
    const source = components['../' + name + '.tsx'];
    expect(source).toContain('RelicIcon');
    expect(source).not.toContain('ShieldIcon');
  }
});

it('低频页布局、确认弹窗、四战役卡等高与 2D 线框图标规范固化', () => {
  const expedition = import.meta.glob<string>('../../expedition.css', { eager: true, query: '?raw', import: 'default' })['../../expedition.css'];
  const components = import.meta.glob<string>('../*.tsx', { eager: true, query: '?raw', import: 'default' });
  // 1. 全站 6 处紧凑确认弹窗满宽等宽双列横排
  expect(rules('.modal-panel.compact .inspect-body')).toContain('flex-direction:column');
  expect(rules('.confirm-actions')).toContain('width:100%');
  expect(rules('.confirm-actions')).toContain('grid-template-columns:repeat(2,minmax(0,1fr))');
  expect(components['../SettingsModal.tsx']).toContain('className="confirm-actions"');
  // 2. 领奖卡顶标签采用 8px 圆角深底战术条，告别 999px 椭圆贴边；营地卡牌防拉伸且去旧蓝灰框
  expect(rules('.draft-slot-chip')).toContain('border-radius:8px');
  expect(rules('.draft-slot-chip')).not.toContain('border-radius:999px');
  expect(rules('.camp-deck-grid .game-card')).toContain('flex:none');
  expect(rules('.camp-deck-grid .upgrade-choice > p')).toContain('flex:1');
  expect(rules('.camp-actions')).not.toContain('#487597');
  // 3. 出征配置四张战役卡严格等高且调试解锁文案直白
  expect(expedition).toMatch(/\.campaign-grid\s*\{[^}]*grid-auto-rows:\s*1fr/);
  expect(expedition).toMatch(/\.campaign-choice\s*\{[^}]*height:\s*100%/);
  expect(components['../RunSetupModal.tsx']).toContain('调试模式临时解锁');
  expect(components['../RunSetupModal.tsx']).not.toContain('调试体验已解锁');
  // 4. 五枚核心图标回归 2D 1.75px 镂空线框，无大面积半透明明暗块面
  const icons = components['../Icons.tsx'];
  for (const name of ['StageProgressIcon', 'KnightBlade', 'NewRunIcon', 'EliteSkullIcon', 'BossCrownIcon']) {
    const start = icons.indexOf(`function ${name}(`);
    expect(start, name).toBeGreaterThan(-1);
    const body = icons.slice(start, icons.indexOf('\n}', start) + 2);
    expect(body, name).not.toContain('fillOpacity');
  }
});

it('战术参谋同步随战场首帧挂载，懒加载分包支持全场景空闲预热与就地重试', () => {
  // 1. TacticalAdvisor 静态同步导入，避免 boardReady 后二次拉包导致星盘后冒
  expect(app).toContain("import TacticalAdvisor from './ui/TacticalAdvisor';");
  expect(app).not.toContain("lazy(() => import('./ui/TacticalAdvisor'))");
  // 2. 空闲预热覆盖续局（战中/星图/出征/营地/领奖）并预热棋盘与残局
  expect(app).toContain('setupOrMapWarmQueue');
  expect(app).toContain('runWarmQueue');
  expect(app).toContain('warmBoard');
  expect(app).toContain('warmPuzzle');
  // 3. 懒加载弹窗离线不污染模块缓存，失败后释放缓存并提供恢复入口
  const lazyCode = import.meta.glob<string>('../lazyModal.tsx', { eager: true, query: '?raw', import: 'default' })['../lazyModal.tsx'];
  expect(lazyCode).toContain('navigator.onLine === false');
  expect(lazyCode).toContain('deferred = undefined;');
  expect(lazyCode).toContain('className="confirm-actions"');
  expect(lazyCode).toContain('重新加载');
});

it('全站按钮清除直角折角残斑，图鉴空态跨全宽居中，卡牌特效采用炉石式分层排版', () => {
  const galleryCss = import.meta.glob<string>('../gallery.css', { eager: true, query: '?raw', import: 'default' })['../gallery.css'];
  const components = import.meta.glob<string>('../*.tsx', { eager: true, query: '?raw', import: 'default' });
  // 1. 禁止全局按钮铺 90 度 --tick 直角折角渐变，防止与圆角细边框叠边或裁切留残斑
  expect(css).not.toContain('--tick:');
  expect(css).not.toContain('var(--tick)');
  expect(css).not.toContain('.settings-group::before');
  // 2. 架构图鉴与全卡图鉴空态跨整行居中展示，避免被困在窄列换行
  expect(rules('.codex-panel > .codex-grid.is-empty')).toContain('grid-template-columns:minmax(0,1fr)');
  expect(rules('.codex-empty')).toContain('grid-column:1/-1');
  expect(components['../CodexModal.tsx']).toContain('codex-empty');
  expect(galleryCss).toMatch(/\.archive-empty\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  expect(components['../GalleryModal.tsx']).toContain('archive-empty');
  // 3. 悬停浮卡、详情页与图鉴统一接入炉石式 CardRulesText 分层组件，首页入口具备居中顶沿光棱与独立色相
  for (const file of ['../HoverCardOverlay.tsx', '../CardInspectModal.tsx', '../GalleryModal.tsx']) {
    expect(components[file], file).toContain('<CardRulesText');
  }
  expect(components['../GameCard.tsx']).toContain('<CardShortEffect');
  expect(rules('.card-trigger-badge')).toContain('display:inline-flex');
  expect(css).toContain('.home-actions .secondary-actions.with-puzzles button::before');
  // 4. 设置项 ⓘ 锚定悬浮气泡（Portal 零高度跳动）与切换器实时单行摘要
  const settings = components['../SettingsModal.tsx'];
  for (const key of ['screenShake', 'speedMultiplier', 'quality', 'autoResume', 'alwaysShowBootSplash']) {
    expect(settings, key).toContain(`renderInfoButton('${key}')`);
  }
  expect(settings).not.toContain('visualTheme');
  expect(settings).toContain('createPortal');
  expect(settings).toContain('setting-info-popover');
  expect(settings).toContain('setting-choice-hint');
  expect(rules('.setting-info-popover')).toContain('position:fixed');
  // 5. 设置页开关、分段与分组框的 :hover 均受限于精细指针设备，杜绝移动端点击后粘滞亮边
  expect(css).not.toMatch(/^\.toggle-switch:hover:not\(:disabled\)\s*\{/m);
  expect(css).not.toMatch(/^\.segmented button:hover:not\(:disabled\)\s*\{/m);
  expect(css).not.toMatch(/^\.settings-group:hover\s*\{/m);
});

it('横屏星图幕次完整显示标题，换牌入场无多段卡顿与实时模糊冲突，弹窗流光具备高反差光束', () => {
  const expeditionCss = import.meta.glob<string>('../../expedition.css', { eager: true, query: '?raw', import: 'default' })['../../expedition.css'];
  // 1. 矮横屏星图幕次卡片不得隐藏章节副标题，恢复圆角卡展示
  expect(expeditionCss).not.toContain('.map-screen .act-milestones > div > :not(.act-head)');
  expect(expeditionCss).toMatch(/\.map-screen \.act-milestones b\s*\{[^}]*display:\s*block/);
  // 2. 起手换牌去掉实时 WebGL 高斯模糊与 3D 倾斜父容器动画，发牌弧线采用连续单段 translate3d/scale3d
  expect(expeditionCss).toMatch(/\.modal-layer:has\(\.mulligan-panel\)\s*\{[^}]*backdrop-filter:\s*none/);
  expect(expeditionCss).toMatch(/\.modal-panel\.mulligan-panel\s*\{[^}]*mulligan-panel-in/);
  const dealBlock = expeditionCss.match(/@keyframes deal-opening\s*\{([^]*?)\n\}/)?.[1] ?? '';
  expect(dealBlock).toContain('translate3d(');
  expect(dealBlock).toContain('scale3d(');
  expect(dealBlock).not.toContain('42%');
  expect(dealBlock).not.toContain('transform: none');
  // 3. 弹窗流光边框去掉全局闪暗的 ring-breathe，保留双道高反差对向光束顺时针巡航
  expect(rules('.modal-panel::before')).toContain('ring-orbit4.4slinearinfinite');
  expect(rules('.modal-panel::before')).not.toContain('ring-breathe');
  // 4. 安装引导弹窗固定底栏操作区，内部说明与步骤独立滚动防底角裁切
  expect(rules('.modal-panel.compact.install-guide-modal .install-guide-modal-body')).toContain('overflow:hidden');
  expect(rules('.install-guide-scroll')).toContain('overflow-y:auto');
  expect(rules('.install-guide-actions')).toContain('flex:none');
});
