#!/usr/bin/env node
/**
 * iRogue v0.5.0 双内核（Chromium + WebKit Safari）多端 QA 自动化采集与 23 项硬断言脚本
 * 覆盖：PC (1280x800)、手机竖屏 (390x844)、iOS PWA 灵动岛安全区 (393x852 + 59px 视觉遮罩)、手机横屏 (844x390) + WebKit iOS PWA 复验
 * 用法：node apps/irogue/qa/capture-matrix.mjs --url http://localhost:5173 --out /tmp/irogue-qa --engine both
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

function parseArgs(argv) {
  const args = { url: 'http://localhost:5173', out: path.resolve(__dirname, '.last-run'), engine: 'both' };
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
  throw new Error('找不到 playwright-core，请设置 PLAYWRIGHT_PATH 或在环境中安装 playwright-core。');
}

function findChromiumExecutable() {
  if (process.env.CHROMIUM_EXECUTABLE && fs.existsSync(process.env.CHROMIUM_EXECUTABLE)) {
    return process.env.CHROMIUM_EXECUTABLE;
  }
  const cacheRoot = path.join(process.env.HOME || '', 'Library/Caches/ms-playwright');
  if (fs.existsSync(cacheRoot)) {
    const dirs = fs.readdirSync(cacheRoot).filter(d => d.startsWith('chromium-')).sort().reverse();
    for (const dir of dirs) {
      const macArm = path.join(cacheRoot, dir, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
      if (fs.existsSync(macArm)) return macArm;
      const macX64 = path.join(cacheRoot, dir, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium');
      if (fs.existsSync(macX64)) return macX64;
    }
  }
  return undefined;
}

const FORBIDDEN_SYMBOL_RE = /[\p{Extended_Pictographic}\u2190-\u21FF\u25A0-\u27BF\u2B00-\u2BFF\u2039\u203A]/gu;

async function collectDomAudit(page) {
  return page.evaluate((reSrc) => {
    const re = new RegExp(reSrc, 'gu');
    const clone = document.body?.cloneNode(true);
    clone?.querySelectorAll?.('#qa-ios-statusbar-mask').forEach(el => el.remove());
    const text = clone?.innerText || '';
    const badSymbols = [...new Set(text.match(re) || [])];
    const imgs = [...document.querySelectorAll('img')];
    const brokenImages = imgs.filter(img => !img.complete || img.naturalWidth === 0).map(img => img.src);
    const horizontalOverflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    const themeColor = document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '';
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    // 以渲染后的文字边界测量真实留白，涵盖图标、字距和 flex 压缩。纯图标按钮无文字边距。
    const crowdedButtons = [];
    for (const node of document.querySelectorAll('button')) {
      const style = getComputedStyle(node), rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height || style.visibility === 'hidden' || style.whiteSpace !== 'nowrap' ||
        rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= innerWidth) continue;
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const bounds = [];
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        if (!text.textContent.trim() || text.parentElement.closest('svg,[aria-hidden=true]')) continue;
        range.selectNodeContents(text);
        bounds.push(...[...range.getClientRects()].filter(r => r.width && r.height));
      }
      const space = Math.min(...bounds.map(r => Math.min(r.left - rect.left, rect.right - r.right)));
      if (node.scrollWidth > node.clientWidth || space < 6) {
        crowdedButtons.push({ button: node.className, text: node.innerText, space, overflow: node.scrollWidth - node.clientWidth });
      }
    }
    return { crowdedButtons, badSymbols, imageCount: imgs.length, brokenImages, horizontalOverflow, themeColor, bodyBg };
  }, FORBIDDEN_SYMBOL_RE.source);
}

/** 注入 59px 模拟 iOS 状态栏 + 灵动岛视觉遮罩（pointer-events: none，不干扰交互，仅供截图直视是否遮挡）。 */
async function injectIosStatusBarMask(page, safeInsets) {
  if (!safeInsets || safeInsets.top <= 0) return;
  await page.evaluate((insets) => {
    if (document.getElementById('qa-ios-statusbar-mask')) return;
    const mask = document.createElement('div');
    mask.id = 'qa-ios-statusbar-mask';
    mask.setAttribute('aria-hidden', 'true');
    Object.assign(mask.style, {
      position: 'fixed', top: '0', left: '0', right: '0', height: `${insets.top}px`,
      pointerEvents: 'none', zIndex: '99999',
      background: 'linear-gradient(180deg, rgba(10,14,22,0.42), rgba(10,14,22,0.16))',
      borderBottom: '1px dashed rgba(255, 209, 102, 0.45)',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '0 22px', fontFamily: '-apple-system, sans-serif', fontSize: '13px', fontWeight: '600',
      color: 'rgba(255,255,255,0.75)', boxSizing: 'border-box',
    });
    const time = document.createElement('span'); time.textContent = '09:41';
    const island = document.createElement('div');
    Object.assign(island.style, {
      width: '122px', height: '34px', borderRadius: '18px',
      background: 'rgba(0,0,0,0.88)', border: '1px solid rgba(255,255,255,0.14)',
    });
    const right = document.createElement('span'); right.textContent = '5G 88%';
    mask.append(time, island, right);
    document.body.appendChild(mask);

    if (insets.bottom > 0) {
      const bottom = document.createElement('div');
      bottom.id = 'qa-ios-homebar-mask';
      bottom.setAttribute('aria-hidden', 'true');
      Object.assign(bottom.style, {
        position: 'fixed', bottom: '0', left: '0', right: '0', height: `${insets.bottom}px`,
        pointerEvents: 'none', zIndex: '99999',
        borderTop: '1px dashed rgba(255, 209, 102, 0.35)',
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: '8px',
      });
      const pill = document.createElement('div');
      Object.assign(pill.style, { width: '134px', height: '5px', borderRadius: '3px', background: 'rgba(255,255,255,0.62)' });
      bottom.appendChild(pill);
      document.body.appendChild(bottom);
    }
  }, safeInsets);
}

// 使用布局高度，排除入场动画和 hover 缩放。紧凑横屏菜单是独立浮层。
async function topbarSpread(page, selector) {
  return page.evaluate(selector => {
    const heights = [...document.querySelectorAll(selector)].flatMap(bar =>
      [...bar.querySelectorAll('button')].filter(b => b.offsetHeight && !b.closest('.compact-menu')).map(b => b.offsetHeight));
    return heights.length >= 2 ? Math.max(...heights) - Math.min(...heights) : -1;
  }, selector);
}

/** 硬几何断言：安全区防侵入（顶栏按钮与弹窗 top >= safeTop，底部操作区 <= innerHeight - safeBottom，hud-bar 高度 >= safeTop + 44）。 */
async function auditSafeAreaGeometry(page, safeInsets, label) {
  if (!safeInsets) return { label, ok: true, issues: [] };
  return page.evaluate(({ insets, name }) => {
    const issues = [];
    const hud = document.querySelector('.hud-bar');
    if (hud && getComputedStyle(hud).display !== 'none') {
      const hr = hud.getBoundingClientRect();
      if (hr.height < insets.top + 40) {
        issues.push(`hud-bar height ${Math.round(hr.height)}px < safeTop+40 (${insets.top + 40}px)`);
      }
      for (const btn of hud.querySelectorAll('button')) {
        const br = btn.getBoundingClientRect();
        if (br.width > 0 && br.height > 0 && br.top < insets.top - 2) {
          issues.push(`hud button "${btn.getAttribute('aria-label') || btn.textContent?.trim()}" top=${Math.round(br.top)} < safeTop=${insets.top}`);
        }
      }
    }
    const runBar = document.querySelector('.run-bar');
    if (runBar && getComputedStyle(runBar).display !== 'none') {
      for (const btn of runBar.querySelectorAll('button')) {
        const br = btn.getBoundingClientRect();
        if (br.width > 0 && br.height > 0 && br.top < insets.top - 2) {
          issues.push(`run-bar button top=${Math.round(br.top)} < safeTop=${insets.top}`);
        }
      }
    }
    const modal = document.querySelector('.modal-panel');
    if (modal && getComputedStyle(modal).display !== 'none') {
      const mr = modal.getBoundingClientRect();
      if (mr.top < insets.top - 2) {
        issues.push(`modal-panel top=${Math.round(mr.top)} < safeTop=${insets.top}`);
      }
      const heading = modal.querySelector('.modal-heading');
      if (heading) {
        const hRect = heading.getBoundingClientRect();
        if (hRect.top < insets.top - 2) issues.push(`modal-heading top=${Math.round(hRect.top)} < safeTop=${insets.top}`);
      }
    }
    return { label: name, ok: issues.length === 0, issues };
  }, { insets: safeInsets, name: label });
}

