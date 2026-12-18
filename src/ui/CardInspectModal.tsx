import { getThemePack } from '../themes/registry';
import { sharedSound } from '../renderer/Sound';
import { voiceTextsForRole } from '../renderer/VoicePlayer';
import type { EnemyIntent } from '../engine/ai';
import { useEffect, useState } from 'react';
import { formatCard, getHeroClassPresentation, getRelicPresentation } from '../themes/formatCard';
import { MicroButton } from './MicroButton';
import { StarIcon, CheckIcon, RelicIcon } from './Icons';
import { GameCard } from './GameCard';
import { CardRulesText } from './CardRulesText';
import type { ThemePack, KnowledgeEntry } from '../themes/types';
import type { LearningProgress } from '../themes/learningStore';
import { BOSS_VARIANTS_BY_ID, CURRENT_RULES_VERSION, getEffectiveCardDef, getHeroPowerCost, getRulesVersion, hasSystemLoad, ENCOUNTERS_BY_ID, type BattleState, type HeroClassId, type LoadoutId, type RulesVersion } from '../engine';
import { knowledgeFor, type Inspection, type MarkKnowledge } from './state';
import { Modal } from './Modal';
export function LearningActions({ id, progress, onMark, reset = false }: { id: string; progress: LearningProgress; onMark: MarkKnowledge; reset?: boolean }) {
  const mastered = progress[id] === 'mastered', review = progress[id] === 'review';
  return <div className="learning-actions">
    <button aria-pressed={review} onClick={() => onMark(id, review ? 'seen' : 'review')}>
      <StarIcon size={16}/>待复习
    </button>
    <button className="mastery-button" aria-pressed={mastered} onClick={() => onMark(id, mastered ? 'seen' : 'mastered')}>
      <CheckIcon size={16}/><span>{!mastered && <span className="mastery-prefix">标记</span>}已掌握</span>
    </button>
    {reset && <button onClick={() => onMark(id, 'unseen')}>重置</button>}
  </div>;
}
export function KnowledgeDetail({ entry, theme, onRelated }: { entry: KnowledgeEntry; theme: ThemePack; onRelated?: (id: string) => void }) {
  const domain = theme.knowledgeDomains.find(d => d.id === entry.domainId);
  return <article className="knowledge-detail">
    <header className="knowledge-heading">
      <span className="eyebrow">2 分钟架构原理</span>
      <span className="tag" style={{ color: domain?.color }}>{domain?.name}</span>
      <span className="tag">{entry.badge}</span>
    </header>
    <h2>{entry.title}</h2>
    <section><h3>1. 一句话本质</h3><p className="one-liner">{entry.oneLiner}</p></section>
    <section><h3>2. 没有它会出什么事</h3><p>{entry.painPoint}</p></section>
    <section><h3>3. 核心工作原理</h3><ol>{entry.workingPrinciple.map(step => <li key={step}>{step}</li>)}</ol></section>
    <section><h3>4. 选型权衡与常见踩坑</h3><ul>{entry.tradeoffsAndPitfalls.map(item => <li key={item}>{item}</li>)}</ul></section>
    <section><h3>5. Go 实战核心片段</h3><p>{entry.goPracticeTip}</p>{entry.codeSnippet && <><div className="code-heading">GO · 实战片段<small>标准库按需导入</small></div><pre tabIndex={0}><code>{entry.codeSnippet}</code></pre></>}</section>
    <nav className="related-knowledge knowledge-related" aria-label="延伸关联词条">{entry.relatedIds.map(id => <button className="related-chip" key={id} onClick={() => onRelated?.(id)}>{theme.knowledgeEntries[id].title}</button>)}</nav></article>;
}
export function CardInspectModal({ target, theme: base, classId = 'concurrency', loadoutId, encounterId, progress, onMark, onClose, onRelated, initialHeroQuip, enemyIntent, battle, rulesVersion, muted = sharedSound.isMuted() }: { muted?: boolean; battle?: BattleState; rulesVersion?: RulesVersion; enemyIntent?: EnemyIntent; initialHeroQuip?: string; onRelated?: (id: string) => void; target: Inspection; theme: ThemePack; classId?: HeroClassId; loadoutId?: LoadoutId; encounterId: string; progress: LearningProgress; onMark: MarkKnowledge; onClose: () => void }) {
  const theme = getThemePack(base.id);
  const rv: RulesVersion = rulesVersion ?? (battle ? getRulesVersion(battle) : CURRENT_RULES_VERSION);
  const activeLoadoutId = loadoutId ?? battle?.playerLoadoutId;
  const bossVariant = battle?.bossVariantId ? BOSS_VARIANTS_BY_ID[battle.bossVariantId] : undefined;
  const [quip, setQuip] = useState<string | null>(null), [tapCount, setTapCount] = useState(0);
  const [relatedId, setRelatedId] = useState<string | null>(null);
  useEffect(() => { setRelatedId(null); setQuip(null); setTapCount(0); }, [target]);
  const id = relatedId ?? (target.kind === 'hero' && target.side === 'player' ? theme.heroClasses[classId].knowledgeId : knowledgeFor(target, theme, encounterId)), entry = theme.knowledgeEntries[id];
  const card = target.kind === 'card' ? formatCard(theme, target.defId, target.upgraded, rv, target.labMod) : undefined;
  const def = target.kind === 'card' ? getEffectiveCardDef(target.defId, target.upgraded, rv, target.labMod) : undefined;
  const relic = target.kind === 'relic' ? getRelicPresentation(theme, target.relicId, rv) : undefined;
  const hero = target.kind === 'hero' ? target.side === 'player' ? getHeroClassPresentation(theme, classId, rv, activeLoadoutId) : theme.encounters[encounterId] : undefined;
  const role = target.kind === 'hero' && target.side === 'player' ? classId : encounterId;
  const clips = hero ? voiceTextsForRole(role) : [];
  const audio = sharedSound.getSettings();
  const canListen = clips.length > 0 && audio.voiceEnabled && !!audio.voiceVolume && !muted && sharedSound.supportsAudio();
  const tapLabel = canListen ? '轻拍头像听台词' : '轻拍头像看台词';
  useEffect(() => () => { if (target.kind === 'hero') sharedSound.stopVoice(); }, [target]);
  const nextQuip = () => {
    if (target.kind !== 'hero' || !hero) return;
    // 两个入口共用当前角色的完整录音顺序，从战场上一次点按的台词继续。
    const lines = clips.length ? clips : hero.tapQuips ?? [];
    const start = initialHeroQuip ? lines.indexOf(initialHeroQuip) + 1 : 0;
    if (!lines.length) return;
    const next = lines[(start + tapCount) % lines.length];
    sharedSound.playVoiceText(role, next, 'tap', () => setQuip(next));
    setTapCount(v => v + 1);
  };
  const name = relatedId ? entry.title : card?.name ?? relic?.name ?? hero?.name ?? entry.title;
  const enemy = target.kind === 'hero' && target.side === 'enemy' ? ENCOUNTERS_BY_ID[encounterId] : undefined;
  const player = target.kind === 'hero' && target.side === 'player' ? getHeroClassPresentation(theme, classId, rv, activeLoadoutId) : undefined;
  const liveEnemy = enemy && battle?.encounterId === encounterId ? battle.enemy : undefined;
  const livePlayerCost = player && battle ? getHeroPowerCost(battle, 'player') : 2;
  const enemyTag = enemy?.tier === 'boss' ? '首领技能' : enemy?.tier === 'elite' ? '精英技能' : '敌方技能';
  const hint = card?.analogy ?? relic?.analogy;
  const rarity = card && ({ common: '普通', rare: '稀有', epic: '史诗', legendary: '传说' } as const)[card.rarity];
  return <Modal title={name} onClose={onClose} className="inspect-panel">
    <div className="inspect-body" key={id}>
      {!relatedId && target.kind !== 'knowledge' && <section className="rules-card" data-kind={target.kind}>
        <div className="inspect-visual">
          {target.kind === 'card' && <GameCard defId={target.defId} upgraded={target.upgraded} labMod={target.labMod} theme={theme} rulesVersion={rv}/>}
          {relic && <RelicIcon size={62}/>}
          {hero && <MicroButton className="inspect-portrait" aria-label={tapLabel} feedback=""
            sound={player ? 'cardPick' : 'uiClick'} onClick={nextQuip}>
            <img src={hero.avatarPath} alt={hero.name}/><span>{tapLabel}</span>
          </MicroButton>}
        </div>
        <div className="inspect-summary">
          <div className="inspect-meta">
            <span className="tag">{card?.accentTag ?? (relic ? theme.terminology.relicName : player?.title ?? enemyTag)}</span>
            {def && <>
              <span>{rarity} · {def.type === 'unit' ? theme.terminology.unitTypeName : theme.terminology.spellTypeName}</span>
              <span>{def.cost} {theme.terminology.energyName}</span>
              {def.type === 'unit' && <span>{def.attack} 攻击 / {def.health} 生命</span>}
            </>}
            {enemy && <>
              <span>{liveEnemy ? `${liveEnemy.hp}/${liveEnemy.maxHp}` : enemy.maxHp} {theme.terminology.hpName}</span>
              <span>{liveEnemy ? `当前护甲 ${liveEnemy.armor}` : '初始护甲 0'}</span>
              <span>{liveEnemy ? (liveEnemy.heroPowerCooldownLeft > 0 ? `冷却剩余 ${liveEnemy.heroPowerCooldownLeft} 回合` : '技能就绪') : `技能冷却 ${enemy.heroPowerCooldown} 回合`}</span>
            </>}
            {player && <span>{livePlayerCost < 2 ? `当前消耗 ${livePlayerCost} 算力（已减免）· 每回合一次` : `技能消耗 ${livePlayerCost} 算力 · 每回合一次`}</span>}
          </div>
          <div className="inspect-effect">
            {hero && <strong>{hero.heroPowerName}</strong>}
            {card && def ? <CardRulesText theme={theme} rulesText={card.rulesText} keywords={def.keywords}/> : (relic?.rulesText ?? hero?.heroPowerDesc)}
          </div>
          {def && def.keywords.length > 0 && <div className="inspect-keywords">
            {def.keywords.map(k => <span key={k}><b>{theme.terminology.keywords[k].label}</b>{theme.terminology.keywords[k].shortDesc}</span>)}
          </div>}
          {player && <p className="hero-mechanics">专属插件 · {theme.relics[player.starterRelicId].name}</p>}
          {player && hasSystemLoad({ rulesVersion: rv }) && <p className="hero-mechanics">高负载 · {player.loadTrait.name}：{player.loadTrait.fullDesc}</p>}
          {enemy?.hasPhaseTwo && enemyIntent?.kind !== 'phase2' &&
            <p className="hero-mechanics">二阶段 · {theme.encounters[encounterId].phaseTwoDesc}</p>}
          {enemy && bossVariant &&
            <p className="hero-mechanics">{bossVariant.badge} · {bossVariant.detail}</p>}
        </div>
        {enemy && enemyIntent && <div className="enemy-intent-detail">
          <strong>{enemyIntent.kind === 'phase2' ? '当前预警' : '下回合意图'} · {enemyIntent.label}</strong>
          <span>{enemyIntent.detail}</span>
        </div>}
        {hero && <div className="hero-tap-detail">
          <p role="status">{quip ?? initialHeroQuip ?? hero.tapQuips?.[0] ?? hero.name}</p>
          {clips.length > 1 && <button className="inspect-more-lines" onClick={nextQuip}>更多台词</button>}
        </div>}
        {hint && <aside className="inspect-notes">{hint}{card && <q>{card.flavorText}</q>}</aside>}
      </section>}
      <KnowledgeDetail entry={entry} theme={theme} onRelated={onRelated ?? setRelatedId}/>
      <LearningActions id={id} progress={progress} onMark={onMark}/>
    </div>
  </Modal>;
}
