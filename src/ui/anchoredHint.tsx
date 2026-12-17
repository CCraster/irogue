import { createPortal } from 'react-dom';
import { cloneElement, useId, useLayoutEffect, useRef, type ComponentPropsWithRef, type ReactElement } from 'react';

type Hint = ReactElement<ComponentPropsWithRef<'span'>>;

/** 保持当前主题和弹窗层级，在滚动容器外展示短提示。 */
export function anchoredHint(button: HTMLButtonElement | null, content: Hint, preferAbove = false) {
  const host = button?.closest('.modal-layer, .app-shell');
  if (!host || !button) return content;
  return createPortal(<HintLayer button={button} preferAbove={preferAbove}>{content}</HintLayer>, host);
}

function HintLayer({ button, preferAbove, children }: { button: HTMLButtonElement; preferAbove: boolean; children: Hint }) {
  const layer = useRef<HTMLSpanElement>(null);
  const hint = useRef<HTMLSpanElement>(null);
  // 换句时在首帧绘制前测量新气泡。父级光效重渲染时保留已有定位和监听器。
  useLayoutEffect(() => {
    if (layer.current && hint.current) return followTrigger(button, layer.current, hint.current, preferAbove);
  }, [button, preferAbove, children.key, children.props.children]);
  const knight = button.classList.contains('home-energy-core');
  // WebKit 在文字和绝对定位的 SVG 共用排版上下文时会忽略均衡换行。
  const gradient = useId().replace(/:/g, '_');
  const message = cloneElement(children, { ref: hint },
    <svg className="micro-hint-frame" aria-hidden="true">
      <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="var(--hint-glass)"/>
        <stop offset=".55" stopColor="var(--hint-ink)"/>
      </linearGradient></defs>
      <path fill={'url(#' + gradient + ')'} stroke="currentColor" strokeLinejoin="round"/>
      <rect x="4" y="4" rx="7" fill="none" stroke="currentColor" strokeOpacity=".25"/>
    </svg>,
    <span className="micro-hint-copy">{children.props.children}</span>);
  return <span className="micro-hint-layer" ref={layer} data-medal={button.classList.contains('victory-medal') || undefined}>
    {knight ? <span className="knight-dialogue">{message}</span> : message}
  </span>;
}

// 在底边一次画出圆角和弧形尾尖。下方提示只镜像路径的纵坐标，渐变仍自上而下。
export function hintOutline(w: number, h: number, x: number, below: boolean, knight: boolean) {
  const at = (a: number, b: number) => a + ' ' + (below ? h - b : b);
  const tip = x + (knight ? 7 : 0);
  return [
    'M', at(10, .5), 'H', w - 10, 'Q', at(w - .5, .5), at(w - .5, 10),
    'V', below ? 10 : h - 10, 'Q', at(w - .5, h - .5), at(w - 10, h - .5),
    'H', x + 9, 'C', at(x + 3, h - .5), at(tip + 3, h + 6), at(tip + 1, h + 7),
    'Q', at(tip, h + 8), at(tip - 1, h + 7),
    'C', at(tip - 3, h + 6), at(x - 3, h - .5), at(x - 9, h - .5),
    'H', 10, 'Q', at(.5, h - .5), at(.5, h - 10),
    'V', below ? h - 10 : 10, 'Q', at(.5, .5), at(10, .5), 'Z',
  ].join(' ');
}

/** 均衡断行后读取文字占用宽度。抵消提示入场与父容器的缩放，避免连点时逐次缩窄。 */
function fitHint(hint: HTMLSpanElement) {
  hint.style.width = '';
  const copy = hint.querySelector('.micro-hint-copy');
  if (!copy || !hint.offsetWidth) return;
  const range = document.createRange();
  range.selectNodeContents(copy);
  const lines = Array.from(range.getClientRects?.() ?? []);
  if (lines.length < 2) return;
  const scale = hint.getBoundingClientRect().width / hint.offsetWidth;
  if (!scale) return;
  const initial = hint.offsetWidth, height = copy.clientHeight;
  const text = Math.max(...lines.map(r => r.right)) - Math.min(...lines.map(r => r.left));
  const tight = Math.max(76, Math.ceil(text / scale) + initial - copy.clientWidth + 2);
  if (tight >= initial) return;
  hint.style.width = tight + 'px';
  if (copy.clientHeight > height) hint.style.width = Math.min(initial, tight + 6) + 'px';
  if (copy.clientHeight > height) hint.style.width = initial + 'px';
}

