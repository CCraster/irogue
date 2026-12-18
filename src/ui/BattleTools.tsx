import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CombatEntry } from './CombatLog';
import type { ThemePack } from '../themes/types';
import type { BoardApp } from '../renderer/BoardApp';
import { formatCard } from '../themes/formatCard';
import type { RulesVersion } from '../engine';

import { ShieldIcon, StarIcon, BoltIcon, BattleSwordsIcon, BookIcon, CloseIcon } from './Icons';

const emotes = [
  ['steady', '稳住', ShieldIcon], ['nice', '漂亮', StarIcon],
  ['power', '算力拉满', BoltIcon], ['bring_it', '放马过来', BattleSwordsIcon],
] as const;
export interface Reveal { defId: string; uid: string; cost: number; upgraded?: boolean }

/** 亮牌与原事件并行。连续出牌直接替换，跳过和离场由调用方清空。 */
export function EnemyReveal({ card, theme, allies, rulesVersion = 0 }: { card: Reveal; theme: ThemePack; allies: number; rulesVersion?: RulesVersion }) {
  const info = formatCard(theme, card.defId, card.upgraded, rulesVersion);
  return <aside className="enemy-reveal" data-crowded={allies > 2} role="status">
    <img src={info.artPath} alt=""/><strong><b>{card.cost}</b>{info.name}</strong>
    <span>{info.shortEffect || info.rulesText}</span>
  </aside>;
}

export function HeroMenu({ board, close, archive }: { board: BoardApp; close: () => void; archive: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  // 浮层使用棋盘同一套安全区坐标，弹出时先量实际尺寸，再贴近英雄落位。
  useLayoutEffect(() => {
    const node = panel.current!;
    const place = () => {
      const { playerHero, scale, heroRadius, safeInsets, portrait } = board.layout;
      const x = playerHero.x * scale, y = playerHero.y * scale, radius = heroRadius * scale;
      const left = portrait ? x - node.offsetWidth / 2 : x - radius - node.offsetWidth - 12;
      const top = portrait ? y - radius - node.offsetHeight - 14 : y - node.offsetHeight + 12;
      node.style.left = Math.max(safeInsets.left + 8, Math.min(left, innerWidth - safeInsets.right - 8 - node.offsetWidth)) + 'px';
      node.style.top = Math.max(safeInsets.top + 8, Math.min(top, innerHeight - safeInsets.bottom - 8 - node.offsetHeight)) + 'px';
    };
    place();
    let frame = 0;
    const resize = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    window.addEventListener('resize', resize);
    return () => { window.removeEventListener('resize', resize); cancelAnimationFrame(frame); };
  }, [board]);
  const [waiting, setWaiting] = useState(() => board.emoteWait());
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaiting(0), waiting + 10);
    return () => clearTimeout(timer);
  }, [waiting]);
  useEffect(() => {
    const previous = document.activeElement;
    const el = panel.current!;
    el.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true });
    return () => { if (previous instanceof HTMLElement) previous.focus({ preventScroll: true }); };
  }, []);
  return <div className="emote-shade" onPointerDown={e => { if (e.target === e.currentTarget) close(); }}>
    <div ref={panel} className="emote-menu" role="dialog" aria-label="英雄互动" aria-modal="true"
      onKeyDown={e => {
        if (e.key === 'Escape') { e.stopPropagation(); close(); }
        if (e.key === 'Tab') {
          const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')];
          const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
          e.preventDefault(); buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
        }
      }}>
      <header><strong>{waiting ? '请稍候再互动' : '英雄互动'}</strong>
        <button aria-label="关闭互动" onClick={close}><CloseIcon size={15}/></button>
      </header>
      {emotes.map(([id, text, Icon]) => <button key={id} disabled={!!waiting}
        onClick={() => { board.emote(id, text); close(); }}><Icon size={16}/>{text}</button>)}
      <button className="emote-profile" onClick={() => { close(); archive(); }}><BookIcon size={15}/>英雄档案</button>
    </div>
  </div>;
}

export function HistoryRail({ entries, theme, open }: { entries: CombatEntry[]; theme: ThemePack; open: () => void }) {
  const [selected, setSelected] = useState<CombatEntry>();
  const recent = entries.filter(e => e.defId && !e.text.startsWith('施放')).slice(-5);
  if (!recent.length) return null;
  return <aside className="history-rail" aria-label="最近战况" onMouseLeave={() => setSelected(undefined)}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setSelected(undefined); }}
    onKeyDown={e => { if (e.key === 'Escape') { setSelected(undefined); e.stopPropagation(); } }}>
    {recent.map((e,i) => <button key={i} aria-label={e.text} data-side={e.side} onFocus={() => setSelected(e)}
      onMouseEnter={() => setSelected(e)} onClick={() => setSelected(e)}>
      <img src={theme.cards[e.defId!]?.artPath} alt=""/>
    </button>)}
    {selected && recent.includes(selected) && <section>
      <strong>{selected.side === 'enemy' ? '敌方' : '我方'} · {selected.text}</strong>
      {selected.detail && <p>{selected.detail}</p>}
      <button onClick={() => { setSelected(undefined); open(); }}>完整战况</button>
    </section>}
  </aside>;
}
