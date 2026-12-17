import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { ENCOUNTERS_BY_ID, CAMPAIGNS, type BattleState, type HeroClassId } from '../engine';
import type { BoardApp } from '../renderer/BoardApp';
import { DEBUG_FX_KINDS, type DebugFxKind } from '../renderer/debugFx';
import { sharedSound } from '../renderer/Sound';
import { VISUAL_THEMES, type VisualThemeId } from '../themeTokens';
import type { ThemePack } from '../themes/types';
import { getStorageSummary } from './sessionStore';
import { BugIcon, CloseIcon } from './Icons';
import { DebugSelect } from './DebugSelect';
import { DebugPerformance, readBoardTelemetry, readPerformancePreference, savePerformancePreference } from './DebugPerformance';
import {
  dispatchDebugFxAction,
  resolveDebugBattlePatch,
  type DebugPreviewKind,
} from './debugActions';
import {
  DEBUG_ASCENSION_LEVELS,
  DEBUG_BATTLE_PRESETS,
  DEBUG_FX_LABELS,
  DEBUG_VISUAL_THEME_IDS,
  HERO_CLASS_IDS,
  createDebugCampaign,
  createDebugEncounter,
  createDebugScene,
  debugAscensionLabel,
  getDebugBossAndEliteEncounters,
  getDebugVoices,
  type DebugContextOptions,
  type DebugScene,
  type DebugSceneState,
} from './debugPresets';

export {
  DEBUG_BATTLE_PRESETS,
  DEBUG_FX_LABELS,
  createDebugCampaign,
  createDebugEncounter,
  createDebugScene,
  debugAscensionLabel,
  getDebugBossAndEliteEncounters,
  getDebugVoices,
  type DebugContextOptions,
  type DebugPreviewKind,
  type DebugScene,
  type DebugSceneState,
};

