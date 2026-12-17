#!/usr/bin/env node
/**
 * iRogue 六视口 DOM × Canvas 跨层碰撞 + LoadingCurtain 瞬态防穿透 + 满态战斗压测审计脚本（REG-055）
 *
 * 覆盖视口：
 *   - safari-390x664   （iOS Safari 地址栏展开态，WebKit 2x）
 *   - se-375x667       （iPhone SE 竖屏，WebKit 2x）
 *   - pwa-390x844      （iPhone 竖屏 / 独立 PWA，WebKit 2x）
 *   - land-844x390     （iPhone 横屏，WebKit 2x）
 *   - land-667x375     （小屏横屏，WebKit 2x）
 *   - desktop-1280x800 （PC 桌面，Chromium 1x）
 *
 * 用法：
 *   node --experimental-strip-types apps/irogue/qa/cross-layer-audit.mjs \
 *     --url http://127.0.0.1:5173 --out /tmp/irogue-cross-layer
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { computeLayout } from '../src/renderer/Layout.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

function parseArgs(argv) {
  const args = {
    url: 'http://127.0.0.1:5173/',
    out: path.resolve(__dirname, '.last-cross-layer'),
    engine: 'both',
  };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--url' && argv[i + 1]) args.url = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = path.resolve(argv[++i]);
    else if (argv[i] === '--engine' && argv[i + 1]) args.engine = argv[++i];
  }
  return args;
}

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_LOADER,
    process.env.PLAYWRIGHT_PATH,
    'playwright-core',
    'playwright',
  ].filter(Boolean);
  for (const id of candidates) {
    try { return require(id); } catch { /* 继续查找 */ }
  }
  throw new Error('找不到 playwright-core，请设置 PLAYWRIGHT_PATH 或安装 playwright-core。');
}

function tauntShieldMetrics(w, h, pad = 0) {
  const s = Math.min(1, h / 110);
  const halfW = w / 2 + (5.5 * s + 2) + pad;
  const topPeakY = -h / 2 - (9.5 * s + 1.5) - pad * 1.05;
  const botKeelY = h / 2 + (11 * s + 2.5) + pad * 1.05;
  return { halfW, topPeakY, botKeelY };
}

const VIEWPORTS = [
  { id: 'safari-390x664', w: 390, h: 664, mobile: true },
  { id: 'se-375x667', w: 375, h: 667, mobile: true },
  { id: 'pwa-390x844', w: 390, h: 844, mobile: true },
  { id: 'land-844x390', w: 844, h: 390, mobile: true },
  { id: 'land-667x375', w: 667, h: 375, mobile: true },
  { id: 'desktop-1280x800', w: 1280, h: 800, mobile: false },
];

const UA_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** 矩形间距：< 0 表示重叠深度，>= 0 表示最小边间距。 */
function rectGap(a, b) {
  const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h));
  if (dx < 0 && dy < 0) return Math.max(dx, dy);
  if (dx < 0) return dy;
  if (dy < 0) return dx;
  return Math.hypot(dx, dy);
}

