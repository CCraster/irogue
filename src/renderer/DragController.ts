import type { BoardUnit, PlayerAction, Side } from '../engine/types';
import type { Point } from './Layout';

export type InspectTarget = { kind: 'card'; defId: string; upgraded?: boolean } | { kind: 'hero'; side: Side; isPower?: boolean; knowledgeId?: string };
export interface HoverCardPreview {
  kind: 'card'; defId: string; upgraded: boolean; cost: number; unit?: BoardUnit; x: number; y: number;
}
export interface PreviewMode { pinned?: boolean; scrubbing?: boolean }
export interface BoardCallbacks {
  /** 坐标为相对 canvas 的 CSS 像素，React 可据此定位高清预览。 */
  onHoverPreview?: (preview: HoverCardPreview | null) => void;
  onRejectHint?: (reason: string) => void;
  onCombatLog?: (entry: { side: Side; defId?: string; text: string; detail?: string }) => void;
  onAction?: (action: PlayerAction) => void;
  onInspect?: (target: InspectTarget) => void;
  onOpenPile?: (pile: 'deck' | 'discard') => void;
  onUseHeroPower?: () => void;
  onRelicTriggered?: (relicId: string) => void;
  onEasterEgg?: (text: string) => void;
  onError?: (error: unknown) => void;
}
export type Hit =
  | { kind: 'hand'; uid: string; defId: string; draggable: boolean }
  | { kind: 'unit'; uid: string; defId: string; side: Side; draggable: boolean }
  | { kind: 'hero' | 'power'; side: Side }
  | { kind: 'pile'; pile: 'deck' | 'discard' }
  | { kind: 'intent' }
  | { kind: 'endTurn' }
  | { kind: 'gadget'; index: number };
