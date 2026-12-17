import { useEffect, useRef, useState } from 'react';
import { EVENTS_BY_ID, MIN_DECK_SIZE, type EventOption, type RunState } from '../engine';
import type { ThemePack } from '../themes/types';
import { sharedSound } from '../renderer/Sound';
import { Scene } from './Scene';
import { GameCard } from './GameCard';
import { MicroButton } from './MicroButton';
import { battleModifierLabel } from './battleModifiers';
import { EventOrbIcon, BookIcon, CheckIcon, TrophyIcon, HeartIcon, UpgradeAnvilIcon, RecycleIcon, RelicIcon, BoltIcon } from './Icons';

const TERMINAL_QUIPS = [
  '先对照红灯告警与绿灯健康项，缩小根因范围',
  '变更时间线与异常曲线重合时，优先核对发布与契约边界',
  '别急着盲目扩容或重启，先确认瓶颈是 CPU、锁等待还是外部依赖',
  '点击下方每张监控信号卡，可读取实时排障日志线索',
] as const;
const BLUEPRINT_QUIPS = [
  '架构没有银弹，高收益往往伴随短期血线或节奏代价',
  '精简拖节奏的旧牌，常常比盲目加新牌更稳健',
  '留意后续精英战与 Boss 压迫，提前预留可用性余量',
  '结合当前卡组流派，优先放大已有核心联动',
] as const;

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function classifyOptionVisual(option: EventOption, isDiagnostic: boolean): {
  tone: 'heal' | 'power' | 'risk' | 'diag';
  Icon: typeof EventOrbIcon;
  tag: string;
} {
  if (isDiagnostic) return { tone: 'diag', Icon: BoltIcon, tag: '排障处置' };
  const hasLoseHp = option.effects.some(e => e.type === 'lose_hp');
  const hasHeal = option.effects.some(e => e.type === 'heal');
  const hasUpgrade = option.effects.some(e => e.type === 'upgrade_random');
  const hasRelic = option.effects.some(e => e.type === 'gain_relic');
  const hasRemove = option.effects.some(e => e.type === 'remove_card');
  if (hasLoseHp) return { tone: 'risk', Icon: hasRelic ? RelicIcon : BoltIcon, tag: '高收益博弈' };
  if (hasHeal) return { tone: 'heal', Icon: HeartIcon, tag: '稳健恢复' };
  if (hasUpgrade) return { tone: 'power', Icon: UpgradeAnvilIcon, tag: '战力强化' };
  if (hasRemove) return { tone: 'power', Icon: RecycleIcon, tag: '精简架构' };
  return { tone: 'power', Icon: hasRelic ? RelicIcon : BoltIcon, tag: '战术收益' };
}

export function buildSignalClue(signal: { metric: string; value: string; level: 'ok' | 'warn' | 'crit'; clue?: string }): string {
  if (signal.clue) return signal.clue;
  if (signal.level === 'ok') return `${signal.metric} 当前指标平稳，暂非主要瓶颈。`;
  return `${signal.metric} 处于异常状态（${signal.value}），建议结合其他信号定位根因。`;
}

export function buildHoloHints(
  event: ThemePack['events'][string],
  run: RunState,
): readonly string[] {
  if (event.diagnostic) {
    const crits = event.diagnostic.signals.filter(s => s.level === 'crit').map(s => s.metric);
    const oks = event.diagnostic.signals.filter(s => s.level === 'ok').map(s => s.metric);
    const dynamic: string[] = [];
    if (crits.length) dynamic.push(`高危红灯聚焦：${crits.slice(0, 2).join('、')}，点信号卡读日志线索`);
    if (oks.length) dynamic.push(`「${oks[0]}」表现平稳，可优先排除指向该层的误导方案`);
    dynamic.push(`告警编号 ${event.diagnostic.incidentCode}（${event.diagnostic.severity}）· 命中根因可获下战先手优势`);
    return [...dynamic, ...TERMINAL_QUIPS];
  }
  const hpRatio = run.playerHp / Math.max(1, run.playerMaxHp);
  const dynamic = [
    `当前决策「${event.title}」· ${event.subtitle}，点卡片对比收益与代价`,
    hpRatio <= 0.5
      ? `当前可用性偏低（${run.playerHp}/${run.playerMaxHp}），优先考虑回血或低损保稳方案`
      : `当前可用性充裕（${run.playerHp}/${run.playerMaxHp}），可斟酌用血线换取升级或插件`,
  ];
  return [...dynamic, ...BLUEPRINT_QUIPS];
}

