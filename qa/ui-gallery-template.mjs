/** 生成零外部依赖、适配桌面工作台与移动端审图交互的静态 UI 基准画廊 HTML。 */
export function renderGalleryHtml(meta) {
  const payload = JSON.stringify(meta).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>iRogue UI 基准画廊</title>
<style>
  :root {
    --bg: #080d16;
    --bg-elev: #0f1726;
    --panel: #131d30;
    --panel-2: #19263e;
    --border: rgba(216, 178, 114, 0.22);
    --border-soft: rgba(255, 255, 255, 0.1);
    --text: #eef3fb;
    --muted: #8ea3c2;
    --gold: #e6c27a;
    --gold-bg: rgba(230, 194, 122, 0.16);
    --ok: #3cd8a4;
    --warn: #f5b952;
    --err: #ff6b86;
    --cyan: #4de3ef;
    --radius: 12px;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { scroll-behavior: smooth; }
  body {
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;
    line-height: 1.45;
    -webkit-tap-highlight-color: transparent;
  }
  button, input, select { font: inherit; color: inherit; }
  button, .link-btn, .shot-tile, .lb-head, .lb-bars, .lb-foot {
    touch-action: manipulation;
    -webkit-user-select: none;
    user-select: none;
  }
  button:focus, .link-btn:focus { outline: none; }
  button:focus-visible, .link-btn:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
  button:active:not(:disabled), .link-btn:active { filter: brightness(1.12); transform: scale(.97); }
  a { color: inherit; text-decoration: none; }

  /* 顶部精简标题栏 */
  .topbar {
    position: sticky; top: 0; z-index: 40;
    background: rgba(8, 13, 22, 0.92);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--border);
    padding: max(8px, env(safe-area-inset-top)) 14px 8px;
  }
  .topbar-inner {
    max-width: 1680px; margin: 0 auto;
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
  }
  .brand { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .brand h1 { font-size: 16px; color: var(--gold); white-space: nowrap; letter-spacing: .2px; }
  .pill {
    font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px;
    background: var(--panel); border: 1px solid var(--border-soft); color: var(--muted);
    white-space: nowrap;
  }
  .pill.ok { color: var(--ok); border-color: rgba(60,216,164,.35); background: rgba(18,54,44,.45); }
  .pill.warn { color: var(--warn); border-color: rgba(245,185,82,.45); background: rgba(68,48,14,.55); }
  .pill.err { color: var(--err); border-color: rgba(255,107,134,.5); background: rgba(74,18,30,.6); }
  .top-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .seg {
    display: inline-flex; background: var(--panel); border: 1px solid var(--border-soft);
    border-radius: 8px; padding: 2px; gap: 2px;
  }
  .seg button {
    border: 0; background: transparent; color: var(--muted); cursor: pointer;
    font-size: 12px; padding: 4px 9px; border-radius: 6px; white-space: nowrap;
  }
  .seg button.active { background: var(--gold-bg); color: var(--gold); font-weight: 600; }
  .link-btn {
    display: inline-flex; align-items: center; gap: 4px;
    background: var(--panel); border: 1px solid var(--border);
    color: var(--gold); border-radius: 8px; padding: 5px 10px;
    font-size: 12px; font-weight: 600; white-space: nowrap; cursor: pointer;
  }

  /* 工作台主体：桌面左侧目录 + 右侧画廊；移动端单列 */
  .shell {
    max-width: 1680px; margin: 0 auto;
    display: flex; align-items: flex-start; gap: 16px;
    padding: 12px 14px max(48px, env(safe-area-inset-bottom));
  }
  .sidebar {
    display: none;
    width: 248px; flex-shrink: 0;
    position: sticky; top: 56px;
    max-height: calc(100vh - 72px); overflow-y: auto;
    background: var(--bg-elev); border: 1px solid var(--border-soft);
    border-radius: var(--radius); padding: 10px;
  }
  .sidebar::-webkit-scrollbar { width: 5px; }
  .sidebar::-webkit-scrollbar-thumb { background: rgba(255,255,255,.14); border-radius: 4px; }
  .nav-group { margin-bottom: 10px; }
  .nav-group-title {
    font-size: 11px; font-weight: 700; color: var(--muted); letter-spacing: .5px;
    padding: 4px 8px; display: flex; justify-content: space-between;
  }
  .nav-item {
    width: 100%; text-align: left; background: transparent; border: 0;
    color: #c5d4ea; font-size: 12.5px; padding: 5px 8px; border-radius: 7px;
    cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 6px;
  }
  .nav-item.active { background: var(--gold-bg); color: var(--gold); font-weight: 600; }
  .nav-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
  .dot.err { background: var(--err); }
  .dot.warn { background: var(--warn); }

  .main { flex: 1; min-width: 0; }

  /* 轻量吸顶筛选栏 */
  .toolbar {
    position: sticky; top: 47px; z-index: 30;
    background: rgba(8, 13, 22, 0.92);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    border: 1px solid var(--border-soft);
    border-radius: var(--radius);
    padding: 8px 10px;
    margin-bottom: 12px;
    display: flex; flex-direction: column; gap: 7px;
  }
  .tool-row { display: flex; align-items: center; gap: 8px; }
  .search-wrap { position: relative; flex: 1; min-width: 0; }
  .search-wrap input {
    width: 100%; padding: 6px 28px 6px 10px; border-radius: 8px;
    background: #0a101d; border: 1px solid rgba(255,255,255,.14);
    font-size: 13px; outline: none;
  }
  .search-wrap input:focus { border-color: var(--gold); }
  .clear-btn {
    position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
    background: rgba(255,255,255,.14); border: 0; color: var(--text);
    width: 18px; height: 18px; border-radius: 50%; font-size: 12px;
    display: none; align-items: center; justify-content: center; cursor: pointer;
  }
  .clear-btn.show { display: inline-flex; }
  .jump-select {
    max-width: 148px; padding: 6px 8px; border-radius: 8px;
    background: #0d1524; border: 1px solid rgba(255,255,255,.14);
    font-size: 12px; color: var(--text); outline: none; cursor: pointer;
  }
  .reset-btn {
    display: none; background: rgba(230,194,122,.14); border: 1px solid rgba(230,194,122,.45);
    color: var(--gold); border-radius: 7px; padding: 5px 9px; font-size: 11.5px;
    cursor: pointer; white-space: nowrap;
  }
  .reset-btn.show { display: inline-flex; align-items: center; }
  .count-tag { font-size: 11.5px; color: var(--muted); white-space: nowrap; }

  .rail {
    display: flex; align-items: center; gap: 6px;
    overflow-x: auto; flex-wrap: nowrap;
    scrollbar-width: none; -webkit-overflow-scrolling: touch;
  }
  .rail::-webkit-scrollbar { display: none; }
  .chip {
    flex: 0 0 auto;
    background: #0d1524; color: var(--muted); border: 1px solid rgba(255,255,255,.12);
    border-radius: 999px; padding: 3px 10px; font-size: 12px; cursor: pointer;
    white-space: nowrap; transition: border-color .15s, color .15s;
  }
  .chip.active { background: var(--gold-bg); color: var(--gold); border-color: rgba(230,194,122,.6); font-weight: 600; }
  .chip.err.active { background: rgba(255,107,134,.18); color: var(--err); border-color: rgba(255,107,134,.6); }
  .chip.warn.active { background: rgba(245,185,82,.18); color: var(--warn); border-color: rgba(245,185,82,.6); }
  .chip-num { opacity: .65; font-size: 10.5px; margin-left: 3px; }
  .rail-sep { width: 1px; height: 14px; background: rgba(255,255,255,.12); flex: 0 0 auto; }

  /* 分类分区头（可折叠） */
  .section-bar {
    width: 100%; background: transparent; border: 0; text-align: left; cursor: pointer;
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    margin: 16px 0 8px; padding: 4px 4px; border-radius: 6px;
  }
  .section-bar:first-child { margin-top: 2px; }
  .section-bar-left { display: flex; align-items: center; gap: 8px; }
  .section-bar h2 { font-size: 13px; color: var(--gold); font-weight: 700; letter-spacing: .4px; }
  .section-bar span { font-size: 11.5px; color: var(--muted); }
  .section-caret { font-size: 11px; color: var(--muted); transition: transform .15s; }
  .section-bar.collapsed .section-caret { transform: rotate(-90deg); }

  .scene-block {
    background: var(--bg-elev);
    border: 1px solid var(--border-soft);
    border-radius: var(--radius);
    padding: 10px 12px 12px;
    margin-bottom: 12px;
    scroll-margin-top: 158px;
  }
  .scene-block.has-issue { border-color: rgba(255,107,134,.55); }
  .scene-block.has-diff { border-color: rgba(245,185,82,.45); }
  .scene-head {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    margin-bottom: 9px; flex-wrap: wrap;
  }
  .scene-head-left { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
  .scene-title { font-size: 14px; font-weight: 700; color: var(--text); }
  .scene-id {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px; color: var(--muted); background: rgba(255,255,255,.06);
    padding: 1px 6px; border-radius: 5px;
  }
  .comp-tags { display: flex; gap: 4px; flex-wrap: wrap; }
  .comp-tag {
    font-size: 10.5px; color: #9fb8dc; background: rgba(77,227,239,.08);
    border: 1px solid rgba(77,227,239,.2); border-radius: 5px;
    padding: 1px 6px; cursor: pointer;
  }
  .scene-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .strip-hint { font-size: 10.5px; color: var(--muted); opacity: .8; white-space: nowrap; }
  .mini-btn {
    background: var(--panel); border: 1px solid var(--border-soft); color: var(--muted);
    border-radius: 6px; padding: 3px 8px; font-size: 11px; cursor: pointer; white-space: nowrap;
  }

  /* 场景内多端横排条 */
  .shot-strip {
    display: flex; gap: 10px; align-items: flex-start;
    overflow-x: auto; scroll-snap-type: x proximity;
    -webkit-overflow-scrolling: touch; padding-bottom: 4px;
  }
  .shot-strip::-webkit-scrollbar { height: 6px; }
  .shot-strip::-webkit-scrollbar-thumb { background: rgba(255,255,255,.15); border-radius: 4px; }

  .shot-tile {
    flex: 0 0 auto; scroll-snap-align: start;
    background: var(--panel); border: 1px solid rgba(255,255,255,.1);
    border-radius: 9px; overflow: hidden; cursor: pointer;
    transition: border-color .15s, transform .15s;
    display: flex; flex-direction: column;
  }
  .shot-tile.has-issue { border-color: rgba(255,107,134,.7); }
  .shot-tile.has-diff { border-color: rgba(245,185,82,.6); }
  .shot-media {
    position: relative; background: #04070d;
    display: flex; align-items: center; justify-content: center; overflow: hidden;
  }
  .shot-strip .shot-media img {
    height: 224px; width: auto; max-width: 82vw; display: block; object-fit: contain;
  }
  .shot-foot {
    padding: 5px 8px; font-size: 11px; color: var(--muted);
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
    background: var(--panel); border-top: 1px solid rgba(255,255,255,.06);
  }
  .vp-name { color: #d5e1f2; font-weight: 600; white-space: nowrap; }
  .vp-dim { font-size: 10px; opacity: .75; white-space: nowrap; }

  .badge {
    position: absolute; top: 6px; right: 6px; font-size: 10.5px; font-weight: 700;
    padding: 2px 7px; border-radius: 999px; backdrop-filter: blur(6px);
  }
  .badge.diff { background: rgba(68,48,14,.92); color: var(--warn); border: 1px solid rgba(245,185,82,.55); }
  .badge.err { background: rgba(74,18,30,.94); color: var(--err); border: 1px solid rgba(255,107,134,.6); }
  .badge.new { background: rgba(14,48,60,.9); color: var(--cyan); border: 1px solid rgba(77,227,239,.45); }

  /* 平铺网格模式 */
  .flat-grid {
    display: grid; gap: 12px;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  }
  .flat-grid.portrait-mode {
    grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  }
  .flat-grid .shot-tile { width: 100%; }
  .flat-grid .shot-media { width: 100%; }
  .flat-grid .shot-media img { width: 100%; height: 100%; object-fit: contain; display: block; }
  .flat-grid .shot-foot { flex-direction: column; align-items: flex-start; gap: 2px; padding: 7px 9px; }
  .flat-title { font-size: 12.5px; font-weight: 700; color: var(--text); width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .flat-sub { font-size: 11px; color: var(--muted); display: flex; justify-content: space-between; width: 100%; gap: 6px; }

  .empty {
    text-align: center; padding: 44px 16px; color: var(--muted);
    background: var(--bg-elev); border-radius: var(--radius); border: 1px dashed rgba(255,255,255,.16);
    display: flex; flex-direction: column; align-items: center; gap: 12px;
  }
  .meta-footer {
    margin-top: 22px; text-align: center; font-size: 11.5px; color: var(--muted); opacity: .8;
  }

  .btt {
    position: fixed; right: 16px; bottom: max(18px, env(safe-area-inset-bottom)); z-index: 35;
    width: 40px; height: 40px; border-radius: 50%;
    background: rgba(19, 29, 48, 0.92); border: 1px solid var(--border);
    color: var(--gold); font-size: 16px; cursor: pointer;
    display: none; align-items: center; justify-content: center;
    box-shadow: 0 6px 20px rgba(0,0,0,.45);
  }
  .btt.show { display: inline-flex; }

  /* ===== 沉浸式审图灯箱（定点缩放 + 拖拽平移 + 滚轮/双指缩放） ===== */
  .lb {
    position: fixed; inset: 0; background: rgba(4, 7, 14, 0.97); z-index: 99;
    display: none; flex-direction: column;
    padding: max(8px, env(safe-area-inset-top)) 12px max(10px, env(safe-area-inset-bottom));
  }
  .lb.open { display: flex; }
  .lb-head {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,.1);
  }
  .lb-title-wrap { min-width: 0; flex: 1; }
  .lb-title { font-size: 14.5px; font-weight: 700; color: var(--gold); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lb-sub { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lb-head-actions { display: flex; gap: 5px; flex-shrink: 0; align-items: center; }
  .lb-btn {
    background: var(--panel-2); color: var(--text); border: 1px solid rgba(255,255,255,.16);
    border-radius: 7px; padding: 5px 10px; font-size: 12px; cursor: pointer; white-space: nowrap;
    display: inline-flex; align-items: center; justify-content: center;
  }
  .lb-btn.active { background: var(--gold-bg); color: var(--gold); border-color: var(--gold); font-weight: 600; }
  .lb-btn.primary { border-color: rgba(230,194,122,.5); color: var(--gold); }

  .zoom-ctrl {
    display: inline-flex; align-items: center; gap: 2px;
    background: var(--panel); border: 1px solid rgba(255,255,255,.15);
    border-radius: 7px; padding: 2px;
  }
  .zoom-ctrl button {
    background: transparent; border: 0; color: var(--text); cursor: pointer;
    padding: 3px 7px; border-radius: 5px; font-size: 12px; min-width: 26px;
  }
  .zoom-ctrl .zoom-readout { font-variant-numeric: tabular-nums; color: var(--gold); font-weight: 600; min-width: 44px; text-align: center; }

  .lb-bars {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px;
    padding: 7px 0; border-bottom: 1px solid rgba(255,255,255,.08);
  }
  .lb-vp-rail {
    display: flex; align-items: center; gap: 5px; overflow-x: auto; flex-wrap: nowrap;
    scrollbar-width: none; max-width: 100%;
  }
  .lb-vp-rail::-webkit-scrollbar { display: none; }
  .lb-modes { display: flex; gap: 5px; flex-wrap: wrap; }
  .lb-modes.hidden { display: none; }

  .lb-stage-wrap {
    flex: 1; min-height: 0; position: relative; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
    user-select: none; -webkit-user-select: none;
  }
  .lb-stage {
    width: 100%; height: 100%; position: relative; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
    padding: 0; touch-action: none;
  }
  .lb-carousel {
    position: relative; width: 100%; height: 100%;
    will-change: transform;
  }
  .lb-carousel.anim { transition: transform .24s cubic-bezier(.22, .85, .32, 1); }
  .lb-slide {
    position: absolute; inset: 0; padding: 10px 4px;
    display: flex; align-items: center; justify-content: center;
    overflow: hidden;
  }
  .lb-slide-prev { transform: translate3d(calc(-100% - 20px), 0, 0); }
  .lb-slide-curr { transform: translate3d(0, 0, 0); }
  .lb-slide-next { transform: translate3d(calc(100% + 20px), 0, 0); }
  .lb-slide img {
    max-width: 100%; max-height: 100%; object-fit: contain;
    border-radius: 8px; border: 1px solid rgba(255,255,255,.16); background: #04070d;
    display: block; -webkit-user-drag: none; user-select: none;
  }
  .lb-slide img.single {
    transform-origin: center center;
    will-change: transform; cursor: zoom-in;
  }
  .lb-slide img.single.anim { transition: transform .18s cubic-bezier(.2, .8, .2, 1); }
  .lb-slide img.single.is-zoomed { cursor: grab; border-radius: 4px; }
  .lb-slide img.single.is-dragging { cursor: grabbing; }

  .lb-hint {
    position: absolute; top: 10px; left: 50%; transform: translateX(-50%);
    background: rgba(8, 13, 22, 0.84); border: 1px solid rgba(255,255,255,.14);
    color: var(--muted); font-size: 11px; padding: 3px 10px; border-radius: 999px;
    pointer-events: none; white-space: nowrap; transition: opacity .35s;
  }
  .lb-hint.hide { opacity: 0; }
  .show-sm { display: none; }

  .lb-arrow {
    position: absolute; top: 50%; transform: translateY(-50%); z-index: 4;
    width: 38px; height: 56px; border-radius: 10px;
    background: rgba(17, 25, 40, 0.78); border: 1px solid rgba(255,255,255,.18);
    color: var(--text); font-size: 22px; cursor: pointer;
    display: flex; align-items: center; justify-content: center;
  }
  .lb-arrow.prev { left: 6px; }
  .lb-arrow.next { right: 6px; }

  /* 交互式卷帘对比（Before/After Slider） */
  .wipe-box {
    position: relative; display: inline-block; max-width: 100%; max-height: 100%;
    border-radius: 8px; overflow: hidden; border: 1px solid rgba(255,255,255,.18);
    user-select: none; touch-action: none; background: #04070d;
  }
  .wipe-box img { display: block; max-width: calc(100vw - 40px); max-height: calc(100vh - 220px); object-fit: contain; pointer-events: none; }
  .wipe-top { position: absolute; inset: 0; overflow: hidden; }
  .wipe-top img { width: 100%; height: 100%; object-fit: contain; }
  .wipe-line {
    position: absolute; top: 0; bottom: 0; width: 2px; background: var(--gold);
    box-shadow: 0 0 10px rgba(230,194,122,.8); pointer-events: none;
  }
  .wipe-handle {
    position: absolute; top: 50%; transform: translate(-50%, -50%);
    width: 34px; height: 34px; border-radius: 50%;
    background: rgba(15, 23, 38, 0.92); border: 2px solid var(--gold);
    color: var(--gold); font-size: 12px; font-weight: 700;
    display: flex; align-items: center; justify-content: center;
    cursor: ew-resize; box-shadow: 0 4px 12px rgba(0,0,0,.5);
  }
  .wipe-tag {
    position: absolute; top: 8px; font-size: 11px; font-weight: 700;
    padding: 2px 8px; border-radius: 999px; background: rgba(8,13,22,.82);
    border: 1px solid rgba(255,255,255,.2); pointer-events: none;
  }
  .wipe-tag.left { left: 8px; color: var(--muted); }
  .wipe-tag.right { right: 8px; color: var(--gold); }

  .split-wrap { display: flex; gap: 12px; align-items: center; justify-content: center; max-width: 100%; max-height: 100%; }
  .split-wrap figure { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .split-wrap figcaption { font-size: 12px; color: var(--muted); }
  .split-wrap img { max-width: 100%; max-height: calc(100vh - 245px); object-fit: contain; border-radius: 8px; border: 1px solid rgba(255,255,255,.14); }

  .lb-foot {
    border-top: 1px solid rgba(255,255,255,.1); padding-top: 8px;
    font-size: 11.5px; color: var(--muted);
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  }
  .lb-foot-left { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
  .lb-foot-nav { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .issue-list { list-style: none; display: flex; flex-wrap: wrap; gap: 6px; color: var(--err); }
  .issue-list li { background: rgba(74,18,30,.65); border: 1px solid rgba(255,107,134,.4); padding: 2px 8px; border-radius: 6px; }

  .toast {
    position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%) translateY(16px);
    background: rgba(19, 29, 48, 0.96); border: 1px solid var(--gold); color: var(--gold);
    padding: 7px 14px; border-radius: 999px; font-size: 12.5px; font-weight: 600;
    z-index: 200; opacity: 0; pointer-events: none; transition: opacity .18s, transform .18s;
    box-shadow: 0 8px 24px rgba(0,0,0,.5); max-width: 92vw; text-align: center;
  }
  .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }

  /* 悬停态严格限定于精细指针设备，杜绝 iOS Safari 触屏首次点击卡在金色描边不触发关闭 */
  @media (hover: hover) and (pointer: fine) {
    .link-btn:hover { background: var(--panel-2); }
    .nav-item:hover { background: rgba(255,255,255,.06); color: var(--text); }
    .chip:hover { border-color: rgba(230,194,122,.4); color: var(--text); }
    .section-bar:hover { background: rgba(255,255,255,.04); }
    .comp-tag:hover { border-color: var(--cyan); color: var(--cyan); }
    .mini-btn:hover { border-color: var(--gold); color: var(--gold); }
    .shot-tile:hover { border-color: rgba(230,194,122,.6); transform: translateY(-1px); }
    .lb-btn:hover { border-color: var(--gold); }
    .zoom-ctrl button:hover { background: rgba(255,255,255,.08); color: var(--gold); }
    .lb-arrow:hover { border-color: var(--gold); color: var(--gold); }
  }

  @media (min-width: 1080px) {
    .sidebar { display: block; }
    .jump-select, .strip-hint { display: none; }
    .shot-strip { flex-wrap: wrap; overflow-x: visible; }
    .shot-strip .shot-media img { height: 210px; max-width: none; }
    .toolbar { top: 53px; }
    .scene-block { scroll-margin-top: 140px; }
  }
  @media (max-width: 767px) {
    .topbar { padding: max(7px, env(safe-area-inset-top)) 10px 7px; }
    .brand { gap: 5px; overflow: hidden; }
    .brand h1 { font-size: 13.5px; }
    .brand #ver-pill { display: none; }
    .brand .pill { padding: 2px 6px; font-size: 10.5px; }
    .seg button { padding: 3px 7px; font-size: 11.5px; }
    .link-btn { padding: 4px 8px; font-size: 11.5px; }
    .shell { padding: 8px 10px max(44px, env(safe-area-inset-bottom)); }
    .toolbar { top: 43px; padding: 7px 8px; gap: 6px; }
    .scene-block { padding: 9px 10px 10px; scroll-margin-top: 148px; }
    .scene-head { flex-wrap: nowrap; align-items: flex-start; margin-bottom: 7px; }
    .scene-title { font-size: 13.5px; }
    .scene-id { display: none; }
    .hide-sm { display: none; }
    .show-sm { display: inline-flex; }
    .lb { padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom)); }
    .lb-btn { min-height: 36px; padding: 6px 12px; font-size: 12.5px; }
    #lb-close { min-width: 56px; }
    .chip { min-height: 30px; padding: 4px 11px; }
    .lb-arrow { display: none; }
    .lb-foot { flex-direction: column; align-items: stretch; gap: 7px; }
    .lb-foot-nav { justify-content: space-between; width: 100%; }
    .split-wrap { flex-direction: column; }
    .split-wrap img { max-height: calc(44vh - 80px); }
    .flat-grid.portrait-mode { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .flat-grid { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <div class="brand">
      <h1>iRogue UI 画廊</h1>
      <span class="pill" id="ver-pill"></span>
      <span class="pill" id="health-pill"></span>
    </div>
    <div class="top-actions">
      <div class="seg" role="tablist" aria-label="视图模式">
        <button id="view-scene" class="active" type="button">按场景</button>
        <button id="view-flat" type="button">平铺</button>
      </div>
      <a class="link-btn" href="/" title="返回游戏试玩服">试玩</a>
    </div>
  </div>
</header>

<div class="shell">
  <aside class="sidebar" id="sidebar" aria-label="场景目录"></aside>
  <div class="main">
    <section class="toolbar">
      <div class="tool-row">
        <div class="search-wrap">
          <input id="q" type="search" placeholder="搜索场景、ID 或组件（按 / 快速聚焦）" />
          <button id="q-clear" class="clear-btn" type="button" aria-label="清空搜索">×</button>
        </div>
        <select id="jump-select" class="jump-select" aria-label="快速跳转到场景"></select>
        <button id="reset-btn" class="reset-btn" type="button">重置</button>
        <span class="count-tag hide-sm" id="shown"></span>
      </div>
      <div class="rail" id="vp-rail"></div>
      <div class="rail" id="group-rail"></div>
    </section>
    <main id="content"></main>
    <footer class="meta-footer" id="meta-foot"></footer>
  </div>
</div>

<button class="btt" id="btt" type="button" aria-label="回到顶部">↑</button>

<div class="lb" id="lb" role="dialog" aria-modal="true">
  <div class="lb-head">
    <div class="lb-title-wrap">
      <div class="lb-title" id="lb-title"></div>
      <div class="lb-sub" id="lb-sub"></div>
    </div>
    <div class="lb-head-actions">
      <div class="zoom-ctrl hide-sm" id="zoom-ctrl-desk">
        <button id="lb-zout" type="button" title="缩小 (-)">−</button>
        <button class="zoom-readout" id="lb-zreset" type="button" title="重置适应屏幕 (0 / Z)">100%</button>
        <button id="lb-zin" type="button" title="放大 (+)">+</button>
      </div>
      <button class="lb-btn primary" id="lb-copy" type="button" title="复制场景标识，便于反馈定位 (C)">复制定位</button>
      <a class="lb-btn hide-sm" id="lb-dl" download>下载</a>
      <button class="lb-btn" id="lb-close" type="button">关闭</button>
    </div>
  </div>
  <div class="lb-bars">
    <div class="lb-vp-rail" id="lb-vp-rail"></div>
    <div class="lb-modes" id="lb-modes">
      <button class="lb-btn" data-mode="current" type="button">当前图</button>
      <button class="lb-btn" data-mode="baseline" type="button">上一版</button>
      <button class="lb-btn" data-mode="wipe" type="button">卷帘对比</button>
      <button class="lb-btn" data-mode="split" type="button">并排</button>
      <button class="lb-btn" data-mode="diff" type="button">热力图</button>
    </div>
  </div>
  <div class="lb-stage-wrap" id="lb-stage-wrap">
    <button class="lb-arrow prev" id="lb-prev-arrow" type="button" aria-label="上一张">‹</button>
    <div class="lb-stage" id="lb-stage"></div>
    <button class="lb-arrow next" id="lb-next-arrow" type="button" aria-label="下一张">›</button>
    <div class="lb-hint" id="lb-hint">点击任意位置定点放大 · 放大后拖拽平移 · 滚轮/双指精细缩放</div>
  </div>
  <div class="lb-foot">
    <div class="lb-foot-left" id="lb-foot-left"></div>
    <div class="lb-foot-nav">
      <button class="lb-btn" id="lb-prev" type="button">← 上一张</button>
      <button class="lb-btn show-sm" id="lb-zreset-mob" type="button">100%</button>
      <button class="lb-btn" id="lb-next" type="button">下一张 →</button>
    </div>
  </div>
</div>

<div class="toast" id="toast" role="status"></div>

<script>
const DATA = ${payload};
const GROUPS = [
  ['transient', '启动与瞬态'],
  ['screen', '主流程页面'],
  ['modal', '高频弹窗'],
  ['overlay', '浮层与确认'],
];
const VP_SHORT = {
  'safari-390x664': 'Safari 竖',
  'se-375x667': 'SE 竖',
  'pwa-390x844': 'PWA 竖',
  'land-844x390': '横屏 844',
  'land-667x375': '横屏 667',
  'desktop-1280x800': 'PC 桌面',
};
const VP_MAP = Object.fromEntries(DATA.viewports.map(v => [v.id, v]));
const shortComp = p => String(p || '').split('/').pop().replace(/\\.(tsx|ts|css|html|mjs)$/, '');
const isPortraitVp = vpId => {
  const v = VP_MAP[vpId];
  return v ? v.height > v.width : false;
};

const totalIssues = DATA.shots.reduce((s, x) => s + (x.issues?.length || 0), 0);
const issueShots = DATA.shots.filter(x => x.issues?.length).length;
const changedCount = DATA.shots.filter(x => x.status === 'changed').length;
const isBaselineMode = DATA.mode === 'baseline' || (!changedCount && DATA.shots.every(s => s.status !== 'changed' && !s.baselineImage));

const state = {
  q: '',
  group: 'all',
  vp: 'all',
  status: 'all',
  view: 'scene',
  collapsedGroups: new Set(),
  lbKey: null,
  mode: 'current',
  wipePos: 50,
  // 连续定点缩放与平移状态（相对于舞台中心）
  scale: 1,
  tx: 0,
  ty: 0,
  hintDismissed: false,
};

const $ = id => document.getElementById(id);
let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function copyText(text) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast('已复制：' + text)).catch(() => fallbackCopy(text));
  } else fallbackCopy(text);
}
function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); showToast('已复制：' + text); } catch { showToast(text); }
  ta.remove();
}

// 顶栏状态
$('ver-pill').textContent = \`v\${DATA.appVersion || '-'}\`;
const hp = $('health-pill');
if (totalIssues > 0) {
  hp.className = 'pill err';
  hp.textContent = \`告警 \${totalIssues}\`;
} else if (changedCount > 0) {
  hp.className = 'pill warn';
  hp.textContent = \`变更 \${changedCount}\`;
} else {
  hp.className = 'pill ok';
  hp.textContent = \`\${DATA.shots.length}图·0告警\`;
}
$('meta-foot').textContent = \`iRogue v\${DATA.appVersion || '-'} · Commit \${DATA.gitSha || '-'} · 更新于 \${DATA.generatedAt} · 快捷键：/ 搜索，←/→ 切图，↑/↓ 切场景，1-6 切视口，+/- 缩放，0 还原，C 复制定位\`;

function filteredShots() {
  const q = state.q.trim().toLowerCase();
  return DATA.shots.filter(s => {
    if (state.group !== 'all' && s.group !== state.group) return false;
    if (state.vp !== 'all' && s.viewport !== state.vp) return false;
    if (state.status === 'issues' && !(s.issues?.length)) return false;
    if (state.status === 'changed' && s.status !== 'changed') return false;
    if (q) {
      const hay = \`\${s.sceneId} \${s.title} \${s.viewport} \${s.viewportLabel} \${VP_SHORT[s.viewport] || ''} \${(s.components || []).join(' ')}\`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function groupByScene(shots) {
  const map = new Map();
  for (const s of shots) {
    if (!map.has(s.sceneId)) {
      map.set(s.sceneId, {
        sceneId: s.sceneId, title: s.title, group: s.group, groupLabel: s.groupLabel,
        components: s.components || [], shots: [],
      });
    }
    map.get(s.sceneId).shots.push(s);
  }
  return [...map.values()];
}

function hasActiveFilter() {
  return !!(state.q.trim() || state.group !== 'all' || state.vp !== 'all' || state.status !== 'all');
}

function resetAllFilters() {
  state.q = '';
  state.group = 'all';
  state.vp = 'all';
  state.status = 'all';
  $('q').value = '';
  render();
}

function renderFilters(list, scenes) {
  $('shown').textContent = \`\${scenes.length} 场景 / \${list.length} 张\`;
  $('q-clear').classList.toggle('show', !!state.q);
  $('reset-btn').classList.toggle('show', hasActiveFilter());
  $('view-scene').classList.toggle('active', state.view === 'scene');
  $('view-flat').classList.toggle('active', state.view === 'flat');

  const vpItems = [['all', '全部视口', DATA.shots.length], ...DATA.viewports.map(v => [
    v.id, VP_SHORT[v.id] || v.label, DATA.shots.filter(s => s.viewport === v.id).length
  ])];
  $('vp-rail').innerHTML = vpItems.map(([val, label, cnt]) =>
    \`<button class="chip \${state.vp === val ? 'active' : ''}" data-vp="\${val}" type="button">\${label}<span class="chip-num">\${cnt}</span></button>\`
  ).join('');
  $('vp-rail').querySelectorAll('.chip').forEach(btn => btn.onclick = () => {
    state.vp = btn.dataset.vp;
    render();
  });

  const allSceneCount = new Set(DATA.shots.map(s => s.sceneId)).size;
  const gItems = [['all', '全部分类', allSceneCount], ...GROUPS.map(([gid, glabel]) => [
    gid, glabel, new Set(DATA.shots.filter(s => s.group === gid).map(s => s.sceneId)).size
  ])];
  let extra = '';
  if (issueShots > 0 || changedCount > 0) {
    extra += '<span class="rail-sep"></span>';
    if (issueShots > 0) {
      extra += \`<button class="chip err \${state.status === 'issues' ? 'active' : ''}" data-st="issues" type="button">仅告警<span class="chip-num">\${issueShots}</span></button>\`;
    }
    if (changedCount > 0) {
      extra += \`<button class="chip warn \${state.status === 'changed' ? 'active' : ''}" data-st="changed" type="button">仅变更<span class="chip-num">\${changedCount}</span></button>\`;
    }
  }
  $('group-rail').innerHTML = gItems.map(([val, label, cnt]) =>
    \`<button class="chip \${state.group === val ? 'active' : ''}" data-g="\${val}" type="button">\${label}<span class="chip-num">\${cnt}</span></button>\`
  ).join('') + extra;
  $('group-rail').querySelectorAll('[data-g]').forEach(btn => btn.onclick = () => {
    state.group = btn.dataset.g;
    render();
  });
  $('group-rail').querySelectorAll('[data-st]').forEach(btn => btn.onclick = () => {
    state.status = state.status === btn.dataset.st ? 'all' : btn.dataset.st;
    render();
  });

  const sel = $('jump-select');
  const opts = ['<option value="">跳至场景 (' + scenes.length + ')</option>'];
  for (const [gid, glabel] of GROUPS) {
    const gs = scenes.filter(sc => sc.group === gid);
    if (!gs.length) continue;
    opts.push(\`<optgroup label="\${glabel}">\${gs.map(sc => \`<option value="\${sc.sceneId}">\${sc.title}</option>\`).join('')}</optgroup>\`);
  }
  sel.innerHTML = opts.join('');
}

function renderSidebar(scenes) {
  const sb = $('sidebar');
  const html = GROUPS.map(([gid, glabel]) => {
    const gs = scenes.filter(sc => sc.group === gid);
    if (!gs.length) return '';
    return \`<div class="nav-group">
      <div class="nav-group-title"><span>\${glabel}</span><span>\${gs.length}</span></div>
      \${gs.map(sc => {
        const hasErr = sc.shots.some(s => s.issues?.length);
        const hasWarn = !hasErr && sc.shots.some(s => s.status === 'changed');
        const dot = hasErr ? '<i class="dot err"></i>' : hasWarn ? '<i class="dot warn"></i>' : '';
        return \`<button class="nav-item" data-jump="\${sc.sceneId}" type="button"><span class="nav-name">\${sc.title}</span>\${dot}</button>\`;
      }).join('')}
    </div>\`;
  }).join('');
  sb.innerHTML = html || '<div style="padding:12px;font-size:12px;color:var(--muted)">无匹配场景</div>';
  sb.querySelectorAll('[data-jump]').forEach(btn => btn.onclick = () => jumpToScene(btn.dataset.jump));
}

function jumpToScene(sceneId) {
  if (!sceneId) return;
  const target = DATA.shots.find(s => s.sceneId === sceneId);
  if (target && state.collapsedGroups.has(target.group)) {
    state.collapsedGroups.delete(target.group);
    render();
  }
  if (state.view !== 'scene') {
    state.view = 'scene';
    render();
  }
  const el = document.getElementById('sc-' + sceneId);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function shotBadgeHtml(s) {
  const n = s.issues?.length || 0;
  if (n > 0) return \`<span class="badge err">告警 \${n}</span>\`;
  if (s.status === 'changed') return \`<span class="badge diff">变更 \${(s.diffPercent || 0).toFixed(2)}%</span>\`;
  if (!isBaselineMode && s.status === 'new') return '<span class="badge new">新增</span>';
  return '';
}

function renderContent(list, scenes) {
  const root = $('content');
  if (!list.length) {
    root.innerHTML = '<div class="empty"><div>当前筛选条件下暂无截图。</div><button class="lb-btn primary" id="empty-reset" type="button">重置全部筛选</button></div>';
    $('empty-reset').onclick = resetAllFilters;
    return;
  }

  if (state.view === 'flat') {
    const allPortrait = state.vp !== 'all' && isPortraitVp(state.vp);
    root.innerHTML = \`<div class="flat-grid \${allPortrait ? 'portrait-mode' : ''}">\${list.map(s => {
      const vp = VP_MAP[s.viewport];
      const ratio = vp ? \`\${vp.width} / \${vp.height}\` : '16 / 10';
      const cls = s.issues?.length ? 'has-issue' : s.status === 'changed' ? 'has-diff' : '';
      return \`<article class="shot-tile \${cls}" data-key="\${s.sceneId}__\${s.viewport}">
        <div class="shot-media" style="aspect-ratio:\${ratio}">
          <img loading="lazy" src="\${s.image}" alt="\${s.title} - \${s.viewportLabel}" />
          \${shotBadgeHtml(s)}
        </div>
        <div class="shot-foot">
          <div class="flat-title">\${s.title}</div>
          <div class="flat-sub"><span>\${VP_SHORT[s.viewport] || s.viewportLabel}</span><span>\${s.sceneId}</span></div>
        </div>
      </article>\`;
    }).join('')}</div>\`;
  } else {
    root.innerHTML = GROUPS.map(([gid, glabel]) => {
      const gs = scenes.filter(sc => sc.group === gid);
      if (!gs.length) return '';
      const collapsed = state.collapsedGroups.has(gid);
      const body = collapsed ? '' : gs.map(sc => {
        const hasErr = sc.shots.some(s => s.issues?.length);
        const hasDiff = !hasErr && sc.shots.some(s => s.status === 'changed');
        const cls = hasErr ? 'has-issue' : hasDiff ? 'has-diff' : '';
        return \`<section class="scene-block \${cls}" id="sc-\${sc.sceneId}">
          <div class="scene-head">
            <div class="scene-head-left">
              <span class="scene-title">\${sc.title}</span>
              <span class="scene-id">\${sc.sceneId}</span>
              <span class="comp-tags">\${sc.components.slice(0, 4).map(c => \`<button class="comp-tag" data-comp="\${shortComp(c)}" title="\${c}" type="button">\${shortComp(c)}</button>\`).join('')}</span>
            </div>
            <div class="scene-actions">
              \${sc.shots.length > 2 ? \`<span class="strip-hint">\${sc.shots.length}端横滑 →</span>\` : ''}
              <button class="mini-btn" data-copy-scene="\${sc.title} [\${sc.sceneId}]" type="button">复制</button>
            </div>
          </div>
          <div class="shot-strip">
            \${sc.shots.map(s => {
              const vp = VP_MAP[s.viewport];
              const scls = s.issues?.length ? 'has-issue' : s.status === 'changed' ? 'has-diff' : '';
              return \`<article class="shot-tile \${scls}" data-key="\${s.sceneId}__\${s.viewport}">
                <div class="shot-media">
                  <img loading="lazy" src="\${s.image}" alt="\${s.title} - \${s.viewportLabel}" />
                  \${shotBadgeHtml(s)}
                </div>
                <div class="shot-foot">
                  <span class="vp-name">\${VP_SHORT[s.viewport] || s.viewportLabel}</span>
                  <span class="vp-dim">\${vp ? vp.width + '×' + vp.height : ''}</span>
                </div>
              </article>\`;
            }).join('')}
          </div>
        </section>\`;
      }).join('');
      return \`<button class="section-bar \${collapsed ? 'collapsed' : ''}" data-toggle-group="\${gid}" type="button">
        <span class="section-bar-left"><h2>\${glabel}</h2><span>\${gs.length} 个场景</span></span>
        <span class="section-caret">▼</span>
      </button>\${body}\`;
    }).join('');
  }

  root.querySelectorAll('.shot-tile').forEach(el => el.onclick = () => openLb(el.dataset.key));
  root.querySelectorAll('[data-comp]').forEach(el => el.onclick = e => {
    e.stopPropagation();
    state.q = el.dataset.comp;
    $('q').value = state.q;
    render();
  });
  root.querySelectorAll('[data-copy-scene]').forEach(el => el.onclick = e => {
    e.stopPropagation();
    copyText(el.dataset.copyScene);
  });
  root.querySelectorAll('[data-toggle-group]').forEach(el => el.onclick = () => {
    const g = el.dataset.toggleGroup;
    if (state.collapsedGroups.has(g)) state.collapsedGroups.delete(g);
    else state.collapsedGroups.add(g);
    render();
  });
}

function render() {
  const list = filteredShots();
  const scenes = groupByScene(list);
  renderFilters(list, scenes);
  renderSidebar(scenes);
  renderContent(list, scenes);
}

/* ===== 审图灯箱：定点缩放 / 平移 / 滚轮 / 双指捏合 ===== */
const preloaded = new Set();
function preloadUrl(url) {
  if (!url || preloaded.has(url)) return;
  preloaded.add(url);
  const img = new Image();
  img.src = url;
}

function getStageImg() {
  return $('lb-stage').querySelector('.lb-slide-curr img.single');
}

function getCarousel() {
  return $('lb-stage').querySelector('.lb-carousel');
}

function shotSrcForMode(item, mode) {
  if (!item) return '';
  if (mode === 'baseline' && item.baselineImage) return item.baselineImage;
  if (mode === 'diff' && item.diffImage) return item.diffImage;
  return item.image;
}

const SLIDE_GAP = 20;
let slideAnimTimer = null;
let slidePendingKey = null;

function setCarouselOffset(dx, animate = false) {
  const car = getCarousel();
  if (!car) return;
  car.classList.toggle('anim', animate);
  car.style.transform = \`translate3d(\${dx.toFixed(1)}px, 0, 0)\`;
}

function flushPendingSlide() {
  if (!slideAnimTimer) return;
  clearTimeout(slideAnimTimer);
  slideAnimTimer = null;
  const targetKey = slidePendingKey;
  slidePendingKey = null;
  setCarouselOffset(0, false);
  if (targetKey) openLb(targetKey, true);
}

/** 带平滑横移过渡切到上一张 (-1) 或下一张 (+1)。 */
function slideToShot(delta) {
  const list = filteredShots();
  if (list.length <= 1) {
    setCarouselOffset(0, true);
    return;
  }
  if (slideAnimTimer) flushPendingSlide();
  const idx = list.findIndex(s => \`\${s.sceneId}__\${s.viewport}\` === state.lbKey);
  const next = list[(Math.max(0, idx) + delta + list.length) % list.length];
  const nextKey = \`\${next.sceneId}__\${next.viewport}\`;
  const car = getCarousel();
  if (!car) { openLb(nextKey); return; }

  if (state.scale > 1.01) resetZoom(false);
  const stepDist = ($('lb-stage').clientWidth || window.innerWidth) + SLIDE_GAP;
  slidePendingKey = nextKey;
  // 强制回流确保从当前位置顺滑起步
  void car.offsetWidth;
  setCarouselOffset(delta > 0 ? -stepDist : stepDist, true);
  slideAnimTimer = setTimeout(() => {
    slideAnimTimer = null;
    const k = slidePendingKey;
    slidePendingKey = null;
    setCarouselOffset(0, false);
    if (k) openLb(k, true);
  }, 250);
}

function clampPan(tx, ty, scale) {
  if (scale <= 1.001) return { tx: 0, ty: 0 };
  const stage = $('lb-stage');
  const img = getStageImg();
  if (!img || !stage) return { tx, ty };
  const sw = stage.clientWidth;
  const sh = stage.clientHeight;
  const fw = img.offsetWidth;
  const fh = img.offsetHeight;
  const maxTx = Math.max(0, (fw * scale - sw) / 2 + 12);
  const maxTy = Math.max(0, (fh * scale - sh) / 2 + 12);
  return {
    tx: Math.max(-maxTx, Math.min(maxTx, tx)),
    ty: Math.max(-maxTy, Math.min(maxTy, ty)),
  };
}

function applyTransform(animate = false) {
  const img = getStageImg();
  const pct = Math.round(state.scale * 100) + '%';
  $('lb-zreset').textContent = pct;
  $('lb-zreset-mob').textContent = state.scale > 1.01 ? \`适应 (\${pct})\` : '100%';
  if (!img) return;
  img.classList.toggle('anim', animate);
  img.classList.toggle('is-zoomed', state.scale > 1.01);
  img.style.transform = \`translate3d(\${state.tx.toFixed(2)}px, \${state.ty.toFixed(2)}px, 0) scale(\${state.scale.toFixed(4)})\`;
}

/** 以屏幕坐标 (clientX, clientY) 为锚点缩放到目标倍率，保持被点击像素原地不动。 */
function zoomAt(targetScale, clientX, clientY, animate = true) {
  const stage = $('lb-stage');
  const img = getStageImg();
  if (!stage || !img) return;
  const nextScale = Math.max(1, Math.min(4.5, targetScale));
  if (nextScale <= 1.01) {
    state.scale = 1;
    state.tx = 0;
    state.ty = 0;
    applyTransform(animate);
    return;
  }
  const rect = stage.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const ox = (clientX ?? cx) - cx;
  const oy = (clientY ?? cy) - cy;
  const ratio = nextScale / state.scale;
  const rawTx = ox - (ox - state.tx) * ratio;
  const rawTy = oy - (oy - state.ty) * ratio;
  const clamped = clampPan(rawTx, rawTy, nextScale);
  state.scale = nextScale;
  state.tx = clamped.tx;
  state.ty = clamped.ty;
  state.hintDismissed = true;
  $('lb-hint').classList.add('hide');
  applyTransform(animate);
}

function getClickZoomScale() {
  const img = getStageImg();
  if (!img || !img.offsetWidth || !img.naturalWidth) return 2.4;
  const natScale = img.naturalWidth / img.offsetWidth;
  return Math.min(3.2, Math.max(2.2, natScale));
}

function resetZoom(animate = true) {
  state.scale = 1;
  state.tx = 0;
  state.ty = 0;
  applyTransform(animate);
}

let hintTimer = null;
let lbClosedAt = 0;
let resetCarouselPointers = null;
function openLb(key, preserveMode = false) {
  if (!preserveMode && Date.now() - lbClosedAt < 340) return;
  if (slideAnimTimer) { clearTimeout(slideAnimTimer); slideAnimTimer = null; slidePendingKey = null; }
  resetCarouselPointers?.();
  const item = DATA.shots.find(s => \`\${s.sceneId}__\${s.viewport}\` === key);
  if (!item) return;
  state.lbKey = key;
  state.wipePos = 50;
  state.scale = 1;
  state.tx = 0;
  state.ty = 0;
  if (!preserveMode) {
    state.mode = item.baselineImage && item.status === 'changed' ? 'wipe' : 'current';
  }
  $('lb').classList.add('open');
  document.body.style.overflow = 'hidden';
  history.replaceState(null, '', \`#scene=\${encodeURIComponent(item.sceneId)}&vp=\${encodeURIComponent(item.viewport)}\`);
  const hint = $('lb-hint');
  hint.textContent = window.matchMedia('(pointer: coarse)').matches
    ? '左右滑动切图 · 点击定点放大 · 双指缩放'
    : '左右拖拽或按键切图 · 点击定点放大 · 滚轮精细缩放';
  clearTimeout(hintTimer);
  if (!state.hintDismissed) {
    hint.classList.remove('hide');
    hintTimer = setTimeout(() => { state.hintDismissed = true; hint.classList.add('hide'); }, 2600);
  }
  renderLb();
}

function closeLb() {
  if (!$('lb').classList.contains('open')) return;
  if (slideAnimTimer) { clearTimeout(slideAnimTimer); slideAnimTimer = null; slidePendingKey = null; }
  resetCarouselPointers?.();
  lbClosedAt = Date.now();
  $('lb').classList.remove('open');
  document.body.style.overflow = '';
  state.lbKey = null;
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}

function renderWipeSlider(item) {
  const st = $('lb-stage');
  st.innerHTML = \`<div class="wipe-box" id="wipe-box">
    <img src="\${item.image}" alt="当前版本" />
    <div class="wipe-top" id="wipe-top" style="clip-path:inset(0 \${100 - state.wipePos}% 0 0)">
      <img src="\${item.baselineImage}" alt="上一版基线" />
    </div>
    <div class="wipe-line" id="wipe-line" style="left:\${state.wipePos}%"></div>
    <div class="wipe-handle" id="wipe-handle" style="left:\${state.wipePos}%">⇄</div>
    <span class="wipe-tag left">上一版</span>
    <span class="wipe-tag right">当前 (\${(item.diffPercent || 0).toFixed(2)}%)</span>
  </div>\`;
  const box = $('wipe-box');
  let dragging = false;
  const update = clientX => {
    const r = box.getBoundingClientRect();
    const pct = Math.max(2, Math.min(98, ((clientX - r.left) / Math.max(1, r.width)) * 100));
    state.wipePos = pct;
    $('wipe-top').style.clipPath = \`inset(0 \${100 - pct}% 0 0)\`;
    $('wipe-line').style.left = pct + '%';
    $('wipe-handle').style.left = pct + '%';
  };
  box.onpointerdown = e => { e.stopPropagation(); dragging = true; box.setPointerCapture(e.pointerId); update(e.clientX); };
  box.onpointermove = e => { if (dragging) update(e.clientX); };
  box.onpointerup = () => { dragging = false; };
  box.onpointercancel = () => { dragging = false; };
}

function bindCarouselViewer(car) {
  const pointers = new Map();
  let gesture = 'none'; // 'none' | 'pan' | 'swipe' | 'pinch'
  let dragMoved = false;
  let downPos = null;
  let startPan = null;
  let pinchStart = null;
  let swipeDx = 0;

  car.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (slideAnimTimer) flushPendingSlide();
    const img = getStageImg();
    if (!img) return;
    car.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 1) {
      gesture = 'none';
      dragMoved = false;
      swipeDx = 0;
      downPos = { x: e.clientX, y: e.clientY, t: Date.now(), onImg: e.target === img };
      startPan = { tx: state.tx, ty: state.ty };
      pinchStart = null;
      if (state.scale > 1.01 && downPos.onImg) img.classList.add('is-dragging');
    } else if (pointers.size === 2) {
      gesture = 'pinch';
      dragMoved = true;
      setCarouselOffset(0, false);
      const pts = [...pointers.values()];
      pinchStart = {
        dist: Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
        scale: state.scale,
        tx: state.tx,
        ty: state.ty,
        mx: (pts[0].x + pts[1].x) / 2,
        my: (pts[0].y + pts[1].y) / 2,
      };
      img.classList.remove('anim');
    }
  });

  car.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const img = getStageImg();
    if (!img) return;

    if (pointers.size === 2 && pinchStart) {
      const pts = [...pointers.values()];
      const curDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const curMx = (pts[0].x + pts[1].x) / 2;
      const curMy = (pts[0].y + pts[1].y) / 2;
      const nextScale = Math.max(1, Math.min(4.5, pinchStart.scale * (curDist / pinchStart.dist)));
      const rect = $('lb-stage').getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const ox0 = pinchStart.mx - cx;
      const oy0 = pinchStart.my - cy;
      const ox1 = curMx - cx;
      const oy1 = curMy - cy;
      const ratio = nextScale / pinchStart.scale;
      const rawTx = ox1 - (ox0 - pinchStart.tx) * ratio;
      const rawTy = oy1 - (oy0 - pinchStart.ty) * ratio;
      const clamped = clampPan(rawTx, rawTy, nextScale);
      state.scale = nextScale;
      state.tx = clamped.tx;
      state.ty = clamped.ty;
      state.hintDismissed = true;
      $('lb-hint').classList.add('hide');
      applyTransform(false);
      return;
    }

    if (pointers.size === 1 && downPos && startPan) {
      const dx = e.clientX - downPos.x;
      const dy = e.clientY - downPos.y;
      if (Math.hypot(dx, dy) > 6) dragMoved = true;

      if (state.scale > 1.01) {
        if (dragMoved) {
          gesture = 'pan';
          const clamped = clampPan(startPan.tx + dx, startPan.ty + dy, state.scale);
          state.tx = clamped.tx;
          state.ty = clamped.ty;
          applyTransform(false);
        }
      } else if (gesture === 'swipe' || (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15)) {
        gesture = 'swipe';
        const multi = filteredShots().length > 1;
        swipeDx = multi ? dx : dx * 0.22;
        state.hintDismissed = true;
        $('lb-hint').classList.add('hide');
        setCarouselOffset(swipeDx, false);
      }
    }
  });

  const endPointer = e => {
    if (!pointers.has(e.pointerId)) return;
    const wasSingle = pointers.size === 1;
    pointers.delete(e.pointerId);
    const img = getStageImg();
    if (img) img.classList.remove('is-dragging');

    if (wasSingle && downPos) {
      const dx = e.clientX - downPos.x;
      const dt = Math.max(1, Date.now() - downPos.t);
      if (gesture === 'swipe') {
        const stageW = $('lb-stage').clientWidth || window.innerWidth;
        const threshold = Math.min(100, stageW * 0.2);
        const fastFlick = Math.abs(dx) > 28 && Math.abs(dx) / dt > 0.35;
        if (filteredShots().length > 1 && (Math.abs(dx) > threshold || fastFlick)) {
          slideToShot(dx > 0 ? -1 : 1);
        } else {
          setCarouselOffset(0, true);
        }
      } else if (!dragMoved) {
        if (downPos.onImg) {
          if (state.scale > 1.05) resetZoom(true);
          else zoomAt(getClickZoomScale(), e.clientX, e.clientY, true);
        } else {
          closeLb();
        }
      }
      downPos = null;
      startPan = null;
      gesture = 'none';
      swipeDx = 0;
    } else if (pointers.size === 1) {
      const [rem] = [...pointers.values()];
      downPos = { x: rem.x, y: rem.y, t: Date.now(), onImg: true };
      startPan = { tx: state.tx, ty: state.ty };
      dragMoved = true;
      gesture = 'pan';
    }
    if (pointers.size < 2) pinchStart = null;
  };

  car.addEventListener('pointerup', endPointer);
  car.addEventListener('pointercancel', endPointer);
  car.addEventListener('lostpointercapture', endPointer);
  car.addEventListener('click', e => e.stopPropagation());
  resetCarouselPointers = () => {
    pointers.clear();
    gesture = 'none';
    dragMoved = false;
    downPos = null;
    startPan = null;
    pinchStart = null;
    swipeDx = 0;
  };
}

function renderLb() {
  const list = filteredShots();
  let idx = list.findIndex(s => \`\${s.sceneId}__\${s.viewport}\` === state.lbKey);
  const item = idx >= 0 ? list[idx] : DATA.shots.find(s => \`\${s.sceneId}__\${s.viewport}\` === state.lbKey);
  if (!item) return;

  const vp = VP_MAP[item.viewport];
  $('lb-title').textContent = item.title;
  $('lb-sub').textContent = \`\${VP_SHORT[item.viewport] || item.viewportLabel} · \${vp ? vp.width + '×' + vp.height : ''} · \${idx >= 0 ? (idx + 1) + '/' + list.length : ''} · \${Math.round((item.bytes || 0) / 1024)} KB\`;
  $('lb-dl').href = item.image;
  $('lb-dl').download = \`\${item.sceneId}__\${item.viewport}.webp\`;

  // 同场景 6 视口直切条 + 预加载前后 2 张邻近截图防滑动黑屏
  const siblings = DATA.shots.filter(s => s.sceneId === item.sceneId);
  siblings.forEach(sib => preloadUrl(sib.image));
  const prevItem = idx >= 0 && list.length > 1 ? list[(idx - 1 + list.length) % list.length] : null;
  const nextItem = idx >= 0 && list.length > 1 ? list[(idx + 1) % list.length] : null;
  if (idx >= 0 && list.length > 2) {
    preloadUrl(list[(idx + 2) % list.length].image);
    preloadUrl(list[(idx - 2 + list.length) % list.length].image);
  }
  $('lb-vp-rail').innerHTML = siblings.map((sib, i) => {
    const active = sib.viewport === item.viewport;
    const mark = sib.issues?.length ? ' ●' : sib.status === 'changed' ? ' ◆' : '';
    return \`<button class="chip \${active ? 'active' : ''}" data-sib="\${sib.sceneId}__\${sib.viewport}" type="button">\${i + 1}. \${VP_SHORT[sib.viewport] || sib.viewportLabel}\${mark}</button>\`;
  }).join('');
  $('lb-vp-rail').querySelectorAll('[data-sib]').forEach(btn => btn.onclick = () => openLb(btn.dataset.sib));

  // 对比模式（仅在存在上一版/热力图时展示）
  const hasBase = !!item.baselineImage;
  const hasDiff = !!item.diffImage;
  const modesEl = $('lb-modes');
  modesEl.classList.toggle('hidden', !hasBase && !hasDiff);
  if (!hasBase && (state.mode === 'baseline' || state.mode === 'wipe' || state.mode === 'split')) state.mode = 'current';
  if (!hasDiff && state.mode === 'diff') state.mode = 'current';
  modesEl.querySelectorAll('[data-mode]').forEach(btn => {
    const m = btn.dataset.mode;
    const ok = m === 'current' || (hasBase && (m === 'baseline' || m === 'wipe' || m === 'split')) || (hasDiff && m === 'diff');
    btn.style.display = ok ? '' : 'none';
    btn.classList.toggle('active', state.mode === m);
    btn.onclick = () => { state.mode = m; resetZoom(false); renderLb(); };
  });

  const isSingle = state.mode === 'current' || state.mode === 'baseline' || state.mode === 'diff';
  $('zoom-ctrl-desk').style.visibility = isSingle ? 'visible' : 'hidden';
  $('lb-zreset-mob').style.visibility = isSingle ? 'visible' : 'hidden';
  $('lb-hint').classList.toggle('hide', !isSingle || state.hintDismissed);

  const st = $('lb-stage');
  if (state.mode === 'wipe' && hasBase) {
    renderWipeSlider(item);
  } else if (state.mode === 'split' && hasBase) {
    st.innerHTML = \`<div class="split-wrap">
      <figure><figcaption>上一版基线</figcaption><img src="\${item.baselineImage}" /></figure>
      <figure><figcaption>当前版本（差异 \${(item.diffPercent || 0).toFixed(2)}%）</figcaption><img src="\${item.image}" /></figure>
    </div>\`;
  } else {
    const src = shotSrcForMode(item, state.mode);
    const prevSrc = shotSrcForMode(prevItem, state.mode);
    const nextSrc = shotSrcForMode(nextItem, state.mode);
    let car = st.querySelector('.lb-carousel');
    if (!car) {
      st.innerHTML = \`<div class="lb-carousel">
        <div class="lb-slide lb-slide-prev"><img alt="" /></div>
        <div class="lb-slide lb-slide-curr"><img class="single" alt="" /></div>
        <div class="lb-slide lb-slide-next"><img alt="" /></div>
      </div>\`;
      car = st.querySelector('.lb-carousel');
      bindCarouselViewer(car);
    }
    setCarouselOffset(0, false);
    const pImg = car.querySelector('.lb-slide-prev img');
    const cImg = car.querySelector('.lb-slide-curr img');
    const nImg = car.querySelector('.lb-slide-next img');
    if (cImg.getAttribute('src') !== src) cImg.src = src;
    cImg.alt = item.title;
    pImg.style.display = prevSrc ? '' : 'none';
    if (prevSrc && pImg.getAttribute('src') !== prevSrc) pImg.src = prevSrc;
    nImg.style.display = nextSrc ? '' : 'none';
    if (nextSrc && nImg.getAttribute('src') !== nextSrc) nImg.src = nextSrc;
    applyTransform(false);
  }

  const issueHtml = item.issues?.length
    ? \`<ul class="issue-list">\${item.issues.map(i => \`<li>[\${i.severity}] \${i.msg}</li>\`).join('')}</ul>\`
    : '<span style="color:var(--ok)">巡检 0 告警</span>';
  const compHtml = (item.components || []).map(c => \`<button class="comp-tag" data-lb-comp="\${shortComp(c)}" title="\${c}" type="button">\${shortComp(c)}</button>\`).join('');
  $('lb-foot-left').innerHTML = \`\${issueHtml}<span class="scene-id">\${item.sceneId}</span>\${compHtml}\`;
  $('lb-foot-left').querySelectorAll('[data-lb-comp]').forEach(btn => btn.onclick = () => {
    closeLb();
    state.q = btn.dataset.lbComp;
    $('q').value = state.q;
    render();
  });
}

function stepShot(delta) {
  const isSingle = state.mode === 'current' || state.mode === 'baseline' || state.mode === 'diff';
  if (isSingle && getCarousel()) {
    slideToShot(delta);
    return;
  }
  const list = filteredShots();
  if (!list.length) return;
  const idx = list.findIndex(s => \`\${s.sceneId}__\${s.viewport}\` === state.lbKey);
  const next = list[(Math.max(0, idx) + delta + list.length) % list.length];
  openLb(\`\${next.sceneId}__\${next.viewport}\`);
}

function stepScene(delta) {
  const scenes = groupByScene(filteredShots());
  if (!scenes.length || !state.lbKey) return;
  const [curScene, curVp] = state.lbKey.split('__');
  const idx = scenes.findIndex(sc => sc.sceneId === curScene);
  const nextSc = scenes[(Math.max(0, idx) + delta + scenes.length) % scenes.length];
  const sameVp = nextSc.shots.find(s => s.viewport === curVp) || nextSc.shots[0];
  if (sameVp) openLb(\`\${sameVp.sceneId}__\${sameVp.viewport}\`);
}

// 滚轮定点缩放（桌面端鼠标滚轮 / 触控板双指缩放）
$('lb-stage').addEventListener('wheel', e => {
  if (!$('lb').classList.contains('open')) return;
  if (!getStageImg()) return;
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
  zoomAt(state.scale * factor, e.clientX, e.clientY, false);
}, { passive: false });

// 点击空白背景关闭灯箱
$('lb-stage').addEventListener('click', e => {
  if (e.target === $('lb-stage')) closeLb();
});

// 窗口尺寸变化时自动重夹平移边界
window.addEventListener('resize', () => {
  if ($('lb').classList.contains('open') && state.scale > 1.01) {
    const c = clampPan(state.tx, state.ty, state.scale);
    state.tx = c.tx; state.ty = c.ty;
    applyTransform(false);
  }
});

/** 移动端按钮防吞击：允许 18px 拇指微抖，pointerup 即刻触发并吞掉滞后重复 click。 */
function bindReliableTap(el, handler) {
  let down = null;
  let handledTouchAt = 0;
  el.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return;
    down = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointerup', e => {
    if (!down || e.pointerId !== down.id) return;
    const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (dist <= 18) {
      e.preventDefault();
      handledTouchAt = Date.now();
      handler();
    }
  });
  el.addEventListener('pointercancel', () => { down = null; });
  el.addEventListener('click', () => {
    if (Date.now() - handledTouchAt < 450) return;
    handler();
  });
}

// 常规按钮事件
$('q').oninput = e => { state.q = e.target.value; render(); };
$('q-clear').onclick = () => { state.q = ''; $('q').value = ''; $('q').focus(); render(); };
$('reset-btn').onclick = resetAllFilters;
$('jump-select').onchange = e => { jumpToScene(e.target.value); e.target.value = ''; };
$('view-scene').onclick = () => { state.view = 'scene'; render(); };
$('view-flat').onclick = () => { state.view = 'flat'; render(); };
bindReliableTap($('lb-close'), closeLb);
bindReliableTap($('lb-prev'), () => stepShot(-1));
bindReliableTap($('lb-next'), () => stepShot(1));
$('lb-prev-arrow').onclick = () => stepShot(-1);
$('lb-next-arrow').onclick = () => stepShot(1);
$('lb-zin').onclick = () => zoomAt(state.scale * 1.35, null, null, true);
$('lb-zout').onclick = () => zoomAt(state.scale / 1.35, null, null, true);
$('lb-zreset').onclick = () => { if (state.scale > 1.05) resetZoom(true); else zoomAt(getClickZoomScale(), null, null, true); };
bindReliableTap($('lb-zreset-mob'), () => { if (state.scale > 1.05) resetZoom(true); else zoomAt(getClickZoomScale(), null, null, true); });
bindReliableTap($('lb-copy'), () => {
  const item = DATA.shots.find(s => \`\${s.sceneId}__\${s.viewport}\` === state.lbKey);
  if (item) copyText(\`\${item.title} [\${item.sceneId} · \${VP_SHORT[item.viewport] || item.viewport}]\`);
});

// 键盘快捷键
window.addEventListener('keydown', e => {
  const inInput = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (!$('lb').classList.contains('open')) {
    if (e.key === '/' && !inInput) { e.preventDefault(); $('q').focus(); $('q').select(); }
    else if (e.key === 'Escape' && inInput) { $('q').blur(); }
    return;
  }
  if (e.key === 'Escape') closeLb();
  else if (e.key === 'ArrowLeft') stepShot(-1);
  else if (e.key === 'ArrowRight') stepShot(1);
  else if (e.key === 'ArrowUp') { e.preventDefault(); stepScene(-1); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); stepScene(1); }
  else if (e.key === '+' || e.key === '=') zoomAt(state.scale * 1.35, null, null, true);
  else if (e.key === '-' || e.key === '_') zoomAt(state.scale / 1.35, null, null, true);
  else if (e.key === '0') resetZoom(true);
  else if (e.key.toLowerCase() === 'z') { if (state.scale > 1.05) resetZoom(true); else zoomAt(getClickZoomScale(), null, null, true); }
  else if (e.key.toLowerCase() === 'c' && !e.metaKey && !e.ctrlKey) $('lb-copy').click();
  else if (/^[1-6]$/.test(e.key)) {
    const btns = $('lb-vp-rail').querySelectorAll('[data-sib]');
    const target = btns[Number(e.key) - 1];
    if (target) target.click();
  }
});

// 回到顶部 + 左侧目录高亮联动
const btt = $('btt');
btt.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
window.addEventListener('scroll', () => {
  btt.classList.toggle('show', window.scrollY > 420);
  if (window.innerWidth < 1080 || state.view !== 'scene') return;
  const blocks = document.querySelectorAll('.scene-block');
  let activeId = null;
  for (const b of blocks) {
    if (b.getBoundingClientRect().top <= 190) activeId = b.id.slice(3);
  }
  if (!activeId && blocks.length) activeId = blocks[0].id.slice(3);
  document.querySelectorAll('#sidebar .nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.jump === activeId);
  });
}, { passive: true });

render();
if (window.innerWidth >= 1080) {
  const firstNav = document.querySelector('#sidebar .nav-item');
  if (firstNav) firstNav.classList.add('active');
}

function applyHash() {
  if (!location.hash || location.hash === '#') {
    if ($('lb').classList.contains('open')) closeLb();
    return;
  }
  const p = new URLSearchParams(location.hash.slice(1));
  const sc = p.get('scene'), vp = p.get('vp');
  if (sc && vp) openLb(\`\${sc}__\${vp}\`);
  else if (sc) jumpToScene(sc);
}
window.addEventListener('hashchange', applyHash);
applyHash();
</script>
</body>
</html>`;
}
