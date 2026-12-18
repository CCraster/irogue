import { archive } from '../themes/backend-cyber/archive';
import { loadVoiceManifest, voiceCues, voiceLine } from '../renderer/VoicePlayer';
import { sharedSound } from '../renderer/Sound';
import { useEffect, useRef, useState } from 'react';
import { CAMPAIGNS, CURRENT_RULES_VERSION, ENCOUNTERS_BY_ID, getAscensionRules, CARDS_BY_ID, ENCOUNTERS, HERO_CLASS_IDS, getEffectiveCardDef, type HeroClassId } from '../engine';
import { GALLERY_IDS, type Collection } from '../themes/collectionStore';
import type { ThemePack } from '../themes/types';
import { formatCard, getHeroClassPresentation, getRelicPresentation } from '../themes/formatCard';
import { Modal } from './Modal';
import { GameCard } from './GameCard';
import { CardRulesText } from './CardRulesText';
import { VolumeOnIcon, RelicIcon, CodexIcon, GalleryCardsIcon, BossCrownIcon, SparkIcon } from './Icons';
import { ToggleSwitch } from './ToggleSwitch';
import './gallery.css';

interface GalleryProps {
  theme: ThemePack;
  collection: Collection;
  voice: boolean;
  onKnowledge: (id: string) => void;
  onClose: () => void;
}

const rarities = { common: '普通', rare: '稀有', epic: '史诗', legendary: '传说' };
const factions = { swarm: '并发调度', defense: '高可用容灾', control: '精准运维', neutral: '中立', enemy: '敌方专属' };
const tabs = [
  { id: 'cards', label: '卡牌图鉴', Icon: GalleryCardsIcon },
  { id: 'relics', label: '架构插件', Icon: RelicIcon },
  { id: 'encounters', label: '英雄与首领', Icon: BossCrownIcon },
] as const;
// 旧版征程的死锁纠缠体保留完整档案，当前版本的收集进度只统计四幕可遇见的角色。
const chapters = new Map<string, number>();
for (const c of CAMPAIGNS) {
  for (const id of [...Object.values(c.encounterByLayer), ...c.regularEncounterIds]) {
    if (!chapters.has(id)) chapters.set(id, c.order);
  }
}
const groups = [
  { label: '我方阵营', roles: ['knight', ...HERO_CLASS_IDS, 'system'] },
  { label: '关底首领', roles: ENCOUNTERS.filter(e => e.tier === 'boss').map(e => e.id) },
  { label: '前线遭遇', roles: ENCOUNTERS.filter(e => e.tier !== 'boss').map(e => e.id) },
];

export function filterCards(theme: ThemePack, query: string, faction: string, cost: string, rarity: string) {
  return GALLERY_IDS.cards.filter(id => {
    const def = getEffectiveCardDef(id, false, CURRENT_RULES_VERSION), card = formatCard(theme, id, false, CURRENT_RULES_VERSION);
    const group = def.archetype === 'starter' || def.archetype === 'data' ? 'neutral' : def.archetype;
    return (!faction || group === faction) && (!cost || String(Math.min(5, def.cost)) === cost)
      && (!rarity || card.rarity === rarity)
      && [card.name, card.rulesText, card.accentTag].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  });
}

function Chips({ label, options, value, change }: {
  label: string; options: Record<string, string>; value: string; change: (v: string) => void;
}) {
  return <div className="archive-chips" role="group" aria-label={label}><small>{label}</small>
    {['', ...Object.keys(options)].map(id => <button key={id} aria-pressed={value === id}
      onClick={() => change(id)}>{id ? options[id] : '全部'}</button>)}
  </div>;
}