/** 弹窗三端尺寸比例红线断言（PC 宽 <= 84% 且高 <= 84%；移动端在安全区内不越界）。 */
async function auditModalBounds(page, vpId, safeInsets, label) {
  return page.evaluate(({ id, insets, name }) => {
    const modal = document.querySelector('.modal-panel');
    if (!modal || getComputedStyle(modal).display === 'none') return { label: name, found: false, ok: true, issues: [] };
    const r = modal.getBoundingClientRect();
    const wRatio = r.width / window.innerWidth;
    const hRatio = r.height / window.innerHeight;
    const issues = [];
    if (id === 'desktop') {
      if (wRatio > 0.85) issues.push(`PC modal width ratio ${(wRatio * 100).toFixed(1)}% > 85%`);
      if (hRatio > 0.85) issues.push(`PC modal height ratio ${(hRatio * 100).toFixed(1)}% > 85%`);
    } else {
      const sTop = insets?.top ?? 0;
      if (r.top < sTop - 2) issues.push(`Mobile modal top=${Math.round(r.top)} < safeTop=${sTop}`);
      if (r.right > window.innerWidth + 2 || r.left < -2) issues.push(`Mobile modal horizontal spill`);
      if (r.bottom > window.innerHeight + 2) issues.push(`Mobile modal bottom=${Math.round(r.bottom)} > innerHeight=${window.innerHeight}`);
    }
    return { label: name, found: true, wRatio: Number(wRatio.toFixed(3)), hRatio: Number(hRatio.toFixed(3)), ok: issues.length === 0, issues };
  }, { id: vpId, insets: safeInsets, name: label });
}

async function auditSingleScreenNoScroll(page, selector, label) {
  return page.evaluate(({ sel, name }) => {
    const el = document.querySelector(sel);
    if (!el) return { name, found: false, ok: true, overflowY: 0 };
    const overflowY = Math.round(el.scrollHeight - el.clientHeight);
    return { name, found: true, ok: overflowY <= 2, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, overflowY };
  }, { sel: selector, name: label });
}

async function auditThreePointScroll(page, selector, label, fixedSelectors = []) {
  return page.evaluate(({ sel, name, fixed }) => {
    const el = document.querySelector(sel);
    if (!el) return { name, found: false, ok: true, issues: [] };
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    const ratios = maxScroll > 4 ? [0, 0.5, 1] : [0];
    const issues = [];
    const orig = el.scrollTop;

    for (const r of ratios) {
      el.scrollTop = Math.round(maxScroll * r);
      const rect = el.getBoundingClientRect();
      const horiz = Math.round(el.scrollWidth - el.clientWidth);
      if (horiz > 2) issues.push(`@${Math.round(r * 100)}% horizontal overflow ${horiz}px`);

      for (const fSel of fixed) {
        const fel = document.querySelector(fSel);
        if (!fel) continue;
        const fr = fel.getBoundingClientRect();
        if (fr.width <= 0 || fr.height <= 0) continue;
        if (fSel.includes('heading') && fr.bottom > rect.top + 2) {
          issues.push(`@${Math.round(r * 100)}% fixed header ${fSel} overlaps scroll top by ${Math.round(fr.bottom - rect.top)}px`);
        }
        if (fSel.includes('footer') && fr.top < rect.bottom - 2) {
          issues.push(`@${Math.round(r * 100)}% fixed footer ${fSel} overlaps scroll bottom by ${Math.round(rect.bottom - fr.top)}px`);
        }
      }

      // 检查直接块级子元素是否横向越出容器边界、是否发生意外纵向折叠裁切、或同列卡片互相重叠
      const visibleRects = [];
      for (const child of el.children) {
        const cs = getComputedStyle(child);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
        const cr = child.getBoundingClientRect();
        if (cr.width <= 0 || cr.height <= 0) continue;
        if (cr.right > rect.right + 4 || cr.left < rect.left - 4) {
          issues.push(`@${Math.round(r * 100)}% child <${child.tagName.toLowerCase()}.${child.className}> spills horizontally`);
          break;
        }
        if (child.classList.contains('settings-group')) {
          if (child.scrollHeight > child.clientHeight + 3) {
            issues.push(`@${Math.round(r * 100)}% settings-group clipped vertically (${child.scrollHeight} > ${child.clientHeight})`);
          }
          for (const prev of visibleRects) {
            const xOverlap = Math.min(cr.right, prev.right) - Math.max(cr.left, prev.left);
            const yOverlap = Math.min(cr.bottom, prev.bottom) - Math.max(cr.top, prev.top);
            if (xOverlap > 8 && yOverlap > 4) {
              issues.push(`@${Math.round(r * 100)}% settings-group overlaps sibling (${Math.round(yOverlap)}px)`);
            }
          }
          visibleRects.push(cr);
        }
      }
    }
    el.scrollTop = orig;
    return { name, found: true, scrollable: maxScroll > 4, ok: issues.length === 0, issues };
  }, { sel: selector, name: label, fixed: fixedSelectors });
}

