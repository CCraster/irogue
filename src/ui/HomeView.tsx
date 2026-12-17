import { useEffect, useRef, useState } from 'react';
import { MicroButton } from './MicroButton';
import { FullscreenButton } from './FullscreenButton';
import type { RunState } from '../engine';
import type { ThemePack } from '../themes/types';
import type { LearningProgress } from '../themes/learningStore';
import { GALLERY_IDS } from '../themes/collectionStore';
import { summary } from './state';
import { Scene, hideFailedDecoration } from './Scene';
import { GalleryCardsIcon, NewRunIcon, BattleSwordsIcon, CodexIcon, CompassIcon, SettingsIcon, VolumeOnIcon, VolumeOffIcon, BugIcon, PuzzleTargetIcon } from './Icons';
import { sharedSound } from '../renderer/Sound';

export const KNIGHT_QUIPS = [
  '并发已就绪，跟我下深渊！',
  '这把光剑专斩线上 P0 故障。',
  '全息牌库已预热，随时出击！',
  '零泄漏，护盾满格，出发！',
  '别光戳头盔，算力炉已经满转啦。',
  '周五晚上也敢发布？那我陪你守机房。',
  '牌库洗得很匀，起手保底已校准。',
  '护目镜里全是绿色健康指标，状态极佳。',
  '每张卡背后都是一段真实踩坑史。',
  '深渊第十层的洪峰在等我们，走吧！',
] as const;

type KnightLight = 'visor' | 'shoulder' | 'sword';

/** 独立于点击反馈。切换画质、减弱动态效果或离开首页时及时撤销计时。 */
function KnightIdle({ enabled }: { enabled: boolean }) {
  const [light, setLight] = useState<KnightLight | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const desktop = window.matchMedia('(min-width: 769px) and (min-height: 521px) and (orientation: landscape)');
    let timer: number;
    const schedule = (initial = false) => {
      timer = window.setTimeout(() => {
        const choices: KnightLight[] = desktop.matches ? ['visor', 'shoulder', 'sword'] : ['visor', 'shoulder'];
        setLight(choices[Math.floor(Math.random() * choices.length)]);
        schedule(false);
      }, initial ? 2200 + Math.random() * 1000 : 4000 + Math.random() * 1500);
    };
    const sync = () => {
      window.clearTimeout(timer);
      setLight(null);
      if (!reduced.matches && !document.hidden) schedule(true);
    };
    sync();
    reduced.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearTimeout(timer);
      reduced.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [enabled]);
  return enabled && light && <i className={`knight-idle ${light}`} onAnimationEnd={() => setLight(null)}/>;
}

