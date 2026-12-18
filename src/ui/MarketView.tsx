import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  buildMarketInventory,
  ECONOMY_MIN_DECK_SIZE,
  getRulesVersion,
  type RunState,
} from '../engine';
import { getRelicPresentation } from '../themes/formatCard';
import type { ThemePack } from '../themes/types';
import { sharedSound } from '../renderer/Sound';
import { Scene } from './Scene';
import { GameCard } from './GameCard';
import { BudgetIcon, CheckIcon, ChevronRightIcon, MarketIcon, RecycleIcon, RelicIcon, SparkleIcon } from './Icons';
import type { Inspection } from './state';

export function MarketView({
  run,
  theme,
  quality,
  onboardingBanner,
  onBuyCard,
  onBuyRelic,
  onBuyRemove,
  onLeave,
  onInspect,
}: {
  run: RunState;
  theme: ThemePack;
  quality: 'high' | 'eco';
  onboardingBanner?: ReactNode;
  onBuyCard: (slotIndex: number) => void;
  onBuyRelic: (slot: 'normal' | 'core') => void;
  onBuyRemove: (cardUid: string) => void;
  onLeave: () => void;
  onInspect: (target: Inspection) => void;
}) {
  const [removing, setRemoving] = useState(false);
  const [selectedUid, setSelectedUid] = useState('');
  const screenRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // 切换货架与删牌列表时回到顶部，避免保留底端滚动位置导致顶栏遮挡卡牌或看不见返回指引。
    screenRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [removing]);
  const rv = getRulesVersion(run);
  const nodeId = run.marketState?.nodeId ?? run.currentNodeId ?? '';
  const inv = buildMarketInventory(run, nodeId);
  const budget = run.budget ?? 0;
  const removableCards = run.deck.filter(c => c.temporaryBattlesLeft === undefined);
  const canRemove = !inv.removePurchased && run.deck.length > ECONOMY_MIN_DECK_SIZE && removableCards.length > 0 && budget >= inv.removePrice;
  const selectedCard = removableCards.find(c => c.uid === selectedUid);

  return (
    <main ref={screenRef} className="room-screen market-room">
      <Scene image={theme.scenes.campBg} quality={quality} kind="camp"/>
      <section className="room-content market-content">
        <header className="market-header">
          <span className="eyebrow"><MarketIcon size={16}/>RESOURCE MARKET · 预算补给站</span>
          <h1>资源市场</h1>
          <p className="room-description">按需购入单卡、架构插件或精简牌组；每件商品限购一次，离开后返回星图。</p>
          <div className="economy-bar">
            <span className="budget-pill" aria-label={`当前预算 ${budget}`}>
              <BudgetIcon size={18}/>
              <strong>预算 {budget}</strong>
            </span>
            <span className="economy-stat">当前卡组 {run.deck.length} 张</span>
            <button type="button" className="primary market-leave-btn" onClick={onLeave}>
              离开市场<ChevronRightIcon size={16}/>
            </button>
          </div>
        </header>
        {!removing && onboardingBanner}

        {!removing ? (
          <>
            <section className="market-section" aria-label="精选卡牌货架">
              <div className="market-section-head">
                <h2>精选卡牌</h2>
                <small>普通/稀有 4 预算 · 史诗 6 预算 · 传说 8 预算</small>
              </div>
              <div className="market-card-grid">
                {inv.cards.map(item => {
                  const affordable = budget >= item.price;
                  const disabled = item.purchased || !affordable;
                  return (
                    <article key={item.index} className={`market-shelf-item ${item.purchased ? 'is-sold' : ''}`}>
                      <button
                        type="button"
                        className="market-card-preview"
                        onClick={() => onInspect({ kind: 'card', defId: item.defId })}
                        aria-label={`查看 ${theme.cards[item.defId]?.name ?? item.defId}`}
                      >
                        <GameCard theme={theme} defId={item.defId} rulesVersion={rv}/>
                      </button>
                      <button
                        type="button"
                        className={`market-buy-btn ${!disabled ? 'primary' : ''}`}
                        disabled={disabled}
                        onClick={() => {
                          sharedSound.play('cardPick');
                          onBuyCard(item.index);
                        }}
                      >
                        {item.purchased
                          ? <><CheckIcon size={15}/>已购入</>
                          : <><BudgetIcon size={15}/>{affordable ? `购买 · ${item.price} 预算` : `预算不足（需 ${item.price}）`}</>}
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>

            <section className="market-section" aria-label="架构插件与删牌服务">
              <div className="market-section-head">
                <h2>插件与服务</h2>
                <small>普通插件 8 预算 · 核心破规插件 12 预算 · 删牌 4 起递增</small>
              </div>
              <div className="market-service-grid">
                {[inv.normalRelic, inv.coreRelic].map((offer, idx) => {
                  if (!offer) {
                    return (
                      <article key={`empty-${idx}`} className="market-service-card is-sold">
                        <span className="service-badge">已售罄</span>
                        <h3>暂无未持有插件</h3>
                        <p>当前卡池中的同类架构插件已全部装配。</p>
                      </article>
                    );
                  }
                  const pres = getRelicPresentation(theme, offer.relicId, rv);
                  const affordable = budget >= offer.price;
                  const disabled = offer.purchased || !affordable;
                  return (
                    <article key={offer.slot} className={`market-service-card ${offer.tier === 'core' ? 'is-core' : ''} ${offer.purchased ? 'is-sold' : ''}`}>
                      <div className="service-card-top">
                        <span className={`service-badge ${offer.tier === 'core' ? 'core' : ''}`}>
                          {offer.tier === 'core' ? <><SparkleIcon size={12}/>核心破规插件</> : '普通架构插件'}
                        </span>
                        <button
                          type="button"
                          className="service-inspect-link"
                          onClick={() => onInspect({ kind: 'relic', relicId: offer.relicId })}
                        >
                          详情
                        </button>
                      </div>
                      <div className="service-relic-row">
                        <span className="service-icon"><RelicIcon size={26}/></span>
                        <div>
                          <h3>{pres?.name ?? offer.relicId}</h3>
                          <p>{pres?.rulesText ?? ''}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`market-buy-btn ${!disabled ? 'primary' : ''}`}
                        disabled={disabled}
                        onClick={() => {
                          sharedSound.play('upgrade');
                          onBuyRelic(offer.slot);
                        }}
                      >
                        {offer.purchased
                          ? <><CheckIcon size={15}/>已装配</>
                          : <><BudgetIcon size={15}/>{affordable ? `购买 · ${offer.price} 预算` : `预算不足（需 ${offer.price}）`}</>}
                      </button>
                    </article>
                  );
                })}

                <article className={`market-service-card service-remove ${inv.removePurchased ? 'is-sold' : ''}`}>
                  <div className="service-card-top">
                    <span className="service-badge">删牌服务</span>
                    <small>已删 {run.cardRemoveCount ?? 0} 次</small>
                  </div>
                  <div className="service-relic-row">
                    <span className="service-icon"><RecycleIcon size={26}/></span>
                    <div>
                      <h3>精简冗余卡牌</h3>
                      <p>从牌组永久移除 1 张非临时牌，与实验室共享递增次数（最低保留 {ECONOMY_MIN_DECK_SIZE} 张）。</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`market-buy-btn ${canRemove ? 'primary' : ''}`}
                    disabled={!canRemove}
                    onClick={() => {
                      setSelectedUid('');
                      setRemoving(true);
                    }}
                  >
                    {inv.removePurchased
                      ? <><CheckIcon size={15}/>本次已使用</>
                      : run.deck.length <= ECONOMY_MIN_DECK_SIZE
                        ? `已达最低 ${ECONOMY_MIN_DECK_SIZE} 张下限`
                        : budget < inv.removePrice
                          ? `预算不足（需 ${inv.removePrice}）`
                          : <><RecycleIcon size={15}/>选择删牌 · {inv.removePrice} 预算</>}
                  </button>
                </article>
              </div>
            </section>
          </>
        ) : (
          <section className="market-remove-picker" aria-label="选择移除的卡牌">
            <p className="muted small">选择 1 张非临时牌永久移除，需消耗 {inv.removePrice} 预算（当前预算 {budget}）。</p>
            <div className="deck-grid camp-deck-grid">
              {removableCards.map(card => (
                <button
                  type="button"
                  key={card.uid}
                  className={`upgrade-choice ${selectedUid === card.uid ? 'selected' : ''}`}
                  aria-pressed={selectedUid === card.uid}
                  onClick={() => setSelectedUid(card.uid)}
                >
                  <GameCard theme={theme} defId={card.defId} upgraded={card.upgraded} labMod={card.labMod} rulesVersion={rv}/>
                  <p>{selectedUid === card.uid ? '已选中 · 等待确认移除' : '点击选择移除'}</p>
                </button>
              ))}
            </div>
            <footer className="camp-actions">
              <span role="status">{selectedCard ? `已选 · ${theme.cards[selectedCard.defId].name}${selectedCard.upgraded ? ' +' : ''}` : '请选择 1 张牌'}</span>
              <button type="button" onClick={() => setRemoving(false)}>返回货架</button>
              <button
                type="button"
                className="primary danger"
                disabled={!selectedUid}
                onClick={() => {
                  sharedSound.play('cardPick');
                  onBuyRemove(selectedUid);
                  setRemoving(false);
                  setSelectedUid('');
                }}
              >
                <RecycleIcon size={16}/>确认移除（-{inv.removePrice} 预算）
              </button>
            </footer>
          </section>
        )}
      </section>
    </main>
  );
}
