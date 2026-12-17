import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import type { BattleState, EncounterDef } from '../engine';
import type { ThemePack } from '../themes/types';
import { sharedSound } from '../renderer/Sound';

export type BossPhaseTwoStyle = NonNullable<EncounterDef['phaseTwoStyle']>;

export interface BossCutsceneRequest {
  encounterId: string;
  phaseTwoStyle: BossPhaseTwoStyle;
  adaptiveMode?: BattleState['enemyAdaptiveMode'];
}

const STYLE_META: Record<BossPhaseTwoStyle, { badge: string; fallbackTitle: string; effectHint: string; alertTicker?: string }> = {
  deadlock_chains: {
    badge: 'PHASE II · 极寒死锁封锁',
    fallbackTitle: '碎冰锁链',
    effectHint: '立即冻结最高攻友方节点并获得 3 点护甲 · 每回合持续冻结施压',
  },
  partition_split: {
    badge: 'PHASE II · 空间分裂双主',
    fallbackTitle: '双魂裂变',
    effectHint: '立即复制敌方最强节点并强化全场 · 双核仲裁全面激活',
    alertTicker: 'PARTITION A · PRIMARY EPOCH #1  /  SPLIT-BRAIN QUORUM CONFLICT  /  PARTITION B · SHADOW LEADER #2',
  },
  spike_flood: {
    badge: 'PHASE II · 零点容量过载',
    fallbackTitle: '洪峰加倍',
    effectHint: '立即召唤 3/2 突袭脉冲包并直伤英雄 · 每回合洪峰脉冲加倍',
    alertTicker: 'P0 CAPACITY BREACH · 10X TRAFFIC SURGE · OVERLOAD ACTIVE · P0 CAPACITY BREACH · 10X TRAFFIC SURGE',
  },
  abyss_adaptive: {
    badge: 'PHASE II · 深渊时间冻结裁决',
    fallbackTitle: '自适应反制',
    effectHint: '冻结战局扫描构筑，动态锁定己方核心战术并切换针对性反制姿态',
    alertTicker: 'ABYSSAL ARBITER · CHRONO-LOCK ENGAGED · ADAPTIVE COUNTERMATRIX ONLINE · ABYSSAL ARBITER',
  },
};

const ADAPTIVE_STANCE_LABELS: Record<NonNullable<BattleState['enemyAdaptiveMode']>, { tag: string; desc: string }> = {
  anti_swarm: {
    tag: '反制姿态 · 铺场清扫',
    desc: '侦测到高频铺场：敌方释放全体清场冲击并持续展开嘲讽防线',
  },
  anti_armor: {
    tag: '反制姿态 · 破盾重压',
    desc: '侦测到高防堆甲：击碎主力护盾并对英雄施加穿透直伤',
  },
  anti_spell: {
    tag: '反制姿态 · 锁频冻结',
    desc: '侦测到指令控制：冻结己方主力节点并构筑高额护甲壁垒',
  },
};

const ICE_SHARDS = [
  { x: '12%', y: '18%', r: '-32deg', d: '0.16s' },
  { x: '84%', y: '16%', r: '28deg', d: '0.20s' },
  { x: '22%', y: '76%', r: '44deg', d: '0.24s' },
  { x: '78%', y: '78%', r: '-40deg', d: '0.18s' },
  { x: '50%', y: '10%', r: '12deg', d: '0.28s' },
  { x: '8%', y: '52%', r: '-65deg', d: '0.22s' },
  { x: '90%', y: '50%', r: '62deg', d: '0.26s' },
  { x: '36%', y: '86%', r: '-18deg', d: '0.30s' },
];

const SURGE_RAYS = Array.from({ length: 12 }, (_, i) => i * 30);

const ABYSS_RAYS = Array.from({ length: 16 }, (_, i) => i * 22.5);

