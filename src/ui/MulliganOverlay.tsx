import { useState } from 'react';
import { getCardCost, getRulesVersion, type BattleState } from '../engine';
import type { ThemePack } from '../themes/types';
import { sharedSound } from '../renderer/Sound';
import { formatCard } from '../themes/formatCard';
import { Modal } from './Modal';
import { GameCard } from './GameCard';
import { CardSwapIcon, CheckIcon, MulliganSwapArt, BattleSwordsIcon } from './Icons';

/** 仅提交起手牌 UID；引擎负责替换顺序、随机性及一次性换牌约束。 */
export function MulliganOverlay({ state, theme, onConfirm }: { state: BattleState; theme: ThemePack; onConfirm: (uids: string[]) => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  // 引擎在创建战斗时已结算首回合抽牌与插件抽牌；换牌入口仅展示最初三张。
  const openingHand = state.player.hand.slice(0, 3), extraCards = state.player.hand.length - openingHand.length;
  return <Modal className="mulligan-panel" title="起手调度（Mulligan）" closeOnBackdrop={false} closeOnEscape={false} onClose={() => onConfirm([])}><div className="mulligan-body"><span className="eyebrow">OPENING HAND / FIRST DECISION</span><h1>让第一步，恰到好处</h1><p>点击标记需要替换的卡牌；确认后立即开战。</p><div className="mulligan-cards">{openingHand.map((card, index) => {
    const replacing = selected.includes(card.uid);
    const rv = getRulesVersion(state);
    const cost = getCardCost(state, 'player', card), name = formatCard(theme, card.defId, card.upgraded, rv).name;
    return <button type="button" key={card.uid} style={{ animationDelay: `${50 + index * 65}ms` }} className={`mulligan-choice ${replacing ? 'replacing' : ''}`} aria-pressed={replacing} aria-label={`${name} · ${replacing ? '取消替换' : '标记替换'}`} onClick={() => {
      sharedSound.play(replacing ? 'cardPick' : 'draw');
      sharedSound.haptic('light');
      setSelected(prev => prev.includes(card.uid) ? prev.filter(uid => uid !== card.uid) : [...prev, card.uid]);
    }}><div className="mulligan-stage"><div className="mulligan-flipper">
      <span className="mulligan-face-front" aria-hidden={replacing}><GameCard theme={theme} defId={card.defId} upgraded={card.upgraded} cost={cost} rulesVersion={rv}/></span>
      <span className="mulligan-face-back" aria-hidden={!replacing}><span className="mulligan-circuit"/><span className="mulligan-art"><MulliganSwapArt/></span><span className="mulligan-stamp">重抽新牌</span><b>{name}</b><small>原卡 {cost} 费<br/>轻点取消</small></span>
    </div></div><span className="mulligan-badge">{replacing ? <><CardSwapIcon size={14}/>已选换牌</> : <><CheckIcon size={14}/>保留</>}</span></button>;
  })}</div><div className="mulligan-actions"><button className="primary launch" onClick={() => { sharedSound.haptic('heavy'); onConfirm(selected); }}><BattleSwordsIcon/>{selected.length ? `换 ${selected.length} 张 · 开战` : '保留手牌 · 开战'}</button><small className="muted">每场战斗可调度一次{extraCards > 0 && ` · 首回合及插件额外手牌 ${extraCards} 张已保留`} · 关闭面板保留当前手牌</small></div></div></Modal>;
}
