import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DragController, type DragHost, type Hit } from '../DragController';
class Canvas extends EventTarget {
  style = { touchAction: 'pan-y' }; captures = new Set<number>();
  setPointerCapture(id: number) { this.captures.add(id); }
  hasPointerCapture(id: number) { return this.captures.has(id); }
  releasePointerCapture(id: number) { this.captures.delete(id); const event = new Event('lostpointercapture'); Object.assign(event, { pointerId: id }); this.dispatchEvent(event); }
}
function pointer(canvas: Canvas, type: string, extra: Record<string, unknown> = {}) {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: 100, clientY: 700 }, extra);
  canvas.dispatchEvent(event);
}
describe('扫牌、点击瞄准与 Pointer 生命周期', () => {
  let canvas: Canvas, host: DragHost, controller: DragController, armed: Hit | undefined;
  const hit: Extract<Hit, { kind: 'hand' }> = { kind: 'hand', uid: 'c1', defId: 'unit_rush_1_1', draggable: true };
  beforeEach(() => {
    armed = undefined; vi.useFakeTimers(); vi.stubGlobal('window', new EventTarget()); canvas = new Canvas();
    host = { point: e => ({ x: e.clientX, y: e.clientY }), hit: () => hit, hitHandAt: p => p.y >= 600 ? hit : undefined, handZoneTop: () => 600,
      hover: vi.fn(), pinPreview: vi.fn(), clearPinnedPreview: vi.fn(), begin: vi.fn(), move: vi.fn(),
      finish: vi.fn(() => ({ type: 'PLAY_CARD' as const, cardUid: 'c1', position: 0 })), cancel: vi.fn(() => { armed = undefined; }), inspect: vi.fn(), action: vi.fn(), getArmed: () => armed, isPreviewPinned: () => false,
      isSamePinnedTarget: vi.fn(() => false),
      click: vi.fn((candidate, point, mode) => {
        if (armed) { const action = point && point.y < 600 ? host.finish(armed, point) : undefined; host.cancel(); if (action) host.action(action); }
        else if (candidate && mode?.mouse && (candidate.kind === 'hand' || candidate.kind === 'unit') && candidate.draggable) { armed = candidate; host.begin(candidate); }
      }), unlockAudio: vi.fn(), reject: vi.fn() };
    controller = new DragController(canvas as unknown as HTMLCanvasElement, host);
  });
  afterEach(() => { controller.destroy(); vi.unstubAllGlobals(); vi.useRealTimers(); });
  it('WebKit 拒绝已结束指针的捕获后清理手势，下一次扫牌可正常开始', () => {
    vi.spyOn(canvas, 'setPointerCapture').mockImplementationOnce(() => { throw new DOMException('Inactive pointer', 'NotFoundError'); });
    pointer(canvas, 'pointerdown'); pointer(canvas, 'pointerup');
    expect(host.pinPreview).not.toHaveBeenCalled(); expect(host.action).not.toHaveBeenCalled();
    expect(host.hover).toHaveBeenLastCalledWith(); expect(canvas.captures.size).toBe(0);
    pointer(canvas, 'pointerdown', { pointerId: 2 });
    expect(host.hover).toHaveBeenLastCalledWith(hit, { scrubbing: true });
    pointer(canvas, 'pointerup', { pointerId: 2 }); expect(host.pinPreview).toHaveBeenCalledWith(hit);
  });
  it('触摸0ms预览，持续按住左右扫牌；松手钉住当前牌且不触发长按/出牌', () => {
    pointer(canvas, 'pointerdown'); expect(host.hover).toHaveBeenLastCalledWith(hit, { scrubbing: true });
    const next = { ...hit, uid: 'c2', defId: 'spell_draw_2' };
    host.hitHandAt = p => p.x > 140 ? next : hit;
    pointer(canvas, 'pointermove', { clientX: 180 }); pointer(canvas, 'pointermove', { clientX: 180 });
    expect(host.hover).toHaveBeenCalledTimes(2); expect(host.hover).toHaveBeenLastCalledWith(next, { scrubbing: true });
    vi.advanceTimersByTime(1000); pointer(canvas, 'pointerup', { clientX: 180 });
    expect(host.cancel).not.toHaveBeenCalled();
    expect(host.pinPreview).toHaveBeenCalledWith(next); expect(host.inspect).not.toHaveBeenCalled(); expect(host.action).not.toHaveBeenCalled();
    expect(canvas.captures.size).toBe(0);
  });
  it('触屏短按单位在松手前留住画布输入，鼠标仍显示悬停预览', () => {
    const unit = { kind: 'unit', uid: 'u', side: 'enemy', defId: hit.defId, draggable: false } as const;
    host.hitHandAt = () => undefined;
    host.hit = () => unit;
    pointer(canvas, 'pointerdown');
    expect(host.hover).not.toHaveBeenCalled();
    pointer(canvas, 'pointerup');
    expect(host.click).toHaveBeenCalledWith(unit, expect.anything(), expect.anything());
    pointer(canvas, 'pointerdown', { pointerType: 'mouse' });
    expect(host.hover).toHaveBeenCalledWith(unit, { scrubbing: false });
  });
  it('可攻击场上随从区分轻点瞄准、长按>=300ms钉住预览与拖拽攻击', () => {
    const unit: Extract<Hit, { kind: 'unit' }> = { kind: 'unit', uid: 'u1', side: 'player', defId: hit.defId, draggable: true };
    host.hitHandAt = () => undefined; host.hit = () => unit;
    // 长按 >= 300ms：原地钉住预览，松手不误触发 click / 瞄准攻击
    pointer(canvas, 'pointerdown');
    vi.advanceTimersByTime(310);
    expect(host.pinPreview).toHaveBeenCalledWith(unit);
    pointer(canvas, 'pointerup');
    expect(host.click).not.toHaveBeenCalled();
    // 轻点 < 300ms：进入 click 点选瞄准
    vi.mocked(host.pinPreview).mockClear();
    pointer(canvas, 'pointerdown');
    vi.advanceTimersByTime(120);
    pointer(canvas, 'pointerup');
    expect(host.click).toHaveBeenCalledWith(unit, { x: 100, y: 700 }, { mouse: false, pinned: false });
    // 拖拽 >= 10px：取消长按定时器并进入拖拽攻击
    vi.mocked(host.pinPreview).mockClear();
    pointer(canvas, 'pointerdown');
    pointer(canvas, 'pointermove', { clientY: 670 });
    vi.advanceTimersByTime(400);
    expect(host.pinPreview).not.toHaveBeenCalled();
    expect(host.begin).toHaveBeenCalledWith(unit);
    pointer(canvas, 'pointerup', { clientY: 300 });
    expect(host.action).toHaveBeenCalledOnce();
  });
  it.each(['player', 'enemy'] as const)('%s 技能球统一：短点走 click，长按>=300ms钉住详情且松手不触发 click，划离>=18px取消', side => {
    const orb: Hit = { kind: 'power', side };
    host.hitHandAt = () => undefined; host.hit = () => orb;
    // 1. 短点（含轻微抖动 <=15px）走 click
    pointer(canvas, 'pointerdown', { clientX: 200, clientY: 560 });
    pointer(canvas, 'pointermove', { clientX: 208, clientY: 566 });
    pointer(canvas, 'pointerup', { clientX: 208, clientY: 566 });
    expect(host.pinPreview).not.toHaveBeenCalled();
    expect(host.click).toHaveBeenCalledWith(orb, { x: 208, y: 566 }, { mouse: false, pinned: false });
    // 2. 长按 >=300ms 钉住技能详情，松手不触发 click
    vi.mocked(host.click).mockClear();
    pointer(canvas, 'pointerdown', { clientX: 200, clientY: 560 });
    vi.advanceTimersByTime(310);
    expect(host.pinPreview).toHaveBeenCalledWith(orb);
    pointer(canvas, 'pointerup', { clientX: 200, clientY: 560 });
    expect(host.click).not.toHaveBeenCalled();
    // 3. 划离 >=18px 取消，不触发 click 也不钉住预览
    vi.mocked(host.pinPreview).mockClear();
    pointer(canvas, 'pointerdown', { clientX: 200, clientY: 560 });
    pointer(canvas, 'pointermove', { clientX: 200, clientY: 535 });
    vi.advanceTimersByTime(400);
    pointer(canvas, 'pointerup', { clientX: 200, clientY: 535 });
    expect(host.pinPreview).not.toHaveBeenCalled();
    expect(host.click).not.toHaveBeenCalled();
  });
  it('英雄头像短点触发彩蛋且容忍15px微抖，长按>=350ms钉住档案；所有已钉住目标再点自身收起', () => {
    const hero: Hit = { kind: 'hero', side: 'enemy' };
    host.hitHandAt = () => undefined; host.hit = () => hero;
    // 轻微抖动 12px 仍视作轻点彩蛋不被误吞
    pointer(canvas, 'pointerdown', { clientX: 200, clientY: 120 });
    pointer(canvas, 'pointermove', { clientX: 208, clientY: 128 });
    pointer(canvas, 'pointerup', { clientX: 208, clientY: 128 });
    expect(host.click).toHaveBeenCalledOnce();
    // 长按 >=350ms 钉住档案且松手不触发 click
    vi.mocked(host.click).mockClear();
    pointer(canvas, 'pointerdown', { clientX: 200, clientY: 120 });
    vi.advanceTimersByTime(360);
    expect(host.pinPreview).toHaveBeenCalledWith(hero);
    pointer(canvas, 'pointerup', { clientX: 200, clientY: 120 });
    expect(host.click).not.toHaveBeenCalled();
    // 已钉住目标再次轻点自身直接收起，不重新调用 click
    vi.mocked(host.isSamePinnedTarget!).mockReturnValue(true);
    vi.mocked(host.clearPinnedPreview).mockClear();
    pointer(canvas, 'pointerdown', { clientX: 200, clientY: 120 });
    expect(host.clearPinnedPreview).not.toHaveBeenCalled();
    pointer(canvas, 'pointerup', { clientX: 200, clientY: 120 });
    expect(host.clearPinnedPreview).toHaveBeenCalledOnce();
    expect(host.click).not.toHaveBeenCalled();
  });
  it('扫到邻牌后向上拉，立即拖出当前牌，最终只提交一次', () => {
    pointer(canvas, 'pointerdown'); const next = { ...hit, uid: 'c2' }; host.hitHandAt = () => next;
    pointer(canvas, 'pointermove', { clientX: 180 }); pointer(canvas, 'pointermove', { clientX: 180, clientY: 580 });
    expect(host.begin).toHaveBeenCalledWith(next); expect(host.move).toHaveBeenLastCalledWith(next, { x: 180, y: 580 });
    pointer(canvas, 'pointerup', { clientY: 300 }); pointer(canvas, 'pointerup');
    expect(host.action).toHaveBeenCalledOnce(); expect(host.pinPreview).not.toHaveBeenCalled();
  });
  it('向上超过40px且纵向占优时提前转拖出；横向扫牌不会误出牌', () => {
    pointer(canvas, 'pointerdown'); pointer(canvas, 'pointermove', { clientX: 150, clientY: 670 }); expect(host.begin).not.toHaveBeenCalled();
    pointer(canvas, 'pointermove', { clientX: 110, clientY: 650 }); expect(host.begin).toHaveBeenCalledOnce();
  });
  it('不可用手牌仍可扫牌，拉出时只拒绝一次，释放不钉住或提交', () => {
    host.hitHandAt = () => ({ ...hit, draggable: false });
    pointer(canvas, 'pointerdown'); pointer(canvas, 'pointermove', { clientX: 180 }); expect(host.reject).not.toHaveBeenCalled();
    pointer(canvas, 'pointermove', { clientY: 580 }); pointer(canvas, 'pointermove', { clientY: 500 }); pointer(canvas, 'pointerup');
    expect(host.reject).toHaveBeenCalledOnce(); expect(host.action).not.toHaveBeenCalled(); expect(host.pinPreview).not.toHaveBeenCalled();
  });
  it('鼠标短点拿起，松键移动继续瞄准；第二次点击结算一次', () => {
    const mouse = { pointerType: 'mouse' }; pointer(canvas, 'pointerdown', mouse); pointer(canvas, 'pointerup', mouse);
    expect(host.begin).toHaveBeenCalledOnce(); expect(host.cancel).not.toHaveBeenCalled();
    pointer(canvas, 'pointermove', { ...mouse, clientY: 300 }); expect(host.move).toHaveBeenLastCalledWith(hit, { x: 100, y: 300 });
    host.hit = () => ({ kind: 'hero', side: 'enemy' });
    pointer(canvas, 'pointerdown', { ...mouse, clientY: 300 }); pointer(canvas, 'pointerup', { ...mouse, clientY: 300 });
    expect(host.finish).toHaveBeenCalledWith(hit, { x: 100, y: 300 }); expect(host.action).toHaveBeenCalledOnce();
  });
  it.each(['hand', 'blank', 'right'] as const)('点击瞄准后用%s取消，不提交、不打开原理', kind => {
    const mouse = { pointerType: 'mouse' }; pointer(canvas, 'pointerdown', mouse); pointer(canvas, 'pointerup', mouse);
    host.finish = vi.fn(() => undefined);
    if (kind === 'blank') { host.hit = () => undefined; pointer(canvas, 'pointerdown', { ...mouse, clientY: 300 }); }
    else pointer(canvas, kind === 'right' ? 'contextmenu' : 'pointerdown', mouse);
    pointer(canvas, 'pointermove', { ...mouse, clientY: 300 }); expect(host.action).not.toHaveBeenCalled(); expect(host.inspect).not.toHaveBeenCalled();
  });
  it('鼠标按住10px开始传统拖拽，释放后不残留点击瞄准', () => {
    const mouse = { pointerType: 'mouse' }; pointer(canvas, 'pointerdown', mouse); pointer(canvas, 'pointermove', { ...mouse, clientY: 689 });
    expect(host.begin).toHaveBeenCalledOnce(); pointer(canvas, 'pointerup', { ...mouse, clientY: 300 });
    expect(host.action).toHaveBeenCalledOnce(); const count = vi.mocked(host.move).mock.calls.length;
    pointer(canvas, 'pointermove', { ...mouse, clientY: 300 }); expect(host.move).toHaveBeenCalledTimes(count);
  });
  it('场上单位持续按住钉住预览，移动受阻反馈一次', () => {
    host.hitHandAt = () => undefined;
    host.hit = () => ({ kind: 'unit', uid: 'u', side: 'player', defId: hit.defId, draggable: false });
    pointer(canvas, 'pointerdown'); vi.advanceTimersByTime(1000); expect(host.pinPreview).toHaveBeenCalledOnce(); pointer(canvas, 'pointerup'); expect(host.inspect).not.toHaveBeenCalled();
    pointer(canvas, 'pointerdown'); pointer(canvas, 'pointermove', { clientY: 650 }); pointer(canvas, 'pointermove', { clientY: 600 }); pointer(canvas, 'pointerup');
    expect(host.reject).toHaveBeenCalledOnce(); expect(host.action).not.toHaveBeenCalled();
  });
  it('取消、锁定、失焦和销毁清理捕获/钉住态/监听，忽略多指', () => {
    pointer(canvas, 'pointerdown'); pointer(canvas, 'pointermove', { pointerId: 2, clientY: 500 }); expect(host.begin).not.toHaveBeenCalled();
    pointer(canvas, 'pointercancel'); expect(canvas.captures.size).toBe(0); expect(host.pinPreview).not.toHaveBeenCalled();
    pointer(canvas, 'pointerdown'); controller.setLocked(true); vi.advanceTimersByTime(500); pointer(canvas, 'pointerup');
    expect(host.inspect).not.toHaveBeenCalled(); expect(host.action).not.toHaveBeenCalled();
    controller.setLocked(false); pointer(canvas, 'pointerdown'); window.dispatchEvent(new Event('blur')); expect(canvas.captures.size).toBe(0);
    controller.destroy(); const count = vi.mocked(host.unlockAudio).mock.calls.length; pointer(canvas, 'pointerdown'); expect(host.unlockAudio).toHaveBeenCalledTimes(count);
    expect(canvas.style.touchAction).toBe('pan-y');
  });
  it.each(['scrub', 'drag'] as const)('%s 期间第二根手指的移动、抬起、取消和捕获丢失均不影响主手势', mode => {
    pointer(canvas, 'pointerdown');
    if (mode === 'drag') pointer(canvas, 'pointermove', { clientY: 560 });
    const moves = vi.mocked(host.move).mock.calls.length, cancels = vi.mocked(host.cancel).mock.calls.length;
    pointer(canvas, 'pointerdown', { pointerId: 2, isPrimary: false });
    for (const type of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) pointer(canvas, type, { pointerId: 2, isPrimary: false, clientY: 300 });
    expect(canvas.captures.has(1)).toBe(true); expect(host.cancel).toHaveBeenCalledTimes(cancels);
    expect(host.move).toHaveBeenCalledTimes(moves); expect(host.action).not.toHaveBeenCalled();
    pointer(canvas, 'pointerup', { clientY: mode === 'drag' ? 300 : 700 });
    expect(canvas.captures.size).toBe(0);
    if (mode === 'drag') expect(host.action).toHaveBeenCalledOnce();
    else expect(host.pinPreview).toHaveBeenCalledOnce();
    pointer(canvas, 'pointerdown', { pointerId: 3 }); expect(canvas.captures.has(3)).toBe(true);
    pointer(canvas, 'pointercancel', { pointerId: 3 }); expect(canvas.captures.size).toBe(0);
  });

});