const SPLIT_SHARDS = [
  { x: '16%', y: '22%', r: '-26deg', d: '0.16s', side: 'left' },
  { x: '34%', y: '78%', r: '34deg', d: '0.22s', side: 'left' },
  { x: '10%', y: '56%', r: '-54deg', d: '0.26s', side: 'left' },
  { x: '42%', y: '18%', r: '18deg', d: '0.20s', side: 'left' },
  { x: '84%', y: '24%', r: '28deg', d: '0.16s', side: 'right' },
  { x: '68%', y: '80%', r: '-32deg', d: '0.22s', side: 'right' },
  { x: '90%', y: '58%', r: '52deg', d: '0.26s', side: 'right' },
  { x: '58%', y: '16%', r: '-18deg', d: '0.20s', side: 'right' },
] as const;

const ABYSS_SHARDS = [
  { x: '8%', y: '22%', r: '-28deg', d: '0.16s' },
  { x: '91%', y: '20%', r: '32deg', d: '0.18s' },
  { x: '15%', y: '78%', r: '48deg', d: '0.24s' },
  { x: '86%', y: '80%', r: '-42deg', d: '0.22s' },
  { x: '28%', y: '14%', r: '-14deg', d: '0.26s' },
  { x: '72%', y: '14%', r: '18deg', d: '0.28s' },
  { x: '42%', y: '86%', r: '12deg', d: '0.30s' },
  { x: '60%', y: '86%', r: '-16deg', d: '0.32s' },
];

/**
 * 四大终局 Boss 专属二阶段全身过场演出：
 * - 每位 Boss 拥有独立 SVG 特效舞台、物理进场动作、屏幕震动/时间冻结演出及专属音效序列；
 * - 根节点使用 div[role=button]，彻底隔离全局 button:hover 变色与边框伪元素污染；
 * - 不受 1.5× 战斗倍速缩水（高画质 2.4s，省电/减弱动效 0.95s），点击或按回车/空格立即跳过。
 */
