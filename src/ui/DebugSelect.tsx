import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRightIcon } from './Icons';

/** 选单挂在实验室根节点，避开抽屉的滚动裁切，同时继承当前视觉主题。 */
export function DebugSelect({ label, options, value, onSelect }: {
  label: string; options: string[]; value: number; onSelect: (index: number) => void;
}) {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null;
  function close() {
    setActive(null);
    trigger.current?.focus({ preventScroll: true });
  }
  function choose(index: number) {
    if (index !== value) onSelect(index);
    close();
  }
  function navigate(event: KeyboardEvent) {
    const key = event.key;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const step = key === 'ArrowDown' ? 1 : -1;
      setActive(active === null ? value : Math.max(0, Math.min(options.length - 1, active + step)));
    } else if (active !== null && key === 'Home') setActive(0);
    else if (active !== null && key === 'End') setActive(options.length - 1);
    else if (active !== null && key === 'Escape') close();
    else if (active !== null && (key === 'Enter' || key === ' ')) choose(active);
    else if (active !== null && key === 'Tab') { close(); return; }
    else return;
    event.preventDefault(); event.stopPropagation();
  }
  useLayoutEffect(() => {
    const button = trigger.current, menu = list.current;
    if (!open || !menu || !button) return;
    const scroll = button.closest('.debug-scroll')!;
    const drawer = button.closest('.debug-drawer')!;
    const view = window.visualViewport;
    const place = () => {
      const box = button.getBoundingClientRect(), area = scroll.getBoundingClientRect();
      if (box.bottom <= area.top || box.top >= area.bottom) { setActive(null); return; }
      const safe = drawer.getBoundingClientRect();
      // 紧凑横屏优先保留顶部页签和关闭按钮，两侧空间都过小时再借用标题区。
      const top = Math.max(safe.top, area.height >= 180 ? area.top : 0, view?.offsetTop ?? 0) + 4;
      const bottom = Math.min(safe.bottom, (view?.offsetTop ?? 0) + (view?.height ?? innerHeight)) - 4;
      const above = box.top - top - 5, below = bottom - box.bottom - 5;
      const up = below < 264 && above > below;
      menu.style.width = box.width + 'px';
      menu.style.left = box.left + 'px';
      menu.style.maxHeight = Math.min(264, up ? above : below) + 'px';
      menu.style.top = (up ? box.top - 5 - menu.offsetHeight : box.bottom + 5) + 'px';
    };
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !menu.contains(event.target) && !button.contains(event.target)) setActive(null);
    };
    place();
    menu.focus({ preventScroll: true });
    const observer = new ResizeObserver(place);
    observer.observe(drawer); observer.observe(button);
    scroll.addEventListener('scroll', place);
    view?.addEventListener('resize', place);
    view?.addEventListener('scroll', place);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    return () => {
      observer.disconnect();
      scroll.removeEventListener('scroll', place);
      view?.removeEventListener('resize', place);
      view?.removeEventListener('scroll', place);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (active !== null) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return <>
    <button className="debug-voice" ref={trigger} aria-label={label} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setActive(open ? null : value)} onKeyDown={navigate}>
      <span>{options[value]}</span><ChevronRightIcon size={16}/>
    </button>
    {open && createPortal(
      <div ref={list} id={id} className="debug-options" role="listbox" tabIndex={-1} aria-label={label}
        aria-activedescendant={id + '-' + active} onKeyDown={navigate}>
        {options.map((text, index) => <div key={index} id={id + '-' + index} role="option" aria-selected={value === index}
          data-active={active === index} onClick={() => choose(index)}>{text}</div>)}
      </div>, trigger.current!.closest('.debug-lab')!)}
  </>;
}
