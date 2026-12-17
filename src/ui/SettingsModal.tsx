import { useEffect, useState, useCallback, useRef, type ChangeEvent, type CSSProperties, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import type { ThemePack } from '../themes/types';
import { THEMES } from '../themes/gameRegistry';
import { APP_VERSION } from '../version';
import { Modal } from './Modal';
import { type GameSettings, getDisplayMode, isMobileBrowser } from './settingsStore';
import { useFullscreenControl } from './FullscreenButton';
import { VISUAL_THEMES, type VisualThemeId } from '../themeTokens';
import { loadVoiceManifest, voiceLine } from '../renderer/VoicePlayer';
import { createShuffleBag, drawFromShuffleBag } from '../renderer/HeroQuips';
import { sharedSound } from '../renderer/Sound';
import { getStorageSummary } from './sessionStore';
import {
  applySaveImport,
  buildSaveArchive,
  buildSaveFilename,
  encodeSaveCode,
  exportSaveJson,
  hasImportRollback,
  parseSaveImport,
  rollbackLastImport,
  SAVE_SCHEMA_VERSION,
  type SaveImportMode,
  type SaveImportParseResult,
  type SavePayloadV1,
} from './saveTransfer';
import { ToggleSwitch } from './ToggleSwitch';
import { InstallGuideSteps } from './InstallGuide';
import { VolumeOnIcon, MusicIcon, MicrophoneIcon, VibrateIcon, ScreenShakeIcon, FullscreenEnterIcon, CheckIcon, CompassIcon, AdvisorAstrolabeIcon, ChevronRightIcon, InfoIcon, CopyIcon, DownloadIcon, UploadIcon, UndoIcon } from './Icons';

type SettingInfoId = 'screenShake' | 'visualTheme' | 'speedMultiplier' | 'quality' | 'autoResume' | 'alwaysShowBootSplash';

interface PopoverGeometry {
  id: SettingInfoId;
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  arrowX: number;
  placement: 'top' | 'bottom';
}

function measurePopover(id: SettingInfoId, button: HTMLElement): PopoverGeometry {
  const rect = button.getBoundingClientRect();
  const panel = button.closest('.settings-panel')?.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const minLeft = panel ? Math.max(12, panel.left + 12) : 12;
  const maxRight = panel ? Math.min(vw - 12, panel.right - 12) : vw - 12;
  const width = Math.min(288, Math.max(200, maxRight - minLeft));
  const anchorX = rect.left + rect.width / 2;
  const left = Math.round(Math.max(minLeft, Math.min(maxRight - width, anchorX - width / 2)));
  const arrowX = Math.round(Math.max(14, Math.min(width - 14, anchorX - left)));
  const spaceBelow = vh - rect.bottom;
  const placeTop = spaceBelow < 138 && rect.top > spaceBelow;
  return placeTop
    ? { id, left, width, bottom: Math.round(vh - rect.top + 9), arrowX, placement: 'top' }
    : { id, left, width, top: Math.round(rect.bottom + 9), arrowX, placement: 'bottom' };
}

const SETTING_INFO: Record<SettingInfoId, { title: string; detail: string }> = {
  screenShake: {
    title: '屏幕震动',
    detail: '重击、雷击、破盾、首领技能与终结时会触发战场画面微震；关闭后仅停用画布震动，完整保留特效、音效与血条反馈。',
  },
  visualTheme: {
    title: '界面风格',
    detail: '仅切换全站配色、边框与卡牌展示材质，实时生效且保持玩法规则一致。「金青双极」偏暖钛金属质感，「电光赛博」偏冷青终端质感。',
  },
  speedMultiplier: {
    title: '动画速度',
    detail: '仅加快战斗内的出牌、攻击冲刺、弹道与结算特效节奏（约 1.5 倍速）。首领独占登场与二阶段转场演出保持原速，播放时仍可轻点跳过。',
  },
  quality: {
    title: '画质档位',
    detail: '「高画质」启用最高 2× 渲染倍率、180 粒子上限、场景火花与待机呼吸微动；「省电模式」降至 1.5× 倍率、90 粒子上限、停用持续微动并缩短转场延迟，发热与耗电更低。',
  },
  autoResume: {
    title: '刷新自动恢复上次进度',
    detail: '开启后，重新打开或刷新网页且存在未打完的征程时，直接回到上次房间或战场；关闭后每次先回首页，可再手动点「继续征程」。',
  },
  alwaysShowBootSplash: {
    title: '每次启动显示开场动画',
    detail: '控制刷新或续局进入时是否重播三卡点亮开场画面；关闭时仅首次进入播放，续局直接进场。',
  },
};

const VISUAL_THEME_HINT: Record<VisualThemeId, string> = {
  'titanium-bronze': '暖钛金与冷电青双极材质，实时切换，保持玩法一致',
  'cyber-cyan': '深空碳黑与电光青赛博终端，实时切换，保持玩法一致',
};

const SPEED_HINT: Record<1 | 1.5, string> = {
  1: '标准战斗节奏，完整呈现每次出牌、冲刺与结算动画',
  1.5: '加快战斗内出牌、攻击与结算特效节奏（首领转场保持原速）',
};

const QUALITY_HINT: Record<'high' | 'eco', string> = {
  high: '最高 2× 分辨率、全量粒子与待机微动，画面最精致',
  eco: '1.5× 分辨率、粒子减半并停用持续微动，更省电低温',
};
async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* 非 HTTPS 局域网或权限受限时走选区复制兜底。 */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    area.style.pointerEvents = 'none';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}

