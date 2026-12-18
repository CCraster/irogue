#!/usr/bin/env node
/**
 * iRogue 全量 UI 回归基线与依赖驱动增量采集引擎
 *
 * 子命令：
 *   run      采集全量（--all）或按 git diff 增量（--changed）的 6 视口 UI 截图，执行几何/跨层硬断言与像素 Diff，生成可检索画廊
 *   pull     从远端孤儿分支 origin/ui-baseline 浅克隆最新全量基准图到本地目录（跨设备一键恢复）
 *   promote  将已验收的截图合并进全量基准、更新画廊，并按单快照孤儿分支覆盖提交至 ui-baseline（可选 --push 推送远端）
 *
 * 示例：
 *   node --experimental-strip-types apps/irogue/qa/ui-catalog.mjs run --url http://127.0.0.1:14940/ --all --out /tmp/ui-run
 *   node --experimental-strip-types apps/irogue/qa/ui-catalog.mjs run --url http://127.0.0.1:14940/ --changed --base HEAD
 *   node --experimental-strip-types apps/irogue/qa/ui-catalog.mjs promote --from /tmp/ui-run --push
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { computeLayout } from '../src/renderer/Layout.ts';
import { renderGalleryHtml } from './ui-gallery-template.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(APP_ROOT, '../..');
const CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, 'ui-catalog.json'), 'utf8'));
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8')).version;
const require = createRequire(import.meta.url);

const UA_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const DEFAULT_BASELINE = process.env.IROGUE_UI_BASELINE || path.join(os.homedir(), '.cache', 'irogue-ui-baseline');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function parseArgs(argv) {
  const cmd = argv[2] || 'run';
  const opts = {
    url: 'http://127.0.0.1:5173/',
    out: path.join(os.tmpdir(), 'irogue-ui-catalog-run'),
    baseline: DEFAULT_BASELINE,
    publishDir: null,
    base: 'HEAD',
    all: false,
    changed: false,
    scenes: null,
    viewports: null,
    concurrency: 2,
    push: false,
    allowAlerts: false,
    from: null,
  };
  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') opts.url = argv[++i];
    else if (a === '--out') opts.out = path.resolve(argv[++i]);
    else if (a === '--baseline') opts.baseline = path.resolve(argv[++i]);
    else if (a === '--publish-dir') opts.publishDir = path.resolve(argv[++i]);
    else if (a === '--base') opts.base = argv[++i];
    else if (a === '--all') opts.all = true;
    else if (a === '--changed') opts.changed = true;
    else if (a === '--scene' || a === '--scenes') opts.scenes = argv[++i].split(',').filter(Boolean);
    else if (a === '--viewport' || a === '--viewports') opts.viewports = argv[++i].split(',').filter(Boolean);
    else if (a === '--concurrency') opts.concurrency = Math.max(1, Number(argv[++i]) || 2);
    else if (a === '--push') opts.push = true;
    else if (a === '--allow-alerts') opts.allowAlerts = true;
    else if (a === '--from') opts.from = path.resolve(argv[++i]);
  }
  if (!opts.all && !opts.changed && !opts.scenes) opts.all = true;
  return { cmd, opts };
}

function loadPlaywright() {
  for (const id of [process.env.PLAYWRIGHT_LOADER, process.env.PLAYWRIGHT_PATH, 'playwright-core', 'playwright'].filter(Boolean)) {
    try { return require(id); } catch { /* 继续查找 */ }
  }
  throw new Error('找不到 playwright-core，请设置 PLAYWRIGHT_PATH 或 PLAYWRIGHT_LOADER。');
}

function git(args, cwd = REPO_ROOT, allowFail = false) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (err) {
    if (allowFail) return '';
    throw err;
  }
}

function resolveTargetScenes(opts) {
  if (opts.scenes) {
    const wanted = new Set(opts.scenes);
    const list = CATALOG.scenes.filter(s => wanted.has(s.id));
    if (!list.length) throw new Error(`未找到匹配的场景 ID：${opts.scenes.join(', ')}`);
    return { mode: 'explicit', scenes: list, changedFiles: [] };
  }
  if (opts.all || !opts.changed) {
    return { mode: 'all', scenes: CATALOG.scenes, changedFiles: [] };
  }
  const diff1 = git(['diff', '--name-only', opts.base], REPO_ROOT, true).split('\n').filter(Boolean);
  const diff2 = git(['ls-files', '--others', '--exclude-standard'], REPO_ROOT, true).split('\n').filter(Boolean);
  const changed = [...new Set([...diff1, ...diff2])];
  if (!changed.length) {
    console.log('[ui-catalog] 未检测到相对基线的改动文件，默认无变更跳过（可用 --all 强制全量）。');
    return { mode: 'changed', scenes: [], changedFiles: [] };
  }
  const hitGlobal = changed.some(f => CATALOG.globalTriggers.includes(f));
  if (hitGlobal) {
    console.log(`[ui-catalog] 全量检查 ${CATALOG.scenes.length} 个场景，涉及 ${changed.filter(f => CATALOG.globalTriggers.includes(f)).join(', ')}`);
    return { mode: 'changed->all', scenes: CATALOG.scenes, changedFiles: changed };
  }
  const matched = CATALOG.scenes.filter(s => s.triggers.some(t => changed.includes(t)));
  console.log(`[ui-catalog] 增量命中 ${matched.length}/${CATALOG.scenes.length} 个受影响场景（改动文件 ${changed.length} 个）。`);
  return { mode: 'changed', scenes: matched, changedFiles: changed };
}

function pullBaseline(baselineDir) {
  const branch = CATALOG.baselineBranch || 'ui-baseline';
  fs.mkdirSync(baselineDir, { recursive: true });
  const remoteUrl = git(['remote', 'get-url', 'origin'], REPO_ROOT, true);
  if (!remoteUrl) {
    console.log('[ui-catalog] 未检测到 origin 远端，跳过拉取基线。');
    return false;
  }
  const remoteRef = git(['ls-remote', '--heads', remoteUrl, branch], REPO_ROOT, true);
  if (!remoteRef) {
    console.log(`[ui-catalog] 远端分支 origin/${branch} 尚不存在（首次建库模式）。`);
    return false;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'irogue-bl-pull-'));
  try {
    execFileSync('git', ['clone', '--depth=1', '--single-branch', '--branch', branch, remoteUrl, tmpDir], { stdio: 'inherit' });
    fs.mkdirSync(path.join(baselineDir, 'shots'), { recursive: true });
    for (const name of ['manifest.json', 'index.html']) {
      const src = path.join(tmpDir, name);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(baselineDir, name));
    }
    const srcShots = path.join(tmpDir, 'shots');
    if (fs.existsSync(srcShots)) {
      const existing = new Set(fs.readdirSync(path.join(baselineDir, 'shots')));
      const fresh = new Set(fs.readdirSync(srcShots));
      for (const f of fresh) {
        fs.copyFileSync(path.join(srcShots, f), path.join(baselineDir, 'shots', f));
      }
      for (const old of existing) {
        if (!fresh.has(old)) fs.unlinkSync(path.join(baselineDir, 'shots', old));
      }
    }
    console.log(`[ui-catalog] 已从 origin/${branch} 拉取最新基准画廊至 ${baselineDir}`);
    return true;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function tauntShieldMetrics(w, h) {
  const s = Math.min(1, h / 110);
  return { halfW: w / 2 + (5.5 * s + 2), topPeakY: -h / 2 - (9.5 * s + 1.5), botKeelY: h / 2 + (11 * s + 2.5) };
}

function rectGap(a, b) {
  const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h));
  if (dx < 0 && dy < 0) return Math.max(dx, dy);
  if (dx < 0) return dy;
  if (dy < 0) return dx;
  return Math.hypot(dx, dy);
}

function canvasBoxes(w, h, handCount = 8) {
  const l = computeLayout(w, h, handCount);
  const s = l.scale;
  const r = (x, y, ww, hh) => ({ x: x * s, y: y * s, w: ww * s, h: hh * s });
  const boxes = [];
  for (const [name, p] of [['canvas:drawPile', l.drawPile], ['canvas:discardPile', l.discardPile]]) {
    const minX = Math.min(p.x, p.x + p.width - 15), maxX = Math.max(p.x + p.width, p.x + p.width + 7);
    const minY = Math.min(p.y, p.y - 8), maxY = p.y + p.height;
    boxes.push({ name, ...r(minX, minY, maxX - minX, maxY - minY) });
  }
  boxes.push({ name: 'canvas:enemyIntent', ...r(l.enemyIntent.x, l.enemyIntent.y, l.enemyIntent.width, l.enemyIntent.height) });
  boxes.push({ name: 'canvas:controls', ...r(l.controls.x, l.controls.y, l.controls.width, l.controls.height) });
  boxes.push({ name: 'canvas:enemyHero', ...r(l.enemyHero.x - l.heroRadius - 6, l.enemyHero.y - l.heroRadius - 18, l.heroRadius * 2 + 12, l.heroRadius * 2 + 40) });
  boxes.push({ name: 'canvas:playerHero', ...r(l.playerHero.x - l.heroRadius - 6, l.playerHero.y - l.heroRadius - 18, l.heroRadius * 2 + 12, l.heroRadius * 2 + 40) });
  const compact = l.portrait || l.compactLandscape, sc = compact ? 0.84 : 1, bx = -(compact ? 37 : 43), by = l.heroRadius + 8;
  boxes.push({ name: 'canvas:playerArmorBadge', ...r(l.playerHero.x + bx - 12 * sc, l.playerHero.y + by - 17 * sc, 24 * sc, 33 * sc) });
  boxes.push({ name: 'canvas:playerHeroPowerLabel', ...r(l.heroPower.x - 26, l.heroPower.y + 25, 52, 14) });
  const tm = tauntShieldMetrics(l.unitWidth, l.unitHeight);
  l.enemySlots.forEach((pt, i) => boxes.push({ name: `canvas:enemySlot[${i}]`, ...r(pt.x - tm.halfW, pt.y + tm.topPeakY, tm.halfW * 2, tm.botKeelY - tm.topPeakY) }));
  l.playerSlots.forEach((pt, i) => boxes.push({ name: `canvas:playerSlot[${i}]`, ...r(pt.x - tm.halfW, pt.y + tm.topPeakY, tm.halfW * 2, tm.botKeelY - tm.topPeakY) }));
  l.hand.forEach((pose, i) => boxes.push({ name: `canvas:hand[${i}]`, ...r(pose.x - l.handWidth / 2, pose.y - l.handHeight / 2, l.handWidth, l.handHeight) }));
  return boxes;
}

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