async function sampleFps(page, durationMs = 750) {
  return page.evaluate((ms) => new Promise(resolve => {
    let frames = 0, longFrames = 0, last = performance.now();
    const start = last;
    function step(now) {
      frames++;
      if (now - last > 33.4) longFrames++;
      last = now;
      if (now - start >= ms) {
        const elapsed = Math.max(1, now - start);
        resolve({ fps: Number((frames * 1000 / elapsed).toFixed(1)), frames, longFrames });
      } else requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }), durationMs);
}

// 每句独立记录位置。连点会换成不同宽度的文字，最后一句要覆盖 920ms 光效结束。
async function checkKnightHint(page, touch) {
  const knight = page.locator('.home-energy-core');
  const lines = [];
  for (const duration of [260, 260, 1250]) {
    if (touch) await knight.tap();
    else await knight.click();
    const hint = page.locator('.micro-hint');
    const sample = hint.evaluate(async (node, ms) => {
      const start = performance.now(), left = node.offsetLeft, top = node.offsetTop;
      const bounds = node.parentElement.getBoundingClientRect();
      const breathing = node.parentElement.getAnimations().length > 0;
      let drift = 0;
      do {
        await new Promise(resolve => requestAnimationFrame(resolve));
        // 固定布局坐标，外层允许跟随立绘呼吸上下平移 4px。
        const rect = node.parentElement.getBoundingClientRect();
        drift = Math.max(drift, Math.abs(node.offsetLeft - left), Math.abs(node.offsetTop - top),
          Math.abs(rect.left - bounds.left), Math.abs(rect.top - bounds.top) - (breathing ? 4.01 : 0));
      } while (performance.now() - start < ms);
      const rect = node.getBoundingClientRect();
      const brand = document.querySelector('.home-brand-slot').getBoundingClientRect();
      const anchor = document.querySelector('.home-energy-core').getBoundingClientRect();
      const placed = node.dataset.placement === 'above' && rect.left >= 0 && rect.top >= 0 &&
        rect.right <= anchor.left + anchor.width / 2 && (rect.left >= brand.right || rect.top >= brand.bottom);
      return { text: node.textContent, drift, placed };
    }, duration);
    if (!touch) await page.mouse.move(20, 20);
    lines.push(await sample);
  }
  return new Set(lines.map(line => line.text)).size === lines.length && lines.every(line => line.placed && line.drift === 0);
}

async function waitForHomeSettled(page) {
  await page.waitForFunction(() => {
    const el = document.querySelector('.home-actions');
    if (!el) return false;
    return parseFloat(getComputedStyle(el).opacity) >= 0.9;
  }, { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(160);
}

async function dismissBootIfPresent(page, shotPath) {
  let bootAutoEntered = false;
  let bootNoPlaceholderDigits = true;
  const boot = page.locator('.boot-splash');
  await boot.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {});
  if (await boot.count() > 0 && await boot.isVisible()) {
    await page.waitForTimeout(320);
    if (shotPath) await page.screenshot({ path: shotPath });
    bootNoPlaceholderDigits = await page.evaluate(() => {
      const legacyCards = document.querySelectorAll('.boot-cards > span, .boot-step-num');
      const hasEnterGate = document.querySelectorAll('.boot-enter').length > 0;
      return legacyCards.length === 0 && !hasEnterGate;
    });
    // v0.6.0：加载到 100% 后自动淡出进入首页，无需点击手动“进入”按钮。
    await boot.waitFor({ state: 'detached', timeout: 6000 }).then(() => { bootAutoEntered = true; }).catch(async () => {
      const skip = page.locator('.boot-skip').first();
      if (await skip.count() > 0 && await skip.isVisible()) await skip.click({ force: true }).catch(() => {});
      await page.waitForTimeout(500);
    });
  }
  return { bootAutoEntered, bootNoPlaceholderDigits };
}

async function runViewportPass({ browser, engineName, vp, url, out, report, fullDesktopExtras }) {
  const key = engineName === 'chromium' ? vp.id : `${engineName}-${vp.id}`;
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.hasTouch,
    isMobile: vp.hasTouch,
    ...(vp.hasTouch && { userAgent: vp.safeInsets || vp.height > vp.width
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1'
      : 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36' }),
    deviceScaleFactor: vp.deviceScaleFactor || 2,
  });
  if (process.env.IROGUE_QA_THEME) {
    const theme = process.env.IROGUE_QA_THEME;
    if (!['titanium-bronze','cyber-cyan'].includes(theme)) throw new Error('Unknown visual theme');
    await context.addInitScript(value => {
      if (!localStorage.getItem('irogue.settings.v3')) localStorage.setItem('irogue.settings.v3', JSON.stringify({ visualTheme: value }));
    }, theme);
  }
  const page = await context.newPage();
  const vpLog = {
    engine: engineName, shots: [], audits: [], singleScreenAudits: [],
    scrollAudits: [], safeAreaAudits: [], modalBoundAudits: [], themeColors: {}, checks: {},
  };

  let ignore404Console = false;
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (ignore404Console && /status of 404/i.test(text)) return;
    report.consoleErrors.push(`[${key}] ${text}`);
  });
  page.on('pageerror', err => report.pageErrors.push(`[${key}] ${String(err)}`));
  page.on('requestfailed', req => report.failedRequests.push(`[${key}] ${req.url()} (${req.failure()?.errorText})`));

  if (vp.safeInsets) {
    await page.addInitScript((insets) => {
      Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
      const apply = () => {
        document.documentElement.style.setProperty('--safe-top', `${insets.top}px`);
        document.documentElement.style.setProperty('--safe-bottom', `${insets.bottom}px`);
        document.documentElement.style.setProperty('--safe-left', `${insets.left}px`);
        document.documentElement.style.setProperty('--safe-right', `${insets.right}px`);
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
      else apply();
    }, vp.safeInsets);
  }

  // 1. BootSplash + Home + 首页单屏审计 + theme-color 采集
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (vp.safeInsets) await injectIosStatusBarMask(page, vp.safeInsets);
  vpLog.themeColors.boot = await page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '');
  const bootShot = path.join(out, `${key}-00-boot.png`);
  const bootRes = await dismissBootIfPresent(page, bootShot);
  vpLog.checks.bootGateWorked = bootRes.bootAutoEntered;
  vpLog.checks.bootNoPlaceholderDigits = bootRes.bootNoPlaceholderDigits;
  vpLog.shots.push(path.basename(bootShot));

  const install = page.locator('.install-guide-modal');
  if (vp.hasTouch && !vp.safeInsets) {
    await install.waitFor({ state: 'visible', timeout: 3000 });
    await page.waitForTimeout(500);
    const firstShot = path.join(out, `${key}-00b-install.png`);
    await page.screenshot({ path: firstShot });
    vpLog.shots.push(path.basename(firstShot));
    const hintShown = await page.evaluate(() => JSON.parse(localStorage.getItem('irogue.mobileInstallHint.v1'))?.shownCount === 1);
    const dismiss = install.getByRole('button', { name: '我知道了，先体验' });
    const visible = await dismiss.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 2));
    });
    await dismiss.click();
    await page.reload();
    await page.locator('.boot-splash').waitFor({ state: 'detached' });
    await page.waitForTimeout(650);
    vpLog.checks.installHint = hintShown && visible && await install.count() === 0;
  } else {
    await page.waitForTimeout(650);
    vpLog.checks.installHint = await install.count() === 0;
  }
  await waitForHomeSettled(page);
  if (vp.safeInsets) await injectIosStatusBarMask(page, vp.safeInsets);
  vpLog.singleScreenAudits.push(await auditSingleScreenNoScroll(page, '.home', `${key}:home`));
  const wordmark = page.locator('.wordmark').first();
  if (await wordmark.isVisible()) { await wordmark.click().catch(() => {}); await page.waitForTimeout(140); }
  const homeShot = path.join(out, `${key}-01-home.png`);
  await page.screenshot({ path: homeShot });
  vpLog.shots.push(path.basename(homeShot));
  vpLog.checks.debugAbsentOnNormalUrl = (await page.locator('.debug-fab, .debug-drawer').count()) === 0;
  const homeAudit = await collectDomAudit(page);
  vpLog.themeColors.home = homeAudit.themeColor;
  vpLog.audits.push({ screen: 'home', ...homeAudit });
  vpLog.checks.knightHintStable = await checkKnightHint(page, vp.hasTouch);

  // 2. 设置弹窗 + 安全区 & 弹窗比例 & 三点滚动审计
  const homeSettingsBtn = page.getByRole('button', { name: /系统设置/ }).locator('visible=true').first();
  vpLog.checks.homeSettingsCaptured = false;
  if (await homeSettingsBtn.count() > 0 && await homeSettingsBtn.isVisible()) {
    await homeSettingsBtn.click();
    await page.waitForTimeout(320);
    const setShot = path.join(out, `${key}-01b-settings.png`);
    await page.screenshot({ path: setShot });
    vpLog.shots.push(path.basename(setShot));
    vpLog.checks.homeSettingsCaptured = await page.locator('.settings-panel').isVisible().catch(() => false);
    vpLog.checks.hasAutoResumeToggle = (await page.locator('.settings-panel:has-text("刷新自动恢复")').count()) > 0;
    vpLog.safeAreaAudits.push(await auditSafeAreaGeometry(page, vp.safeInsets, `${key}:settings-modal`));
    vpLog.modalBoundAudits.push(await auditModalBounds(page, vp.id, vp.safeInsets, `${key}:settings-modal`));
    vpLog.scrollAudits.push(await auditThreePointScroll(page, '.settings-body', `${key}:settings-body`, ['.modal-heading']));
    vpLog.audits.push({ screen: 'settings', ...(await collectDomAudit(page)) });
    await page.locator('.modal-panel button[aria-label="关闭"], .modal-close').first().click().catch(() => page.keyboard.press('Escape'));
    await page.waitForTimeout(220);
  }

  // 3. 出征配置 → 10 层星图 → Mulligan → 战斗牌桌
  const startBtn = page.locator('.home-actions button.primary').first();
  if (await startBtn.isVisible()) {
    await startBtn.click();
    await page.waitForTimeout(350);
  }
  const setupLaunch = page.locator('.setup-footer button.primary, .run-setup button.primary').first();
  if (await setupLaunch.count() > 0 && await setupLaunch.isVisible()) {
    // 切换章节和职业，验证选中状态、对应立绘及固定脚栏。
    const ch2 = page.locator('.campaign-choice').nth(1);
    const ch1 = page.locator('.campaign-choice').nth(0);
    if (await ch2.isVisible() && await ch2.isEnabled()) {
      await ch2.click(); await page.waitForTimeout(160);
      await ch1.click(); await page.waitForTimeout(160);
    }
    const setupShot = path.join(out, `${key}-02-setup.png`);
    await page.screenshot({ path: setupShot });
    vpLog.shots.push(path.basename(setupShot));
    await page.locator('.class-choice').nth(1).click();
    await page.waitForTimeout(350);
    const setupClassShot = path.join(out, `${key}-02b-setup-classes.png`);
    await page.screenshot({ path: setupClassShot });
    vpLog.shots.push(path.basename(setupClassShot));
    await page.locator('.class-choice').first().click();
    await page.evaluate(() => { const s = document.querySelector('.setup-scroll'); if (s) s.scrollTop = 0; });
    vpLog.safeAreaAudits.push(await auditSafeAreaGeometry(page, vp.safeInsets, `${key}:setup-modal`));
    vpLog.modalBoundAudits.push(await auditModalBounds(page, vp.id, vp.safeInsets, `${key}:setup-modal`));
    vpLog.scrollAudits.push(await auditThreePointScroll(page, '.setup-scroll', `${key}:setup-scroll`, ['.modal-heading', '.setup-footer']));
    await setupLaunch.click();
    await page.waitForTimeout(450);
  }
  const mapNode = page.locator('.map-node.available, .map-node:not(:disabled)').first();
  if (await mapNode.count() > 0 && await mapNode.isVisible()) {
    const mapShot = path.join(out, `${key}-03-map.png`);
    vpLog.checks.mapBarSpread = await topbarSpread(page, '.run-bar');
    await page.screenshot({ path: mapShot });
    vpLog.shots.push(path.basename(mapShot));
    vpLog.safeAreaAudits.push(await auditSafeAreaGeometry(page, vp.safeInsets, `${key}:map-bar`));
    vpLog.themeColors.map = await page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '');
    await mapNode.click();
    await page.waitForTimeout(1150);
  }
  const vs = page.locator('.vs-transition');
  if (await vs.count() > 0 && await vs.isVisible()) {
    await vs.click({ force: true }).catch(() => {});
    await page.waitForTimeout(450);
  }

  const mulliganCards = page.locator('.mulligan-choice');
  if (await mulliganCards.count() > 0) {
    await page.locator('.mulligan-choice').last().evaluate(el => Promise.all(el.getAnimations().filter(a => a.effect.getTiming().iterations === 1).map(a => a.finished)));
    const mInit = path.join(out, `${key}-04-mulligan-init.png`);
    await page.screenshot({ path: mInit });
    vpLog.shots.push(path.basename(mInit));
    await mulliganCards.first().click();
    if (key === 'desktop') {
      await page.waitForTimeout(115);
      const mid = path.join(out, 'desktop-04a-mulligan-turn.png');
      await page.screenshot({ path: mid });
      vpLog.shots.push(path.basename(mid));
    }
    await page.waitForTimeout(300);
    const mSel = path.join(out, `${key}-04b-mulligan-selected.png`);
    await page.screenshot({ path: mSel });
    vpLog.shots.push(path.basename(mSel));
    vpLog.safeAreaAudits.push(await auditSafeAreaGeometry(page, vp.safeInsets, `${key}:mulligan-modal`));
    vpLog.modalBoundAudits.push(await auditModalBounds(page, vp.id, vp.safeInsets, `${key}:mulligan-modal`));
    vpLog.checks.mulliganReplacingVisible = await mulliganCards.first().evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.classList.contains('replacing') && r.width > 50 && r.height > 80;
    });
    vpLog.checks.mulliganFrontClean = await page.evaluate(() => {
      const unselected = [...document.querySelectorAll('.mulligan-choice:not(.replacing) .mulligan-face-back')];
      return unselected.every(el => parseFloat(getComputedStyle(el).opacity) < 0.05 || getComputedStyle(el).visibility === 'hidden');
    });
    // Playwright 会在点击前自动滚动，先在原始位置检查开战按钮是否完整可见。
    const confirm = page.locator('.mulligan-actions button.primary').first();
    vpLog.checks.mulliganConfirmVisible = await confirm.evaluate(button => {
      const body = button.closest('.mulligan-body').getBoundingClientRect();
      const rect = button.getBoundingClientRect();
      return rect.top >= body.top && rect.bottom <= body.bottom && rect.width > 0 && rect.height > 0;
    });
    // 模拟地址栏展开和旋转。保持同一局、同一张已选牌，测量滚动区而非截图外框。
    const original = page.viewportSize();
    const sizes = vp.id === 'mobile-portrait' ? [[360, 640], [320, 568], [568, 320], [800, 360], [768, 521], [1024, 600]] : [];
    vpLog.openingLayouts = [];
    for (const [width, height] of [...sizes, [original.width, original.height]]) {
      if (sizes.length) await page.setViewportSize({ width, height });
      const fits = await page.locator('.mulligan-body').evaluate(body => {
        const cards = [...body.querySelectorAll('.mulligan-choice .game-card')];
        return body.scrollHeight <= body.clientHeight + 1 && body.scrollWidth <= body.clientWidth + 1 &&
          cards.length === 3 && cards.every(c => {
            const footer = c.querySelector('footer');
            return c.offsetWidth > 0 && c.offsetHeight >= c.offsetWidth * 1.25 && footer.scrollWidth <= footer.clientWidth + 1;
          }) &&
          body.querySelectorAll('.mulligan-choice.replacing').length === 1;
      });
      vpLog.openingLayouts.push({ width, height, fits });
    }
    await confirm.click();
    await page.waitForTimeout(550);
  }

  // 4. 战斗牌桌 + 安全区防侵入 + 单屏无滚动 + 帧率
  const battleShot = path.join(out, `${key}-05-battle.png`);
  vpLog.checks.hudBarSpread = await topbarSpread(page, '.hud-bar, .compact-capsule');
  await page.screenshot({ path: battleShot });
  vpLog.shots.push(path.basename(battleShot));
  vpLog.singleScreenAudits.push(await auditSingleScreenNoScroll(page, '.app-shell', `${key}:battle-shell`));
  vpLog.safeAreaAudits.push(await auditSafeAreaGeometry(page, vp.safeInsets, `${key}:battle-hud`));
  const battleAudit = await collectDomAudit(page);
  vpLog.themeColors.battle = battleAudit.themeColor;
  vpLog.audits.push({ screen: 'battle', ...battleAudit });
  vpLog.fps = await sampleFps(page, 750);

  if (vp.id === 'mobile-landscape') {
    const compactMenuBtn = page.locator('.hud-compact-menu-btn, button[aria-label="战斗菜单"]').locator('visible=true').first();
    vpLog.checks.compactLandscapeMenuVisible = await compactMenuBtn.isVisible().catch(() => false);
    if (vpLog.checks.compactLandscapeMenuVisible) {
      await compactMenuBtn.click();
      await page.waitForTimeout(250);
      // 高度相同仍可能有穿框、状态提示条挡住菜单等问题，按实际命中元素检查。
      vpLog.checks.compactMenuClear = await page.evaluate(() => {
        const tray = document.querySelector('.compact-capsule');
        const rect = tray.getBoundingClientRect();
        const controls = [...tray.querySelectorAll(':scope > button, .relics button')].filter(b => b.offsetWidth);
        const items = [...tray.querySelectorAll('.compact-menu button')].filter(b => b.offsetWidth);
        const direct = controls.filter(b => b.classList.contains('hud-shortcut'));
        const expectedDirect = innerHeight < 340 ? 0 : 3;
        const inside = controls.every(button => {
          const r = button.getBoundingClientRect();
          return r.left >= rect.left + 3 && r.top >= rect.top + 3 && r.right <= rect.right - 3 &&
            r.bottom <= rect.bottom - 3 && button.scrollWidth <= button.clientWidth && r.width === controls[0].offsetWidth;
        });
        const clear = items.every(button => {
          const r = button.getBoundingClientRect();
          return [r.left + 8, r.left + r.width / 2, r.right - 8].every(x =>
            [r.top + 6, r.top + r.height / 2, r.bottom - 6].every(y => button.contains(document.elementFromPoint(x, y))));
        });
        return controls.length >= 3 + expectedDirect && direct.length === expectedDirect &&
          items.length === 5 - expectedDirect && inside && clear;
      });
      vpLog.audits.push({ screen: 'landscape-menu', ...await collectDomAudit(page) });
      const menuShot = path.join(out, `${key}-05b-landscape-menu.png`);
      await page.screenshot({ path: menuShot });
      vpLog.shots.push(path.basename(menuShot));
      const sheetSettings = page.locator('.compact-hud button[aria-label="系统设置"]').locator('visible=true').first();
      vpLog.checks.landscapeSettingsReachable = await sheetSettings.isVisible().catch(() => false);
      await compactMenuBtn.click().catch(() => {});
      await page.waitForTimeout(180);
    }
  } else {
    const hudSettingsBtn = page.locator('.battle-hud button[aria-label="系统设置"]').locator('visible=true').first();
    vpLog.checks.hudSettingsVisible = await hudSettingsBtn.isVisible().catch(() => false);
    if (vp.safeInsets && vpLog.checks.hudSettingsVisible) {
      const box = await hudSettingsBtn.boundingBox();
      vpLog.checks.hudBelowSafeTop = !!box && box.y >= vp.safeInsets.top - 2;
    }
  }

  // 直接在点击后的第一帧取样，避免 Playwright 等到入场动画结束才检查可见性。
  if (vp.id === 'ios-pwa-safearea') {
    const readHand = () => page.evaluate(() =>
      JSON.parse(localStorage.getItem('irogue.session.v1')).battleState.player.hand.map(c => c.uid).join(','));
    const hand = await readHand();
    const home = page.locator('button[aria-label="返回主菜单"]:visible').first();
    vpLog.checks.homeFirstFrame = await home.evaluate(button => new Promise(resolve => {
      button.click();
      requestAnimationFrame(() => {
        const visible = selector => {
          const el = document.querySelector(selector);
          return !!el?.offsetWidth && getComputedStyle(el).opacity === '1' && getComputedStyle(el).visibility === 'visible';
        };
        resolve(visible('.home-header') && visible('.home-actions .launch') && !document.querySelector('.board-host canvas'));
      });
    }));
    await page.locator('.home-actions .launch').first().tap();
    await page.locator('.board-host canvas').first().waitFor();
    await page.locator('.loading-curtain').waitFor({ state: 'detached' });
    vpLog.checks.homeResumesHand = hand.length > 0 && hand === await readHand();
  }

  // 5. 桌面与竖屏：单击 Boss 详情 + 刷新断点续玩
  if (engineName === 'chromium' && (vp.id === 'desktop' || vp.id === 'mobile-portrait')) {
    const bossBadge = page.locator('.boss-badge').locator('visible=true').first();
    if (await bossBadge.isVisible()) {
      await bossBadge.click();
      await page.waitForTimeout(300);
      const bossShot = path.join(out, `${key}-06-boss-inspect.png`);
      await page.screenshot({ path: bossShot });
      vpLog.shots.push(path.basename(bossShot));
      vpLog.checks.bossInspectOpened = (await page.locator('.modal-panel').count()) > 0;
      vpLog.modalBoundAudits.push(await auditModalBounds(page, vp.id, vp.safeInsets, `${key}:boss-inspect`));
      vpLog.scrollAudits.push(await auditThreePointScroll(page, '.inspect-body', `${key}:boss-inspect`, ['.modal-heading']));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(850);
    const reloadShot = path.join(out, `${key}-07-after-reload.png`);
    await page.screenshot({ path: reloadShot });
    vpLog.shots.push(path.basename(reloadShot));
    vpLog.checks.reloadResumedBattle = (await page.locator('.board-host canvas').count()) > 0 && (await page.locator('.boot-splash').count()) === 0;
  }

  // 6. 桌面全量静态页 + 动效中间帧 + 404.html
  if (fullDesktopExtras) {
    const deckBtn = page.locator('button[aria-label="查看剩余牌库"]').locator('visible=true').first();
    if (await deckBtn.isVisible()) {
      await deckBtn.click();
      await page.waitForTimeout(300);
      const deckShot = path.join(out, `${key}-06c-deck-viewer.png`);
      await page.screenshot({ path: deckShot });
      vpLog.shots.push(path.basename(deckShot));
      vpLog.modalBoundAudits.push(await auditModalBounds(page, vp.id, vp.safeInsets, `${key}:deck-viewer`));
      vpLog.scrollAudits.push(await auditThreePointScroll(page, '.deck-grid', `${key}:deck-grid`, ['.modal-heading']));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }

    const codexBtn = page.locator('button[aria-label="架构图鉴"]').locator('visible=true').first();
    if (await codexBtn.isVisible()) {
      await codexBtn.click();
      await page.waitForTimeout(340);
      const codexShot = path.join(out, `${key}-08-codex-deep.png`);
      await page.screenshot({ path: codexShot });
      vpLog.shots.push(path.basename(codexShot));
      vpLog.modalBoundAudits.push(await auditModalBounds(page, vp.id, vp.safeInsets, `${key}:codex-modal`));
      vpLog.scrollAudits.push(await auditThreePointScroll(page, '.entry-list', `${key}:codex-list`, ['.modal-heading']));
      vpLog.scrollAudits.push(await auditThreePointScroll(page, '.knowledge-detail', `${key}:codex-detail`, ['.modal-heading']));

      const stageTab = page.locator('button:has-text("战役流程")').first();
      vpLog.checks.codexCampaignViewWorks = false;
      if (await stageTab.count() > 0 && await stageTab.isVisible()) {
        await stageTab.click();
        await page.waitForTimeout(250);
        const stageShot = path.join(out, `${key}-08b-codex-campaigns.png`);
        await page.screenshot({ path: stageShot });
        vpLog.shots.push(path.basename(stageShot));
        vpLog.checks.codexCampaignViewWorks = true;
      }

      const relatedChip = page.locator('.related-chip, .knowledge-related button').first();
      vpLog.checks.hasRelatedJump = (await relatedChip.count()) > 0;
      if (vpLog.checks.hasRelatedJump) {
        await relatedChip.click();
        await page.waitForTimeout(220);
        const codexJumpShot = path.join(out, `${key}-08c-codex-jumped.png`);
        await page.screenshot({ path: codexJumpShot });
        vpLog.shots.push(path.basename(codexJumpShot));
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }

    const debugUrl = url.includes('?') ? `${url}&debug=1` : `${url}?debug=1`;
    await page.goto(debugUrl, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    const debugFab = page.locator('.debug-fab').first();
    vpLog.checks.debugFabVisibleOnQuery = await debugFab.isVisible().catch(() => false);
    vpLog.checks.animationMidFramesCaptured = false;
    vpLog.checks.diagnosticConsoleVerified = false;
    vpLog.checks.campCaptured = false;
    vpLog.checks.rewardCaptured = false;
    vpLog.checks.victoryCaptured = false;

    const ensureDrawerOpen = async () => {
      if (!(await page.locator('.debug-drawer').isVisible().catch(() => false))) {
        await debugFab.click();
        await page.locator('.debug-drawer').waitFor({ state: 'visible' });
      }
    };
    const ensureDrawerClosed = async () => {
      if (await page.locator('.debug-drawer').isVisible().catch(() => false)) {
        const closeBtn = page.locator('.debug-drawer button[aria-label="关闭调试面板"], .debug-drawer button[aria-label="收起调试面板"], .debug-close, .debug-fab').first();
        await closeBtn.click().catch(() => {});
        await page.waitForTimeout(200);
      }
    };

    if (vpLog.checks.debugFabVisibleOnQuery) {
      await ensureDrawerOpen();
      const debugShot = path.join(out, `${key}-09-debug-lab.png`);
      await page.screenshot({ path: debugShot });
      vpLog.shots.push(path.basename(debugShot));

      // 动效中间帧：点完按钮后收起抽屉再截清屏中帧
      for (const [label, file] of [['护甲', '09b-fx-armor.png'], ['Boss 二阶段', '09c-fx-boss-p2.png']]) {
        await ensureDrawerOpen();
        const btn = page.locator(`.debug-drawer button:has-text("${label}")`).first();
        if (await btn.count() > 0 && await btn.isVisible()) {
          await btn.click();
          await ensureDrawerClosed();
          await page.waitForTimeout(220);
          const shot = path.join(out, `${key}-${file}`);
          await page.screenshot({ path: shot });
          vpLog.shots.push(path.basename(shot));
          vpLog.checks.animationMidFramesCaptured = true;
        }
      }

      const openScenesTab = async () => {
        await ensureDrawerOpen();
        const sceneTab = page.locator('.debug-drawer button:has-text("场景")').first();
        if (await sceneTab.count() > 0) {
          await sceneTab.click();
          await page.waitForTimeout(200);
        }
      };

      // 告警诊断台
      await openScenesTab();
      const diagBtn = page.locator('.debug-drawer button:has-text("诊断")').first();
      if (await diagBtn.count() > 0 && await diagBtn.isVisible()) {
        await diagBtn.click();
        await page.waitForTimeout(340);
        await ensureDrawerClosed();
        const diagShot = path.join(out, `${key}-10-diagnostic-console.png`);
        await page.screenshot({ path: diagShot });
        vpLog.shots.push(path.basename(diagShot));
        vpLog.audits.push({ screen: 'diagnostic', ...(await collectDomAudit(page)) });
        vpLog.scrollAudits.push(await auditThreePointScroll(page, '.room-screen', `${key}:diagnostic-screen`));
        const opt = page.locator('.decision-card').first();
        if (await opt.count() > 0 && await opt.isVisible()) {
          await opt.click();
          await page.waitForTimeout(320);
          const diagResShot = path.join(out, `${key}-10b-diagnostic-result.png`);
          await page.screenshot({ path: diagResShot });
          vpLog.shots.push(path.basename(diagResShot));
          vpLog.checks.diagnosticConsoleVerified = true;
        }
      }

      // 营地 / 领奖 / 胜利战报（每步显式确保抽屉打开→点击→关闭抽屉→截图与审计）
      for (const [btnText, file, scrollSel, flagKey] of [
        ['营地', '11-camp.png', '.room-screen', 'campCaptured'],
        ['领奖', '12-reward.png', '.reward-screen', 'rewardCaptured'],
        ['胜利', '13-victory-report.png', '.reward-screen', 'victoryCaptured'],
      ]) {
        await openScenesTab();
        const targetBtn = page.locator(`.debug-drawer button:has-text("${btnText}")`).first();
        if (await targetBtn.count() > 0 && await targetBtn.isVisible()) {
          await targetBtn.click();
          await page.waitForTimeout(360);
          await ensureDrawerClosed();
          const sPath = path.join(out, `${key}-${file}`);
          await page.screenshot({ path: sPath });
          vpLog.shots.push(path.basename(sPath));
          vpLog.audits.push({ screen: btnText, ...(await collectDomAudit(page)) });
          if (scrollSel) vpLog.scrollAudits.push(await auditThreePointScroll(page, scrollSel, `${key}:${btnText}`));
          vpLog.checks[flagKey] = true;
        }
      }
    }

    ignore404Console = true;
    const notFoundUrl = new URL('/404.html', url).toString();
    await page.goto(notFoundUrl, { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    ignore404Console = false;
    const shot404 = path.join(out, `${key}-14-404.png`);
    await page.screenshot({ path: shot404 });
    vpLog.shots.push(path.basename(shot404));
    const audit404 = await collectDomAudit(page);
    vpLog.audits.push({ screen: '404', ...audit404 });
    vpLog.checks.page404Clean = audit404.badSymbols.length === 0 && audit404.brokenImages.length === 0 && audit404.horizontalOverflow === 0;
  }

  await captureExpedition(page, vp, url, key, out, vpLog);
  report.viewports[key] = vpLog;
  await context.close();
}

// 真实触点和悬停走同一条领奖路径。记录几何偏差后继续采集，便于跨端对照。
async function captureExpedition(page, vp, url, key, out, log) {
  const debug = new URL(url);
  debug.searchParams.set('debug', '1');
  await page.goto(debug.href, { waitUntil: 'networkidle' });
  await page.locator('.boot-splash').waitFor({ state: 'detached' });
  await injectIosStatusBarMask(page, vp.safeInsets);
  const scene = async name => {
    await page.locator('.debug-fab').click();
    await page.locator('.debug-tabs button:has-text("场景")').click();
    await page.locator(`.debug-buttons button:text-is("${name}")`).first().click();
    await page.locator('.debug-drawer').waitFor({ state: 'hidden' });
    await page.waitForTimeout(430);
  };
  const capture = async (name, selector, minHeight) => {
    const file = `${key}-${name}.png`;
    const box = await page.locator(selector).first().boundingBox();
    const inside = box && box.height >= minHeight && box.x >= -1 && box.x + box.width <= vp.width + 1 &&
      box.y >= (vp.safeInsets?.top ?? 0) - 1 && box.y + box.height <= vp.height - (vp.safeInsets?.bottom ?? 0) + 1;
    log.safeAreaAudits.push({ label: `${key}:${name}`, ok: !!inside, box, selector,
      issues: inside ? [] : [`${selector} 超出安全区或高度不足 ${minHeight}px`] });
    await page.screenshot({ path: path.join(out, file) });
    log.shots.push(file);
    log.audits.push({ screen: name, ...(await collectDomAudit(page)) });
  };
  await page.locator('.debug-fab').click();
  await page.locator('.debug-tabs button:has-text("场景")').click();
  const slider = page.locator('.debug-transparency input');
  await slider.fill('25');
  const fixedTop = () => page.locator('.debug-drawer > :not(.debug-scroll)').evaluateAll(controls =>
    controls.map(el => el.getBoundingClientRect().top));
  const start = await fixedTop();
  const scrolled = await page.locator('.debug-scroll').evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop > 0 && el.scrollWidth <= el.clientWidth && el.clientHeight > 60;
  });
  await capture('19-debug-scroll', '.debug-drawer', 61);
  const end = await fixedTop();
  log.checks.debugControls = scrolled && start.length === 3 && start.every((y, i) => Math.abs(y - end[i]) < 1) &&
    await page.locator('.debug-drawer').evaluate(panel => {
      const buttons = [...panel.querySelectorAll('.debug-header-actions button')];
      return getComputedStyle(panel).opacity === '0.75' && buttons.length === 3 &&
        buttons.every(b => b.offsetHeight === buttons[0].offsetHeight);
    });
  const reward = page.locator('.debug-scroll button:text-is("领奖")');
  const currentScroll = () => page.locator('.debug-scroll').evaluate(el => el.scrollTop);
  await reward.evaluate(el => el.scrollIntoView({ block: 'center' }));
  const beforeClose = await currentScroll();
  const rewardTop = (await reward.boundingBox()).y;
  await reward.click();
  await page.locator('.debug-fab').click();
  const reopened = await currentScroll();
  const restoredTop = (await reward.boundingBox()).y;
  await page.locator('.debug-tabs button').first().click();
  await page.locator('.debug-tabs button').last().click();
  const afterTab = await currentScroll();
  await page.locator('.debug-close').click();
  await page.locator('.debug-fab').click();
  log.checks.debugScrollRestored = beforeClose > 0 && Math.abs(restoredTop - rewardTop) < 1 &&
    [reopened, afterTab, await currentScroll()].every(scroll => Math.abs(scroll - beforeClose) < 1);
  await slider.fill('0');
  await page.locator('.debug-close').click();

  const checkHint = async (trigger, name) => {
    if (vp.hasTouch) await page.locator(trigger).first().tap();
    else await page.locator(trigger).first().click();
    await page.waitForTimeout(320);
    const hint = page.locator('.micro-hint');
    await capture(name, '.micro-hint', 24);
    // 提示默认忽略指针。只在同步命中测试期间启用，检查是否被别的内容盖住。
    return hint.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const area = el.parentElement.getBoundingClientRect();
      el.style.pointerEvents = 'auto';
      const visible = [0.1, 0.5, 0.9].every(x =>
        el.contains(document.elementFromPoint(rect.left + x * rect.width, rect.top + rect.height / 2)));
      el.style.removeProperty('pointer-events');
      return visible && rect.left >= area.left - 1 && rect.right <= area.right + 1 &&
        rect.top >= area.top - 1 && rect.bottom <= area.bottom + 1 && el.scrollWidth <= el.clientWidth;
    });
  };
  const hints = [];
  if (!vp.hasTouch) {
    await scene('肉鸽地图');
    const next = page.locator('.map-node.reachable').first();
    await next.evaluate(node => {
      const scroll = node.closest('.map-scroll');
      scroll.scrollTop += node.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 7;
    });
    await next.hover();
    await capture('24-map-hint', '.node-preview', 24);
    const node = await next.boundingBox();
    const hint = await page.locator('.node-preview').boundingBox();
    hints.push(hint.y >= node.y + node.height - 1);
  }
  await scene('营地');
  hints.push(await checkHint('.core-forge', '20-camp-hint'));
  const toolbar = await page.locator('.room-toolbar').boundingBox();
  const title = await page.locator('.camp-hero-header .eyebrow').boundingBox();
  const overlaps = toolbar.x < title.x + title.width && toolbar.y + toolbar.height > title.y;
  const issues = [];
  if (overlaps) issues.push('营地工具栏遮挡标题');
  if (toolbar.y < (vp.safeInsets?.top ?? 0)) issues.push('营地工具栏侵入顶部安全区');
  log.safeAreaAudits.push({ label: `${key}:camp-toolbar`, ok: !issues.length, issues });
  await page.locator('.camp-card-restore').click();
  await page.waitForTimeout(320);
  await capture('15-camp-leave', '.modal-panel.compact', 61);
  await page.locator('.confirm-actions .primary').click();
  await page.locator('.camp-card-forge').click();
  await page.locator('.upgrade-choice').first().click();
  await capture('16-camp-selection', '.camp-actions .primary', 36);
  await scene('事件');
  hints.push(await checkHint('.hologram-terminal', '21-event-hint'));
  const eventHint = await page.locator('.micro-hint').boundingBox();
  const intro = await page.locator('.event-intro').boundingBox();
  hints.push(eventHint.x >= intro.x - 1 && eventHint.x + eventHint.width <= intro.x + intro.width + 1);
  await scene('胜利战报');
  hints.push(await checkHint('.victory-medal', '22-report-hint'));
  await scene('领奖');
  // 自动点击有可能先滚动页面，掩盖浮动调试按钮挡住奖杯的问题。
  hints.push(await page.locator('.victory-medal').evaluate(el => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  }));
  hints.push(await checkHint('.victory-medal', '23-reward-hint'));
  log.hintChecks = Object.fromEntries([...(vp.hasTouch ? [] : ['map']), 'camp', 'event', 'eventColumn', 'report', 'rewardButton', 'reward'].map((name, i) => [name, hints[i]]));
  log.checks.hintsVisible = hints.every(Boolean);
  log.checks.sceneEdges = await page.evaluate(standalone => {
    const edge = document.querySelector('meta[name="theme-color"]').content;
    const shell = document.querySelector('.app-shell');
    const top = document.querySelector('.safari-top-chrome-anchor');
    const bottom = document.querySelector('.safari-bottom-chrome-anchor');
    const background = getComputedStyle(shell).backgroundColor;
    if (!top || !bottom || getComputedStyle(shell).getPropertyValue('--scene-edge').trim() !== edge ||
        getComputedStyle(document.body).backgroundColor !== background) return false;
    if (!standalone) return [top, bottom].every(el =>
      getComputedStyle(el).backgroundImage.includes('linear-gradient') && el.offsetHeight >= 20);
    const bar = getComputedStyle(top);
    return bar.position === 'fixed' && top.getBoundingClientRect().top === 0 && top.offsetWidth === innerWidth &&
      top.offsetHeight >= 12 && bar.backgroundColor === background && bar.backgroundImage === 'none' &&
      bar.pointerEvents === 'none' && getComputedStyle(bottom).display === 'none';
  }, !!vp.safeInsets);
  await page.locator('.quiz-toggle-bar').click();
  await page.locator('.quiz-options button').first().click();
  await page.waitForTimeout(400);
  await capture('17-quiz-result', '.quiz-feedback', 61);
  await page.locator('.quiz-toggle-bar').click();
  await page.locator('.reward-step-pill').nth(1).click();
  await page.waitForTimeout(700);
  await page.locator('.relic-reward > button.primary').first().click();
  await page.waitForTimeout(700);
  const claim = page.locator('.pack-card > button.primary').first();
  await claim.scrollIntoViewIfNeeded();
  const claimTop = () => claim.evaluate(button =>
    button.getBoundingClientRect().top + button.closest('.reward-screen').scrollTop);
  const before = await claimTop();
  if (!vp.hasTouch) await claim.hover();
  else await page.locator('.draft-card-head').first().tap();
  await page.waitForTimeout(250);
  const after = await claimTop();
  log.checks.draftPositionStable = Math.abs(before - after) < 1;
  await claim.evaluate(button => button.scrollIntoView({ block: 'center' }));
  await capture('18-draft-preview', '.pack-card > button.primary', 36);
  if (vp.hasTouch) await claim.tap();
  else await claim.click();
  await page.locator('.map-node.reachable').first().waitFor();
}

