import { useEffect, useRef, useState } from 'react';
import type { BattleState, RunState } from '../engine';
import type { ThemePack } from '../themes/types';
import type { Inspection } from './state';
import { StageProgressIcon, DeckIcon, HistoryIcon, CodexIcon, SettingsIcon, HomeIcon, CloseIcon, FastForwardIcon, MenuIcon, ArmorIcon, ChevronRightIcon } from './Icons';
import { FullscreenButton } from './FullscreenButton';
import { RelicBar } from './RelicBar';

export function BattleHUD({ theme, run, state, busy, review, hint, triggeredRelicId, onHint, onGuide, onHome, onCodex, onInspect, onSkip, onDeck, onDiscard, onHistory, onMenuOpen, onSettings, onFullscreen }: {
  theme: ThemePack; run: RunState; state: BattleState; busy: boolean; review: number; hint: boolean; triggeredRelicId?: string;
  onHint: () => void; onGuide?: () => void; onHome: () => void; onCodex: () => void; onInspect: (t: Inspection) => void; onSkip: () => void;
  onDiscard?: () => void; onDeck: () => void; onHistory: () => void; onMenuOpen?: () => void; onSettings: () => void; onFullscreen: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false), hero = theme.heroClasses[run.classId ?? 'concurrency'];
  const menuButton = useRef<HTMLButtonElement>(null);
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
  const desktopRelics = RelicBar({ relicIds: run.relicIds, theme, triggeredRelicId, onInspect });
  const compactRelics = RelicBar({ relicIds: run.relicIds, theme, triggeredRelicId, onInspect, compactOnly: true });
  const hasAscension = (run.ascensionLevel ?? 0) > 0;
  const hasArmor = state.player.armor > 0;
  const hasCombo = state.player.cardsPlayedThisTurn > 0;
  const hasDynamicBadges = hasAscension || hasArmor || hasCombo;
  const shortcuts = [
    [HistoryIcon, '战斗记录', onHistory], [CodexIcon, '架构图鉴', onCodex],
    [SettingsIcon, '系统设置', onSettings],
  ] as const;
  const actions = (inMenu = false) => shortcuts.map(([Glyph, label, action]) =>
    <button key={label} className="hud-shortcut" aria-label={label} title={label}
      onClick={() => { setMenuOpen(false); action(); }}>
      <Glyph size={18}/>{inMenu && label}
      {label === '架构图鉴' && review > 0 && <i className="review-dot"/>}
    </button>);
  const links = (inMenu = false) => <>
    {actions(inMenu)}
    <button aria-label="返回主菜单" onClick={() => { setMenuOpen(false); onHome(); }}>
      <HomeIcon size={18}/>{inMenu && '返回主菜单'}
    </button>
    <FullscreenButton onClick={() => { setMenuOpen(false); onFullscreen(); }} size={18} label={inMenu ? '沉浸全屏' : undefined}/>
  </>;
  const stage = <button className="boss-badge" title={theme.encounters[state.encounterId].name} onClick={() => onInspect({ kind: 'hero', side: 'enemy' })}><StageProgressIcon size={18}/><b>{run.stage}/{Math.max(...run.map.nodes.map(n => n.layer))}</b></button>;
  const deck = <button onClick={onDeck} aria-label="查看剩余牌库"><DeckIcon size={18}/>{state.player.deck.length}</button>;
  const statusPills = <>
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
        <button ref={menuButton} className="compact-menu-button hud-compact-menu-btn" aria-label="战斗快捷菜单" aria-expanded={menuOpen} onClick={() => { if (!menuOpen) onMenuOpen?.(); setMenuOpen(!menuOpen); }}>{menuOpen ? <CloseIcon/> : <MenuIcon/>}</button>
        {menuOpen && <nav className="compact-menu hud-menu-sheet">{links(true)}</nav>}
      </div>
      {hasDynamicBadges && <div className="compact-status-strip" aria-label="战斗增益状态">{statusPills}</div>}
    </div>
    {hint && <div className="battle-hint" role="note" onClick={onHint}><span className="desktop-hint">悬停看牌 · 拖牌或点选瞄准 · 预览中查看原理</span><span className="mobile-hint">按住左右滑切牌 · 上滑出牌 · 松手后查看原理</span>{onGuide && <button type="button" className="battle-hint-guide" onClick={e => { e.stopPropagation(); onGuide(); }}>机制图解<ChevronRightIcon size={13}/></button>}<button type="button" className="battle-hint-close" aria-label="关闭操作提示" onClick={e => { e.stopPropagation(); onHint(); }}><CloseIcon size={14}/></button></div>}
    {busy && <div className="battle-status" onClick={onSkip}>{state.activeSide === 'enemy' ? '敌方行动中' : '正在结算'}<button type="button" aria-label="跳过动画" onClick={e => { e.stopPropagation(); onSkip(); }}><FastForwardIcon size={14}/></button></div>}
  </div>;
}