/** 复用内置 esbuild 加载真实引擎 resolveBattleOutcome，生成非 Debug 合法战后领奖存档（确保房间新手引导真实触发）。 */
function makeRewardOnboardingActiveRecord(runRaw) {
  const esbuild = require('esbuild');
  const bundled = esbuild.buildSync({
    entryPoints: [path.join(APP_ROOT, 'src/engine/index.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
  });
  const mod = { exports: {} };
  new Function('exports', 'require', 'module', bundled.outputFiles[0].text)(mod.exports, require, mod);
  const run = JSON.parse(runRaw);
  const rewardRun = mod.exports.resolveBattleOutcome(run, 'player', {
    playerHp: Math.max(1, run.playerHp - 4),
    turns: 4,
    cardsPlayed: 8,
    encounteredCardIds: run.encounteredCardIds,
  });
  return JSON.stringify({
    version: 1,
    run: rewardRun,
    session: { screen: 'run', updatedAt: Date.now(), hintDismissed: true },
  });
}

/** 复用单张无头 Chromium 画布页完成 PNG -> WebP(0.90) 压缩与逐像素 Diff + 差异热力图渲染（零外部依赖）。 */
async function createImageProcessor(chromiumBrowser) {
  const ctx = await chromiumBrowser.newContext({ viewport: { width: 16, height: 16 } });
  const page = await ctx.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');
  return {
    async encodeAndDiff(pngBuf, baselineWebpPath) {
      const pngB64 = pngBuf.toString('base64');
      const baseB64 = baselineWebpPath && fs.existsSync(baselineWebpPath) ? fs.readFileSync(baselineWebpPath).toString('base64') : null;
      const res = await page.evaluate(async ({ pngB64, baseB64 }) => {
        const loadImg = (mime, b64) => new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = `data:${mime};base64,${b64}`;
        });
        const cur = await loadImg('image/png', pngB64);
        const c1 = document.createElement('canvas');
        c1.width = cur.naturalWidth; c1.height = cur.naturalHeight;
        const g1 = c1.getContext('2d', { willReadFrequently: true });
        g1.drawImage(cur, 0, 0);
        const webpDataUrl = c1.toDataURL('image/webp', 0.90);
        const webpB64 = webpDataUrl.slice(webpDataUrl.indexOf(',') + 1);

        if (!baseB64) return { webpB64, diffPercent: 0, diffWebpB64: null, isNew: true };
        const prev = await loadImg('image/webp', baseB64);
        const w = Math.max(c1.width, prev.naturalWidth), h = Math.max(c1.height, prev.naturalHeight);
        const c2 = document.createElement('canvas');
        c2.width = w; c2.height = h;
        const g2 = c2.getContext('2d', { willReadFrequently: true });
        g2.drawImage(prev, 0, 0);

        const cCur = document.createElement('canvas');
        cCur.width = w; cCur.height = h;
        const gCur = cCur.getContext('2d', { willReadFrequently: true });
        gCur.drawImage(cur, 0, 0);

        const d1 = gCur.getImageData(0, 0, w, h).data;
        const d2 = g2.getImageData(0, 0, w, h).data;
        const out = gCur.createImageData(w, h);
        let diffPx = 0;
        const totalPx = w * h;
        for (let i = 0; i < d1.length; i += 4) {
          const delta = Math.abs(d1[i] - d2[i]) + Math.abs(d1[i + 1] - d2[i + 1]) + Math.abs(d1[i + 2] - d2[i + 2]);
          if (delta > 36) {
            diffPx++;
            out.data[i] = 255; out.data[i + 1] = 46; out.data[i + 2] = 110; out.data[i + 3] = 255;
          } else {
            out.data[i] = Math.round(d1[i] * 0.35);
            out.data[i + 1] = Math.round(d1[i + 1] * 0.35);
            out.data[i + 2] = Math.round(d1[i + 2] * 0.35);
            out.data[i + 3] = 255;
          }
        }
        const diffPercent = (diffPx / Math.max(1, totalPx)) * 100;
        let diffWebpB64 = null;
        if (diffPercent >= 0.15) {
          const cd = document.createElement('canvas');
          cd.width = w; cd.height = h;
          cd.getContext('2d').putImageData(out, 0, 0);
          const du = cd.toDataURL('image/webp', 0.85);
          diffWebpB64 = du.slice(du.indexOf(',') + 1);
        }
        return { webpB64, diffPercent, diffWebpB64, isNew: false };
      }, { pngB64, baseB64 });
      return {
        webpBuf: Buffer.from(res.webpB64, 'base64'),
        diffPercent: res.diffPercent,
        diffBuf: res.diffWebpB64 ? Buffer.from(res.diffWebpB64, 'base64') : null,
        isNew: res.isNew,
      };
    },
    async close() { await ctx.close(); },
  };
}

/** 冻结页面无限循环动画（保留已完成入场的终态），避免旋转光轨与闪烁导致像素 Diff 噪音。 */
async function setMotionFrozen(page, freeze) {
  await page.evaluate(on => {
    const id = '__ui_catalog_freeze__';
    const existing = document.getElementById(id);
    if (!on) { existing?.remove(); return; }
    if (existing) return;
    const st = document.createElement('style');
    st.id = id;
    st.textContent = '*, *::before, *::after { animation-play-state: paused !important; transition-duration: 0s !important; caret-color: transparent !important; }';
    document.head.appendChild(st);
  }, freeze).catch(() => {});
}

const REQUIRED_SELECTOR_BY_SCENE = {
  'boot-splash': '.boot-splash',
  'loading-curtain': '.loading-curtain',
  'page-404': 'main a[href="/"]',
  'home-fresh': '.home-actions .launch:not(:has(small))',
  'home-saved': '.home-actions .launch small',
  'map-main': '.map-screen .map-node.reachable',
  'battle-full': '.app-shell .board-host canvas',
  'camp-main': '.camp-room .camp-choices',
  'camp-forge-result': '.forge-focus',
  'event-diagnostic': '.diagnostic-room',
  'market-main': '.market-room .market-card-grid',
  'lab-main': '.lab-room .lab-choices',
  'reward-draft': '.reward-stage .reward-grid .pack-card',
  'reward-onboarding': '.reward-stage .room-onboarding-toast',
  'reward-victory': '.report-triumph-banner',
  'puzzle-room': '.puzzle-room .puzzle-moves',
  'modal-run-setup': '.setup-panel .setup-footer',
  'modal-settings': '.setting-info-popover',
  'modal-codex': '.codex-grid .codex-detail',
  'modal-codex-empty': '.codex-empty',
  'modal-gallery': '.gallery-panel .archive-grid',
  'modal-gallery-empty': '.gallery-panel .archive-empty',
  'modal-guide': '.guide-panel',
  'modal-deck': '.inspect-body .deck-grid',
  'modal-card-inspect': '.inspect-panel .rules-card[data-kind="card"]',
  'battle-preview': '.hover-preview',
  'vs-boss': '.vs-transition',
  'boss-cutscene': '.boss-cutscene',
  'battle-mulligan': '.mulligan-panel .mulligan-choice.replacing',
  'battle-opening-hand': '.battle-hint',
  'battle-enemy-turn': '.battle-status',
  'battle-advisor': '.advisor-panel',
  'battle-load-popover': '.load-popover',
  'battle-combat-log': '.combat-log',
  'battle-relic-modal': '.relic-overview-list, .inspect-panel .rules-card[data-kind="relic"]',
  'modal-confirm-compact': '.modal-panel.compact',
  'modal-save-export': '.save-transfer-modal',
  'modal-install-guide': '.install-guide-modal',
  'modal-legacy-domain': '.legacy-domain-modal',
  'debug-panel-perf': '.debug-drawer',
};