const DEBUG_POS_KEY = 'irogue.debugPos';
interface DebugPos { x: number; y: number }
function loadDebugPos(): DebugPos | null {
  try {
    const raw = sessionStorage.getItem(DEBUG_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DebugPos>;
    if (typeof parsed.x === 'number' && Number.isFinite(parsed.x) && typeof parsed.y === 'number' && Number.isFinite(parsed.y)) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch { /* sessionStorage 不可用时使用默认位置 */ }
  return null;
}
function saveDebugPos(pos: DebugPos): void {
  try { sessionStorage.setItem(DEBUG_POS_KEY, JSON.stringify(pos)); } catch { /* 忽略受限存储 */ }
}
function clampDebugPos(x: number, y: number, barW: number, barH: number): DebugPos {
  const vw = window.visualViewport?.width ?? window.innerWidth;
  const vh = window.visualViewport?.height ?? window.innerHeight;
  const pad = 8;
  return {
    x: Math.round(Math.max(pad, Math.min(vw - barW - pad, x))),
    y: Math.round(Math.max(pad, Math.min(vh - barH - pad, y))),
  };
}

export default function DebugPanel({
  theme, board, battle, onBoot, onScene, onBattle, onPreview, onQueueFx, onDisableDebug, visualTheme, onVisualTheme, onGuide,
}: {
  theme: ThemePack;
  board: () => BoardApp | null;
  battle: () => BattleState | null;
  onBoot: () => void;
  onScene: (scene: DebugSceneState) => void;
  onBattle: (state: BattleState) => void;
  onPreview: (kind: DebugPreviewKind) => void;
  onQueueFx?: (kind: DebugFxKind) => void;
  onDisableDebug?: () => void;
  visualTheme?: VisualThemeId;
  onVisualTheme?: (id: VisualThemeId) => void;
  onGuide?: () => void;
}) {
  const [open, setOpen] = useState(false), [tab, setTab] = useState('fx'), [, tick] = useState(0), [message, setMessage] = useState('');
  const [roleIndex, setRoleIndex] = useState(0);
  const [voiceIndex, setVoiceIndex] = useState(0);
  const [autoCollapse, setAutoCollapse] = useState(true);
  const [transparency, setTransparency] = useState(0);
  const [lastFx, setLastFx] = useState<DebugFxKind | null>(null);
  const [demoClass, setDemoClass] = useState<HeroClassId>('concurrency');
  const [demoAscension, setDemoAscension] = useState<number>(0);
  const [pos, setPos] = useState<DebugPos | null>(loadDebugPos);
  const [dragging, setDragging] = useState(false);
  const [showPerformance, setShowPerformance] = useState(readPerformancePreference);
  const barRef = useRef<HTMLDivElement>(null);
  const scrollPositions = useRef(new Map<string, number>());
  // 面板收起或切换页签时，React 会卸载当前滚动区。卸载前读实际位置，
  // 新滚动区挂载时在首帧前还原，遥测刷新和拖动滑条都不会触发还原。
  const bindScroll = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    node.scrollTop = scrollPositions.current.get(tab) ?? 0;
    return () => { scrollPositions.current.set(tab, node.scrollTop); };
  }, [tab]);
  const dragRef = useRef<{ id: number; startX: number; startY: number; originX: number; originY: number; width: number; height: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  useEffect(() => {
    const syncBounds = () => {
      const rect = barRef.current?.getBoundingClientRect();
      setPos(prev => prev ? clampDebugPos(prev.x, prev.y, rect?.width || 88, rect?.height || 34) : prev);
    };
    window.addEventListener('resize', syncBounds);
    window.addEventListener('orientationchange', syncBounds);
    return () => { window.removeEventListener('resize', syncBounds); window.removeEventListener('orientationchange', syncBounds); };
  }, []);
  const onFabPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || event.isPrimary === false) return;
    suppressClickRef.current = false;
    const rect = barRef.current?.getBoundingClientRect() ?? event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      originX: rect.left, originY: rect.top, width: rect.width, height: rect.height, moved: false,
    };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* 忽略合成事件 */ }
  };
  const onFabPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    setDragging(true);
    const next = clampDebugPos(drag.originX + dx, drag.originY + dy, drag.width, drag.height);
    setPos(next);
  };
  const finishFabDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* 忽略 */ }
    if (drag.moved) {
      suppressClickRef.current = true;
      const next = clampDebugPos(drag.originX + (event.clientX - drag.startX), drag.originY + (event.clientY - drag.startY), drag.width, drag.height);
      setPos(next);
      saveDebugPos(next);
    }
  };
  useEffect(() => { if (!open) return; const id = setInterval(() => tick(v => v + 1), 500); return () => clearInterval(id); }, [open]);
  const collapseIfNeeded = () => { if (autoCollapse) setOpen(false); };
  const contextOptions: DebugContextOptions = { classId: demoClass, ascensionLevel: demoAscension };
  const scene = (s: DebugScene, autoClose = true) => { onScene(createDebugScene(s, contextOptions)); setMessage('已切换演示场景，玩家存档保持原样。'); if (autoClose) collapseIfNeeded(); };
  const fx = (kind: DebugFxKind) => {
    setLastFx(kind);
    collapseIfNeeded();
    const mode = dispatchDebugFxAction({ kind, board: board(), contextOptions, onQueueFx, onScene });
    setMessage(mode === 'immediate' ? `已触发动效：${DEBUG_FX_LABELS[kind]}` : `已载入演示战场并排队播映：${DEBUG_FX_LABELS[kind]}`);
  };
  const patch = (
    mutate: (state: BattleState) => void,
    opts?: { label?: string; requirePhaseTwoBoss?: boolean; followFx?: DebugFxKind },
  ) => {
    const resolved = resolveDebugBattlePatch(battle(), mutate, {
      contextOptions,
      requirePhaseTwoBoss: opts?.requirePhaseTwoBoss,
    });
    if (resolved.mode === 'scene') {
      if (opts?.followFx) onQueueFx?.(opts.followFx);
      onScene(resolved.scene);
    } else {
      onBattle(resolved.battle);
      if (opts?.followFx) {
        const target = board();
        if (target && (typeof target.isReadyForFx !== 'function' || target.isReadyForFx())) {
          void target.ready.then(() => target.triggerDebugFx(opts.followFx!));
        } else {
          onQueueFx?.(opts.followFx);
        }
      }
    }
    setMessage(opts?.label ? `已生效：${opts.label}` : '战斗调试变更已生效。');
    collapseIfNeeded();
  };
  const preview = (kind: DebugPreviewKind, labelText: string) => {
    collapseIfNeeded();
    onPreview(kind);
    setMessage(`已开启预览：${labelText}`);
  };
  const audio = sharedSound.getDebugInfo(), telemetry = open && tab === 'scene' ? readBoardTelemetry(board()) : undefined, storage = getStorageSummary();
  const { bosses, elites } = getDebugBossAndEliteEncounters();
  const voices = open && tab === 'audio' ? getDebugVoices(theme) : [];
  const role = voices[roleIndex];
  const selected = role?.lines[voiceIndex];
  const { voiceEnabled, voiceVolume } = sharedSound.getSettings();

  return <aside className={`debug-lab ${open ? 'open' : ''}`} aria-label="调试实验室">{!open && <div ref={barRef} className={`debug-bar ${dragging ? 'is-dragging' : ''}`} style={pos ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' } : undefined}><button className="debug-pill debug-fab" aria-expanded={open} title="单击展开调试，拖动调整位置" aria-description="单击展开调试，拖动调整位置" onPointerDown={onFabPointerDown} onPointerMove={onFabPointerMove} onPointerUp={finishFabDrag} onPointerCancel={finishFabDrag} onClick={() => { if (suppressClickRef.current) { suppressClickRef.current = false; return; } setOpen(true); }}><BugIcon size={16}/>DEBUG</button>{lastFx && <button className="debug-pill debug-replay" onClick={() => fx(lastFx)}>重播 · {DEBUG_FX_LABELS[lastFx]}</button>}</div>}
  {showPerformance && <DebugPerformance board={board} onClose={() => { setShowPerformance(false); savePerformancePreference(false); }}/>}
  {open && <section className="debug-drawer" style={{ opacity: 1 - transparency / 100 }}>
    <header>
      <b>机房调试实验室</b>
      <div className="debug-header-actions">
        <button className="debug-pin-btn" aria-pressed={autoCollapse} onClick={() => setAutoCollapse(v => !v)}>{autoCollapse ? '自动收起' : '保持展开'}</button>
        {onDisableDebug && <button className="debug-disable-btn" onClick={() => { setOpen(false); onDisableDebug(); }}>关闭调试</button>}
        <button className="debug-close" aria-label="收起调试面板" onClick={() => setOpen(false)}><CloseIcon size={16}/></button>
      </div>
    </header>
    <label className="volume-control debug-transparency">
      <span>面板透明度</span>
      <input type="range" min="0" max="80" step="5" value={transparency} aria-label="面板透明度"
        aria-valuetext={`${transparency}%`} style={{ '--volume-fill': `${transparency / 80 * 100}%` } as CSSProperties}
        onChange={e => setTransparency(e.currentTarget.valueAsNumber)}/>
      <output>{transparency}%</output>
    </label>
    <div className="debug-tabs">
      {[['fx', '动效实验室'], ['audio', '音频与触觉'], ['scene', '场景与遥测']].map(([id, label]) =>
        <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    <div key={tab} ref={bindScroll} className="debug-scroll">
      {tab === 'fx' ? <>
        <div className="debug-buttons">{DEBUG_FX_KINDS.map(kind => <button key={kind} onClick={() => fx(kind)}>{DEBUG_FX_LABELS[kind]}</button>)}</div>
        <div className="debug-buttons">
          <button onClick={() => { collapseIfNeeded(); onBoot(); setMessage('正在重播开场预热动画'); }}>重播开场</button>
          <button onClick={() => preview('vs', '当前遭遇对决转场')}>预览对决转场</button>
          <button onClick={() => preview('vs_normal', '常规遭遇入场')}>入场 · 常规</button>
          <button onClick={() => preview('vs_elite', '精英压测入场')}>入场 · 精英</button>
          <button onClick={() => preview('vs_boss', '终局 Boss 入场')}>入场 · 终局Boss</button>
          <button onClick={() => preview('mulligan', '起手换牌')}>预览起手换牌</button>
          <button onClick={() => patch(s => { s.player.hp = 6; }, { label: '玩家可用性降至 6（低血告警）' })}>玩家可用性降至 6</button>
          <button onClick={() => scene('reward')}>领奖开箱爆光</button>
          {onGuide && <button onClick={() => { collapseIfNeeded(); onGuide(); setMessage('已打开玩法机制图解'); }}>打开玩法图解</button>}
        </div>
        <h3>Boss 二阶段全身过场预览</h3>
        <div className="debug-buttons">
          <button onClick={() => preview('cutscene_deadlock', '死锁监牢 · 碎冰锁链')}>死锁监牢 · 碎冰锁链</button>
          <button onClick={() => preview('cutscene_partition', '脑裂双魂 · 双魂裂变')}>脑裂双魂 · 双魂裂变</button>
          <button onClick={() => preview('cutscene_spike', '流量洪峰 · 洪峰加倍')}>流量洪峰 · 洪峰加倍</button>
          <button onClick={() => preview('cutscene_abyss', '深渊核心 · 自适应反制')}>深渊核心 · 自适应反制</button>
        </div>
      </> : tab === 'audio' ? <>
        {selected && <>
          <h3>角色语音 · {voices.length} 位 · {voices.reduce((sum, group) => sum + group.lines.length, 0)} 句</h3>
          <DebugSelect label="选择配音角色" value={roleIndex} options={voices.map(group => group.label + ' · ' + group.lines.length + ' 句')}
            onSelect={index => { sharedSound.stopVoice(); setMessage(''); setRoleIndex(index); setVoiceIndex(0); }}/>
          <DebugSelect label="选择角色台词" value={voiceIndex} options={role.lines.map(line => line.label)}
            onSelect={index => { sharedSound.stopVoice(); setMessage(''); setVoiceIndex(index); }}/>
          <p>{selected.text}</p>
          <div className="debug-buttons">
            <button onClick={() => {
              if (audio.muted) { setMessage('全局静音中，请点首页右上角的「开启声音」'); return; }
              if (!voiceEnabled) { setMessage('请在系统设置中开启角色语音'); return; }
              if (!voiceVolume) { setMessage('请在系统设置中调高角色语音音量'); return; }
              sharedSound.unlockSync();
              sharedSound.playVoice(role.id, selected.cue, 0, true);
              setMessage(role.label + ' · ' + (voiceIndex + 1) + '/' + role.lines.length);
            }}>试听台词</button>
            <button onClick={() => { sharedSound.stopVoice(); setMessage('已停止语音'); }}>停止语音</button>
          </div>
        </>}
        <pre>{JSON.stringify(audio, null, 2)}</pre>
        <button onClick={() => { sharedSound.unlockSync(); void sharedSound.unlock(true).then(() => { setMessage('音频引擎已解锁'); tick(v => v + 1); }); }}>解锁音频</button>
        <h3>场景 BGM</h3>
        <div className="debug-buttons">{(['home', 'map', 'battle', 'event', 'camp'] as const).map((s, i) => <button key={s} onClick={() => { sharedSound.unlockSync(); sharedSound.setAmbience(s); setMessage(`场景 BGM 已切至：${['首页', '地图', '战斗', '事件', '营地'][i]}`); tick(v => v + 1); }}>{['首页', '地图', '战斗', '事件', '营地'][i]}</button>)}</div>
        <h3>战斗强度</h3>
        <div className="debug-buttons">{(['normal', 'boss', 'boss_phase2'] as const).map((intensity, i) => <button key={intensity} onClick={() => { sharedSound.unlockSync(); sharedSound.setAmbience('battle'); sharedSound.setBattleIntensity(intensity); setMessage(`战斗配乐强度：${['常规', 'Boss', 'Boss 二阶段'][i]}`); tick(v => v + 1); }}>{['常规', 'Boss', 'Boss 二阶段'][i]}</button>)}</div>
        <h3>触觉波形</h3>
        <div className="debug-buttons">{(['light', 'heavy', 'break', 'victory'] as const).map((p, i) => <button key={p} onClick={() => { sharedSound.unlockSync(); setMessage(sharedSound.testHaptic(p) ? `试震已执行：${['轻触', '重击', '破盾', '胜利'][i]}` : '当前浏览器不支持系统震动，或震动开关已关闭。'); }}>{['轻触', '重击', '破盾', '胜利'][i]}</button>)}</div>
      </> : <>
        <button className="debug-monitor" aria-pressed={showPerformance} onClick={() => {
          savePerformancePreference(!showPerformance); setShowPerformance(!showPerformance);
        }}>性能浮窗 · 帧率与分辨率</button>
        <p className="muted">演示切换只影响当前页面；流派、压测与视觉主题由引擎注册表自动派生。</p>
        <h3>演示环境 · 流派与压测难度</h3>
        <div className="debug-buttons debug-buttons-3">
          {HERO_CLASS_IDS.map(id => <button key={id} aria-pressed={demoClass === id} onClick={() => { setDemoClass(id); setMessage(`演示流派已切至 ${theme.heroClasses[id].name}`); }}>{theme.heroClasses[id].name}</button>)}
        </div>
        <div className="debug-buttons debug-buttons-3">
          {DEBUG_ASCENSION_LEVELS.map(level => <button key={level} aria-pressed={demoAscension === level} onClick={() => { setDemoAscension(level); setMessage(`演示难度已设为 ${debugAscensionLabel(level)}`); }}>{debugAscensionLabel(level)}</button>)}
        </div>
        {onVisualTheme && <>
          <h3>视觉外观快切</h3>
          <div className="debug-buttons">
            {DEBUG_VISUAL_THEME_IDS.map(id => <button key={id} aria-pressed={visualTheme === id} onClick={() => { onVisualTheme(id); setMessage(`视觉外观已切至 ${VISUAL_THEMES[id].name}`); }}>{VISUAL_THEMES[id].name}</button>)}
          </div>
        </>}
        <h3>战场状态预设</h3>
        <div className="debug-buttons">
          {DEBUG_BATTLE_PRESETS.map(preset => <button key={preset.id} title={preset.description} onClick={() => { onScene(preset.build(contextOptions)); setMessage(`已载入预设：${preset.label}`); collapseIfNeeded(); }}>{preset.label}</button>)}
        </div>
        <h3>快捷场景</h3>
        <div className="debug-buttons">{(['home', 'map', 'battle1', 'battle4', 'battle6', 'battle8', 'camp', 'event', 'reward', 'victory'] as const).map((s, i) => <button key={s} onClick={() => scene(s)}>{['首页', '肉鸽地图', 'L1 常规战', 'L4 缓存雪崩精英', 'L6 脑裂精英', 'L8 终极 Boss', '营地', '事件', '领奖', '胜利战报'][i]}</button>)}</div>
        <h3>战中快捷操作</h3>
        <div className="debug-buttons">
          <button onClick={() => patch(s => { s.player.energy = s.player.maxEnergy = 10; }, { label: '补满 10 算力' })}>补满 10 算力</button>
          <button onClick={() => patch(s => { const count = Math.min(2, 10 - s.player.hand.length, s.player.deck.length); s.player.hand.push(...s.player.deck.splice(0, count)); }, { label: '摸 2 张牌' })}>摸 2 张牌</button>
          <button onClick={() => patch(s => { s.player.heroPowerUsedThisTurn = false; s.player.heroPowerCooldownLeft = 0; }, { label: '刷新英雄技能' })}>刷新英雄技能</button>
          <button onClick={() => patch(s => { s.player.cardsPlayedThisTurn = Math.max(1, s.player.cardsPlayedThisTurn); }, { label: '连击就绪' })}>触发连击就绪</button>
          <button onClick={() => {
            sharedSound.unlockSync();
            sharedSound.setAmbience('battle');
            sharedSound.setBattleIntensity('boss_phase2');
            patch(s => {
              const enc = ENCOUNTERS_BY_ID[s.encounterId];
              const threshold = s.enemyPhaseTwoHpThreshold ?? enc?.phaseTwoHpThreshold ?? Math.ceil(s.enemy.maxHp / 2);
              s.enemy.hp = Math.min(s.enemy.hp, Math.max(1, threshold));
              s.enemyPhaseTwoTriggered = true;
            }, { label: '敌方进入二阶段过载', requirePhaseTwoBoss: true, followFx: 'bossPhase2' });
          }}>敌方降至二阶段</button>
          <button onClick={() => patch(s => { s.enemy.hp = 0; s.phase = 'ended'; s.winner = 'player'; }, { label: '一键胜利结算' })}>一键胜利</button>
        </div>
        <h3>全量 Boss 与精英直达</h3>
        <div className="debug-buttons">
          {bosses.map(enc => <button key={enc.id} onClick={() => { onScene(createDebugEncounter(enc.id, contextOptions)); setMessage(`已直达 Boss：${theme.encounters[enc.id]?.name ?? enc.id}`); collapseIfNeeded(); }}>Boss · {theme.encounters[enc.id]?.name ?? enc.id}</button>)}
          {elites.map(enc => <button key={enc.id} onClick={() => { onScene(createDebugEncounter(enc.id, contextOptions)); setMessage(`已直达精英：${theme.encounters[enc.id]?.name ?? enc.id}`); collapseIfNeeded(); }}>精英 · {theme.encounters[enc.id]?.name ?? enc.id}</button>)}
        </div>
        <h3>四大战役</h3>
        <div className="debug-buttons">
          {CAMPAIGNS.map(campaign => <button key={campaign.id} onClick={() => { onScene(createDebugCampaign(campaign.id, false, contextOptions)); setMessage('已启动十层演示战役'); collapseIfNeeded(); }}>{theme.campaigns[campaign.id].name}</button>)}
          <button onClick={() => { onScene(createDebugCampaign('campaign_genesis', true, contextOptions)); setMessage('已进入线上告警诊断台'); collapseIfNeeded(); }}>线上告警诊断台</button>
        </div>
        <h3>棋盘遥测</h3>
        <pre>{JSON.stringify(telemetry ?? { status: '当前没有战斗棋盘', width: window.innerWidth, height: window.innerHeight }, null, 2)}</pre>
        <h3>本地存储键</h3>
        <pre>{storage.keys.join('\n') || '暂无存储'}</pre>
        <button onClick={() => { try { for (const key of storage.keys) localStorage.removeItem(key); scene('home'); setMessage('本地游戏存储已清空。'); } catch { setMessage('浏览器拒绝清空存储。'); } }}>清空本地游戏存储</button>
        <p>{theme.name}</p>
      </>}
    </div>
    {message && <p className="debug-feedback" role="status">{message}</p>}
  </section>}</aside>;
}
