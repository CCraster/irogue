import { useEffect, useRef, useState } from 'react';
import { BOSS_VARIANTS_BY_ID, getLoadZone, getMeltdownDamage, getRulesVersion, hasSystemLoad, LOAD_HIGH_MAX, LOAD_HIGH_MIN, LOAD_MAX, previewEndTurnLoadOutcome, type BattleState, type RunState } from '../engine';
import type { LoadPreviewInfo } from '../renderer/BattlePreview';
import { getHeroClassPresentation } from '../themes/formatCard';
import type { ThemePack } from '../themes/types';
import type { OnboardingStepDef } from './onboardingStore';
import type { Inspection } from './state';
import { StageProgressIcon, DeckIcon, HistoryIcon, CodexIcon, SettingsIcon, HomeIcon, CloseIcon, FastForwardIcon, MenuIcon, ArmorIcon, ChevronRightIcon, BoltIcon } from './Icons';
import { FullscreenButton } from './FullscreenButton';
import { RelicBar } from './RelicBar';

export function BattleHUD({ theme, run, state, busy, review, hint, triggeredRelicId, loadPreview, onboardingStep, onDismissOnboarding, onSkipOnboarding, onHint, onGuide, onHome, onCodex, onInspect, onSkip, onDeck, onDiscard, onHistory, onMenuOpen, onSettings, onFullscreen }: {
  theme: ThemePack; run: RunState; state: BattleState; busy: boolean; review: number; hint: boolean; triggeredRelicId?: string;
  loadPreview?: LoadPreviewInfo | null;
  onboardingStep?: OnboardingStepDef | null;
  onDismissOnboarding?: () => void;
  onSkipOnboarding?: () => void;
  onHint: () => void; onGuide?: () => void; onHome: () => void; onCodex: () => void; onInspect: (t: Inspection) => void; onSkip: () => void;
  onDiscard?: () => void; onDeck: () => void; onHistory: () => void; onMenuOpen?: () => void; onSettings: () => void; onFullscreen: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);
  const classId = run.classId ?? 'concurrency';
  const rv = getRulesVersion(state);
  const hero = getHeroClassPresentation(theme, classId, rv, state.playerLoadoutId ?? run.loadoutId);
  const bossVariant = state.bossVariantId ? BOSS_VARIANTS_BY_ID[state.bossVariantId] : undefined;
  const meltdownDmg = getMeltdownDamage(state.challengeMode);
  const menuButton = useRef<HTMLButtonElement>(null);
  const loadButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest('.compact-menu, .compact-menu-button'))) setMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setMenuOpen(false);
      menuButton.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [menuOpen]);
  useEffect(() => {
    if (!loadOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest('.load-capsule, .load-popover'))) setLoadOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setLoadOpen(false);
      loadButton.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [loadOpen]);
  const desktopRelics = RelicBar({ relicIds: run.relicIds, theme, rulesVersion: rv, triggeredRelicId, onInspect });
  const compactRelics = RelicBar({ relicIds: run.relicIds, theme, rulesVersion: rv, triggeredRelicId, onInspect, compactOnly: true });
  const hasLoad = hasSystemLoad(state) && !!state.load;
  const loadState = hasLoad ? state.load! : undefined;
  const loadValue = loadState?.value ?? 0;
  const previewExact = hasLoad && loadPreview?.kind === 'exact' && loadPreview.after !== loadPreview.before;
  const previewRange = hasLoad && loadPreview?.kind === 'range';
  const previewUnknown = hasLoad && loadPreview?.kind === 'unknown';
  const previewingLoad = previewExact || previewRange || previewUnknown;
  const displayLoad = previewExact
    ? loadPreview.after
    : previewRange
      ? (loadPreview.minAfter >= LOAD_MAX ? LOAD_MAX : Math.min(LOAD_HIGH_MAX, loadPreview.maxAfter))
      : loadValue;
  const loadZone = getLoadZone(displayLoad);
  const loadTrait = hero.loadTrait;
  const endLoad = hasLoad ? previewEndTurnLoadOutcome(state) : null;
  const hasAscension = (run.ascensionLevel ?? 0) > 0;
  const hasArmor = state.player.armor > 0;
  const hasCombo = state.player.cardsPlayedThisTurn > 0;
  const hasDynamicBadges = hasLoad || hasAscension || hasArmor || hasCombo;
  const shortcuts = [
    [HistoryIcon, '战斗记录', onHistory], [CodexIcon, '架构图鉴', onCodex],
    [SettingsIcon, '系统设置', onSettings],
  ] as const;
  const actions = (inMenu = false) => shortcuts.map(([Glyph, label, action]) =>
    <button key={label} className="hud-shortcut" aria-label={label} title={label}
      onClick={() => { setMenuOpen(false); setLoadOpen(false); action(); }}>
      <Glyph size={18}/>{inMenu && label}
      {label === '架构图鉴' && review > 0 && <i className="review-dot"/>}
    </button>);
  const links = (inMenu = false) => <>
    {actions(inMenu)}
    <button aria-label="返回主菜单" onClick={() => { setMenuOpen(false); setLoadOpen(false); onHome(); }}>
      <HomeIcon size={18}/>{inMenu && '返回主菜单'}
    </button>
    <FullscreenButton onClick={() => { setMenuOpen(false); setLoadOpen(false); onFullscreen(); }} size={18} label={inMenu ? '沉浸全屏' : undefined}/>
  </>;
  const stage = <button className="boss-badge" title={theme.encounters[state.encounterId].name} onClick={() => onInspect({ kind: 'hero', side: 'enemy' })}><StageProgressIcon size={18}/><b>{run.stage}/{Math.max(...run.map.nodes.map(n => n.layer))}</b></button>;
  const deck = <button onClick={onDeck} aria-label="查看剩余牌库"><DeckIcon size={18}/>{state.player.deck.length}</button>;
  const loadStateTag = loadZone === 'full' ? '!' : loadZone === 'high' ? '高' : '';
  const loadCapsule = hasLoad && (
    <button
      ref={loadButton}
      type="button"
      className={`load-capsule zone-${loadZone}${previewingLoad ? ' previewing' : ''}${loadState?.classBonusUsed ? ' trait-used' : ''}`}
      aria-label={`系统负载 ${loadValue} / ${LOAD_MAX}，点击查看规则`}
      aria-expanded={loadOpen}
      onPointerDown={e => e.stopPropagation()}
      onClick={e => {
        e.stopPropagation();
        setMenuOpen(false);
        setLoadOpen(open => !open);
      }}
    >
      <span className="load-capsule-top">
        <BoltIcon size={12}/>
        <span className="load-capsule-value">
          {previewExact
            ? <>负载 {loadPreview.before}<ChevronRightIcon size={10}/>{loadPreview.after}</>
            : previewRange
              ? `负载 ${loadPreview.minAfter}–${loadPreview.maxAfter}`
              : previewUnknown
                ? '负载 待结算'
                : `负载 ${loadValue}/${LOAD_MAX}`}
        </span>
        {loadStateTag && !previewUnknown && <span className="load-capsule-mark" aria-hidden="true">{loadStateTag}</span>}
      </span>
      <span className="load-meter" aria-hidden="true">
        {Array.from({ length: LOAD_MAX }, (_, idx) => {
          const slot = idx + 1;
          const filled = slot <= loadValue;
          const previewAdd = previewExact && loadPreview.after > loadPreview.before && slot > loadValue && slot <= loadPreview.after;
          const previewDrop = previewExact && loadPreview.after < loadPreview.before && slot <= loadValue && slot > loadPreview.after;
          return <i
            key={slot}
            className={`load-seg${filled ? ' filled' : ''}${slot === LOAD_HIGH_MIN ? ' mark-high' : ''}${slot === LOAD_MAX ? ' mark-full' : ''}${previewAdd ? ' preview-add' : ''}${previewDrop ? ' preview-drop' : ''}`}
          />;
        })}
      </span>
    </button>
  );
  const statusPills = <>
    {loadCapsule}
    {hasAscension && <span className="ascension-badge">压测 L{run.ascensionLevel}</span>}
    {hasArmor && <span className="armor-readout"><ArmorIcon size={15}/>{state.player.armor}</span>}
    {hasCombo && <span className="combo-ready">连击就绪</span>}
  </>;

  return <div className="battle-hud">
    {onDiscard && <button className="keyboard-discard" onClick={onDiscard}>查看弃牌堆 · {state.player.discardPile?.length ?? 0}</button>}
    <header className="hud-bar">
      {stage}
      {deck}
      <div className="hud-desktop-badges">{statusPills}</div>
      <button className="hud-power-info" onClick={() => onInspect({ kind: 'hero', side: 'player', knowledgeId: hero.knowledgeId })}>{hero.heroPowerName}</button>
      {desktopRelics}
      <nav>{links()}</nav>
    </header>
    {hasDynamicBadges && <div className="hud-mobile-status-strip" aria-label="战斗增益状态">{statusPills}</div>}
    <div className="compact-hud">
      <div className="compact-capsule">
        {stage}
        {deck}
        {compactRelics}
        {actions()}
        <button ref={menuButton} className="compact-menu-button hud-compact-menu-btn" aria-label="战斗快捷菜单" aria-expanded={menuOpen} onClick={() => { if (!menuOpen) onMenuOpen?.(); setLoadOpen(false); setMenuOpen(!menuOpen); }}>{menuOpen ? <CloseIcon/> : <MenuIcon/>}</button>
        {menuOpen && <nav className="compact-menu hud-menu-sheet">{links(true)}</nav>}
      </div>
      {hasDynamicBadges && <div className="compact-status-strip" aria-label="战斗增益状态">{statusPills}</div>}
    </div>
    {loadOpen && hasLoad && loadState && (() => {
      const statusNotes: string[] = [];
      if (loadState.classBonusUsed) statusNotes.push('特性已触发');
      if (loadState.idempotentActive) statusNotes.push('幂等生效');
      if (loadState.pendingTransactions.length > 0) statusNotes.push(`待确认事务 ×${loadState.pendingTransactions.length}`);
      if (bossVariant) statusNotes.push(bossVariant.badge);
      let meltdownLine = `满载结束受 ${meltdownDmg} 点伤并重置为 2，未满载回合末 −1。`;
      if (endLoad?.enemyDefeated) {
        meltdownLine = '当前结束回合将先由回合末效果击败对手。';
      } else if (endLoad?.lethal) {
        meltdownLine = endLoad.willMeltdown
          ? '满载结束回合触发熔断致死，请先用技能或卡牌降温。'
          : '当前结束回合将触发致死伤害，请先调整局面。';
      } else if (endLoad?.possibleLethal) {
        meltdownLine = '当前结束回合存在随机分支致死风险，建议先降温保命。';
      } else if (endLoad?.truncated) {
        meltdownLine = '随机分支超过预演上限，回合结束结果待定，无法确认安全。';
      } else if (endLoad?.cheatDeathTriggered) {
        meltdownLine = '满载结束将触发免死保底，消耗一次性免死并保留 1 血。';
      } else if (endLoad?.willMeltdown && endLoad.uncertain) {
        meltdownLine = endLoad.anyCheatDeath
          ? '满载结束存在随机分支，可能消耗免死保底。'
          : `满载结束受随机分支影响，预计损失 ${endLoad.minHpLoss}–${endLoad.maxHpLoss} 血。`;
      } else if (endLoad?.willMeltdown) {
        meltdownLine = endLoad.hpLoss > 0
          ? `满载结束将扣血 ${endLoad.hpLoss}${endLoad.armorAbsorbed ? `（护甲挡 ${endLoad.armorAbsorbed}）` : ''} 并重置为 2。`
          : `满载结束 ${meltdownDmg} 点熔断伤害将由护甲全额抵挡（${endLoad.armorAbsorbed}）。`;
      }
      return (
        <div
          className={`load-popover zone-${getLoadZone(loadValue)}`}
          role="dialog"
          aria-label="系统负载说明"
          onPointerDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
        >
          <div className="load-popover-head">
            <strong>
              系统负载 {loadValue}/{LOAD_MAX} · {loadValue >= LOAD_MAX ? '满载警戒' : loadValue >= LOAD_HIGH_MIN ? '高负载' : '稳定'}
              {statusNotes.length > 0 && <small className="load-popover-meta"> · {statusNotes.join(' · ')}</small>}
            </strong>
            <button type="button" className="load-popover-close" aria-label="关闭负载说明" onClick={() => setLoadOpen(false)}><CloseIcon size={14}/></button>
          </div>
          <p className="load-popover-line">出牌 +2，技能 −3。{loadTrait.popoverRule}。</p>
          <p className="load-popover-line">{meltdownLine}</p>
          {bossVariant && <p className="load-popover-line">{bossVariant.badge}：{bossVariant.summary}</p>}
        </div>
      );
    })()}
    {onboardingStep && !hint && <div className="battle-hint onboarding-toast" role="note" aria-label={`新手引导：${onboardingStep.title}`}>
      <span><strong>{onboardingStep.title}：</strong>{onboardingStep.body}</span>
      {onSkipOnboarding && <button type="button" className="battle-hint-guide" onClick={onSkipOnboarding}>跳过全部</button>}
      {onDismissOnboarding && <button type="button" className="battle-hint-close" aria-label="知道了" onClick={onDismissOnboarding}><CloseIcon size={14}/></button>}
    </div>}
    {hint && <div className="battle-hint" role="note" onClick={onHint}>
      {hasLoad
        ? <span className="load-onboarding-hint">出牌增加负载，6 点激活职业能力。满载结束回合会受伤，用技能降温。</span>
        : <><span className="desktop-hint">悬停看牌 · 拖牌或点选瞄准 · 预览中查看原理</span><span className="mobile-hint">按住左右滑切牌 · 上滑出牌 · 松手后查看原理</span></>}
      {onGuide && <button type="button" className="battle-hint-guide" onClick={e => { e.stopPropagation(); onGuide(); }}>机制图解<ChevronRightIcon size={13}/></button>}
      <button type="button" className="battle-hint-close" aria-label="关闭操作提示" onClick={e => { e.stopPropagation(); onHint(); }}><CloseIcon size={14}/></button>
    </div>}
    {busy && <div className="battle-status" onClick={onSkip}>{state.activeSide === 'enemy' ? '敌方行动中' : '正在结算'}<button type="button" aria-label="跳过动画" onClick={e => { e.stopPropagation(); onSkip(); }}><FastForwardIcon size={14}/></button></div>}
  </div>;
}
