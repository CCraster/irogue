import { formatCard, getHeroClassPresentation } from '../themes/formatCard';
import { useEffect, useState } from 'react';
import type { SafeInsets } from '../renderer/Layout';
import type { AnchoredCardPreview as HoverCardPreview } from '../renderer/BoardApp';
import type { ThemePack } from '../themes/types';
import { BOSS_VARIANTS_BY_ID, CURRENT_RULES_VERSION, ENCOUNTERS_BY_ID, getEffectiveCardDef, hasSystemLoad, type BossVariantId, type LoadoutId, type RulesVersion } from '../engine';
import type { EnemyIntent } from '../engine/ai';
import { GameCard } from './GameCard';
import { CardRulesText } from './CardRulesText';
import { BoltIcon, ChevronRightIcon } from './Icons';

/** 使用安全区探针的已解析像素，随方向、浏览器可视区域和 PWA 安全区变化重新读取。 */
function readViewport() {
  const visual = window.visualViewport;
  const probe = typeof document === 'undefined' ? null : document.querySelector('.safe-area-probe');
  const css = probe && window.getComputedStyle ? window.getComputedStyle(probe) : null;
  return { width: visual?.width ?? window.innerWidth, height: visual?.height ?? window.innerHeight,
    x: visual?.offsetLeft ?? 0, y: visual?.offsetTop ?? 0,
    top: parseFloat(css?.paddingTop ?? '') || 0, bottom: parseFloat(css?.paddingBottom ?? '') || 0,
    left: parseFloat(css?.paddingLeft ?? '') || 0, right: parseFloat(css?.paddingRight ?? '') || 0 };
}
export function HoverCardOverlay({ preview, theme, safeInsets, enemyIntent, rulesVersion = CURRENT_RULES_VERSION, loadoutId, bossVariantId, onInspect, onUseHeroPower, onArmTargetCard, onEnter, onLeave }: {
  preview: HoverCardPreview | null; theme: ThemePack; safeInsets?: SafeInsets; enemyIntent?: EnemyIntent; rulesVersion?: RulesVersion;
  loadoutId?: LoadoutId; bossVariantId?: BossVariantId;
  onInspect?: () => void; onClose?: () => void; onUseHeroPower?: () => void; onArmTargetCard?: (cardUid: string) => void; onEnter?: () => void; onLeave?: () => void;
}) {
  const [viewport, setViewport] = useState(readViewport);
  useEffect(() => {
    const sync = () => setViewport(readViewport());
    sync(); window.addEventListener('resize', sync); window.addEventListener('orientationchange', sync);
    window.visualViewport?.addEventListener('resize', sync); window.visualViewport?.addEventListener('scroll', sync);
    const probe = document.querySelector('.safe-area-probe');
    const observer = probe ? new ResizeObserver(sync) : undefined;
    if (probe) observer?.observe(probe, { box: 'border-box' });
    return () => { window.removeEventListener('resize', sync); window.removeEventListener('orientationchange', sync);
      window.visualViewport?.removeEventListener('resize', sync); window.visualViewport?.removeEventListener('scroll', sync); observer?.disconnect(); };
  }, []);
  if (!preview) return null;
  const compact = viewport.width > viewport.height && viewport.height <= 520;
  const mobile = viewport.width <= 700 || compact;
  const isBossSkill = preview.kind === 'boss_skill';
  const isPlayerSkill = preview.kind === 'player_skill';
  const isSkill = isBossSkill || isPlayerSkill;
  const hand = preview.source === 'hand';
  const safeTop = Math.max(viewport.top, safeInsets?.top ?? 0, preview.safeTop ?? 0);
  const safeBottom = Math.max(viewport.bottom, safeInsets?.bottom ?? 0, preview.safeBottom ?? 0);
  const leftEdge = viewport.x + Math.max(16, viewport.left, safeInsets?.left ?? 0);
  const rightEdge = viewport.x + viewport.width - Math.max(16, viewport.right, safeInsets?.right ?? 0);
  const topEdge = viewport.y + safeTop + 14, bottomEdge = viewport.y + viewport.height - safeBottom - 12;
  const showTargetCast = preview.kind === 'card' && hand && !!preview.canTargetCast && !!preview.cardUid && !preview.aiming;
  const mobileWidth = showTargetCast ? 236 : 210;
  const width = Math.min(isSkill ? (mobile ? 284 : 292) : (compact ? 340 : mobile ? mobileWidth : 248), rightEdge - leftEdge);
  const desiredLeft = hand ? preview.x - width / 2
    : isSkill ? (preview.x > viewport.x + viewport.width / 2 ? preview.x - preview.unitWidth / 2 - 14 - width : preview.x - width / 2)
      : preview.x > viewport.x + viewport.width / 2 ? preview.x - preview.unitWidth / 2 - 16 - width : preview.x + preview.unitWidth / 2 + 16;
  const left = Math.max(leftEdge, Math.min(rightEdge - width, desiredLeft));
  // 以可见安全区限制顶沿和内容高度，内部滚动保留完整规则及独立查看按钮。
  const preferredHeight = Math.min(isSkill ? 280 : compact ? bottomEdge - topEdge : 380, bottomEdge - topEdge);
  const desiredTop = isBossSkill ? Math.max(topEdge, preview.y + 18)
    : isPlayerSkill ? preview.y - preferredHeight - 24
      : compact ? topEdge : hand ? preview.y - preferredHeight - 12 : preview.y - 160;
  const top = Math.max(topEdge, Math.min(bottomEdge - preferredHeight, desiredTop));
  const style = { left, top, width, maxHeight: bottomEdge - top };

  if (isPlayerSkill) {
    const heroClass = getHeroClassPresentation(theme, preview.classId, rulesVersion, loadoutId) ?? getHeroClassPresentation(theme, 'concurrency', rulesVersion);
    const isOrb = preview.source === 'power';
    const statusText = preview.usable
      ? `${preview.cost} 算力 · 技能就绪`
      : `${preview.cost} 算力 · ${preview.reason ?? '当前不可用'}`;
    return <aside className={`hover-preview boss-skill-preview player-skill-preview ${compact ? 'compact-preview' : ''} ${preview.pinned ? 'pinned' : ''}`} style={style} onPointerEnter={onEnter} onPointerLeave={onLeave}>
      <div className="boss-skill-head">
        <img src={heroClass.avatarPath} alt={heroClass.name}/>
        <div>
          <strong>{heroClass.name}</strong>
          <small className={preview.usable ? 'skill-ready' : 'skill-locked'}>{statusText}</small>
        </div>
      </div>
      <div className="boss-skill-body">
        <div className="boss-skill-block player-skill-block">
          <span className="boss-skill-kicker">英雄技能 · {heroClass.heroPowerName}{hasSystemLoad({ rulesVersion }) ? ' · 负载 -3' : ''}</span>
          <p>{preview.cost < 2 ? heroClass.heroPowerDesc.replace(/^2\s*算力[:：]\s*/, `当前 ${preview.cost} 算力（首用减免）：`) : heroClass.heroPowerDesc}{hasSystemLoad({ rulesVersion }) && preview.classId === 'concurrency' && (!loadoutId || loadoutId === 'concurrency_default') ? ' 满场且负载 ≥ 6 时改为使最左侧友方 +1 攻击。' : ''}</p>
        </div>
        {hasSystemLoad({ rulesVersion }) && <div className="boss-skill-block">
          <span className="boss-skill-kicker">高负载特性 · {heroClass.loadTrait.name}</span>
          <p>{heroClass.loadTrait.shortDesc}</p>
        </div>}
        {heroClass.tagline && <div className="boss-skill-block">
          <span className="boss-skill-kicker">流派定位</span>
          <p>{heroClass.tagline}</p>
        </div>}
      </div>
      {isOrb ? <div className="preview-actions dual-actions">
        <button className="primary preview-cast" disabled={!preview.usable} title={preview.reason} onClick={onUseHeroPower}><BoltIcon size={13}/>施放 · {preview.cost} 算力</button>
        <button className="preview-inspect" onClick={onInspect}>查看原理<ChevronRightIcon size={12}/></button>
      </div> : <div className="preview-actions">
        <button className="primary preview-inspect" onClick={onInspect}><span className="button-shine" aria-hidden="true"/>查看档案与原理<ChevronRightIcon size={12}/></button>
      </div>}
    </aside>;
  }

  if (isBossSkill) {
    const encounter = theme.encounters[preview.encounterId] ?? Object.values(theme.encounters)[0];
    const encTier = ENCOUNTERS_BY_ID[preview.encounterId]?.tier;
    const skillLabel = encTier === 'boss' ? '首领技能' : encTier === 'elite' ? '精英技能' : '敌方技能';
    const cooldownText = preview.cooldownLeft > 0 ? `冷却 ${preview.cooldownLeft} 回合` : '下回合可施放';
    return <aside className={`hover-preview boss-skill-preview ${compact ? 'compact-preview' : ''} ${preview.pinned ? 'pinned' : ''}`} style={style} onPointerEnter={onEnter} onPointerLeave={onLeave}>
      <div className="boss-skill-head">
        <img src={encounter.avatarPath} alt={encounter.name}/>
        <div>
          <strong>{encounter.name}</strong>
          <small>{preview.phaseTwo ? '二阶段狂暴 · ' : ''}{cooldownText}</small>
        </div>
      </div>
      <div className="boss-skill-body">
        <div className="boss-skill-block">
          <span className="boss-skill-kicker">{skillLabel} · {encounter.heroPowerName}</span>
          <p>{encounter.heroPowerDesc}</p>
        </div>
        {bossVariantId && BOSS_VARIANTS_BY_ID[bossVariantId] && <div className="boss-skill-block">
          <span className="boss-skill-kicker">{BOSS_VARIANTS_BY_ID[bossVariantId].badge}</span>
          <p>{BOSS_VARIANTS_BY_ID[bossVariantId].detail}</p>
        </div>}
        {enemyIntent && <div className="boss-skill-block intent">
          <span className="boss-skill-kicker">{enemyIntent.kind === 'phase2' ? '当前预警' : '下回合威胁'} · {enemyIntent.label}</span>
          <p>{enemyIntent.detail}</p>
        </div>}
      </div>
      <div className="preview-actions">
        <button className="primary preview-inspect" onClick={onInspect}><span className="button-shine" aria-hidden="true"/>查看档案与原理<ChevronRightIcon size={12}/></button>
      </div>
    </aside>;
  }

  // 手机瞄准时让出双方节点区，竖屏避开出牌起点，横屏避开右侧技能栏。
  if (preview.aiming && mobile) {
    const dockWidth = 104;
    const dockLeft = compact || preview.x > viewport.x + viewport.width / 2 ? leftEdge : rightEdge - dockWidth;
    return <aside className="hover-preview aiming aim-dock" style={{ left: dockLeft, top: bottomEdge - 44, width: dockWidth }}>
      <button className="primary preview-inspect" onClick={onInspect}><span className="button-shine" aria-hidden="true"/>查看原理<ChevronRightIcon size={12}/></button>
    </aside>;
  }
  const card = formatCard(theme, preview.defId, preview.upgraded, rulesVersion, preview.labMod), def = getEffectiveCardDef(preview.defId, preview.upgraded, rulesVersion, preview.labMod);
  const aiming = !!preview.aiming;
  const fsmLabel = preview.unit?.fsmState === 'idle' ? '状态机：待机（6～9 负载进入就绪）'
    : preview.unit?.fsmState === 'ready' ? '状态机：就绪（满载自动降载 3）'
      : preview.unit?.fsmState === 'completed' ? '状态机：已完成' : '';
  return <aside className={`hover-preview ${hand ? 'from-hand' : 'from-unit'} ${compact ? 'compact-preview' : ''} ${preview.scrubbing ? 'scrubbing' : ''} ${preview.pinned ? 'pinned' : ''} ${aiming ? 'aiming' : ''}`} style={style} onPointerEnter={onEnter} onPointerLeave={onLeave}>
    <div className="preview-card-content">
      <GameCard theme={theme} defId={preview.defId} upgraded={preview.upgraded} labMod={preview.labMod} overdraftAmount={preview.overdraftAmount} cost={preview.cost} unit={preview.unit} rulesVersion={rulesVersion}/>
      {preview.overdraftAmount && preview.overdraftAmount > 0 && !aiming && <strong className="preview-phase preview-overdraft">将透支 {preview.overdraftAmount} 算力（下回合锁定 {preview.overdraftAmount} 算力，负载 +2）</strong>}
      {preview.phaseHint && !aiming && <strong className="preview-phase">{preview.phaseHint}</strong>}
      {fsmLabel && !aiming && <strong className="preview-phase">{fsmLabel}</strong>}
      <div className="hover-details"><CardRulesText theme={theme} rulesText={card.rulesText} keywords={def.keywords} compact showKeywordSummary/></div>
    </div>
    {showTargetCast ? <div className="preview-actions dual-actions">
      <button className="primary preview-cast" tabIndex={preview.scrubbing ? -1 : undefined} onClick={() => onArmTargetCard?.(preview.cardUid!)}>选目标施放</button>
      <button className="preview-inspect" tabIndex={preview.scrubbing ? -1 : undefined} onClick={onInspect}>查看原理<ChevronRightIcon size={12}/></button>
    </div> : <div className="preview-actions"><button className="primary preview-inspect" tabIndex={preview.scrubbing ? -1 : undefined} onClick={onInspect}><span className="button-shine" aria-hidden="true"/>查看原理<ChevronRightIcon size={12}/></button></div>}
  </aside>;
}
