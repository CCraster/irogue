import type { DeckCardEntry } from '../engine';
import { getEffectiveCardDef } from '../engine';
import type { ThemePack } from '../themes/types';
import { ManaCurveBar } from './ManaCurveBar';
import { Modal } from './Modal';
import { GameCard } from './GameCard';
export function DeckViewerModal({ cards, theme, remaining, discard = false, onInspect, onClose }: { cards: DeckCardEntry[]; theme: ThemePack; remaining: boolean; discard?: boolean; onInspect: (id: string, upgraded?: boolean) => void; onClose: () => void }) {
  const sorted = [...cards].sort((a, b) => getEffectiveCardDef(a.defId, a.upgraded).cost - getEffectiveCardDef(b.defId, b.upgraded).cost || a.defId.localeCompare(b.defId));
  return <Modal wide title={`${discard ? '弃牌堆 / 本场已用牌' : remaining ? '剩余牌库' : '征程卡组'} · ${cards.length} 张`} onClose={onClose}><div className="inspect-body"><ManaCurveBar cards={cards}/><p className="muted">按算力消耗排列{!discard && remaining && ' · 抽取顺序隐藏'}</p><div className="deck-grid">{sorted.map((c, index) => <button style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }} className="card-button" key={c.uid} onClick={() => onInspect(c.defId, c.upgraded)}><GameCard theme={theme} defId={c.defId} upgraded={c.upgraded}/></button>)}</div>{!cards.length && <p>{discard ? '本场尚无已用牌' : '牌库已空'}</p>}</div></Modal>;
}