/** 通用几何红线 + 可选跨层 DOM × Canvas 审计。 */
async function runPageAudit(page, scene, vp, runtimeErrors) {
  const issues = [];
  for (const err of runtimeErrors) issues.push({ severity: 'P0', msg: `运行时异常：${err}` });

  const reqSel = REQUIRED_SELECTOR_BY_SCENE[scene.id];
  if (!reqSel) throw new Error(`场景 ${scene.id} 缺少目标界面断言`);
  if (reqSel) {
    const ok = await page.evaluate(sel => {
      for (const el of document.querySelectorAll(sel)) {
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return true;
      }
      return false;
    }, reqSel).catch(() => false);
    if (!ok) issues.push({ severity: 'P0', msg: `目标界面未成功打开：缺少可见元素 ${reqSel}` });
  }

  if (scene.id === 'modal-codex-empty') {
    const reachable = await page.locator('.codex-empty button').evaluate(el => {
      const rect = el.getBoundingClientRect(), area = el.closest('.codex-grid').getBoundingClientRect();
      return rect.top >= area.top && rect.bottom <= area.bottom;
    });
    if (!reachable) issues.push({ severity: 'P1', msg: '图鉴清空筛选按钮超出可视范围' });
  }
  if (scene.id === 'puzzle-room') {
    const namesFit = await page.locator('.puzzle-card-name').evaluateAll(names =>
      names.length > 0 && names.every(n => n.scrollWidth <= n.clientWidth + 1));
    if (!namesFit) issues.push({ severity: 'P1', msg: '残局卡牌名称被截断' });
  }
  if (scene.id === 'battle-mulligan') {
    const layout = await page.locator('.mulligan-body').evaluate(body => {
      const cards = [...body.querySelectorAll('.mulligan-choice .game-card')];
      return {
        overflow: body.scrollHeight - body.clientHeight,
        portrait: cards.length === 3 && cards.every(card => card.offsetHeight >= card.offsetWidth * 1.25),
      };
    });
    if (!layout.portrait) issues.push({ severity: 'P1', msg: '起手牌未完整显示为三张竖卡' });
    if (layout.overflow > 1) issues.push({ severity: 'P1', msg: `起手调度需滚动 ${layout.overflow}px` });
  }

  const base = await page.evaluate(() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const overflowX = Math.max(0, document.documentElement.scrollWidth - vw);
    const brokenImgs = [...document.querySelectorAll('img')]
      .filter(img => {
        const r = img.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return false;
        let clipTop = 0, clipLeft = 0, clipRight = vw, clipBottom = vh;
        const modal = img.closest('.modal-panel');
        if (modal) {
          const mr = modal.getBoundingClientRect();
          clipTop = Math.max(clipTop, mr.top);
          clipLeft = Math.max(clipLeft, mr.left);
          clipRight = Math.min(clipRight, mr.right);
          clipBottom = Math.min(clipBottom, mr.bottom);
        }
        const inView = r.bottom > clipTop + 2 && r.top < clipBottom - 2 && r.right > clipLeft + 2 && r.left < clipRight - 2;
        if (img.getAttribute('loading') === 'lazy' && !inView && !img.complete) return false;
        return !img.complete || img.naturalWidth === 0;
      })
      .map(img => img.getAttribute('src') || 'img');

    const clippedModals = [];
    for (const m of document.querySelectorAll('.modal-panel, .battle-hint, .load-popover, .room-onboarding-toast')) {
      const st = getComputedStyle(m);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) continue;
      const r = m.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.left < -2 || r.top < -2 || r.right > vw + 2 || r.bottom > vh + 2) {
        clippedModals.push(`${m.className.split(' ')[0] || 'panel'} ${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)} in ${vw}x${vh}`);
      }
      if (m.matches('.battle-hint, .load-popover, .room-onboarding-toast') && m.scrollWidth > m.clientWidth + 3) {
        clippedModals.push(`浮层内容横向溢出：${m.className.split(' ')[0]} (${m.scrollWidth}>${m.clientWidth})`);
      }
      // Check fixed modal action footers or half-clipped action buttons inside modal panel
      for (const act of m.querySelectorAll('footer button, .install-guide-actions button, .confirm-actions button, .battle-hint-close, .battle-hint-guide')) {
        const br = act.getBoundingClientRect();
        if (!br.width || !br.height) continue;
        if (br.top < r.bottom && br.bottom > r.bottom - 2 && !m.matches('.battle-hint, .room-onboarding-toast')) {
          clippedModals.push(`弹窗底部按钮被裁切：${act.textContent?.trim() || 'button'} (${Math.round(br.bottom)}>${Math.round(r.bottom)})`);
        }
        if (br.right > r.right + 2 || br.right > vw + 2) {
          clippedModals.push(`浮层按钮越界：${act.textContent?.trim() || act.getAttribute('aria-label') || 'button'} (${Math.round(br.right)}>${Math.round(r.right)})`);
        }
      }
    }

    const crowdedBtns = [];
    const seenCrowded = new Set();
    // 使用真实文本节点 Range 测量按钮与徽章字形边界，彻底排除 ::after 扫光伪元素假阳性，并覆盖按钮内子节点文字截断。
    for (const btn of document.querySelectorAll('button, [role="tab"], .badge, .pill, .chip')) {
      const st = getComputedStyle(btn);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) continue;
      if (btn.closest('.sr-only, .keyboard-discard, [aria-hidden="true"], .debug-bar, .debug-drawer, .debug-perf-hud, .puzzle-nav')) continue;
      const r = btn.getBoundingClientRect();
      if (r.width < 12 || r.height < 12 || r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue;
      const bL = r.left + (parseFloat(st.borderLeftWidth) || 0);
      const bR = r.right - (parseFloat(st.borderRightWidth) || 0);
      const bB = r.bottom - (parseFloat(st.borderBottomWidth) || 0);
      const tw = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
      let tn;
      while ((tn = tw.nextNode())) {
        const txt = (tn.nodeValue || '').replace(/\s+/g, ' ').trim();
        if (!txt) continue;
        const p = tn.parentElement;
        if (!p) continue;
        const pst = getComputedStyle(p);
        if (pst.display === 'none' || pst.visibility === 'hidden' || parseFloat(pst.opacity) < 0.05) continue;
        const rng = document.createRange();
        rng.selectNodeContents(tn);
        const rr = rng.getBoundingClientRect();
        if (rr.width < 1 || rr.height < 1) continue;
        const clipsX = (pst.overflowX === 'hidden' || pst.overflowX === 'clip') && pst.whiteSpace === 'nowrap' && p.scrollWidth > p.clientWidth + 2;
        const availW = p.clientWidth - (parseFloat(pst.paddingLeft) || 0) - (parseFloat(pst.paddingRight) || 0);
        const isEllipsis = clipsX && rr.width > availW - 1;
        const overOwnX = rr.right > bR + 2.5 || rr.left < bL - 2.5;
        const overOwnY = rr.bottom > bB + 2.5;
        if (isEllipsis || overOwnX || overOwnY) {
          const label = txt.slice(0, 18);
          if (!seenCrowded.has(label)) {
            seenCrowded.add(label);
            crowdedBtns.push(`${label}(${Math.round(rr.width)}>${Math.round(r.width)})`);
          }
          break;
        }
      }
    }

    const layoutAnomalies = [];
    const isVis = el => {
      if (!el) return false;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    // 1. 左对齐网格按钮继承居中定位导致文字悬空偏移
    for (const btn of document.querySelectorAll('.loadout-choice, .challenge-options button, .settings-guide-btn')) {
      if (!isVis(btn)) continue;
      const st = getComputedStyle(btn);
      const r = btn.getBoundingClientRect();
      const kids = [...btn.children].filter(isVis);
      if (st.textAlign === 'left' && st.justifyContent === 'center' && kids.length) {
        const minL = Math.min(...kids.map(k => k.getBoundingClientRect().left));
        const offset = Math.round(minL - (r.left + (parseFloat(st.borderLeftWidth) || 0) + (parseFloat(st.paddingLeft) || 0)));
        if (offset > 8) layoutAnomalies.push(`左对齐按钮被居中偏移 +${offset}px：${btn.textContent?.trim().slice(0, 16)}`);
      }
    }
    // 2. 出征配置模块粘连、页签贴边与每日种子半宽裁切
    const arch = document.querySelector('.architects');
    const loadout = document.querySelector('.loadout-picker');
    if (isVis(arch) && isVis(loadout)) {
      const gap = Math.round(loadout.getBoundingClientRect().top - arch.getBoundingClientRect().bottom);
      if (gap < 4) layoutAnomalies.push(`流派栏与开局配置栏间距过小 (${gap}px)`);
    }
    const modeTabs = document.querySelector('.setup-mode-tabs');
    const setupModal = modeTabs?.closest('.modal-panel');
    if (isVis(modeTabs) && isVis(setupModal)) {
      const lg = Math.round(modeTabs.getBoundingClientRect().left - setupModal.getBoundingClientRect().left);
      if (lg <= 2) layoutAnomalies.push(`出征模式切换栏紧贴弹窗边框 (${lg}px)`);
    }
    const dailyCard = document.querySelector('.daily-challenge-card');
    const setupScroll = dailyCard?.closest('.setup-scroll');
    if (isVis(dailyCard) && isVis(setupScroll)) {
      const ss = getComputedStyle(setupScroll);
      const innerW = setupScroll.getBoundingClientRect().width - (parseFloat(ss.paddingLeft) || 0) - (parseFloat(ss.paddingRight) || 0);
      const dw = dailyCard.getBoundingClientRect().width;
      if (innerW > 420 && dw < innerW * 0.85) layoutAnomalies.push(`每日种子卡片未跨满宽 (${Math.round(dw)}/${Math.round(innerW)}px)`);
    }
    // 3. 领奖页顶部收益指引条在竖屏/桌面未占满 100% 容器宽
    const guideBar = document.querySelector('.reward-stage .reward-guide-bar');
    const rewardStage = guideBar?.closest('.reward-stage');
    const isShortLandscape = vh <= 520 && vw > vh;
    if (isVis(guideBar) && isVis(rewardStage) && !isShortLandscape) {
      const rs = getComputedStyle(rewardStage);
      const innerW = rewardStage.getBoundingClientRect().width - (parseFloat(rs.paddingLeft) || 0) - (parseFloat(rs.paddingRight) || 0);
      const gw = guideBar.getBoundingClientRect().width;
      if (innerW > 280 && gw < innerW * 0.92) layoutAnomalies.push(`领奖顶部指引条未撑满宽度 (${Math.round(gw)}/${Math.round(innerW)}px)`);
    }
    // 4. 卡牌稀有度宝石压住标题 & 玩法图解迷你卡名横向截断
    for (const card of document.querySelectorAll('.game-card')) {
      if (!isVis(card)) continue;
      const gem = card.querySelector('.rarity-gem');
      const h3 = card.querySelector('h3');
      if (isVis(gem) && isVis(h3)) {
        const gr = gem.getBoundingClientRect(), hr = h3.getBoundingClientRect();
        if (Math.min(gr.bottom, hr.bottom) - Math.max(gr.top, hr.top) > 1) {
          layoutAnomalies.push(`稀有度宝石与卡名重叠：${h3.textContent?.trim()}`);
        }
      }
    }
    for (const mn of document.querySelectorAll('.mini-name')) {
      if (isVis(mn) && mn.scrollWidth > mn.clientWidth + 2) {
        layoutAnomalies.push(`图解迷你卡名截断：${mn.textContent?.trim()}(${mn.scrollWidth}>${mn.clientWidth})`);
      }
    }
    // 5. 排障残局底部随从卡数值条基线对齐
    const puzzleStats = [...document.querySelectorAll('.puzzle-moves button:not(.puzzle-skill) > span')].filter(isVis);
    if (puzzleStats.length >= 2) {
      const tops = puzzleStats.map(s => s.getBoundingClientRect().top);
      const diff = Math.round(Math.max(...tops) - Math.min(...tops));
      if (diff > 5) layoutAnomalies.push(`残局随从卡数值条基线不齐 (差 ${diff}px)`);
    }
    // 6. 房间级新手引导条宽度饱满且零遮挡页面按钮，右上角工具栏不遮挡标题或卡牌
    const roomToast = document.querySelector('.room-onboarding-toast');
    if (isVis(roomToast)) {
      const tr = roomToast.getBoundingClientRect();
      const parentW = roomToast.parentElement ? roomToast.parentElement.getBoundingClientRect().width : vw;
      if (parentW > 240 && tr.width < parentW * 0.85) {
        layoutAnomalies.push(`房间新手引导条宽度异常收缩 (${Math.round(tr.width)}/${Math.round(parentW)}px)`);
      }
      for (const b of document.querySelectorAll('button')) {
        if (!isVis(b) || roomToast.contains(b) || b.closest('.debug-bar, .debug-drawer, .room-toolbar')) continue;
        const br = b.getBoundingClientRect();
        const ox = Math.min(tr.right, br.right) - Math.max(tr.left, br.left);
        const oy = Math.min(tr.bottom, br.bottom) - Math.max(tr.top, br.top);
        if (ox > 6 && oy > 6) {
          layoutAnomalies.push(`房间新手引导条遮挡按钮 "${(b.textContent || '').trim().slice(0, 16)}" (${Math.round(ox)}x${Math.round(oy)}px)`);
          break;
        }
      }
    }
    // 7. 战内战术参谋或负载说明展开时不得与 .battle-hint 叠字重叠
    const activeBattleHint = document.querySelector('.battle-hint');
    if (isVis(activeBattleHint)) {
      const hr = activeBattleHint.getBoundingClientRect();
      for (const ov of document.querySelectorAll('.advisor-panel, .load-popover')) {
        if (!isVis(ov)) continue;
        const or = ov.getBoundingClientRect();
        const ox = Math.min(hr.right, or.right) - Math.max(hr.left, or.left);
        const oy = Math.min(hr.bottom, or.bottom) - Math.max(hr.top, or.top);
        if (ox > 6 && oy > 6) {
          layoutAnomalies.push(`战内提示条与 ${ov.className.split(' ')[0]} 叠层重叠 (${Math.round(ox)}x${Math.round(oy)}px)`);
        }
      }
    }
    const roomToolbar = document.querySelector('.room-toolbar');
    if (isVis(roomToolbar)) {
      const tr = roomToolbar.getBoundingClientRect();
      for (const target of document.querySelectorAll('.room-screen h1, .room-screen h2, .room-screen .game-card')) {
        if (!isVis(target)) continue;
        const br = target.getBoundingClientRect();
        const ox = Math.min(tr.right, br.right) - Math.max(tr.left, br.left);
        const oy = Math.min(tr.bottom, br.bottom) - Math.max(tr.top, br.top);
        if (ox > 4 && oy > 4) {
          layoutAnomalies.push(`.room-toolbar 遮挡页面内容 "${(target.textContent || '').trim().slice(0, 16)}" (${Math.round(ox)}x${Math.round(oy)}px)`);
          break;
        }
      }
    }

    return { overflowX, brokenImgs, clippedModals, crowdedBtns, layoutAnomalies };
  });

  if (base.overflowX > 2) issues.push({ severity: 'P1', msg: `页面横向溢出 +${base.overflowX}px` });
  if (base.brokenImgs.length) issues.push({ severity: 'P0', msg: `存在破损图片：${base.brokenImgs.slice(0, 3).join(', ')}` });
  for (const cm of base.clippedModals) issues.push({ severity: 'P1', msg: `弹窗越界裁切：${cm}` });
  for (const cb of base.crowdedBtns.slice(0, 3)) issues.push({ severity: 'P1', msg: `单行按钮文字溢出：${cb}` });
  for (const la of base.layoutAnomalies.slice(0, 5)) issues.push({ severity: 'P1', msg: `布局回归异常：${la}` });

  if (scene.crossLayer === 'loading') {
    const la = await page.evaluate(() => {
      const vis = sel => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return null;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        const cx = Math.min(window.innerWidth - 1, Math.max(1, r.left + r.width / 2));
        const cy = Math.min(window.innerHeight - 1, Math.max(1, r.top + r.height / 2));
        const stack = document.elementsFromPoint(cx, cy);
        const cIdx = stack.findIndex(n => n.classList?.contains('loading-curtain'));
        const sIdx = stack.findIndex(n => n === el || el.contains(n));
        return { x: r.left, y: r.top, w: r.width, h: r.height, aboveCurtain: sIdx !== -1 && (cIdx === -1 || sIdx < cIdx), text: el.textContent?.trim().slice(0, 20) };
      };
      return {
        curtain: vis('.loading-curtain'), console: vis('.loading-console'),
        hudBar: vis('.hud-bar'), compactHud: vis('.compact-hud'), status: vis('.battle-status'),
        mobileStrip: vis('.hud-mobile-status-strip'), compactStrip: vis('.compact-status-strip'),
        vw: window.innerWidth, vh: window.innerHeight,
      };
    });
    if (!la.curtain) {
      issues.push({ severity: 'P1', msg: '未能捕获到 LoadingCurtain 瞬态幕布' });
    } else {
      for (const k of ['hudBar', 'compactHud', 'status', 'mobileStrip', 'compactStrip']) {
        if (la[k]?.aboveCurtain) issues.push({ severity: 'P0', msg: `HUD "${k}" (${la[k].text || ''}) 穿透绘制在 LoadingCurtain 上方` });
      }
      if (la.console && (la.console.y < 8 || la.console.y + la.console.h > la.vh - 8 || la.console.x < 8 || la.console.x + la.console.w > la.vw - 8)) {
        issues.push({ severity: 'P1', msg: `加载控制台贴边越界：y=${la.console.y.toFixed(0)}..${(la.console.y + la.console.h).toFixed(0)}/${la.vh}` });
      }
    }
  }

  if (scene.crossLayer === 'battle') {
    const handCount = scene.handCount ?? 8;
    const layout = computeLayout(vp.width, vp.height, handCount);
    // 通用形态不变式：强制手牌与随从纵横比及手牌插画区最小高度，拦截“不重叠但压扁”的畸变。
    const handRatio = layout.handHeight / layout.handWidth;
    const minHandRatio = layout.compactLandscape ? 1.3 : 1.38;
    if (handRatio < minHandRatio) {
      issues.push({ severity: 'P0', msg: `手牌纵横比畸变压扁：${layout.handWidth.toFixed(0)}×${layout.handHeight.toFixed(0)} (ratio=${handRatio.toFixed(2)} < ${minHandRatio})` });
    }
    const handArtHeight = Math.max(12, Math.min(layout.handHeight * 0.35, layout.handHeight - (layout.handHeight < 130 ? 82 : 98)));
    if (!layout.compactLandscape && handArtHeight < 28) {
      issues.push({ severity: 'P0', msg: `手牌插画区被压扁至 ${handArtHeight.toFixed(1)}px (< 28px)` });
    }
    const unitRatio = layout.unitHeight / layout.unitWidth;
    if (unitRatio < 1.18) {
      issues.push({ severity: 'P0', msg: `场上随从纵横比压扁：${layout.unitWidth.toFixed(0)}×${layout.unitHeight.toFixed(0)} (ratio=${unitRatio.toFixed(2)} < 1.18)` });
    }

    // 全量自动枚举战场上方可见非全屏 DOM 浮层（不再依赖手写白名单，新增浮层自动受检）。
    const domBoxes = await page.evaluate(() => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const out = [];
      const recordedEls = [];
      const add = (name, el, extra = {}) => {
        if (!el || recordedEls.includes(el)) return;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return;
        const r = el.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) return;
        recordedEls.push(el);
        out.push({ name, x: r.left, y: r.top, w: r.width, h: r.height, text: el.textContent?.trim().slice(0, 20), ...extra });
      };
      add('dom:hudBar', document.querySelector('.hud-bar'));
      add('dom:compactCapsule', document.querySelector('.compact-capsule'));
      document.querySelectorAll('.hud-mobile-status-strip > *').forEach((el, i) => add(`dom:mobilePill[${i}]`, el, { isPill: true, checkEdge: true }));
      document.querySelectorAll('.compact-status-strip > *').forEach((el, i) => add(`dom:compactPill[${i}]`, el, { isPill: true, checkEdge: true }));
      add('dom:advisorFab', document.querySelector('.advisor-badge, .advisor-fab, .tactical-advisor-fab'));
      add('dom:battleStatus', document.querySelector('.battle-status'), { isOverlay: true, checkEdge: true });
      add('dom:battleHint', document.querySelector('.battle-hint'), { isHint: true, checkEdge: true });
      add('dom:enemyReveal', document.querySelector('.enemy-reveal'), { isReveal: true, checkEdge: true });
      add('dom:historyRail', document.querySelector('.history-rail'), { isOverlay: true });

      const skipContainers = new Set(['battle-hud', 'compact-hud', 'hud-mobile-status-strip', 'compact-status-strip', 'board-host', 'app', 'sr-only', 'keyboard-discard', 'boot-splash', 'loading-curtain']);
      for (const el of document.querySelectorAll('#root *')) {
        if (recordedEls.some(parent => parent === el || parent.contains(el))) continue;
        const st = getComputedStyle(el);
        if (st.position !== 'absolute' && st.position !== 'fixed') continue;
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) continue;
        if ([...el.classList].some(c => skipContainers.has(c))) continue;
        if (el.closest('.modal-layer, .combat-log, .advisor-panel, .debug-drawer, .hover-card-overlay, .emote-shade')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 14 || r.height < 14 || (r.width > vw * 0.9 && r.height > vh * 0.9)) continue;
        const cls = [...el.classList][0] || el.tagName.toLowerCase();
        add(`dom:auto(${cls})`, el, { isOverlay: true, checkEdge: true });
      }
      return out;
    });
    if (scene.id === 'battle-enemy-turn' && !domBoxes.some(d => d.name === 'dom:battleStatus')) {
      issues.push({ severity: 'P1', msg: '敌方回合场景未能捕获到可见结算条 .battle-status' });
    }
    const cBoxes = canvasBoxes(vp.width, vp.height, handCount);
    const minTopEdge = layout.compactLandscape ? 3 : 6;
    for (const d of domBoxes) {
      if (!d.checkEdge) continue;
      if (d.y < minTopEdge) issues.push({ severity: 'P1', msg: `${d.name}(${d.text}) 紧贴顶沿 ${d.y.toFixed(1)}px` });
      if (d.x < 4) issues.push({ severity: 'P1', msg: `${d.name}(${d.text}) 紧贴左沿 ${d.x.toFixed(1)}px` });
      if (d.x + d.w > vp.width - 4) issues.push({ severity: 'P1', msg: `${d.name}(${d.text}) 贴近右沿` });
    }
    const bars = domBoxes.filter(d => d.name === 'dom:hudBar' || d.name === 'dom:compactCapsule');
    const floating = domBoxes.filter(d => d.isPill || d.isOverlay || d.isHint || d.isReveal);
    for (const bar of bars) for (const item of floating) {
      const g = rectGap(bar, item);
      const minGap = item.isPill ? 8 : 4;
      if (g < minGap) issues.push({ severity: g < 0 ? 'P0' : 'P1', msg: `DOM×DOM ${g < 0 ? '重叠' : '过近'}：${item.name}(${item.text}) 与 ${bar.name} 间距 ${g.toFixed(1)}px` });
    }
    for (let i = 0; i < floating.length; i++) {
      for (let j = i + 1; j < floating.length; j++) {
        const a = floating[i], b = floating[j];
        if (a.isPill && b.isPill) continue;
        const g = rectGap(a, b);
        if (g < 4) issues.push({ severity: g < 0 ? 'P0' : 'P1', msg: `浮层×浮层 ${g < 0 ? '重叠' : '过近'}：${a.name}(${a.text}) vs ${b.name}(${b.text}) 间距 ${g.toFixed(1)}px` });
      }
    }
    for (const d of domBoxes) {
      for (const c of cBoxes) {
        if (c.name === 'canvas:playerArmorBadge' || c.name === 'canvas:playerHeroPowerLabel') continue;
        if (d.name === 'dom:advisorFab' && (c.name === 'canvas:playerHero' || c.name.startsWith('canvas:hand'))) continue;
        if (d.isHint && (c.name.startsWith('canvas:enemySlot') || c.name.startsWith('canvas:playerSlot'))) continue;
        if (d.isReveal && (c.name.startsWith('canvas:enemySlot') || c.name.startsWith('canvas:playerSlot'))) continue;
        const g = rectGap(d, c);
        const minGap = d.name === 'dom:battleStatus' && layout.compactLandscape ? 4 : d.isHint || d.isReveal ? 2 : 8;
        if (g < minGap) {
          if (d.name === 'dom:compactCapsule' && c.name.startsWith('canvas:hand') && g >= 0) continue;
          if (d.name === 'dom:historyRail' && (c.name.startsWith('canvas:hand') || c.name.startsWith('canvas:enemySlot') || c.name.startsWith('canvas:playerSlot')) && g >= 0) continue;
          issues.push({ severity: g < 0 ? 'P0' : 'P1', msg: `DOM×Canvas ${g < 0 ? '重叠' : '过近'}：${d.name}(${d.text || ''}) vs ${c.name} 间距 ${g.toFixed(1)}px` });
        }
      }
    }
    const armorBox = cBoxes.find(c => c.name === 'canvas:playerArmorBadge');
    const powerBox = cBoxes.find(c => c.name === 'canvas:playerHeroPowerLabel');
    const advBox = domBoxes.find(d => d.name === 'dom:advisorFab');
    if (armorBox && powerBox && rectGap(armorBox, powerBox) < 8) issues.push({ severity: 'P0', msg: '护甲盾牌与英雄技能名间距不足 8px' });
    if (armorBox && advBox) {
      const visAdv = { x: advBox.x + 3, y: advBox.y + 3, w: Math.max(1, advBox.w - 6), h: Math.max(1, advBox.h - 6) };
      if (rectGap(armorBox, visAdv) < 4) issues.push({ severity: 'P1', msg: '护甲盾牌与战术星盘视觉环间距不足 4px' });
    }
  }
  return issues;
}

