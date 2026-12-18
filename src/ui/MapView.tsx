import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { battleModifierLabel, timedRunEffectLabel } from './battleModifiers';
import {
  BOSS_VARIANTS_BY_ID,
  CHALLENGE_MODES_BY_ID,
  ENCOUNTERS_BY_ID,
  EVENTS_BY_ID,
  getAscensionRules,
  getBattleBudgetReward,
  getRulesVersion,
  hasWave1Rules,
  LOADOUTS_BY_ID,
  type MapNodeType,
  type RunState,
} from '../engine';
import { getEventPresentation } from '../themes/formatCard';
import type { ThemePack } from '../themes/types';
import { BattleSwordsIcon, EliteSkullIcon, EventOrbIcon, CampFireIcon, MarketIcon, LabIcon, BossCrownIcon, HeartIcon, BudgetIcon, DeckIcon, CodexIcon, SettingsIcon, HomeIcon, CheckIcon, LockIcon, CloseIcon, ChevronRightIcon } from './Icons';
import { anchoredHint } from './anchoredHint';
import { RelicBar } from './RelicBar';
import type { Inspection } from './state';

export const ACT_TITLES = ['接入边界与并发', '缓存与读路径优化', '并发安全与一致性', '编排容灾与零点洪峰'];
const actNames = ['第一幕', '第二幕', '第三幕', '第四幕'];
const nodeIcons: Record<MapNodeType, typeof BattleSwordsIcon> = { battle: BattleSwordsIcon, elite: EliteSkullIcon, event: EventOrbIcon, camp: CampFireIcon, market: MarketIcon, lab: LabIcon, boss: BossCrownIcon };

