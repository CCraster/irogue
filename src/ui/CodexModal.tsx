import { getThemePack } from '../themes/registry';
import { useEffect, useRef, useState } from 'react';
import type { ThemePack } from '../themes/types';
import type { LearningProgress } from '../themes/learningStore';
import { summary, type MarkKnowledge } from './state';
import { KnowledgeDetail, LearningActions } from './CardInspectModal';
import { CAMPAIGNS, CURRENT_RULES_VERSION, type CampaignId, type ChallengeModeId, type RulesVersion } from '../engine';
import { Modal } from './Modal';
import { GuideContent } from './GuideModal';
const labels = { unseen: '未发现', seen: '已发现', review: '待复习', mastered: '已掌握' };
export function CodexModal({ theme: base, progress, rulesVersion = CURRENT_RULES_VERSION, ascensionLevel = 0, challengeMode, onMark, onClose }: { theme: ThemePack; progress: LearningProgress; rulesVersion?: RulesVersion; ascensionLevel?: number; challengeMode?: ChallengeModeId; onMark: MarkKnowledge; onClose: () => void }) {
  const theme = getThemePack(base.id);
  const [mode, setMode] = useState<'knowledge' | 'campaigns' | 'pairs' | 'guide'>('knowledge');
  const [filter, setFilter] = useState('all'), [query, setQuery] = useState(''), [domain, setDomain] = useState('all');
  const [campaign, setCampaign] = useState<CampaignId>('campaign_genesis');
  const [selected, setSelected] = useState<string | null>(null), stats = summary(theme, progress);
  const listRef = useRef<HTMLElement>(null), detailRef = useRef<HTMLDivElement>(null);
  // 深渊使用全卡池与混合故障，阶段复盘汇总前三章及通识内容。
  const entries = Object.values(theme.knowledgeEntries).filter(e => (filter === 'all' || (progress[e.id] ?? 'unseen') === filter) && (mode === 'campaigns' ? campaign === 'campaign_abyss' || e.campaignId === campaign : domain === 'all' || domain === e.domainId) && `${e.title} ${e.badge} ${e.oneLiner}`.toLowerCase().includes(query.toLowerCase()));
  const entry = entries.find(e => e.id === selected) ?? entries[0];
  const selectRelated = (id: string) => {
    // 关联目标可以跨支柱和筛选条件；先解除筛选，再同步两栏阅读位置。
    setMode('knowledge'); setFilter('all'); setDomain('all'); setQuery(''); setSelected(id);
  };
  const hasFilters = filter !== 'all' || domain !== 'all' || query.trim() !== '';
  const resetFilters = () => { setFilter('all'); setDomain('all'); setQuery(''); };
  useEffect(() => {
    if (mode === 'pairs' || mode === 'guide') return;
    listRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
    if (detailRef.current) detailRef.current.scrollTop = 0;
  }, [entry?.id, mode]);
  return <Modal wide className="codex-panel" title={theme.terminology.codexName} onClose={onClose}>
    <div className="codex-top">
      <div className="segmented codex-modes" role="group" aria-label="图鉴浏览视角">{([['knowledge', '架构支柱（6）'], ['campaigns', '战役流程（4 章）'], ['pairs', '易混概念'], ['guide', '玩法图解']] as const).map(([key, text]) => <button key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>{text}</button>)}</div>
      {mode === 'campaigns' ? <div className="pillar-progress campaign-stages" role="group" aria-label="工程全流程阶段">{CAMPAIGNS.map(def => {
        const ids = Object.values(theme.knowledgeEntries).filter(entry => def.id === 'campaign_abyss' || entry.campaignId === def.id).map(entry => entry.id), mastered = ids.filter(id => progress[id] === 'mastered').length;
        return <button key={def.id} aria-pressed={campaign === def.id} onClick={() => setCampaign(def.id)} title={theme.campaigns[def.id].stageFocus}><b>{theme.campaigns[def.id].name}</b><small>掌握 {mastered}/{ids.length}</small><progress aria-label={`${theme.campaigns[def.id].name}已掌握`} value={mastered} max={ids.length}/></button>;
      })}</div> : mode === 'knowledge' &&
      <div className="pillar-progress" role="group" aria-label="后端知识支柱">{theme.knowledgeDomains.map(d => {
        const ids = Object.values(theme.knowledgeEntries).filter(e => e.domainId === d.id).map(e => e.id);
        const discovered = ids.filter(id => progress[id] && progress[id] !== 'unseen').length;
        const review = ids.filter(id => progress[id] === 'review').length, mastered = ids.filter(id => progress[id] === 'mastered').length;
        return <button key={d.id} aria-pressed={domain === d.id} title={`${d.name} · 待复习 ${review} · 已掌握 ${mastered}`} onClick={() => { setMode('knowledge'); setDomain(domain === d.id ? 'all' : d.id); }}>
          <b>{d.name}</b><small>{discovered}/{ids.length}</small><progress aria-label={`${d.name}已发现`} value={discovered} max={ids.length}/>
        </button>;
      })}</div>}
      {mode !== 'guide' && <div className="codex-toolbar"><small className="codex-count">已发现 {stats.discovered}/{stats.total}</small>
        {mode !== 'pairs' && <div className="filters"><input aria-label="搜索知识" placeholder="搜索知识…" value={query} onChange={e => setQuery(e.target.value)}/></div>}
      </div>}
      {mode !== 'guide' && mode !== 'pairs' && <div className="codex-status-row"><div className="segmented filter-status" role="group" aria-label="学习状态">{[['all', '全部'], ['review', '待复习'], ['mastered', '已掌握'], ['unseen', '未发现']].map(([key, label]) => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div></div>}
    </div>
    {mode === 'guide' ? <div className="codex-guide-host"><GuideContent theme={theme} rulesVersion={rulesVersion} ascensionLevel={ascensionLevel} challengeMode={challengeMode}/></div>
      : mode === 'pairs' ? <div className="confused-grid">{theme.confusedPairs.map(pair => <article key={pair.id}><h2>{pair.title}</h2><strong>{pair.oneLineDiff}</strong>{pair.items.map(item => <p key={item.term}><b>{item.term}</b> · {item.meaning}</p>)}<div className="learning-actions">{pair.relatedKnowledgeIds.map(id => <button key={id} onClick={() => selectRelated(id)}>{theme.knowledgeEntries[id]?.title}</button>)}</div></article>)}</div>
        : <div className={`codex-grid${entries.length ? '' : ' is-empty'}`}>{entries.length ? <>
          <nav ref={listRef} className="entry-list" aria-label="知识词条">{entries.map(e => <button key={e.id} aria-pressed={entry?.id === e.id} onClick={() => setSelected(e.id)}><small>{labels[progress[e.id] ?? 'unseen']} · {e.badge}</small><b>{e.title}</b><span>{Object.values(theme.cards).filter(c => c.knowledgeId === e.id).map(c => c.name).join(' / ') || '英雄 / 插件 / 事故复盘'}</span></button>)}</nav>
          {entry && <div ref={detailRef} className="codex-detail"><KnowledgeDetail entry={entry} theme={theme} onRelated={selectRelated}/><LearningActions id={entry.id} progress={progress} onMark={onMark} reset/></div>}
        </> : <div className="codex-empty" role="status">
          <strong>暂无匹配词条</strong>
          <p>当前筛选条件下没有对应原理，试试切换其他领域或关键词。</p>
          {hasFilters && <button onClick={resetFilters}>清空筛选条件</button>}
        </div>}</div>}
  </Modal>;
}