function makeCtxOpts(vp) {
  return vp.mobile
    ? { viewport: { width: vp.width, height: vp.height }, isMobile: true, hasTouch: true, deviceScaleFactor: vp.deviceScaleFactor, userAgent: UA_IOS }
    : { viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.deviceScaleFactor };
}

function settingsJson(alwaysBoot = false, autoResume = true) {
  return JSON.stringify({
    autoResume, alwaysShowBootSplash: alwaysBoot,
    voiceEnabled: false, sfxEnabled: false, bgmEnabled: false, tacticalAdvisorEnabled: true,
  });
}

const DISMISSED_HINT = JSON.stringify({ version: 1, shownCount: 3, lastShownAt: 1797000000000, dismissedForever: true });

async function openDebugTab(page, tabName) {
  const drawer = page.locator('.debug-drawer');
  if (!(await drawer.isVisible().catch(() => false))) {
    await page.locator('.debug-fab').click({ timeout: 4000 });
    await sleep(250);
  }
  await page.locator('.debug-tabs button', { hasText: tabName }).click({ timeout: 3000 });
  await sleep(180);
}

async function clickFirstVisible(page, selectors, timeout = 3000) {
  for (const sel of selectors) {
    const loc = page.locator(sel);
    const n = await loc.count().catch(() => 0);
    for (let i = 0; i < n; i++) {
      const item = loc.nth(i);
      if (await item.isVisible().catch(() => false)) {
        await item.click({ timeout });
        return true;
      }
    }
  }
  return false;
}

