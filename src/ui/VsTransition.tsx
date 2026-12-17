import type { KeyboardEvent } from 'react';
import { ENCOUNTERS_BY_ID, type HeroClassId } from '../engine';
import type { ThemePack } from '../themes/types';

export type VsTier = 'normal' | 'elite' | 'boss';

export function resolveVsTier(encounterId: string): VsTier {
  const def = ENCOUNTERS_BY_ID[encounterId];
  if (def?.tier) return def.tier;
  if (def?.hasPhaseTwo || (def?.stage ?? 0) >= 8) return 'boss';
  if (def?.isElite) return 'elite';
  return 'normal';
}

export function vsDurationMs(tier: VsTier): number {
  return tier === 'boss' ? 3100 : tier === 'elite' ? 2350 : 1650;
}

/** 战场资源就绪后至少保留的可读展示时长，避免加载耗时吃掉入场演出导致直接切进换牌。 */
export function vsMinVisibleAfterReadyMs(tier: VsTier): number {
  return tier === 'boss' ? 2400 : tier === 'elite' ? 1800 : 1200;
}

const TIER_EYEBROW: Record<VsTier, string> = {
  normal: 'ENCOUNTER ENGAGED · 常规遭遇',
  elite: 'ELITE STRESS TEST · 精英压测',
  boss: 'FINAL SHOWDOWN · 终局首领战',
};

export function VsTransition({
  theme,
  classId = 'concurrency',
  encounterId,
  ready,
  tierOverride,
  onSkip,
}: {
  theme: ThemePack;
  classId?: HeroClassId;
  encounterId: string;
  ready: boolean;
  tierOverride?: VsTier;
  onSkip: () => void;
}) {
  const hero = theme.heroClasses[classId];
  const enemy = theme.encounters[encounterId];
  const tier = tierOverride ?? resolveVsTier(encounterId);
  const heroArt = hero.bodyArtPath ?? hero.avatarPath;
  const enemyArt = enemy.bodyArtPath ?? enemy.avatarPath;
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
      e.preventDefault();
      onSkip();
    }
  };

  if (tier === 'normal') {
    return (
      <div
        role="button"
        tabIndex={0}
        className="vs-transition vs-tier-normal"
        onClick={onSkip}
        onKeyDown={handleKeyDown}
        aria-label="跳过常规遭遇转场"
      >
        <div className="vs-normal-ribbon">
          <div className="vs-normal-copy">
            <span className="vs-tier-tag">{TIER_EYEBROW.normal}</span>
            <h2>{enemy.name}</h2>
            <p>{enemy.stageLabel} · {enemy.introQuote}</p>
          </div>
          <div className="vs-normal-art">
            <img src={enemyArt} alt="" />
          </div>
        </div>
        <small className="vs-skip-hint">{ready ? '轻点即刻接战' : '正在接入战场'}</small>
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      className={`vs-transition vs-tier-${tier}`}
      onClick={onSkip}
      onKeyDown={handleKeyDown}
      aria-label="跳过对决转场"
    >
      {/* 干净无缝的全屏对决光刃分割线，不使用会产生方框叠加阴影的伪元素 */}
      <svg className="vs-slash-svg" viewBox="0 0 1200 800" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="vsSlashGrad" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(85,223,255,0)" />
            <stop offset="32%" stopColor="rgba(255,214,132,0.55)" />
            <stop offset="50%" stopColor="#fff8e8" />
            <stop offset="68%" stopColor={tier === 'boss' ? 'rgba(255,77,109,0.72)' : 'rgba(197,123,255,0.68)'} />
            <stop offset="100%" stopColor="rgba(255,77,109,0)" />
          </linearGradient>
        </defs>
        <line x1="280" y1="820" x2="920" y2="-20" stroke="url(#vsSlashGrad)" strokeWidth={tier === 'boss' ? 5 : 3} />
      </svg>

      <span className="vs-tier-banner">{TIER_EYEBROW[tier]}</span>

      <div className="vs-duel-stage">
        <div className="vs-fighter vs-fighter-player">
          <div className="vs-cutout-wrap">
            <img src={heroArt} alt="" />
          </div>
          <div className="vs-nameplate">
            <small>{hero.title}</small>
            <h2>{hero.name}</h2>
          </div>
        </div>

        <div className="vs-clash-core" aria-hidden="true">
          <i className="vs-clash-slash" />
          <strong>VS</strong>
        </div>

        <div className="vs-fighter vs-fighter-enemy enemy">
          <div className="vs-cutout-wrap">
            <img src={enemyArt} alt="" />
          </div>
          <div className="vs-nameplate">
            <small>{enemy.stageLabel}{tier === 'elite' ? ` · ${enemy.heroPowerName}` : ''}</small>
            <h2>{enemy.name}</h2>
            {tier === 'boss' && <p className="vs-boss-quote">「{enemy.introQuote}」</p>}
          </div>
        </div>
      </div>

      <small className="vs-skip-hint">{ready ? '点击任意处即刻对决' : '正在预热战场资源'}</small>
    </div>
  );
}