/** 计算所有 PixiJS 画布核心元素在 CSS 像素空间中的真实包围盒。 */
function canvasBoxes(w, h, handCount = 8) {
  const l = computeLayout(w, h, handCount);
  const s = l.scale;
  const r = (x, y, ww, hh) => ({ x: x * s, y: y * s, w: ww * s, h: hh * s });
  const boxes = [];

  for (const [name, p] of [['canvas:drawPile', l.drawPile], ['canvas:discardPile', l.discardPile]]) {
    const minX = Math.min(p.x, p.x + p.width - 4 - 11);
    const maxX = Math.max(p.x + p.width, p.x + p.width - 4 + 11);
    const minY = Math.min(p.y, p.y + 3 - 11);
    const maxY = p.y + p.height;
    boxes.push({ name, ...r(minX, minY, maxX - minX, maxY - minY) });
  }
  boxes.push({ name: 'canvas:enemyIntent', ...r(l.enemyIntent.x, l.enemyIntent.y, l.enemyIntent.width, l.enemyIntent.height) });
  boxes.push({ name: 'canvas:controls', ...r(l.controls.x, l.controls.y, l.controls.width, l.controls.height) });
  boxes.push({
    name: 'canvas:enemyHero',
    ...r(l.enemyHero.x - l.heroRadius - 6, l.enemyHero.y - l.heroRadius - 18, l.heroRadius * 2 + 12, l.heroRadius * 2 + 40),
  });
  boxes.push({
    name: 'canvas:playerHero',
    ...r(l.playerHero.x - l.heroRadius - 6, l.playerHero.y - l.heroRadius - 18, l.heroRadius * 2 + 12, l.heroRadius * 2 + 40),
  });

  const compact = l.portrait || l.compactLandscape;
  const armorScale = compact ? 0.84 : 1;
  const armorBx = -(compact ? 37 : 43);
  const armorBy = l.heroRadius + 8;
  boxes.push({
    name: 'canvas:playerArmorBadge',
    ...r(l.playerHero.x + armorBx - 12 * armorScale, l.playerHero.y + armorBy - 17 * armorScale, 24 * armorScale, 33 * armorScale),
  });
  boxes.push({
    name: 'canvas:playerHeroPowerLabel',
    ...r(l.heroPower.x - 26, l.heroPower.y + 25, 52, 14),
  });

  const tm = tauntShieldMetrics(l.unitWidth, l.unitHeight, 0);
  l.enemySlots.forEach((pt, idx) => {
    boxes.push({
      name: `canvas:enemySlot[${idx}]`,
      ...r(pt.x - tm.halfW, pt.y + tm.topPeakY, tm.halfW * 2, tm.botKeelY - tm.topPeakY),
    });
  });
  l.playerSlots.forEach((pt, idx) => {
    boxes.push({
      name: `canvas:playerSlot[${idx}]`,
      ...r(pt.x - tm.halfW, pt.y + tm.topPeakY, tm.halfW * 2, tm.botKeelY - tm.topPeakY),
    });
  });
  l.hand.forEach((pose, idx) => {
    boxes.push({
      name: `canvas:hand[${idx}]`,
      ...r(pose.x - l.handWidth / 2, pose.y - l.handHeight / 2, l.handWidth, l.handHeight),
    });
  });
  return boxes;
}

