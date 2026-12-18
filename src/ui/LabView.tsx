import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CARDS_BY_ID,
  ECONOMY_MIN_DECK_SIZE,
  getCardRemovePrice,
  getEffectiveCardDef,
  getRulesVersion,
  LAB_DUPLICATE_COST,
  LAB_KEYWORD_COST,
  type RunState,
} from '../engine';
import type { ThemePack } from '../themes/types';
import { sharedSound } from '../renderer/Sound';
import { Scene } from './Scene';
import { GameCard } from './GameCard';
import { BoltIcon, BudgetIcon, ChevronRightIcon, CopyIcon, LabIcon, RecycleIcon, SparkleIcon } from './Icons';

type LabMode = 'choose' | 'duplicate' | 'remove' | 'keyword' | 'extreme';

export function LabView({
  run,
  theme,
  quality,
  onboardingBanner,
  onDuplicate,
  onRemove,
  onKeyword,
  onExtremeOptimize,
  onLeave,
}: {
  run: RunState;
  theme: ThemePack;
  quality: 'high' | 'eco';
  onboardingBanner?: ReactNode;
  onDuplicate: (cardUid: string) => void;
  onRemove: (cardUid: string) => void;
  onKeyword: (cardUid: string, keyword: 'rush' | 'taunt') => void;
  onExtremeOptimize: (cardUid: string) => void;
  onLeave: () => void;
}) {
  const [mode, setMode] = useState<LabMode>('choose');
  const [selectedUid, setSelectedUid] = useState('');
  const [keyword, setKeyword] = useState<'rush' | 'taunt'>('rush');
  const screenRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // 进出改造选牌页时回到顶部，避免保留列表底端滚动位置导致标题被切半和右上角工具栏压住内容。
    screenRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [mode]);
  const rv = getRulesVersion(run);
  const budget = run.budget ?? 0;
  const removePrice = getCardRemovePrice(run.cardRemoveCount ?? 0);

  const nonTempDeck = run.deck.filter(c => c.temporaryBattlesLeft === undefined);
  const keywordCandidatesFor = (kw: 'rush' | 'taunt') => nonTempDeck.filter(c => {
    if (c.labMod) return false;
    const def = getEffectiveCardDef(c.defId, c.upgraded, rv);
    return def.type === 'unit' && !def.isToken && !def.keywords.includes(kw);
  });
  const anyKeywordCandidates = nonTempDeck.some(c => {
    if (c.labMod) return false;
    const def = getEffectiveCardDef(c.defId, c.upgraded, rv);
    return def.type === 'unit' && !def.isToken && (!def.keywords.includes('rush') || !def.keywords.includes('taunt'));
  });
  const extremeCandidates = nonTempDeck.filter(c => {
    if (c.labMod) return false;
    const base = CARDS_BY_ID[c.defId];
    const eff = getEffectiveCardDef(c.defId, c.upgraded, rv);
    return base.cost >= 2 && eff.cost >= 2;
  });

  const canDuplicate = budget >= LAB_DUPLICATE_COST && nonTempDeck.length > 0;
  const canRemove = budget >= removePrice && run.deck.length > ECONOMY_MIN_DECK_SIZE && nonTempDeck.length > 0;
  const canKeyword = budget >= LAB_KEYWORD_COST && anyKeywordCandidates;
  const canExtreme = extremeCandidates.length > 0;

  const activeList = mode === 'duplicate' || mode === 'remove'
    ? nonTempDeck
    : mode === 'keyword'
      ? keywordCandidatesFor(keyword)
      : mode === 'extreme'
        ? extremeCandidates
        : [];
  const selectedCard = activeList.find(c => c.uid === selectedUid);

  const switchMode = (next: LabMode) => {
    setSelectedUid('');
    if (next === 'keyword' && keywordCandidatesFor('rush').length === 0 && keywordCandidatesFor('taunt').length > 0) {
      setKeyword('taunt');
    }
    setMode(next);
  };

  const confirm = () => {
    if (!selectedUid) return;
    if (mode === 'duplicate') { sharedSound.play('upgrade'); onDuplicate(selectedUid); }
    else if (mode === 'remove') { sharedSound.play('cardPick'); onRemove(selectedUid); }
    else if (mode === 'keyword') { sharedSound.play('upgrade'); onKeyword(selectedUid, keyword); }
    else if (mode === 'extreme') { sharedSound.play('upgrade'); onExtremeOptimize(selectedUid); }
  };

  return (
    <main ref={screenRef} className="room-screen lab-room">
      <Scene image={theme.scenes.eventBg} quality={quality} kind="event"/>
      <section className="room-content lab-content">
        <header className="market-header">
          <span className="eyebrow"><LabIcon size={16}/>ARCHITECTURE LAB · 终局前定制</span>
          <h1>架构实验室</h1>
          <p className="room-description">每次进入可任选一项永久改造，或直接离开。每张牌至多接受一次实验室改造，可与营地升级共存。</p>
          <div className="economy-bar">
            <span className="budget-pill" aria-label={`当前预算 ${budget}`}>
              <BudgetIcon size={18}/>
              <strong>预算 {budget}</strong>
            </span>
            <span className="economy-stat">当前卡组 {run.deck.length} 张</span>
            <button type="button" className="market-leave-btn" onClick={onLeave}>
              直接离开<ChevronRightIcon size={16}/>
            </button>
          </div>
        </header>
        {mode === 'choose' && onboardingBanner}

        {mode === 'choose' ? (
          <div className="decision-grid lab-choices">
            <button type="button" className="decision-card workorder-card option-tone-power" disabled={!canDuplicate} onClick={() => switchMode('duplicate')}>
              <div className="workorder-head">
                <span className="workorder-code">改造 A</span>
                <span className="workorder-tag">{LAB_DUPLICATE_COST} 预算</span>
              </div>
              <span className="workorder-emblem"><CopyIcon size={28}/></span>
              <h3>复制核心卡牌</h3>
              <strong>复制 1 张非临时牌（保留升级与已有改造）</strong>
              <p>{canDuplicate ? '放大关键核卡的上手率，完整继承已锻造属性。' : `预算不足（需 ${LAB_DUPLICATE_COST} 预算）。`}</p>
            </button>

            <button type="button" className="decision-card workorder-card option-tone-heal" disabled={!canRemove} onClick={() => switchMode('remove')}>
              <div className="workorder-head">
                <span className="workorder-code">改造 B</span>
                <span className="workorder-tag">{removePrice} 预算</span>
              </div>
              <span className="workorder-emblem"><RecycleIcon size={28}/></span>
              <h3>移除冗余卡牌</h3>
              <strong>永久移除 1 张非临时牌（最低保留 {ECONOMY_MIN_DECK_SIZE} 张）</strong>
              <p>{run.deck.length <= ECONOMY_MIN_DECK_SIZE ? `牌组已达最低 ${ECONOMY_MIN_DECK_SIZE} 张下限。` : budget < removePrice ? `预算不足（需 ${removePrice} 预算）。` : '与资源市场共享删牌递增计数。'}</p>
            </button>

            <button type="button" className="decision-card workorder-card option-tone-diag" disabled={!canKeyword} onClick={() => switchMode('keyword')}>
              <div className="workorder-head">
                <span className="workorder-code">改造 C</span>
                <span className="workorder-tag">{LAB_KEYWORD_COST} 预算</span>
              </div>
              <span className="workorder-emblem"><SparkleIcon size={28}/></span>
              <h3>关键词永久注入</h3>
              <strong>为非衍生随从永久附加「突袭」或「嘲讽」</strong>
              <p>{!anyKeywordCandidates ? '当前没有可注入关键词的未改造随从。' : budget < LAB_KEYWORD_COST ? `预算不足（需 ${LAB_KEYWORD_COST} 预算）。` : '已有该关键词的随从不可重复注入。'}</p>
            </button>

            <button type="button" className="decision-card workorder-card option-tone-risk" disabled={!canExtreme} onClick={() => switchMode('extreme')}>
              <div className="workorder-head">
                <span className="workorder-code">改造 D</span>
                <span className="workorder-tag">0 预算 · 首领高压</span>
              </div>
              <span className="workorder-emblem"><BoltIcon size={28}/></span>
              <h3>极限优化</h3>
              <strong>选 1 张基础费用 ≥ 2 的牌永久费用 -1，首领战开局负载 +3</strong>
              <p>{canExtreme ? '无需预算即可把核心大牌提前一回合上线，代价是首领战更早面对高载。' : '当前没有符合基础费用 ≥ 2 且未改造的卡牌。'}</p>
            </button>
          </div>
        ) : (
          <section className="lab-picker" aria-label="选择实验室改造对象">
            {mode === 'keyword' && (
              <div className="lab-keyword-toggle" role="radiogroup" aria-label="选择注入关键词">
                <button
                  type="button"
                  role="radio"
                  aria-checked={keyword === 'rush'}
                  className={keyword === 'rush' ? 'active' : ''}
                  disabled={keywordCandidatesFor('rush').length === 0}
                  onClick={() => { setKeyword('rush'); setSelectedUid(''); }}
                >
                  注入「突袭」（{keywordCandidatesFor('rush').length} 张可选）
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={keyword === 'taunt'}
                  className={keyword === 'taunt' ? 'active' : ''}
                  disabled={keywordCandidatesFor('taunt').length === 0}
                  onClick={() => { setKeyword('taunt'); setSelectedUid(''); }}
                >
                  注入「嘲讽」（{keywordCandidatesFor('taunt').length} 张可选）
                </button>
              </div>
            )}
            <p className="muted small camp-instruction">
              {mode === 'duplicate' && `选择 1 张牌进行完整复制（消耗 ${LAB_DUPLICATE_COST} 预算）。`}
              {mode === 'remove' && `选择 1 张牌永久移除（消耗 ${removePrice} 预算）。`}
              {mode === 'keyword' && `选择 1 张未改造随从永久注入「${keyword === 'rush' ? '突袭' : '嘲讽'}」（消耗 ${LAB_KEYWORD_COST} 预算）。`}
              {mode === 'extreme' && '选择 1 张基础费用 ≥ 2 的未改造牌使其永久费用 -1；首领战开局负载将额外 +3。'}
            </p>
            <div className="deck-grid camp-deck-grid">
              {activeList.map(card => (
                <button
                  type="button"
                  key={card.uid}
                  className={`upgrade-choice ${selectedUid === card.uid ? 'selected' : ''}`}
                  aria-pressed={selectedUid === card.uid}
                  onClick={() => setSelectedUid(card.uid)}
                >
                  <GameCard theme={theme} defId={card.defId} upgraded={card.upgraded} labMod={card.labMod} rulesVersion={rv}/>
                  <p>{selectedUid === card.uid ? '已选中 · 等待确认改造' : '点击选择此卡'}</p>
                </button>
              ))}
            </div>
            <footer className="camp-actions">
              <span role="status">{selectedCard ? `已选 · ${theme.cards[selectedCard.defId].name}${selectedCard.upgraded ? ' +' : ''}` : '请选择 1 张目标牌'}</span>
              <button type="button" onClick={() => switchMode('choose')}>返回实验室抉择</button>
              <button type="button" className={`primary ${mode === 'remove' ? 'danger' : ''}`} disabled={!selectedUid} onClick={confirm}>
                {mode === 'duplicate' && `确认复制（-${LAB_DUPLICATE_COST} 预算）`}
                {mode === 'remove' && `确认移除（-${removePrice} 预算）`}
                {mode === 'keyword' && `确认注入「${keyword === 'rush' ? '突袭' : '嘲讽'}」（-${LAB_KEYWORD_COST} 预算）`}
                {mode === 'extreme' && '确认极限优化（首领开局负载 +3）'}
              </button>
            </footer>
          </section>
        )}
      </section>
    </main>
  );
}
