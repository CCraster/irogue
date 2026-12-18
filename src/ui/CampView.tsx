import { MicroButton } from './MicroButton';
import { formatCard } from '../themes/formatCard';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { getAscensionRules, getRulesVersion, getUpgradeSummary, MIN_DECK_SIZE, type RulesVersion, type RunState } from '../engine';
import type { ThemePack } from '../themes/types';
import { sharedSound } from '../renderer/Sound';
import { Scene } from './Scene';
import { Modal } from './Modal';
import { GameCard } from './GameCard';
import { CardRulesText } from './CardRulesText';
import { CampFireIcon, HeartIcon, UpgradeAnvilIcon, RecycleIcon, ChevronRightIcon, StatChangeIcon } from './Icons';

const FORGE_QUIPS = [
  '锤声清脆 · 好架构也需要反复锻造',
  '炉温正稳 · 把核心牌敲成金卡最划算',
  '火星四溅 · 删掉一张废牌比多抓两张更香',
  '热修复散热中 · 歇口气再冲下一层',
  '听这回响 · 刚才那锤顺便消了点技术债',
  '锻造炉提示：减费升级往往最改节奏',
  '炉芯温度 99.99% 稳定 · 随时可以开锤',
  '别敲太猛，火花快溅到卡背上了',
] as const;