/** 构造满态高压战局快照：压测 L2 + 护甲 4 + 连击就绪 + 3 遗物 + 8 张满手牌 + 双方 5v5 满场含嘲讽。 */
function makeFullBattleSeed(runRaw, sessRaw) {
  const run = JSON.parse(runRaw);
  const sess = JSON.parse(sessRaw);
  run.ascensionLevel = 2;
  run.relicIds = ['relic_class_concurrency', 'relic_first_unit_shield', 'relic_taunt_hp_plus_2'];
  const b = sess.battleState;
  b.nextUid = Math.max(Number(b.nextUid || 100), 800);
  b.mulliganDone = true;
  b.turn = 4;
  b.relicIds = [...run.relicIds];
  b.player.armor = 4;
  b.player.energy = 6;
  b.player.maxEnergy = 8;
  b.player.cardsPlayedThisTurn = 1;
  b.player.cardsPlayedThisBattle = Math.max(1, b.player.cardsPlayedThisBattle);
  b.player.hand = [
    { uid: 'entity_701', defId: 'unit_taunt_1_3', upgraded: false },
    { uid: 'entity_702', defId: 'spell_dmg_1_2', upgraded: false },
    { uid: 'entity_703', defId: 'unit_shield_taunt_3_2_3', upgraded: false },
    { uid: 'entity_704', defId: 'spell_spawn_three_4', upgraded: false },
    { uid: 'entity_705', defId: 'unit_fortress_bastion_5_3_7', upgraded: false },
    { uid: 'entity_706', defId: 'unit_rush_1_1', upgraded: false },
    { uid: 'entity_707', defId: 'unit_shield_2_2', upgraded: false },
    { uid: 'entity_708', defId: 'unit_shield_taunt_3_2_3', upgraded: true },
  ];
  b.player.board = [
    { uid: 'entity_711', defId: 'unit_taunt_1_3', owner: 'player', upgraded: false, baseAttack: 1, baseHealth: 3, attack: 1, health: 3, maxHealth: 3, keywords: ['taunt'], hasShield: false, hasTaunt: true, hasRush: false, summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0 },
    { uid: 'entity_712', defId: 'unit_shield_2_2', owner: 'player', upgraded: false, baseAttack: 2, baseHealth: 2, attack: 2, health: 2, maxHealth: 2, keywords: ['shield'], hasShield: true, hasTaunt: false, hasRush: false, summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0 },
    { uid: 'entity_713', defId: 'unit_rush_draw_2_2_1', owner: 'player', upgraded: false, baseAttack: 2, baseHealth: 1, attack: 2, health: 1, maxHealth: 1, keywords: ['rush', 'onDeath'], hasShield: false, hasTaunt: false, hasRush: true, summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 1, frozenOnTurn: 4, auraAtkBonus: 0 },
    { uid: 'entity_714', defId: 'unit_death_aoe_4_3_2', owner: 'player', upgraded: false, baseAttack: 3, baseHealth: 2, attack: 3, health: 2, maxHealth: 2, keywords: ['taunt', 'onDeath'], hasShield: false, hasTaunt: true, hasRush: false, summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0 },
    { uid: 'entity_715', defId: 'unit_tank_6_4_8', owner: 'player', upgraded: false, baseAttack: 4, baseHealth: 8, attack: 4, health: 8, maxHealth: 8, keywords: ['taunt', 'shield'], hasShield: true, hasTaunt: true, hasRush: false, summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0 },
  ];
  b.enemy.board = [
    { uid: 'entity_721', defId: 'enemy_lock_table_tx_4_2_6', owner: 'enemy', upgraded: false, baseAttack: 2, baseHealth: 6, attack: 2, health: 6, maxHealth: 6, keywords: ['taunt', 'onPlay'], hasShield: false, hasTaunt: true, hasRush: false, summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 0, auraAtkBonus: 0 },
    { uid: 'entity_722', defId: 'enemy_full_scan_2_1_4', owner: 'enemy', upgraded: false, baseAttack: 1, baseHealth: 4, attack: 1, health: 4, maxHealth: 4, keywords: ['taunt'], hasShield: false, hasTaunt: true, hasRush: false, summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 0, auraAtkBonus: 0 },
    { uid: 'entity_723', defId: 'enemy_mem_leak_3_2_4', owner: 'enemy', upgraded: false, baseAttack: 2, baseHealth: 4, attack: 2, health: 4, maxHealth: 4, keywords: [], hasShield: false, hasTaunt: false, hasRush: false, summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 0, auraAtkBonus: 0 },
    { uid: 'entity_724', defId: 'enemy_mem_leak_3_2_4', owner: 'enemy', upgraded: false, baseAttack: 2, baseHealth: 4, attack: 2, health: 4, maxHealth: 4, keywords: [], hasShield: false, hasTaunt: false, hasRush: false, summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 0, auraAtkBonus: 0 },
    { uid: 'entity_725', defId: 'enemy_lock_table_tx_4_2_6', owner: 'enemy', upgraded: false, baseAttack: 2, baseHealth: 6, attack: 2, health: 6, maxHealth: 6, keywords: ['taunt', 'onPlay'], hasShield: false, hasTaunt: true, hasRush: false, summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 0, auraAtkBonus: 0 },
  ];
  sess.hintDismissed = true;
  return { runRaw: JSON.stringify(run), sessRaw: JSON.stringify(sess) };
}