/** 提示和按钮分属不同层。用安全区容器的实测边界约束气泡，滚动和旋转时跟随触发点。 */
function followTrigger(button: HTMLButtonElement, layer: HTMLSpanElement, hint: HTMLSpanElement, preferAbove: boolean) {
  // 弹窗标题、星图顶栏会裁掉已滚出的触发点，提示也应在同一边界消失。
  const scrollRegion = button.closest('.map-scroll, .inspect-body');
  const eventColumn = button.closest('.event-intro');
  const roomHeader = eventColumn ?? button.closest('.camp-hero-header');
  const toolbar = roomHeader?.closest('.app-shell')?.querySelector('.room-toolbar');
  const knight = button.closest('.home-knight-stage');
  const header = knight?.closest('.home')?.querySelector('.home-header');
  const brand = header?.querySelector('.home-brand-slot');
  if (knight) {
    // 首次出现时对齐呼吸相位。之后只由 CSS 驱动，光效结束与换句均不重启呼吸。
    const motion = knight.querySelector('.home-knight-motion')?.getAnimations?.()[0];
    const drift = hint.parentElement?.getAnimations?.()[0];
    if (drift && motion?.startTime != null) drift.startTime = motion.startTime;
  }
  const frame = hint.querySelector('svg.micro-hint-frame')!;
  let measured = '';
  const place = () => {
    // 矮横屏的事件说明与选项并排，提示宽度限定在说明栏内。
    if (eventColumn) layer.style.setProperty('--hint-column', eventColumn.clientWidth + 'px');
    const anchor = button.getBoundingClientRect();
    const area = layer.getBoundingClientRect();
    const portrait = area.height > area.width;
    const center = anchor.left + anchor.width / 2 - area.left;
    // 美术中头盔位于点击区中心略偏右。让气泡贴近头盔左侧，竖屏长句在人物左上角换行。
    const helmetLeft = center - anchor.width * (portrait ? .08 : .18);
    if (knight) {
      // 矮横屏的头盔与左上角徽章处于同一高度，长句在二者之间换行。
      const brandRight = !portrait && brand ? brand.getBoundingClientRect().right + 8 - area.left : 0;
      layer.style.setProperty('--hint-column', Math.max(120, helmetLeft - brandRight) + 'px');
    }
    // 滚动只重定位。容器宽度或字体变化才重新测行，避免监听器反复改写自身尺寸。
    const key = [area.width, layer.style.getPropertyValue('--hint-column'), hint.offsetHeight].join('/');
    if (key !== measured) {
      fitHint(hint);
      measured = [area.width, layer.style.getPropertyValue('--hint-column'), hint.offsetHeight].join('/');
    }
    // offset 尺寸不包含入场缩放和呼吸位移。
    const width = hint.offsetWidth, height = hint.offsetHeight;
    const isMedal = button.classList.contains('victory-medal');
    const medalCard = isMedal ? button.closest('.reward-header') : null;
    const column = (eventColumn ?? medalCard)?.getBoundingClientRect();
    const padX = medalCard ? 10 : 0;
    const minX = column ? Math.max(0, column.left - area.left + padX) : 0;
    const maxX = Math.max(minX, Math.min(area.right, (column?.right ?? area.right) - padX) - area.left - width);
    const left = Math.round(Math.max(minX, Math.min(knight ? helmetLeft - width : center - width / 2, maxX)));
    // 尾尖从气泡主体向外延伸 8px，直接对准触发按钮的边缘。
    const gap = isMedal ? 8 : 10;
    const below = anchor.bottom + gap - area.top;
    const above = anchor.top - gap - area.top - height;
    const clip = scrollRegion?.getBoundingClientRect() ?? area;
    // 顶部预留 4px 呼吸空间，竖屏另避开品牌与系统按钮。
    const minY = knight ? Math.max(4, portrait && header ? header.getBoundingClientRect().bottom + 12 - area.top : 0)
      : Math.max(clip.top, area.top) - area.top;
    const maxY = Math.min(clip.bottom, area.bottom) - area.top - height;
    const tools = toolbar?.getBoundingClientRect();
    const clearTop = tools && area.left + left + width > tools.left && area.left + left < tools.right
      ? Math.max(minY, tools.bottom + 6 - area.top) : minY;
    const showAbove = !!knight || (above >= clearTop && (preferAbove || !!roomHeader || below > maxY));
    const top = knight ? above + (portrait ? 0 : 20) : showAbove ? above : below;
    hint.dataset.placement = showAbove ? 'above' : 'below';
    // 营地和事件用英文题注的位置临时展示反馈，保留标题和操作说明的行位。
    roomHeader?.toggleAttribute('data-hint-above', showAbove);
    const tail = Math.round(Math.max(19, Math.min(center - left, width - 19)));
    hint.style.setProperty('--tail-x', tail + 'px');
    frame.querySelector('path')!.setAttribute('d', hintOutline(width, height, tail, !showAbove, !!knight));
    const inset = frame.querySelector('rect')!;
    inset.setAttribute('width', String(Math.max(0, width - 8)));
    inset.setAttribute('height', String(Math.max(0, height - 8)));
    layer.style.visibility = anchor.bottom <= area.top + minY || anchor.top >= area.top + maxY + height ? 'hidden' : 'visible';
    layer.style.setProperty('--hint-x', left + 'px');
    layer.style.setProperty('--hint-y', Math.round(Math.max(minY, Math.min(top, maxY))) + 'px');
  };
  place();
  const resize = new ResizeObserver(place);
  resize.observe(layer);
  resize.observe(hint);
  resize.observe(button);
  if (scrollRegion) resize.observe(scrollRegion);
  if (eventColumn) resize.observe(eventColumn);
  if (toolbar) resize.observe(toolbar);
  if (header) resize.observe(header);
  if (brand) resize.observe(brand);
  window.addEventListener('scroll', place, true);
  window.visualViewport?.addEventListener('resize', place);
  return () => {
    roomHeader?.removeAttribute('data-hint-above');
    resize.disconnect();
    window.removeEventListener('scroll', place, true);
    window.visualViewport?.removeEventListener('resize', place);
  };
}