export function CampView({ run, theme, quality, onHeal, onUpgrade, onRemove, onSkip }: {
  run: RunState; theme: ThemePack; quality: 'high' | 'eco'; onHeal: () => void; onUpgrade: (uid: string) => void; onRemove: (uid: string) => void; onSkip?: () => void;
}) {
  const [mode, setMode] = useState<'choose' | 'upgrade' | 'remove'>('choose'), [selected, setSelected] = useState('');
  const [confirmSkip, setConfirmSkip] = useState(false);
  const screenRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // 切换营地抉择与升级/下线卡组列表时回到顶部，避免保留旧滚动位置。
    screenRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [mode]);
  const rv = getRulesVersion(run);
  const zeroDowntime = run.challengeMode === 'zero_downtime';
  const full = run.playerHp === run.playerMaxHp;
  const upgradable = run.deck.filter(card => !card.upgraded && card.temporaryBattlesLeft === undefined);
  const removable = run.deck.filter(card => card.temporaryBattlesLeft === undefined);
  const cards = mode === 'remove' ? removable : upgradable;
  const heal = zeroDowntime ? 0 : getAscensionRules(run.ascensionLevel ?? 0, rv).campHeal, canRemove = run.deck.length > MIN_DECK_SIZE && removable.length > 0;
  const nextHp = Math.min(run.playerMaxHp, run.playerHp + heal);
  const hpPct = Math.round((run.playerHp / Math.max(1, run.playerMaxHp)) * 100);
  const nextHpPct = Math.round((nextHp / Math.max(1, run.playerMaxHp)) * 100);
  const chooseMode = (next: typeof mode) => { setSelected(''); setMode(next); };

  const selectedCard = cards.find(card => card.uid === selected);
  const hero = theme.heroClasses[run.classId ?? 'concurrency'];
  return <main ref={screenRef} className="room-screen camp-room" data-full={full}>
    <Scene image={theme.scenes.campBg} quality={quality} kind="camp"/>
    <section className="room-content">
      <header className="camp-hero-header">
        <img className="camp-architect" src={hero.bodyArtPath ?? hero.avatarPath} alt=""/>
        <span className="eyebrow"><CampFireIcon/>A MOMENT OF STABILITY</span>
        <MicroButton className="core-forge" aria-label="敲击核心锻造炉" feedback={FORGE_QUIPS} persistKey="camp-forge" sound="upgrade">
          <span className="forge-core">
            <i className="forge-halo-ring" aria-hidden="true"/>
            <UpgradeAnvilIcon size={34}/>
            {quality === 'high' && <span className="forge-idle" aria-hidden="true"><i/><i/><i/><i/><i/></span>}
          </span>
          <span>核心锻造炉</span>
        </MicroButton>
        <h1>调优营地</h1>
        <p className="room-description">修复可用性、锻造金卡，或清理技术债。每次驻足选择一项。</p>
      </header>
      {mode === 'choose' ? <div className="decision-grid camp-choices">
        <button className="decision-card camp-altar camp-card-restore" disabled={zeroDowntime && (upgradable.length > 0 || canRemove || !onSkip)} onClick={() => {
          if (zeroDowntime) {
            if (!upgradable.length && !canRemove && onSkip) setConfirmSkip(true);
            return;
          }
          if (full) { setConfirmSkip(true); return; }
          onHeal();
          sharedSound.play('heal');
          sharedSound.playCue('knight', 'camp_heal_1', 'event');
        }}>
          <span className="altar-emblem"><HeartIcon size={36}/></span>
          <span className="eyebrow">{zeroDowntime ? 'ZERO DOWNTIME · 禁回血' : 'RESTORE · 稳定维护'}</span>
          <h2>{zeroDowntime ? (!upgradable.length && !canRemove && onSkip ? '跳过整备' : '禁止恢复生命') : full ? '跳过整备' : '热修复恢复'}</h2>
          <strong>{zeroDowntime ? (!upgradable.length && !canRemove && onSkip ? '无可用升级或移除 · 跳过营地继续征程' : '零停机挑战已禁用英雄回血') : full ? '可用性已满 · 放弃本次营地机会' : `恢复 ${Math.min(heal, run.playerMaxHp - run.playerHp)} 点可用性`}</strong>
          <div className="camp-hp-meter" aria-hidden="true">
            <span className="camp-hp-preview" style={{ width: `${nextHpPct}%` }}/>
            <span className="camp-hp-current" style={{ width: `${hpPct}%` }}/>
          </div>
          <p>{zeroDowntime ? (!upgradable.length && !canRemove && onSkip ? '点击确认直接返回星图（不恢复生命）' : '请选择右侧架构升级或重构下线') : `${run.playerHp} 至 ${nextHp} / ${run.playerMaxHp}`}</p>
        </button>
        <button className="decision-card camp-altar camp-card-forge" disabled={!upgradable.length} onClick={() => chooseMode('upgrade')}>
          <span className="altar-emblem"><UpgradeAnvilIcon size={36}/></span>
          <span className="eyebrow">FORGE · 金卡觉醒</span>
          <h2>架构升级 +</h2>
          <strong>选择一张牌锻造成金卡</strong>
          <span className="altar-metric-chip">{upgradable.length} 张可锻造</span>
          <p>强化攻血属性或降低算力消耗，解锁金卡扫光特效</p>
        </button>
        <button className="decision-card camp-altar camp-card-refactor" disabled={!canRemove} title={canRemove ? '自选移除一张卡牌' : '卡组已达最小规模 8 张'} onClick={() => chooseMode('remove')}>
          <span className="altar-emblem"><RecycleIcon size={36}/></span>
          <span className="eyebrow">REFACTOR · 精简循环</span>
          <h2>重构下线 · 清理技术债</h2>
          <strong>浏览卡组，自选移除 1 张牌</strong>
          <span className="altar-metric-chip">{canRemove ? `当前 ${run.deck.length} 张` : '已达最小规模 8 张'}</span>
          <p>{canRemove ? '剔除低效旧牌，提升核心关键牌上手概率' : '卡组已达最小规模 8 张，无需继续缩减'}</p>
        </button>
      </div> : <>
        <p className="muted small camp-instruction">{mode === 'upgrade' ? '选择卡牌，对照升级后的实际属性。' : '选择准备下线的卡牌；确认后本次营地结束。'}</p>
        <div className="deck-grid camp-deck-grid">{cards.map(card => {
          const upgraded = formatCard(theme, card.defId, true, rv, card.labMod), upgrade = getUpgradeSummary(card.defId, rv);
          const addedKeywords = upgrade.after.keywords.filter(k => !upgrade.before.keywords.includes(k));
          const hasMechUpgrade = upgrade.mechanismChanges.length > 0;
          return <button className={`upgrade-choice ${selected === card.uid ? 'selected' : ''}`} key={card.uid} aria-pressed={selected === card.uid} onClick={e => {
            setSelected(card.uid);
            e.currentTarget.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }}>
            <GameCard theme={theme} defId={card.defId} upgraded={card.upgraded} labMod={card.labMod} rulesVersion={rv}/>
            {mode === 'upgrade' ? <p>
              <b>{upgraded.upgradeSummary}</b>
              <span className="camp-upgrade-effect">{upgrade.after.type === 'spell' || hasMechUpgrade
                ? <CardRulesText theme={theme} rulesText={upgraded.rulesText} keywords={upgrade.after.keywords} compact/>
                : <>
                  {upgrade.before.cost !== upgrade.after.cost && <span>算力 {upgrade.before.cost}<StatChangeIcon/>{upgrade.after.cost}</span>}
                  <span>攻击 {upgrade.before.attack}<StatChangeIcon/>{upgrade.after.attack}</span>
                  <span>生命 {upgrade.before.health}<StatChangeIcon/>{upgrade.after.health}</span>
                  {addedKeywords.length > 0 && <span>新增 {addedKeywords.map(k => theme.terminology.keywords[k].label).join('、')}</span>}
                </>}</span>
            </p> : <p>{selected === card.uid ? '已选中 · 等待确认下线' : '点击选择下线'}</p>}
          </button>;
        })}</div>
        <footer className="camp-actions">
          <span role="status">{selectedCard ? `已选 · ${theme.cards[selectedCard.defId].name}${selectedCard.upgraded ? ' +' : ''}` : '请选择一张牌'}</span>
          <button onClick={() => chooseMode('choose')}>返回营地抉择</button>
          <button className={`primary forge-button ${mode === 'remove' ? 'danger' : ''}`} disabled={!selected} onClick={() => {
            if (mode === 'remove') { sharedSound.play('cardPick'); onRemove(selected); return; }
            onUpgrade(selected);
          }}>{mode === 'upgrade' ? <UpgradeAnvilIcon/> : <RecycleIcon/>}{mode === 'upgrade' ? '确认架构升级 +' : `确认下线 · 卡组将剩 ${run.deck.length - 1} 张`}</button>
        </footer>
      </>}
      {confirmSkip && <Modal compact title="跳过本次整备？" onClose={() => setConfirmSkip(false)}>
        <div className="inspect-body">
          <p>{zeroDowntime ? '零停机挑战禁用回血，且当前牌组没有可升级或可移除的卡牌。确认后将直接返回星图。' : '可用性已满。离开后将放弃本次升级或移除卡牌的机会。'}</p>
          <div className="confirm-actions">
            <button className="primary" onClick={() => setConfirmSkip(false)}>继续整备</button>
            <button onClick={() => { setConfirmSkip(false); (zeroDowntime && onSkip ? onSkip : onHeal)(); }}>确认离开</button>
          </div>
        </div>
      </Modal>}
    </section>
  </main>;
}