(async () => {
  const args = parseArgs(process.argv);
  fs.mkdirSync(args.out, { recursive: true });
  const { chromium, webkit } = loadPlaywright();

  const cb = await chromium.launch({ headless: true, args: [] });
  const wb = args.engine === 'chromium' ? cb : await webkit.launch({ headless: true });

  // 生成有效基础存档
  const seedCtx = await cb.newContext({ viewport: { width: 1280, height: 800 } });
  const sp = await seedCtx.newPage();
  await sp.addInitScript(() => {
    localStorage.setItem('irogue.settings.v3', JSON.stringify({
      visualTheme: 'titanium-bronze', autoResume: false, alwaysShowBootSplash: false,
      voiceEnabled: false, sfxEnabled: false, bgmEnabled: false, tacticalAdvisorEnabled: true,
    }));
    localStorage.setItem('irogue.mobileInstallHint.v1', JSON.stringify({ version: 1, shownCount: 3, lastShownAt: Date.now(), dismissedForever: true }));
  });
  await sp.goto(args.url, { waitUntil: 'domcontentloaded' });
  await sp.locator('.boot-skip').click({ timeout: 1200 }).catch(() => {});
  await sp.locator('.boot-splash').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  await sleep(400);
  await sp.locator('button.primary.launch').first().click({ timeout: 5000 });
  await sleep(350);
  await sp.locator('button.primary.launch', { hasText: /出征/ }).first().click({ timeout: 5000 });
  await sleep(450);
  await sp.locator('.map-node.available, button.map-node:not(:disabled)').first().click({ timeout: 5000 });
  await sleep(250);
  await sp.locator('button.primary', { hasText: '进入节点' }).first().click({ timeout: 2500 }).catch(() => {});
  await sleep(1200);
  await sp.locator('.mulligan-actions button.primary').first().click({ timeout: 3000 }).catch(() => {});
  await sleep(500);
  const baseRunRaw = await sp.evaluate(() => localStorage.getItem('irogue.run.v3'));
  const baseSessRaw = await sp.evaluate(() => localStorage.getItem('irogue.session.v1'));
  await seedCtx.close();

  const fullSeed = makeFullBattleSeed(baseRunRaw, baseSessRaw);
  const report = [];

  for (const vp of VIEWPORTS) {
    const browser = vp.mobile ? wb : cb;
    const ctxOpts = vp.mobile
      ? { viewport: { width: vp.w, height: vp.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: UA_IOS }
      : { viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1 };
    const issues = [];

    // 场景 A：延迟战场分包，锁定检查 LoadingCurtain 瞬态防穿透
    {
      const ctx = await browser.newContext(ctxOpts);
      const page = await ctx.newPage();
      await page.route('**/BoardApp-*.js', async route => {
        await sleep(5000);
        await route.continue().catch(() => {});
      });
      await page.addInitScript(({ runRaw, sessRaw }) => {
        localStorage.setItem('irogue.settings.v3', JSON.stringify({
          visualTheme: 'titanium-bronze', autoResume: true, alwaysShowBootSplash: false,
          voiceEnabled: false, sfxEnabled: false, bgmEnabled: false, tacticalAdvisorEnabled: true,
        }));
        localStorage.setItem('irogue.mobileInstallHint.v1', JSON.stringify({ version: 1, shownCount: 3, lastShownAt: Date.now(), dismissedForever: true }));
        localStorage.setItem('irogue.run.v3', runRaw);
        localStorage.setItem('irogue.session.v1', sessRaw);
      }, fullSeed);
      await page.goto(args.url, { waitUntil: 'domcontentloaded' });
      await sleep(1100);
      await page.screenshot({ path: path.join(args.out, `loading-${vp.id}.png`) });

      const loadAudit = await page.evaluate(() => {
        const vis = sel => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return null;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return null;
          const cx = Math.min(window.innerWidth - 1, Math.max(1, r.left + r.width / 2));
          const cy = Math.min(window.innerHeight - 1, Math.max(1, r.top + r.height / 2));
          const stack = document.elementsFromPoint(cx, cy);
          const curtainIdx = stack.findIndex(n => n.classList?.contains('loading-curtain'));
          const selfIdx = stack.findIndex(n => n === el || el.contains(n));
          const aboveCurtain = selfIdx !== -1 && (curtainIdx === -1 || selfIdx < curtainIdx);
          return { x: r.left, y: r.top, w: r.width, h: r.height, aboveCurtain, text: el.textContent?.trim().slice(0, 30) };
        };
        return {
          curtain: vis('.loading-curtain'),
          console: vis('.loading-console'),
          hudBar: vis('.hud-bar'),
          compactHud: vis('.compact-hud'),
          status: vis('.battle-status'),
          mobileStrip: vis('.hud-mobile-status-strip'),
          compactStrip: vis('.compact-status-strip'),
          vw: window.innerWidth,
          vh: window.innerHeight,
        };
      });

      if (!loadAudit.curtain) {
        issues.push({ scene: 'loading', severity: 'INFO', msg: 'LoadingCurtain already dismissed before probe' });
      } else {
        for (const [k, b] of Object.entries(loadAudit)) {
          if (['curtain', 'console', 'vw', 'vh'].includes(k) || !b) continue;
          if (b.aboveCurtain) {
            const gap = loadAudit.console ? rectGap(b, loadAudit.console) : 999;
            issues.push({ scene: 'loading', severity: 'P0', msg: `HUD "${k}" (${b.text || ''}) bleeds ABOVE LoadingCurtain (gap=${gap.toFixed(1)}px)` });
          }
        }
        if (loadAudit.console) {
          const c = loadAudit.console;
          if (c.y < 8 || c.y + c.h > loadAudit.vh - 8 || c.x < 8 || c.x + c.w > loadAudit.vw - 8) {
            issues.push({ scene: 'loading', severity: 'P1', msg: `loading-console clips viewport edge: y=${c.y.toFixed(1)}..${(c.y + c.h).toFixed(1)}/${loadAudit.vh}` });
          }
        }
      }
      await ctx.close();
    }

    // 场景 B：满态高压战斗 DOM × Canvas 跨层碰撞 + 护甲/星盘间距 + 起手换牌
    {
      const ctx = await browser.newContext(ctxOpts);
      const page = await ctx.newPage();
      await page.addInitScript(({ runRaw, sessRaw }) => {
        localStorage.setItem('irogue.settings.v3', JSON.stringify({
          visualTheme: 'titanium-bronze', autoResume: true, alwaysShowBootSplash: false,
          voiceEnabled: false, sfxEnabled: false, bgmEnabled: false, tacticalAdvisorEnabled: true,
        }));
        localStorage.setItem('irogue.mobileInstallHint.v1', JSON.stringify({ version: 1, shownCount: 3, lastShownAt: Date.now(), dismissedForever: true }));
        localStorage.setItem('irogue.run.v3', runRaw);
        localStorage.setItem('irogue.session.v1', sessRaw);
      }, fullSeed);
      await page.goto(args.url, { waitUntil: 'domcontentloaded' });
      await sleep(1700);
      await page.screenshot({ path: path.join(args.out, `battle-full-${vp.id}.png`) });

      const domBoxes = await page.evaluate(() => {
        const out = [];
        const add = (name, el, extra = {}) => {
          if (!el) return;
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return;
          out.push({ name, x: r.left, y: r.top, w: r.width, h: r.height, text: el.textContent?.trim().slice(0, 24), ...extra });
        };
        add('dom:hudBar', document.querySelector('.hud-bar'));
        add('dom:compactCapsule', document.querySelector('.compact-capsule'));
        add('dom:mobileStatusStrip', document.querySelector('.hud-mobile-status-strip'), { checkEdge: true });
        document.querySelectorAll('.hud-mobile-status-strip > *').forEach((el, i) => add(`dom:mobilePill[${i}]`, el, { isPill: true, checkEdge: true }));
        add('dom:compactStatusStrip', document.querySelector('.compact-status-strip'), { checkEdge: true });
        document.querySelectorAll('.compact-status-strip > *').forEach((el, i) => add(`dom:compactPill[${i}]`, el, { isPill: true, checkEdge: true }));
        add('dom:battleStatus', document.querySelector('.battle-status'), { checkEdge: true });
        add('dom:advisorFab', document.querySelector('.advisor-badge, .advisor-fab, .tactical-advisor-fab'));
        return out;
      });

      const cBoxes = canvasBoxes(vp.w, vp.h, 8);

      for (const d of domBoxes) {
        if (!d.checkEdge) continue;
        if (d.y < 6) issues.push({ scene: 'battle-full', severity: 'P1', msg: `${d.name} (${d.text}) hugs top bezel: top=${d.y.toFixed(1)}px` });
        if (d.x < 6) issues.push({ scene: 'battle-full', severity: 'P1', msg: `${d.name} (${d.text}) hugs left bezel: left=${d.x.toFixed(1)}px` });
        if (d.x + d.w > vp.w - 6) issues.push({ scene: 'battle-full', severity: 'P1', msg: `${d.name} (${d.text}) clips right edge: ${(d.x + d.w).toFixed(1)}/${vp.w}` });
      }

      const bars = domBoxes.filter(d => d.name === 'dom:hudBar' || d.name === 'dom:compactCapsule');
      const pills = domBoxes.filter(d => d.isPill);
      for (const bar of bars) {
        for (const pill of pills) {
          const g = rectGap(bar, pill);
          if (g < 8) issues.push({ scene: 'battle-full', severity: g < 0 ? 'P0' : 'P1', msg: `DOM×DOM crowding: ${pill.name} (${pill.text}) vs ${bar.name} gap=${g.toFixed(1)}px` });
        }
      }

      for (const d of domBoxes) {
        if (d.name === 'dom:mobileStatusStrip' || d.name === 'dom:compactStatusStrip') continue;
        for (const c of cBoxes) {
          if (d.name === 'dom:advisorFab' && (c.name === 'canvas:playerHero' || c.name.startsWith('canvas:hand') || c.name === 'canvas:playerHeroPowerLabel')) continue;
          if (c.name === 'canvas:playerArmorBadge' || c.name === 'canvas:playerHeroPowerLabel') continue;
          const g = rectGap(d, c);
          if (g < 8) {
            if (d.name === 'dom:compactCapsule' && c.name.startsWith('canvas:hand') && g >= 0) continue;
            issues.push({ scene: 'battle-full', severity: g < 0 ? 'P0' : 'P1', msg: `DOM×Canvas ${g < 0 ? 'OVERLAP' : 'CROWDING'}: ${d.name} (${d.text || ''}) vs ${c.name} gap=${g.toFixed(1)}px` });
          }
        }
      }

      const armorBox = cBoxes.find(c => c.name === 'canvas:playerArmorBadge');
      const powerLabelBox = cBoxes.find(c => c.name === 'canvas:playerHeroPowerLabel');
      const advisorBox = domBoxes.find(d => d.name === 'dom:advisorFab');
      if (!advisorBox) issues.push({ scene: 'battle-full', severity: 'P1', msg: '满场检查未找到战术星盘' });
      if (armorBox && powerLabelBox) {
        const g = rectGap(armorBox, powerLabelBox);
        if (g < 8) issues.push({ scene: 'battle-full', severity: g < 0 ? 'P0' : 'P1', msg: `Canvas armorBadge vs heroPowerLabel gap=${g.toFixed(1)}px` });
      }
      if (armorBox && advisorBox) {
        const visualAdvisor = { x: advisorBox.x + 3, y: advisorBox.y + 3, w: Math.max(1, advisorBox.w - 6), h: Math.max(1, advisorBox.h - 6) };
        const g = rectGap(armorBox, visualAdvisor);
        if (g < 4) issues.push({ scene: 'battle-full', severity: g < 0 ? 'P0' : 'P1', msg: `DOM advisorFab vs Canvas armorBadge gap=${g.toFixed(1)}px` });
      }

      const sessMul = JSON.parse(fullSeed.sessRaw);
      sessMul.battleState.mulliganDone = false;
      const ctxM = await browser.newContext(ctxOpts);
      const pM = await ctxM.newPage();
      await pM.addInitScript(({ runRaw, sessRaw }) => {
        localStorage.setItem('irogue.settings.v3', JSON.stringify({
          visualTheme: 'titanium-bronze', autoResume: true, alwaysShowBootSplash: false,
          voiceEnabled: false, sfxEnabled: false, bgmEnabled: false, tacticalAdvisorEnabled: false,
        }));
        localStorage.setItem('irogue.mobileInstallHint.v1', JSON.stringify({ version: 1, shownCount: 3, lastShownAt: Date.now(), dismissedForever: true }));
        localStorage.setItem('irogue.run.v3', runRaw);
        localStorage.setItem('irogue.session.v1', sessRaw);
      }, { runRaw: fullSeed.runRaw, sessRaw: JSON.stringify(sessMul) });
      await pM.goto(args.url, { waitUntil: 'domcontentloaded' });
      await sleep(1400);
      const mulAudit = await pM.evaluate(() => {
        const m = document.querySelector('.mulligan-panel');
        const btn = document.querySelector('.mulligan-actions button.primary');
        if (!m || !btn) return null;
        const mr = m.getBoundingClientRect(), br = btn.getBoundingClientRect();
        return { modalOverflowX: m.scrollWidth > m.clientWidth + 2, btnClippedY: br.bottom > window.innerHeight + 2, modalH: mr.height, vh: window.innerHeight };
      });
      if (mulAudit?.modalOverflowX) issues.push({ scene: 'mulligan', severity: 'P1', msg: 'Mulligan modal horizontal overflow' });
      if (mulAudit?.btnClippedY) issues.push({ scene: 'mulligan', severity: 'P1', msg: `Mulligan CTA clipped below viewport (${mulAudit.modalH.toFixed(0)}/${mulAudit.vh})` });
      await ctxM.close();
      await ctx.close();
    }

    report.push({ viewport: vp.id, issueCount: issues.length, issues });
    console.log(`=== ${vp.id} (${issues.length} issues) ===`);
    for (const iss of issues) console.log(`  [${iss.severity}][${iss.scene}] ${iss.msg}`);
  }

  fs.writeFileSync(path.join(args.out, 'audit-report.json'), JSON.stringify(report, null, 2));
  if (wb !== cb) await wb.close();
  await cb.close();
  const total = report.reduce((s, r) => s + r.issueCount, 0);
  console.log('TOTAL_ISSUES:', total);
  if (total > 0) process.exit(1);
})();
