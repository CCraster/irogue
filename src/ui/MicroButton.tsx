import { useEffect, useRef, useState, type CSSProperties, type ButtonHTMLAttributes } from 'react';
import { anchoredHint } from './anchoredHint';
import { sharedSound } from '../renderer/Sound';
import { createTapTracker, pickMicroQuip, readableMessageMs } from '../renderer/HeroQuips';

/** 装置反馈每次点击以独立 key 重启提示动画，按字数自适应停留时长并支持高频连点情绪递进。 */
export function MicroButton({ feedback, voiceRole, persistKey, avoidFirst, teaseFeedback, frenzyFeedback, sound = 'gadgetScope', hideFlare = false, children, className = '', onClick, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { feedback: string | readonly string[]; voiceRole?: string; persistKey?: string; avoidFirst?: readonly string[]; teaseFeedback?: readonly string[]; frenzyFeedback?: readonly string[]; sound?: false | 'gadgetScope' | 'cardPick' | 'uiClick' | 'upgrade'; hideFlare?: boolean }) {
  const [pulse, setPulse] = useState(0), [showFlare, setShowFlare] = useState(false), [message, setMessage] = useState(''), [durationMs, setDurationMs] = useState(3200);
  const button = useRef<HTMLButtonElement>(null);
  const tracker = useRef(createTapTracker());
  const tapped = useRef(false);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flareTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { clearTimeout(hintTimer.current); clearTimeout(flareTimer.current); }, []);
  useEffect(() => {
    if (!message) return;
    // 连续查看不同装置时，旧提示先退场，避免多条线索互相遮挡。
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !button.current?.contains(event.target)) setMessage('');
    };
    // 房间工具栏不会跟随场景滚动，开始阅读正文时一并收起装置反馈。
    const room = button.current?.closest('.room-screen');
    const closeHint = () => setMessage('');
    room?.addEventListener('scroll', closeHint, { once: true });
    document.addEventListener('click', dismiss, true);
    return () => {
      document.removeEventListener('click', dismiss, true);
      room?.removeEventListener('scroll', closeHint);
    };
  }, [message]);
  const hint = message && anchoredHint(
    button.current,
    <span key={pulse} className="micro-hint" style={{ '--hint-duration': `${durationMs}ms` } as CSSProperties} role="status">{message}</span>,
    className.includes('home-energy-core'),
  );
  return <button ref={button} {...props} data-hint-open={message ? true : undefined} className={`micro-device ${className}`} onClick={event => {
    setPulse(value => value + 1);
    if (!hideFlare) {
      setShowFlare(true);
      clearTimeout(flareTimer.current);
      flareTimer.current = setTimeout(() => setShowFlare(false), 720);
    }
    const isFirstTap = !tapped.current;
    tapped.current = true;
    const text = typeof feedback === 'string'
      ? feedback
      : (feedback.length ? pickMicroQuip(feedback, tracker.current, performance.now(), { tease: teaseFeedback, frenzy: frenzyFeedback }, { persistKey, avoidFirst: isFirstTap ? avoidFirst : undefined }).text : '');
    if (text) {
      clearTimeout(hintTimer.current);
      const show = (duration?: number) => {
        const ms = readableMessageMs(text, duration);
        setMessage(text);
        setDurationMs(ms);
        hintTimer.current = setTimeout(() => setMessage(''), ms);
      };
      if (voiceRole) sharedSound.playVoiceText(voiceRole, text, 'tap', show);
      else show();
    }
    if (sound) sharedSound.play(sound);
    sharedSound.haptic('light');
    onClick?.(event);
  }}>{children}{!hideFlare && showFlare && <span key={pulse} className="micro-flare" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <i key={i} style={{ '--spark-angle': `${i * 60}deg` } as CSSProperties}/>)}</span>}{hint}</button>;
}