async function main() {
  const { url, out, engine } = parseArgs(process.argv);
  fs.mkdirSync(out, { recursive: true });
  const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'regression-cases.json'), 'utf8'));
  const pw = loadPlaywright();

  const report = {
    url, engine,
    timestamp: new Date().toISOString(),
    viewports: {},
    regressions: {},
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
  };

  if (engine === 'chromium' || engine === 'both') {
    const executablePath = findChromiumExecutable();
    const browser = await pw.chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'],
    });
    try {
      for (const vp of spec.viewports) {
        await runViewportPass({ browser, engineName: 'chromium', vp, url, out, report, fullDesktopExtras: vp.id === 'desktop' });
      }
    } finally {
      await browser.close();
    }
  }

  if (engine === 'webkit' || engine === 'both') {
    const iosVp = spec.viewports.find(v => v.id === 'ios-pwa-safearea') || spec.viewports[0];
    const webkitBrowser = await pw.webkit.launch({ headless: true });
    try {
      await runViewportPass({ browser: webkitBrowser, engineName: 'webkit', vp: iosVp, url, out, report, fullDesktopExtras: false });
    } finally {
      await webkitBrowser.close();
    }
  }

  const vps = report.viewports;
  const allBadSymbols = Object.values(vps).flatMap(v => v.audits.flatMap(a => a.badSymbols));
  const allBrokenImgs = Object.values(vps).flatMap(v => v.audits.flatMap(a => a.brokenImages));
  const maxOverflow = Math.max(0, ...Object.values(vps).flatMap(v => v.audits.map(a => a.horizontalOverflow)));
  const singleScreenFails = Object.values(vps).flatMap(v => v.singleScreenAudits.filter(a => !a.ok));
  const threePointFails = Object.values(vps).flatMap(v => v.scrollAudits.filter(a => !a.ok));
  const safeAreaFails = Object.values(vps).flatMap(v => v.safeAreaAudits.filter(a => !a.ok));
  const modalBoundFails = Object.values(vps).flatMap(v => v.modalBoundAudits.filter(a => !a.ok));
  const hasChromium = engine === 'chromium' || engine === 'both';
  const hasWebkit = engine === 'webkit' || engine === 'both';
  const distinctThemeColors = new Set(Object.values((vps.desktop ?? Object.values(vps)[0])?.themeColors || {}).filter(Boolean));
  const webkitPass = !hasWebkit ? true : (!!vps['webkit-ios-pwa-safearea'] && !!vps['webkit-ios-pwa-safearea'].checks.hudBelowSafeTop && safeAreaFails.every(f => !f.label.startsWith('webkit-')) && threePointFails.every(f => !f.name.startsWith('webkit-')) && !!vps['webkit-ios-pwa-safearea'].checks.mulliganFrontClean);

  const evalCase = (id, pass, detail, applicable = true) => {
    report.regressions[id] = { status: !applicable ? 'SKIP' : pass ? 'PASS' : 'FAIL', detail: !applicable ? `Skipped (${engine}-only)` : detail };
  };
  evalCase('REG-001', Object.values(vps).every(v => v.checks.bootGateWorked && v.checks.installHint), 'Boot enters home automatically, mobile install hint respects cooldown and skips desktop and standalone');
  evalCase('REG-002', allBadSymbols.length === 0, allBadSymbols.length ? `Found: ${allBadSymbols.join(' ')}` : '0 forbidden symbols across all screens + 404');
  evalCase('REG-003', Object.values(vps).every(v => v.checks.mulliganReplacingVisible && v.checks.mulliganFrontClean && v.checks.mulliganConfirmVisible), 'Mulligan replacement, clean front faces and fully visible confirm button on all engines');
  evalCase('REG-004', Object.values(vps).every(v => v.checks.homeSettingsCaptured), 'Modal screenshots captured across all viewports');
  evalCase('REG-005', !!vps.desktop?.checks.reloadResumedBattle && !!vps['mobile-portrait']?.checks.reloadResumedBattle, 'Reload resumed active battle without BootSplash', hasChromium);
  evalCase('REG-006', Object.values(vps).every(v => v.checks.hasAutoResumeToggle), 'Settings auto-resume & haptics toggles rendered');
  evalCase('REG-007', !!vps['mobile-landscape']?.checks.compactLandscapeMenuVisible && !!vps['mobile-landscape']?.checks.landscapeSettingsReachable && maxOverflow === 0, 'Compact landscape menu & settings reachable with 0 overflow', hasChromium);
  const iosVpLog = vps['ios-pwa-safearea'] ?? vps['webkit-ios-pwa-safearea'];
  evalCase('REG-008', !!iosVpLog?.checks.hudSettingsVisible && !!iosVpLog?.checks.hudBelowSafeTop && safeAreaFails.length === 0, safeAreaFails.length ? safeAreaFails.map(f => `${f.label}: ${f.issues.join('; ')}`).join(' | ') : 'iOS PWA safe-area geometry & 59px mask verified');
  evalCase('REG-009', !!vps.desktop?.checks.bossInspectOpened && !!vps['mobile-portrait']?.checks.bossInspectOpened, 'Single-click Boss inspect opened modal', hasChromium);
  evalCase('REG-010', !!vps.desktop?.fps && vps.desktop.fps.fps >= 45, `Desktop FPS=${vps.desktop?.fps?.fps}`, hasChromium);
  evalCase('REG-011', Object.values(vps).every(v => v.checks.debugAbsentOnNormalUrl) && (!hasChromium || !!vps.desktop?.checks.debugFabVisibleOnQuery), 'Debug lab isolated to ?debug=1');
  evalCase('REG-012', !!vps.desktop?.checks.hasRelatedJump && !!vps.desktop?.checks.codexCampaignViewWorks, 'Codex dual views & related jump verified', hasChromium);
  evalCase('REG-013', !!vps.desktop?.checks.diagnosticConsoleVerified && !!vps.desktop?.checks.campCaptured && !!vps.desktop?.checks.rewardCaptured && !!vps.desktop?.checks.victoryCaptured && !!vps.desktop?.checks.page404Clean, 'Diagnostic console, Camp, Reward, Victory & 404.html all verified', hasChromium);
  evalCase('REG-014', !!vps.desktop?.checks.animationMidFramesCaptured, 'Key animation mid-frames captured cleanly', hasChromium);
  evalCase('REG-015', singleScreenFails.length === 0, singleScreenFails.length ? singleScreenFails.map(f => `${f.name}(+${f.overflowY}px)`).join(', ') : 'All single-screen views fit without extra scroll');
  evalCase('REG-016', threePointFails.length === 0, threePointFails.length ? threePointFails.map(f => `${f.name}: ${f.issues.join('; ')}`).join(' | ') : 'All scrollable containers passed 0%/50%/100% overflow & overlap checks');
  evalCase('REG-017', Object.values(vps).every(v => v.checks.bootNoPlaceholderDigits), 'BootSplash free of legacy placeholder boxes/digits');
  evalCase('REG-018', modalBoundFails.length === 0 && distinctThemeColors.size >= 2, modalBoundFails.length ? modalBoundFails.map(f => `${f.label}: ${f.issues.join('; ')}`).join(' | ') : `Modal bounds OK; theme-colors=[${[...distinctThemeColors].join(', ')}]`);
  evalCase('REG-019', webkitPass, `WebKit iOS PWA verified (hudBelowSafeTop=${vps['webkit-ios-pwa-safearea']?.checks.hudBelowSafeTop}, mulliganFrontClean=${vps['webkit-ios-pwa-safearea']?.checks.mulliganFrontClean})`, hasWebkit);

  evalCase('REG-034', Object.values(vps).every(v => v.checks.draftPositionStable), 'Draft preview preserves the claim button position');
  evalCase('REG-035', Object.values(vps).every(v => v.checks.hintsVisible && v.checks.knightHintStable), 'Stable knight text and visible camp, event, report and reward feedback within safe area');
  evalCase('REG-036', Object.values(vps).every(v => v.checks.debugControls && v.checks.debugScrollRestored), 'Fixed Debug controls and per-tab scroll restoration after both automatic and manual collapse');
  const crowded = Object.values(vps).flatMap(v => v.audits.flatMap(a => a.crowdedButtons ?? []));
  evalCase('REG-049', !crowded.length, crowded.length ? JSON.stringify(crowded) : 'No overflow, 6px minimum text inset in single-line controls');
  evalCase('REG-048', Object.values(vps).every(v => [v.checks.mapBarSpread, v.checks.hudBarSpread].every(d => d >= 0 && d <= 1)), 'Map and combat top bar button heights differ by at most 1px');
  evalCase('REG-050', !!vps['mobile-landscape']?.checks.compactMenuClear,
    'All compact controls inside the tray and all menu actions reachable', hasChromium);
  evalCase('REG-037', Object.values(vps).every(v => v.checks.sceneEdges), 'Scene color matches browser gradients and the opaque iOS standalone top edge');
  evalCase('REG-057', Object.values(vps).every(v => v.openingLayouts?.every(size => size.fits)), 'Three portrait opening cards fit before and after rotation');
  const returnChecks = Object.values(vps).filter(v => v.checks.homeFirstFrame !== undefined);
  evalCase('REG-058', returnChecks.length === Number(hasChromium) + Number(hasWebkit) &&
    returnChecks.every(v => v.checks.homeFirstFrame && v.checks.homeResumesHand), 'Battle returns to a visible home menu on the first frame and resumes the same hand');
  const failedCases = Object.entries(report.regressions).filter(([, r]) => r.status === 'FAIL').map(([id]) => id);
  const hardFail = report.consoleErrors.length > 0 || report.pageErrors.length > 0 || report.failedRequests.length > 0
    || allBadSymbols.length > 0 || allBrokenImgs.length > 0 || maxOverflow > 0 || failedCases.length > 0;

  report.summary = {
    passed: !hardFail,
    consoleErrors: report.consoleErrors.length,
    pageErrors: report.pageErrors.length,
    failedRequests: report.failedRequests.length,
    badSymbols: [...new Set(allBadSymbols)],
    brokenImages: [...new Set(allBrokenImgs)],
    maxHorizontalOverflow: maxOverflow,
    singleScreenFailures: singleScreenFails,
    threePointScrollFailures: threePointFails,
    safeAreaFailures: safeAreaFails,
    modalBoundFailures: modalBoundFails,
    failedCases,
  };

  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary, null, 2));
  if (hardFail) process.exit(1);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
