import { describe, expect, it, vi } from 'vitest';
import { bindAudioGestures } from '../appLifecycle';

describe('appLifecycle 音频手势解锁', () => {
  it('覆盖 touchstart 与 pointerup 滑动手势以及常规点击键盘手势，卸载后干净移除全部监听', () => {
    const target = new EventTarget() as unknown as Document;
    const sound = { unlockSync: vi.fn() };
    const unbind = bindAudioGestures(sound, target);

    for (const gesture of ['touchstart', 'pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const) {
      target.dispatchEvent(new Event(gesture));
    }
    expect(sound.unlockSync).toHaveBeenCalledTimes(6);

    sound.unlockSync.mockClear();
    unbind();
    for (const gesture of ['touchstart', 'pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const) {
      target.dispatchEvent(new Event(gesture));
    }
    expect(sound.unlockSync).not.toHaveBeenCalled();
  });
});