export function roleInfo(theme: ThemePack, id: string) {
  const encounter = theme.encounters[id], hero = HERO_CLASS_IDS.find(key => key === id);
  if (encounter) return { name: encounter.name, avatar: encounter.avatarPath, body: encounter.bodyArtPath,
    subtitle: chapters.has(id) ? encounter.stageLabel : '旧版战役', power: encounter.heroPowerDesc, knowledgeId: encounter.postBattleInsight.knowledgeId };
  if (hero) {
    const role = getHeroClassPresentation(theme, hero, CURRENT_RULES_VERSION);
    return { name: role.title, avatar: role.avatarPath, body: role.bodyArtPath, subtitle: role.name, power: role.heroPowerDesc, knowledgeId: role.knowledgeId };
  }
  return id === 'knight'
    ? { name: '地鼠骑士', avatar: theme.scenes.homeKnight, body: theme.scenes.homeKnight, subtitle: '深渊向导' }
    : { name: '机房中枢系统', avatar: theme.scenes.logoEmblem, body: theme.scenes.logoEmblem, subtitle: '系统播报' };
}

function RoleProfile({ id, theme }: { id: string; theme: ThemePack }) {
  const info = roleInfo(theme, id), enemy = ENCOUNTERS_BY_ID[id];
  const heroId = HERO_CLASS_IDS.find(key => key === id) as HeroClassId | undefined;
  const loadTrait = heroId ? theme.heroClasses[heroId].loadTrait : null;
  const chapter = chapters.get(id);
  return <>
    <h3><img alt="" src={info.avatar}/>{info.subtitle}</h3>
    <div className="archive-stats">
      {chapter && <b>第 {chapter} 幕</b>}
      {enemy ? <>
        {chapter && <b>{enemy.tier === 'boss' ? '首领' : enemy.tier === 'elite' ? '精英' : '普通'}</b>}
        <b>初始可用性 {enemy.maxHp}</b><b>技能冷却 {enemy.heroPowerCooldown} 回合</b>
        {enemy.phaseTwoHpThreshold && <b>二阶段 ≤ {enemy.phaseTwoHpThreshold}</b>}
      </> : info.power && <b>初始可用性 {getAscensionRules(0).playerMaxHp}</b>}
    </div>
    <blockquote>{archive[id]}</blockquote>
    {info.power && <p>{info.power}</p>}
    {loadTrait && <p><strong>高负载特性 · {loadTrait.name}：</strong>{loadTrait.fullDesc}</p>}
    {enemy?.hasPhaseTwo && <p>{theme.encounters[id].phaseTwoDesc}</p>}
  </>;
}

const cueLabels: Record<string, string> = {
  intro: '登场', select: '出征', skill: '技能', phase2: '二阶段', lowHp: '残血', heavyHit: '重击',
  sit: '战局', tac: '战术', banter: '回应', victory: '胜利', leg: '传说指令', quip: '闲聊', camp: '营地',
  emote: '互动', tease: '连点', frenzy: '连点', legendary: '开箱',
};
export function auditionLines(id: string, role: string) {
  const entries = CARDS_BY_ID[id]
    ? [['card', id, '登场'], ['card_atk', id, '攻击短呼'], [role, id.replace(/^spell_/, 'leg_').replace(/_\d+$/, ''), '登场']]
    : voiceCues(id).map(cue => [id, cue, cueLabels[cue.split('_')[0]] ?? (id === 'system' ? '系统提示' : '互动')]);
  return entries.flatMap(([owner, cue, label]) => {
    const line = voiceLine(owner, cue);
    return line ? [{ owner, cue, label, ...line }] : [];
  });
}