export function needsEventCardSelection(run: RunState, index: number): boolean {
  const node = run.map.nodes.find(n => n.id === run.currentNodeId)!;
  return run.deck.length > MIN_DECK_SIZE && EVENTS_BY_ID[node.eventId!].options[index].effects.some(e => e.type === 'remove_card' && !run.deck.some(c => c.defId === e.defId));
}

export function EventView({ run, theme, quality, onChoice, onContinue, onKnowledge }: {
  run: RunState; theme: ThemePack; quality: 'high' | 'eco'; onChoice: (i: number, selectedCardUid?: string) => RunState; onContinue?: () => void; onKnowledge: (id: string) => void;
}) {
  const node = run.map.nodes.find(n => n.id === run.currentNodeId)!, event = theme.events[node.eventId!], def = EVENTS_BY_ID[node.eventId!];
  const [chosen, setChosen] = useState<number | null>(null), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [selecting, setSelecting] = useState<number | null>(null);
  const [holoPulse, setHoloPulse] = useState(0);
  const settled = useRef(false), [outcome, setOutcome] = useState<RunState['lastEventOutcome']>();
  const screenRef = useRef<HTMLElement>(null);
  const diagnostic = event.diagnostic;
  const holoHints = buildHoloHints(event, run);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (outcome) screenRef.current?.scrollTo(0, 0); }, [outcome]);

  const choose = (index: number, selectedCardUid?: string) => {
    if (settled.current) return;
    settled.current = true; setChosen(index); sharedSound.play('cardPick');
    const next = onChoice(index, selectedCardUid);
    if (diagnostic) setOutcome(next.lastEventOutcome);
  };

  if (diagnostic && outcome) return <main ref={screenRef} className="room-screen diagnostic-room">
    <Scene image={theme.scenes.eventBg} quality={quality} kind="event"/>
    <section className={`diagnosis-result ${outcome.isOptimal ? 'optimal' : 'review'}`} aria-label="诊断结论卡片">
      <span className="eyebrow">{diagnostic.incidentCode} · 诊断结论</span>
      <span className="diagnosis-medal"><TrophyIcon size={38}/></span>
      <h1>{outcome.isOptimal ? '根因命中 · 战术优势已生效' : '排查偏差 · 根因复盘'}</h1>
      <h2>{outcome.isOptimal ? '战术收益' : '排查复盘'}</h2>
      <p>{event.options[outcome.optionId].insightHint}</p>
      {outcome.isOptimal && <div className="tactical-advantages">{outcome.appliedModifiers?.map((modifier, index) => <span key={index}>{battleModifierLabel(modifier)}</span>)}</div>}
      <section className="diagnostic-practice" aria-label="Go 实战要点">
        <h2>Go 实战要点</h2>
        <p>{diagnostic.optimalTip}</p>
        <pre><code>{diagnostic.optimalCodeSnippet}</code></pre>
      </section>
      <div className="learning-actions">
        <button onClick={() => onKnowledge(event.knowledgeId)}><BookIcon/>一键查看原理</button>
        <button className="primary" onClick={onContinue}>继续推进星图</button>
      </div>
    </section>
  </main>;

  return <main className={`room-screen ${diagnostic ? 'diagnostic-room' : ''}`}>
    <Scene image={theme.scenes.eventBg} quality={quality} kind="event"/>
    <section className="room-content">
      <header className="event-intro">
        <span className="eyebrow"><EventOrbIcon/>{diagnostic ? '线上告警诊断台' : 'ARCHITECTURE DECISION'}</span>
        {diagnostic && (
          <div className="incident-heading">
            <b>{diagnostic.incidentCode}</b>
            <span className={`severity ${diagnostic.severity.toLowerCase()}`}>{diagnostic.severity}</span>
          </div>
        )}
        <div className="terminal-frame">
          <i className="holo-orbit-ring" aria-hidden="true"/>
          {holoPulse > 0 && <span key={holoPulse} className="holo-scan-ring" aria-hidden="true"/>}
          <MicroButton className="hologram-terminal" aria-label={diagnostic ? '全息监控终端' : '全息蓝图光环'} feedback={holoHints} persistKey="event-holo" onClick={() => setHoloPulse(v => v + 1)}>
            <EventOrbIcon size={36}/>
            <span>{diagnostic ? '全息监控终端' : '全息蓝图'}</span>
          </MicroButton>
        </div>
        <h1>{event.title}</h1>
        <h2>{event.subtitle}</h2>
        <p className="room-description">{event.description}</p>
        <button className="event-knowledge-btn" onClick={() => onKnowledge(event.knowledgeId)}><BookIcon/>查看关联后端原理</button>
      </header>
      {diagnostic && <section className="diagnostic-signals" aria-label="监控信号面板">{diagnostic.signals.map(signal => (
        <MicroButton key={signal.metric} className={`signal-card ${signal.level}`} feedback={buildSignalClue(signal)} aria-label={`扫描 ${signal.metric}`}>
          {quality === 'high' && <i className="signal-scan" aria-hidden="true"/>}
          <b>{signal.metric}</b>
          <strong>{signal.value}</strong>
          <span className="signal-level"><i className="signal-led" aria-hidden="true"/>{({ ok: '正常', warn: '警告', crit: '告警' })[signal.level]}</span>
          <i className="signal-bar"/>
        </MicroButton>
      ))}</section>}
      <div className="decision-grid event-workorders">{def.options.map((option, index) => {
        const p = event.options[option.id];
        const unavailable = option.effects.some(e => e.type === 'gain_relic' && run.relicIds.length >= Object.keys(theme.relics).length);
        const visual = classifyOptionVisual(option, !!diagnostic);
        const OptionIcon = visual.Icon;
        const code = OPTION_LETTERS[index] ?? String(index + 1);
        return <button
          className={`decision-card workorder-card option-tone-${visual.tone} ${chosen === index ? 'selected' : ''}`}
          key={option.id}
          disabled={chosen !== null || unavailable}
          onClick={() => {
            if (needsEventCardSelection(run, index)) { setSelecting(index); return; }
            if (diagnostic) choose(index);
            else { setChosen(index); sharedSound.play('cardPick'); timer.current = setTimeout(() => choose(index), 650); }
          }}
        >
          <div className="workorder-head">
            <span className="workorder-code">方案 {code}</span>
            <span className="workorder-tag">{visual.tag}</span>
          </div>
          <span className="workorder-emblem"><OptionIcon size={28}/></span>
          <h3>{p.label}</h3>
          {diagnostic ? <span className="diagnostic-choice-cta">执行此处置方案</span> : <><strong>{p.effectSummary}</strong><p>{p.insightHint}</p></>}
          {unavailable && <small>当前卡组或插件状态不满足此决策条件</small>}
          {chosen === index && <span className="workorder-confirmed"><CheckIcon/>决策已确认 · 正在前进</span>}
        </button>;
      })}</div>
      {selecting !== null && <section className="event-removal">
        <h2>自选下线一张卡牌</h2>
        <p>基础牌已完成重构，从当前牌库选择替代牌。</p>
        <button onClick={() => setSelecting(null)}>取消选择</button>
        <div className="deck-grid">{run.deck.map(card => <button disabled={chosen !== null} key={card.uid} onClick={() => { choose(selecting, card.uid); }}><GameCard theme={theme} defId={card.defId} upgraded={card.upgraded}/></button>)}</div>
      </section>}
    </section>
  </main>;
}
