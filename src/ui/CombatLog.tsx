import { useEffect, useRef } from 'react';
import { CloseIcon, HistoryIcon } from './Icons';

export interface CombatEntry { side: 'player' | 'enemy'; defId?: string; text: string; detail?: string }

export function CombatLog({ entries, onInspect, onClose }: {
  entries: CombatEntry[];
  onInspect: (id: string) => void;
  onClose: () => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length]);
  return <aside className="combat-log" aria-label="完整战斗记录">
    <header><HistoryIcon size={17}/><span>战斗记录{entries.length > 0 ? ` · ${entries.length}` : ''}</span>
      <button aria-label="关闭战斗记录" onClick={onClose}><CloseIcon size={16}/></button>
    </header>
    {entries.length ? <div ref={listRef} className="combat-log-list">
      {entries.map((e, i) => <button key={i} data-side={e.side} disabled={!e.defId}
        onClick={() => e.defId && onInspect(e.defId)}>
        <small>{e.side === 'player' ? '我方' : '敌方'}</small><span>{e.text}</span>
      </button>)}
    </div> : <p>等待首次行动</p>}
  </aside>;
}
