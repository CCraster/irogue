import { useEffect, useState } from 'react';
import type { ThemePack } from '../themes/types';
import { sharedSound } from '../renderer/Sound';

const signatureCards = [
  { id: 'spell_instant_rollback_2', threshold: 20 },
  { id: 'unit_tank_6_4_8', threshold: 52 },
  { id: 'spell_flamegraph_probe_2', threshold: 80 },
] as const;
export const BOOT_CARD_ARTS = signatureCards.map(({ id }) => `/assets/themes/backend-cyber/cards/${id}.webp`);
const announcements = ['唤醒架构师核心', '预热战略牌库', '校准战场能量导轨', '同步战役星图', '核心就绪'];
const tips = [
  '用 context 传递请求截止时间，让下游及时释放资源。',
  '为写请求分配幂等键，让重试复用同一次处理结果。',
  '给缓存过期时间加上随机抖动，分散回源压力。',
  '用 defer 在函数返回时释放已获取的互斥锁。',
];

export function bootAssets(theme: ThemePack): string[] {
  // 开场只等待实际展示的三张卡和首页。战斗选定后才知道需要哪些立绘和牌面。
  return [...BOOT_CARD_ARTS, theme.scenes.homeBg, ...(theme.scenes.homeKnight ? [theme.scenes.homeKnight] : [])];
}

/** 每个已解码、失败或超时的资源只结算一次；网络故障仍允许进入应用。 */
export function preloadBootAssets(theme: ThemePack, onProgress: (percent: number) => void): Promise<boolean> {
  if (typeof Image === 'undefined' || typeof document === 'undefined' || import.meta.env.MODE === 'test') {
    onProgress(100); return Promise.resolve(false);
  }
  const paths = bootAssets(theme);
  let completed = 0, successful = 0;
  const settled = () => onProgress(Math.round(++completed / (paths.length + 1) * 100));
  const images = paths.map(path => new Promise<void>(resolve => {
    const img = new Image();
    const finish = () => { clearTimeout(timeout); img.onload = null; img.onerror = null; resolve(); };
    const timeout = setTimeout(finish, 8000);
    img.onload = () => { void img.decode().then(() => { if (img.naturalWidth > 0) successful++; }, () => {}).then(finish); };
    img.onerror = finish;
    img.src = path;
  }).then(settled));
  const fonts = new Promise<void>(resolve => {
    const timeout = setTimeout(resolve, 8000);
    void Promise.resolve(document.fonts?.ready).then(() => { clearTimeout(timeout); resolve(); }, () => { clearTimeout(timeout); resolve(); });
  }).then(settled);
  return Promise.all([...images, fonts]).then(() => successful === paths.length);
}

/** 百分比随动画平滑推进；100% 同时代表资源已结算和最短展示时间已到。 */
export function advanceBootProgress(previous: number, loaded: number, elapsed: number, dt: number, minimum = 1000): number {
  const t = Math.min(1, elapsed / minimum), ceiling = Math.min(loaded, 100 * (1 - (1 - t) ** 3));
  const next = previous + Math.max(0, ceiling - previous) * (1 - Math.exp(-dt / (minimum * .07)));
  return loaded === 100 && elapsed >= minimum && next >= 99.5 ? 100 : next;
}

export function BootSplash({ theme, onComplete }: { theme: ThemePack; onComplete: () => void }) {
  const [progress, setProgress] = useState(0), [leaving, setLeaving] = useState(false);
  const [warm, setWarm] = useState(() => false);
  const [tip] = useState(() => tips[Math.floor(Math.random() * tips.length)]);
  useEffect(() => {
    if (leaving) return;
    const start = performance.now();
    let loaded = 0, displayed = 0, last = start, frame = 0;
    let minimum = 1000;
    void preloadBootAssets(theme, percent => { loaded = percent; }).then(success => {
      // 只有本地缓存命中且关键图和字体已就绪才加速，冷启动保留完整进度。
      if (success && performance.now() - start < 400 && bootAssets(theme).every(path => {
        const resource = performance.getEntriesByName(new URL(path, document.baseURI).href).at(-1) as PerformanceResourceTiming | undefined;
        // WebKit 在缓存命中时也会将 decodedBodySize 和 encodedBodySize 置零。
        return resource?.transferSize === 0;
      })) { minimum = 400; setWarm(true); }
    });
    const tick = (now: number) => {
      displayed = advanceBootProgress(displayed, loaded, now - start, now - last, minimum); last = now;
      setProgress(Math.floor(displayed));
      if (displayed === 100) setLeaving(true);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [theme, leaving]);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(onComplete, warm ? 180 : 440);
    return () => clearTimeout(timer);
  }, [leaving, onComplete, warm]);
  const stage = progress === 100 ? 4 : signatureCards.filter(card => progress >= card.threshold).length;
  return <div className={`boot-splash${leaving ? ' leaving' : ''}`} data-warm={warm}>
    <div className="launch-mark" aria-hidden="true">IROGUE</div>
    <div className="boot-grid" aria-hidden="true"/>
    <div className="boot-content">
      <span className="eyebrow">IROGUE / CORE INITIALIZATION</span>
      <div className="boot-fan" aria-hidden="true">
        {signatureCards.map(({ id, threshold }, index) => (
          <div key={id} className={`boot-card${progress >= threshold ? ' lit' : ''}`}>
            <img src={BOOT_CARD_ARTS[index]} alt=""/>
            <b>{theme.cards[id].name}</b>
          </div>
        ))}
      </div>
      <h1>机房深渊 · 核心启动</h1>
      <div className="boot-readout"><span>{announcements[stage]}</span><b>{progress}<small>%</small></b></div>
      <div className="boot-progress" role="progressbar" aria-label="首屏资源预热" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ transform: `scaleX(${progress / 100})` }}/>
      </div>
      <p className="boot-caption">{tip}</p>
    </div>
    <button className="boot-skip" disabled={leaving} onClick={() => {
      sharedSound.unlockSync(true);
      setLeaving(true);
    }}>跳过开场</button>
  </div>;
}