export interface DragHost {
  point(event: PointerEvent | MouseEvent): Point;
  hit(point: Point): Hit | undefined;
  /** 使用未抬升的手牌横坐标，间隙吸附到最近牌，避免预览放大后遮住邻牌。 */
  hitHandAt(point: Point): Extract<Hit, { kind: 'hand' }> | undefined;
  handZoneTop(): number;
  hover(hit?: Hit, mode?: PreviewMode): void;
  pinPreview(hit: Hit): void;
  clearPinnedPreview(): void;
  begin(hit: Hit): void;
  move(hit: Hit, point: Point): void;
  finish(hit: Hit, point: Point): PlayerAction | undefined;
  cancel(): void;
  inspect(target: InspectTarget): void;
  action(action: PlayerAction): void;
  getArmed(): Hit | undefined;
  isPreviewPinned(): boolean;
  /** 判断当前已钉住预览是否正属于同一个目标，用于再次轻点自身直接收起。 */
  isSamePinnedTarget?(hit: Hit): boolean;
  click(hit?: Hit, point?: Point, mode?: { mouse: boolean; pinned: boolean }): void;
  unlockAudio(): void;
  reject?(hit: Hit): void;
}
type PointerState = {
  id: number; hit: Hit; start: Point; lastPoint: Point; mouse: boolean;
  mode: 'pressed' | 'scrubbing' | 'dragging' | 'consumed'; moved: boolean; time: number; pinned: boolean; pinnedSameTarget: boolean;
};
const canDrag = (hit: Hit): boolean => (hit.kind === 'hand' || hit.kind === 'unit') && hit.draggable;
const UNIT_LONG_PRESS_MS = 300;
const POWER_LONG_PRESS_MS = 300;
const HERO_LONG_PRESS_MS = 350;
/** 触摸手牌立即扫牌；鼠标短点拿起与按住拖出共用同一条动作结算路径。 */
export class DragController {
  private pointer?: PointerState;
  private activePointerId: number | null = null;
  private longPressTimer?: ReturnType<typeof setTimeout>;
  private locked = false;
  private disposed = false;
  private previousTouchAction: string;
  constructor(private canvas: HTMLCanvasElement, private host: DragHost) {
    this.previousTouchAction = canvas.style.touchAction; canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.pointerCancel);
    canvas.addEventListener('lostpointercapture', this.lostCapture);
    canvas.addEventListener('pointerleave', this.leave);
    canvas.addEventListener('contextmenu', this.context);
    window.addEventListener('blur', this.cancel);
    window.addEventListener('keydown', this.keydown, true);
  }
  setLocked(locked: boolean): void { this.locked = locked; if (locked) this.cancel(); }
  private inspect(hit: Hit): void {
    if (hit.kind === 'hero' || hit.kind === 'power') this.host.inspect({ kind: 'hero', side: hit.side,
      ...(hit.kind === 'power' ? { isPower: true } : {}) });
  }
  private clearLongPress(): void {
    if (this.longPressTimer !== undefined) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = undefined;
    }
  }
  private down = (event: PointerEvent): void => {
    if (this.disposed || this.locked || this.activePointerId !== null || event.button !== 0 || !event.isPrimary) return;
    this.host.unlockAudio();
    const point = this.host.point(event), mouse = event.pointerType === 'mouse';
    const hit = this.host.hitHandAt(point) ?? this.host.hit(point);
    const pinned = this.host.isPreviewPinned();
    const armed = this.host.getArmed();
    const pinnedSameTarget = !!hit && !armed && (this.host.isSamePinnedTarget ? this.host.isSamePinnedTarget(hit) : false);
    if (!armed && !pinnedSameTarget) this.host.clearPinnedPreview();
    if (!hit) { this.host.click(undefined, point, { mouse, pinned }); return; }
    event.preventDefault();
    const p: PointerState = { id: event.pointerId, hit, start: point, lastPoint: point, mouse,
      mode: !mouse && hit.kind === 'hand' && !armed ? 'scrubbing' : 'pressed', moved: false, time: performance.now(), pinned, pinnedSameTarget };
    this.pointer = p; this.activePointerId = event.pointerId;
    try { this.canvas.setPointerCapture(event.pointerId); }
    catch (error) {
      // WebKit 可能在指针已结束时拒绝捕获；清理本次手势，下一次按下仍可正常操作。
      this.cancel();
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
      return;
    }
    // 双方英雄技能球统一：长按 >=300ms 钉住技能详情卡（松手不误施放）；短点交由 click 处理（己方直接施放，敌方兼容展开详情）。
    if (!armed && hit.kind === 'power') {
      if (!pinnedSameTarget && mouse) this.host.hover(hit);
      this.clearLongPress();
      this.longPressTimer = setTimeout(() => {
        this.longPressTimer = undefined;
        if (this.disposed || this.locked || this.pointer !== p || p.mode !== 'pressed' || p.moved) return;
        p.mode = 'consumed';
        this.host.pinPreview(p.hit);
      }, POWER_LONG_PRESS_MS);
    } else if (!armed && hit.kind === 'hero') {
      // 英雄/Boss 头像：短点触发互动彩蛋，长按 >=350ms 钉住档案预览卡且松手不触发彩蛋。
      this.clearLongPress();
      this.longPressTimer = setTimeout(() => {
        this.longPressTimer = undefined;
        if (this.disposed || this.locked || this.pointer !== p || p.mode !== 'pressed' || p.moved) return;
        p.mode = 'consumed';
        this.host.pinPreview(p.hit);
      }, HERO_LONG_PRESS_MS);
    } else {
      // 触屏在松手前挂载单位浮层，会让 WebKit 将点击交给新出现的浮层。
      if (!pinnedSameTarget && (mouse || hit.kind !== 'unit')) this.host.hover(hit, { scrubbing: p.mode === 'scrubbing' });
      // 场上任意随从长按 >=300ms 直接原地钉住预览并消费手势，松手不误触发点选攻击瞄准态。
      if (!armed && hit.kind === 'unit') {
        this.clearLongPress();
        this.longPressTimer = setTimeout(() => {
          this.longPressTimer = undefined;
          if (this.disposed || this.locked || this.pointer !== p || p.mode !== 'pressed' || p.moved) return;
          p.mode = 'consumed';
          this.host.pinPreview(p.hit);
        }, UNIT_LONG_PRESS_MS);
      }
    }
  };
  private startDrag(p: PointerState): void {
    if (canDrag(p.hit)) { p.mode = 'dragging'; this.host.begin(p.hit); }
    else { p.mode = 'consumed'; this.host.cancel(); this.host.reject?.(p.hit); }
  }
  private move = (event: PointerEvent): void => {
    if (this.disposed || this.locked || this.activePointerId !== null && event.pointerId !== this.activePointerId) return;
    const point = this.host.point(event), p = this.pointer;
    if (!p) {
      const armed = this.host.getArmed();
      if (armed) this.host.move(armed, point);
      else if (event.pointerType === 'mouse') this.host.hover(this.host.hitHandAt(point) ?? this.host.hit(point));
      return;
    }
    if (p.id !== event.pointerId || p.mode === 'consumed') return;
    p.lastPoint = point;
    const dx = point.x - p.start.x, dy = point.y - p.start.y;
    const dist = Math.hypot(dx, dy);
    if (p.mode === 'scrubbing') {
      if (dist >= 10) p.moved = true;
      event.preventDefault();
      if (point.y < this.host.handZoneTop() - 10 || -dy > 40 && Math.abs(dy) > Math.abs(dx) * 1.1) this.startDrag(p);
      else {
        const next = this.host.hitHandAt(point);
        if (next && next.uid !== (p.hit.kind === 'hand' ? p.hit.uid : undefined)) {
          p.hit = next; p.pinnedSameTarget = false; this.host.hover(next, { scrubbing: true });
        }
      }
    } else if (p.mode === 'pressed') {
      if (p.hit.kind === 'power' || p.hit.kind === 'hero') {
        // 技能球与英雄头像均不可拖拽，允许 18px 拇指微抖，划离超过 18px 则取消本次点击与长按。
        if (dist >= 18) { this.clearLongPress(); p.moved = true; p.mode = 'consumed'; }
      } else if (dist >= 10) {
        this.clearLongPress();
        p.moved = true; this.startDrag(p);
      }
    }
    if (p.mode === 'dragging') { event.preventDefault(); this.host.move(p.hit, point); }
  };
  private up = (event: PointerEvent): void => {
    const p = this.pointer; if (!p || event.pointerId !== this.activePointerId) return;
    this.clearLongPress();
    this.pointer = undefined; this.activePointerId = null;
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    if (this.locked) { this.cancel(); return; }
    if (p.mode === 'scrubbing') {
      // 已钉住的同一张手牌再次轻点直接收起预览并平滑归位，绝不进入悬空半拖拽态。
      const tapped = !p.moved && performance.now() - p.time < 250;
      if (tapped && p.pinnedSameTarget) {
        this.host.clearPinnedPreview(); this.host.cancel(); this.host.hover();
        return;
      }
      // 轻点不可用的牌时说明原因并保留预览。横向滑选、长按只浏览牌面。
      if (tapped && p.hit.kind === 'hand' && !p.hit.draggable) this.host.click(p.hit, this.host.point(event), { mouse: false, pinned: p.pinned });
      else this.host.pinPreview(p.hit);
      return;
    }
    if (p.mode === 'consumed') return;
    const action = p.mode === 'dragging' ? this.host.finish(p.hit, this.host.point(event)) : undefined;
    if (p.mode === 'pressed' && !p.moved) {
      if (p.pinnedSameTarget) {
        this.host.clearPinnedPreview(); this.host.hover();
        return;
      }
      const elapsed = performance.now() - p.time;
      if (!this.host.getArmed() && p.hit.kind === 'unit' && elapsed >= UNIT_LONG_PRESS_MS) {
        this.host.pinPreview(p.hit);
        return;
      }
      if (!this.host.getArmed() && p.hit.kind === 'power' && elapsed >= POWER_LONG_PRESS_MS) {
        this.host.pinPreview(p.hit);
        return;
      }
      if (!this.host.getArmed() && p.hit.kind === 'hero' && elapsed >= HERO_LONG_PRESS_MS) {
        this.host.pinPreview(p.hit);
        return;
      }
      this.host.click(p.hit, this.host.point(event), { mouse: p.mouse, pinned: p.pinned });
      return;
    }
    this.host.cancel(); this.host.hover();
    if (action) this.host.action(action);
  };
  private cancel = (): void => {
    this.clearLongPress();
    const p = this.pointer; this.pointer = undefined; this.activePointerId = null;
    if (p && this.canvas.hasPointerCapture(p.id)) this.canvas.releasePointerCapture(p.id);
    this.host.cancel(); this.host.clearPinnedPreview(); this.host.hover();
  };
  private pointerCancel = (event: PointerEvent): void => {
    if (this.activePointerId !== null && event.pointerId === this.activePointerId) this.cancel();
  };
  private lostCapture = (event: PointerEvent): void => {
    if (this.pointer && event.pointerId === this.activePointerId) this.cancel();
  };
  private leave = (): void => { if (!this.pointer && !this.host.getArmed()) this.host.hover(); };
  private keydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !this.host.getArmed() && !this.pointer) return;
    // 实验室浮层先消费自己的 Escape，保留棋盘上正在进行的瞄准。
    if (event.target && 'closest' in event.target && (event.target as Element).closest('.debug-lab')) return;
    // 捕获阶段消费取消操作，防止 React 同一按键同时打开设置。
    event.preventDefault(); event.stopPropagation(); this.cancel();
  };
  private context = (event: MouseEvent): void => {
    event.preventDefault(); if (this.locked || this.disposed) return;
    this.host.unlockAudio(); const selected = this.host.getArmed(), hit = this.host.hit(this.host.point(event));
    this.cancel(); if (!selected && hit) {
      if (hit.kind === 'hand' || hit.kind === 'unit' || hit.kind === 'intent' || hit.kind === 'power' || hit.kind === 'hero') this.host.pinPreview(hit);
      else this.inspect(hit);
    }
  };
  destroy(): void {
    if (this.disposed) return;
    this.cancel(); this.disposed = true; this.canvas.style.touchAction = this.previousTouchAction;
    this.canvas.removeEventListener('pointerdown', this.down); this.canvas.removeEventListener('pointermove', this.move);
    this.canvas.removeEventListener('pointerup', this.up); this.canvas.removeEventListener('pointercancel', this.pointerCancel);
    this.canvas.removeEventListener('lostpointercapture', this.lostCapture); this.canvas.removeEventListener('pointerleave', this.leave);
    this.canvas.removeEventListener('contextmenu', this.context); window.removeEventListener('blur', this.cancel); window.removeEventListener('keydown', this.keydown, true);
  }
}