/** 升级已写入征程。只展示结果，跳过和刷新都沿用已提交的牌组。 */
export function ForgeResult({ defId, theme, rulesVersion = 0, skip }: { defId: string; theme: ThemePack; rulesVersion?: RulesVersion; skip: () => void }) {
  const { before, after, mechanismChanges } = getUpgradeSummary(defId, rulesVersion);
  const card = formatCard(theme, defId, true, rulesVersion);
  const arrow = <ChevronRightIcon size={14}/>;
  const delta = mechanismChanges.length > 0
    ? <>{card.upgradeSummary}</>
    : after.type === 'unit'
      ? <>攻击 {before.attack}{arrow}{after.attack}　生命 {before.health}{arrow}{after.health}{after.fsmEngine ? '　完成护甲 +2' : ''}</>
      : <>{before.cost !== after.cost && <>算力 {before.cost}{arrow}{after.cost}　</>}{card.upgradeSummary.replace(/^算力 -\d+(\s*·\s*)?/, '')}</>;
  useEffect(() => {
    const strike = setTimeout(() => { sharedSound.play('upgrade'); sharedSound.haptic('heavy'); }, 212);
    return () => clearTimeout(strike);
  }, []);
  return <section className="forge-result" style={{ backgroundImage: 'url(' + theme.scenes.campBg + ')' }}>
    <div className="forge-focus" aria-hidden="true">
      <GameCard theme={theme} defId={defId} rulesVersion={rulesVersion}/>
      <GameCard theme={theme} defId={defId} upgraded rulesVersion={rulesVersion}/>
      <div className="forge-hammer"><UpgradeAnvilIcon size={80}/></div>
      <div className="forge-burst">{Array.from({ length: 18 }, (_, i) =>
        <i key={i} style={{ '--spark-angle': (i * 20) + 'deg' } as CSSProperties}/>)}</div>
    </div>
    <div role="status"><span className="forge-caption">架构升级完成</span><strong>{card.name} +</strong>{delta}</div>
    <button autoFocus aria-label="跳过锻造演出" onClick={skip}/>
  </section>;
}