async function closeTopModal(page) {
  for (let i = 0; i < 3; i++) {
    const closeBtn = page.locator('.modal-panel .modal-close, .modal-panel button[aria-label*="关闭"]').last();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ timeout: 2000 }).catch(() => {});
      await sleep(220);
    } else break;
  }
}

/** 采集单个视口所需的全部目标场景（按上下文分组复用，提速 3-4 倍且隔离副作用）。 */
async function captureViewport({ vp, targetScenes, url, baseSeed, fullSeed, rewardOnboardingActive, browser, imgProc, outDir, baselineDir }) {
  const want = new Set(targetScenes.map(s => s.id));
  const sceneById = Object.fromEntries(targetScenes.map(s => [s.id, s]));
  const results = [];

  async function shoot(sceneId, page, runtimeErrors, freeze = true, hideDebugBar = false) {
    const scene = sceneById[sceneId];
    if (!scene) return;
    if (hideDebugBar) {
      await page.evaluate(() => {
        const b = document.querySelector('.debug-bar');
        if (b) b.style.display = 'none';
      }).catch(() => {});
    }
    if (freeze) await setMotionFrozen(page, true);
    await sleep(120);
    const issues = await runPageAudit(page, scene, vp, runtimeErrors);
    const pngBuf = await page.screenshot({ type: 'png' });
    if (freeze) await setMotionFrozen(page, false);
    if (hideDebugBar) {
      await page.evaluate(() => {
        const b = document.querySelector('.debug-bar');
        if (b) b.style.display = '';
      }).catch(() => {});
    }
    const filename = `${sceneId}__${vp.id}.webp`;
    const baselineShot = path.join(baselineDir, 'shots', filename);
    const { webpBuf, diffPercent, diffBuf, isNew } = await imgProc.encodeAndDiff(pngBuf, baselineShot);

    const outShot = path.join(outDir, 'shots', filename);
    fs.writeFileSync(outShot, webpBuf);
    let diffImage = null;
    if (diffBuf) {
      fs.writeFileSync(path.join(outDir, 'diffs', filename), diffBuf);
      diffImage = `diffs/${filename}`;
    }
    let baselineImage = null;
    if (!isNew && fs.existsSync(baselineShot)) {
      fs.copyFileSync(baselineShot, path.join(outDir, 'baseline', filename));
      baselineImage = `baseline/${filename}`;
    }
    const status = isNew ? 'new' : diffPercent >= 0.15 ? 'changed' : 'pass';
    results.push({
      sceneId, title: scene.title, group: scene.group, groupLabel: scene.groupLabel,
      components: scene.components, viewport: vp.id, viewportLabel: vp.label,
      image: `shots/${filename}`, baselineImage, diffImage,
      diffPercent: Number(diffPercent.toFixed(3)), status, bytes: webpBuf.length, issues,
    });
    runtimeErrors.length = 0;
  }

  async function withPage(initFn, targetUrl, fn, opts = {}) {
    const ctx = await browser.newContext(makeCtxOpts(vp));
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(String(e.message || e)));
    page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 120)); });
    if (opts.routeBoardDelay) {
      await page.route('**/BoardApp-*.js', async route => { await sleep(5000); await route.continue().catch(() => {}); });
    }
    if (initFn) await page.addInitScript(initFn, opts.initArg);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    if (!opts.keepBootSplash) {
      await page.locator('.boot-splash').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    }
    try {
      await fn(page, errs);
    } catch (error) {
      // 采集失败时保留实际屏幕和页面错误，区分交互超时、战场加载失败和脚本选错界面。
      const shot = path.join(outDir, `failure-${vp.id}.png`);
      await page.screenshot({ path: shot, timeout: 4000 }).catch(e => console.warn(e.message));
      throw new Error(`${vp.id} 采集失败，截图 ${shot}，页面错误 ${JSON.stringify(errs)}`, { cause: error });
    } finally {
      await ctx.close();
    }
  }

  // 组 1：独立瞬态（boot-splash / loading-curtain / page-404 / modal-install-guide）
  if (want.has('boot-splash')) {
    await withPage(({ s, h }) => { localStorage.setItem('irogue.settings.v3', s); localStorage.setItem('irogue.mobileInstallHint.v1', h); },
      url, async (page, errs) => { await sleep(350); await shoot('boot-splash', page, errs, false); },
      { keepBootSplash: true, initArg: { s: settingsJson(true, false), h: DISMISSED_HINT } });
  }
  if (want.has('loading-curtain')) {
    await withPage(({ s, h, r, se }) => {
      localStorage.setItem('irogue.settings.v3', s); localStorage.setItem('irogue.mobileInstallHint.v1', h);
      localStorage.setItem('irogue.run.v3', r); localStorage.setItem('irogue.session.v1', se);
    }, url, async (page, errs) => { await sleep(1100); await shoot('loading-curtain', page, errs, false); },
    { routeBoardDelay: true, initArg: { s: settingsJson(false, true), h: DISMISSED_HINT, r: fullSeed.runRaw, se: fullSeed.sessRaw } });
  }
  if (want.has('page-404')) {
    const u404 = new URL('404.html', url).toString();
    await withPage(null, u404, async (page, errs) => { await sleep(350); await shoot('page-404', page, errs); });
  }
  if (want.has('modal-install-guide')) {
    await withPage(({ s }) => { localStorage.setItem('irogue.settings.v3', s); localStorage.removeItem('irogue.mobileInstallHint.v1'); },
      url, async (page, errs) => {
        await sleep(1100);
        if (!(await page.locator('.install-guide-modal').isVisible().catch(() => false))) {
          await page.locator('button[aria-label*="全屏"]').first().click({ timeout: 2000 }).catch(() => {});
          await sleep(400);
        }
        await shoot('modal-install-guide', page, errs);
      }, { initArg: { s: settingsJson(false, false) } });
  }
  if (want.has('modal-legacy-domain')) {
    const migrateUrl = new URL(url);
    migrateUrl.searchParams.set('preview-migrate', '1');
    await withPage(({ s, h }) => { localStorage.setItem('irogue.settings.v3', s); localStorage.setItem('irogue.mobileInstallHint.v1', h); },
      migrateUrl.toString(), async (page, errs) => {
        await sleep(500);
        await shoot('modal-legacy-domain', page, errs);
      }, { initArg: { s: settingsJson(false, false), h: DISMISSED_HINT } });
  }

  // 组 2：首页无存档 + 全部首页直达高频弹窗与残局
  const homeGroup = ['home-fresh', 'modal-run-setup', 'modal-settings', 'modal-save-export', 'modal-codex', 'modal-codex-empty', 'modal-gallery', 'modal-gallery-empty', 'modal-guide', 'puzzle-room'];
  if (homeGroup.some(id => want.has(id))) {
    await withPage(({ s, h }) => { localStorage.setItem('irogue.settings.v3', s); localStorage.setItem('irogue.mobileInstallHint.v1', h); },
      url, async (page, errs) => {
        await sleep(600);
        if (want.has('home-fresh')) await shoot('home-fresh', page, errs);
        if (want.has('modal-run-setup')) {
          await page.locator('button.primary.launch').first().click({ timeout: 4000 });
          await sleep(450);
          await shoot('modal-run-setup', page, errs);
          await closeTopModal(page);
        }
        if (want.has('modal-settings') || want.has('modal-save-export')) {
          await page.locator('button[aria-label="系统设置"]').first().click({ timeout: 4000 });
          await sleep(450);
          if (want.has('modal-settings')) {
            await page.locator('.setting-info-btn').first().click({ timeout: 2000 }).catch(() => {});
            await sleep(250);
            await shoot('modal-settings', page, errs);
            await page.keyboard.press('Escape').catch(() => {});
            await sleep(150);
          }
          if (want.has('modal-save-export')) {
            const btn = page.locator('.settings-transfer-actions button', { hasText: '导出存档码' });
            await btn.scrollIntoViewIfNeeded().catch(() => {});
            await btn.click({ timeout: 3000 });
            await sleep(350);
            await shoot('modal-save-export', page, errs);
          }
          await closeTopModal(page);
        }
        if (want.has('modal-codex') || want.has('modal-codex-empty')) {
          await page.locator('.codex-entry').first().click({ timeout: 4000 });
          await sleep(600);
          if (want.has('modal-codex')) await shoot('modal-codex', page, errs);
          if (want.has('modal-codex-empty')) {
            await page.locator('.codex-panel .filters input').first().fill('__no_match_zzz__');
            await sleep(250);
            await shoot('modal-codex-empty', page, errs);
          }
          await closeTopModal(page);
        }
        if (want.has('modal-gallery') || want.has('modal-gallery-empty')) {
          await page.locator('.gallery-entry').first().click({ timeout: 4000 });
          await sleep(600);
          if (want.has('modal-gallery')) await shoot('modal-gallery', page, errs);
          if (want.has('modal-gallery-empty')) {
            await page.locator('.gallery-panel input[type="search"]').first().fill('__no_match_zzz__');
            await sleep(250);
            await shoot('modal-gallery-empty', page, errs);
          }
          await closeTopModal(page);
        }
        if (want.has('modal-guide')) {
          await page.locator('.guide-entry').first().click({ timeout: 4000 });
          await sleep(550);
          await shoot('modal-guide', page, errs);
          await closeTopModal(page);
        }
        if (want.has('puzzle-room')) {
          await page.locator('.puzzle-entry').first().click({ timeout: 4000 });
          await sleep(650);
          await shoot('puzzle-room', page, errs);
        }
      }, { initArg: { s: settingsJson(false, false), h: DISMISSED_HINT } });
  }

  // 组 4：首页有存档 + 星图（抓一张节点 battle 之前的合法星图 run 快照）
  if (want.has('home-saved') || want.has('map-main')) {
    await withPage(({ s, h, r }) => {
      localStorage.setItem('irogue.settings.v3', s); localStorage.setItem('irogue.mobileInstallHint.v1', h);
      localStorage.setItem('irogue.run.v3', r); localStorage.removeItem('irogue.session.v1');
    }, url, async (page, errs) => {
      await sleep(550);
      if (want.has('home-saved')) await shoot('home-saved', page, errs);
      if (want.has('map-main')) {
        const resumeBtn = page.locator('button.primary.launch', { hasText: '继续征程' }).first();
        if (vp.mobile) await resumeBtn.tap({ timeout: 10000 });
        else await resumeBtn.click({ timeout: 10000 });
        await sleep(550);
        // 鼠标单击直接开战。手机用真实轻触，桌面用悬停，分别验证预览。
        const node = page.locator('.map-node.reachable').first();
        if (vp.mobile) await node.tap();
        else await node.hover();
        await page.locator(vp.mobile ? '.map-node-sheet' : '.node-preview').first().waitFor({ state: 'visible', timeout: 4000 });
        await sleep(300);
        await shoot('map-main', page, errs);
      }
    }, { initArg: { s: settingsJson(false, false), h: DISMISSED_HINT, r: baseSeed.mapRunRaw } });
  }

  // 组 5：起手换牌
  if (want.has('battle-mulligan')) {
    await withPage(({ s, h, r, se }) => {
      localStorage.setItem('irogue.settings.v3', s); localStorage.setItem('irogue.mobileInstallHint.v1', h);
      localStorage.setItem('irogue.run.v3', r); localStorage.setItem('irogue.session.v1', se);
    }, url, async (page, errs) => {
      const firstCard = page.locator('.mulligan-choice').first();
      await page.locator('.board-host canvas').first().waitFor({ state: 'visible', timeout: 15000 });
      await firstCard.waitFor({ state: 'visible', timeout: 12000 });
      if (vp.mobile) await firstCard.tap({ timeout: 10000 });
      else await firstCard.click({ timeout: 10000 });
      await sleep(450);
      await shoot('battle-mulligan', page, errs);
    }, { initArg: { s: settingsJson(false, true), h: DISMISSED_HINT, r: baseSeed.runRaw, se: baseSeed.openingSession } });
  }

  // 组 5B：开局常规 4 张手牌（含新手提示条，专门检验单卡正常比例与提示条落位）
  if (want.has('battle-opening-hand')) {
    const openSess = JSON.parse(baseSeed.sessRaw);
    openSess.hintDismissed = false;
    openSess.battleState.mulliganDone = true;
    await withPage(({ s, h, r, se }) => {
      localStorage.setItem('irogue.settings.v3', s); localStorage.setItem('irogue.mobileInstallHint.v1', h);
      localStorage.setItem('irogue.run.v3', r); localStorage.setItem('irogue.session.v1', se);
    }, url, async (page, errs) => {
      await page.locator('.battle-hint').waitFor({ state: 'visible', timeout: 15000 });
      await sleep(450);
      await shoot('battle-opening-hand', page, errs);
    }, { initArg: { s: settingsJson(false, true), h: DISMISSED_HINT, r: baseSeed.runRaw, se: JSON.stringify(openSess) } });
  }

  // 组 5C：非 Debug 真实战后领奖 + 房间新手引导条（防 ?debug=1 隐藏新手引导造成回归盲区）
  if (want.has('reward-onboarding')) {
    await withPage(({ s, h, act }) => {
      localStorage.setItem('irogue.settings.v3', s);
      localStorage.setItem('irogue.mobileInstallHint.v1', h);
      localStorage.removeItem('irogue.onboarding.v1');
      localStorage.setItem('irogue.active.v1', act);
    }, url, async (page, errs) => {
      await page.locator('.reward-stage .room-onboarding-toast').waitFor({ state: 'visible', timeout: 10000 });
      await sleep(450);
      await shoot('reward-onboarding', page, errs);
    }, { initArg: { s: settingsJson(false, true), h: DISMISSED_HINT, act: rewardOnboardingActive } });
  }

  // 组 6：满态高压战局 + 战内浮层与弹窗（轻预览 / 参谋 / 负载说明 / 战况记录 / 插件聚合 / 牌库 / 卡牌详情 / 敌方回合结算态）
  const battleGroup = ['battle-full', 'battle-preview', 'battle-advisor', 'battle-load-popover', 'battle-combat-log', 'battle-relic-modal', 'modal-deck', 'modal-card-inspect', 'battle-enemy-turn'];
  if (battleGroup.some(id => want.has(id))) {
    await withPage(({ s, h, r, se }) => {
      localStorage.setItem('irogue.settings.v3', s); localStorage.setItem('irogue.mobileInstallHint.v1', h);
      localStorage.setItem('irogue.run.v3', r); localStorage.setItem('irogue.session.v1', se);
    }, url, async (page, errs) => {
      await page.locator('.board-host canvas').first().waitFor({ state: 'visible', timeout: 15000 });
      await page.locator('.loading-curtain, .vs-transition').first().waitFor({ state: 'hidden', timeout: 15000 });
      await sleep(650);
      if (want.has('battle-full')) await shoot('battle-full', page, errs);
      if (want.has('battle-advisor')) {
        const badge = page.locator('.advisor-badge');
        await badge.click({ timeout: 8000 });
        await page.locator('.advisor-panel').waitFor({ state: 'visible', timeout: 4000 });
        await sleep(450);
        await shoot('battle-advisor', page, errs);
        await badge.click({ timeout: 8000 });
        await page.locator('.advisor-panel').waitFor({ state: 'hidden', timeout: 4000 });
      }
      if (want.has('battle-load-popover')) {
        const cap = page.locator('.load-capsule:visible').first();
        await cap.click({ timeout: 5000 });
        await page.locator('.load-popover').waitFor({ state: 'visible', timeout: 4000 });
        await sleep(300);
        await shoot('battle-load-popover', page, errs);
        await page.locator('.load-popover-close').click({ timeout: 2500 }).catch(() => {});
        await page.locator('.load-popover').waitFor({ state: 'hidden', timeout: 4000 }).catch(() => {});
      }
      if (want.has('battle-preview')) {
        const l = computeLayout(vp.width, vp.height, 8);
        const pt = l.enemySlots[0];
        const cx = Math.round(pt.x * l.scale), cy = Math.round(pt.y * l.scale);
        if (vp.mobile) await page.touchscreen.tap(cx, cy);
        else await page.mouse.move(cx, cy, { steps: 5 });
        await page.locator('.hover-preview').waitFor({ state: 'visible', timeout: 4000 });
        await sleep(260);
        await shoot('battle-preview', page, errs);
        // 桌面移出后预览会自行关闭，此时再按 Escape 可能误开设置。
        if (vp.mobile) await page.keyboard.press('Escape');
        else await page.mouse.move(4, 4);
        await page.locator('.hover-preview').waitFor({ state: 'hidden', timeout: 4000 });
      }
      if (want.has('battle-combat-log')) {
        const clickedLog = await clickFirstVisible(page, ['button[aria-label*="战斗记录"]'], 3000).catch(() => false);
        if (!clickedLog) {
          await clickFirstVisible(page, ['.compact-menu-button'], 2500).catch(() => {});
          await sleep(200);
          await page.locator('.compact-menu button', { hasText: '战斗记录' }).click({ timeout: 2500 }).catch(() => {});
        }
        await sleep(350);
        await shoot('battle-combat-log', page, errs);
        await clickFirstVisible(page, ['.combat-log button[aria-label*="关闭"]', '.combat-log .close'], 2000).catch(() => {});
        await sleep(200);
      }
      if (want.has('battle-relic-modal')) {
        await clickFirstVisible(page, ['.relics-summary-btn', '.relics-overflow-btn', '.relics-inline button'], 3000).catch(() => {});
        await sleep(400);
        await shoot('battle-relic-modal', page, errs);
        await closeTopModal(page);
      }
      if (want.has('modal-deck') || want.has('modal-card-inspect')) {
        await page.locator('button[aria-label="查看剩余牌库"]:visible').first().click({ timeout: 8000 });
        await page.locator('.inspect-body .deck-grid').waitFor({ state: 'visible', timeout: 5000 });
        await sleep(650);
        if (want.has('modal-deck')) await shoot('modal-deck', page, errs);
        if (want.has('modal-card-inspect')) {
          await page.locator('.deck-grid .card-button').first().click({ timeout: 6000 });
          await page.locator('.inspect-panel').waitFor({ state: 'visible', timeout: 5000 });
          await sleep(500);
          await shoot('modal-card-inspect', page, errs);
        }
        await closeTopModal(page);
      }
      if (want.has('battle-enemy-turn')) {
        const l = computeLayout(vp.width, vp.height, 8);
        const endX = Math.round((l.controls.x + l.controls.width / 2) * l.scale);
        const endY = Math.round((l.controls.y + 18) * l.scale);
        await page.mouse.click(endX, endY);
        await page.locator('.battle-status').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
        await sleep(220);
        await shoot('battle-enemy-turn', page, errs, false);
      }
    }, { initArg: { s: settingsJson(false, true), h: DISMISSED_HINT, r: fullSeed.runRaw, se: fullSeed.sessRaw } });
  }

  // 组 8：?debug=1 直达全套非战斗/过场/确认弹窗/调试浮窗
  const debugGroup = ['camp-main', 'modal-confirm-compact', 'camp-forge-result', 'event-diagnostic', 'market-main', 'lab-main', 'reward-draft', 'reward-victory', 'vs-boss', 'boss-cutscene', 'debug-panel-perf'];
  if (debugGroup.some(id => want.has(id))) {
    const debugUrl = url + (url.includes('?') ? '&' : '?') + 'debug=1';
    await withPage(({ s, h }) => { localStorage.setItem('irogue.settings.v3', s); localStorage.setItem('irogue.mobileInstallHint.v1', h); },
      debugUrl, async (page, errs) => {
        await sleep(750);
        if (want.has('camp-main') || want.has('modal-confirm-compact') || want.has('camp-forge-result')) {
          await openDebugTab(page, '场景与遥测');
          await page.locator('.debug-buttons button', { hasText: /^营地$/ }).click({ timeout: 3000 });
          await sleep(550);
          if (want.has('camp-main')) await shoot('camp-main', page, errs, true, true);
          if (want.has('modal-confirm-compact')) {
            await page.locator('.camp-choices button', { hasText: /跳过整备|热修复恢复/ }).first().click({ timeout: 3000 });
            await sleep(350);
            if (await page.locator('.modal-panel.compact').isVisible().catch(() => false)) {
              await shoot('modal-confirm-compact', page, errs, true, true);
              await closeTopModal(page);
            } else {
              // 满血才弹跳过确认，若当前非满血则改在营地右上角点返回主菜单触发紧凑确认弹窗
              await openDebugTab(page, '场景与遥测');
              await page.locator('.debug-buttons button', { hasText: /^营地$/ }).click({ timeout: 3000 });
              await sleep(400);
              await page.locator('.room-toolbar button[aria-label="返回主菜单"]').click({ timeout: 3000 });
              await sleep(350);
              await shoot('modal-confirm-compact', page, errs, true, true);
              await closeTopModal(page);
            }
          }
          if (want.has('camp-forge-result')) {
            await page.locator('.camp-card-forge').first().click({ timeout: 3000 }).catch(() => {});
            await sleep(350);
            await page.locator('.camp-deck-grid .upgrade-choice').first().click({ timeout: 3000 }).catch(() => {});
            await sleep(250);
            await page.locator('.camp-actions button.primary').first().click({ timeout: 3000 }).catch(() => {});
            await sleep(450);
            await shoot('camp-forge-result', page, errs, true, true);
            await page.locator('button[aria-label="跳过锻造演出"]').click({ timeout: 1500 }).catch(() => {});
            await sleep(200);
          }
        }
        if (want.has('event-diagnostic')) {
          await openDebugTab(page, '场景与遥测');
          await page.locator('.debug-buttons button', { hasText: '线上告警诊断台' }).click({ timeout: 3000 });
          await sleep(550);
          await shoot('event-diagnostic', page, errs, true, true);
        }
        if (want.has('market-main')) {
          await openDebugTab(page, '场景与遥测');
          await page.locator('.debug-buttons button', { hasText: /^资源市场$/ }).click({ timeout: 3000 });
          await sleep(550);
          await shoot('market-main', page, errs, true, true);
        }
        if (want.has('lab-main')) {
          await openDebugTab(page, '场景与遥测');
          await page.locator('.debug-buttons button', { hasText: /^架构实验室$/ }).click({ timeout: 3000 });
          await sleep(550);
          await shoot('lab-main', page, errs, true, true);
        }
        if (want.has('reward-draft')) {
          await openDebugTab(page, '场景与遥测');
          await page.locator('.debug-buttons button', { hasText: /^领奖$/ }).click({ timeout: 3000 });
          await sleep(650);
          await shoot('reward-draft', page, errs, true, true);
        }
        if (want.has('reward-victory')) {
          await openDebugTab(page, '场景与遥测');
          await page.locator('.debug-buttons button', { hasText: '胜利战报' }).click({ timeout: 3000 });
          await sleep(550);
          await shoot('reward-victory', page, errs, true, true);
        }
        if (want.has('vs-boss')) {
          await openDebugTab(page, '动效实验室');
          await page.locator('.debug-buttons button', { hasText: '入场 · 终局Boss' }).click({ timeout: 3000 });
          await sleep(600);
          await shoot('vs-boss', page, errs, false, true);
          await page.locator('.vs-transition').click({ timeout: 1500 }).catch(() => {});
          await sleep(250);
        }
        if (want.has('boss-cutscene')) {
          await openDebugTab(page, '动效实验室');
          await page.locator('.debug-buttons button', { hasText: '死锁监牢 · 碎冰锁链' }).click({ timeout: 3000 });
          await sleep(550);
          await shoot('boss-cutscene', page, errs, false, true);
          await page.locator('.boss-cutscene').click({ timeout: 1500 }).catch(() => {});
          await sleep(250);
        }
        if (want.has('debug-panel-perf')) {
          await openDebugTab(page, '场景与遥测');
          const perfSwitch = page.locator('.debug-drawer [role="switch"]').first();
          if (await perfSwitch.isVisible().catch(() => false)) {
            if ((await perfSwitch.getAttribute('aria-checked')) !== 'true') {
              await perfSwitch.click({ timeout: 2000 }).catch(() => {});
              await sleep(250);
            }
          }
          await shoot('debug-panel-perf', page, errs);
        }
      }, { initArg: { s: settingsJson(false, false), h: DISMISSED_HINT } });
  }

  return results;
}

