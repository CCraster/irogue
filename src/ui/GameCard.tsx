import { formatCard } from '../themes/formatCard';
import { CURRENT_RULES_VERSION, getEffectiveCardDef, getPrimaryBranchForCard } from '../engine';
import type { BoardUnit, CardLabMod, RulesVersion } from '../engine';
import type { ThemePack } from '../themes/types';
import { SwordIcon, HeartIcon, SparkIcon, SparkleIcon, BranchCrestIcon } from './Icons';
import { CardShortEffect } from './CardRulesText';
/** 预览、卡组和奖励共用实体卡面，升级与实验室改造属性统一从引擎读取。 */
export function GameCard({ defId, upgraded = false, labMod, temporaryBattlesLeft, overdraftAmount, theme, cost, unit, lazyArt, rulesVersion = CURRENT_RULES_VERSION }: {
  lazyArt?: boolean; unit?: BoardUnit; defId: string; upgraded?: boolean; labMod?: CardLabMod;
  temporaryBattlesLeft?: number; overdraftAmount?: number; theme: ThemePack; cost?: number; rulesVersion?: RulesVersion;
}) {
  const effectiveLabMod = labMod ?? unit?.labMod;
  const def = getEffectiveCardDef(defId, upgraded, rulesVersion, effectiveLabMod), card = formatCard(theme, defId, upgraded, rulesVersion, effectiveLabMod);
  const rarityLabel = { common: '普通', rare: '稀有', epic: '史诗', legendary: '传说' }[card.rarity];
  const displayedCost = cost ?? def.cost;
  // 临时减费、实验优化和升级减费都以原卡费用为参照，零费也需要显示。
  const baseCost = getEffectiveCardDef(defId, false, rulesVersion).cost;
  const discounted = displayedCost < baseCost;
  const primaryBranch = getPrimaryBranchForCard(def);
  return <article className={`game-card rarity-${card.rarity} ${upgraded ? 'upgraded' : ''} ${effectiveLabMod ? 'has-lab-mod' : ''} ${overdraftAmount ? 'is-overdraft' : ''}`}>
    <div className="card-art">
      <img loading={lazyArt ? 'lazy' : undefined} src={card.artPath} alt="" decoding="async"/>
      <b className={`cost-gem${discounted ? ' discounted' : ''}${overdraftAmount ? ' overdraft' : ''}`}>
        <i className="cost-facets" aria-hidden="true"/>
        <span>{displayedCost}</span>
      </b>
      {(!!def.overload || upgraded || !!effectiveLabMod || temporaryBattlesLeft !== undefined || !!overdraftAmount) && <span className="card-art-badges">
        {!!overdraftAmount && <span className="card-overdraft-badge" title={`透支 ${overdraftAmount} 算力（下回合锁定 ${overdraftAmount} 算力并 +2 负载）`}>透支 {overdraftAmount}</span>}
        {temporaryBattlesLeft !== undefined && <span className="card-temp-badge" title={`临时试用牌，还可使用 ${temporaryBattlesLeft} 战`}>临时 {temporaryBattlesLeft}战</span>}
        {!!effectiveLabMod && <span className="card-lab-badge" title={card.labModLabel}>{effectiveLabMod.kind === 'cost_minus_1' ? '优-1' : effectiveLabMod.keyword === 'rush' ? '注·突袭' : '注·嘲讽'}</span>}
        {!!def.overload && <span className="card-overload-badge" title={`过载 ${def.overload}：下回合锁定 ${def.overload} 点算力`} aria-label={`过载 ${def.overload}`}>+{def.overload}</span>}
        {upgraded && <span className="card-upgrade-badge" aria-hidden="true"><SparkleIcon size={9}/>+</span>}
      </span>}
      <span className="card-type">
        {primaryBranch && <span className="card-branch-crest" title={`构筑分支 · ${primaryBranch}`} aria-label={primaryBranch}><BranchCrestIcon branch={primaryBranch} size={11}/></span>}
        <span className="card-type-label">{card.accentTag}</span>
      </span>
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
