import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BoardApp } from '../renderer/BoardApp';

const key = 'irogue.debugPerformance';

export function readPerformancePreference() {
  try { return sessionStorage.getItem(key) === 'on'; }
  catch { return false; }
}

/** App 在 Pixi 初始化前就持有棋盘实例。只有完成首次同步后才能读取画布。 */
export function readBoardTelemetry(board: Pick<BoardApp, 'isReadyForFx' | 'getTelemetry'> | null) {
  return board?.isReadyForFx() ? board.getTelemetry() : undefined;
}

/** 只在主动打开浮窗后采样。独立更新，避免重绘整个实验室或重置正在浏览的台词。 */
export function DebugPerformance({ board, onClose }: { board: () => BoardApp | null; onClose: () => void }) {
  const getBoard = useRef(board);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; id: number; startX: number; startY: number; moved: boolean } | null>(null);
  const lastTap = useRef<{ at: number; x: number; y: number; type: string } | null>(null);
  const position = useRef<{ x: number; y: number } | null>(null);
  const move = (x: number, y: number) => {
    const el = panel.current;
    if (!el) return;
    // 让 CSS 计算安全区，避免把 calc()/env() 字符串解析成零。
    el.style.left = 'clamp(var(--inset-left), ' + x + 'px, 100% - var(--inset-right) - ' + el.offsetWidth + 'px)';
    el.style.top = 'clamp(var(--inset-top), ' + y + 'px, 100% - var(--inset-bottom) - ' + el.offsetHeight + 'px)';
    position.current = { x, y };
  };
  useEffect(() => { getBoard.current = board; }, [board]);
  const [sample, setSample] = useState<{
    fps: number; ms: number; width: number; height: number; dpr: number;
    battle?: ReturnType<BoardApp['getTelemetry']>;
  }>();
  useEffect(() => {
    let start = 0, frames = 0, id: number;
    function reset() { start = frames = 0; }
    function frame(now: number) {
      if (!start) start = now;
      else frames++;
      const elapsed = now - start;
      if (elapsed >= 250) {
        const view = window.visualViewport;
        setSample({
          fps: Math.round(1000 * frames / elapsed), ms: elapsed / frames,
          width: Math.round(view?.width ?? window.innerWidth), height: Math.round(view?.height ?? window.innerHeight),
          dpr: window.devicePixelRatio, battle: readBoardTelemetry(getBoard.current()),
        });
        start = now; frames = 0;
      }
      id = requestAnimationFrame(frame);
    }
    document.addEventListener('visibilitychange', reset);
    id = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(id); document.removeEventListener('visibilitychange', reset); };
  }, []);
  const ready = !!sample;
  useLayoutEffect(() => {
    if (!ready) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(key + '.position') ?? 'null');
      if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) move(saved.x, saved.y);
    } catch { /* 未保存位置时沿用 CSS 默认值。 */ }
    // 按内容自适应宽度后，从首页进入战斗时尺寸会变，重新约束贴边位置。
    const observer = new ResizeObserver(() => {
      if (position.current) move(position.current.x, position.current.y);
    });
    observer.observe(panel.current!);
    return () => observer.disconnect();
  }, [ready]);
  if (!sample) return null;
  const { fps, ms, width, height, dpr, battle } = sample;
  const mode = battle?.layoutMode ?? (width <= height ? 'portrait' : height <= 520 ? 'compactLandscape' : 'desktop');
  const orientation = { portrait: '竖屏', compactLandscape: '横屏', desktop: '桌面' }[mode];
  return <div ref={panel} className="debug-performance" aria-label="帧率与分辨率" data-battle={battle?.layoutMode}
      role="group" tabIndex={0} title="拖动移动，双击关闭" aria-description="拖动或按方向键移动，双击或按 Delete 关闭"
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        const box = panel.current!.getBoundingClientRect();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX - box.left, y: e.clientY - box.top, id: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
      }}
      onPointerMove={e => {
        const d = drag.current;
        if (d?.id !== e.pointerId || (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6)) return;
        d.moved = true;
        lastTap.current = null;
        move(e.clientX - d.x, e.clientY - d.y);
      }}
      onPointerCancel={() => { lastTap.current = null; }}
      onPointerUp={e => {
        if (drag.current?.id !== e.pointerId || drag.current.moved) return;
        const prev = lastTap.current;
        const limit = e.pointerType === 'touch' ? 280 : 450;
        if (prev && prev.type === e.pointerType && e.timeStamp - prev.at <= limit &&
            Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 20) {
          onClose();
        } else {
          lastTap.current = { at: e.timeStamp, type: e.pointerType, x: e.clientX, y: e.clientY };
        }
      }}
      onLostPointerCapture={() => {
        const moved = drag.current?.moved;
        drag.current = null;
        if (!moved) return;
        try { sessionStorage.setItem(key + '.position', JSON.stringify(position.current)); } catch { /* 仅本页记忆 */ }
      }}
      onKeyDown={e => {
        if (e.key === 'Delete') { onClose(); return; }
        if (!e.key.startsWith('Arrow')) return;
        e.preventDefault(); e.stopPropagation();
        const b = panel.current!.getBoundingClientRect();
        move(b.x + (e.key === 'ArrowLeft' ? -8 : e.key === 'ArrowRight' ? 8 : 0),
          b.y + (e.key === 'ArrowUp' ? -8 : e.key === 'ArrowDown' ? 8 : 0));
      }}>
    <div><strong data-rate={fps >= 50 ? 'high' : fps >= 30 ? 'mid' : 'low'}>{fps} FPS</strong> {ms.toFixed(1)} ms</div>
    <div>{width}×{height} DPR {+dpr.toFixed(2)}× {orientation}</div>
    <div>{battle ? <>画布 {battle.canvasWidth}×{battle.canvasHeight} {+battle.resolution.toFixed(2)}× {battle.quality === 'eco' ? '省电' : '高清'}</> : '非画布页'}</div>
  </div>;
}

export function savePerformancePreference(visible: boolean) {
  try { sessionStorage.setItem(key, visible ? 'on' : 'off'); }
  catch { /* 禁用存储的浏览器仅在当前页面保持开关状态。 */ }
}
