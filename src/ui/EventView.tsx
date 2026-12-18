import { useEffect, useRef, useState } from 'react';
import { CARDS_BY_ID, getEventDef, getReleaseDrillTempChoices, getRulesVersion, hasWave1Rules, MIN_DECK_SIZE, NORMAL_RELIC_IDS, type EventOption, type RunState } from '../engine';
import { getEventPresentation } from '../themes/formatCard';
import type { ThemePack } from '../themes/types';
import { sharedSound } from '../renderer/Sound';
import { Scene } from './Scene';
import { GameCard } from './GameCard';
import { MicroButton } from './MicroButton';
import { battleModifierLabel } from './battleModifiers';
import { EventOrbIcon, BookIcon, CheckIcon, TrophyIcon, HeartIcon, UpgradeAnvilIcon, RecycleIcon, RelicIcon, BoltIcon, BudgetIcon } from './Icons';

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
  const hasNegTimed = option.effects.some(e => e.type === 'add_timed_effect' && e.clearableNegative);
  const hasHeal = option.effects.some(e => e.type === 'heal');
  const hasUpgrade = option.effects.some(e => e.type === 'upgrade_random' || e.type === 'upgrade_chosen_card');
  const hasRelic = option.effects.some(e => e.type === 'gain_relic');
  const hasRemove = option.effects.some(e => e.type === 'remove_card' || e.type === 'remove_chosen_card');
  const hasLeave = option.effects.some(e => e.type === 'leave');
  if (hasLeave) return { tone: 'diag', Icon: EventOrbIcon, tag: '稳妥离开' };
  if (hasLoseHp || hasNegTimed) return { tone: 'risk', Icon: hasRelic ? RelicIcon : BoltIcon, tag: '长期取舍' };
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
  const zeroDowntime = run.challengeMode === 'zero_downtime';
  const dynamic = [
    `当前决策「${event.title}」· ${event.subtitle}，点卡片对比收益与代价`,
    zeroDowntime
      ? `零停机挑战已禁用英雄回血（当前 ${run.playerHp}/${run.playerMaxHp}），优先考虑清负面、护甲、升级或插件`
      : hpRatio <= 0.5
        ? `当前可用性偏低（${run.playerHp}/${run.playerMaxHp}），优先考虑回血或低损保稳方案`
        : `当前可用性充裕（${run.playerHp}/${run.playerMaxHp}），可斟酌用血线换取升级或插件`,
  ];
  return [...dynamic, ...BLUEPRINT_QUIPS];
}

type EventSelectionMode =
  | { kind: 'remove_fallback' }
  | { kind: 'remove_chosen' }
  | { kind: 'upgrade_chosen'; filter: 'unit' | 'any' }
  | { kind: 'target_timed' }
  | { kind: 'temp_card'; battles: number };

function getEventSelectionMode(run: RunState, index: number): EventSelectionMode | null {
  const rv = getRulesVersion(run);
  const node = run.map.nodes.find(n => n.id === run.currentNodeId)!;
  const option = getEventDef(node.eventId!, rv).options[index];
  if (!option) return null;
  for (const e of option.effects) {
    if (e.type === 'remove_chosen_card') return { kind: 'remove_chosen' };
    if (e.type === 'upgrade_chosen_card') return { kind: 'upgrade_chosen', filter: e.filter ?? 'any' };
    if (e.type === 'add_timed_effect' && e.requiresTargetCard) return { kind: 'target_timed' };
    if (e.type === 'choose_temp_upgraded_card') return { kind: 'temp_card', battles: e.battles };
    if (e.type === 'remove_card' && run.deck.length > MIN_DECK_SIZE && !run.deck.some(c => c.defId === e.defId)) {
      return { kind: 'remove_fallback' };
    }
  }
  return null;
}

export function needsEventCardSelection(run: RunState, index: number): boolean {
  return getEventSelectionMode(run, index) !== null;
}

function getOptionUnavailability(run: RunState, option: EventOption, theme: ThemePack): string | null {
  const rv = getRulesVersion(run);
  for (const e of option.effects) {
    if (e.type === 'spend_budget' && (run.budget ?? 0) < e.amount) {
      return `预算不足（需要 ${e.amount}，当前 ${run.budget ?? 0}）`;
    }
    if (e.type === 'lose_hp' && rv >= 2 && run.playerHp <= e.amount) {
      return `当前可用性 ${run.playerHp} 不足以承受 -${e.amount} 代价`;
    }
    if (e.type === 'gain_relic') {
      const hasAvailable = rv >= 2
        ? NORMAL_RELIC_IDS.some(id => !run.relicIds.includes(id))
        : run.relicIds.length < Object.keys(theme.relics).length;
      if (!hasAvailable) return '当前没有可获取的未持有插件';
    }
    if (e.type === 'remove_chosen_card') {
      if (run.deck.length <= MIN_DECK_SIZE) return `牌组已达最低 ${MIN_DECK_SIZE} 张下限`;
      if (!run.deck.some(c => c.temporaryBattlesLeft === undefined)) return '没有可移除的非临时牌';
    }
    if (e.type === 'upgrade_chosen_card') {
      const ok = run.deck.some(c => !c.upgraded && c.temporaryBattlesLeft === undefined &&
        (e.filter !== 'unit' || CARDS_BY_ID[c.defId].type === 'unit'));
      if (!ok) return e.filter === 'unit' ? '当前没有可升级的随从牌' : '当前没有可升级的卡牌';
    }
  }
  return null;
}