async function cmdRun(opts) {
  const { mode, scenes, changedFiles } = resolveTargetScenes(opts);
  if (!scenes.length) return;
  const vps = opts.viewports ? CATALOG.viewports.filter(v => opts.viewports.includes(v.id)) : CATALOG.viewports;
  if (!vps.length) throw new Error('无匹配的视口 ID');

  if (!fs.existsSync(path.join(opts.baseline, 'shots'))) {
    pullBaseline(opts.baseline);
  }
  fs.mkdirSync(path.join(opts.out, 'shots'), { recursive: true });
  fs.mkdirSync(path.join(opts.out, 'diffs'), { recursive: true });
  fs.mkdirSync(path.join(opts.out, 'baseline'), { recursive: true });

  const { chromium, webkit } = loadPlaywright();
  const cb = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, args: [] });
  const imgProc = await createImageProcessor(cb);

  // 生成一次基础存档与满态存档
  const seedCtx = await cb.newContext({ viewport: { width: 1280, height: 800 } });
  const sp = await seedCtx.newPage();
  await sp.addInitScript(({ s, h }) => {
    localStorage.setItem('irogue.settings.v3', s); localStorage.setItem('irogue.mobileInstallHint.v1', h);
  }, { s: settingsJson(false, false), h: DISMISSED_HINT });
  await sp.goto(opts.url, { waitUntil: 'domcontentloaded' });
  await sp.locator('.boot-skip').click({ timeout: 1200 }).catch(() => {});
  await sleep(350);
  await sp.locator('button.primary.launch').first().click({ timeout: 5000 });
  await sleep(300);
  await sp.locator('button.primary.launch', { hasText: /出征/ }).first().click({ timeout: 5000 });
  await sleep(400);
  const mapRunRaw = await sp.evaluate(() => localStorage.getItem('irogue.run.v3'));
  await sp.locator('.map-node.available, button.map-node:not(:disabled)').first().click({ timeout: 5000 });
  await sleep(200);
  await sp.locator('button.primary', { hasText: '进入节点' }).first().click({ timeout: 2500 }).catch(() => {});
  await sleep(1100);
  // 真实换牌只在首回合、尚未出牌时触发，保留确认前快照供各视口回放。
  const confirmOpening = sp.locator('.mulligan-actions button.primary').first();
  await confirmOpening.waitFor({ state: 'visible', timeout: 6500 });
  const openingSession = await sp.evaluate(() => localStorage.getItem('irogue.session.v1'));
  await confirmOpening.click();
  await sleep(450);
  const baseSeed = {
    mapRunRaw,
    openingSession,
    runRaw: await sp.evaluate(() => localStorage.getItem('irogue.run.v3')),
    sessRaw: await sp.evaluate(() => localStorage.getItem('irogue.session.v1')),
  };
  await seedCtx.close();
  const fullSeed = makeFullBattleSeed(baseSeed.runRaw, baseSeed.sessRaw);
  const rewardOnboardingActive = makeRewardOnboardingActiveRecord(baseSeed.runRaw);

  const t0 = Date.now();
  const allShots = [];
  const queue = [...vps];
  const workers = Array.from({ length: Math.min(opts.concurrency, queue.length) }, async () => {
    while (queue.length) {
      const vp = queue.shift();
      const vpScenes = scenes.filter(s => s.viewports === 'all' || s.viewports.includes(vp.id));
      console.log(`[ui-catalog] 开始采集 ${vp.id}（${vpScenes.length} 个场景）...`);
      // 为每个 WebKit 视口独立启动并回收进程，避免长程 WebGL 场景复用同一 GPU 进程触发软渲染卡死。
      const browser = vp.engine === 'webkit' ? await webkit.launch({ headless: true }) : cb;
      try {
        const rows = await captureViewport({ vp, targetScenes: vpScenes, url: opts.url, baseSeed, fullSeed, rewardOnboardingActive, browser, imgProc, outDir: opts.out, baselineDir: opts.baseline });
        const issN = rows.reduce((s, r) => s + r.issues.length, 0);
        const chgN = rows.filter(r => r.status === 'changed').length;
        console.log(`[ui-catalog] 完成 ${vp.id}：${rows.length} 张｜告警 ${issN}｜变更 ${chgN}`);
        allShots.push(...rows);
      } finally {
        if (browser !== cb) await browser.close();
      }
    }
  });
  await Promise.all(workers);

  await imgProc.close();
  await cb.close();

  // 若为增量模式，将未重跑的基线图也并入画廊视图（标注为未变更复用）
  const capturedKeys = new Set(allShots.map(s => `${s.sceneId}__${s.viewport}`));
  const baseManifestPath = path.join(opts.baseline, 'manifest.json');
  if (mode === 'changed' && fs.existsSync(baseManifestPath)) {
    const prev = JSON.parse(fs.readFileSync(baseManifestPath, 'utf8'));
    for (const oldShot of prev.shots || []) {
      const key = `${oldShot.sceneId}__${oldShot.viewport}`;
      if (capturedKeys.has(key)) continue;
      const src = path.join(opts.baseline, 'shots', `${key}.webp`);
      if (!fs.existsSync(src)) continue;
      fs.copyFileSync(src, path.join(opts.out, 'shots', `${key}.webp`));
      allShots.push({ ...oldShot, baselineImage: null, diffImage: null, diffPercent: 0, status: 'pass', issues: [] });
    }
  }

  // 按 catalog 声明顺序排序
  const sceneOrder = Object.fromEntries(CATALOG.scenes.map((s, i) => [s.id, i]));
  const vpOrder = Object.fromEntries(CATALOG.viewports.map((v, i) => [v.id, i]));
  allShots.sort((a, b) => (sceneOrder[a.sceneId] - sceneOrder[b.sceneId]) || (vpOrder[a.viewport] - vpOrder[b.viewport]));

  const gitSha = git(['rev-parse', '--short', 'HEAD'], REPO_ROOT, true);
  const meta = {
    schemaVersion: 1,
    appVersion: PKG_VERSION,
    gitSha,
    mode,
    changedFiles,
    generatedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
    durationSec: Number(((Date.now() - t0) / 1000).toFixed(1)),
    viewports: CATALOG.viewports,
    shots: allShots,
  };
  fs.writeFileSync(path.join(opts.out, 'manifest.json'), JSON.stringify(meta, null, 2) + '\n');
  fs.writeFileSync(path.join(opts.out, 'index.html'), renderGalleryHtml(meta));

  const totalIssues = allShots.reduce((s, r) => s + r.issues.length, 0);
  const totalBytes = allShots.reduce((s, r) => s + (r.bytes || 0), 0);
  console.log(`\n[ui-catalog] 全部完成（${meta.durationSec}s）：${allShots.length} 张 WebP（${(totalBytes / 1024 / 1024).toFixed(2)} MB）｜总告警 ${totalIssues}｜画廊：${path.join(opts.out, 'index.html')}`);
  if (totalIssues > 0) {
    // 保留画廊方便定位，同时让自动回归能识别采集错页和布局异常。
    process.exitCode = 1;
    console.log('\n=== 告警摘要 ===');
    for (const r of allShots.filter(x => x.issues.length)) {
      console.log(`  ${r.sceneId} [${r.viewport}]: ${r.issues.map(i => `[${i.severity}] ${i.msg}`).join(' ; ')}`);
    }
  }
}