function Audition({ id, theme, enabled, onRead }: { id: string; theme: ThemePack; enabled: boolean; onRead?: () => void }) {
  const [role, setRole] = useState('concurrency');
  const [ready, setReady] = useState(!!voiceLine('knight', '1'));
  const [failed, setFailed] = useState(false), [current, setCurrent] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    let active = true;
    if (!ready) void loadVoiceManifest().then(ok => {
      if (active) { setReady(ok); setFailed(!ok); }
    });
    return () => { active = false; };
  }, [ready]);
  useEffect(() => () => { clearTimeout(timer.current); sharedSound.stopCue('tap'); }, [role, enabled]);
  const read = onRead && <button onClick={() => {
    sharedSound.stopCue('tap'); clearTimeout(timer.current); setCurrent(''); onRead();
  }}><CodexIcon size={16}/>查看关联后端原理</button>;
  if (!ready) return <>{read}<p>{failed ? '台词暂时无法载入' : '正在读取台词…'}</p></>;
  const lines = auditionLines(id, role);
  if (!lines.length) return read;
  const canPlay = enabled && sharedSound.supportsAudio();
  return <>{read}<div className="archive-voices">
    <h4>台词试听 · {lines.length}</h4>
    {!canPlay && <small>当前仅显示文字，可在声音与角色语音开启后试听。</small>}
    {lines.some(line => line.cue.startsWith('leg_') && line.owner !== id) && <div className="archive-tabs">
      {HERO_CLASS_IDS.map(key => <button key={key} aria-pressed={key === role}
        onClick={() => { setCurrent(''); setRole(key); }}>{theme.heroClasses[key].title}</button>)}
    </div>}
    {lines.map(line => {
      const key = line.owner + '/' + line.cue;
      return <button key={key} className="archive-line" data-cue={key} aria-pressed={current === key} disabled={!canPlay}
        onClick={() => {
          clearTimeout(timer.current);
          setCurrent(key);
          sharedSound.unlockSync();
          sharedSound.stopCue('tap');
          const reset = (ms: number) => {
            clearTimeout(timer.current);
            timer.current = setTimeout(() => setCurrent(''), ms);
          };
          reset(1100);
          sharedSound.playCue(line.owner, line.cue, 'tap', duration => reset(duration ?? line.durationMs ?? 2000));
        }}>
        <VolumeOnIcon size={16}/><small>{CARDS_BY_ID[id] && '试听'}{line.label}</small><span>{line.text}</span>
      </button>;
    })}
  </div></>;
}