export function MapView({ run, theme, onNode, onDeck, onCodex, onSettings, onHome, onInspect }: {
  run: RunState; theme: ThemePack; onNode: (id: string) => void; onDeck: () => void; onCodex: () => void; onSettings: () => void; onHome: () => void; onInspect: (t: Inspection) => void;
}) {
  const [focused, setFocused] = useState<string | null>(null);
  const [hoverTarget, setHoverTarget] = useState<HTMLButtonElement | null>(null);
  const [previewNodeId, setPreviewNodeId] = useState<string | null>(null);
  const lastPointerType = useRef<string>('mouse');
  const rv = getRulesVersion(run);
  const isV2 = hasWave1Rules(run);
  const campHealAmount = getAscensionRules(run.ascensionLevel ?? 0, rv).campHeal;
  const campaign = theme.campaigns[run.campaignId], layers = Math.max(...run.map.nodes.map(n => n.layer));
  const focusNode = run.map.nodes.find(n => n.id === focused);
  const previewNode = run.map.nodes.find(n => n.id === previewNodeId);
  const activeTipNode = previewNode ?? focusNode;
  const tip = activeTipNode?.encounterId
    ? theme.encounters[activeTipNode.encounterId].subtitle
    : activeTipNode?.eventId
      ? getEventPresentation(theme, activeTipNode.eventId, rv).subtitle
      : activeTipNode?.type === 'market'
        ? '消费预算采购卡牌、普通/核心插件与删牌服务。'
        : activeTipNode?.type === 'lab'
          ? '首领战前永久定制：复制、移除、关键词注入或极限优化。'
          : '发光节点可前往，先查看路线与收益。';
  const allowed = run.currentNodeId ? run.map.nodes.find(n => n.id === run.currentNodeId)!.nextIds : [run.map.startNodeId];
  const currentAct = run.map.nodes.find(n => n.id === (allowed[0] ?? run.currentNodeId))?.act ?? 1;
  const hero = theme.heroClasses[run.classId ?? 'concurrency'];
  const bossId = run.map.nodes.find(n => n.layer === layers && n.type === 'boss')?.encounterId;
  const boss = bossId ? theme.encounters[bossId] : undefined;
  const bossVariant = run.bossVariantId ? BOSS_VARIANTS_BY_ID[run.bossVariantId] : undefined;
  const challengeDef = run.challengeMode ? CHALLENGE_MODES_BY_ID[run.challengeMode] : undefined;
  const loadoutDef = run.loadoutId ? LOADOUTS_BY_ID[run.loadoutId] : undefined;
  const normalBattleBudget = getBattleBudgetReward('battle', run.challengeMode);
  const mapScroll = useRef<HTMLDivElement>(null);
  const alignNode = (instant: boolean) => {
    const container = mapScroll.current;
    if (!container) return;
    const selected = previewNodeId ? container.querySelector('.map-node.preview-selected') : null;
    const target = selected ?? container.querySelector('.map-node.reachable') ?? container.querySelector('.map-node.current');
    if (!target) return;
    const bounds = container.getBoundingClientRect();
    const sheet = selected ? container.parentElement?.querySelector('.map-node-sheet') : null;
    const visibleTop = bounds.top + 8;
    const visibleBottom = sheet ? Math.min(bounds.bottom, sheet.getBoundingClientRect().top) - 12 : bounds.bottom;
    const rect = target.getBoundingClientRect();
    let delta = 0;
    if (selected) {
      if (rect.bottom > visibleBottom) delta = rect.bottom - visibleBottom;
      else if (rect.top < visibleTop) delta = rect.top - visibleTop;
    } else if (rect.bottom > visibleBottom + 8 || rect.top < visibleTop - 8) {
      delta = rect.top - bounds.top - (container.clientHeight - rect.height) * .4;
    }
    if (Math.abs(delta) < 1) return;
    const reduce = instant || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) container.scrollTop += delta;
    else container.scrollBy({ top: delta, behavior: 'smooth' });
  };
  const alignNodeRef = useRef(alignNode);
  alignNodeRef.current = alignNode;
  // 从战利品、事件和存档返回时，让下一层路线落在可操作区，保留前后两层作参照。
  useEffect(() => {
    alignNodeRef.current(true);
  }, [run.currentNodeId]);
  useEffect(() => {
    if (!previewNodeId) return;
    const id = requestAnimationFrame(() => alignNodeRef.current(false));
    return () => cancelAnimationFrame(id);
  }, [previewNodeId]);
  // 仅在真实横竖屏切换或宽度大幅变化时把选中/可达节点拉回可视区，避免移动端地址栏收起打断手动滚动。
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let lastWidth = window.innerWidth;
    let lastLandscape = window.innerWidth > window.innerHeight;
    let raf1 = 0, raf2 = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleAlign = () => {
      cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); clearTimeout(timer);
      raf1 = requestAnimationFrame(() => {
        alignNodeRef.current(true);
        raf2 = requestAnimationFrame(() => alignNodeRef.current(true));
      });
      timer = setTimeout(() => alignNodeRef.current(true), 220);
    };
    const onResize = () => {
      const w = window.innerWidth, landscape = w > window.innerHeight;
      if (landscape === lastLandscape && Math.abs(w - lastWidth) <= 40) return;
      lastWidth = w;
      lastLandscape = landscape;
      scheduleAlign();
    };
    const onOrientation = () => {
      lastWidth = window.innerWidth;
      lastLandscape = window.innerWidth > window.innerHeight;
      scheduleAlign();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onOrientation);
    return () => {
      cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); clearTimeout(timer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onOrientation);
    };
  }, []);
  const position = (id: string) => {
    const n = run.map.nodes.find(n => n.id === id)!;
    const peers = run.map.nodes.filter(p => p.layer === n.layer);
    return { x: peers.length === 1 ? 300 : peers.indexOf(n) === 0 ? 180 : 420, y: 85 + (n.layer - 1) * 125 };
  };

  const handleNodeClick = (nodeId: string) => {
    // 移动端触屏采用「首点预览详情，二次点或点按钮进入」两步防误触，桌面鼠标沿用悬停预览 + 单击即进。
    if (lastPointerType.current === 'touch') {
      if (previewNodeId === nodeId) {
        setPreviewNodeId(null);
        onNode(nodeId);
      } else {
        setPreviewNodeId(nodeId);
      }
      return;
    }
    setFocused(nodeId);
    setPreviewNodeId(null);
    onNode(nodeId);
  };

  const previewEncounter = previewNode?.encounterId ? theme.encounters[previewNode.encounterId] : undefined;
  const previewEncDef = previewNode?.encounterId ? ENCOUNTERS_BY_ID[previewNode.encounterId] : undefined;
  const previewEvent = previewNode?.eventId ? getEventPresentation(theme, previewNode.eventId, rv) : undefined;
  const previewDiag = previewNode?.type === 'event' && !!previewNode.eventId && EVENTS_BY_ID[previewNode.eventId]?.kind === 'diagnostic';
  const previewLeadsToElite = previewNode ? previewNode.nextIds.every(id => run.map.nodes.find(n => n.id === id)?.type === 'elite') : false;

  return <main className="map-screen" style={{ '--campaign-accent': campaign.themeColor } as CSSProperties}>
    <div className="sector-scene" aria-hidden="true">
      <img className="sector-depth" src={theme.scenes.homeBg} alt=""/>
      <img className="sector-hero" src={hero.bodyArtPath ?? hero.avatarPath} alt=""/>
      {boss && <img className="sector-boss" src={boss.bodyArtPath ?? boss.avatarPath} alt=""/>}
    </div>
    <header className="run-bar">
      <span className="map-campaign"><b>{campaign.name}</b><small>第 {run.stage}/{layers} 层 · 压测 L{run.ascensionLevel ?? 0}</small></span>
      <span className="hp-readout"><HeartIcon/>{run.playerHp}/{run.playerMaxHp}<progress max={run.playerMaxHp} value={run.playerHp}/></span>
      {isV2 && <span className="budget-readout" aria-label={`当前预算 ${run.budget ?? 0}`} title="本局预算：用于资源市场、架构实验室与二次重随"><BudgetIcon size={16}/>{run.budget ?? 0}</span>}
      <button onClick={onDeck}><DeckIcon/>{run.deck.length}</button>
      {(run.ascensionLevel ?? 0) > 0 && <span className="ascension-badge">压测 L{run.ascensionLevel}</span>}
      <RelicBar relicIds={run.relicIds} theme={theme} rulesVersion={rv} onInspect={onInspect}/>
      <nav>
        <button aria-label="架构图鉴" onClick={onCodex}><CodexIcon/></button>
        <button aria-label="设置" onClick={onSettings}><SettingsIcon/></button>
        <button aria-label="返回主菜单" onClick={onHome}><HomeIcon/></button>
      </nav>
    </header>
    <div className={previewNode ? 'map-scroll has-sheet' : 'map-scroll'} ref={mapScroll}>
      <div className="map-intro">
        <span className="eyebrow">THE DESCENT / SECTOR {run.stage}{run.dailyDate ? ` · DAILY ${run.dailyDate}` : ''}</span>
        <h1>{campaign.name}</h1>
        <p>{hero.title}{loadoutDef ? `（${loadoutDef.name}）` : ''} · {campaign.subtitle}</p>
        {(challengeDef || bossVariant || run.dailyDate) && <div className="map-run-badges">
          {run.dailyDate && <span className="map-run-badge is-daily">每日挑战 · {run.dailyDate}</span>}
          {challengeDef && <span className="map-run-badge is-challenge" title={challengeDef.summary}>{challengeDef.badge}</span>}
          {bossVariant && <span className="map-run-badge is-variant" title={bossVariant.detail}>终局首领：{bossVariant.badge}（{bossVariant.summary}）</span>}
        </div>}
        <p className="map-tactical-tip" role="status">{tip}</p>
      </div>
      {(run.nextBattleModifiers?.length || run.timedEffects?.length) ? <aside className="tactical-advantages">
        <b>{run.nextBattleModifiers?.length ? '已激活下战战术优势' : '已激活长期效果'}</b>
        {run.nextBattleModifiers?.map((modifier, index) => <span key={`m-${index}`}>{battleModifierLabel(modifier)}</span>)}
        {run.timedEffects?.map(effect => (
          <span key={effect.id} className={effect.clearableNegative || effect.bossOnly ? 'timed-neg' : 'timed-pos'}>
            {timedRunEffectLabel(effect, theme, run.deck)}
          </span>
        ))}
      </aside> : null}
      <div className="act-milestones">{ACT_TITLES.map((title, i) => {
        const actNum = i + 1, status = actNum < currentAct ? 'completed' : actNum === currentAct ? 'active' : 'locked';
        return <div key={title} className={status} aria-label={`${actNames[i]} ${title} ${status === 'locked' ? '未解锁' : status === 'completed' ? '已通关' : '当前章节'}`}>
          <div className="act-head"><small>{actNames[i]}</small><span className={`act-badge ${status}`}>{status === 'locked' ? <><LockIcon size={11}/>未解锁</> : status === 'completed' ? <><CheckIcon size={11}/>已通关</> : '进行中'}</span></div>
          <b>{title}</b>
        </div>;
      })}</div>
      <div className="star-map" style={{ height: Math.max(...run.map.nodes.map(n => n.layer)) * 125 + 40 }}>
        <svg className="map-routes" viewBox={`0 0 600 ${layers * 125 + 40}`} preserveAspectRatio="none" aria-hidden="true">
          {run.map.nodes.flatMap(n => n.nextIds.map((id, index) => {
            const a = position(n.id), b = position(id);
            const active = run.visitedNodeIds.includes(n.id) && (allowed.includes(id) || run.visitedNodeIds.includes(id));
            const route = `M${a.x} ${a.y} C${a.x} ${a.y + 65},${b.x} ${b.y - 65},${b.x} ${b.y}`;
            const sendsPacket = run.currentNodeId ? n.id === run.currentNodeId && allowed.includes(id) : n.id === run.map.startNodeId && index === 0;
            return <g key={`${n.id}-${id}`}>
              <path vectorEffect="non-scaling-stroke" strokeWidth={1.8} className={active ? 'route active' : allowed.includes(n.id) ? 'route upcoming' : 'route'} d={route}/>
              {(focused === n.id || focused === id || previewNodeId === n.id || previewNodeId === id) && <path vectorEffect="non-scaling-stroke" strokeWidth={1.8} className="route route-focused" d={route}/>}
              {sendsPacket && <g transform={`translate(${a.x} ${a.y})`}>
                <g className="route-signal" style={{ '--route-x': `${b.x - a.x}px` } as CSSProperties}>
                  <circle r="3.5"/>
                </g>
              </g>}
            </g>;
          }))}
        </svg>
        {run.map.nodes.map(n => {
          const diagnostic = n.type === 'event' && !!n.eventId && EVENTS_BY_ID[n.eventId]?.kind === 'diagnostic';
          const Icon = diagnostic ? EventOrbIcon : nodeIcons[n.type as MapNodeType];
          const pos = position(n.id), visited = run.visitedNodeIds.includes(n.id), reachable = allowed.includes(n.id);
          return <button
            key={n.id}
            className={`map-node ${n.type} ${diagnostic ? 'diagnostic' : ''} ${visited ? 'completed' : ''} ${reachable ? 'reachable' : ''} ${n.id === run.currentNodeId ? 'current' : ''} ${previewNodeId === n.id ? 'preview-selected' : ''}`}
            style={{ left: `${pos.x / 6}%`, top: pos.y }}
            disabled={!reachable}
            onPointerEnter={e => {
              if (e.pointerType !== 'mouse') return;
              setFocused(n.id);
              setHoverTarget(e.currentTarget);
            }}
            onPointerLeave={e => {
              if (e.pointerType !== 'mouse') return;
              setFocused(null);
              setHoverTarget(null);
            }}
            onFocus={e => {
              if (lastPointerType.current === 'touch') return;
              setFocused(n.id);
              if (e.currentTarget.matches(':focus-visible')) setHoverTarget(e.currentTarget);
            }}
            onBlur={() => {
              setFocused(prev => (prev ? null : prev));
              setHoverTarget(prev => (prev ? null : prev));
            }}
            onPointerDown={e => {
              const kind = e?.pointerType ?? 'mouse';
              lastPointerType.current = kind;
              if (kind === 'mouse') setFocused(n.id);
            }}
            onClick={() => handleNodeClick(n.id)}
            title={n.type === 'elite' ? '精英压测 · 胜利获得架构插件' : n.encounterId ? theme.encounters[n.encounterId].subtitle : theme.terminology.mapNodeLabels[n.type]}
          >
            <span className="node-emblem">
              {n.type === 'boss' && n.layer === layers && !visited && <i className="boss-alert" aria-hidden="true"/>}
              {visited ? <CheckIcon size={28}/> : <Icon size={n.type === 'boss' ? 38 : 28}/>}
            </span>
            <b>{diagnostic ? '告警诊断' : theme.terminology.mapNodeLabels[n.type]}</b>
            <small><span className="node-sub-tag">{actNames[n.act - 1]} · 第 {n.layer} 层</span>{n.type === 'elite' ? <span className="node-sub-tag"> · 插件奖励</span> : n.type === 'boss' && bossVariant ? <span className="node-sub-tag"> · {bossVariant.name}</span> : diagnostic && n.layer === 3 && isV2 ? <span className="node-sub-tag"> · 直通精英</span> : ''}</small>
            {hoverTarget && focused === n.id && !previewNode && anchoredHint(hoverTarget,
              <span className="micro-hint node-preview">
                {n.encounterId
                  ? `${theme.encounters[n.encounterId].name}${n.type === 'boss' && bossVariant ? ` · ${bossVariant.badge}（${bossVariant.summary}）` : ''}`
                  : n.eventId
                    ? `${getEventPresentation(theme, n.eventId, rv).title}${diagnostic && n.layer === 3 && isV2 ? '（完成后直通第 4 层精英）' : ''}`
                    : n.type === 'market'
                      ? `资源市场 · 购牌 / 插件 / 删牌${run.challengeMode === 'tight_budget' ? '（全商品 +1 预算）' : ''}`
                      : n.type === 'lab'
                        ? '架构实验室 · 复制 / 删牌 / 注入 / 优化'
                        : run.challengeMode === 'zero_downtime'
                          ? '零停机禁回血 · 仅可升级 / 下线'
                          : `恢复 ${campHealAmount} 可用性 / 升级 / 下线`}
              </span>,
              true,
            )}
          </button>;
        })}
      </div>
    </div>

    {previewNode && (
      <aside className={`map-node-sheet type-${previewNode.type}`} role="region" aria-label="节点情报预览">
        <div className="map-sheet-body">
          {previewEncounter && (
            <img className="map-sheet-art" src={previewEncounter.bodyArtPath ?? previewEncounter.avatarPath} alt=""/>
          )}
          <div className="map-sheet-copy">
            <span className="eyebrow">
              {actNames[previewNode.act - 1]} · 第 {previewNode.layer} 层 · {previewDiag ? '线上告警诊断' : theme.terminology.mapNodeLabels[previewNode.type]}
            </span>
            <h3>
              {previewEncounter
                ? previewEncounter.name
                : previewEvent
                  ? previewEvent.title
                  : previewNode.type === 'market'
                    ? '资源市场'
                    : previewNode.type === 'lab'
                      ? '架构实验室'
                      : '调优营地'}
            </h3>
            <p>
              {previewEncounter
                ? previewEncounter.subtitle
                : previewEvent
                  ? previewEvent.subtitle
                  : previewNode.type === 'market'
                    ? `当前预算 ${run.budget ?? 0}：可购买 3 张精选单卡、普通/核心插件与删牌服务。`
                    : previewNode.type === 'lab'
                      ? `当前预算 ${run.budget ?? 0}：可执行一次复制、移除、关键词注入或 0 预算极限优化。`
                      : `可选择热修复恢复 ${campHealAmount} 点可用性、锻造金卡或下线技术债。`}
            </p>
            <div className="map-sheet-tags">
              {previewEncDef && <span>敌方可用性 {previewEncDef.maxHp + (previewNode.empowered ? 4 : 0)}</span>}
              {previewEncDef?.hasPhaseTwo && <span className="tag-boss">含二阶段形态</span>}
              {previewNode.type === 'boss' && bossVariant && <span className="tag-boss">{bossVariant.badge} · {bossVariant.summary}</span>}
              {previewNode.type === 'elite' && <span className="tag-reward">胜出掉落{theme.terminology.relicName}{isV2 ? ' +5 预算' : ''}</span>}
              {previewNode.type === 'battle' && isV2 && <span className="tag-reward">胜出 +{normalBattleBudget} 预算</span>}
              {previewDiag && <span className="tag-diag">命中根因获下战先手优势{isV2 ? ' +2 预算' : ''}</span>}
              {previewDiag && previewLeadsToElite && <span className="tag-emp">完成后直通第 4 层精英战</span>}
              {previewNode.empowered && <span className="tag-emp">强化遭遇</span>}
            </div>
          </div>
        </div>
        <div className="map-sheet-actions">
          <button type="button" aria-label="关闭节点预览" onClick={() => setPreviewNodeId(null)}><CloseIcon size={16}/>取消</button>
          <button type="button" className="primary" onClick={() => { const id = previewNode.id; setPreviewNodeId(null); onNode(id); }}>进入节点<ChevronRightIcon size={15}/></button>
        </div>
      </aside>
    )}
  </main>;
}