function formatExportTime(timestamp: number | null): string {
  if (!timestamp) return '未知时间';
  try {
    const d = new Date(timestamp);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '未知时间';
  }
}

export function SettingsModal({ theme, muted, settings, onChange, onClose, onTheme, onClearRun, onResetLearning, onFullscreen, onGuide, onApplySave, storageSummary = getStorageSummary() }: { storageSummary?: ReturnType<typeof getStorageSummary>; theme: ThemePack; muted: boolean; settings: GameSettings; onChange: (s: GameSettings) => void; onClose: () => void; onTheme: (id: string) => void; onClearRun: () => void; onResetLearning: () => void; onFullscreen: () => void; onGuide?: () => void; onApplySave?: (payload: SavePayloadV1) => void }) {
  const [confirm, setConfirm] = useState<'run' | 'learning' | null>(null);
  const fullscreenControl = useFullscreenControl();
  const [popover, setPopover] = useState<PopoverGeometry | null>(null);
  const [exportModal, setExportModal] = useState<{ code: string; copied: boolean } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<SaveImportMode>('replace');
  const [importParse, setImportParse] = useState<SaveImportParseResult | null>(null);
  const [transferStatus, setTransferStatus] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string; warnings?: string[] } | null>(null);
  const [canRollback, setCanRollback] = useState(() => hasImportRollback());
  const parseSeqRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeConfirm = useCallback(() => setConfirm(null), []);
  const closeExport = useCallback(() => setExportModal(null), []);
  const closeImport = useCallback(() => {
    setImportOpen(false);
    setImportText('');
    setImportParse(null);
  }, []);
  const handleExportCode = async () => {
    const code = await encodeSaveCode(buildSaveArchive());
    const copied = await copyTextWithFallback(code);
    setExportModal({ code, copied });
  };
  const handleDownloadJson = () => {
    try {
      const json = exportSaveJson();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = buildSaveFilename();
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setTransferStatus({ kind: 'ok', text: `已导出完整存档文件（协议 v${SAVE_SCHEMA_VERSION}），可在任意设备的「导入存档」中还原。` });
    } catch {
      setTransferStatus({ kind: 'err', text: '当前浏览器拦截了文件下载，请改用「导出存档码」手动复制备份。' });
    }
  };
  const runImportParse = useCallback((value: string) => {
    const seq = ++parseSeqRef.current;
    if (!value.trim()) {
      setImportParse(null);
      return;
    }
    void parseSaveImport(value).then(result => {
      if (parseSeqRef.current === seq) setImportParse(result);
    });
  }, []);
  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setImportText(text);
      runImportParse(text);
    } catch {
      setImportParse({ ok: false, code: 'malformed', message: '读取所选文件失败，请确认文件完整且为导出的 .json 存档。' });
    }
  };
  const handleConfirmImport = () => {
    if (!importParse?.ok) return;
    const result = applySaveImport(importParse.preview, importMode);
    setCanRollback(result.canRollback);
    onApplySave?.(result.payload);
    setTransferStatus({
      kind: result.warnings.length ? 'warn' : 'ok',
      text: importMode === 'merge'
        ? `已与本机进度智能合并${result.persisted ? '' : '（当前设备仅保存在内存中）'}。`
        : `已恢复来自 v${importParse.preview.sourceAppVersion} 的存档${result.persisted ? '' : '（当前设备仅保存在内存中）'}。`,
      warnings: result.warnings,
    });
    closeImport();
  };
  const handleRollback = async () => {
    const result = await rollbackLastImport();
    if (!result) {
      setCanRollback(false);
      setTransferStatus({ kind: 'err', text: '未找到可撤销的导入前快照。' });
      return;
    }
    setCanRollback(false);
    onApplySave?.(result.payload);
    setTransferStatus({ kind: 'ok', text: '已撤销上次导入，并还原到导入前的本机进度。' });
  };
  useEffect(() => {
    if (!popover) return;
    const close = () => setPopover(null);
    const body = bodyRef.current;
    const startScroll = body?.scrollTop ?? 0;
    const onScroll = () => {
      // 忽略点击按钮触发的微小聚焦滚位，用户主动滚动超过阈值再收起悬浮气泡。
      if (Math.abs((body?.scrollTop ?? 0) - startScroll) > 12) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (popoverRef.current?.contains(target) || target?.closest('.setting-info-btn')) return;
      close();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', close);
    body?.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', close);
      body?.removeEventListener('scroll', onScroll);
    };
  }, [popover]);
  const toggleInfo = (id: SettingInfoId, e: MouseEvent<HTMLButtonElement>) => {
    const button = e.currentTarget;
    setPopover(cur => (cur?.id === id ? null : measurePopover(id, button)));
  };
  const renderInfoButton = (id: SettingInfoId) => (
    <button
      type="button"
      className="setting-info-btn"
      aria-label={`查看${SETTING_INFO[id].title}说明`}
      aria-expanded={popover?.id === id}
      aria-controls={popover?.id === id ? `setting-info-${id}` : undefined}
      onClick={e => toggleInfo(id, e)}
    >
      <InfoIcon size={14}/>
    </button>
  );
  const portalHost = typeof document !== 'undefined' && typeof document.querySelector === 'function'
    ? (document.querySelector('.app-shell') ?? document.body ?? null)
    : null;
  const popoverNode = popover && (
    <div
      ref={popoverRef}
      id={`setting-info-${popover.id}`}
      className="setting-info-popover"
      data-placement={popover.placement}
      role="tooltip"
      style={{
        left: `${popover.left}px`,
        width: `${popover.width}px`,
        top: popover.top !== undefined ? `${popover.top}px` : undefined,
        bottom: popover.bottom !== undefined ? `${popover.bottom}px` : undefined,
        '--arrow-x': `${popover.arrowX}px`,
      } as CSSProperties}
    >
      <strong>{SETTING_INFO[popover.id].title}</strong>
      <p>{SETTING_INFO[popover.id].detail}</p>
    </div>
  );
  const KNIGHT_SAMPLE_CUES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] as const;
  const sampleBag = useRef(createShuffleBag());
  const [sample, setSample] = useState(() => voiceLine('knight', '1'));
  useEffect(() => {
    if (sample || muted || !settings.voiceEnabled || !settings.voiceVolume) return;
    let active = true;
    void loadVoiceManifest().then(() => { if (active) setSample(voiceLine('knight', '1')); });
    return () => { active = false; };
  }, [sample, muted, settings.voiceEnabled, settings.voiceVolume]);
  const [listening, setListening] = useState(false);
  const sampleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    sharedSound.stopVoice();
    return () => { clearTimeout(sampleTimer.current); sharedSound.stopVoice(); };
  }, []);
  useEffect(() => {
    if (muted || !settings.voiceEnabled || !settings.voiceVolume) {
      clearTimeout(sampleTimer.current);
      setListening(false);
    }
  }, [muted, settings.voiceEnabled, settings.voiceVolume]);
  const playSample = () => {
    const cues = KNIGHT_SAMPLE_CUES.filter(cue => !!voiceLine('knight', cue));
    if (!cues.length) return;
    const cue = drawFromShuffleBag(sampleBag.current, cues, { persistKey: 'settings-voice-sample' });
    const picked = voiceLine('knight', cue);
    if (!picked) return;
    clearTimeout(sampleTimer.current);
    setSample(picked);
    setListening(true);
    sharedSound.playVoice('knight', cue, 0, true);
    // 从录音时长开始检查结束状态，给首次解码和 WebKit 恢复留出时间。
    const finish = () => {
      if (sharedSound.activeVoiceKind === 'tap') sampleTimer.current = setTimeout(finish, 100);
      else setListening(false);
    };
    sampleTimer.current = setTimeout(finish, picked.durationMs ?? 0);
  };
  const volumeFeedback = useRef(-Infinity);
  // 能力缺失只影响当前设备的交互，保留已有偏好，以便在支持的环境恢复。
  const supportsAudio = sharedSound.supportsAudio();
  const supportsHaptics = sharedSound.supportsHaptics();
  const change = (patch: Partial<GameSettings>) => { const next = { ...settings, ...patch }; sharedSound.setSettings(next); onChange(next); };
  const changeVolume = (kind: 'sfx' | 'bgm' | 'voice', value: number) => {
    change({ [`${kind}Volume`]: value });
    if (kind === 'sfx' && performance.now() - volumeFeedback.current > 130) { volumeFeedback.current = performance.now(); sharedSound.play('toggle'); }
  };
  return <><Modal wide className="settings-panel" title="系统设置" onClose={onClose} closeOnEscape={!popover && !confirm && !exportModal && !importOpen}><div ref={bodyRef} className="settings-body">
    <div className="settings-brand"><span className="brand-emblem-wrap settings-emblem" aria-hidden="true"><img className="brand-emblem-img" src="/icon-192.png" alt="" width={46} height={46} decoding="async"/></span><b>IROGUE</b><span className="version-pill">v{APP_VERSION}</span></div>
    {onGuide && <button type="button" className="settings-guide-btn" onClick={() => { onClose(); onGuide(); }}><CompassIcon size={18}/><span><b>查看玩法与状态图解</b><small>双端手势、牌面光效、战场状态徽标与高阶规则实时演示</small></span><ChevronRightIcon size={16}/></button>}
    <section className="settings-group"><h3>音频与氛围音乐</h3>{(['sfx', 'bgm', 'voice'] as const).map(kind => {
      const enabled = `${kind}Enabled` as const, volume = `${kind}Volume` as const, Icon = kind === 'bgm' ? MusicIcon : kind === 'voice' ? MicrophoneIcon : VolumeOnIcon;
      const label = kind === 'sfx' ? '音效' : kind === 'bgm' ? '氛围音乐' : '角色语音';
      return <div className="audio-row" key={kind}><span className="setting-label"><Icon/>{label}</span><div className="volume-control" data-muted={!supportsAudio || !settings[enabled]}><input aria-label={`${label}音量`} disabled={!supportsAudio} type="range" min="0" max="1" step="0.01" value={settings[volume]} style={{ '--volume-fill': `${settings[volume] * 100}%` } as CSSProperties} onChange={e => changeVolume(kind, Number(e.target.value))}/><output>{Math.round(settings[volume] * 100)}%</output></div><ToggleSwitch label={`${label}开关`} disabled={!supportsAudio} checked={supportsAudio && settings[enabled]} onChange={v => change({ [enabled]: v })}/></div>;
    })}
      <div className="voice-sample">
        <small role="status">{!supportsAudio ? '当前浏览器不支持 Web Audio，已禁用音频并保留文字气泡' : !sample ? '当前版本仅显示台词' : muted ? '已全局静音' : !settings.voiceEnabled || !settings.voiceVolume ? '语音已静音，保留文字气泡' : listening ? sample.text : '语音与文字气泡同步'}</small>
        <button disabled={!supportsAudio || !sample || muted || !settings.voiceEnabled || !settings.voiceVolume}
          onClick={playSample}>试听</button>
      </div>
    </section>
    <section className="settings-group"><h3>手感与画面</h3>
      <div className="setting-line"><span className="setting-label"><AdvisorAstrolabeIcon/><span>战术参谋<small>本地战局推演，仅给建议，不代打</small></span></span><ToggleSwitch label="战术参谋" checked={settings.tacticalAdvisorEnabled} onChange={v => change({ tacticalAdvisorEnabled: v })}/></div>
      <div className="setting-line"><span className="setting-label"><VibrateIcon/><span>震动反馈<small>{supportsHaptics ? '系统震动已就绪' : '当前设备或浏览器不支持系统震动，已自动禁用。保留视觉微震与低频打击反馈。'}</small></span></span><ToggleSwitch label="震动反馈" haptic={false} disabled={!supportsHaptics} checked={supportsHaptics && settings.hapticsEnabled} onChange={v => { change({ hapticsEnabled: v }); if (v) sharedSound.testHaptic('heavy'); }}/>{supportsHaptics && <button disabled={!settings.hapticsEnabled} onClick={() => sharedSound.testHaptic('heavy')}>试震</button>}</div>
      <div className="setting-line"><span className="setting-label"><ScreenShakeIcon/><span className="setting-title-row"><span>屏幕震动</span>{renderInfoButton('screenShake')}</span></span><ToggleSwitch label="屏幕震动" checked={settings.screenShake} onChange={v => change({ screenShake: v })}/></div>
      <div className="setting-choice">
        <span className="setting-title-row"><span>界面风格</span>{renderInfoButton('visualTheme')}</span>
        <div className="segmented moving-segment" role="group" aria-label="界面风格" style={{ '--selected-index': settings.visualTheme === 'titanium-bronze' ? 0 : 1 } as CSSProperties}><i className="segment-highlight" aria-hidden="true"/>{(['titanium-bronze', 'cyber-cyan'] as VisualThemeId[]).map(v => <button key={v} aria-pressed={settings.visualTheme === v} title={VISUAL_THEMES[v].subtitle} onClick={() => change({ visualTheme: v })}>{VISUAL_THEMES[v].name}</button>)}</div>
        <small className="setting-choice-hint">{VISUAL_THEME_HINT[settings.visualTheme]}</small>
      </div>
      <div className="setting-choice">
        <span className="setting-title-row"><span>动画速度</span>{renderInfoButton('speedMultiplier')}</span>
        <div className="segmented moving-segment" style={{ '--selected-index': settings.speedMultiplier === 1 ? 0 : 1 } as CSSProperties}><i className="segment-highlight" aria-hidden="true"/>{([1, 1.5] as const).map(v => <button key={v} aria-pressed={settings.speedMultiplier === v} onClick={() => change({ speedMultiplier: v })}>{v === 1 ? '标准 1.0×' : '疾速 1.5×'}</button>)}</div>
        <small className="setting-choice-hint">{SPEED_HINT[settings.speedMultiplier]}</small>
      </div>
      <div className="setting-choice">
        <span className="setting-title-row"><span>画质档位</span>{renderInfoButton('quality')}</span>
        <div className="segmented moving-segment" style={{ '--selected-index': settings.quality === 'high' ? 0 : 1 } as CSSProperties}><i className="segment-highlight" aria-hidden="true"/>{(['high', 'eco'] as const).map(v => <button key={v} aria-pressed={settings.quality === v} onClick={() => change({ quality: v })}>{v === 'high' ? '高画质 · 全粒子' : '省电模式'}</button>)}</div>
        <small className="setting-choice-hint">{QUALITY_HINT[settings.quality]}</small>
      </div>
    </section>
    <section className="settings-group"><h3>全屏与显示</h3>
      {(fullscreenControl === 'standalone' || fullscreenControl === 'fullscreen') &&
        <span className="standalone-badge"><CheckIcon/>{fullscreenControl === 'fullscreen' ? '已全屏显示' : '已在独立窗口中打开'}</span>}
      {(fullscreenControl === 'enter' || fullscreenControl === 'exit') &&
        <div className="setting-line"><span>沉浸式全屏显示</span><button onClick={onFullscreen}><FullscreenEnterIcon/>{fullscreenControl === 'exit' ? '退出全屏' : '进入全屏'}</button></div>}
      {getDisplayMode() === 'browser' && (isMobileBrowser() || fullscreenControl === 'guide') && <InstallGuideSteps compact/>}
    </section>
    {Object.keys(THEMES).length > 1 && <section className="settings-group"><h3>主题</h3><div className="segmented">{Object.values(THEMES).map(t => <button key={t.id} aria-pressed={theme.id === t.id} onClick={() => onTheme(t.id)}>{t.name}</button>)}</div></section>}
    <section className="settings-group"><h3>启动与存档</h3><p className="storage-summary">{storageSummary.run ? `${theme.heroClasses[storageSummary.run.classId ?? 'concurrency'].name} · 第 ${storageSummary.run.map.nodes.find(n => n.id === storageSummary.run?.currentNodeId)?.act ?? 1} 幕 / 第 ${storageSummary.run.stage} 层` : '尚未开启征程'}<br/>图鉴发现率 {Math.round(storageSummary.discovered / Object.keys(theme.knowledgeEntries).length * 100)}% · {storageSummary.hasBattleSnapshot ? '战斗实时快照已保存' : '当前没有战斗快照'}</p><div className="setting-line"><span className="setting-title-row"><span>刷新自动恢复上次进度</span>{renderInfoButton('autoResume')}</span><ToggleSwitch label="刷新自动恢复上次进度" checked={settings.autoResume} onChange={autoResume => change({ autoResume })}/></div><div className="setting-line"><span className="setting-title-row"><span>每次启动显示开场动画</span>{renderInfoButton('alwaysShowBootSplash')}</span><ToggleSwitch label="每次启动显示开场动画" checked={settings.alwaysShowBootSplash} onChange={alwaysShowBootSplash => change({ alwaysShowBootSplash })}/></div></section>
    <section className="settings-group"><h3>数据与存档</h3>
      <div className="settings-transfer">
        <div className="settings-transfer-head">
          <strong>存档备份与跨设备迁移</strong>
          <small>支持导出短存档码或 .json 文件，无需服务器。自带版本校验与跨版本迁移保护，未来规则升级仍优先保住全部图鉴、收集与通关记录。</small>
        </div>
        <div className="settings-transfer-actions">
          <button type="button" onClick={() => { void handleExportCode(); }}><CopyIcon size={15}/>导出存档码</button>
          <button type="button" onClick={handleDownloadJson}><DownloadIcon size={15}/>导出 .json 文件</button>
          <button type="button" className="primary" onClick={() => setImportOpen(true)}><UploadIcon size={15}/>导入存档</button>
        </div>
        {transferStatus && (
          <div className={`save-status-banner is-${transferStatus.kind}`} role="status">
            <p>{transferStatus.text}</p>
            {transferStatus.warnings && transferStatus.warnings.length > 0 && (
              <ul className="save-warning-list">
                {transferStatus.warnings.map(item => <li key={item}>{item}</li>)}
              </ul>
            )}
          </div>
        )}
        {canRollback && (
          <div className="save-rollback-row">
            <small>导入前已自动备份原进度</small>
            <button type="button" onClick={() => { void handleRollback(); }}><UndoIcon size={14}/>撤销上次导入</button>
          </div>
        )}
      </div>
      <div className="settings-danger-zone">
        <span className="settings-danger-label">危险操作</span>
        <div className="settings-data"><button className="danger" onClick={() => setConfirm('run')}>清除当前征程</button><button className="danger" onClick={() => setConfirm('learning')}>重置学习图鉴</button></div>
      </div>
    </section>
  </div></Modal>{popoverNode && (portalHost && typeof portalHost.nodeType === 'number' ? createPortal(popoverNode, portalHost) : popoverNode)}{exportModal && <Modal compact className="save-transfer-modal" title="导出存档码" onClose={closeExport}><div className="inspect-body save-transfer-body">
    <p className="save-transfer-lead">{exportModal.copied ? '存档码已复制到剪贴板，可直接粘贴到备忘录或新设备导入。' : '已生成完整存档码，请点击下方按钮复制或长按文本框全选保存。'}</p>
    <textarea className="save-code-box" readOnly rows={4} value={exportModal.code} aria-label="导出的存档码" onFocus={e => e.currentTarget.select()} onClick={e => e.currentTarget.select()}/>
    <div className="save-transfer-foot">
      <button type="button" onClick={handleDownloadJson}><DownloadIcon size={15}/>下载 .json 文件</button>
      <button type="button" className="primary" onClick={() => { void copyTextWithFallback(exportModal.code).then(ok => setExportModal(cur => (cur ? { ...cur, copied: ok } : null))); }}><CopyIcon size={15}/>{exportModal.copied ? '再次复制' : '复制存档码'}</button>
    </div>
  </div></Modal>}{importOpen && <Modal compact className="save-transfer-modal" title="导入存档" onClose={closeImport}><div className="inspect-body save-transfer-body">
    <p className="save-transfer-lead">粘贴以 IROGUE1 开头的存档码，或直接选择导出的 .json 存档文件。导入前可先核对内容，并自动备份本机原进度支持一键撤销。</p>
    <div className="save-import-file-row">
      <input ref={fileInputRef} type="file" accept=".json,.txt,application/json,text/plain" hidden onChange={e => { void handleImportFile(e); }}/>
      <button type="button" onClick={() => fileInputRef.current?.click()}><UploadIcon size={15}/>选择 .json 存档文件</button>
      {importText && <button type="button" onClick={() => { setImportText(''); setImportParse(null); }}>清空输入</button>}
    </div>
    <textarea className="save-code-box" rows={4} placeholder="在此粘贴 IROGUE1... 存档码或 JSON 内容" aria-label="粘贴存档码或存档 JSON" value={importText} onChange={e => { const next = e.target.value; setImportText(next); runImportParse(next); }}/>
    {importParse && !importParse.ok && <div className="save-status-banner is-err" role="alert"><p>{importParse.message}</p></div>}
    {importParse?.ok && (
      <div className="save-preview-card">
        <div className="save-preview-meta">
          <strong>版本 v{importParse.preview.sourceAppVersion} · 协议 v{importParse.preview.sourceSchemaVersion}</strong>
          <small>{formatExportTime(importParse.preview.exportedAt)}</small>
        </div>
        {importParse.preview.migratedFromVersion !== undefined && (
          <span className="save-preview-tag">已自动从协议 v{importParse.preview.migratedFromVersion} 迁移升级</span>
        )}
        <div className="save-preview-grid">
          <span>图鉴发现<b>{importParse.preview.stats.learningDiscovered}（掌握 {importParse.preview.stats.learningMastered}）</b></span>
          <span>实体收集<b>{importParse.preview.stats.collectionCards} 卡 · {importParse.preview.stats.collectionRelics} 插件 · {importParse.preview.stats.collectionEncounters} 遭遇</b></span>
          <span>通关记录<b>{importParse.preview.stats.clearedCampaignCount} 章节 · 累计 {importParse.preview.stats.campaignClears} 次 · 压测 {importParse.preview.stats.ascension}</b></span>
          <span>进行中征程<b>{importParse.preview.stats.hasRun ? (importParse.preview.stats.hasBattleSnapshot ? '含实时战斗断点' : '含当前征程进度') : '无进行中征程'}</b></span>
        </div>
        {importParse.preview.warnings.length > 0 && (
          <ul className="save-warning-list">
            {importParse.preview.warnings.map(item => <li key={item}>{item}</li>)}
          </ul>
        )}
        <div className="save-mode-picker">
          <div className="segmented moving-segment" role="group" aria-label="导入方式" style={{ '--selected-index': importMode === 'replace' ? 0 : 1 } as CSSProperties}>
            <i className="segment-highlight" aria-hidden="true"/>
            <button type="button" aria-pressed={importMode === 'replace'} onClick={() => setImportMode('replace')}>覆盖恢复</button>
            <button type="button" aria-pressed={importMode === 'merge'} onClick={() => setImportMode('merge')}>智能合并</button>
          </div>
          <small>{importMode === 'replace' ? '完整替换为导入存档的全部进度与偏好（换机或回档推荐）。' : '保留双方更高图鉴掌握度、收集并集与最高通关记录，保留本机画质与音量设置。'}</small>
        </div>
      </div>
    )}
    <div className="confirm-actions">
      <button type="button" onClick={closeImport}>取消</button>
      <button type="button" className="primary" disabled={!importParse?.ok} onClick={handleConfirmImport}>{importMode === 'merge' ? '确认合并导入' : '确认覆盖导入'}</button>
    </div>
  </div></Modal>}{confirm && <Modal compact title={confirm === 'run' ? '确认清除征程' : '确认重置学习图鉴'} onClose={closeConfirm}><div className="inspect-body"><p>{confirm === 'run' ? '清除当前闯关进度，保留学习图鉴和收集记录。' : '将全部知识恢复为未发现状态，保留当前征程和收集记录。'}</p>
    <div className="confirm-actions">
      <button onClick={closeConfirm}>保留</button>
      <button className="danger" onClick={() => { if (confirm === 'run') onClearRun(); else onResetLearning(); setConfirm(null); }}>{confirm === 'run' ? '确认清除' : '确认重置'}</button>
    </div>
  </div></Modal>}</>;
}