export function HomeView({ theme, inert = false, savedRun, progress, muted, quality, debugEnabled = false, onMute, onStart, onContinue, onCodex, onGuide, onPuzzles, onGallery, collected = 0, onSettings, onFullscreen, onToggleDebug }: { theme: ThemePack; inert?: boolean; savedRun: RunState | null; progress: LearningProgress; muted: boolean; quality: 'high' | 'eco'; debugEnabled?: boolean; onMute: () => void; onStart: () => void; onContinue: () => void; onCodex: () => void; onGuide?: () => void; onPuzzles?: () => void; onGallery?: () => void; collected?: number; onSettings: () => void; onFullscreen: () => void; onToggleDebug?: (next: boolean) => void }) {
  const layers = savedRun ? Math.max(...savedRun.map.nodes.map(n => n.layer)) : 10;
  const stats = summary(theme, progress);
  const resume = savedRun && savedRun.status !== 'victory' && savedRun.status !== 'defeat';
  const resumePrefix = savedRun?.status === 'reward' ? '待领战利品 · ' : savedRun?.status === 'camp' ? '营地整备中 · ' : savedRun?.status === 'event' ? '待决策事件 · ' : savedRun?.status === 'in_battle' ? '战斗进行中 · ' : '';
  const [knightSurge, setKnightSurge] = useState(0);
  const [logoShine, setLogoShine] = useState(0);
  const [logoNotice, setLogoNotice] = useState('');
  const [logoNoticeKey, setLogoNoticeKey] = useState(0);
  const knightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const logoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const logoNoticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const logoTapRef = useRef({ count: 0, lastAt: 0 });
  useEffect(() => () => { clearTimeout(knightTimer.current); clearTimeout(logoTimer.current); clearTimeout(logoNoticeTimer.current); }, []);
  const showLogoNotice = (text: string, duration = 2600) => {
    setLogoNotice(text);
    setLogoNoticeKey(v => v + 1);
    clearTimeout(logoNoticeTimer.current);
    logoNoticeTimer.current = setTimeout(() => setLogoNotice(''), duration);
  };
  useEffect(() => {
    if (inert) return;
    return () => sharedSound.stopVoice();
  }, [inert]);
  const triggerKnight = () => {
    setKnightSurge(v => v + 1);
    clearTimeout(knightTimer.current);
    knightTimer.current = setTimeout(() => setKnightSurge(0), 920);
  };
  const triggerLogo = () => {
    sharedSound.play('cardPick');
    setLogoShine(v => v + 1);
    clearTimeout(logoTimer.current);
    logoTimer.current = setTimeout(() => setLogoShine(0), 720);
    if (!onToggleDebug) return;
    // 3.5 秒窗口内连续点击 Logo 7 次触发隐藏调试模式开关，第 5/6 次给出简洁倒数提示。
    const now = performance.now();
    const state = logoTapRef.current;
    if (now - state.lastAt > 3500) state.count = 0;
    state.count += 1;
    state.lastAt = now;
    if (state.count === 5 || state.count === 6) {
      const left = 7 - state.count;
      showLogoNotice(`再点 ${left} 次${debugEnabled ? '关闭' : '开启'}调试模式`, 2200);
    } else if (state.count >= 7) {
      state.count = 0;
      const next = !debugEnabled;
      onToggleDebug(next);
      sharedSound.play(next ? 'upgrade' : 'toggle');
      sharedSound.haptic('heavy');
      showLogoNotice(next ? '已开启调试模式' : '已关闭调试模式', 2800);
    }
  };
  return <main className="home" data-battle-saved={savedRun?.status === 'in_battle' || undefined} inert={inert} aria-hidden={inert || undefined} onPointerMove={e => { if (e.pointerType === 'mouse' && quality === 'high') { e.currentTarget.style.setProperty('--px', `${(e.clientX / window.innerWidth - .5) * 10}px`); e.currentTarget.style.setProperty('--py', `${(e.clientY / window.innerHeight - .5) * 7}px`); } }}>
    <Scene image={theme.scenes.homeBg} quality={quality}/>
    <div className="home-knight-backdrop">
      <div className="home-knight-stage">
        <div className="home-knight-motion">
          {theme.scenes.homeKnight && <img className="home-knight-img" src={theme.scenes.homeKnight} alt="" decoding="async" onError={hideFailedDecoration}/>}
          <div className="home-lights" aria-hidden="true">
            <i className="sword-aura"/><i className="hologram-aura"/>
            <KnightIdle enabled={quality === 'high' && !inert}/>
            {knightSurge > 0 && <span key={knightSurge} className="knight-pulse-layer"><i className="pulse-hologram"/><i className="pulse-shoulder"/><i className="pulse-sword"/></span>}
          </div>
        </div>
        {/* 点击区固定在舞台，气泡独立跟随立绘呼吸，避免鼠标视差影响定位。 */}
        <MicroButton className="home-energy-core micro-frameless" aria-label="轻触地鼠骑士互动" hideFlare sound="cardPick" feedback={KNIGHT_QUIPS} voiceRole="knight" persistKey="home-knight" avoidFirst={['别光戳头盔，算力炉已经满转啦。']} onClick={triggerKnight}/>
      </div>
    </div>
    <header className="home-header">
      <div className="home-brand-slot">
        <button type="button" className={`wordmark wordmark-interactive micro-frameless ${logoShine > 0 ? 'wordmark-shine' : ''}`} aria-label="iRogue 徽章" onClick={triggerLogo}>
          <span className="brand-emblem-wrap" aria-hidden="true"><img className="brand-emblem-img" src="/icon-192.png" alt="" width={60} height={60} decoding="async" onError={hideFailedDecoration}/></span>
          <span className="wordmark-title"><b key={logoShine > 0 ? `shine-${logoShine}` : 'idle'} className={logoShine > 0 ? 'wordmark-text-shine' : ''}>IROGUE</b><small>TACTICAL / ROGUELIKE</small></span>
        </button>
      </div>
      <nav><button aria-label="系统设置" onClick={onSettings}><SettingsIcon/></button><FullscreenButton onClick={onFullscreen}/><button aria-label={muted ? '开启声音' : '静音'} onClick={onMute}>{muted ? <VolumeOffIcon/> : <VolumeOnIcon/>}</button></nav>
    </header>
    {logoNotice && <div key={logoNoticeKey} className="logo-secret-toast" role="status"><BugIcon size={15}/><span>{logoNotice}</span></div>}
    <section className="home-copy"><span className="eyebrow">THE CORE DESCENT</span><h1>{theme.name.split('：').map((part, i) => <span key={part}>{part}{i < theme.name.split('：').length - 1 && '：'}</span>)}</h1><h2>{theme.subtitle}</h2><div className="home-actions">{resume ? <><button className="primary launch" onClick={onContinue}><BattleSwordsIcon/>继续征程 <small>{resumePrefix}第 {savedRun.status === 'map' && savedRun.currentNodeId ? Math.min(layers, savedRun.stage + 1) : savedRun.stage}/{layers} 层 · {savedRun.playerHp}/{savedRun.playerMaxHp}</small></button><button onClick={onStart}><NewRunIcon/>开启新征程</button></> : <button className="primary launch" onClick={onStart}><BattleSwordsIcon/>踏入机房 · 开启征程</button>}<div className="secondary-actions with-puzzles">
        {onPuzzles && <button className="puzzle-entry" onClick={onPuzzles}><PuzzleTargetIcon/>排障残局<small>单回合挑战</small></button>}
        {onGallery && <button className="gallery-entry" onClick={onGallery}><GalleryCardsIcon/>全卡与首领图鉴<small>已收集 {collected} / {GALLERY_IDS.cards.length}</small></button>}
        <button className="codex-entry" onClick={onCodex}><CodexIcon/>后端架构图鉴<small>已掌握 {stats.mastered} / {stats.total}</small></button>
        {onGuide && <button className="guide-entry" onClick={onGuide}><CompassIcon/>玩法图解<small>手势与状态</small></button>}
      </div></div></section>
  </main>;
}