export function EventView({ run, theme, quality, onChoice, onContinue, onKnowledge }: {
  run: RunState; theme: ThemePack; quality: 'high' | 'eco';
  onChoice: (i: number, selectedCardUid?: string, selectedTempDefId?: string) => RunState;
  onContinue?: () => void; onKnowledge: (id: string) => void;
}) {
  const rv = getRulesVersion(run);
  const isV2 = hasWave1Rules(run);
  const node = run.map.nodes.find(n => n.id === run.currentNodeId)!;
  const event = getEventPresentation(theme, node.eventId!, rv);
  const def = getEventDef(node.eventId!, rv);
  const [chosen, setChosen] = useState<number | null>(null), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [selecting, setSelecting] = useState<number | null>(null);
  const [holoPulse, setHoloPulse] = useState(0);
  const settled = useRef(false), [outcome, setOutcome] = useState<RunState['lastEventOutcome']>();
  const screenRef = useRef<HTMLElement>(null);
  const diagnostic = event.diagnostic;
  const holoHints = buildHoloHints(event, run);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (outcome) screenRef.current?.scrollTo(0, 0); }, [outcome]);

  const choose = (index: number, selectedCardUid?: string, selectedTempDefId?: string) => {
    if (settled.current) return;
    settled.current = true; setChosen(index); sharedSound.play('cardPick');
    const next = onChoice(index, selectedCardUid, selectedTempDefId);
    if (diagnostic) setOutcome(next.lastEventOutcome);
  };

  if (diagnostic && outcome) {
    const tier = outcome.outcomeTier ?? (outcome.isOptimal ? 'optimal' : 'wrong');
    const heading = tier === 'optimal'
      ? (isV2 ? '根因命中 · 战术优势与 +2 预算已生效' : '根因命中 · 战术优势已生效')
      : tier === 'steady'
        ? '稳妥处置 · 已获得 +1 预算'
        : isV2
          ? '排查偏差 · 零惩罚复盘'
          : '排查偏差 · 根因复盘';
    return <main ref={screenRef} className="room-screen diagnostic-room">
      <Scene image={theme.scenes.eventBg} quality={quality} kind="event"/>
      <section className={`diagnosis-result ${tier === 'optimal' ? 'optimal' : tier === 'steady' ? 'steady' : 'review'}`} aria-label="诊断结论卡片">
        <span className="eyebrow">{diagnostic.incidentCode} · 诊断结论</span>
        <span className="diagnosis-medal"><TrophyIcon size={38}/></span>
        <h1>{heading}</h1>
        <h2>{tier === 'optimal' ? '最佳诊断收益' : tier === 'steady' ? '稳妥处置说明' : '排查复盘'}</h2>
        <p>{event.options[outcome.optionId].insightHint}</p>
        {(outcome.appliedModifiers?.length || (outcome.budgetDelta && outcome.budgetDelta > 0)) ? (
          <div className="tactical-advantages">
            {outcome.appliedModifiers?.map((modifier, index) => <span key={index}>{battleModifierLabel(modifier)}</span>)}
            {outcome.budgetDelta && outcome.budgetDelta > 0 ? <span>预算 +{outcome.budgetDelta}</span> : null}
          </div>
        ) : null}
        <section className="diagnostic-practice" aria-label="Go 实战要点">
          <h2>核心排障思路</h2>
          <p>{diagnostic.optimalTip}</p>
          <pre><code>{diagnostic.optimalCodeSnippet}</code></pre>
        </section>
        <div className="learning-actions">
          <button onClick={() => onKnowledge(event.knowledgeId)}><BookIcon/>一键查看原理</button>
          <button className="primary" onClick={onContinue}>继续推进星图</button>
        </div>
      </section>
    </main>;
  }

  const selectionMode = selecting !== null ? getEventSelectionMode(run, selecting) : null;
  const selectableDeckCards = selectionMode && selectionMode.kind !== 'temp_card'
    ? run.deck.filter(card => {
      if (selectionMode.kind === 'remove_chosen') return card.temporaryBattlesLeft === undefined;
      if (selectionMode.kind === 'upgrade_chosen') {
        return !card.upgraded && card.temporaryBattlesLeft === undefined &&
          (selectionMode.filter !== 'unit' || CARDS_BY_ID[card.defId].type === 'unit');
      }
      return true;
    })
    : [];
  const tempChoices = selectionMode?.kind === 'temp_card' ? getReleaseDrillTempChoices(run, node.id) : [];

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
        {isV2 && (
          <div className="event-status-strip">
            <span><HeartIcon size={14}/>可用性 {run.playerHp}/{run.playerMaxHp}</span>
            <span><BudgetIcon size={14}/>预算 {run.budget ?? 0}</span>
          </div>
        )}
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
        const unavailableReason = getOptionUnavailability(run, option, theme);
        const loseHpEffect = option.effects.find(e => e.type === 'lose_hp');
        const remainingAfterHpLoss = loseHpEffect && loseHpEffect.type === 'lose_hp' ? run.playerHp - loseHpEffect.amount : undefined;
        const zeroDowntime = run.challengeMode === 'zero_downtime';
        const hasHealEffect = option.effects.some(e => e.type === 'heal');
        const hasNonHealEffect = option.effects.some(e => e.type !== 'heal');
        const displaySummary = zeroDowntime && hasHealEffect
          ? (hasNonHealEffect
            ? `${p.effectSummary}（零停机禁回血，生命恢复无效）`
            : '零停机挑战禁用回血（执行后恢复 0 点可用性并离开）')
          : p.effectSummary;
        const visual = classifyOptionVisual(option, !!diagnostic);
        const OptionIcon = visual.Icon;
        const code = OPTION_LETTERS[index] ?? String(index + 1);
        return <button
          className={`decision-card workorder-card option-tone-${visual.tone} ${chosen === index ? 'selected' : ''}`}
          key={option.id}
          disabled={chosen !== null || !!unavailableReason}
          onClick={() => {
            if (needsEventCardSelection(run, index)) { setSelecting(index); return; }
            if (diagnostic) choose(index);
            else { setChosen(index); sharedSound.play('cardPick'); timer.current = setTimeout(() => choose(index), 650); }
          }}
        >
          <div className="workorder-head">
            <span className="workorder-code">方案 {code}</span>
            <span className="workorder-tag">{zeroDowntime && hasHealEffect && !hasNonHealEffect ? '禁回血 · 跳过' : visual.tag}</span>
          </div>
          <span className="workorder-emblem"><OptionIcon size={28}/></span>
          <h3>{p.label}</h3>
          {diagnostic ? <span className="diagnostic-choice-cta">执行此处置方案</span> : <>
            <strong>{displaySummary}</strong>
            {zeroDowntime && hasHealEffect && (
              <small className="hp-cost-preview">零停机生效：实际恢复 0 点可用性（当前 {run.playerHp}/{run.playerMaxHp}）</small>
            )}
            {remainingAfterHpLoss !== undefined && (
              <small className="hp-cost-preview">
                {remainingAfterHpLoss > 0
                  ? `执行后剩余可用性：${remainingAfterHpLoss}/${run.playerMaxHp}`
                  : `可用性不足（需高于 ${loseHpEffect?.type === 'lose_hp' ? loseHpEffect.amount : 0}）`}
              </small>
            )}
            <p>{p.insightHint}</p>
          </>}
          {unavailableReason && <small className="option-disabled-reason">{unavailableReason}</small>}
          {chosen === index && <span className="workorder-confirmed"><CheckIcon/>决策已确认 · 正在前进</span>}
        </button>;
      })}</div>
      {selecting !== null && selectionMode && <section className="event-removal">
        <h2>
          {selectionMode.kind === 'remove_chosen' || selectionMode.kind === 'remove_fallback'
            ? '自选移除一张卡牌'
            : selectionMode.kind === 'upgrade_chosen'
              ? (selectionMode.filter === 'unit' ? '指定永久升级一张随从牌' : '指定永久升级一张卡牌')
              : selectionMode.kind === 'target_timed'
                ? '指定覆盖索引目标牌'
                : '从三张候选中选择临时升级牌'}
        </h2>
        <p>
          {selectionMode.kind === 'remove_fallback' && '基础牌已完成重构，从当前牌库选择替代牌。'}
          {selectionMode.kind === 'remove_chosen' && '消耗 2 预算，点击下方任意非临时牌永久移除。'}
          {selectionMode.kind === 'upgrade_chosen' && '点击下方未升级卡牌立即永久强化。'}
          {selectionMode.kind === 'target_timed' && '选定卡牌在未来 3 场战斗首次抽到时费用 -1（最低 0）。'}
          {selectionMode.kind === 'temp_card' && `选定已升级临时牌加入牌组，使用 ${selectionMode.battles} 场战斗后自动移除。`}
        </p>
        <button type="button" onClick={() => setSelecting(null)}>取消选择</button>
        {selectionMode.kind === 'temp_card' ? (
          <div className="deck-grid">
            {tempChoices.map(defId => (
              <button disabled={chosen !== null} key={defId} onClick={() => choose(selecting, undefined, defId)}>
                <GameCard theme={theme} defId={defId} upgraded temporaryBattlesLeft={selectionMode.battles} rulesVersion={rv}/>
              </button>
            ))}
          </div>
        ) : (
          <div className="deck-grid">
            {selectableDeckCards.map(card => (
              <button disabled={chosen !== null} key={card.uid} onClick={() => choose(selecting, card.uid)}>
                <GameCard theme={theme} defId={card.defId} upgraded={card.upgraded} labMod={card.labMod} rulesVersion={rv}/>
              </button>
            ))}
          </div>
        )}
      </section>}
    </section>
  </main>;
}
