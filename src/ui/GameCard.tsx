import { formatCard } from '../themes/formatCard';
import { getEffectiveCardDef } from '../engine';
import type { BoardUnit } from '../engine';
import type { ThemePack } from '../themes/types';
import { SwordIcon, HeartIcon, SparkIcon, SparkleIcon } from './Icons';
import { CardShortEffect } from './CardRulesText';
/** 预览、卡组和奖励共用实体卡面，升级属性从引擎读取。 */
export function GameCard({ defId, upgraded = false, theme, cost, unit, lazyArt }: { lazyArt?: boolean; unit?: BoardUnit; defId: string; upgraded?: boolean; theme: ThemePack; cost?: number }) {
  const def = getEffectiveCardDef(defId, upgraded), card = formatCard(theme, defId, upgraded);
  const rarityLabel = { common: '普通', rare: '稀有', epic: '史诗', legendary: '传说' }[card.rarity];
  const displayedCost = cost ?? def.cost;
  // 临时减费和升级减费都以原卡费用为参照，零费也需要显示。
  const discounted = displayedCost < (upgraded ? getEffectiveCardDef(defId, false).cost : def.cost);
  return <article className={`game-card rarity-${card.rarity} ${upgraded ? 'upgraded' : ''}`}>
    <div className="card-art">
      <img loading={lazyArt ? 'lazy' : undefined} src={card.artPath} alt="" decoding="async"/>
      <b className={`cost-gem${discounted ? ' discounted' : ''}`}>
        <i className="cost-facets" aria-hidden="true"/>
        <span>{displayedCost}</span>
      </b>
      {(!!def.overload || upgraded) && <span className="card-art-badges">
        {!!def.overload && <span className="card-overload-badge" title={`过载 ${def.overload}：下回合锁定 ${def.overload} 点算力`} aria-label={`过载 ${def.overload}`}>+{def.overload}</span>}
        {upgraded && <span className="card-upgrade-badge" aria-hidden="true"><SparkleIcon size={9}/>+</span>}
      </span>}
      <span className="card-type">{card.accentTag}</span>
      <span className="rarity-gem" title={`${rarityLabel}卡牌`} aria-label={`${rarityLabel}卡牌`}><i/></span>
    </div>
    <h3>{card.name}{upgraded && ' +'}</h3>
    <div className="card-effect-box">
      <p><CardShortEffect text={card.shortEffect}/></p>
      {upgraded && <small className="upgrade-note">{card.upgradeSummary}</small>}
    </div>
    <footer className={def.type === 'unit' ? 'is-unit' : 'is-spell'}>{def.type === 'unit' ? <>
      <span className="card-attack"><SwordIcon size={14}/>{unit?.attack ?? def.attack}</span>
      <span className="card-health"><HeartIcon size={14}/>{unit?.health ?? def.health}</span>
    </> : <span className="card-spell-tag"><SparkIcon size={14}/>{theme.terminology.spellTypeName}</span>}</footer>
  </article>;
}