export function BossCutscene({
  theme,
  request,
  quality = 'high',
  onSpeech,
  onComplete,
}: {
  theme: ThemePack;
  request: BossCutsceneRequest;
  quality?: 'high' | 'eco';
  /** 短过场结束后，由战场继续显示仍在播放的台词。 */
  onSpeech?: (text: string, durationMs?: number) => void;
  onComplete: (reason: 'elapsed' | 'skipped') => void;
}) {
  type EndReason = 'elapsed' | 'skipped';
  const endReason = useRef<EndReason | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const finish = (reason: EndReason) => {
    if (endReason.current) return;
    endReason.current = reason;
    onComplete(reason);
  };

  useEffect(() => {
    endReason.current = null;
    stage.current?.focus({ preventScroll: true });
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const ms = quality === 'eco' || reduced ? 950 : request.phaseTwoStyle === 'abyss_adaptive' ? 2800 : 2500;
    // 短过场也播放关键台词。自然结束后尾音延续到战场，主动跳过则立即淡出。
    if (onSpeech) sharedSound.playVoiceText(request.encounterId, quote, 'phase', duration => {
      if (endReason.current !== 'skipped') onSpeech(quote, duration);
    });
    else sharedSound.playCue(request.encounterId, 'phase2', 'phase');
    const sfxTimers: ReturnType<typeof setTimeout>[] = [];
    const cue = (delayMs: number, fn: () => void) => {
      if (delayMs <= 0) fn();
      else sfxTimers.push(setTimeout(fn, delayMs));
    };

    // 按 Boss 身份编排差异化音效与震动节奏
    if (request.phaseTwoStyle === 'deadlock_chains') {
      cue(0, () => { sharedSound.play('freeze'); sharedSound.haptic('light'); });
      cue(220, () => { sharedSound.play('shatter'); sharedSound.haptic('heavy'); });
      cue(440, () => sharedSound.play('playHeavy'));
    } else if (request.phaseTwoStyle === 'partition_split') {
      cue(0, () => { sharedSound.play('shieldBreak'); sharedSound.haptic('heavy'); });
      cue(240, () => sharedSound.play('playHeavy'));
      cue(460, () => sharedSound.play('slash'));
    } else if (request.phaseTwoStyle === 'spike_flood') {
      cue(0, () => { sharedSound.play('playHeavy'); sharedSound.haptic('heavy'); });
      cue(230, () => { sharedSound.play('heroHit', { damage: 6 }); sharedSound.haptic('heavy'); });
      cue(470, () => sharedSound.play('playHeavy'));
    } else {
      // 深渊核心：时间冻结骤降 -> 构筑扫描锁频 -> 维度震荡 -> 裁决重压
      cue(0, () => { sharedSound.play('freeze'); sharedSound.haptic('light'); });
      cue(160, () => { sharedSound.play('targetLock'); });
      cue(340, () => { sharedSound.play('playSpell'); sharedSound.haptic('light'); });
      cue(500, () => { sharedSound.play('shatter'); sharedSound.play('playHeavy'); sharedSound.haptic('heavy'); });
    }

    const id = setTimeout(() => finish('elapsed'), ms);
    return () => {
      // 重击后才起声。演出自然结束时让尾音在战场上播完，跳过或中途卸载才停音。
      if (endReason.current !== 'elapsed') sharedSound.stopCue('phase');
      clearTimeout(id);
      for (const t of sfxTimers) clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.encounterId, request.phaseTwoStyle, request.adaptiveMode, quality]);

  const encounter = theme.encounters[request.encounterId];
  const meta = STYLE_META[request.phaseTwoStyle];
  const stance = request.phaseTwoStyle === 'abyss_adaptive' && request.adaptiveMode
    ? ADAPTIVE_STANCE_LABELS[request.adaptiveMode]
    : undefined;
  const art = encounter?.bodyArtPath ?? encounter?.avatarPath;
  const title = encounter?.phaseTwoTitle ?? meta.fallbackTitle;
  const quote = encounter?.phaseTwoQuote ?? encounter?.skillQuote ?? '过载解除，全面接管！';

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish('skipped');
    }
  };

  return (
    <div
      ref={stage}
      role="button"
      tabIndex={0}
      className={`boss-cutscene style-${request.phaseTwoStyle}`}
      aria-live="assertive"
      aria-label={`${encounter?.name ?? '终局首领'}进入第二阶段：${title}，轻点跳过`}
      onClick={() => finish('skipped')}
      onKeyDown={handleKeyDown}
    >
      {/* 1. 专属全屏环境特效层（每名 Boss 拥有独立几何与演出脚本） */}
      <div className="cutscene-fx-layer" aria-hidden="true">
        {request.phaseTwoStyle === 'deadlock_chains' && (
          <>
            <div className="cut-frost-vignette" />
            <svg className="cut-chains-svg" viewBox="0 0 1200 800" preserveAspectRatio="none">
              <g className="cut-chain-beam chain-1">
                <line x1="-60" y1="-40" x2="1260" y2="840" stroke="#7ceeff" strokeWidth="14" strokeDasharray="34 18" />
                <line x1="-60" y1="-40" x2="1260" y2="840" stroke="#e9ffff" strokeWidth="3.5" />
              </g>
              <g className="cut-chain-beam chain-2">
                <line x1="1260" y1="-40" x2="-60" y2="840" stroke="#7ceeff" strokeWidth="14" strokeDasharray="34 18" />
                <line x1="1260" y1="-40" x2="-60" y2="840" stroke="#e9ffff" strokeWidth="3.5" />
              </g>
              <g className="cut-chain-beam chain-3">
                <line x1="-60" y1="220" x2="1260" y2="620" stroke="#53c9ff" strokeWidth="8" strokeDasharray="24 14" opacity="0.72" />
              </g>
              <g className="cut-chain-beam chain-4">
                <line x1="1260" y1="220" x2="-60" y2="620" stroke="#53c9ff" strokeWidth="8" strokeDasharray="24 14" opacity="0.72" />
              </g>
              <polygon className="cut-ice-seal" points="600,260 720,330 720,470 600,540 480,470 480,330" fill="rgba(124,238,255,0.12)" stroke="#aef7ff" strokeWidth="3.5" />
            </svg>
            {ICE_SHARDS.map((s, idx) => (
              <i key={idx} className="cut-ice-shard" style={{ left: s.x, top: s.y, '--shard-rot': s.r, animationDelay: s.d } as CSSProperties} />
            ))}
          </>
        )}

        {request.phaseTwoStyle === 'partition_split' && (
          <>
            <div className="cut-split-half cut-split-left" />
            <div className="cut-split-half cut-split-right" />
            <div className="cut-split-circuit circuit-left" />
            <div className="cut-split-circuit circuit-right" />
            <div className="cut-split-bar cut-split-bar-top"><span>{meta.alertTicker}</span></div>
            <div className="cut-split-bar cut-split-bar-bottom"><span>{meta.alertTicker}</span></div>
            <div className="cut-split-ring ring-violet" />
            <div className="cut-split-ring ring-gold" />
            <div className="cut-split-clash-core" />
            <svg className="cut-rift-svg" viewBox="0 0 1200 800" preserveAspectRatio="none">
              <g className="cut-rift-sigils" opacity="0.46">
                <circle cx="240" cy="400" r="170" fill="none" stroke="#c57bff" strokeWidth="2" strokeDasharray="20 12" />
                <polygon points="240,260 362,330 362,470 240,540 118,470 118,330" fill="none" stroke="#a66dff" strokeWidth="1.6" />
                <circle cx="960" cy="400" r="170" fill="none" stroke="#f4c56a" strokeWidth="2" strokeDasharray="20 12" />
                <polygon points="960,260 1082,330 1082,470 960,540 838,470 838,330" fill="none" stroke="#e8b254" strokeWidth="1.6" />
              </g>
              <g className="cut-rift-branches">
                <polyline points="612,130 515,175 452,148" fill="none" stroke="#d68cff" strokeWidth="3.5" opacity="0.82" />
                <polyline points="644,240 745,205 812,245" fill="none" stroke="#ffd166" strokeWidth="3.5" opacity="0.82" />
                <polyline points="578,390 462,425 398,386" fill="none" stroke="#d68cff" strokeWidth="4" opacity="0.88" />
                <polyline points="622,520 738,492 806,544" fill="none" stroke="#ffd166" strokeWidth="4" opacity="0.88" />
                <polyline points="554,670 466,705 424,678" fill="none" stroke="#d68cff" strokeWidth="3" opacity="0.72" />
                <polyline points="590,740 688,712 732,748" fill="none" stroke="#ffd166" strokeWidth="3" opacity="0.72" />
              </g>
              <polyline
                className="cut-rift-crack-glow"
                points="660,-20 612,130 644,240 578,390 622,520 554,670 590,820"
                fill="none"
                stroke="#d68cff"
                strokeWidth="22"
                opacity="0.54"
              />
              <polyline
                className="cut-rift-crack-gold"
                points="668,-20 620,130 652,240 586,390 630,520 562,670 598,820"
                fill="none"
                stroke="#ffd166"
                strokeWidth="9"
                opacity="0.76"
              />
              <polyline
                className="cut-rift-crack"
                points="660,-20 612,130 644,240 578,390 622,520 554,670 590,820"
                fill="none"
                stroke="#ffffff"
                strokeWidth="5"
              />
            </svg>
            {SPLIT_SHARDS.map((s, idx) => (
              <i
                key={idx}
                className={`cut-split-shard shard-${s.side}`}
                style={{ left: s.x, top: s.y, '--shard-rot': s.r, animationDelay: s.d } as CSSProperties}
              />
            ))}
          </>
        )}

        {request.phaseTwoStyle === 'spike_flood' && (
          <>
            <div className="cut-overload-strobe" />
            <div className="cut-hazard-bar cut-hazard-top"><span>{meta.alertTicker}</span></div>
            <div className="cut-hazard-bar cut-hazard-bottom"><span>{meta.alertTicker}</span></div>
            <div className="cut-blast-ring ring-1" />
            <div className="cut-blast-ring ring-2" />
            <div className="cut-blast-ring ring-3" />
            <div className="cut-surge-burst">
              {SURGE_RAYS.map(deg => (
                <i key={deg} style={{ '--ray-deg': `${deg}deg` } as CSSProperties} />
              ))}
            </div>
          </>
        )}

        {request.phaseTwoStyle === 'abyss_adaptive' && (
          <>
            <div className="cut-time-freeze-veil" />
            <div className="cut-abyss-flash" />
            <div className="cut-abyss-scanline" />
            <div className="cut-abyss-bar cut-abyss-bar-top"><span>{meta.alertTicker}</span></div>
            <div className="cut-abyss-bar cut-abyss-bar-bottom"><span>{meta.alertTicker}</span></div>
            <div className="cut-pillar pillar-1" />
            <div className="cut-pillar pillar-2" />
            <div className="cut-pillar pillar-3" />
            <div className="cut-pillar pillar-4" />
            <div className="cut-abyss-ring ring-1" />
            <div className="cut-abyss-ring ring-2" />
            <div className="cut-abyss-rays">
              {ABYSS_RAYS.map(deg => (
                <i key={deg} style={{ '--ray-deg': `${deg}deg` } as CSSProperties} />
              ))}
            </div>
            <svg className="cut-astrolabe-svg" viewBox="0 0 600 600">
              <g className="cut-astrolabe-outer">
                <circle cx="300" cy="300" r="264" fill="none" stroke="rgba(108,232,255,0.58)" strokeWidth="2.5" strokeDasharray="24 10" />
                <polygon points="300,26 537,163 537,437 300,574 63,437 63,163" fill="none" stroke="rgba(166,140,255,0.62)" strokeWidth="2.4" />
                <polygon points="300,574 537,437 537,163 300,26 63,163 63,437" fill="none" stroke="rgba(108,232,255,0.28)" strokeWidth="1.4" transform="rotate(30 300 300)" />
              </g>
              <g className="cut-astrolabe-inner">
                <circle cx="300" cy="300" r="184" fill="none" stroke="rgba(244,197,106,0.78)" strokeWidth="3" strokeDasharray="42 14" />
                <circle cx="300" cy="300" r="126" fill="rgba(108,232,255,0.08)" stroke="rgba(108,232,255,0.75)" strokeWidth="2" />
              </g>
            </svg>
            {ABYSS_SHARDS.map((s, idx) => (
              <i key={idx} className="cut-abyss-shard" style={{ left: s.x, top: s.y, '--shard-rot': s.r, animationDelay: s.d } as CSSProperties} />
            ))}
            <div className="cut-lock-brackets">
              <i className="br-tl" /><i className="br-tr" /><i className="br-bl" /><i className="br-br" />
              <span className="cut-lock-tag">TARGET LOCK ACQUIRED · 构筑解析完成</span>
            </div>
          </>
        )}
      </div>

      {/* 2. 主演舞台（按 Boss 风格附带独立震屏、双魂残影撞击、星界残影爆裂或俯冲重砸） */}
      <div className="cutscene-stage">
        <div className="cutscene-portrait">
          {request.phaseTwoStyle === 'partition_split' && art && (
            <>
              <img className="cut-twin-ghost ghost-left" src={art} alt="" aria-hidden="true" />
              <img className="cut-twin-ghost ghost-right" src={art} alt="" aria-hidden="true" />
            </>
          )}
          {request.phaseTwoStyle === 'abyss_adaptive' && art && (
            <>
              <img className="cut-abyss-echo echo-cyan" src={art} alt="" aria-hidden="true" />
              <img className="cut-abyss-echo echo-violet" src={art} alt="" aria-hidden="true" />
            </>
          )}
          {art && <img className="cut-boss-main" src={art} alt="" />}
        </div>
        <div className="cutscene-copy">
          <span className="cutscene-badge">{meta.badge}</span>
          <h2>{title}</h2>
          <p className="cutscene-boss-name">{encounter?.name}</p>
          <p className="cutscene-quote">「{quote}」</p>
          {stance ? (
            <div className="cutscene-stance">
              <b>{stance.tag}</b>
              <span>{stance.desc}</span>
            </div>
          ) : (
            <p className="cutscene-effect">{meta.effectHint}</p>
          )}
        </div>
      </div>

      <small className="cutscene-skip">点击任意处跳过过场</small>
    </div>
  );
}
