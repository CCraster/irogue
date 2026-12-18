import type { SoundEngine } from '../renderer/Sound';

/** 捕获阶段覆盖 WebKit 各版本认可的点击与滑动手势，确保组件处理事件前先解锁。 */
export function bindAudioGestures(sound: Pick<SoundEngine, 'unlockSync'>, target: Document = document): () => void {
  const unlock = () => sound.unlockSync();
  const gestures = ['touchstart', 'pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
  for (const gesture of gestures) target.addEventListener(gesture, unlock, { capture: true, passive: true });
  return () => { for (const gesture of gestures) target.removeEventListener(gesture, unlock, { capture: true }); };
}

/** iOS 划回桌面后可能直接回收页面；进入后台时同步落盘，不等待 pagehide。 */
export function bindCheckpoint(save: () => void, doc: Document = document, page: Window = window): () => void {
  const hidden = () => { if (doc.hidden) save(); };
  page.addEventListener('pagehide', save); doc.addEventListener('visibilitychange', hidden);
  return () => { page.removeEventListener('pagehide', save); doc.removeEventListener('visibilitychange', hidden); };
}

/** 拦截 iOS Safari / 独立 PWA 的双指缩放手势，保持单指点按、拖拽和纵向滚动完全不受影响。 */
export function bindDisableZoom(target: Document = document): () => void {
  const blockGesture = (event: Event) => { event.preventDefault(); };
  const blockMultiTouch = (event: TouchEvent) => { if (event.touches.length > 1) event.preventDefault(); };
  const gestures = ['gesturestart', 'gesturechange', 'gestureend'] as const;
  for (const name of gestures) target.addEventListener(name, blockGesture, { passive: false });
  target.addEventListener('touchstart', blockMultiTouch, { passive: false });
  target.addEventListener('touchmove', blockMultiTouch, { passive: false });
  return () => {
    for (const name of gestures) target.removeEventListener(name, blockGesture);
    target.removeEventListener('touchstart', blockMultiTouch);
    target.removeEventListener('touchmove', blockMultiTouch);
  };
}