function cmdPromote(opts) {
  if (!opts.from || !fs.existsSync(path.join(opts.from, 'manifest.json'))) {
    throw new Error('promote 必须通过 --from 指定包含 manifest.json 的采集目录。');
  }
  const runMeta = JSON.parse(fs.readFileSync(path.join(opts.from, 'manifest.json'), 'utf8'));
  const totalIssues = runMeta.shots.reduce((s, r) => s + (r.issues?.length || 0), 0);
  if (totalIssues > 0 && !opts.allowAlerts) {
    throw new Error(`当前采集仍存在 ${totalIssues} 处告警，拒绝晋升为基准（如需强制晋升请加 --allow-alerts）。`);
  }

  fs.mkdirSync(path.join(opts.baseline, 'shots'), { recursive: true });
  const prevManifestPath = path.join(opts.baseline, 'manifest.json');
  const prevShots = fs.existsSync(prevManifestPath)
    ? (JSON.parse(fs.readFileSync(prevManifestPath, 'utf8')).shots || [])
    : [];
  const mergedByKey = new Map(prevShots.map(s => [`${s.sceneId}__${s.viewport}`, s]));
  const cleanShots = runMeta.shots.map(s => {
    const fname = `${s.sceneId}__${s.viewport}.webp`;
    fs.copyFileSync(path.join(opts.from, 'shots', fname), path.join(opts.baseline, 'shots', fname));
    return { ...s, baselineImage: null, diffImage: null, diffPercent: 0, status: 'pass', issues: s.issues || [] };
  });
  for (const s of cleanShots) mergedByKey.set(`${s.sceneId}__${s.viewport}`, s);
  const validSceneIds = new Set(CATALOG.scenes.map(s => s.id));
  const mergedShots = [...mergedByKey.values()].filter(s => validSceneIds.has(s.sceneId));
  const validShotFiles = new Set(mergedShots.map(s => `${s.sceneId}__${s.viewport}.webp`));
  // 清理基准目录中已废弃场景的残留 WebP 截图，避免旧截图随下一次晋升进入远端基准。
  const baseShotsDir = path.join(opts.baseline, 'shots');
  for (const fname of fs.readdirSync(baseShotsDir)) {
    if (fname.endsWith('.webp') && !validShotFiles.has(fname)) fs.rmSync(path.join(baseShotsDir, fname), { force: true });
  }
  const baseMeta = { ...runMeta, mode: 'baseline', shots: mergedShots };
  fs.writeFileSync(prevManifestPath, JSON.stringify(baseMeta, null, 2) + '\n');
  fs.writeFileSync(path.join(opts.baseline, 'index.html'), renderGalleryHtml(baseMeta));

  if (opts.publishDir) {
    fs.mkdirSync(opts.publishDir, { recursive: true });
    const hasDiffRun = runMeta.shots.some(s => s.status === 'changed' || s.baselineImage || s.diffImage);
    if (hasDiffRun) {
      fs.writeFileSync(path.join(opts.from, 'index.html'), renderGalleryHtml(runMeta));
      execFileSync('rsync', ['-a', '--delete', `${opts.from}/`, `${opts.publishDir}/`]);
    } else {
      fs.mkdirSync(path.join(opts.publishDir, 'shots'), { recursive: true });
      execFileSync('rsync', ['-a', '--delete', `${path.join(opts.baseline, 'shots')}/`, `${path.join(opts.publishDir, 'shots')}/`]);
      fs.copyFileSync(path.join(opts.baseline, 'manifest.json'), path.join(opts.publishDir, 'manifest.json'));
      fs.copyFileSync(path.join(opts.baseline, 'index.html'), path.join(opts.publishDir, 'index.html'));
    }
    console.log(`[ui-catalog] 已同步画廊至试玩目录：${opts.publishDir}`);
  }

  // 在独立临时工作目录把全量基准写成单快照孤儿分支 ui-baseline（仅含 shots + manifest + index，绝不混入 published 子目录）
  const branch = CATALOG.baselineBranch || 'ui-baseline';
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'irogue-orphan-'));
  try {
    const remoteUrl = git(['remote', 'get-url', 'origin'], REPO_ROOT);
    const authorName = git(['config', 'user.name'], REPO_ROOT, true) || 'Craster';
    const authorEmail = git(['config', 'user.email'], REPO_ROOT, true) || 'CCraster@users.noreply.github.com';
    fs.mkdirSync(path.join(tmpRepo, 'shots'), { recursive: true });
    for (const fname of validShotFiles) {
      const srcShot = path.join(baseShotsDir, fname);
      if (!fs.existsSync(srcShot)) throw new Error(`基准清单引用的截图缺失：${fname}`);
      fs.copyFileSync(srcShot, path.join(tmpRepo, 'shots', fname));
    }
    fs.copyFileSync(path.join(opts.baseline, 'manifest.json'), path.join(tmpRepo, 'manifest.json'));
    fs.copyFileSync(path.join(opts.baseline, 'index.html'), path.join(tmpRepo, 'index.html'));
    git(['init', '-b', branch], tmpRepo);
    git(['config', 'user.name', authorName], tmpRepo);
    git(['config', 'user.email', authorEmail], tmpRepo);
    git(['add', '.'], tmpRepo);
    git(['commit', '-m', `chore(ui-baseline): v${baseMeta.appVersion} 全量 ${mergedShots.length} 张六视口基准快照 (${baseMeta.gitSha})`], tmpRepo);
    git(['remote', 'add', 'origin', remoteUrl], tmpRepo);
    if (opts.push) {
      git(['push', '--force', 'origin', branch], tmpRepo);
      console.log(`[ui-catalog] 已覆盖推送单快照孤儿分支至 origin/${branch}（${mergedShots.length} 张）。`);
    } else {
      console.log(`[ui-catalog] 本地孤儿快照校验成功（传 --push 即可同步至 origin/${branch}）。`);
    }
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
}

(async () => {
  const { cmd, opts } = parseArgs(process.argv);
  if (cmd === 'pull') pullBaseline(opts.baseline);
  else if (cmd === 'run') await cmdRun(opts);
  else if (cmd === 'promote') cmdPromote(opts);
  else throw new Error(`未知子命令：${cmd}（支持 run / pull / promote）`);
})();
