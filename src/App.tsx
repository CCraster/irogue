import { battleCollection, loadCollection, mergeCollection, runCollection, saveCollection, type Collection } from './themes/collectionStore';
import { signalActivity } from './renderer/AssetPreloader';
import { preloadScene } from './ui/sceneAssets';
import { getSceneColors, syncSceneChrome } from './ui/sceneChrome';
import { getEnemyNextIntent } from './engine/ai';
import { loadMuted, saveMuted } from './ui/mutedStore';
import { recordCampaignClear, loadCampaignProgress, clearedCampaignIds, campaignUnlocked } from './ui/campaignStore';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CURRENT_RULES_VERSION, EconomyError, RuleInvariantError, getRulesVersion, rerollRewardPacks, resolvePostBattleQuiz, createNewRun, startCurrentBattle, reduceBattle, runAiTurn, resolveBattleOutcome, pickRewardCardPack, pickRewardRelic, createSeededRng, IllegalActionError, ENCOUNTERS_BY_ID, chooseMapNode, resolveEventChoice, applyCampHeal, applyCampUpgrade, applyCampRemove, applyMulligan, skipCamp, skipReward, buyMarketCard, buyMarketRelic, buyMarketRemove, leaveMarket, applyLabDuplicate, applyLabRemove, applyLabKeyword, applyLabExtremeOptimize, leaveLab, type RunState, type BattleState, type PlayerAction, type GameEvent } from './engine';
import type { BoardApp, SafeInsets } from './renderer';
import type { LoadPreviewInfo } from './renderer/BattlePreview';
import { getThemePack, loadThemeId, saveThemeId } from './themes/gameRegistry';
import { loadLearningProgress, saveLearningProgress, type KnowledgeStatus, type LearningProgress } from './themes/learningStore';
import { HomeView } from './ui/HomeView';
import { BattleHUD } from './ui/BattleHUD';
import { RewardOverlay } from './ui/RewardOverlay';
import { shouldOfferMulligan, battleKnowledge, eventKnowledge, knowledgeFor, summary, type Inspection } from './ui/state';
import { MapView } from './ui/MapView';
import { EventView } from './ui/EventView';
import { CampView, ForgeResult } from './ui/CampView';
import { MarketView } from './ui/MarketView';
import { LabView } from './ui/LabView';
import { clearUrlDebugParam, loadInitialDebugEnabled, saveDebugMode } from './ui/debugStore';
import { FullscreenGuideModal } from './ui/InstallGuide';
import { LegacyDomainModal } from './ui/LegacyDomainModal';
import { buildLegacyRedirectUrl, hasPreviewMigrateParam, shouldPromptLegacyMigration } from './ui/legacyDomain';
import { scheduleMobileInstallHint } from './ui/mobileInstallHint';
import { DeckViewerModal } from './ui/DeckViewerModal';
import { HoverCardOverlay } from './ui/HoverCardOverlay';
import { EnemyReveal, HeroMenu, HistoryRail, type Reveal } from './ui/BattleTools';
import { CombatLog, type CombatEntry } from './ui/CombatLog';
import { VsTransition, resolveVsTier, vsDurationMs, vsMinVisibleAfterReadyMs } from './ui/VsTransition';
import { BossCutscene, type BossCutsceneRequest } from './ui/BossCutscene';
import type { DebugPreviewKind } from './ui/debugActions';
import type { DebugFxKind } from './renderer/BoardApp';
import { LoadingCurtain } from './ui/LoadingCurtain';
import { BootSplash } from './ui/BootSplash';
import { Modal } from './ui/Modal';
import { lazyModal } from './ui/lazyModal';
import { SettingsModal } from './ui/SettingsModal';
import { limitPreloads } from './renderer/AssetPreloader';
import { RunSetupModal, type RunStartRequest } from './ui/RunSetupModal';
import { MulliganOverlay } from './ui/MulliganOverlay';
import { loadAscension, loadClassRecords, nextUnlockedLevel, saveAscension, recordClassClear } from './ui/ascensionStore';
import { recordChallengeRunResult } from './ui/challengeStore';
import { markDailyAttemptStarted, recordDailyRunResult } from './ui/dailyStore';
import {
  loadOnboarding,
  markOnboardingSeen,
  ONBOARDING_BY_ID,
  resetOnboarding,
  shouldShowOnboardingStep,
  skipAllOnboarding,
  type OnboardingStepId,
} from './ui/onboardingStore';
import { loadSettings, saveSettings, toggleFullscreen, getFullscreenControl, type GameSettings } from './ui/settingsStore';
import { sharedSound } from './renderer/Sound';
import { readableMessageMs, rejectToastMs } from './renderer/HeroQuips';
import { bindAudioGestures, bindCheckpoint, bindDisableZoom } from './ui/appLifecycle';
import type { AnchoredCardPreview as HoverCardPreview } from './renderer/BoardApp';
import { CloseIcon, InfoIcon, SettingsIcon, CodexIcon, HomeIcon } from './ui/Icons';
import { beginRunLearning } from './ui/runLearningStore';
import { clearActiveRun, loadActiveRunAndSession, saveActiveRunAndSession, saveSession, matchingBattle, requiresBattleSnapshot, initialSession, getStorageSummary } from './ui/sessionStore';
import { cleanupIncompatibleLocalRun, type SavePayloadV1 } from './ui/saveTransfer';
import TacticalAdvisor from './ui/TacticalAdvisor';
const GalleryModal = lazyModal(() => import('./ui/GalleryModal'));
const DebugMulligan = lazy(async () => {
  try {
    const { buildDebugPreviewFallbackBattle } = await import('./ui/debugActions');
    return { default: ({ theme, run, state, close }: { theme: ReturnType<typeof getThemePack>; run: RunState | null; state: BattleState | null; close: () => void }) =>
      <MulliganOverlay theme={theme} state={state ?? buildDebugPreviewFallbackBattle({ classId: run?.classId })} onConfirm={close}/> };
  } catch (error) {
    console.warn('[iRogue] 调试换牌预览加载失败', error);
    return { default: () => <></> };
  }
});
const CardInspectModal = lazyModal(async () => ({ default: (await import('./ui/CardInspectModal')).CardInspectModal }));
const CodexModal = lazyModal(async () => ({ default: (await import('./ui/CodexModal')).CodexModal }));
const GuideModal = lazyModal(async () => ({ default: (await import('./ui/GuideModal')).GuideModal }));
const loadBoard = () => import('./renderer/BoardApp');
let boardWarmed = false;
const warmBoard = {
  preload: async () => {
    if (boardWarmed || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    try {
      await Promise.all([loadBoard(), import('./renderer/Textures')]);
      boardWarmed = true;
    } catch (error) { console.warn('[iRogue] 战场模块预加载失败', error); }
  },
};
type PuzzleProps = { theme: ReturnType<typeof getThemePack>; quality: 'high' | 'eco'; onClose: () => void };
const loadPuzzle = () => import('./ui/PuzzleRoom');
let puzzleReady: React.ComponentType<PuzzleProps> | undefined;
let puzzleDeferred: React.ComponentType<PuzzleProps> | undefined;
const createPuzzleDeferred = () => lazy(() => loadPuzzle().then(mod => {
  puzzleReady = mod.default;
  return mod;
}).catch(error => {
  console.error('[iRogue] 排障残局加载失败', error);
  puzzleDeferred = undefined;
  return {
    default: ({ onClose }: PuzzleProps) =>
      <Modal compact title="暂时无法进入残局" onClose={onClose}>
        <div className="inspect-body">
          <p>排障残局资源加载受阻，请检查网络后重新加载。</p>
          <div className="confirm-actions">
            <button onClick={onClose}>返回首页</button>
            <button className="primary" onClick={() => window.location.reload()}>重新加载</button>
          </div>
        </div>
      </Modal>,
  };
}));
function PuzzleRoomHost(props: PuzzleProps) {
  const Content = puzzleReady ?? (puzzleDeferred ??= createPuzzleDeferred());
  return <Suspense fallback={<LoadingCurtain stageLabel="排障残局" encounterName="单回合挑战"/>}>
    <Content {...props}/>
  </Suspense>;
}
const warmPuzzle = {
  preload: async () => {
    if (puzzleReady || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    try { puzzleReady = (await loadPuzzle()).default; }
    catch (error) { console.warn('[iRogue] 残局模块预加载失败', error); }
  },
};
const DebugPanel = lazy(() => import('./ui/DebugPanel').catch(error => {
  console.warn('[iRogue] 调试面板加载失败', error);
  return { default: () => <></> };
}));
const homeWarmQueue = [GalleryModal, CodexModal, GuideModal, CardInspectModal, warmPuzzle];
const savedHomeWarmQueue = [warmBoard, CardInspectModal, CodexModal, GuideModal, GalleryModal, warmPuzzle];
const setupOrMapWarmQueue = [warmBoard, CardInspectModal, CodexModal, GuideModal, GalleryModal];
const runWarmQueue = [CardInspectModal, CodexModal, GuideModal, GalleryModal];
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const readMuted = loadMuted;
export default function App() {
  const [initial] = useState(() => {
    const incompatibleRunNotice = cleanupIncompatibleLocalRun();
    const settings = loadSettings();
    const { run, session } = loadActiveRunAndSession();
    return { settings, run, session, incompatibleRunNotice, ...initialSession(settings, run, session) };
  });
  const [legacyDomainOpen, setLegacyDomainOpen] = useState(() =>
    typeof window !== 'undefined' && import.meta.env.MODE !== 'test' && shouldPromptLegacyMigration(window.location),
  );
  // 旧域名迁移提示弹窗展示期间跳过 BootSplash，避免在慢速旧站背景预热资源并与弹窗重影。
  const [booting, setBooting] = useState(() => typeof window !== 'undefined' && import.meta.env.MODE !== 'test' && !initial.skipBoot && !legacyDomainOpen);
  const completeBoot = useCallback(() => setBooting(false), []);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false), [highestAscension, setHighestAscension] = useState(loadAscension);
  const openSetup = () => {
    setSetupOpen(true);
    // 利用玩家挑选流派的时间预取战斗模块。实际进入战斗时仍由加载边界处理错误。
    void loadBoard().catch(error => console.warn('[iRogue] 战场模块预加载失败', error));
  };
  const [confirmLeaveRoom, setConfirmLeaveRoom] = useState(false);
  const [settings, setSettings] = useState(initial.settings), [settingsOpen, setSettingsOpen] = useState(false), [guideOpen, setGuideOpen] = useState(false), [fullscreenGuide, setFullscreenGuide] = useState<'fullscreen' | 'first-visit' | null>(null), [deckOpen, setDeckOpen] = useState<false | 'deck' | 'discard'>(false);
  const [debugEnabled, setDebugEnabled] = useState(() => loadInitialDebugEnabled());
  const [heroMenu, setHeroMenu] = useState(false);
  const [reveal, setReveal] = useState<Reveal>();
  useEffect(() => {
    if (!reveal) return;
    const timer = setTimeout(() => setReveal(undefined), 750);
    return () => clearTimeout(timer);
  }, [reveal]);
  const [forged, setForged] = useState<string>();
  useEffect(() => {
    if (!forged) return;
    const timer = setTimeout(() => setForged(undefined), settings.quality === 'eco' ? 520 : 700);
    return () => clearTimeout(timer);
  }, [forged, settings.quality]);
  const [preview, setPreview] = useState<HoverCardPreview | null>(null), [historyOpen, setHistoryOpen] = useState(false), [logs, setLogs] = useState<CombatEntry[]>([]);
  const [boardFailed, setBoardFailed] = useState(false);
  const [rejectHint, setRejectHint] = useState(''), [transition, setTransition] = useState(false), [boardReady, setBoardReady] = useState(false);
  const previewRef = useRef(preview); previewRef.current = preview;
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), previewEntered = useRef(false);
  const receivePreview = useCallback((next: HoverCardPreview | null) => {
    clearTimeout(previewTimer.current);
    if (next || previewRef.current?.scrubbing || previewRef.current?.pinned) { setPreview(next); return; }
    // 鼠标从画布跨到预览按钮时保留短暂通道，进入卡片后继续展示。
    previewTimer.current = setTimeout(() => { if (!previewEntered.current) setPreview(null); }, 180);
  }, []);
  useEffect(() => () => clearTimeout(previewTimer.current), []);
  const clearPreview = () => { clearTimeout(previewTimer.current); previewEntered.current = false; boardRef.current?.clearPinnedPreview(); setPreview(null); };
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const rejectTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reject = useCallback((reason: string) => { clearTimeout(rejectTimer.current); setRejectHint(reason); rejectTimer.current = setTimeout(() => setRejectHint(''), rejectToastMs(reason)); }, []);
  useEffect(() => () => clearTimeout(rejectTimer.current), []);
  const [themeId, setThemeId] = useState(loadThemeId), [muted, setMuted] = useState(readMuted);
  const [learningProgress, setLearningProgress] = useState(loadLearningProgress);
  const [run, setRun] = useState<RunState | null>(initial.run), [screen, setScreen] = useState<'home' | 'run'>(initial.screen);
  const [battleState, setBattleState] = useState<BattleState | null>(initial.session?.battleState ?? null), [busy, setBusy] = useState(false);
  // 诊断展示保留结算前快照，实际征程立即保存为 map；刷新直接恢复已结算状态。
  const [diagnosticReview, setDiagnosticReview] = useState<RunState | null>(null);
  const [campaignProgress, setCampaignProgress] = useState(loadCampaignProgress);
  const [onboarding, setOnboarding] = useState(loadOnboarding);
  const recordedOutcomeKeyRef = useRef<string | null>(null);
  const dismissOnboarding = useCallback((step: OnboardingStepId) => {
    setOnboarding(prev => markOnboardingSeen(prev, step));
  }, []);
  const skipOnboarding = useCallback(() => {
    setOnboarding(prev => skipAllOnboarding(prev));
  }, []);
  const handleResetOnboarding = useCallback(() => {
    setOnboarding(resetOnboarding());
  }, []);
  const [abyssUnlocked, setAbyssUnlocked] = useState(false);
  const [inspectTarget, setInspectTarget] = useState<Inspection | null>(null), [codexOpen, setCodexOpen] = useState(false);
  const anyModalOpen = !!(inspectTarget || codexOpen || settingsOpen || guideOpen || fullscreenGuide || deckOpen || setupOpen || galleryOpen);
  useEffect(() => {
    if (!anyModalOpen) return;
    clearTimeout(rejectTimer.current);
    setRejectHint('');
    setHistoryOpen(false);
  }, [anyModalOpen]);
  const [hintDismissed, setHintDismissed] = useState(initial.session?.hintDismissed ?? false), [errorBanner, setErrorBanner] = useState(initial.incompatibleRunNotice ?? '');
  const [loadPreview, setLoadPreview] = useState<LoadPreviewInfo | null>(null);
  const learningStart = useRef<{ seed: number; progress: LearningProgress } | null>(null);
  const theme = getThemePack(themeId), boardHostRef = useRef<HTMLDivElement>(null), boardRef = useRef<BoardApp | null>(null);
  const mutedRef = useRef(muted); mutedRef.current = muted;
  const transitionSkipped = useRef(false);
  const pendingIntro = useRef<string | undefined>(undefined);
  const transitionWaitResolveRef = useRef<(() => void) | null>(null);
  const token = useRef(0), locked = useRef(false), battleRef = useRef<BattleState | null>(initial.session?.battleState ?? null), runRef = useRef(run);
  const progressRef = useRef(learningProgress), skip = useRef(false), encountered = useRef(new Set<string>());
  const report = useCallback((error: unknown) => { console.error('[iRogue UI]', error); setErrorBanner('战斗显示遇到问题。可返回菜单，从当前关卡重新开始。'); }, []);
  const debugModeRef = useRef(false);
  const [collection, setCollection] = useState(() =>
    loadCollection(theme, learningProgress, initial.run, initial.session?.battleState ?? null));
  useEffect(() => {
    if (!saveCollection(collection)) setErrorBanner('收集记录暂时只能保留在当前页面。');
  }, [collection]);
  const collect = (entries: Collection) => {
    if (!debugModeRef.current) setCollection(previous => mergeCollection(previous, entries));
  };
  const realProgressRef = useRef<LearningProgress | null>(null);
  const realRunRef = useRef<{ run: RunState | null; battle: BattleState | null } | null>(null);
  const exitDemo = () => {
    if (!debugModeRef.current) return;
    // 退出前恢复进入演示时的内存快照，也保留存储不可用时的真实学习记录。
    if (realProgressRef.current) {
      progressRef.current = realProgressRef.current; setLearningProgress(realProgressRef.current);
    }
    if (realRunRef.current) {
      runRef.current = realRunRef.current.run; setRun(realRunRef.current.run);
      battleRef.current = realRunRef.current.battle; setBattleState(realRunRef.current.battle);
    }
    realProgressRef.current = null; realRunRef.current = null; debugModeRef.current = false;
  };
  const toggleDebugMode = (next: boolean) => {
    saveDebugMode(next);
    if (!next) { clearUrlDebugParam(); exitDemo(); }
    setDebugEnabled(next);
  };
  const sessionScreen = useRef(screen); sessionScreen.current = screen;
  const hintRef = useRef(hintDismissed); hintRef.current = hintDismissed;
  const [triggeredRelicId, setTriggeredRelicId] = useState<string>();
  const relicTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const relicTriggered = useCallback((id: string) => { clearTimeout(relicTimer.current); setTriggeredRelicId(id); relicTimer.current = setTimeout(() => setTriggeredRelicId(undefined), 1200); }, []);
  useEffect(() => () => clearTimeout(relicTimer.current), []);
  const checkpoint = useCallback((state = battleRef.current) => {
    if (debugModeRef.current) return;
    const currentRun = runRef.current;
    // 不静默剥离非法战斗快照；把原样状态交给原子存储校验，异常时拒绝覆盖最后一份有效进度并给出明确提示。
    const battle = currentRun?.status === 'in_battle' ? (state ?? undefined) : undefined;
    const nextSession = {
      screen: sessionScreen.current,
      ...(battle && currentRun ? { battleState: battle, runSeed: currentRun.seed, nodeId: currentRun.currentNodeId, playerMaxHp: currentRun.playerMaxHp } : {}),
      hintDismissed: hintRef.current,
      updatedAt: Date.now(),
    };
    const ok = currentRun ? saveActiveRunAndSession(currentRun, nextSession) : saveSession(nextSession);
    if (!ok) setErrorBanner('实时进度暂时无法保存到本机。');
  }, []);
  const persistWithBattle = (nextRun: RunState, nextBattle: BattleState | null) => {
    collect(runCollection(nextRun));
    runRef.current = nextRun; setRun(nextRun);
    const battleCandidate = nextRun.status === 'in_battle' ? nextBattle : null;
    const matched = battleCandidate && matchingBattle(battleCandidate, nextRun) ? battleCandidate : null;
    battleRef.current = matched; setBattleState(matched);
    if (!debugModeRef.current) {
      const nextSession = {
        screen: sessionScreen.current,
        ...(battleCandidate ? { battleState: battleCandidate, runSeed: nextRun.seed, nodeId: nextRun.currentNodeId, playerMaxHp: nextRun.playerMaxHp } : {}),
        hintDismissed: hintRef.current,
        updatedAt: Date.now(),
      };
      if (!saveActiveRunAndSession(nextRun, nextSession)) {
        setErrorBanner('本机存储不可用或战局校验异常，当前进度仅在此页面保留。');
      }
    }
  };
  const persist = (next: RunState) => {
    persistWithBattle(next, next.status === 'in_battle' ? battleRef.current : null);
  };
  useEffect(() => { checkpoint(); }, [screen, hintDismissed, checkpoint]);
  useEffect(() => {
    // 练习不产生存档，切后台也不要用练习前的内存快照覆盖其他标签页的最新进度。
    if (practiceOpen) return;
    const save = () => { checkpoint(); };
    return bindCheckpoint(save);
  }, [checkpoint, practiceOpen]);
  const safeProbeRef = useRef<HTMLDivElement>(null), safeInsetsRef = useRef<SafeInsets>({ top: 0, bottom: 0, left: 0, right: 0 });
  useEffect(() => {
    const sync = () => {
      if (!safeProbeRef.current) return;
      const css = getComputedStyle(safeProbeRef.current);
      safeInsetsRef.current = { top: parseFloat(css.paddingTop) || 0, bottom: parseFloat(css.paddingBottom) || 0, left: parseFloat(css.paddingLeft) || 0, right: parseFloat(css.paddingRight) || 0 };
      boardRef.current?.setSafeInsets(safeInsetsRef.current);
    };
    sync(); window.addEventListener('resize', sync); window.addEventListener('orientationchange', sync); window.visualViewport?.addEventListener('resize', sync);
    const observer = new ResizeObserver(sync); observer.observe(safeProbeRef.current!, { box: 'border-box' });
    return () => { observer.disconnect(); window.removeEventListener('resize', sync); window.removeEventListener('orientationchange', sync); window.visualViewport?.removeEventListener('resize', sync); };
  }, []);
  // 使用当前内存进度合并存储结果，浏览器禁用存储时仍保留本次学习状态。
  const discover = useCallback((ids: string[]) => {
    const next = { ...progressRef.current };
    for (const id of ids) if (!next[id] || next[id] === 'unseen') next[id] = 'seen';
    progressRef.current = next; setLearningProgress(next);
    if (!debugModeRef.current && !saveLearningProgress(next)) setErrorBanner('学习进度暂时无法保存到本机。');
  }, []);
  const mark = (id: string, status: KnowledgeStatus) => {
    const next = { ...progressRef.current, [id]: status }; progressRef.current = next; setLearningProgress(next);
    if (!debugModeRef.current && !saveLearningProgress(next)) setErrorBanner('学习进度暂时无法保存到本机。');
  };
  const inspect = (target: Inspection) => {
    const current = previewRef.current;
    const cardTarget = target.kind === 'card' && target.upgraded === undefined && current?.kind === 'card' && current.defId === target.defId ? { ...target, upgraded: current.upgraded } : target;
    clearPreview();
    const resolved = cardTarget.kind === 'hero' && cardTarget.side === 'player' ? { ...cardTarget, knowledgeId: theme.heroClasses[runRef.current?.classId ?? 'concurrency'].knowledgeId } : cardTarget;
    discover([knowledgeFor(resolved, theme, battleRef.current?.encounterId ?? runRef.current?.map.nodes.find(n => n.id === runRef.current?.currentNodeId)?.encounterId ?? 'enc_1_script')]); setInspectTarget(resolved);
  };
  const [battleEpoch, setBattleEpoch] = useState(0);
  const [sceneEpoch, setSceneEpoch] = useState(0);
  const [previewEpoch, setPreviewEpoch] = useState(0);
  const pendingDebugFxRef = useRef<DebugFxKind | null>(null);
  const [debugPreview, setDebugPreview] = useState<DebugPreviewKind | null>(null);
  const [bossCutscene, setBossCutscene] = useState<BossCutsceneRequest | null>(null);
  const cutsceneResolveRef = useRef<(() => void) | null>(null);
  const finishBossCutscene = useCallback((reason?: 'elapsed' | 'skipped') => {
    if (reason === 'skipped') boardRef.current?.skipPhaseDialogue();
    setBossCutscene(null);
    const resolve = cutsceneResolveRef.current;
    cutsceneResolveRef.current = null;
    resolve?.();
  }, []);
  const debugSceneRef = useRef<(scene: import('./ui/DebugPanel').DebugSceneState) => void>(() => {});
  const actionRef = useRef<(action: PlayerAction) => void>(() => {});
  const inspectRef = useRef(inspect); inspectRef.current = inspect;
  const activeBattle = screen === 'run' && run?.status === 'in_battle';
  useEffect(() => {
    if (!run || (run.status !== 'victory' && run.status !== 'defeat') || debugModeRef.current) return;
    const outcomeKey = `${run.seed}:${run.status}:${run.stage}:${run.dailyDate ?? ''}:${run.challengeMode ?? ''}`;
    if (recordedOutcomeKeyRef.current === outcomeKey) return;
    recordedOutcomeKeyRef.current = outcomeKey;
    // 每日挑战与挑战模式独立记录成绩，不修改标准战役通关、职业记录或压测进阶解锁。
    if (run.dailyDate) {
      if (!recordDailyRunResult(run)) setErrorBanner('每日挑战成绩暂时无法保存到本机。');
      return;
    }
    if (run.challengeMode) {
      if (!recordChallengeRunResult(run)) setErrorBanner('挑战模式成绩暂时无法保存到本机。');
      return;
    }
    if (run.status !== 'victory') return;
    const wasUnlocked = campaignUnlocked('campaign_abyss', loadCampaignProgress());
    if (!recordCampaignClear(run)) setErrorBanner('战役通关进度暂时无法保存到本机。');
    if (!wasUnlocked && campaignUnlocked('campaign_abyss', loadCampaignProgress())) setAbyssUnlocked(true);
    setCampaignProgress(loadCampaignProgress());
    if (!recordClassClear(run.classId ?? 'concurrency', run.ascensionLevel ?? 0)) setErrorBanner('职业通关记录暂时无法保存到本机。');
    const next = nextUnlockedLevel(highestAscension, run.ascensionLevel ?? 0);
    if (next > highestAscension) { setHighestAscension(next); if (!saveAscension(next)) setErrorBanner('压测解锁进度暂时无法保存到本机，本次页面中仍可选择。'); }
  }, [run, highestAscension]);
  useEffect(() => {
    if (!activeBattle || !runRef.current || !boardHostRef.current) return;
    const currentToken = ++token.current, currentRun = runRef.current;
    locked.current = true; setBusy(true); skip.current = false;
    const restored = matchingBattle(battleRef.current, currentRun) ? battleRef.current : debugModeRef.current ? undefined : loadActiveRunAndSession().session?.battleState;
    const verifiedRestored = matchingBattle(restored, currentRun) ? restored : undefined;
    transitionSkipped.current = false; setBoardReady(false); setBoardFailed(false); setTransition(!verifiedRestored); setLogs([]); setHeroMenu(false); setReveal(undefined); setPreview(null);
    if (!verifiedRestored) sharedSound.play('vsTransition');
    if (!verifiedRestored && requiresBattleSnapshot(currentRun)) {
      setErrorBanner('当前战斗快照已缺失或损坏，无法重复消费开战效果，请返回主菜单开启新征程。');
      setTransition(false); setBusy(false); locked.current = false;
      return;
    }
    const transitionStart = performance.now();
    const started = verifiedRestored ? undefined : startCurrentBattle(currentRun);
    const initial = verifiedRestored ?? started!.state;
    // 单条原子记录同时保存已消费长期效果的征程与初始战斗快照，彻底消除开战中断窗口。
    if (started) persistWithBattle(started.run, initial);
    else { battleRef.current = initial; setBattleState(initial); checkpoint(initial); }
    const removedAtStart = (started?.events ?? []).filter((e): e is Extract<GameEvent, { type: 'ENEMY_CARD_REMOVED' }> => e.type === 'ENEMY_CARD_REMOVED');
    collect(battleCollection(initial));
    const encDef = ENCOUNTERS_BY_ID[initial.encounterId];
    // 登场语音仅跟随新战斗的可见转场或换牌确认。恢复对局时不补读。
    pendingIntro.current = undefined;
    if (!verifiedRestored) {
      if (encDef.tier === 'boss') sharedSound.playCue(initial.encounterId, 'intro', 'boss');
      else {
        pendingIntro.current = initial.encounterId;
      }
    }
    sharedSound.setBattleTheme(initial.encounterId, initial.enemyPhaseTwoTriggered ? 'boss_phase2' : encDef?.tier === 'boss' || encDef?.hasPhaseTwo ? 'boss' : 'normal');
    encountered.current = new Set(currentRun.encounteredCardIds);
    discover(battleKnowledge(theme, currentRun, initial));
    if (initial.phase === 'ended' && initial.winner) {
      persist(resolveBattleOutcome(currentRun, initial.winner, { playerHp: initial.player.hp, turns: initial.turn,
        cardsPlayed: initial.player.cardsPlayedThisBattle, encounteredCardIds: [...encountered.current], liveStats: initial.liveStats }));
      setTransition(false); setBusy(false); locked.current = false;
      return;
    }
    let board: BoardApp | undefined;
    // WebGL 初始化与首手贴图并行。场上单位、英雄和后续抽牌由渲染器按需加载，
    // 某张图片超时也能使用现有的矢量占位继续出牌。
    void Promise.all([loadBoard(), import('./renderer/Textures')]).then(async ([{ BoardApp }, { preloadCardArts }]) => {
      if (token.current !== currentToken) return;
      void preloadCardArts(initial.player.hand.map(card => card.defId), theme);
      board = new BoardApp(boardHostRef.current!, { visual: settingsRef.current, sound: sharedSound, muted: mutedRef.current, callbacks: {
        onAction: a => actionRef.current(a), onAimStart: () => setHintDismissed(true), onInspect: t => inspectRef.current(t), onError: report,
        onHeroMenu: () => setHeroMenu(true), onReveal: setReveal,
        onOpenPile: pile => setDeckOpen(pile === 'discard' ? 'discard' : 'deck'), onRelicTriggered: relicTriggered, onEasterEgg: reject, onHoverPreview: receivePreview, onLoadPreview: setLoadPreview, onRejectHint: reject, onCombatLog: entry => setLogs(prev => [...prev.slice(-39), entry]),
        onBossPhaseShift: info => new Promise<void>(resolve => {
          if (token.current !== currentToken || skip.current || !info.phaseTwoStyle) { resolve(); return; }
          cutsceneResolveRef.current?.();
          cutsceneResolveRef.current = resolve;
          setBossCutscene({ encounterId: info.encounterId, phaseTwoStyle: info.phaseTwoStyle, adaptiveMode: info.adaptiveMode });
        }),
      } });
      boardRef.current = board;
      await board.ready;
      if (token.current !== currentToken) return;
      board.setSafeInsets(safeInsetsRef.current); board.syncState(initial, theme, initial.encounterId); setBoardReady(true);
      const queuedFx = pendingDebugFxRef.current;
      if (queuedFx) {
        pendingDebugFxRef.current = null;
        requestAnimationFrame(() => {
          if (token.current === currentToken) board?.triggerDebugFx(queuedFx);
        });
      }
      const vsTier = resolveVsTier(initial.encounterId);
      const minTransitionMs = vsDurationMs(vsTier);
      const waitMs = verifiedRestored || transitionSkipped.current
        ? 0
        : Math.max(vsMinVisibleAfterReadyMs(vsTier), minTransitionMs - (performance.now() - transitionStart));
      if (waitMs > 0) {
        await new Promise<void>(resolve => {
          const timer = setTimeout(() => { transitionWaitResolveRef.current = null; resolve(); }, waitMs);
          transitionWaitResolveRef.current = () => { clearTimeout(timer); transitionWaitResolveRef.current = null; resolve(); };
        });
      }
      if (token.current !== currentToken) return;
      if (removedAtStart.length) {
        const names = removedAtStart.map(e => theme.cards[e.defId]?.name ?? e.defId);
        board.announceAdvantage(`诊断先手 · 已摘除敌方「${names.join('、')}」`);
        setLogs(prev => [...prev.slice(-39), ...removedAtStart.map(e => ({ side: 'player' as const, defId: e.defId, text: `诊断先手：敌方 ${theme.cards[e.defId]?.name ?? e.defId} 已移除` }))]);
      }
      if (initial.activeSide === 'enemy' && initial.phase !== 'ended') {
        const ai = runAiTurn(initial, createSeededRng(currentRun.seed ^ initial.turn));
        battleRef.current = ai.state; setBattleState(ai.state); checkpoint(ai.state); collect(battleCollection(ai.state, ai.events));
        discover(eventKnowledge(theme, ai.events));
        await board.playEvents(ai.events, ai.state);
        if (token.current !== currentToken) return;
        if (ai.state.phase === 'ended' && ai.state.winner) persist(resolveBattleOutcome(runRef.current!, ai.state.winner, { playerHp: ai.state.player.hp, turns: ai.state.turn, cardsPlayed: ai.state.player.cardsPlayedThisBattle, encounteredCardIds: [...encountered.current], liveStats: ai.state.liveStats }));
      }
      if (!transitionSkipped.current) { setTransition(false); locked.current = false; setBusy(false); }
    }).catch(error => {
      if (token.current !== currentToken) return;
      console.error('[iRogue] 战场初始化失败', initial.encounterId, error);
      // 分包下载或 WebGL 初始化失败时保留原始快照，避免在空棋盘上消耗换牌机会。
      setBoardReady(false);
      setBoardFailed(true);
      setBusy(false);
      setTransition(false);
    });
    return () => { sharedSound.stopVoice(); sharedSound.clearBattleDynamics(); ++token.current; transitionWaitResolveRef.current?.(); finishBossCutscene(); boardRef.current = null; board?.destroy(); locked.current = false; };
    // 战斗只在关卡/主题切换时重建；逐动作快照由 playEvents 对齐，避免打断动画。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBattle, run?.currentNodeId, battleEpoch, themeId, discover, report, reject, receivePreview]);
  useEffect(() => { sharedSound.setMuted(muted); }, [muted]);
  useEffect(() => { sharedSound.setSettings(settings); boardRef.current?.setVisualOptions(settings); }, [settings]);
  const ambience = screen === 'home' ? 'home' : run?.status === 'in_battle' ? 'battle' : run?.status === 'event' || run?.status === 'lab' ? 'event'
    : run?.status === 'camp' || run?.status === 'market' || forged ? 'camp' : 'map';
  useEffect(() => { sharedSound.setAmbience(ambience); return () => sharedSound.setAmbience('none'); }, [ambience]);
  useEffect(() => bindAudioGestures(sharedSound), []);
  useEffect(() => bindDisableZoom(), []);
  actionRef.current = action => {
    if (locked.current || !battleRef.current || battleRef.current.mulliganDone === false || !boardRef.current || inspectTarget || codexOpen || settingsOpen || deckOpen || setupOpen || transition || document.querySelector('[role=dialog]')) return;
    const board = boardRef.current, currentToken = token.current;
    locked.current = true; setBusy(true); skip.current = false;
    const valid = () => token.current === currentToken;
    const play = async (state: BattleState, events: GameEvent[]) => {
      if (!valid()) return;
      battleRef.current = state; setBattleState(state); checkpoint(state); collect(battleCollection(state, events)); clearPreview();
      if (events.some(event => event.type === 'BOSS_PHASE_SHIFT')) sharedSound.setBattleTheme(state.encounterId, 'boss_phase2');
      for (const e of events) if (e.type === 'CARD_PLAYED' || e.type === 'CARD_DRAWN' && e.side === 'player') encountered.current.add(e.defId);
      discover(eventKnowledge(theme, events));
      if (skip.current) board.syncState(state, theme); else await board.playEvents(events, state);
    };
    const finish = async (state: BattleState) => {
      if (state.phase !== 'ended') return false;
      if (!skip.current) await delay(settingsRef.current.quality === 'eco' ? 350 : 780);
      if (valid() && state.winner) persist(resolveBattleOutcome(runRef.current!, state.winner, { playerHp: state.player.hp, turns: state.turn, cardsPlayed: state.player.cardsPlayedThisBattle, encounteredCardIds: [...encountered.current], liveStats: state.liveStats }));
      return true;
    };
    void (async () => {
      const result = reduceBattle(battleRef.current!, action);
      if (action.type === 'PLAY_CARD') setHintDismissed(true);
      await play(result.state, result.events);
      if (!valid() || await finish(result.state)) return;
      if (result.state.activeSide === 'enemy') {
        await delay(220); if (!valid()) return;
        const ai = runAiTurn(result.state, createSeededRng(runRef.current!.seed ^ result.state.turn));
        await play(ai.state, ai.events);
        if (valid()) await finish(ai.state);
      }
    })().catch(error => { if (!valid()) return; if (error instanceof IllegalActionError) reject(error.message); else if (error instanceof RuleInvariantError) { console.error('[iRogue RuleInvariant]', error); setErrorBanner('触发连锁安全上限，已保留原战斗状态并阻断异常循环。'); } else report(error); }).finally(() => { if (valid()) { locked.current = false; setBusy(false); setTransition(false); } });
  };
  debugSceneRef.current = next => {
    if (!debugModeRef.current) {
      realProgressRef.current = { ...progressRef.current };
      realRunRef.current = { run: runRef.current, battle: battleRef.current };
    }
    setDiagnosticReview(null); setAbyssUnlocked(false);
    debugModeRef.current = true; ++token.current; setBooting(false); setGalleryOpen(false); setInspectTarget(null); setCodexOpen(false); setSettingsOpen(false); setDeckOpen(false); setSetupOpen(false); setHistoryOpen(false); setDebugPreview(null); clearPreview();
    runRef.current = next.run; setRun(next.run); battleRef.current = next.battle ?? null; setBattleState(next.battle ?? null); setScreen(next.screen); setBattleEpoch(v => v + 1); setSceneEpoch(v => v + 1); setTransition(false);
  };
  const home = () => { setConfirmLeaveRoom(false); setDiagnosticReview(null); exitDemo(); sessionScreen.current = 'home'; ++token.current; if (runRef.current) persist(runRef.current); setInspectTarget(null); setCodexOpen(false); setPreview(null); setTransition(false); setScreen('home'); };
  const requestRoomHome = () => {
    if (!diagnosticReview && (runRef.current?.status === 'camp' || runRef.current?.status === 'event' || runRef.current?.status === 'market' || runRef.current?.status === 'lab')) {
      setConfirmLeaveRoom(true);
      return;
    }
    home();
  };
  const start = (options: RunStartRequest) => {
    setDiagnosticReview(null); setAbyssUnlocked(false); exitDemo();
    recordedOutcomeKeyRef.current = null;
    sessionScreen.current = 'run'; battleRef.current = null; setBattleState(null); ++token.current; setSetupOpen(false); clearPreview(); setHintDismissed(false);
    const { seed: requestedSeed, ...runOptions } = options;
    if (runOptions.dailyDate && !markDailyAttemptStarted(runOptions.dailyDate)) {
      setErrorBanner('每日挑战记录暂时无法更新，请检查本机存储。');
    }
    const seed = requestedSeed ?? crypto.getRandomValues(new Uint32Array(1))[0];
    const next = createNewRun(seed, {
      ...runOptions,
      clearedCampaignIds: clearedCampaignIds(loadCampaignProgress()),
      classRecords: loadClassRecords(),
      debug: debugEnabled,
    });
    learningStart.current = { seed: next.seed, progress: { ...progressRef.current } };
    if (!beginRunLearning(next.seed, progressRef.current)) setErrorBanner('本局知识战报暂时无法保存。');
    persist(next); setScreen('run');
  };
  const confirmMulligan = (uids: string[]) => {
    if (!boardReady || transition || !battleRef.current || !shouldOfferMulligan(battleRef.current)) return;
    try {
      const from = Array.from(document.querySelectorAll('.mulligan-choice.replacing'), node => {
        const box = node.getBoundingClientRect();
        return { x: box.left + box.width/2, y: box.top + box.height/2 };
      });
      const result = applyMulligan(battleRef.current, uids);
      battleRef.current = result.state; setBattleState(result.state); checkpoint(result.state); collect(battleCollection(result.state));
      boardRef.current?.syncState(result.state, theme);
      if (uids.length) boardRef.current?.dealReplacements(from, result.events.flatMap(e => e.type === 'CARD_DRAWN' ? [e.cardUid] : []));
      const intro = result.state.encounterId;
      // 跳过普通与精英的 VS 仅跳过动画。首领已在 VS 发声，续局也无需重播。
      if (pendingIntro.current === intro) boardRef.current?.playEncounterIntro();
      pendingIntro.current = undefined;
      discover(battleKnowledge(theme, runRef.current!, result.state));
      sharedSound.play(uids.length ? 'draw' : 'cardPick');
      locked.current = false; setBusy(false);
    } catch (error) { report(error); }
  };
  const inspectPreview = () => {
    const current = previewRef.current;
    if (!current) return;
    if (current.kind === 'card' && current.aiming) boardRef.current?.cancelAiming();
    if (current.kind === 'boss_skill') inspect({ kind: 'hero', side: 'enemy', isPower: current.source !== 'hero' });
    else if (current.kind === 'player_skill') inspect({ kind: 'hero', side: 'player', isPower: current.source !== 'hero' });
    else inspect({ kind: 'card', defId: current.defId, upgraded: current.upgraded, labMod: current.labMod });
  };
  const mute = () => { const next = !muted; setMuted(next); if (!saveMuted(next)) setErrorBanner('声音偏好暂时无法保存到本机。'); };
  const closeInspect = useCallback(() => setInspectTarget(null), []), closeCodex = useCallback(() => setCodexOpen(false), []);
  const encounterId = run?.map.nodes.find(n => n.id === run.currentNodeId)?.encounterId ?? battleState?.encounterId ?? 'enc_1_script';
  const updateSettings = (next: GameSettings) => { setSettings(next); if (!saveSettings(next)) setErrorBanner('设置暂时无法保存到本机。'); };
  const applyImportedSave = (payload: SavePayloadV1) => {
    ++token.current;
    locked.current = false;
    setBusy(false);
    debugModeRef.current = false;
    realProgressRef.current = null;
    realRunRef.current = null;
    setDiagnosticReview(null);
    setAbyssUnlocked(false);
    setInspectTarget(null);
    setCodexOpen(false);
    setDeckOpen(false);
    setHistoryOpen(false);
    setLogs([]);
    clearPreview();
    setTransition(false);
    setBossCutscene(null);
    setReveal(undefined);

    sharedSound.setSettings(payload.settings);
    setSettings(payload.settings);
    setThemeId(payload.themeId);
    setMuted(payload.muted);
    progressRef.current = payload.learning;
    setLearningProgress(payload.learning);
    setCollection(payload.collection);
    setCampaignProgress(payload.campaigns);
    setHighestAscension(payload.ascension);
    setOnboarding(payload.onboarding ?? loadOnboarding());
    setHintDismissed(payload.session?.hintDismissed ?? false);
    learningStart.current = payload.runLearning;

    const nextRun = payload.run;
    const nextBattle = nextRun && matchingBattle(payload.session?.battleState, nextRun) ? payload.session!.battleState! : null;
    const nextScreen: 'home' | 'run' = nextRun && payload.session?.screen === 'run' ? 'run' : 'home';
    runRef.current = nextRun;
    setRun(nextRun);
    battleRef.current = nextBattle;
    setBattleState(nextBattle);
    sessionScreen.current = nextScreen;
    setScreen(nextScreen);
    if (nextBattle && boardRef.current) {
      boardRef.current.syncState(nextBattle, getThemePack(payload.themeId));
    }
  };
  const requestedFullscreen = useRef(false);
  const fullscreen = () => {
    const action = getFullscreenControl();
    if (action === 'standalone' || action === 'fullscreen') return;
    requestedFullscreen.current = true;
    if (action === 'guide') { setFullscreenGuide('fullscreen'); return; }
    void toggleFullscreen(action).catch(error => {
      console.warn('[iRogue fullscreen]', action, error);
      setErrorBanner(action === 'exit' ? '退出全屏失败，请用系统返回手势退出。' : '浏览器未允许全屏，请重试或检查浏览器设置。');
    });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && (e.target.matches('input, textarea, select') || e.target.closest('.debug-lab') || e.target.isContentEditable) || e.repeat) return;
      if (booting || e.defaultPrevented) return;
      // 空格交给当前聚焦的控件，避免查看战况或切换浮窗时误结束回合。
      if (e.code === 'Space' && e.target instanceof Element && e.target.closest('button, a[href], [role=button], [role=switch]')) return;
      if (practiceOpen && e.key === 'Escape') { if (!document.querySelector('.boss-cutscene')) setPracticeOpen(false); return; }
      if (e.key === 'Escape' && historyOpen && !document.querySelector('[role=dialog]')) { e.preventDefault(); setHistoryOpen(false); return; }
      if (activeBattle && !transition && battleRef.current?.mulliganDone !== false && !document.querySelector('[role=dialog]')) {
        if (e.key.toLowerCase() === 'i' && previewRef.current) { e.preventDefault(); document.querySelector<HTMLButtonElement>('.preview-inspect')?.focus(); return; }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); boardRef.current?.selectAdjacentHand(e.key === 'ArrowLeft' ? -1 : 1); return; }
        if (e.key === 'Escape' && previewRef.current) { e.preventDefault(); clearPreview(); return; }
      }
      if (e.key === 'Escape') { if (!document.querySelector('[role=dialog]')) { e.preventDefault(); setSettingsOpen(true); } }
      else if (e.code === 'Space' && activeBattle && !document.querySelector('[role=dialog]') && !transition && battleRef.current?.activeSide === 'player') { e.preventDefault(); actionRef.current({ type: 'END_TURN' }); }
      else if (e.key.toLowerCase() === 'm') mute();
    };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  });
  const scene = booting ? 'boot' : practiceOpen ? 'battle' : screen === 'home' ? 'home' : diagnosticReview || run?.status === 'event' || run?.status === 'lab' ? 'event' : run?.status === 'in_battle' ? 'battle' : run?.status === 'camp' || run?.status === 'market' || forged ? 'camp' : run?.status === 'map' ? 'map' : 'reward';
  const preloadVoice = !muted && settings.voiceEnabled && settings.voiceVolume > 0;
  const mulliganActive = activeBattle && boardReady && !transition && shouldOfferMulligan(battleState);
  const activeAnimation = busy || transition || !!bossCutscene;
  const animating = useRef(activeAnimation || mulliganActive);
  useEffect(() => {
    animating.current = activeAnimation || mulliganActive;
    signalActivity();
  }, [activeAnimation, mulliganActive]);
  // 可操作后按当前场景空闲预热重弹窗与下一可达模块（含续局直进战场与星图/出征预热棋盘）。
  useEffect(() => {
    if (booting || activeAnimation || mulliganActive || (activeBattle && !boardReady) || limitPreloads(settings.quality === 'eco')) return;
    const hasResumableRun = !!run && run.status !== 'victory' && run.status !== 'defeat';
    const queue = screen === 'home' && !setupOpen
      ? (hasResumableRun ? savedHomeWarmQueue : homeWarmQueue)
      : setupOpen || run?.status === 'map'
        ? setupOrMapWarmQueue
        : runWarmQueue;
    let stopped = false, index = 0, idle: number | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      if (stopped || index === queue.length) return;
      const warm = () => {
        if (!stopped && !document.hidden && navigator.onLine !== false) void queue[index++].preload().then(next);
      };
      // WebGL 持续驱动动画帧时无 timeout 的 requestIdleCallback 可能长期饥饿。
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(warm, { timeout: 1200 });
      else timer = setTimeout(warm, 160);
    };
    timer = setTimeout(next, 400);
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (idle !== undefined) cancelIdleCallback(idle);
    };
  }, [booting, activeAnimation, mulliganActive, activeBattle, boardReady, screen, setupOpen, run?.status, settings.quality]);
  // 相同的一手牌在换牌、结算和转场中会生成多个快照，预热只随真实内容变化。
  const battleAssets = battleState && [battleState.encounterId, battleState.playerClassId, battleState.mulliganDone,
    battleState.player.hand.map(card => card.defId).join(','), battleState.player.deck.map(card => card.defId).join(',')].join('/');
  useEffect(() => {
    if (!setupOpen && !practiceOpen) return preloadScene({ scene, theme, run, battle: battleState,
      voice: preloadVoice, eco: settings.quality === 'eco', isBusy: () => animating.current });
  }, [scene, theme, run?.seed, run?.currentNodeId, battleAssets, setupOpen, practiceOpen, preloadVoice, settings.quality]);
  const homeIdle = scene === 'home' && !setupOpen && !settingsOpen && !guideOpen && !galleryOpen && !codexOpen && !fullscreenGuide &&
    !deckOpen && !inspectTarget && !confirmLeaveRoom && !debugPreview && !transition;
  useEffect(() => {
    if (homeIdle) return scheduleMobileInstallHint(() => {
      if (!requestedFullscreen.current) setFullscreenGuide('first-visit');
    });
  }, [homeIdle]);
  const sceneColors = getSceneColors();
  useLayoutEffect(() => { syncSceneChrome(scene); }, [scene]);
  const eventRun = diagnosticReview ?? (run?.status === 'event' ? run : null);
  const canShowOnboarding = !booting && !debugModeRef.current && !anyModalOpen && !practiceOpen && !transition && !bossCutscene && !mulliganActive;
  const battleOnboardingId: OnboardingStepId | null = (() => {
    if (!canShowOnboarding || !activeBattle || !boardReady || !battleState || busy || !!preview) return null;
    const loadVal = battleState.load?.value ?? 0;
    if (loadVal >= 10 && shouldShowOnboardingStep(onboarding, 'full_load')) return 'full_load';
    if (loadVal >= 6 && shouldShowOnboardingStep(onboarding, 'high_load')) return 'high_load';
    if (ENCOUNTERS_BY_ID[battleState.encounterId]?.isElite && shouldShowOnboardingStep(onboarding, 'first_elite')) return 'first_elite';
    if (run?.stage === 1 && battleState.turn === 1 && shouldShowOnboardingStep(onboarding, 'battle_basics')) return 'battle_basics';
    return null;
  })();
  const roomOnboardingId: OnboardingStepId | null = (() => {
    if (!canShowOnboarding || screen !== 'run' || !run || diagnosticReview) return null;
    if (run.status === 'reward' && shouldShowOnboardingStep(onboarding, 'first_reward')) return 'first_reward';
    if ((run.status === 'market' || run.status === 'lab') && shouldShowOnboardingStep(onboarding, 'first_economy')) return 'first_economy';
    return null;
  })();
  const battleOnboardingStep = battleOnboardingId ? ONBOARDING_BY_ID[battleOnboardingId] : null;
  const roomOnboardingStep = roomOnboardingId ? ONBOARDING_BY_ID[roomOnboardingId] : null;
  const roomOnboardingBanner = roomOnboardingStep && roomOnboardingId ? (
    <div className="room-onboarding-toast" role="note" aria-label={`新手引导：${roomOnboardingStep.title}`}>
      <strong className="room-onboarding-title">{roomOnboardingStep.title}</strong>
      <div className="room-onboarding-actions">
        <button type="button" className="battle-hint-guide" onClick={skipOnboarding}>跳过全部</button>
        <button type="button" className="battle-hint-close" aria-label="知道了" onClick={() => dismissOnboarding(roomOnboardingId)}><CloseIcon size={14}/></button>
      </div>
      <p className="room-onboarding-body">{roomOnboardingStep.body}</p>
    </div>
  ) : null;
  return <div className={`app-shell quality-${settings.quality} ${booting ? 'is-booting' : ''}`} data-shake={settings.screenShake} style={{ '--scene-edge': sceneColors[scene], '--accent': theme.palette.playerAccent, '--motion-speed': settings.speedMultiplier } as React.CSSProperties} onClickCapture={e => { if (!(e.target as HTMLElement).closest('[role=switch], input[type=range]') && (e.target as HTMLElement).closest('button') && !(e.target as HTMLElement).closest('button:disabled')) sharedSound.play('uiClick'); }}>
    <div ref={safeProbeRef} className="safe-area-probe" aria-hidden="true"/>
    <div className="safari-top-chrome-anchor" aria-hidden="true"/>
    <div className="safari-bottom-chrome-anchor" aria-hidden="true"/>
    {practiceOpen ? <PuzzleRoomHost theme={theme} quality={settings.quality} onClose={() => setPracticeOpen(false)}/> : screen === 'home' ? <HomeView collected={collection.cards.length} onGallery={() => setGalleryOpen(true)} onPuzzles={() => setPracticeOpen(true)} inert={booting || !!fullscreenGuide || legacyDomainOpen} theme={theme} savedRun={run} progress={learningProgress} muted={muted} quality={settings.quality} debugEnabled={debugEnabled} onMute={mute} onStart={openSetup} onContinue={() => { setScreen('run'); }} onCodex={() => setCodexOpen(true)} onGuide={() => setGuideOpen(true)} onSettings={() => setSettingsOpen(true)} onFullscreen={fullscreen} onToggleDebug={toggleDebugMode}/>
      : eventRun ? <EventView key={`${eventRun.currentNodeId}:${sceneEpoch}`} run={eventRun} theme={theme} quality={settings.quality} onContinue={() => setDiagnosticReview(null)} onChoice={(i, selectedCardUid, selectedTempDefId) => {
        const current = runRef.current!;
        const next = resolveEventChoice(current, i, selectedCardUid, selectedTempDefId);
        const event = theme.events[current.map.nodes.find(n => n.id === current.currentNodeId)!.eventId!];
        if (event.diagnostic) setDiagnosticReview(current);
        discover([event.knowledgeId, ...(event.knowledgeIds ?? [])]); persist(next); return next;
      }} onKnowledge={id => inspect({ kind: 'knowledge', knowledgeId: id })}/>
      : forged && run?.status === 'map' ? <ForgeResult theme={theme} defId={forged} rulesVersion={getRulesVersion(run)} skip={() => setForged(undefined)}/>
      : run?.status === 'map' ? <MapView run={run} theme={theme} onNode={id => persist(chooseMapNode(run, id))} onDeck={() => setDeckOpen('deck')} onCodex={() => setCodexOpen(true)} onSettings={() => setSettingsOpen(true)} onHome={home} onInspect={inspect}/>
      : run?.status === 'market' ? <MarketView key={`${run.currentNodeId}:${sceneEpoch}`} run={run} theme={theme} quality={settings.quality}
        onboardingBanner={roomOnboardingBanner}
        onBuyCard={slot => { try { persist(buyMarketCard(runRef.current!, slot)); } catch (error) { if (error instanceof EconomyError) reject(error.message); else report(error); } }}
        onBuyRelic={slot => { try { persist(buyMarketRelic(runRef.current!, slot)); } catch (error) { if (error instanceof EconomyError) reject(error.message); else report(error); } }}
        onBuyRemove={uid => { try { persist(buyMarketRemove(runRef.current!, uid)); } catch (error) { if (error instanceof EconomyError) reject(error.message); else report(error); } }}
        onLeave={() => persist(leaveMarket(runRef.current!))}
        onInspect={inspect}/>
      : run?.status === 'lab' ? <LabView key={`${run.currentNodeId}:${sceneEpoch}`} run={run} theme={theme} quality={settings.quality}
        onboardingBanner={roomOnboardingBanner}
        onDuplicate={uid => { try { persist(applyLabDuplicate(runRef.current!, uid)); } catch (error) { if (error instanceof EconomyError) reject(error.message); else report(error); } }}
        onRemove={uid => { try { persist(applyLabRemove(runRef.current!, uid)); } catch (error) { if (error instanceof EconomyError) reject(error.message); else report(error); } }}
        onKeyword={(uid, kw) => { try { persist(applyLabKeyword(runRef.current!, uid, kw)); } catch (error) { if (error instanceof EconomyError) reject(error.message); else report(error); } }}
        onExtremeOptimize={uid => { try { persist(applyLabExtremeOptimize(runRef.current!, uid)); } catch (error) { if (error instanceof EconomyError) reject(error.message); else report(error); } }}
        onLeave={() => persist(leaveLab(runRef.current!))}/>
      : run?.status === 'camp' ? <CampView key={`${run.currentNodeId}:${sceneEpoch}`} run={run} theme={theme} quality={settings.quality} onHeal={() => persist(applyCampHeal(run))} onSkip={() => persist(skipCamp(run))} onUpgrade={uid => {
        if (runRef.current?.status !== 'camp') return;
        const next = applyCampUpgrade(run, uid);
        const upgraded = next.deck.find(c => c.uid === uid && c.upgraded);
        persist(next);
        if (upgraded) {
          setForged(upgraded.defId);
          sharedSound.playCue('knight', 'camp_upgrade_' + (1 + Math.floor(Math.random() * 3)), 'event');
        }
      }} onRemove={uid => persist(applyCampRemove(run, uid))}/>
      : activeBattle ? <><div ref={boardHostRef} className="board-host"/>{!boardReady && !boardFailed && <LoadingCurtain stageLabel={theme.encounters[encounterId]?.stageLabel} encounterName={theme.encounters[encounterId]?.name}/>}{battleState && run && <BattleHUD triggeredRelicId={triggeredRelicId} loadPreview={loadPreview} onboardingStep={battleOnboardingStep} onDismissOnboarding={battleOnboardingId ? () => dismissOnboarding(battleOnboardingId) : undefined} onSkipOnboarding={skipOnboarding} theme={theme} run={run} state={battleState} busy={boardReady && !transition && busy} review={summary(theme, learningProgress).review} hint={!battleOnboardingStep && !onboarding.skippedAll && boardReady && !busy && !transition && !shouldOfferMulligan(battleState) && !preview && !hintDismissed && run.stage === 1 && battleState.turn === 1} onHint={() => setHintDismissed(true)} onGuide={() => setGuideOpen(true)} onHome={home} onCodex={() => setCodexOpen(true)} onInspect={inspect} onSkip={() => { skip.current = true; setReveal(undefined); sharedSound.stopVoice(); finishBossCutscene(); if (battleRef.current) boardRef.current?.syncState(battleRef.current, theme); }} onDeck={() => setDeckOpen('deck')} onDiscard={() => setDeckOpen('discard')} onHistory={() => setHistoryOpen(v => !v)} onMenuOpen={() => setHistoryOpen(false)} onSettings={() => setSettingsOpen(true)} onFullscreen={fullscreen}/>}<HoverCardOverlay preview={inspectTarget || codexOpen || settingsOpen || guideOpen || !!fullscreenGuide || deckOpen || transition || bossCutscene || battleState?.mulliganDone === false ? null : preview} theme={theme} rulesVersion={getRulesVersion(battleState ?? run)} loadoutId={battleState?.playerLoadoutId ?? run?.loadoutId} bossVariantId={battleState?.bossVariantId} enemyIntent={battleState ? getEnemyNextIntent(battleState) : undefined} onInspect={inspectPreview} onUseHeroPower={() => { boardRef.current?.useHeroPower(); }} onArmTargetCard={uid => { boardRef.current?.armHandCard(uid); }} onClose={clearPreview} onEnter={() => { previewEntered.current = true; clearTimeout(previewTimer.current); }} onLeave={() => { previewEntered.current = false; if (!previewRef.current?.pinned) receivePreview(null); }}/>{reveal && !bossCutscene && <EnemyReveal card={reveal} allies={battleState?.player.board.length ?? 0} rulesVersion={getRulesVersion(battleState ?? run)} key={reveal.uid} theme={theme}/>}
        {boardReady && battleState && boardRef.current && <TacticalAdvisor board={boardRef.current} theme={theme} state={battleState}
          stable={!activeAnimation && !booting && !reveal && !debugPreview && !historyOpen && !heroMenu && !settingsOpen && !guideOpen && !inspectTarget && !codexOpen && !deckOpen}
          covered={!!preview} clearPreview={clearPreview} enabled={settings.tacticalAdvisorEnabled} toggle={tacticalAdvisorEnabled => updateSettings({ ...settings, tacticalAdvisorEnabled })}/>}
        {!historyOpen && !transition && !bossCutscene && !reveal && <HistoryRail entries={logs} theme={theme} open={() => setHistoryOpen(true)}/>}
        {heroMenu && boardRef.current && <HeroMenu board={boardRef.current} close={() => setHeroMenu(false)}
          archive={() => inspect({ kind: 'hero', side: 'player' })}/>}
        {historyOpen && <CombatLog entries={logs} onClose={() => setHistoryOpen(false)} onInspect={id => inspect({ kind: 'card', defId: id })}/ >}{transition && <VsTransition theme={theme} classId={run?.classId} encounterId={encounterId} ready={boardReady} onSkip={() => { if (boardReady) { transitionSkipped.current = true; sharedSound.stopCue('boss'); transitionWaitResolveRef.current?.(); setTransition(false); locked.current = false; setBusy(false); } }}/ >}{bossCutscene && <BossCutscene key={`${bossCutscene.encounterId}:${bossCutscene.phaseTwoStyle}`} theme={theme} request={bossCutscene} quality={settings.quality} onSpeech={(text, duration) => boardRef.current?.showBossSpeech(text, readableMessageMs(text, duration))} onComplete={finishBossCutscene}/>}</>
      : run && <RewardOverlay key={`${run.currentNodeId}:${run.status}:${sceneEpoch}`} onboardingBanner={roomOnboardingBanner} campaignProgress={campaignProgress} abyssUnlocked={abyssUnlocked} quality={settings.quality} onReroll={() => { try { persist(rerollRewardPacks(runRef.current!)); } catch (error) { if (error instanceof EconomyError) reject(error.message); else report(error); } }} onQuiz={correct => { const node = runRef.current!.map.nodes.find(n => n.id === runRef.current!.currentNodeId)!; const id = theme.encounters[node.encounterId!].postBattleQuiz.knowledgeId; persist(resolvePostBattleQuiz(runRef.current!, correct)); if (correct) mark(id, 'mastered'); else discover([id]); }} run={run} theme={theme} progress={learningProgress} baseline={debugModeRef.current ? realProgressRef.current ?? {} : learningStart.current?.seed === run.seed ? learningStart.current.progress : undefined} onPack={i => persist(pickRewardCardPack(runRef.current!, i))} onRelic={id => persist(pickRewardRelic(runRef.current!, id))} onSkip={() => persist(skipReward(runRef.current!))} onInspect={inspect} onMark={mark} onCodex={() => setCodexOpen(true)} onHome={home} onRestart={() => setSetupOpen(true)}/>}
    {activeBattle && boardFailed && <Modal compact title="战场加载失败" onClose={home}>
      <div className="inspect-body">
        <p>请检查网络连接后重新加载页面，或先返回主界面。</p>
        <div className="confirm-actions">
          <button onClick={home}>返回主界面</button>
          <button className="primary" onClick={() => window.location.reload()}>重新加载</button>
        </div>
      </div>
    </Modal>}
    {activeBattle && boardReady && !transition && shouldOfferMulligan(battleState) && battleState && <MulliganOverlay state={battleState} theme={theme} onConfirm={confirmMulligan}/>}
    {setupOpen && <RunSetupModal eco={settings.quality === 'eco'} voice={preloadVoice} debug={debugEnabled} theme={theme} savedRun={run} highest={highestAscension} onStart={start} onClose={() => setSetupOpen(false)}/>}
    {screen === 'run' && (eventRun || run?.status === 'camp' || run?.status === 'market' || run?.status === 'lab') && <nav className="room-toolbar"><button aria-label="架构图鉴" onClick={() => setCodexOpen(true)}><CodexIcon size={18}/></button><button aria-label="系统设置" onClick={() => setSettingsOpen(true)}><SettingsIcon size={18}/></button><button aria-label="返回主菜单" onClick={requestRoomHome}><HomeIcon size={18}/></button></nav>}
    {confirmLeaveRoom && <Modal compact title="本节点尚未完成决策" onClose={() => setConfirmLeaveRoom(false)}><div className="inspect-body"><p>当前{run?.status === 'camp' ? '调优营地的整备机会' : run?.status === 'market' ? '资源市场的补给采购' : run?.status === 'lab' ? '架构实验室的永久改造' : '架构事件决策'}尚未完成。返回主界面会自动保留进度，稍后点击「继续征程」仍可回到这里继续选择。</p><div className="confirm-actions"><button className="primary" onClick={() => setConfirmLeaveRoom(false)}>留在当前节点</button><button onClick={home}>暂存并返回主界面</button></div></div></Modal>}
    {rejectHint && <div className="reject-hint" role="status"><InfoIcon size={18}/>{rejectHint}</div>}
    {errorBanner && <div className="error-banner" role="alert">{errorBanner}<button onClick={() => setErrorBanner('')} aria-label="关闭提示"><CloseIcon size={16}/></button></div>}
    {fullscreenGuide && <FullscreenGuideModal mode={fullscreenGuide} onClose={() => setFullscreenGuide(null)}/>}
    {galleryOpen && <GalleryModal theme={theme} collection={collection} voice={preloadVoice}
      onKnowledge={knowledgeId => inspect({ kind: 'knowledge', knowledgeId })} onClose={() => setGalleryOpen(false)}/>}
    {settingsOpen && <SettingsModal muted={muted} storageSummary={getStorageSummary()} theme={theme} settings={settings} onChange={updateSettings} onApplySave={applyImportedSave} onClose={() => setSettingsOpen(false)} onGuide={() => setGuideOpen(true)} onResetOnboarding={handleResetOnboarding} onFullscreen={fullscreen} onTheme={id => { setThemeId(id); if (!saveThemeId(id)) setErrorBanner('主题偏好暂时无法保存。'); }} onClearRun={() => { if (!debugModeRef.current && !clearActiveRun()) { setErrorBanner('征程清除失败，请检查本机存储。'); return; } ++token.current; runRef.current = null; battleRef.current = null; setBattleState(null); sessionScreen.current = 'home'; checkpoint(null); setRun(null); setInspectTarget(null); setCodexOpen(false); setDeckOpen(false); setPreview(null); setTransition(false); setScreen('home'); setSettingsOpen(false); }} onResetLearning={() => { if (!debugModeRef.current && !saveLearningProgress({})) { setErrorBanner('学习图鉴重置失败。'); return; } progressRef.current = {}; setLearningProgress({}); }}/ >}
    {guideOpen && <GuideModal theme={theme} rulesVersion={activeBattle && battleState ? getRulesVersion(battleState) : screen === 'run' && run ? getRulesVersion(run) : CURRENT_RULES_VERSION} ascensionLevel={screen === 'run' && run ? (run.ascensionLevel ?? 0) : 0} challengeMode={activeBattle && battleState ? battleState.challengeMode : screen === 'run' && run ? run.challengeMode : undefined} onResetOnboarding={handleResetOnboarding} onClose={() => setGuideOpen(false)}/>}
    {deckOpen && run && <DeckViewerModal cards={activeBattle && battleState ? deckOpen === 'discard' ? battleState.player.discardPile ?? [] : battleState.player.deck : run.deck} discard={deckOpen === 'discard'} remaining={!!activeBattle} rulesVersion={getRulesVersion(activeBattle && battleState ? battleState : run)} theme={theme} onInspect={(id, upgraded, labMod) => inspect({ kind: 'card', defId: id, upgraded, labMod })} onClose={() => setDeckOpen(false)}/>}
    {codexOpen && <CodexModal theme={theme} progress={learningProgress} rulesVersion={activeBattle && battleState ? getRulesVersion(battleState) : screen === 'run' && run ? getRulesVersion(run) : CURRENT_RULES_VERSION} ascensionLevel={screen === 'run' && run ? (run.ascensionLevel ?? 0) : 0} challengeMode={activeBattle && battleState ? battleState.challengeMode : screen === 'run' && run ? run.challengeMode : undefined} onMark={mark} onClose={closeCodex}/>}
    {inspectTarget && <CardInspectModal battle={battleState ?? undefined} rulesVersion={activeBattle && battleState ? getRulesVersion(battleState) : run ? getRulesVersion(run) : undefined} muted={muted} enemyIntent={battleState ? getEnemyNextIntent(battleState) : undefined} initialHeroQuip={inspectTarget.kind === 'hero' ? boardRef.current?.getHeroQuip(inspectTarget.side) : undefined} onRelated={id => inspect({ kind: 'knowledge', knowledgeId: id })} target={inspectTarget} classId={run?.classId} loadoutId={battleState?.playerLoadoutId ?? run?.loadoutId} theme={theme} encounterId={encounterId} progress={learningProgress} onMark={mark} onClose={closeInspect}/>}
    {debugEnabled && !practiceOpen && <Suspense fallback={null}><DebugPanel theme={theme} onGuide={() => setGuideOpen(true)} board={() => boardRef.current} battle={() => battleRef.current} onBoot={() => setBooting(true)} onScene={(scene) => debugSceneRef.current(scene)} onQueueFx={kind => { pendingDebugFxRef.current = kind; }} onDisableDebug={() => toggleDebugMode(false)} onBattle={state => { if (!debugModeRef.current) { realProgressRef.current = { ...progressRef.current }; realRunRef.current = { run: runRef.current, battle: battleRef.current }; debugModeRef.current = true; } locked.current = false; setBusy(false); battleRef.current = state; setBattleState(state); boardRef.current?.syncState(state, theme); if (state.phase === 'ended' && state.winner && runRef.current) persist(resolveBattleOutcome(runRef.current, state.winner, { playerHp: state.player.hp, turns: state.turn, cardsPlayed: state.player.cardsPlayedThisBattle, encounteredCardIds: runRef.current.encounteredCardIds, liveStats: state.liveStats })); }} onPreview={kind => { setPreviewEpoch(v => v + 1); setDebugPreview(kind); }}/></Suspense>}
    {(debugPreview === 'vs' || debugPreview === 'vs_normal' || debugPreview === 'vs_elite' || debugPreview === 'vs_boss') && (
      <VsTransition
        key={`${debugPreview}:${previewEpoch}`}
        theme={theme}
        classId={run?.classId}
        encounterId={debugPreview === 'vs_normal' ? 'enc_1_script' : debugPreview === 'vs_elite' ? 'enc_4_avalanche' : debugPreview === 'vs_boss' ? 'enc_boss_abyss' : encounterId}
        tierOverride={debugPreview === 'vs_normal' ? 'normal' : debugPreview === 'vs_elite' ? 'elite' : debugPreview === 'vs_boss' ? 'boss' : undefined}
        ready
        onSkip={() => setDebugPreview(null)}
      />
    )}
    {(debugPreview === 'cutscene_deadlock' || debugPreview === 'cutscene_partition' || debugPreview === 'cutscene_spike' || debugPreview === 'cutscene_abyss') && (
      <BossCutscene
        key={`${debugPreview}:${previewEpoch}`}
        theme={theme}
        quality={settings.quality}
        request={debugPreview === 'cutscene_deadlock'
          ? { encounterId: 'enc_boss_deadlock', phaseTwoStyle: 'deadlock_chains' }
          : debugPreview === 'cutscene_partition'
            ? { encounterId: 'enc_boss_partition', phaseTwoStyle: 'partition_split' }
            : debugPreview === 'cutscene_spike'
              ? { encounterId: 'enc_5_spike', phaseTwoStyle: 'spike_flood' }
              : { encounterId: 'enc_boss_abyss', phaseTwoStyle: 'abyss_adaptive', adaptiveMode: 'anti_swarm' }}
        onComplete={() => setDebugPreview(null)}
      />
    )}
    {debugPreview === 'mulligan' && <Suspense fallback={null}><DebugMulligan theme={theme} run={run} state={battleState} close={() => setDebugPreview(null)}/></Suspense>}
    {booting && <BootSplash theme={theme} onComplete={completeBoot}/>}
    {legacyDomainOpen && typeof window !== 'undefined' && (
      <LegacyDomainModal
        preview={hasPreviewMigrateParam(window.location.search)}
        targetUrl={buildLegacyRedirectUrl(window.location)}
        onClose={() => setLegacyDomainOpen(false)}
      />
    )}
  </div>;
}
