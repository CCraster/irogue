import { CloseIcon } from './Icons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
/** 弹层独立滚动并通过 Portal 挂载至 .app-shell 根节点，避免被 transform 顶栏等父容器裁切。 */
export function Modal({ title, onClose, children, wide = false, compact = false, className = '', closeOnBackdrop = true, closeOnEscape = true }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean; compact?: boolean; className?: string; closeOnBackdrop?: boolean; closeOnEscape?: boolean;
}) {
  const ref = useRef<HTMLElement>(null), closeRef = useRef(onClose), escapeRef = useRef(closeOnEscape);
  closeRef.current = onClose; escapeRef.current = closeOnEscape;
  useEffect(() => {
    const previous = document.activeElement;
    const panel = ref.current!;
    panel.focus();
    const key = (e: KeyboardEvent) => {
      if ([...document.querySelectorAll('.modal-panel')].at(-1) !== panel) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (escapeRef.current) closeRef.current(); }
      if (e.key === 'Tab') {
        // 紧凑布局的筛选器与桌面入口共享 DOM，隐藏控件不能成为焦点循环的端点。
        const nodes = [...panel.querySelectorAll<HTMLElement>('button:enabled, input:enabled, a[href], [tabindex="0"]')]
          .filter(node => !node.matches(':disabled') && node.tabIndex >= 0 && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || document.activeElement === panel)) { e.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); if (previous instanceof HTMLElement) previous.focus(); };
  }, []);
  // Canvas 在 pointerup 打开详情，触屏随后合成的 click 可能落在刚出现的遮罩上。
  const pressedBackdrop = useRef(false);
  const modalNode = <div className="modal-layer"
    onPointerDown={e => { pressedBackdrop.current = e.isPrimary && e.target === e.currentTarget; }}
    onPointerCancel={() => { pressedBackdrop.current = false; }}
    onClick={e => {
      const close = closeOnBackdrop && pressedBackdrop.current && e.target === e.currentTarget;
      pressedBackdrop.current = false;
      if (close) onClose();
    }}><section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`modal-panel ${compact ? 'compact' : wide ? 'wide' : ''} ${className}`}><div className="modal-corners" aria-hidden="true"><i/><i/><i/><i/></div><header className="modal-heading"><h2>{title}</h2><button onClick={onClose} aria-label="关闭"><CloseIcon/></button></header>{children}</section></div>;
  // 单次挂载内固定 Portal 宿主，避免首屏弹窗在 .app-shell 挂载后切换宿主并重播入场动画。
  const [portalHost] = useState<Element | null>(() =>
    typeof document !== 'undefined' && typeof document.querySelector === 'function'
      ? (document.querySelector('.app-shell') ?? document.body ?? null)
      : null,
  );
  if (portalHost && typeof portalHost.nodeType === 'number') {
    return createPortal(modalNode, portalHost);
  }
  return modalNode;
}