export default function GalleryModal({ theme, collection, voice, onKnowledge, onClose }: GalleryProps) {
  const [tab, setTab] = useState<keyof Collection>('cards');
  const [all, setAll] = useState(false), [query, setQuery] = useState('');
  const [faction, setFaction] = useState(''), [cost, setCost] = useState(''), [rarity, setRarity] = useState('');
  const [selected, select] = useState(''), [gold, setGold] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const cards = filterCards(theme, query, faction, cost, rarity);
  const closeDetail = () => { select(''); setGold(false); };
  const card = tab === 'cards' && selected ? formatCard(theme, selected, gold, CURRENT_RULES_VERSION) : undefined;
  const relic = tab === 'relics' ? getRelicPresentation(theme, selected, CURRENT_RULES_VERSION) : undefined;
  const role = tab === 'encounters' && selected ? roleInfo(theme, selected) : undefined;
  const knowledgeId = card?.knowledgeId ?? relic?.knowledgeId ?? role?.knowledgeId;
  const count = tab === 'encounters' ? collection.encounters.filter(id => chapters.has(id)).length + ' / ' + chapters.size
    : collection[tab].length + ' / ' + GALLERY_IDS[tab].length;
  return <>
    <Modal wide title="全卡与首领图鉴" className="gallery-panel" onClose={onClose}>
      <nav className="archive-tabs">{tabs.map(({ id, label, Icon }) => <button key={id} aria-pressed={id === tab}
        onClick={() => { setTab(id); setFiltersOpen(false); }}><Icon size={17}/>{label}</button>)}</nav>
      <div className="archive-tools">
        <b>{tab === 'encounters' ? '已遭遇' : '已收集'} {count}</b>
        {tab === 'cards' && <>
          <input type="search" placeholder="搜索卡名或效果" aria-label="搜索卡牌" value={query} onChange={e => setQuery(e.target.value)}/>
          <button className="archive-filter" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>筛选{(cost || rarity || faction) && ' · 已选'}</button>
          <span>显示全部<ToggleSwitch label="显示全部" checked={all} onChange={setAll}/></span>
        </>}
      </div>
      {tab === 'cards' && <div className="archive-filters" data-open={filtersOpen}>
        <Chips label="阵营" options={factions} value={faction} change={setFaction}/>
        <Chips label="算力" options={{ 0: '0', 1: '1', 2: '2', 3: '3', 4: '4', 5: '5+' }} value={cost} change={setCost}/>
        <Chips label="稀有度" options={rarities} value={rarity} change={setRarity}/>
        <button className="archive-filter" onClick={() => setFiltersOpen(false)}>查看 {cards.length} 张卡牌</button>
      </div>}
      <div className="archive-scroll" key={[tab, query, faction, cost, rarity].join('/')}>
        {tab === 'cards' && <div className="archive-grid">
          {cards.map(id => {
            const info = theme.cards[id], locked = !all && !collection.cards.includes(id);
            return <button className="archive-card" key={id} aria-label={info.name + (locked ? ' · 未遇见' : '')}
              disabled={locked} data-card-id={id} onClick={() => select(id)}>
              {locked ? <article className={'game-card silhouette rarity-' + info.rarity}>
                <div className="card-art"><img src={info.artPath} alt="" loading="lazy" decoding="async"/><SparkIcon size={36}/></div>
                <h3>{info.name}</h3><p>{rarities[info.rarity]} · 未遇见</p>
              </article> : <GameCard theme={theme} defId={id} rulesVersion={CURRENT_RULES_VERSION} lazyArt/>}
            </button>;
          })}
          {!cards.length && <div className="archive-empty" role="status"><strong>没有符合条件的卡牌</strong><p>试试清空关键词或放宽阵营、算力与稀有度筛选。</p><button onClick={() => { setQuery(''); setFaction(''); setCost(''); setRarity(''); }}>清空筛选</button></div>}
        </div>}
        {tab === 'relics' && <div className="archive-relics">{GALLERY_IDS.relics.map(id => {
          const info = getRelicPresentation(theme, id, CURRENT_RULES_VERSION);
          return <button key={id} onClick={() => select(id)}><RelicIcon/><b>{info?.name ?? theme.relics[id].name}</b>
            <small>{collection.relics.includes(id) ? '已收集' : '未遇见'}</small><span>{info?.rulesText ?? theme.relics[id].rulesText}</span></button>;
        })}</div>}
        {tab === 'encounters' && groups.map(group => <section key={group.label}>
          <h3>{group.label} · {group.roles.length}</h3>
          <div className="archive-roles">{group.roles.map(id => {
            const info = roleInfo(theme, id);
            return <button key={id} data-role-id={id} onClick={() => select(id)}>
              <img loading="lazy" src={info.avatar} alt=""/><b>{info.name}</b>
              <small>{info.subtitle}{collection.encounters.includes(id) && ' · 已遇见'}</small>
            </button>;
          })}</div>
        </section>)}
      </div>
    </Modal>
    {selected && <Modal wide className="archive-detail" title={card?.name ?? relic?.name ?? role?.name ?? ''} onClose={closeDetail}>
      <div className="archive-scroll archive-split">
        <div className="archive-art">
          {card && <GameCard defId={selected} theme={theme} upgraded={gold} rulesVersion={CURRENT_RULES_VERSION}/>}
          {relic && <RelicIcon size={108}/>}
          {role && <img alt="" src={role.body ?? role.avatar}/>}
        </div>
        <div className="archive-copy">
          {card && <><div className="archive-tabs"><button aria-pressed={!gold} onClick={() => setGold(false)}>普通版</button>
            <button aria-pressed={gold} onClick={() => setGold(true)}>锻造 + 金卡版</button></div>
            <div className="archive-effect"><CardRulesText theme={theme} rulesText={card.rulesText} keywords={getEffectiveCardDef(selected, gold, CURRENT_RULES_VERSION).keywords} showKeywordSummary/></div>
            {(theme.cards[selected]?.v1Copy || theme.cards[selected]?.v2BaseCopy || theme.cards[selected]?.v2UpgradeCopy) && <small className="archive-version-note">当前展示最新版规则；旧版历史征程继续沿用开局时规则。</small>}
            {gold && <b>{card.upgradeSummary}</b>}<blockquote>{card.analogy}</blockquote></>}
          {relic && <><p>{relic.rulesText}</p><blockquote>{relic.analogy}</blockquote></>}
          {role && <RoleProfile id={selected} theme={theme}/>}
          {relic && knowledgeId && <button onClick={() => onKnowledge(knowledgeId)}><CodexIcon size={16}/>查看关联后端原理</button>}
          {!relic && <Audition key={selected} theme={theme} id={selected} enabled={voice} onRead={knowledgeId ? () => onKnowledge(knowledgeId) : undefined}/>}
        </div>
      </div>
    </Modal>}
  </>;
}
