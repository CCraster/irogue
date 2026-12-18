import type { DebugFxKind } from './debugFx';
import { Application, Assets, Container, Graphics, Texture, type Ticker } from 'pixi.js';
import { getEnemyNextIntent } from '../engine/ai';
import { ENCOUNTERS_BY_ID } from '../engine/encounters';
import { CARDS_BY_ID, getEffectiveCardDef } from '../engine/cards';
import { RELICS_BY_ID } from '../engine/relics';
import { BOSS_VARIANTS_BY_ID } from '../engine/challenges';
import { getHeroClassPresentation } from '../themes/formatCard';
import { battlePreview, formatEndTurnButton, previewHandOrPowerLoad, type LoadPreviewInfo } from './BattlePreview';
import { acceptsVoice, voiceLine } from './VoicePlayer';
import { MAX_HAND_SIZE, getCardCost, getCardOverdraftAmount, getHeroPowerCost, getLegalActions, getValidTargets, previewEndTurnLoadOutcome, type EndTurnLoadPreview } from '../engine/reducer';
import { getLockedEnergyThisTurn, getRulesVersion, hasSystemLoad } from '../engine/rules';
import type { ActionPreview, BattleState, BoardUnit, CardLabMod, GameEvent, HeroClassId, PlayerAction, Side, Target } from '../engine/types';
import type { ThemePack } from '../themes/types';
import { VISUAL_TOKENS } from '../themeTokens';
import { CardArt, polygon } from './CardArt';
import { accentFor, CardSprite, label } from './CardSprite';
import { DragController, type BoardCallbacks as BaseBoardCallbacks, type HoverCardPreview, type Hit, type PreviewMode } from './DragController';
import { Effects } from './Effects';
import { HeroView, type BreakoutStyle, type HeroBreakoutTier } from './HeroView';
import { canExpandBattleShortcuts, centeredUnitPositions, computeEnergyTrayGeometry, computeLayout, contains, isHandCancelPoint, partedUnitPositions, type BoardLayout, type Point, type SafeInsets } from './Layout';
import { SoundEngine, sharedSound, type BattleIntensity, type AudioSettings } from './Sound';
import { BoardScene } from './BoardScene';
import { Gadgets } from './Gadgets';
import { dragTilt, rejectionReason, SYSTEM_PROMPTS, visualResolution, type SystemPrompt } from './Interaction';
import { drawTargetAim, insertionSlot, dockedHandPosition } from './Aim';
import { applyViewEvent } from './ViewState';
import { createShuffleBag, createTapTracker, detectBattleSituation, drawFromShuffleBag, SITUATIONAL_QUIPS, pickHeroTapQuip, readableMessageMs, type ShuffleBagState, type TapEmotionTracker } from './HeroQuips';

const defaultPalette = VISUAL_TOKENS.pixi;

export type AnchoredCardPreview =
  | (HoverCardPreview & { source: 'hand' | 'unit'; cardUid?: string; labMod?: CardLabMod; overdraftAmount?: number; canTargetCast?: boolean; phaseHint?: string; safeTop?: number; safeBottom?: number; unitWidth: number; pinned?: boolean; scrubbing?: boolean; aiming?: boolean })
  | { kind: 'boss_skill'; source: 'power' | 'intent' | 'hero'; encounterId: string; cooldownLeft: number; phaseTwo: boolean; x: number; y: number; unitWidth: number; safeTop?: number; safeBottom?: number; pinned?: boolean; scrubbing?: boolean }
  | { kind: 'player_skill'; source: 'power' | 'hero'; classId: HeroClassId; cost: number; usable: boolean; reason?: string; x: number; y: number; unitWidth: number; safeTop?: number; safeBottom?: number; pinned?: boolean; scrubbing?: boolean };
export interface BossPhaseShiftInfo {
  encounterId: string;
  phaseTwoStyle?: 'deadlock_chains' | 'partition_split' | 'spike_flood' | 'abyss_adaptive';
  adaptiveMode?: BattleState['enemyAdaptiveMode'];
}
export type BoardCallbacks = Omit<BaseBoardCallbacks, 'onHoverPreview'> & {
  onHeroMenu?: () => void;
  onReveal?: (card: { defId: string; uid: string; cost: number; upgraded?: boolean }) => void;
  onAimStart?: () => void;
  onHoverPreview?: (preview: AnchoredCardPreview | null) => void;
  onLoadPreview?: (preview: LoadPreviewInfo | null) => void;
  onBossPhaseShift?: (info: BossPhaseShiftInfo) => Promise<void> | void;
};
export interface ControlsRenderSnapshot {
  ready: boolean;
  hasOtherAction: boolean;
  endLoad: EndTurnLoadPreview | null;
  endButton: ReturnType<typeof formatEndTurnButton>;
  cacheKey: string;
}

/** 统一计算结束回合按钮的最终预判展示与重绘缓存键，保证任何影响回合末结果的状态变化都能触发刷新。 */
export function computeControlsRenderSnapshot(
  state: BattleState,
  layout: Pick<BoardLayout, 'controls'>,
  legal: readonly PlayerAction[],
): ControlsRenderSnapshot {
  const ready = legal.some(a => a.type === 'END_TURN');
  const hasOtherAction = legal.some(a => a.type !== 'END_TURN');
  const endLoad = ready && hasSystemLoad(state) ? previewEndTurnLoadOutcome(state) : null;
  const endButton = formatEndTurnButton(state, ready, endLoad);
  const cacheKey = JSON.stringify([
    state.player.hand.length,
    state.player.energy,
    state.player.maxEnergy,
    getLockedEnergyThisTurn(state, 'player'),
    state.phase,
    state.winner,
    state.activeSide,
    ready,
    hasOtherAction,
    endButton.label,
    endButton.tone,
    layout.controls,
  ]);
  return { ready, hasOtherAction, endLoad, endButton, cacheKey };
}

function hitTargetKey(hit?: Hit): string | undefined {
  if (!hit) return undefined;
  if (hit.kind === 'hand') return `hand:${hit.uid}`;
  if (hit.kind === 'unit') return `unit:${hit.uid}`;
  if (hit.kind === 'power') return `power:${hit.side}`;
  if (hit.kind === 'hero') return `hero:${hit.side}`;
  if (hit.kind === 'intent') return 'intent';
  return undefined;
}
interface HandView { uid: string; sprite: CardSprite; home: Point; rotation: number; targetX: number; targetY: number; targetRot: number; targetScale: number }
// 这些事件需要独立演出。转阶段不能合并到前一轮攻击或施法的命中反馈里。
const sequenceStarts = new Set<GameEvent['type']>(['ATTACK_DECLARED', 'SPELL_CAST', 'TURN_START', 'CARD_PLAYED', 'HERO_POWER_USED', 'BOSS_PHASE_SHIFT']);
const targetKey = (target: Target) => target.kind === 'hero' ? `hero:${target.side}` : target.uid;
const sameTarget = (a?: Target, b?: Target) => a === undefined || b === undefined ? a === b : targetKey(a) === targetKey(b);
const sameAction = (a: PlayerAction, b: PlayerAction): boolean => {
  if (a.type !== b.type) return false;
  if (a.type === 'PLAY_CARD' && b.type === 'PLAY_CARD') return a.cardUid === b.cardUid && a.position === b.position && sameTarget(a.target, b.target);
  if (a.type === 'ATTACK' && b.type === 'ATTACK') return a.attackerUid === b.attackerUid && sameTarget(a.target, b.target);
  return a.type === 'END_TURN' || a.type === 'USE_HERO_POWER';
};
function stateIntensity(state: BattleState): BattleIntensity {
  if (state.enemyPhaseTwoTriggered) return 'boss_phase2';
  const enc = ENCOUNTERS_BY_ID[state.encounterId];
  return enc?.tier === 'boss' || enc?.hasPhaseTwo ? 'boss' : 'normal';
}
export interface VisualOptions { screenShake?: boolean; speedMultiplier?: number; quality?: 'high' | 'eco' }
export { DEBUG_FX_KINDS, type DebugFxKind } from './debugFx';
export interface BoardAppOptions { visual?: VisualOptions; callbacks?: BoardCallbacks; muted?: boolean; sound?: SoundEngine;
  /** 仅独立测试音频引擎可随棋盘释放；全局 sharedSound 始终由应用持有。 */
  ownsSound?: boolean;
}

/**
 * React 接入：在 effect 中 new BoardApp(host)，等待 ready 后同步状态；cleanup 调用 destroy。
 * host 需要有明确宽高。layout.controls 与 layout.hud 可用于放置 React HUD/结束回合控件。
 */
export class BoardApp {
  readonly app = new Application();
  readonly sound: SoundEngine;
  private readonly ownsSound: boolean;
  readonly ready: Promise<void>;
  private root = new Container();
  private stageShake = new Container();
  private background = new Container();
  private scene?: BoardScene;
  private gadgets?: Gadgets;
  private gadgetsLayer = new Container();
  private controlsGlow?: Graphics;
  private energyTray?: ReturnType<typeof computeEnergyTrayGeometry>;
  private visual: Required<VisualOptions> = { screenShake: true, speedMultiplier: 1, quality: 'high' };
  private get palette() { return VISUAL_TOKENS.pixi; }
  private contextLost = false;
  private recoveryState?: BattleState;
  private previewKey?: string;
  private pinnedTargetKey?: string;
  private activePreview: AnchoredCardPreview | null = null;
  private lockedTarget?: string;
  private lockStarted = 0;
  private lastLock?: string;
  private lastLockAt = -Infinity;
  private readonly calledAttacks = new Map<string, number>();
  private lastCommand = -Infinity;
  private lastTurnCommand = -Infinity;
  private crystalPreview?: Graphics;
  private previewCost = 0;
  private planned?: ReturnType<typeof battlePreview>;
  private dragSample?: { x: number; time: number };
  private lastTrail = 0;
  private lastBoss = '';
  private drawing = new Set<string>();
  private drawnCards = new Set<string>();
  private sizeKey = '';
  private board = new Container();
  private cardsLayer = new Container();
  private heroesLayer = new Container();
  private pilesLayer = new Container();
  private intentLayer = new Container();
  private controls = new Container();
  private fxLayer = new Container();
  private aim = new Graphics();
  private hint = label('', 14);
  private effects?: Effects;
  private art?: CardArt;
  private drag?: DragController;
  private observer?: ResizeObserver;
  private callbacks: BoardCallbacks;
  private state?: BattleState;
  private theme?: ThemePack;
  private encounterId = '';
  private units = new Map<string, CardSprite>();
  private unitTargets = new Map<string, Point>();
  private attackingUid?: string;
  private pendingUnitInsert?: { side: Side; position: number };
  /** 随从提交出牌后在 UNIT_SUMMONED 落地前锁住让位坐标，避免 DragController 清理阶段产生往返回弹。 */
  private committedParting?: { count: number; position: number };
  private viewKeys = new Map<string, string>();
  private renderedTheme?: ThemePack;
  private hands: HandView[] = [];
  private heroTapTrackers: Record<Side, TapEmotionTracker> = { player: createTapTracker(), enemy: createTapTracker() };
  private lastHeroQuips: Record<Side, string | undefined> = { player: undefined, enemy: undefined };
  private heroes = new Map<Side, HeroView>();
  private legal: PlayerAction[] = [];
  private hovered?: string;
  private hoverStarted = 0;
  private reducedMotion?: MediaQueryList;
  private idleUnit?: CardSprite;
  private idleCursor = 0;
  private nextIdleAt = 2600;
  private idleStartedAt = 2600;
  private nextBossQuipAt = 18000;
  private enemyIdleBag: ShuffleBagState = createShuffleBag();
  private emoteReplyBags: Record<string, ShuffleBagState> = {};
  private encounterIntroBag: ShuffleBagState = createShuffleBag();
  private lastHeavyHitQuipAt = -Infinity;
  private lowHpQuipShown = false;
  private pendingReply?: { text: string; kind: 'event' | 'hero' };
  private dragged?: Hit;
  private armed?: Hit;
  private aimBadge = new Container();
  private aimBadgeBack = new Graphics();
  private aimBadgeText = label('', 14, defaultPalette.costFacetLight);
  private combatPreviewKey?: string;
  private safeInsets: SafeInsets = { top: 0, bottom: 0, left: 0, right: 0 };
  private safeProbe?: HTMLElement;
  private safeInsetsOverride = false;
  private fps = 0;
  private validTargets: Target[] = [];
  private dragPoint?: Point;
  private clock = 0;
  private disposed = false;
  private initialized = false;
  private synced = false;
  private pending = 0;
  private revision = 0;
  private tail: Promise<void> = Promise.resolve();
  private fallback?: HTMLElement;
  private loaded = new Map<string, Texture>();
  private loading = new Set<string>();
  private avatarEpoch = 0;
  private failed = new Set<string>();
  private _layout = computeLayout(390, 844);
  get layout(): BoardLayout { return this._layout; }
  get isPlaying(): boolean { return this.pending > 0; }
  /** 仅在 WebGL 初始化且至少完成一次 syncState 后返回 true，避免调试动效被首次 syncState 的 effects.cancel() 抹掉。 */
  isReadyForFx(): boolean { return this.initialized && this.synced && !this.disposed && !this.contextLost; }
  constructor(private host: HTMLElement, options: BoardAppOptions = {}) {
    this.sound = options.sound ?? sharedSound;
    this.ownsSound = options.ownsSound === true && this.sound !== sharedSound;
    this.callbacks = options.callbacks ?? {};
    if (options.muted !== undefined) this.sound.setMuted(options.muted);
    this.stageShake.addChild(this.background, this.board, this.pilesLayer, this.intentLayer, this.controls, this.gadgetsLayer, this.fxLayer, this.aim, this.aimBadge, this.hint);
    this.root.addChild(this.stageShake);
    this.board.addChild(this.heroesLayer, this.cardsLayer);
    this.aimBadgeText.anchor.set(.5); this.aimBadge.addChild(this.aimBadgeBack, this.aimBadgeText); this.aimBadge.visible = false;
    if (options.visual) this.setVisualOptions(options.visual);
    this.ready = this.initialize();
  }
  static async create(host: HTMLElement, options: BoardAppOptions = {}): Promise<BoardApp> {
    const board = new BoardApp(host, options); await board.ready; return board;
  }
  private async initialize(): Promise<void> {
    try {
      const resolution = visualResolution(window.devicePixelRatio, this.visual.quality);
      // 2x 画布已有四倍像素，省去整屏额外的多重采样。低像素密度保留抗锯齿。
      await this.app.init({ resizeTo: this.host, backgroundAlpha: 0, antialias: resolution < 2, autoDensity: true,
        resolution, preference: 'webgl' });
      this.initialized = true;
      this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
      if (this.disposed) { this.disposeApplication(); return; }
      const canvas = this.app.canvas;
      canvas.style.display = 'block'; canvas.setAttribute('aria-label', '赛博卡牌战斗棋盘');
      this.host.appendChild(canvas);
      if (typeof window.getComputedStyle === 'function') {
        this.safeProbe = document.createElement('div');
        this.safeProbe.style.cssText = 'position:fixed;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
        this.host.appendChild(this.safeProbe);
      }
      canvas.addEventListener('webglcontextlost', this.onContextLost);
      canvas.addEventListener('webglcontextrestored', this.onContextRestored);
      document.addEventListener('visibilitychange', this.onVisibility);
      document.addEventListener('pointerdown', this.onDismissSpeech, true);
      this.app.stage.addChild(this.root); this.app.stage.eventMode = 'none';
      this.art = new CardArt(this.app.renderer); this.effects = new Effects(this.app.renderer, this.fxLayer, this.stageShake, this.sound);
      this.effects.setVisualOptions(this.visual);
      this.hint.anchor.set(.5); this.hint.visible = false;
      this.drag = new DragController(canvas, {
        point: e => this.pointerPoint(e), hit: p => this.hit(p), hover: (h, mode) => this.hover(h, mode),
        hitHandAt: p => this.hitHandAt(p), handZoneTop: () => this.layout.handZone.y,
        pinPreview: h => this.pinPreview(h), clearPinnedPreview: () => this.clearPinnedPreview(), begin: h => this.beginDrag(h),
        move: (h, p) => this.moveDrag(h, p), finish: (h, p) => this.finishDrag(h, p),
        cancel: () => this.cancelDrag(),
        inspect: target => this.callbacks.onInspect?.(target), action: action => this.emitAction(action),
        getArmed: () => this.armed, isPreviewPinned: () => !!this.activePreview?.pinned,
        isSamePinnedTarget: h => !!this.activePreview?.pinned && this.pinnedTargetKey !== undefined && this.pinnedTargetKey === hitTargetKey(h),
        click: (h, p, mode) => this.click(h, p, mode), reject: h => { this.hover(); this.reject(h); }, unlockAudio: () => { this.sound.unlockSync(); },
      });
      this.drag.setLocked(this.pending > 0 || document.hidden);
      this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(this.host);
      this.app.ticker.add(this.tick); this.resize();
    } catch (error) {
      if (this.disposed) return;
      // 无 WebGL 的浏览器显示明确状态，React 可通过 onError 提供自己的重试界面。
      this.fallback = document.createElement('div'); this.fallback.setAttribute('role', 'status');
      this.fallback.textContent = '当前浏览器无法启动 WebGL 棋盘，请启用硬件加速后重试。';
      this.fallback.style.cssText = 'padding:64px 24px;color:#b9eaff;background:#0b142c;font:16px system-ui';
      this.host.appendChild(this.fallback);
      this.observer?.disconnect(); this.drag?.destroy(); this.effects?.destroy(); this.art?.destroy();
      this.disposeApplication(); this.report(error);
      throw error;
    }
  }
  private report(error: unknown): void {
    console.error('[iRogue BoardApp]', error);
    this.callbacks.onError?.(error);
  }
  setSafeInsets(insets: SafeInsets): void {
    // 外部 CSS 环境值在此校验，布局计算沿用已验证的数值。
    if ([insets.top, insets.bottom, insets.left, insets.right].some(n => !Number.isFinite(n) || n < 0)) throw new RangeError('Invalid safe insets');
    this.safeInsetsOverride = true; this.safeInsets = { ...insets }; this.sizeKey = ''; this.resize();
  }
  getTelemetry(): { fps: number; layoutMode: 'desktop' | 'portrait' | 'compactLandscape'; width: number; height: number;
    scale: number; activeParticles: number; safeInsets: SafeInsets;
    canvasWidth: number; canvasHeight: number; resolution: number; quality: 'high' | 'eco' } {
    const l = this.layout;
    return { fps: this.fps, layoutMode: l.compactLandscape ? 'compactLandscape' : l.portrait ? 'portrait' : 'desktop',
      width: l.width * l.scale, height: l.height * l.scale, scale: l.scale,
      canvasWidth: this.app.canvas.width, canvasHeight: this.app.canvas.height,
      resolution: this.app.renderer.resolution, quality: this.visual.quality,
      activeParticles: this.effects?.particles.activeCount() ?? 0, safeInsets: { ...this.safeInsets } };
  }
  private debugCardIndex = { epic: 0, legendary: 0 };
  private coreRelicHighlightsThisBattle = 0;
  /** 调试调用独立于战斗状态，空场、初始化前与销毁后均可安全调用。 */
  triggerDebugFx(kind: DebugFxKind): void {
    const fx = this.effects; if (!fx || this.disposed || this.contextLost) return;
    const l = this.layout, p = l.center, palette = this.palette;
    switch (kind) {
      case 'attackHitstop': fx.attackHitstop(p); break;
      case 'heavySlam': fx.heavySlam(p); break;
      case 'armorGain': fx.armorGain(l.playerHero); break;
      case 'shieldBreak': fx.shieldBreak(p); break;
      case 'freeze': fx.freeze(p); break;
      case 'rollback': void fx.spell('spell_instant_rollback_2', l.playerHero, p, p, l.handZone.width); break;
      case 'frostNova': void fx.spell('spell_aoe_freeze_4', l.playerHero, undefined, p, l.handZone.width); break;
      case 'shatter': fx.shatter(p, 8); break;
      case 'heal': fx.heal(l.playerHero, 4); break;
      case 'aoeLightning': fx.aoeLightning(p, l.handZone.width); break;
      case 'legendary': case 'epic': {
        const ids = Object.keys(this.theme?.cards ?? {}).filter(id => this.theme?.cards[id]?.rarity === kind);
        if (!ids.length) break;
        const id = ids[this.debugCardIndex[kind]++ % ids.length];
        fx.highlightCard(id, p, kind === 'legendary');
        fx.relicPulse(this.theme!.cards[id].name);
        if (kind === 'legendary') this.sound.play('fanfare');
        break;
      }
      case 'enemyReveal': {
        const def = CARDS_BY_ID.enemy_lock_table_tx_4_2_6;
        this.callbacks.onReveal?.({ defId: def.id, cost: def.cost, uid: 'debug-reveal' });
        break;
      }
      case 'bossSpeech': this.showBossSpeech('战局正在升温'); break;
      case 'bossPhase2': this.heroes.get('enemy')?.triggerPhaseTwoShatter(); fx.boss(l.enemyHero, p, l.width, l.height); break;
      case 'playerBreakout': this.heroes.get('player')?.triggerSkillBreakout(this.state?.playerClassId ?? 'concurrency', true); fx.wave(l.playerHero, palette.riftCyan, 96); this.sound.play('playUnit'); break;
      case 'enemyBreakout': this.heroes.get('enemy')?.triggerSkillBreakout(this.theme?.encounters[this.encounterId]?.breakoutStyle ?? 'glitch', true); fx.wave(l.enemyHero, palette.riftAlert, 110); this.sound.play('playUnit'); break;
      case 'frameCrack': this.heroes.get('enemy')?.triggerHeavyHit(6); this.heroes.get('player')?.triggerHeavyHit(6); fx.shake(4); this.sound.play('hit'); break;
      case 'frameShatter': this.heroes.get('enemy')?.triggerPhaseTwoShatter(); fx.shake(7); this.sound.play('playHeavy'); break;
      case 'finisher': fx.finisher(l.enemyHero); this.sound.play('victory'); break;
      case 'turnPlayer': case 'turnEnemy': void fx.banner(kind === 'turnPlayer' ? '你的回合' : '敌方回合', p, Math.min(360, l.width - 40), kind === 'turnEnemy'); this.sound.play('turnChange'); break;
      case 'cardDraw': {
        const ghost = new Container();
        ghost.addChild(new Graphics().roundRect(-25, -36, 50, 72, 7).fill(palette.costOuter).stroke({ color: palette.costOuterStroke, width: 2 }));
        this.fxLayer.addChild(ghost); this.sound.play('draw');
        void fx.drawArc(ghost, { x: l.handZone.x + l.handZone.width, y: l.handZone.y }, { x: p.x, y: l.handZone.y + 45 }).finally(() => ghost.destroy({ children: true })); break;
      }
      case 'relicPulse': fx.relicPulse('染色护符 · 触发'); this.sound.play('cardPick'); break;
      case 'gadgetTurbine': case 'gadgetScope': {
        const index = kind === 'gadgetTurbine' ? 0 : 1;
        if (l.gadgets.length) this.gadgets?.activate(index);
        else if (index === 0) fx.gadgetTurbine(p, 'hologram');
        else fx.gadgetScope(p, 'hologram');
        break;
      }
    }
  }
  setCallbacks(callbacks: BoardCallbacks): void { this.callbacks = callbacks; }
  setBattleIntensity(level: BattleIntensity): void { this.sound.setBattleTheme(this.encounterId, level); }
  private syncAudioDynamics(fullLoadSting = false, loadOverride?: number): void {
    const state = this.state;
    if (!state || state.phase !== 'playing') {
      this.sound.clearBattleDynamics();
      return;
    }
    const highLoad = hasSystemLoad(state) && (loadOverride ?? state.load?.value ?? 0) >= 6;
    const lowHpRatio = state.player.hp / Math.max(1, state.player.maxHp);
    this.sound.setBattleDynamics({ highLoad, lowHpRatio, fullLoadSting });
  }
  getActivePreview(): AnchoredCardPreview | null { return this.activePreview ? structuredClone(this.activePreview) : null; }
  clearPinnedPreview(): void {
    if (this.activePreview?.pinned) {
      this.pinnedTargetKey = undefined;
      this.publishPreview(null); this.previewKey = undefined; this.hover();
    }
  }
  cancelAiming(): void { if (this.armed) this.cancelDrag(); }
  /** 预览卡按钮触发施放己方英雄技能，执行后自动收起预览。 */
  useHeroPower(): boolean {
    if (this.disposed || this.contextLost || this.pending || !this.state || this.state.activeSide !== 'player') return false;
    if (!this.legal.some(a => a.type === 'USE_HERO_POWER')) return false;
    this.clearPinnedPreview();
    this.emitAction({ type: 'USE_HERO_POWER' });
    return true;
  }
  /** 预览卡「选目标施放」按钮触发指向性手牌进入点选目标瞄准态。 */
  armHandCard(cardUid: string): boolean {
    if (this.disposed || this.contextLost || this.pending || !this.state || this.state.activeSide !== 'player') return false;
    const hand = this.hands.find(h => h.uid === cardUid);
    if (!hand) return false;
    const hit = this.handHit(hand);
    if (!hit.draggable) { this.reject(hit); return false; }
    this.armHit(hit, { x: hand.sprite.x, y: hand.sprite.y - this.layout.handHeight / 2 });
    return true;
  }
  selectAdjacentHand(delta: -1 | 1): void {
    if (this.disposed || this.pending || this.contextLost || !this.state || this.state.activeSide !== 'player' || this.dragged || !this.hands.length) return;
    const index = this.hands.findIndex(h => h.uid === this.hovered);
    const next = index < 0 ? (delta === 1 ? 0 : this.hands.length - 1) : (index + delta + this.hands.length) % this.hands.length;
    const hand = this.hands[next]; this.pinPreview(this.handHit(hand));
  }
  private publishPreview(preview: AnchoredCardPreview | null, targetKeyValue?: string): void {
    this.activePreview = preview;
    this.pinnedTargetKey = preview?.pinned ? targetKeyValue : undefined;
    this.callbacks.onHoverPreview?.(preview);
  }
  private pinPreview(hit: Hit): void {
    if (hit.kind === 'hero' && hit.side === 'player' && this.callbacks.onHeroMenu && !this.armed) {
      this.clearPinnedPreview();
      for (const cue of ['steady', 'nice', 'power', 'bring_it']) {
        this.sound.prefetchVoice(this.state?.playerClassId ?? 'concurrency', 'emote_' + cue);
      }
      this.callbacks.onHeroMenu(); return;
    }
    this.hover(hit, { pinned: true });
  }
  private lastEmote = -Infinity;
  private lastEmoteReply = -Infinity;
  private replyEpoch = 0;
  private replyTimer?: ReturnType<typeof setTimeout>;
  private cancelBanter() { this.replyEpoch++; clearTimeout(this.replyTimer); }
  emoteWait() { return Math.max(0, 3000 - (performance.now() - this.lastEmote)); }
  emote(id: 'steady' | 'nice' | 'power' | 'bring_it', caption: string) {
    const state = this.state, role = state?.playerClassId ?? 'concurrency';
    if (!state || this.disposed || this.pending || this.emoteWait() || state.phase !== 'playing' || state.activeSide !== 'player') return;
    if (!acceptsVoice(this.sound.activeVoiceKind, 'emote')) return;
    this.cancelBanter();
    this.lastEmote = performance.now();
    const epoch = this.replyEpoch;
    // 静音或清单加载中，仍用按钮文字表达指令、点亮对手的头像。
    const text = voiceLine(role, 'emote_' + id)?.text ?? caption;
    this.heroes.get('enemy')?.pulseTap(id === 'bring_it');
    this.sound.playVoiceText(role, text, 'emote', duration => {
      if (epoch !== this.replyEpoch || this.disposed) return;
      this.effects?.showBossSpeech(text, this.layout.playerHero, this.layout.width, readableMessageMs(text, duration), true, this.layout);
    }, () => {
      // 首次必答。之后按上次实际起声计时，打断、关闭声音或战局变化时直接取消。
      if (epoch !== this.replyEpoch || this.lastEmote - this.lastEmoteReply < 11000) return;
      const enemy = this.theme?.encounters[this.encounterId];
      const situation = detectBattleSituation(state, this.legal);
      const replies = situation ? SITUATIONAL_QUIPS[situation].enemy : enemy?.idleQuips ?? enemy?.tapQuips;
      if (!replies?.length) return;
      const replyKey = situation ?? 'default';
      const replyBag = this.emoteReplyBags[replyKey] ??= createShuffleBag();
      const reply = drawFromShuffleBag(replyBag, replies);
      this.sound.prepareReply(this.encounterId, reply);
      this.sound.onVoiceEnd(() => {
        if (epoch !== this.replyEpoch) return;
        this.replyTimer = setTimeout(() => {
          if (epoch !== this.replyEpoch || this.disposed || this.pending || this.sound.activeVoiceKind || document.hidden || document.querySelector('[role=dialog]')) return;
          this.sound.playVoiceText(this.encounterId, reply, 'command', undefined, ms => {
            if (epoch !== this.replyEpoch || this.disposed || this.pending) return;
            this.lastEmoteReply = performance.now();
            this.showBossSpeech(reply, readableMessageMs(reply, ms));
          });
        }, 350);
      });
    });
  }
  private playerPowerInfo(): { cost: number; usable: boolean; reason?: string; prompt?: SystemPrompt } {
    const cost = this.state ? getHeroPowerCost(this.state, 'player') : 2;
    // 预览保留具体消耗和槽位说明，同类操作复用一段简短的系统播报。
    const unavailable = (reason: string, prompt: SystemPrompt) => ({ cost, usable: false, reason, prompt });
    if (!this.state) return unavailable('当前暂不可用', SYSTEM_PROMPTS.invalid_action);
    if (this.legal.some(a => a.type === 'USE_HERO_POWER')) return { cost, usable: true };
    if (this.state.activeSide !== 'player') return unavailable('敌方回合中', SYSTEM_PROMPTS.wait_turn);
    if (this.state.player.heroPowerUsedThisTurn) return unavailable('本回合已使用', SYSTEM_PROMPTS.power_used);
    if (this.state.player.energy < cost) return unavailable(`算力不足（需 ${cost} 算力）`, SYSTEM_PROMPTS.no_energy);
    if (this.state.player.board.length >= 5
      && (this.state.playerClassId ?? 'concurrency') === 'concurrency'
      && (!this.state.playerLoadoutId || this.state.playerLoadoutId === 'concurrency_default')) {
      return unavailable(hasSystemLoad(this.state) ? '战场槽位已满（高负载 ≥ 6 时可降载强化）' : '战场槽位已满', SYSTEM_PROMPTS.board_full);
    }
    return unavailable('当前暂不可用', SYSTEM_PROMPTS.invalid_action);
  }
  setMuted(muted: boolean): void { this.sound.setMuted(muted); }
  setAudioSettings(opts: Partial<AudioSettings>): void { this.sound.setSettings(opts); }
  setVisualOptions(opts: VisualOptions): void {
    const oldQuality = this.visual.quality;
    if (typeof opts.screenShake === 'boolean') this.visual.screenShake = opts.screenShake;
    if (opts.speedMultiplier !== undefined && Number.isFinite(opts.speedMultiplier)) this.visual.speedMultiplier = Math.max(.25, Math.min(3, opts.speedMultiplier));
    if (opts.quality === 'high' || opts.quality === 'eco') this.visual.quality = opts.quality;
    this.effects?.setVisualOptions(this.visual);
    if (this.initialized && !this.contextLost && oldQuality !== this.visual.quality) this.resize();
  }
  /** 画布与详情弹窗共享情绪追踪，按点击频率递进并结合当前战局时机输出台词。 */
  tapHero(side: Side): string {
    this.pendingReply = undefined;
    const hero = side === 'player' ? this.theme?.heroClasses[this.state?.playerClassId ?? 'concurrency'] : this.theme?.encounters[this.encounterId];
    const role = side === 'player' ? this.state?.playerClassId ?? 'concurrency' : this.encounterId;
    const rawPool = hero?.tapQuips ?? [];
    // 首领未进入二阶段前过滤二阶段专属台词，防止轻拍一阶段首领提前剧透转阶段语句。
    const phaseTwoQuote = side === 'enemy' && !this.state?.enemyPhaseTwoTriggered ? this.theme?.encounters[this.encounterId]?.phaseTwoQuote : undefined;
    const tapPool = phaseTwoQuote ? rawPool.filter(line => line !== phaseTwoQuote) : rawPool;
    const picked = pickHeroTapQuip(side, tapPool, hero?.name ?? '', this.state, this.legal, this.heroTapTrackers[side], performance.now(), {
      persistKey: side === 'player' ? `hero:${role}` : `enemy:${role}`,
    });
    const quip = picked.text;
    this.lastHeroQuips[side] = quip;
    this.heroes.get(side)?.pulseTap(picked.tier === 'frenzy');
    const point = side === 'player' ? this.layout.playerHero : this.layout.enemyHero;
    const sparkCount = picked.tier === 'frenzy' ? 14 : picked.tier === 'tease' ? 10 : 6;
    const tint = picked.tier === 'frenzy' ? this.palette.atkBorder : side === 'player' ? this.palette.riftCyan : this.palette.riftAlert;
    this.effects?.particles.emit(point, tint, sparkCount, 'shard');
    if (picked.tier === 'frenzy') this.effects?.shake(2.5);
    this.sound.play(picked.tier === 'frenzy' ? 'reject' : side === 'player' ? 'cardPick' : 'uiClick');
    if (quip) {
      this.sound.playVoiceText(role, quip, 'tap', duration => {
        if (!this.disposed) this.effects?.showBossSpeech(quip, point, this.layout.width, readableMessageMs(quip, duration), side === 'player', this.layout);
      });
    }
    return quip;
  }
  skipPhaseDialogue() {
    this.pendingReply = undefined;
    this.effects?.hideSpeech();
  }
  playEncounterIntro() {
    const encounter = this.theme?.encounters[this.encounterId];
    if (!encounter?.introQuote) return;
    // 关底 Boss 开场词与 VS 画面大字幕严格一致；普通与精英战在开场词和日常台词池内洗牌抽取，跨局防连重。
    if (ENCOUNTERS_BY_ID[this.encounterId]?.tier === 'boss') {
      this.enemyQuote(encounter.introQuote, 'event');
      return;
    }
    const pool = [...new Set([encounter.introQuote, ...(encounter.idleQuips ?? [])])];
    const line = drawFromShuffleBag(this.encounterIntroBag, pool, { persistKey: `intro:${this.encounterId}` });
    if (line) this.enemyQuote(line, 'event');
  }
  getHeroQuip(side: Side): string | undefined { return this.lastHeroQuips[side]; }
  showBossSpeech(text: string, durationMs?: number): void {
    if (!this.disposed && text) this.effects?.showBossSpeech(text, this.layout.enemyHero, this.layout.width, durationMs ?? readableMessageMs(text), false, this.layout);
  }
  private enemyQuote(text: string, kind: 'event' | 'reaction' | 'idle') {
    // 棋盘只有一个气泡。主角首技同时打入残血时先说完首技，再让敌人回应。
    // 自动反应遇到占用直接跳过，避免稍后单独弹出一句无声字幕。
    const active = this.sound.activeVoiceKind;
    if (active && (kind !== 'event' || ['event', 'legend', 'boss', 'phase'].includes(active))) {
      if (kind === 'event') this.pendingReply = { text, kind };
      return;
    }
    this.pendingReply = undefined;
    this.sound.playVoiceText(this.encounterId, text, kind === 'event' && ENCOUNTERS_BY_ID[this.encounterId]?.tier === 'boss' ? 'boss' : kind, duration => this.showBossSpeech(text, readableMessageMs(text, duration)));
  }
  /** 战前战术优势生效提示（如诊断命中提前摘除敌方核心牌）。 */
  announceAdvantage(text: string): void {
    if (!this.disposed && text) this.effects?.relicPulse(text);
  }
  private onContextLost = (event: Event): void => {
    event.preventDefault(); if (this.disposed) return;
    this.contextLost = true; this.revision++; this.drag?.setLocked(true); this.effects?.cancel(); this.app.stop();
  };
  private onContextRestored = (): void => {
    if (this.disposed || !this.initialized) return;
    try {
      // RenderTexture 的 GPU 内容在 context loss 后失效，重新生成矢量资源及 FX 纹理。
      this.effects?.destroy(); this.clear(this.fxLayer); this.clear(this.cardsLayer); this.clear(this.heroesLayer); this.art?.destroy();
      this.units.clear(); this.unitTargets.clear(); this.heroes.clear(); this.hands = []; this.viewKeys.clear();
      this.releaseAvatars();
      this.art = new CardArt(this.app.renderer); this.effects = new Effects(this.app.renderer, this.fxLayer, this.stageShake, this.sound);
      this.effects.setVisualOptions(this.visual); this.contextLost = false; this.sizeKey = '';
      if (this.recoveryState) this.state = structuredClone(this.recoveryState);
      this.resize(); if (!document.hidden) this.app.start();
    } catch (error) { this.contextLost = true; this.report(error); }
  };
  // 捕获阶段收起上一条气泡，本次点按仍交给棋盘或顶栏处理。
  private onDismissSpeech = () => this.effects?.dismissPlayerSpeech();
  private onVisibility = (): void => {
    if (this.disposed || !this.initialized) return;
    if (document.hidden) { this.pendingReply = undefined; this.drag?.setLocked(true); this.app.stop(); }
    else if (!this.contextLost) { this.app.start(); this.drag?.setLocked(this.pending > 0 || this.contextLost || document.hidden); }
  };
  syncState(battleState: BattleState, theme: ThemePack, encounterId = battleState.encounterId): void {
    if (this.disposed) return;
    this.revision++;
    this.cancelBanter();
    this.pendingReply = undefined;
    this.committedParting = undefined; this.pendingUnitInsert = undefined;
    this.drag?.setLocked(true); this.effects?.cancel();
    const themeChanged = this.theme !== theme;
    if (this.encounterId !== encounterId) {
      this.coreRelicHighlightsThisBattle = 0;
      this.nextIdleAt = this.clock + 2600; this.idleCursor = 0;
      this.nextBossQuipAt = this.clock + 18000;
      this.enemyIdleBag = createShuffleBag();
      this.emoteReplyBags = {};
      this.encounterIntroBag = createShuffleBag();
      this.lastEmoteReply = this.lastEmote = -Infinity;
      this.lastHeavyHitQuipAt = -Infinity; this.lowHpQuipShown = false;
      this.heroTapTrackers.player = createTapTracker(); this.heroTapTrackers.enemy = createTapTracker();
      this.lastHeroQuips.player = undefined; this.lastHeroQuips.enemy = undefined;
    }
    this.recoveryState = structuredClone(battleState);
    this.state = structuredClone(battleState); this.theme = theme; this.encounterId = encounterId;
    if (this.initialized && !this.contextLost) { if (themeChanged) this.drawBackground(); this.renderState(); this.synced = true; }
    this.drag?.setLocked(this.pending > 0 || this.contextLost || document.hidden);
  }
  private resize(): void {
    if (this.disposed || !this.initialized || this.contextLost) return;
    if (!this.safeInsetsOverride && this.safeProbe) {
      const css = window.getComputedStyle(this.safeProbe);
      this.safeInsets = { top: parseFloat(css.paddingTop) || 0, bottom: parseFloat(css.paddingBottom) || 0,
        left: parseFloat(css.paddingLeft) || 0, right: parseFloat(css.paddingRight) || 0 };
    }
    const width = Math.max(1, this.host.clientWidth), height = Math.max(1, this.host.clientHeight);
    const resolution = visualResolution(window.devicePixelRatio, this.visual.quality), sizeKey = `${width}:${height}:${resolution}:${this.visual.quality}:${JSON.stringify(this.safeInsets)}`;
    if (sizeKey === this.sizeKey) return;
    this.sizeKey = sizeKey; this.committedParting = undefined; this.drag?.setLocked(true); this.effects?.cancel();
    this.app.renderer.resize(width, height, resolution);
    this._layout = computeLayout(width, height, this.state?.player.hand.length ?? 0, this.safeInsets);
    this.host.setAttribute('data-shortcuts', canExpandBattleShortcuts(this._layout) ? 'direct' : 'menu');
    this.root.scale.set(this.layout.scale);
    this.drawBackground(); this.renderState(); this.drag?.setLocked(this.pending > 0 || this.contextLost || document.hidden);
  }
  private drawBackground(): void {
    if (!this.effects) return;
    this.scene?.destroy(); this.gadgets?.destroy({ children: true });
    this.scene = new BoardScene(this.app.renderer, this.layout, this.theme, this.visual.quality); this.background.addChild(this.scene);
    this.effects.setLayout(this.layout);
    const relicY = this.layout.portrait
      ? Math.round((this.layout.enemyHero.y + this.layout.heroRadius + 24 + this.layout.enemySlots[0].y - this.layout.unitHeight / 2) / 2)
      : this.layout.compactLandscape ? this.layout.hud.height + 22 : this.layout.hud.height + 68;
    this.effects.setRelicPosition({ x: this.layout.center.x, y: relicY });
    this.gadgets = new Gadgets(this.layout.gadgets, this.effects, text => this.callbacks.onEasterEgg?.(text), intensity => this.scene?.pulseRiftSurge(intensity)); this.gadgetsLayer.addChild(this.gadgets); this.gadgets.syncBattleState(this.state);
  }
  private clear(container: Container): void { for (const child of container.removeChildren()) child.destroy({ children: true }); }
  private renderState(animateUnits = false): void {
    if (!this.initialized || !this.state || !this.theme || !this.art || this.disposed || this.contextLost) return;
    this.publishPreview(null); this.previewKey = undefined;
    this.resetUnitIdle();
    this.hovered = undefined; this.armed = undefined; this.dragged = undefined; this.aimBadge.visible = false; this.combatPreviewKey = undefined; this.validTargets = []; this.aim.clear(); this.hint.visible = false;
    if (this.renderedTheme !== this.theme) {
      this.clear(this.cardsLayer); this.clear(this.heroesLayer);
      this.units.clear(); this.unitTargets.clear(); this.heroes.clear(); this.hands = []; this.viewKeys.clear();
      this.releaseAvatars(); this.renderedTheme = this.theme;
    }
    // 配乐跟随已结算的战斗阶段，播放飞牌等中间帧时保持二阶段曲目。
    this.setBattleIntensity(stateIntensity(this.recoveryState ?? this.state));
    this.syncAudioDynamics(false);
    this.gadgets?.syncBattleState(this.state);
    if (this.lastBoss !== this.encounterId) {
      this.lastBoss = this.encounterId; this.sound.setAmbience('battle');
    }
    const oldHands = this.hands; this.hands = [];
    const retained = new Set<string>();
    const state = this.state, theme = this.theme;
    this._layout = computeLayout(this.app.screen.width, this.app.screen.height, state.player.hand.length, this.safeInsets);
    const l = this.layout;
    this.drawPilesAndIntent();
    this.combatPreviewKey = undefined;
    this.legal = state.activeSide === 'player' ? getLegalActions(state) : [];
    for (const side of ['enemy', 'player'] as const) {
      const slots = side === 'enemy' ? l.enemySlots : l.playerSlots;
      const positions = centeredUnitPositions(slots, state[side].board.length);
      state[side].board.forEach((unit, index) => {
        const key = `unit:${unit.uid}`;
        const pos = positions[index] ?? slots[Math.min(index, slots.length - 1)];
        const canAttack = this.legal.some(a => a.type === 'ATTACK' && a.attackerUid === unit.uid);
        const signature = `${l.unitWidth}:${l.unitHeight}:${canAttack}:${JSON.stringify(unit)}`;
        let sprite = this.units.get(unit.uid);
        const prevPos = sprite ? { x: sprite.x, y: sprite.y } : undefined;
        if (!sprite || this.viewKeys.get(key) !== signature) {
          const before = sprite?.statValues;
          sprite?.destroy({ children: true }); sprite = this.makeUnitView(unit, animateUnits && prevPos ? prevPos : pos); this.units.set(unit.uid, sprite);
          if (before && animateUnits && !this.reducedMotion?.matches) {
            const fresh = sprite;
            fresh.stats.children.forEach((badge, i) => {
              if (before[i] === fresh.statValues[i]) return;
              const text = badge.children[1], base = text.scale.x;
              void this.effects?.animate(180, t => {
                if (!text.destroyed) text.scale.set(base * (1 + .44 * Math.sin(t * Math.PI) * (1 - t)));
              });
            });
          }
          this.viewKeys.set(key, signature);
        }
        this.unitTargets.set(unit.uid, pos);
        if (!animateUnits || !prevPos) sprite.position.copyFrom(pos);
        sprite.alpha = 1; sprite.rotation = 0;
        this.cardsLayer.addChild(sprite); retained.add(key);
      });
      const key = `hero:${side}`;
      const powerReady = side === 'player' && this.legal.some(a => a.type === 'USE_HERO_POWER');
      const own = state[side], powerCost = getHeroPowerCost(state, side);
      const encDef = ENCOUNTERS_BY_ID[state.encounterId];
      const encPresentation = theme.encounters[this.encounterId];
      const phaseTwoThreshold = state.enemyPhaseTwoHpThreshold ?? encDef?.phaseTwoHpThreshold;
      const tier: HeroBreakoutTier = side === 'player'
        ? 'player'
        : encDef?.tier ?? (encDef?.hasPhaseTwo || encDef?.stage >= 8 ? 'boss' : encDef?.isElite ? 'elite' : 'normal');
      const breakoutStyle: BreakoutStyle = side === 'player'
        ? (state.playerClassId ?? 'concurrency')
        : (encPresentation?.breakoutStyle ?? 'glitch');
      const compactHero = l.portrait || l.compactLandscape;
      const playerHeroPresentation = side === 'player'
        ? getHeroClassPresentation(theme, state.playerClassId ?? 'concurrency', getRulesVersion(state), state.playerLoadoutId)
        : undefined;
      const signature = `${this.encounterId}:${l.heroRadius}:${compactHero}:${tier}:${own.hp}:${own.maxHp}:${own.armor}:${powerCost}:${phaseTwoThreshold}:${own.heroPowerCooldownLeft}:${state.playerClassId}:${state.playerLoadoutId ?? ''}:${state.enemyPhaseTwoTriggered}:${powerReady}`;
      let hero = this.heroes.get(side);
      if (!hero || this.viewKeys.get(key) !== signature) {
        hero?.destroy({ children: true });
        hero = new HeroView(
          side, own,
          playerHeroPresentation ? { ...theme, hero: playerHeroPresentation } : theme,
          l.heroRadius, side === 'enemy' && state.enemyPhaseTwoTriggered, powerReady, state.playerClassId,
          side === 'enemy' ? phaseTwoThreshold : undefined, powerCost,
          { tier, breakoutStyle, compact: compactHero },
        );
        this.heroes.set(side, hero); this.heroesLayer.addChild(hero); this.viewKeys.set(key, signature);
        const avatarUrl = side === 'enemy' ? encPresentation?.avatarPath : theme.heroClasses[state.playerClassId ?? 'concurrency'].avatarPath;
        const bodyUrl = side === 'enemy' ? encPresentation?.bodyArtPath : theme.heroClasses[state.playerClassId ?? 'concurrency'].bodyArtPath;
        this.loadAvatar(side, avatarUrl, false);
        if (bodyUrl) this.loadAvatar(side, bodyUrl, true);
      }
      const position = side === 'enemy' ? l.enemyHero : l.playerHero;
      hero.position.copyFrom(position);
      hero.power.position.set(side === 'player' ? l.heroPower.x - position.x : l.heroRadius + 40, 0);
      retained.add(key);
    }
    const rv = getRulesVersion(state);
    state.player.hand.forEach((card, i) => {
      const pose = l.hand[i]; if (!pose) return;
      const key = `hand:${card.uid}`, cost = getCardCost(state, 'player', card);
      const overdraftAmount = getCardOverdraftAmount(state, 'player', card);
      const def = getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod);
      const canPlay = this.legal.some(a => a.type === 'PLAY_CARD' && a.cardUid === card.uid);
      // 仅在当前算力/规则允许出牌且条件已触发时点亮连击炽琥珀金外光，不可出牌绝不误亮。
      const comboActive = canPlay && !!(def.onPlayEffects?.some(e => e.type.startsWith('combo_')) && state.player.cardsPlayedThisTurn > 0 ||
        def.shieldIfSolo && state.player.board.length === 0 || def.costReductionPerAllyUnit && state.player.board.length > 0);
      const labSig = card.labMod ? (card.labMod.kind === 'keyword' ? card.labMod.keyword : 'c1') : '';
      const signature = `${rv}:${card.defId}:${card.upgraded}:${labSig}:${overdraftAmount}:${l.handWidth}:${l.handHeight}:${cost}:${canPlay}:${comboActive}`;
      let sprite = oldHands.find(h => h.uid === card.uid)?.sprite;
      if (!sprite || this.viewKeys.get(key) !== signature) {
        sprite?.destroy({ children: true });
        sprite = new CardSprite({ def, upgraded: card.upgraded, labMod: card.labMod, overdraftAmount, rulesVersion: rv, theme, art: this.art!, mode: 'hand', width: l.handWidth, height: l.handHeight, cost, canPlay, comboActive });
        this.viewKeys.set(key, signature);
      }
      sprite.setHovered(false);
      const x = this.clampHandX(pose.x, pose.rotation);
      if (!this.drawing.has(card.uid)) { sprite.position.set(x, pose.y); sprite.rotation = pose.rotation; sprite.scale.set(1); }
      this.cardsLayer.addChild(sprite);
      this.hands.push({ uid: card.uid, sprite, home: { x, y: pose.y }, rotation: pose.rotation, targetX: x, targetY: pose.y, targetRot: pose.rotation, targetScale: 1 }); retained.add(key);
    });
    for (const [uid, sprite] of this.units) if (!retained.has(`unit:${uid}`)) { sprite.destroy({ children: true }); this.units.delete(uid); this.unitTargets.delete(uid); }
    for (const old of oldHands) if (!retained.has(`hand:${old.uid}`)) old.sprite.destroy({ children: true });
    retained.add('controls');
    for (const key of this.viewKeys.keys()) if (!retained.has(key)) this.viewKeys.delete(key);
    const controlsSnap = computeControlsRenderSnapshot(state, l, this.legal);
    if (this.viewKeys.get('controls') !== controlsSnap.cacheKey) {
      this.clear(this.controls);
      this.drawControls(controlsSnap);
      this.viewKeys.set('controls', controlsSnap.cacheKey);
    }
  }
  private drawPilesAndIntent(): void {
    this.clear(this.pilesLayer); this.clear(this.intentLayer);
    const l = this.layout, palette = this.palette;
    for (const [rect, count, title] of [[l.drawPile, this.state!.player.deck.length, '抽牌堆'], [l.discardPile, this.state!.player.discardPile?.length ?? 0, '弃牌堆']] as const) {
      const rim = rect === l.drawPile ? palette.pileDrawRim : palette.riftViolet;
      const g = new Graphics();
      for (let i = 3; i >= 0; i--) g.roundRect(rect.x + i * 1.5, rect.y - i * 1.5, rect.width, rect.height, 4)
        .fill(i ? palette.boardFallback : palette.controlsBg).stroke({ color: i ? palette.trackStroke : rim, width: 1 });
      const cx = rect.x + rect.width / 2, cy = rect.y + rect.height * .36;
      g.poly(polygon(cx, cy, rect.width * .2, 6)).fill(palette.slotFill).stroke({ color: rim, width: 1.4 });
      g.poly(polygon(cx, cy, rect.width * .1, 4)).fill({ color: rim, alpha: .7 });
      g.circle(rect.x + rect.width - 4, rect.y + 3, 11).fill(palette.boardFallback).stroke({ color: rim, width: 1.3 });
      const badge = label(String(count), 12, palette.controlsText); badge.anchor.set(.5); badge.position.set(rect.x + rect.width - 4, rect.y + 3);
      const caption = label(title, l.compactLandscape ? 8 : 10, palette.rarity.common.light); caption.anchor.set(.5); caption.position.set(rect.x + rect.width / 2, rect.y + rect.height - 9);
      this.pilesLayer.addChild(g, badge, caption);
    }
    const intent = getEnemyNextIntent(this.state!), rect = l.enemyIntent;
    const danger = intent.danger === 'high';
    const rim = danger ? palette.riftAlert : palette.riftViolet;
    const g = new Graphics().roundRect(rect.x, rect.y, rect.width, rect.height, 12)
      .fill(danger ? palette.rarity.hostile.dark : palette.slotFill)
      .stroke({ color: rim, width: 4, alpha: .18 })
      .roundRect(rect.x, rect.y, rect.width, rect.height, 12).stroke({ color: rim, width: 1.2 });
    const text = label(intent.label, 11, danger ? palette.hpText : palette.costFacetLight); text.anchor.set(.5);
    if (text.width > rect.width - 10) text.scale.set((rect.width - 10) / text.width);
    text.position.set(rect.x + rect.width / 2, rect.y + rect.height / 2);
    this.intentLayer.addChild(g, text);
  }
  private makeUnitView(unit: BoardUnit, point: Point): CardSprite {
    const rv = getRulesVersion(this.state);
    const sprite = new CardSprite({ def: getEffectiveCardDef(unit.defId, unit.upgraded, rv, unit.labMod), upgraded: unit.upgraded, labMod: unit.labMod, rulesVersion: rv, theme: this.theme!, art: this.art!, mode: 'board',
      width: this.layout.unitWidth, height: this.layout.unitHeight, unit,
      canAttack: this.legal.some(a => a.type === 'ATTACK' && a.attackerUid === unit.uid) });
    sprite.position.copyFrom(point); this.cardsLayer.addChild(sprite); return sprite;
  }
  private loadAvatar(side: Side, url?: string, isBody = false): void {
    if (!url || this.disposed) return;
    const cached = this.loaded.get(url);
    if (cached) {
      if (isBody) this.heroes.get(side)?.setBodyTexture(cached);
      else this.heroes.get(side)?.setTexture(cached);
      return;
    }
    if (this.loading.has(url) || this.failed.has(url)) return;
    this.loading.add(url);
    const epoch = this.avatarEpoch;
    void (async () => {
      try {
        const texture = await Assets.load<Texture>(url);
        if (this.disposed || epoch !== this.avatarEpoch) return;
        this.loaded.set(url, texture);
        for (const owner of ['player', 'enemy'] as const) {
          const heroPresentation = owner === 'player'
            ? this.theme?.heroClasses[this.state?.playerClassId ?? 'concurrency']
            : this.theme?.encounters[this.encounterId];
          if (heroPresentation?.avatarPath === url) this.heroes.get(owner)?.setTexture(texture);
          if (heroPresentation?.bodyArtPath === url) this.heroes.get(owner)?.setBodyTexture(texture);
        }
      } catch (error) {
        if (!this.disposed && epoch === this.avatarEpoch) { this.failed.add(url); console.warn('[iRogue avatar fallback]', url, error); }
      } finally { if (epoch === this.avatarEpoch) this.loading.delete(url); }
    })();
  }
  private releaseAvatars(): void {
    this.avatarEpoch++;
    // Assets 保留共享图片，卸载 GPU 副本后由当前英雄重新请求并上传，避免复用失效缓存。
    for (const texture of new Set(this.loaded.values())) texture.source.unload();
    this.loaded.clear(); this.loading.clear(); this.failed.clear();
  }
  private drawControls(snap: ControlsRenderSnapshot): void {
    if (!this.state) return;
    const c = this.layout.controls, own = this.state.player, ready = snap.ready, palette = this.palette;
    const endBtn = snap.endButton;
    // 同步当前实际绘制在 Canvas 上的结束按钮文案与警示级别，供自动化验收直接核验。
    if (this.app.canvas?.dataset) {
      this.app.canvas.dataset.endTurnLabel = endBtn.label;
      this.app.canvas.dataset.endTurnTone = endBtn.tone;
    }
    const meltdownDanger = endBtn.tone === 'danger';
    const meltdownWarn = endBtn.tone === 'warn';
    const endVictory = endBtn.tone === 'victory';
    const rim = meltdownDanger ? palette.riftAlert : endVictory ? palette.riftCyan : meltdownWarn ? palette.atkBorder : ready ? palette.controlsBtnRim : palette.trackStroke;
    const btnFill = meltdownDanger ? 0x3b1220 : endVictory ? 0x10363c : meltdownWarn ? 0x2e2310 : ready ? palette.controlsBtnReady : palette.rarity.common.dark;
    const g = new Graphics().roundRect(c.x, c.y + 3, c.width, c.height, 10).fill(palette.boardFallback)
      .roundRect(c.x, c.y, c.width, c.height, 10).fill({ color: palette.controlsBg, alpha: .96 })
      .stroke({ color: meltdownDanger ? palette.riftAlert : endVictory ? palette.riftCyan : palette.controlsBorder, width: 1.5 })
      .roundRect(c.x + 3, c.y + 4, c.width - 6, 37, 8).fill(palette.boardFallback);
    g.poly([c.x + 9, c.y + 5, c.x + c.width - 9, c.y + 5, c.x + c.width - 4, c.y + 11,
      c.x + c.width - 4, c.y + 32, c.x + c.width - 10, c.y + 38, c.x + 9, c.y + 38, c.x + 4, c.y + 32, c.x + 4, c.y + 11])
      .fill(btnFill).stroke({ color: rim, width: 1.4 });
    g.poly([c.x + 6, c.y + 11, c.x + 11, c.y + 6, c.x + c.width - 10, c.y + 6, c.x + c.width - 5, c.y + 11,
      c.x + c.width - 5, c.y + 18, c.x + 6, c.y + 24]).fill({ color: rim, alpha: .12 });
    g.moveTo(c.x + 10, c.y + 36).lineTo(c.x + c.width - 10, c.y + 36).stroke({ color: palette.boardFallback, width: 2, alpha: .6 });
    g.moveTo(c.x + 12, c.y + 7).lineTo(c.x + c.width - 12, c.y + 7).stroke({ color: ready ? palette.controlsText : rim, alpha: .75, width: 1 });
    const text = label(endBtn.label, endBtn.tone !== 'normal' ? 12 : 13, meltdownDanger ? 0xffd2dc : endVictory ? 0xb5fff9 : ready ? palette.controlsText : 0x8296b5);
    text.anchor.set(.5); text.position.set(c.x + c.width / 2, c.y + 22);
    if (text.width > c.width - 16) text.scale.set((c.width - 16) / text.width);
    const tray = this.energyTray = computeEnergyTrayGeometry(c);
    const total = label(own.energy + '/' + own.maxEnergy, tray.number.size, palette.costRim);
    total.style.fontFamily = 'monospace';
    total.anchor.set(.5); total.position.set(tray.number.x, tray.number.y);
    if (own.hand.length >= MAX_HAND_SIZE - 1) {
      const full = own.hand.length >= MAX_HAND_SIZE;
      const warning = label(own.hand.length + '/' + MAX_HAND_SIZE + (full ? ' 已满' : ' 将满'), 11, full ? palette.riftAlert : palette.costRim);
      // 矮横屏的回合按钮上方是敌方意图，手牌提醒使用按钮下方的空隙。
      warning.anchor.set(.5);
      if (this.layout.compactLandscape) warning.position.set(c.x + c.width - 34, c.y + c.height + 11);
      else warning.position.set(c.x + c.width / 2, c.y - 9);
      this.controls.addChild(warning);
    }
    const r = tray.radius;
    const lockedCount = getLockedEnergyThisTurn(this.state, 'player');
    for (const [i, { x, y }] of tray.crystals.entries()) {
      const locked = i >= own.maxEnergy - lockedCount && i < own.maxEnergy;
      const active = i < own.energy, tint = locked ? palette.rarity.epic.light : active ? palette.costRim : palette.trackStroke;
      g.poly(polygon(x, y, r, 6)).fill(locked ? palette.rarity.epic.metal : active ? palette.costMid : palette.slotFill).stroke({ color: tint, width: 1.2 });
      g.poly([x, y - r + 1, x + r * .65, y - r * .3, x, y + 1, x - r * .65, y - r * .3]).fill({ color: active ? palette.costFacetLight : tint, alpha: .55 });
      g.poly([x, y + 1, x + r * .65, y - r * .3, x + r * .65, y + r * .36, x, y + r - 1]).fill({ color: palette.costFacetDark, alpha: .5 });
      if (locked) g.moveTo(x - 2, y - r + 2).lineTo(x + 2, y - 1).lineTo(x - 2, y + 2).lineTo(x + 1, y + r - 1).stroke({ color: palette.hpText, width: 1 });
    }
    this.controlsGlow = new Graphics().roundRect(c.x + 2, c.y + 3, c.width - 4, 37, 8).stroke({ color: palette.controlsBtnRim, width: 3 });
    this.controlsGlow.visible = ready && !snap.hasOtherAction;
    this.crystalPreview = new Graphics();
    this.controls.addChild(g, this.controlsGlow, text, total, this.crystalPreview);
    this.previewEnergy();
  }
  private previewEnergy(hit?: Hit) {
    const state = this.state, g = this.crystalPreview, tray = this.energyTray;
    if (!state || !g || g.destroyed || !tray) return;
    g.clear();
    const card = hit?.kind === 'hand' ? state.player.hand.find(c => c.uid === hit.uid) : undefined;
    this.previewCost = card && hit?.kind === 'hand' && hit.draggable ? getCardCost(state, 'player', card)
      : (hit?.kind === 'power' && hit.side === 'player' && this.playerPowerInfo().usable ? getHeroPowerCost(state, 'player') : 0);
    for (let i = Math.max(0, state.player.energy - this.previewCost); i < Math.min(10, state.player.energy); i++) {
      const { x, y } = tray.crystals[i];
      g.poly(polygon(x, y, tray.radius, 6)).fill(this.palette.costRim).stroke({ color: 0xffffff, width: 1.5 });
    }
    this.emitLoadPreview(hit);
  }
  private emitLoadPreview(hit?: Hit) {
    const state = this.state;
    if (!state || !hasSystemLoad(state) || !state.load || state.phase !== 'playing' || state.activeSide !== 'player') {
      this.callbacks.onLoadPreview?.(null);
      return;
    }
    if (hit?.kind === 'power' && hit.side === 'player' && this.playerPowerInfo().usable) {
      this.callbacks.onLoadPreview?.(previewHandOrPowerLoad(state, this.legal, { kind: 'power' }));
      return;
    }
    if (hit?.kind === 'hand' && hit.draggable) {
      this.callbacks.onLoadPreview?.(previewHandOrPowerLoad(state, this.legal, { kind: 'hand', cardUid: hit.uid }));
      return;
    }
    this.callbacks.onLoadPreview?.(null);
  }
  private pointerPoint(event: MouseEvent): Point {
    const rect = this.app.canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * this.layout.width / Math.max(1, rect.width),
      y: (event.clientY - rect.top) * this.layout.height / Math.max(1, rect.height) };
  }
  private hit(point: Point): Hit | undefined {
    const l = this.layout;
    for (const pile of ['deck', 'discard'] as const) if (contains(pile === 'deck' ? l.drawPile : l.discardPile, point)) return { kind: 'pile', pile };
    if (contains(l.enemyIntent, point)) return { kind: 'intent' };
    if (contains(l.hud, point)) return;
    const gadget = this.gadgets?.hit(point); if (gadget !== undefined) return { kind: 'gadget', index: gadget };
    if (contains(l.controls, point)) return { kind: 'endTurn' };
    // 以实际变换反算局部坐标，重叠手牌优先命中视觉最上层。
    const ordered = this.hovered ? [...this.hands.filter(h => h.uid !== this.hovered), ...this.hands.filter(h => h.uid === this.hovered)] : this.hands;
    for (let i = ordered.length - 1; i >= 0; i--) {
      if (this.drawing.has(ordered[i].uid)) continue;
      const hand = ordered[i], s = hand.sprite, dx = point.x - s.x, dy = point.y - s.y;
      const x = (dx * Math.cos(s.rotation) + dy * Math.sin(s.rotation)) / s.scale.x;
      const y = (-dx * Math.sin(s.rotation) + dy * Math.cos(s.rotation)) / s.scale.y;
      if (Math.abs(x) <= l.handWidth / 2 && Math.abs(y) <= l.handHeight / 2) return { kind: 'hand', uid: hand.uid, defId: s.defId,
        draggable: this.legal.some(a => a.type === 'PLAY_CARD' && a.cardUid === hand.uid) };
    }
    for (const [uid, sprite] of this.units) {
      if (Math.abs(point.x - sprite.x) < l.unitWidth / 2 + 6 && Math.abs(point.y - sprite.y) < l.unitHeight / 2 + 6) {
        const side = this.state!.player.board.some(u => u.uid === uid) ? 'player' : 'enemy';
        return { kind: 'unit', uid, side, defId: sprite.defId, draggable: this.legal.some(a => a.type === 'ATTACK' && a.attackerUid === uid) };
      }
    }
    for (const side of ['enemy', 'player'] as const) {
      const p = side === 'enemy' ? l.enemyHero : l.playerHero;
      const power = side === 'player' ? l.heroPower : { x: p.x + l.heroRadius + 40, y: p.y };
      if (Math.hypot(point.x - power.x, point.y - power.y) <= 27) return { kind: 'power', side };
      if (Math.hypot(point.x - p.x, point.y - p.y) <= l.heroRadius + 9) return { kind: 'hero', side };
    }
  }
  private handHit(hand: HandView): Extract<Hit, { kind: 'hand' }> {
    return { kind: 'hand', uid: hand.uid, defId: hand.sprite.defId, draggable: this.legal.some(a => a.type === 'PLAY_CARD' && a.cardUid === hand.uid) };
  }
  private hitHandAt(point: Point): Extract<Hit, { kind: 'hand' }> | undefined {
    const l = this.layout;
    if (!this.hands.length || !contains(l.handZone, point)) return;
    const first = this.hands[0], last = this.hands[this.hands.length - 1];
    if (point.x < first.home.x - l.handWidth / 2 || point.x > last.home.x + l.handWidth / 2) return;
    const nearest = this.hands.reduce((a, b) => Math.abs(a.home.x - point.x) <= Math.abs(b.home.x - point.x) ? a : b);
    if (!this.drawing.has(nearest.uid)) return this.handHit(nearest);
  }
  /** 扇形展开后左边界由八角水晶决定，右边界由倾斜的卡框决定。邻牌让位也遵守这两个边界。 */
  private clampHandX(x: number, rotation: number): number {
    const { handZone, handWidth, handHeight } = this.layout;
    const dx = (handWidth / 2 - 4) * Math.cos(rotation) - (handHeight / 2 - 7) * Math.sin(rotation);
    const right = handWidth / 2 + handHeight / 2 * Math.abs(Math.sin(rotation)) + 4;
    return Math.max(handZone.x + dx + 18, Math.min(x, handZone.x + handZone.width - right));
  }
  private hover(hit?: Hit, mode: PreviewMode = {}): void {
    if (this.dragged || this.activePreview?.pinned && !hit && !mode.pinned) return;
    this.app.canvas.style.cursor = hit && (hit.kind === 'hand' || hit.kind === 'unit') && hit.draggable ? 'grab' : hit?.kind === 'gadget' || hit?.kind === 'endTurn' || hit?.kind === 'power' || hit?.kind === 'hero' || hit?.kind === 'intent' || hit?.kind === 'pile' ? 'pointer' : 'default';
    const uid = hit?.kind === 'hand' ? hit.uid : undefined;
    if (uid !== this.hovered) {
      this.hovered = uid;
      this.hoverStarted = this.clock;
      const index = this.hands.findIndex(h => h.uid === uid);
      for (const [i, h] of this.hands.entries()) {
        const active = i === index, distance = i - index;
        h.sprite.setHovered(active);
        const shift = index < 0 || active ? 0 : Math.sign(distance) * (Math.abs(distance) === 1 ? 22 : 10);
        h.targetX = this.clampHandX(h.home.x + shift, h.rotation);
        h.targetY = h.home.y - (active ? this.layout.compactLandscape ? 24 : 34 : 0); h.targetRot = active ? 0 : h.rotation; h.targetScale = active ? this.layout.compactLandscape ? 1.1 : 1.18 : 1;
        if (active) {
          const edge = (this.layout.handWidth / 2 + 10) * 1.18 + 8;
          h.targetX = Math.max(this.layout.handZone.x + edge, Math.min(this.layout.handZone.x + this.layout.handZone.width - edge, h.targetX));
        }
        this.cardsLayer.addChild(h.sprite);
      }
      const active = this.hands[index];
      if (active) { this.cardsLayer.setChildIndex(active.sprite, this.cardsLayer.children.length - 1); this.sound.play('cardScrub', { pitchIndex: index }); if (mode.scrubbing) this.sound.haptic('light'); }
    }
    this.gadgets?.hover(hit?.kind === 'gadget' ? hit.index : undefined);
    const isBossSkillHit = hit?.kind === 'intent' || hit?.kind === 'power' && hit.side === 'enemy' || (!!mode.pinned && hit?.kind === 'hero' && hit.side === 'enemy');
    const isPlayerSkillHit = hit?.kind === 'power' && hit.side === 'player' || (!!mode.pinned && hit?.kind === 'hero' && hit.side === 'player');
    const previewKey = hit?.kind === 'hand' || hit?.kind === 'unit'
      ? `${hit.kind}:${hit.uid}:${!!mode.pinned}:${!!mode.scrubbing}:${!!this.armed}:${this.state?.player.energy ?? 0}`
      : isBossSkillHit ? `boss_skill:${hit.kind}:${!!mode.pinned}`
        : isPlayerSkillHit ? `player_skill:${hit.kind}:${!!mode.pinned}:${this.state?.player.energy ?? 0}:${!!this.state?.player.heroPowerUsedThisTurn}:${this.state?.activeSide ?? 'player'}` : undefined;
    if (this.previewKey === previewKey) return;
    this.previewKey = previewKey;
    this.previewEnergy(hit);
    const tk = hitTargetKey(hit);
    if (isBossSkillHit) {
      const bounds = this.app.canvas.getBoundingClientRect();
      const l = this.layout;
      const anchor = hit.kind === 'intent'
        ? { x: l.enemyIntent.x + l.enemyIntent.width / 2, y: l.enemyIntent.y + l.enemyIntent.height / 2, w: l.enemyIntent.width }
        : hit.kind === 'hero'
          ? { x: l.enemyHero.x, y: l.enemyHero.y, w: l.heroRadius * 2 }
          : { x: l.enemyHero.x + l.heroRadius + 40, y: l.enemyHero.y, w: 54 };
      if (mode.pinned && hit.kind === 'hero') this.sound.haptic('light');
      this.publishPreview({
        ...mode, kind: 'boss_skill', source: hit.kind === 'intent' ? 'intent' : hit.kind === 'hero' ? 'hero' : 'power',
        encounterId: this.encounterId, cooldownLeft: this.state?.enemy.heroPowerCooldownLeft ?? 0,
        phaseTwo: !!this.state?.enemyPhaseTwoTriggered,
        unitWidth: anchor.w * l.scale, safeTop: this.safeInsets.top, safeBottom: this.safeInsets.bottom,
        x: bounds.left + anchor.x * l.scale, y: bounds.top + anchor.y * l.scale,
      }, tk);
      return;
    }
    if (isPlayerSkillHit && this.state) {
      const bounds = this.app.canvas.getBoundingClientRect();
      const l = this.layout;
      const { cost, usable, reason, prompt } = this.playerPowerInfo();
      if (mode.pinned && hit.kind === 'power' && prompt) this.sound.playSystemPrompt(prompt);
      const anchor = hit.kind === 'hero'
        ? { x: l.playerHero.x, y: l.playerHero.y, w: l.heroRadius * 2 }
        : { x: l.heroPower.x, y: l.heroPower.y, w: 54 };
      if (mode.pinned) this.sound.haptic('light');
      this.publishPreview({
        ...mode, kind: 'player_skill', source: hit.kind === 'hero' ? 'hero' : 'power',
        classId: this.state.playerClassId ?? 'concurrency', cost, usable, reason,
        unitWidth: anchor.w * l.scale, safeTop: this.safeInsets.top, safeBottom: this.safeInsets.bottom,
        x: bounds.left + anchor.x * l.scale, y: bounds.top + anchor.y * l.scale,
      }, tk);
      return;
    }
    if (hit?.kind !== 'hand' && hit?.kind !== 'unit') { this.publishPreview(null); return; }
    const unit = hit.kind === 'unit' ? this.state?.[hit.side].board.find(u => u.uid === hit.uid) : undefined;
    const card = hit.kind === 'hand' ? this.state?.player.hand.find(c => c.uid === hit.uid) : undefined;
    const hand = this.hands.find(h => h.uid === hit.uid);
    const pos = hit.kind === 'hand' && hand ? { x: hand.targetX, y: hand.targetY - this.layout.handHeight * hand.targetScale / 2 } : this.units.get(hit.uid)?.position;
    const bounds = this.app.canvas.getBoundingClientRect();
    if (pos) {
      if (mode.pinned && hit.kind === 'unit' && !this.armed) this.sound.haptic('light');
      const rv = getRulesVersion(this.state);
      const labMod = card?.labMod ?? unit?.labMod;
      const overdraftAmount = card && this.state ? getCardOverdraftAmount(this.state, 'player', card) : 0;
      const def = getEffectiveCardDef(hit.defId, !!(card?.upgraded ?? unit?.upgraded), rv, labMod);
      const playableHand = hit.kind === 'hand' && this.legal.some(a => a.type === 'PLAY_CARD' && a.cardUid === hit.uid);
      const canTargetCast = playableHand && def.targetSpec !== 'none' && !!this.state
        && getValidTargets(this.state, { type: 'PLAY_CARD', cardUid: hit.uid }).length > 0 && !this.armed;
      // 未指向前明确标明模拟对象，避免将命中首领的结果套用到其他单位上。
      const candidate = hit.draggable && this.state && !this.state.enemyPhaseTwoTriggered && ENCOUNTERS_BY_ID[this.encounterId]?.hasPhaseTwo
        ? this.legal.find(a => (hit.kind === 'hand' && a.type === 'PLAY_CARD' && a.cardUid === hit.uid ||
            hit.kind === 'unit' && a.type === 'ATTACK' && a.attackerUid === hit.uid) &&
            (!a.target || a.target.kind === 'hero' && a.target.side === 'enemy')) : undefined;
      const outcome = candidate && this.forecast(candidate);
      const phaseHint = outcome?.defeat && candidate && !('target' in candidate && candidate.target)
        ? '打出该牌将导致我方败北' : outcome?.phase && candidate
        ? ('target' in candidate && candidate.target ? '命中首领' : '打出该牌') + '将转阶段 · ' + outcome.phase : undefined;
      this.publishPreview({ ...mode, kind: 'card', phaseHint, source: hit.kind, aiming: !!this.armed, unitWidth: this.layout.unitWidth * this.layout.scale,
        ...(hit.kind === 'hand' ? { cardUid: hit.uid, canTargetCast } : {}),
        ...(labMod ? { labMod } : {}),
        ...(overdraftAmount > 0 ? { overdraftAmount } : {}),
        safeTop: this.safeInsets.top, safeBottom: this.safeInsets.bottom, defId: hit.defId, upgraded: !!(card?.upgraded ?? unit?.upgraded),
        cost: card && this.state ? getCardCost(this.state, 'player', card) : getEffectiveCardDef(hit.defId, unit?.upgraded, rv, labMod).cost,
        ...(unit ? { unit: structuredClone(unit) } : {}), x: bounds.left + pos.x * this.layout.scale, y: bounds.top + pos.y * this.layout.scale }, tk);
    }
  }
  private preview(hit: Hit): ActionPreview | undefined {
    if (hit.kind === 'hand') return { type: 'PLAY_CARD', cardUid: hit.uid };
    if (hit.kind === 'unit') return { type: 'ATTACK', attackerUid: hit.uid };
  }
  private beginDrag(hit: Hit, mode: 'drag' | 'pick' = 'drag'): void {
    this.cancelBanter();
    this.callbacks.onAimStart?.();
    if (mode === 'drag') { this.publishPreview(null); this.previewKey = undefined; }
    this.dragSample = undefined; this.armed = undefined;
    this.lockedTarget = undefined; this.dragged = hit; const preview = this.preview(hit);
    this.validTargets = preview && this.state ? getValidTargets(this.state, preview) : [];
    this.lastLock = undefined;
    this.previewEnergy(hit);
    const draggedHand = hit.kind === 'hand' ? this.hands.find(h => h.uid === hit.uid) : undefined;
    if (draggedHand) this.cardsLayer.setChildIndex(draggedHand.sprite, this.cardsLayer.children.length - 1);
    this.app.canvas.style.cursor = 'grabbing';
  }
  private moveDrag(hit: Hit, point: Point, preservePreview = false): void {
    if (!preservePreview && this.activePreview && !this.armed) { this.publishPreview(null); this.previewKey = undefined; }
    const now = performance.now(), palette = this.palette;
    const vx = this.dragSample ? (point.x - this.dragSample.x) / Math.max(1, now - this.dragSample.time) : 0;
    this.dragSample = { x: point.x, time: now }; this.dragPoint = point;
    if (now - this.lastTrail >= 35) { this.effects?.particles.emit(point, palette.moteCyan, 2, 'rise'); this.lastTrail = now; }
    const active = !!this.armed || hit.kind === 'unit' || (this.validTargets.length > 0 ? !isHandCancelPoint(this.layout, point) : point.y < this.layout.playThreshold);
    this.setTargets(active ? this.validTargets : []);
    const hand = hit.kind === 'hand' ? this.hands.find(h => h.uid === hit.uid) : undefined;
    if (hand) {
      const docked = active && this.validTargets.length > 0 ? dockedHandPosition(hand.home) : undefined;
      if (docked) hand.sprite.position.set(docked.x, docked.y);
      else hand.sprite.position.set(Math.max(this.layout.handWidth / 2, Math.min(this.layout.width - this.layout.handWidth / 2, point.x)), point.y);
      hand.targetScale = docked ? 1 : active ? .9 : 1.15; hand.targetRot = docked ? 0 : dragTilt(vx);
    }
    const parting = active && hit.kind === 'hand' && CARDS_BY_ID[hit.defId].type === 'unit' && !this.validTargets.length && !!this.state && this.state.player.board.length < this.layout.playerSlots.length;
    this.applyPlayerParting(parting ? this.insertion(point).position : undefined);
    this.hint.visible = active;
    this.hint.text = this.validTargets.length
      ? this.armed ? SYSTEM_PROMPTS.pick_target : SYSTEM_PROMPTS.drag_target
      : this.armed ? '点击战场打出' : '释放召唤';
    if (!this.armed && hit.kind === 'hand' && CARDS_BY_ID[hit.defId].type === 'spell' && !this.validTargets.length) this.hint.text = '释放施放';
    // 紧凑横屏的手牌区紧贴前排，文字须避开友方节点底部的攻防数值。
    const l = this.layout;
    const hintY = l.compactLandscape ? l.playerSlots[0].y + l.unitHeight / 2 + 14 : l.handZone.y - 28;
    this.hint.position.set(l.center.x, hintY);
    this.drawAim();
  }
  private applyPlayerParting(insertIndex?: number): void {
    if (!this.state) return;
    const board = this.state.player.board, slots = this.layout.playerSlots;
    const targets = insertIndex !== undefined && board.length < slots.length
      ? partedUnitPositions(slots, board.length, insertIndex).unitPositions
      : centeredUnitPositions(slots, board.length);
    board.forEach((unit, i) => {
      const pos = targets[i];
      if (pos) this.unitTargets.set(unit.uid, pos);
    });
  }
  private setTargets(targets: Target[]): void {
    const keys = new Set(targets.map(targetKey));
    for (const [uid, sprite] of this.units) sprite.setTarget(keys.has(uid));
    for (const [side, hero] of this.heroes) hero.targetRing.visible = keys.has(`hero:${side}`);
  }
  private insertion(point: Point) {
    const board = this.state!.player.board, slots = this.layout.playerSlots;
    // 以未让位的居中基线计算插入序号，避免随从滑开时产生来回抖动。
    const basePoints = centeredUnitPositions(slots, board.length);
    const position = basePoints.filter(p => p.x < point.x).length;
    if (board.length < slots.length) {
      const { insertPoint } = partedUnitPositions(slots, board.length, position);
      return { position, x: insertPoint.x, y: insertPoint.y };
    }
    return insertionSlot(basePoints, point.x, { x: this.layout.center.x, y: slots[0].y }, this.layout.unitWidth + 16);
  }
  private targetAt(point: Point): Target | undefined {
    return this.validTargets.find(candidate => {
      const p = this.targetPoint(candidate), hero = candidate.kind === 'hero';
      return p && (hero ? Math.hypot(point.x - p.x, point.y - p.y) <= this.layout.heroRadius + 14
        : Math.abs(point.x - p.x) <= this.layout.unitWidth * .65 && Math.abs(point.y - p.y) <= this.layout.unitHeight * .65);
    });
  }
  private markThreshold(g: Graphics, alpha: number) {
    const { enemyHero, heroRadius } = this.layout;
    if (this.state) {
      const threshold = this.state.enemyPhaseTwoHpThreshold ?? ENCOUNTERS_BY_ID[this.encounterId]?.phaseTwoHpThreshold ?? 0;
      const x = enemyHero.x + 68 * (threshold / this.state.enemy.maxHp - .5);
      g.roundRect(x-3, enemyHero.y + heroRadius + 24, 6, 14, 2).fill({color: this.palette.riftAlert, alpha});
    }
    g.circle(enemyHero.x, enemyHero.y, heroRadius + 4).stroke({ color: this.palette.riftAlert, width: 3, alpha });
  }
  private forecast(action: PlayerAction) {
    const key = JSON.stringify(action);
    if (this.combatPreviewKey === key) return this.planned;
    if (!this.state || !this.legal.some(a => sameAction(action, a))) return;
    this.combatPreviewKey = key;
    const preview = this.planned = battlePreview(this.state, action);
    if (preview.loadPreview !== undefined) {
      this.callbacks.onLoadPreview?.(preview.loadPreview);
    }
    this.aimBadgeText.text = preview.text || '效果生效';
    this.aimBadgeText.scale.set(1);
    this.aimBadgeText.scale.set(Math.min(1, (this.layout.width - 44) / Math.max(1, this.aimBadgeText.width)));
    const w = Math.max(46, this.aimBadgeText.width + 20), palette = this.palette;
    const danger = preview.defeat || preview.targetKilled || preview.attackerKilled || preview.phase;
    const rim = danger ? palette.riftAlert : palette.riftCyan;
    this.aimBadgeBack.clear().roundRect(-w / 2, -14, w, 28, 7).fill(danger ? palette.rarity.hostile.dark : palette.costOuter)
      .stroke({ color: rim, width: 5, alpha: .22 }).roundRect(-w / 2, -14, w, 28, 7).stroke({ color: rim, width: 1.5 });
    return preview;
  }
  private drawAim(): void {
    this.aimBadge.visible = false;
    const g = this.aim.clear(), hit = this.dragged, pointer = this.dragPoint, palette = this.palette;
    if (!hit || !pointer) return;
    if (!this.armed && hit.kind === 'hand' && isHandCancelPoint(this.layout, pointer)) { this.lockedTarget = undefined; return; }
    const pulse = .65 + Math.sin(this.clock * .008) * .25;
    if (!this.validTargets.length) {
      if (hit.kind !== 'hand' || pointer.y >= this.layout.playThreshold) return;
      const preview = this.forecast({ type: 'PLAY_CARD', cardUid: hit.uid,
        position: CARDS_BY_ID[hit.defId].type === 'unit' ? this.insertion(pointer).position : undefined });
      if (preview?.phase || preview?.defeat) {
        if (preview.phase) this.markThreshold(g, pulse);
        this.aimBadge.position.set(this.layout.width / 2, this.layout.center.y);
        this.aimBadge.visible = true;
      }
      if (CARDS_BY_ID[hit.defId].type === 'unit') {
        const slot = this.insertion(pointer), y = slot.y + this.layout.unitHeight * .45;
        const uw = this.layout.unitWidth, uh = this.layout.unitHeight;
        const sx = slot.x - uw / 2, sy = slot.y - uh / 2, arm = Math.max(9, uw * .18);
        // 赛博全息插队高亮框 + 四角锁定括号 + 落位能量光柱
        g.roundRect(sx, sy, uw, uh, 6).fill({ color: palette.riftCyan, alpha: .09 * pulse })
          .stroke({ color: palette.riftCyan, width: 1.2, alpha: .42 * pulse });
        g.moveTo(sx, sy + arm).lineTo(sx, sy).lineTo(sx + arm, sy)
          .moveTo(sx + uw - arm, sy).lineTo(sx + uw, sy).lineTo(sx + uw, sy + arm)
          .moveTo(sx + uw, sy + uh - arm).lineTo(sx + uw, sy + uh).lineTo(sx + uw - arm, sy + uh)
          .moveTo(sx + arm, sy + uh).lineTo(sx, sy + uh).lineTo(sx, sy + uh - arm)
          .stroke({ color: palette.costRim, width: 2, alpha: .95 * pulse });
        for (const [w, alpha] of [[28, .06], [12, .18], [3, .9]])
          g.rect(slot.x - w / 2, y - 160, w, 160).fill({ color: palette.riftCyan, alpha: alpha * pulse });
        for (const r of [24, 36]) g.ellipse(slot.x, y, r, r * .35).stroke({ color: palette.costRim, width: 2, alpha: pulse });
        for (let i = 0; i < 8; i++) {
          const t = i * Math.PI / 4 + this.clock * .0005;
          g.circle(slot.x + Math.cos(t) * 32, y + Math.sin(t) * 10, 1.8).fill(palette.moteIce);
        }
      } else {
        const { x, y } = this.layout.center, r = this.layout.handZone.width * .31;
        for (const ratio of [1, .82]) g.ellipse(x, y, r * ratio, r * .48 * ratio).stroke({ color: palette.riftViolet, width: 3, alpha: pulse });
        for (let i = 0; i < 8; i++) {
          const t = i * Math.PI / 4 + this.clock * .001;
          g.poly(polygon(x + Math.cos(t) * r, y + Math.sin(t) * r * .48, 5, 4)).fill({ color: palette.costRim, alpha: pulse });
        }
      }
      return;
    }
    const target = this.targetAt(pointer), key = target && targetKey(target);
    if (key !== this.lockedTarget) { this.lockedTarget = key; this.lockStarted = this.clock; }
    if (!key && this.clock - this.lockStarted > 140) this.lastLock = undefined;
    if (key && key !== this.lastLock && this.clock - this.lockStarted >= 36 && this.clock - this.lastLockAt > 90) {
      this.lastLock = key; this.lastLockAt = this.clock;
      this.sound.play('targetLock'); this.sound.haptic('light');
    }
    this.heroes.get('enemy')?.setAimStare(key === 'hero:enemy', pointer.x - this.layout.enemyHero.x);
    const end = target ? this.targetPoint(target)! : pointer;
    const hand = hit.kind === 'hand' ? this.hands.find(h => h.uid === hit.uid) : undefined;
    const start = hit.kind === 'unit' ? this.units.get(hit.uid)?.position : hand ? { x: hand.sprite.x, y: hand.sprite.y - this.layout.handHeight * hand.sprite.scale.y / 2 } : undefined;
    if (!start) return;
    const friendly = target?.kind === 'hero' ? target.side === 'player' : target?.kind === 'unit' && this.state?.player.board.some(u => u.uid === target.uid);
    drawTargetAim(g, start, end, this.clock, !!target, !!friendly);
    if ((hit.kind === 'unit' || hit.kind === 'hand') && target && this.state) {
      const action: PlayerAction = hit.kind === 'unit' ? { type: 'ATTACK', attackerUid: hit.uid, target }
        : { type: 'PLAY_CARD', cardUid: hit.uid, target, position: CARDS_BY_ID[hit.defId].type === 'unit' ? this.insertion(pointer).position : undefined };
      const preview = this.forecast(action);
      if (!preview) return;
      if (preview.attackerKilled) g.circle(start.x, start.y, this.layout.unitWidth * .6).stroke({ color: palette.riftAlert, width: 3, alpha: pulse });
      if (preview.phase) this.markThreshold(g, pulse);
      const half = this.aimBadgeText.width / 2 + 14;
      this.aimBadge.position.set(Math.max(half, Math.min(this.layout.width - half, end.x)), Math.max(this.layout.hud.height + 18, end.y - (target.kind === 'hero' ? this.layout.heroRadius : this.layout.unitHeight / 2) - 25));
      this.aimBadge.visible = true;
    }
  }

  private finishDrag(hit: Hit, point: Point): PlayerAction | undefined {
    if (!this.state || contains(this.layout.hud, point) || contains(this.layout.controls, point) || point.x < 0 || point.x > this.layout.width) return;
    if (hit.kind === 'hand' && isHandCancelPoint(this.layout, point)) return;
    if (this.state && rejectionReason(this.state, hit)) { this.reject(hit); return; }
    // 拖动中的手牌覆盖目标时，目标查询只读取棋盘实体。
    const target = this.targetAt(point);
    if (hit.kind === 'unit') {
      if (!target) { this.rejectInvalidTarget(hit, point); return; }
      return { type: 'ATTACK', attackerUid: hit.uid, target };
    }
    if (hit.kind !== 'hand') return;
    const cardDef = CARDS_BY_ID[hit.defId];
    if (cardDef.targetSpec !== 'none' && !(cardDef.targetOptionalWhenEmpty && !this.validTargets.length)) {
      if (!target) { this.rejectInvalidTarget(hit, point); return; }
      const position = cardDef.type === 'unit' ? this.insertion(point).position : undefined;
      if (position !== undefined && this.state.player.board.length < this.layout.playerSlots.length) {
        this.committedParting = { count: this.state.player.board.length, position };
        this.applyPlayerParting(position);
      }
      return { type: 'PLAY_CARD', cardUid: hit.uid, target, ...(position !== undefined ? { position } : {}) };
    }
    if (point.y >= this.layout.playThreshold) return;
    const def = CARDS_BY_ID[hit.defId];
    const position = def.type === 'unit' ? this.insertion(point).position : undefined;
    if (position !== undefined && this.state.player.board.length < this.layout.playerSlots.length) {
      this.committedParting = { count: this.state.player.board.length, position };
      this.applyPlayerParting(position);
    }
    return { type: 'PLAY_CARD', cardUid: hit.uid, ...(position !== undefined ? { position } : {}) };
  }
  private hitCharacter(point: Point): Target | undefined {
    for (const [uid, sprite] of this.units) if (Math.abs(point.x - sprite.x) <= this.layout.unitWidth * .65 && Math.abs(point.y - sprite.y) <= this.layout.unitHeight * .65) return { kind: 'unit', uid };
    for (const side of ['player', 'enemy'] as const) {
      const pos = side === 'player' ? this.layout.playerHero : this.layout.enemyHero;
      if (Math.hypot(point.x - pos.x, point.y - pos.y) <= this.layout.heroRadius + 14) return { kind: 'hero', side };
    }
  }
  /** 点选和拖放共用判断，空白处或攻击者自身表示取消。 */
  private rejectInvalidTarget(hit: Hit, point: Point): void {
    const raw = this.hitCharacter(point);
    if (raw && !(hit.kind === 'unit' && raw.kind === 'unit' && hit.uid === raw.uid)) this.reject(hit, raw);
  }
  private reportRejection(reason: SystemPrompt): void {
    this.callbacks.onRejectHint?.(reason);
    if (reason !== SYSTEM_PROMPTS.need_target) this.sound.playSystemPrompt(reason);
  }
  private reject(hit: Hit, target?: Target): void {
    if (!this.state || hit.kind === 'unit' && hit.side === 'enemy') return;
    this.reportRejection(rejectionReason(this.state, hit, target) ?? SYSTEM_PROMPTS.need_target);
    const sprite = hit.kind === 'hand' ? this.hands.find(h => h.uid === hit.uid)?.sprite : hit.kind === 'unit' ? this.units.get(hit.uid) : undefined;
    this.effects?.reject(sprite?.body);
  }
  private armHit(hit: Extract<Hit, { kind: 'hand' | 'unit' }>, point?: Point): void {
    this.beginDrag(hit, 'pick'); this.armed = hit; this.sound.play('cardPick'); this.sound.haptic('light'); this.setTargets(this.validTargets);
    if (point) this.moveDrag(hit, point, true);
    // 点选瞄准原地更新轻预览，不清空卸载浮层；保持「查看原理」按钮可直接点击。
    this.dragged = undefined; this.pinPreview(hit); this.dragged = hit;
  }
  private cancelDrag(preserveParting = false): void {
    this.previewEnergy();
    this.publishPreview(null); this.previewKey = undefined; this.dragSample = undefined;
    this.armed = undefined; this.combatPreviewKey = undefined; this.aimBadge.visible = false;
    this.lockedTarget = undefined; this.dragged = undefined; this.dragPoint = undefined; this.validTargets = []; this.aim.clear(); this.hint.visible = false; this.setTargets([]);
    this.heroes.get('enemy')?.setAimStare(false);
    if (!preserveParting && !this.committedParting) this.applyPlayerParting(undefined);
    for (const h of this.hands) {
      h.sprite.setHovered(false); h.targetX = h.home.x; h.targetY = h.home.y; h.targetRot = h.rotation; h.targetScale = 1;
      this.cardsLayer.addChild(h.sprite);
    }
    this.hovered = undefined;
  }
  private click(hit?: Hit, point?: Point, mode = { mouse: true, pinned: false }): void {
    if (this.armed) {
      const armed = this.armed;
      const self = hit && (hit.kind === 'hand' || hit.kind === 'unit') && (armed.kind === 'hand' || armed.kind === 'unit') && hit.uid === armed.uid;
      const validTarget = point ? this.targetAt(point) : undefined;
      const hasTarget = !this.validTargets.length || !!validTarget;
      if (!self && point && !hasTarget) this.rejectInvalidTarget(armed, point);
      const action = !self && point && hasTarget ? this.finishDrag(armed, point) : undefined;
      this.cancelDrag(); if (action) this.emitAction(action); return;
    }
    if (!hit) { this.cancelDrag(); this.hover(); return; }
    if (hit.kind === 'pile') { this.callbacks.onOpenPile?.(hit.pile); return; }
    if (hit.kind === 'intent' || hit.kind === 'power' && hit.side === 'enemy') {
      this.pinPreview(hit); return;
    }
    if (hit.kind === 'gadget') { this.gadgets?.activate(hit.index); return; }
    if (hit.kind === 'hero') {
      // 短点角色头像仅在牌桌触发微动作、气泡台词与音效，长按才查看档案。
      this.clearPinnedPreview(); this.hover();
      this.sound.haptic('light');
      this.cancelBanter(); this.tapHero(hit.side); return;
    }
    if (hit.kind === 'unit' && hit.side === 'enemy') {
      this.pinPreview(hit); return;
    }
    if (hit.kind === 'hand') {
      // 触摸端轻点任意手牌统一仅钉住预览，不误触发「算力不足」红框；PC 鼠标左键沿用点击拿起。
      if (!mode.mouse) { this.pinPreview(hit); return; }
      if (!hit.draggable) { this.reject(hit); this.pinPreview(hit); return; }
      this.armHit(hit, point); return;
    }
    if (hit.kind === 'unit') {
      if (!hit.draggable) { this.reject(hit); this.pinPreview(hit); return; }
      this.armHit(hit, point); return;
    }
    if (hit.kind === 'power' && hit.side === 'player') {
      const info = this.playerPowerInfo();
      if (info.usable) {
        // 己方技能球短点直接施放；查看详情统一走 PC 悬停 / 右键或移动端长按 300ms。
        this.clearPinnedPreview();
        this.hover();
        this.emitAction({ type: 'USE_HERO_POWER' });
      } else {
        // 不可用时提示原因并展开技能详情卡（语音播报由 pinPreview 内部统一触发一次）。
        this.sound.play('reject');
        if (info.prompt) this.callbacks.onRejectHint?.(info.prompt);
        this.pinPreview(hit);
      }
      return;
    }
    if (hit.kind === 'endTurn') this.emitAction({ type: 'END_TURN' });
  }
  private emitAction(action: PlayerAction): void {
    if (this.disposed || this.contextLost || this.pending || !this.state || this.state.activeSide !== 'player') return;
    if (!getLegalActions(this.state).some(legal => sameAction(action, legal))) {
      this.committedParting = undefined; this.applyPlayerParting(undefined);
      this.sound.play('reject'); this.reportRejection(SYSTEM_PROMPTS.invalid_action); return;
    }
    this.cancelBanter();
    const preserveParting = action.type === 'PLAY_CARD' && action.position !== undefined;
    this.pendingUnitInsert = preserveParting ? { side: 'player', position: action.position! } : undefined;
    if (!preserveParting) this.committedParting = undefined;
    this.cancelDrag(preserveParting);
    if (action.type === 'END_TURN') {
      this.tactic('end_turn');
      this.sound.play('endTurn');
      this.effects?.press(this.controls);
    } else this.sound.play('uiClick'); this.sound.haptic('light');
    if (action.type === 'USE_HERO_POWER' && this.callbacks.onUseHeroPower) this.callbacks.onUseHeroPower();
    else this.callbacks.onAction?.(action);
  }
  private targetPoint(target: Target): Point | undefined {
    return target.kind === 'hero' ? target.side === 'player' ? this.layout.playerHero : this.layout.enemyHero : this.units.get(target.uid)?.position;
  }
  private targetView(target: Target): CardSprite | HeroView | undefined { return target.kind === 'hero' ? this.heroes.get(target.side) : this.units.get(target.uid); }
  private resetUnitIdle(): void {
    if (this.idleUnit && !this.idleUnit.destroyed) this.idleUnit.body.scale.set(1);
    this.idleUnit = undefined;
  }
  private canIdle(sprite: CardSprite): boolean {
    const unit = sprite.options.unit!;
    return unit.health > 0 && !unit.frozenTurns && sprite.flashLayer.alpha === 0 &&
      !(this.dragged?.kind === 'unit' && this.dragged.uid === unit.uid);
  }
  private get shiftingPhase() {
    return this.recoveryState?.enemyPhaseTwoTriggered && !this.state?.enemyPhaseTwoTriggered;
  }
  private heroSkillQuote(text: string) {
    this.sound.playVoiceText(this.state?.playerClassId ?? 'concurrency', text, 'event', duration => {
      if (!this.disposed) this.effects?.showBossSpeech(text, this.layout.playerHero, this.layout.width, readableMessageMs(text, duration), true, this.layout);
    });
  }
  /** 台词独立于卡牌待机动画，省电和减弱动态模式也能听到。 */
  private tickDialogue() {
    if (!this.state?.mulliganDone || this.pending || this.state.phase === 'ended') return;
    if (this.pendingReply && !this.sound.activeVoiceKind) {
      const reply = this.pendingReply;
      this.pendingReply = undefined;
      if (document.querySelector('[role=dialog]')) return;
      if (reply.kind === 'event') this.enemyQuote(reply.text, 'event');
      else this.heroSkillQuote(reply.text);
      this.nextBossQuipAt = this.clock + 18000;
      return;
    }
    if (this.clock < this.nextBossQuipAt) return;
    this.nextBossQuipAt = this.clock + 18000;
    if (this.state.activeSide !== 'player' || this.dragged || this.armed || this.activePreview ||
        this.sound.activeVoiceKind || document.querySelector('[role=dialog]')) return;
    const quips = this.theme?.encounters[this.encounterId]?.idleQuips;
    if (quips?.length) {
      const epoch = this.replyEpoch;
      const text = drawFromShuffleBag(this.enemyIdleBag, quips);
      this.sound.playVoiceText(this.encounterId, text, 'idle', duration => {
        this.showBossSpeech(text, readableMessageMs(text, duration));
        if (!duration || Math.random() >= .2) return;
        this.sound.onVoiceEnd(() => {
          if (epoch !== this.replyEpoch) return;
          this.replyTimer = setTimeout(() => {
            const role = this.state?.playerClassId ?? 'concurrency';
            const line = voiceLine(role, 'banter_reply');
            if (epoch !== this.replyEpoch || !line || this.pending || this.disposed || document.hidden || this.sound.activeVoiceKind || document.querySelector('[role=dialog]')) return;
            this.sound.playVoiceText(role, line.text, 'reaction', ms => this.effects?.showBossSpeech(line.text, this.layout.playerHero,
              this.layout.width, readableMessageMs(line.text, ms), true, this.layout));
          }, 500);
        });
      });
    }
  }
  /** 直接按双方牌槽顺序轮选。仅缩放牌面，攻击、入场和阵亡仍独占整张牌的变换。 */
  private tickUnitIdle(quality: 'high' | 'eco'): void {
    if (quality === 'eco' || !this.state || this.state.phase === 'ended' || this.pending) {
      this.resetUnitIdle();
      return;
    }
    if (this.clock >= this.nextIdleAt) {
      this.idleStartedAt = this.nextIdleAt;
      this.nextIdleAt = this.clock + 5200;
      const allies = this.state.player.board, enemies = this.state.enemy.board;
      const count = allies.length + enemies.length;
      for (let i = 0; i < count; i++) {
        const index = (this.idleCursor + i) % count;
        const unit = index < allies.length ? allies[index] : enemies[index - allies.length];
        const sprite = this.units.get(unit.uid);
        if (sprite && this.canIdle(sprite)) {
          this.idleUnit = sprite;
          this.idleCursor = index + 1;
          break;
        }
      }
    }
    if (!this.idleUnit) return;
    const t = (this.clock - this.idleStartedAt) / 620;
    if (t >= 1 || !this.canIdle(this.idleUnit)) this.resetUnitIdle();
    else this.idleUnit.body.scale.set(1 + .055 * Math.sin(Math.PI * t) ** 2);
  }
  private tick = (ticker: Ticker): void => {
    if (this.disposed) return;
    if (ticker.deltaMS > 0) { const sample = 1000 / ticker.deltaMS; this.fps = this.fps ? this.fps * .9 + sample * .1 : sample; }
    this.clock += Math.min(ticker.deltaMS, 50); this.scene?.tick(this.clock, this.state); this.gadgets?.tick(this.clock, ticker.deltaMS);
    const player = this.heroes.get('player'), power = player?.power;
    // 竖屏时台词借用头像姓名条的位置，防止短句遮住随从数值。
    if (player) player.nameplate.visible = !this.effects?.playerSpeechVisible;
    if (power && this.state && getHeroPowerCost(this.state,'player') === 0) {
      const pulse = this.visual.quality === 'high' && !this.reducedMotion?.matches && this.legal.some(a => a.type === 'USE_HERO_POWER');
      power.scale.set(pulse ? 1.045 + .045 * Math.sin(this.clock * .006) : 1);
    }
    if (this.crystalPreview && this.previewCost) this.crystalPreview.alpha = this.reducedMotion?.matches ? .8 : .65 + Math.sin(this.clock * .014) * .32;
    if (this.controlsGlow) this.controlsGlow.alpha = .65 + Math.sin(this.clock * .007) * .35; this.effects?.update(ticker.deltaMS);
    if (this.dragged) this.drawAim();
    if (this.effects?.isHitStopped) return;
    const quality = this.reducedMotion?.matches ? 'eco' : this.visual.quality;
    const dt = Math.min(ticker.deltaMS, 50);
    const unitGlide = 1 - Math.exp(-dt * .022);
    for (const [uid, sprite] of this.units) {
      if (uid !== this.attackingUid) {
        const target = this.unitTargets.get(uid);
        if (target) {
          const dx = target.x - sprite.x, dy = target.y - sprite.y;
          sprite.x = Math.abs(dx) < .25 ? target.x : sprite.x + dx * unitGlide;
          sprite.y = Math.abs(dy) < .25 ? target.y : sprite.y + dy * unitGlide;
        }
      }
      sprite.tick(this.clock, quality);
    }
    this.tickDialogue();
    this.tickUnitIdle(quality);
    const settle = 1 - Math.exp(-dt * .018), lift = 1 - Math.exp(-dt * .03);
    // 切牌瞬间给一次短促的上浮脉冲，指数阻尼吸收余量，连续滑切沿用当前姿态。
    const phase = (this.clock - this.hoverStarted) / 180;
    const bounce = quality === 'high' && phase < 1 ? Math.sin(phase * Math.PI) : 0;
    for (const h of this.hands) {
      if (this.drawing.has(h.uid)) { h.sprite.tick(this.clock); continue; }
      const dragging = this.dragged?.kind === 'hand' && this.dragged.uid === h.uid;
      const active = !dragging && h.uid === this.hovered;
      const k = active ? lift : settle;
      if (!dragging) {
        h.sprite.x += (h.targetX - h.sprite.x) * k;
        const offset = active ? bounce * (this.layout.compactLandscape ? 2 : 5) : 0;
        h.sprite.y += (h.targetY - offset - h.sprite.y) * k;
      }
      h.sprite.rotation += (h.targetRot - h.sprite.rotation) * k;
      h.sprite.scale.set(h.sprite.scale.x + (h.targetScale + (active ? bounce * .03 : 0) - h.sprite.scale.x) * k);
      h.sprite.tick(this.clock);
    }
    for (const hero of this.heroes.values()) hero.tick(this.clock, quality);
  };
  /** 可连续入队；从调用时起锁输入，每一批结束都以引擎最终快照校准。 */
  playEvents(events: readonly GameEvent[], finalState: BattleState): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.recoveryState = structuredClone(finalState);
    const revision = this.revision, snapshot = structuredClone(finalState), batch = structuredClone(events);
    this.pending++; this.drag?.setLocked(true);
    const job = this.tail.then(async () => {
      await this.ready;
      if (this.disposed || revision !== this.revision) return;
      if (!this.state || !this.theme) throw new Error('Call syncState before playEvents');
      try { await this.runEvents(batch, revision); }
      finally {
        this.committedParting = undefined; this.pendingUnitInsert = undefined;
        if (!this.disposed && revision === this.revision) { this.state = snapshot; this.renderState(); }
      }
    }).catch(error => { if (!this.disposed) this.report(error); throw error; }).finally(() => {
      this.pending--; if (!this.pending && !this.disposed) this.drag?.setLocked(this.contextLost || document.hidden);
    });
    this.tail = job.catch(() => {}); return job;
  }
  private tactic(cue: 'combo' | 'spell' | 'defense' | 'kill' | 'rally' | 'end_turn') {
    const now = performance.now();
    if (now - this.lastCommand < 8000 || cue === 'end_turn' && now - this.lastTurnCommand < 30000) return;
    this.sound.playCue(this.state?.playerClassId ?? 'concurrency', 'tac_' + cue, 'command', () => {
      this.lastCommand = performance.now();
      if (cue === 'end_turn') this.lastTurnCommand = this.lastCommand;
    });
  }
  private playCardVoice(id: string, side: Side) {
    const role = this.state?.playerClassId ?? 'concurrency';
    if (this.theme?.cards[id]?.rarity === 'legendary') {
      this.sound.play('fanfare');
      if (CARDS_BY_ID[id].type === 'spell') this.sound.playCue(role, id.replace(/^spell_/, 'leg_').replace(/_\d+$/, ''), 'legend');
      else this.sound.playCue('card', id, 'legend');
    } else if (voiceLine('card', id)) this.sound.playCue('card', id, 'card');
    else if (side === 'player') this.tactic(this.state?.player.cardsPlayedThisTurn ? 'combo' : 'spell');
  }
  private async runEvents(events: readonly GameEvent[], revision: number): Promise<void> {
    const fx = this.effects!;
    for (let i = 0; i < events.length && !this.disposed && revision === this.revision; i++) {
      const event = events[i];
      if (event.type === 'ATTACK_DECLARED') {
        const unit = this.state![event.attackerSide].board.find(u => u.uid === event.attackerUid);
        if (unit && voiceLine('card_atk', unit.defId) && performance.now() - (this.calledAttacks.get(unit.uid) ?? -Infinity) >= 2500) {
          this.sound.playCue('card_atk', unit.defId, 'attack', () => this.calledAttacks.set(unit.uid, performance.now()));
        }
        this.logEvent(event, this.resultText(events, i)); applyViewEvent(this.state!, event);
        const attacker = this.units.get(event.attackerUid), target = this.targetPoint(event.target);
        let end = i + 1;
        while (end < events.length && !sequenceStarts.has(events[end].type)) end++;
        const impacts = events.slice(i + 1, end);
        const damage = impacts.find(e => e.type === 'DAMAGE_DEALT');
        // 反击数字锚定在攻击者原槽位，命中特效仍跟随冲刺中的实体。
        const origin = attacker && { x: attacker.x, y: attacker.y };
        const impact = () => {
          for (const e of impacts) {
            const counter = e.type === 'DAMAGE_DEALT' && e.target.kind === 'unit' && e.target.uid === event.attackerUid;
            this.presentEvent(e, counter ? origin : undefined);
          }
        };
        if (attacker && target) {
          this.attackingUid = event.attackerUid;
          try { await fx.playAttackSequence({ attacker, target: { x: target.x, y: target.y }, damage: damage?.type === 'DAMAGE_DEALT' ? damage.amount : 3, onImpact: impact }); }
          finally { this.attackingUid = undefined; }
        }
        else { impact(); await fx.wait(150); }
        if (!this.disposed && revision === this.revision) {
          this.renderState(true);
          if (this.drawnCards.size) await this.animateDrawnCards();
        }
        i = end - 1;
      } else if (event.type === 'CARD_PLAYED') {
        if (event.side === 'enemy') {
          const played = this.state?.enemy.hand.find(c => c.uid === event.cardUid);
          this.callbacks.onReveal?.({ uid: event.cardUid, defId: event.defId, cost: event.costPaid, upgraded: played?.upgraded });
        }
        // 飞牌期间保留实体与独立数值层，落位后再由事件移除手牌。
        const hand = event.side === 'player' ? this.hands.find(h => h.uid === event.cardUid) : undefined;
        if (hand) {
          this.drawing.add(hand.uid);
          let dest = event.target ? this.targetPoint(event.target) ?? this.layout.center : this.layout.center;
          if (!event.target && CARDS_BY_ID[event.defId].type === 'unit') {
            const slots = event.side === 'player' ? this.layout.playerSlots : this.layout.enemySlots;
            const currentCount = this.state![event.side].board.length;
            const nextSummon = events.slice(i + 1).find((e): e is Extract<GameEvent, { type: 'UNIT_SUMMONED' }> => e.type === 'UNIT_SUMMONED' && e.side === event.side);
            const finalIdx = nextSummon ? this.recoveryState?.[event.side].board.findIndex(u => u.uid === nextSummon.unit.uid) ?? -1 : -1;
            const insertIdx = finalIdx >= 0 ? Math.min(finalIdx, currentCount) : this.pendingUnitInsert?.side === event.side ? Math.min(this.pendingUnitInsert.position, currentCount) : currentCount;
            if (currentCount < slots.length) dest = partedUnitPositions(slots, currentCount, insertIdx).insertPoint;
          }
          try { await fx.playCardArc(hand.sprite, { x: hand.sprite.x, y: hand.sprite.y }, dest); }
          finally { this.drawing.delete(hand.uid); }
        }
        if (this.disposed || revision !== this.revision) return;
        this.presentEvent(event, undefined, this.resultText(events, i)); this.renderState(true);
        if (this.committedParting && this.state && this.state.player.board.length === this.committedParting.count) {
          this.applyPlayerParting(this.committedParting.position);
        }
      } else if (event.type === 'SPELL_CAST') {
        const origin = event.side === 'player' ? this.layout.playerHero : this.layout.enemyHero;
        const enemySlots = event.side === 'player' ? this.layout.enemySlots : this.layout.playerSlots;
        const rarity = this.theme?.cards[event.defId]?.rarity;
        if (CARDS_BY_ID[event.defId].cost >= 4 && rarity !== 'legendary' && rarity !== 'epic') fx.spotlight(this.layout.width, this.layout.height);
        this.logEvent(event);
        let end = i + 1;
        while (end < events.length && !sequenceStarts.has(events[end].type)) end++;
        const strikes = new Map<string, Point>();
        for (const e of events.slice(i + 1, end)) {
          const target = e.type === 'DAMAGE_DEALT' ? e.target : e.type === 'SHIELD_BROKEN' || e.type === 'UNIT_FROZEN' ? { kind: 'unit' as const, uid: e.unitUid } : undefined;
          const point = target && this.targetPoint(target);
          if (target && point) strikes.set(targetKey(target), { x: point.x, y: point.y });
        }
        await fx.spell(event.defId, origin, event.target ? this.targetPoint(event.target) : undefined,
          { x: this.layout.center.x, y: enemySlots[0].y }, this.layout.handZone.width, [...strikes.values()],
          {
            supply: CARDS_BY_ID[event.defId].onPlayEffects?.some(e => e.type === 'draw') ? this.layout.drawPile : this.layout.controls,
            allyCenter: { x: this.layout.center.x, y: (event.side === 'player' ? this.layout.playerSlots : this.layout.enemySlots)[0].y },
            epic: rarity === 'epic',
          });
        if (this.disposed || revision !== this.revision) return;
        this.presentGroup(events.slice(i + 1, end)); await fx.wait(170);
        if (!this.disposed && revision === this.revision) this.renderState(true); i = end - 1;
      } else if (event.type === 'TURN_START') {
        fx.cardPitch = 0;
        this.presentEvent(event); this.renderState(true); this.sound.play('turnChange');
        if (event.side === 'player' && this.state!.player.board.length >= 3) this.tactic('rally');
        await fx.banner(event.side === 'player' ? '你的回合' : '敌方回合', this.layout.center, Math.min(360, this.layout.width - 40), event.side === 'enemy');
      } else if (event.type === 'BOSS_PHASE_SHIFT') {
        this.presentEvent(event);
        if (this.callbacks.onBossPhaseShift) {
          await this.callbacks.onBossPhaseShift({
            encounterId: event.encounterId,
            phaseTwoStyle: event.phaseTwoStyle,
            adaptiveMode: event.adaptiveMode,
          });
        } else {
          await fx.wait(320);
        }
        if (!this.disposed && revision === this.revision) this.renderState(true);
      } else {
        // 相邻普通事件一起显示：召唤、增益、护盾和伤害可共享一个 190ms 窗口。
        let end = i + 1;
        while (end < events.length && !sequenceStarts.has(events[end].type)) end++;
        const group = events.slice(i, end);
        this.presentGroup(group);
        const visible = group.some(e => !['ENERGY_CHANGE', 'CARD_PLAYED', 'RELIC_TRIGGERED'].includes(e.type));
        if (visible) await fx.wait(190);
        if (!this.disposed && revision === this.revision) this.renderState(true); i = end - 1;
      }
    }
  }
  private presentGroup(events: readonly GameEvent[]): void {
    for (const event of events) this.presentEvent(event);
    if (!this.drawnCards.size) return;
    this.renderState();
    void this.animateDrawnCards();
  }
  /** 只展示真实换出去的牌与引擎补回的牌。保留牌的位置和命中区保持独立。 */
  dealReplacements(from: readonly Point[], uids: string[]) {
    const fx = this.effects;
    if (!fx || !uids.length || this.reducedMotion?.matches) return;
    this.sound.play('shuffle');
    const l = this.layout, pile = l.drawPile, revision = this.revision;
    const destination = { x: pile.x + pile.width / 2, y: pile.y + pile.height / 2 };
    const total = this.visual.quality === 'eco' ? 2 : Math.min(6, 3 + uids.length);
    const duration = this.visual.quality === 'eco' ? 135 : 245;
    for (let i=0; i<total; i++) {
      const point = from[i % from.length] ?? { x: l.center.x*l.scale, y: l.center.y*l.scale };
      const start = { x: point.x/l.scale, y: point.y/l.scale };
      const card = new Graphics().roundRect(-17,-24,34,48,4).fill(this.palette.controlsBg).stroke({color:this.palette.costRim,width:2})
        .poly(polygon(0,0,11,6)).stroke({color:this.palette.riftCyan,width:2});
      this.fxLayer.addChild(card);
      void fx.animate(duration + 70, t => {
        const a = Math.min(1,Math.max(0,t*1.35 - .34*i/total));
        card.position.set(start.x + (destination.x-start.x)*a + (i-total/2)*17*Math.sin(a*Math.PI),
          start.y + (destination.y-start.y)*a - Math.min(84,l.height*.13)*Math.sin(a*Math.PI));
        card.rotation = (i-total/2)*.2*(1-a); card.alpha = Math.min(1,(1-a)*6);
      }).then(() => card.destroy());
    }
    for (const [i, uid] of uids.entries()) {
      const hand = this.hands.find(h => h.uid === uid);
      if (!hand) continue;
      this.drawing.add(uid); hand.sprite.visible = false;
      void fx.wait(duration + i*38).then(async done => {
        if (hand.sprite.destroyed) return;
        hand.sprite.visible = true;
        if (done && revision === this.revision) await fx.drawCard(hand.sprite, destination, hand.home, hand.rotation);
      }).finally(() => { this.drawing.delete(uid); });
    }
  }
  private animateDrawnCards(): Promise<void[]> {
    const flights: Promise<void>[] = [];
    for (const uid of this.drawnCards) {
      const hand = this.hands.find(h => h.uid === uid);
      if (!hand) continue;
      this.drawing.add(uid);
      const pile = this.layout.drawPile;
      flights.push(this.effects!.drawCard(hand.sprite, { x: pile.x + pile.width / 2, y: pile.y + pile.height / 2 }, hand.home, hand.rotation)
        .finally(() => this.drawing.delete(uid)));
    }
    this.drawnCards.clear();
    return Promise.all(flights);
  }
  private presentEvent(event: GameEvent, damageOrigin?: Point, detail?: string): void {
    if (this.disposed) return;
    let apply = true;
    const fx = this.effects!, palette = this.palette; this.logEvent(event, detail);
    switch (event.type) {
      case 'CARD_DRAWN':
        this.sound.play('draw');
        if (event.side === 'player') this.drawnCards.add(event.cardUid);
        break;
      case 'CARD_PLAYED': {
        const def = CARDS_BY_ID[event.defId];
        this.playCardVoice(event.defId, event.side);
        const rarity = this.theme?.cards[event.defId]?.rarity;
        if (def.type === 'spell' && (rarity === 'legendary' || rarity === 'epic')) {
          const cast = event.target && this.targetPoint(event.target);
          fx.highlightCard(event.defId, cast ? { x: cast.x, y: cast.y } : this.layout.center, rarity === 'legendary');
        }
        fx.cardPitch = this.state?.[event.side].cardsPlayedThisTurn ?? 0;
        const handCount = fx.cardPitch + 1;
        if (event.side === 'player') {
          if (handCount === 4) {
            this.sound.play('comboChain', { comboIndex: 4 });
            fx.relicPulse('四连加速 · 势能飙升');
          } else if (handCount >= 5) {
            this.sound.play('comboChain', { comboIndex: handCount });
            fx.relicPulse(`连击爆发 ×${handCount}`);
            if (this.visual.quality !== 'eco' && !this.reducedMotion?.matches) {
              fx.wave(this.layout.center, palette.atkBorder, 104);
            }
          }
        }
        this.gadgets?.pulseActivity(1, def.type === 'spell' ? palette.riftViolet : palette.riftCyan);
        // 史诗和传说有独立登场节奏，避免五费以上的通用重击覆盖轻震。
        if (def.type === 'spell' && def.cost >= 5 && rarity !== 'legendary' && rarity !== 'epic') fx.coreHighlight(this.layout.center);
        if (event.side === 'player' && (def.cost >= 5 || this.theme?.cards[event.defId]?.rarity === 'legendary')) {
          this.heroes.get('player')?.triggerSkillBreakout(this.state?.playerClassId ?? 'concurrency', true);
        }
        if (def.type === 'unit' && def.cost < 5) this.sound.play('playUnit', { comboIndex: fx.cardPitch });
        if (def.keywords.includes('rush')) this.sound.play('rush');
        else if (def.keywords.includes('taunt')) this.sound.play('taunt');
        else if (def.keywords.includes('shield') && rarity !== 'epic') this.sound.play('armorGain');
        break;
      }
      case 'ARMOR_GAINED': if (event.side === 'player') this.tactic('defense'); fx.armorGain(event.side === 'player' ? this.layout.playerHero : this.layout.enemyHero); this.gadgets?.pulseActivity(1.2, palette.atkBorder); break;
      case 'RELIC_TRIGGERED':
        fx.relicPulse(`${this.theme?.relics[event.relicId]?.name ?? event.relicId} · 触发`);
        if (event.relicId === 'relic_cheat_death') this.heroes.get('player')?.triggerSkillBreakout('resilience', true);
        if (RELICS_BY_ID[event.relicId]?.tier === 'core' && this.coreRelicHighlightsThisBattle < 2) {
          this.coreRelicHighlightsThisBattle += 1;
          if (this.visual.quality !== 'eco' && !this.reducedMotion?.matches) {
            const anchor = event.relicId === 'relic_hot_cold_migration' && this.state?.enemy.board.some(u => u.health > 0 && u.frozenTurns === 0)
              ? { x: this.layout.center.x, y: this.layout.enemySlots[0].y }
              : (event.relicId === 'relic_occ_amplifier' || event.relicId === 'relic_active_active_cluster') && this.state?.player.board.length
                ? { x: this.layout.center.x, y: this.layout.playerSlots[0].y }
                : event.relicId === 'relic_gc_collector'
                  ? { x: this.layout.handZone.x + this.layout.handZone.width / 2, y: this.layout.handZone.y + this.layout.handZone.height / 2 }
                  : this.layout.playerHero;
            // 核心插件首二次触发使用 <= 300ms 轻反馈，避免遮挡战斗节奏。
            fx.wave(anchor, palette.riftCyan, 74, false, false, true, 260);
            fx.particles.emit(anchor, palette.costRim, 10, 'rise');
          }
        }
        this.callbacks.onRelicTriggered?.(event.relicId);
        break;
      case 'ENEMY_CARD_REMOVED': {
        const cardName = this.theme?.cards[event.defId]?.name ?? event.defId;
        fx.relicPulse(`先手优势 · 已摘除「${cardName}」`);
        break;
      }
      case 'UNIT_SUMMONED': {
        const board = this.state![event.side].board;
        if (!board.some(u => u.uid === event.unit.uid)) {
          const finalIdx = this.recoveryState?.[event.side].board.findIndex(u => u.uid === event.unit.uid) ?? -1;
          const insertIdx = finalIdx >= 0 ? Math.min(finalIdx, board.length)
            : this.pendingUnitInsert?.side === event.side ? Math.min(this.pendingUnitInsert.position, board.length) : board.length;
          board.splice(insertIdx, 0, structuredClone(event.unit));
        }
        if (this.pendingUnitInsert?.side === event.side) this.pendingUnitInsert = undefined;
        if (event.side === 'player') this.committedParting = undefined;
        apply = false;
        const slots = event.side === 'player' ? this.layout.playerSlots : this.layout.enemySlots;
        const positions = centeredUnitPositions(slots, board.length);
        board.forEach((u, idx) => { const pos = positions[idx]; if (pos) this.unitTargets.set(u.uid, pos); });
        const unitIdx = board.findIndex(u => u.uid === event.unit.uid);
        const point = positions[unitIdx] ?? slots[Math.floor(slots.length / 2)];
        let view = this.units.get(event.unit.uid);
        if (!view) {
          view = this.makeUnitView(event.unit, point); this.units.set(event.unit.uid, view);
        }
        // 落地演出与实体使用同一 UID 的最终位置，插在首尾或中间都能正确对齐。
        const rarity = this.theme?.cards[event.unit.defId]?.rarity;
        if (rarity === 'legendary' || rarity === 'epic') fx.highlightCard(event.unit.defId, point, rarity === 'legendary');
        const heavy = rarity !== 'epic' && getEffectiveCardDef(event.unit.defId, event.unit.upgraded, getRulesVersion(this.state)).cost >= 5;
        fx.summon(point, event.unit.hasTaunt, view, heavy, rarity === 'legendary');
        break;
      }
      case 'DAMAGE_DEALT': {
        const p = this.targetPoint(event.target);
        const unit = event.target.kind === 'unit' ? [...this.state!.player.board, ...this.state!.enemy.board].find(u => event.target.kind === 'unit' && u.uid === event.target.uid) : undefined;
        const def = CARDS_BY_ID[event.source];
        const sourceIsPlayer = this.state!.player.board.some(u => u.uid === event.source) || !!def && this.state!.activeSide === 'player' || event.source === 'hero_power' && this.state!.activeSide === 'player';
        const iceBonus = !!unit?.frozenTurns && (def?.onPlayEffects?.some(e => e.type === 'damage' && e.doubleIfFrozen) ||
          this.state!.relicIds.includes('relic_class_ops') && sourceIsPlayer);
        if (p) { if (iceBonus) { fx.flash(this.targetView(event.target)); fx.shatter(damageOrigin ?? p, event.amount); }
          else fx.hit({ x: p.x, y: p.y }, event.amount, this.targetView(event.target), event.target.kind === 'hero', damageOrigin); }
        if (event.target.kind === 'hero' && event.amount > 0) {
          const heroView = this.heroes.get(event.target.side);
          if (event.amount >= 4) heroView?.triggerHeavyHit(event.amount);
          if (event.target.side === 'enemy') {
            const encPresentation = this.theme?.encounters[this.encounterId];
            const maxHp = this.state?.enemy.maxHp ?? 30;
            const survives = event.remainingHp > 0 && this.recoveryState?.phase !== 'ended';
            if (survives && !this.lowHpQuipShown && event.remainingHp <= maxHp * 0.35 && encPresentation?.lowHpQuote) {
              this.lowHpQuipShown = true;
              if (this.shiftingPhase) this.pendingReply = { text: encPresentation.lowHpQuote, kind: 'event' };
              else this.enemyQuote(encPresentation.lowHpQuote, 'event');
            } else if (survives && !this.shiftingPhase && event.amount >= 4 && encPresentation?.heavyHitQuote && this.clock - this.lastHeavyHitQuipAt > 6000) {
              this.lastHeavyHitQuipAt = this.clock;
              this.enemyQuote(encPresentation.heavyHitQuote, 'reaction');
            }
          }
        }
        this.gadgets?.pulseActivity(unit && event.remainingHp <= 0 ? 2 : 1.2, palette.riftAlert); break;
      }
      case 'SHIELD_BROKEN': { const p = this.units.get(event.unitUid)?.position; if (p) fx.shieldBreak(p); break; }
      case 'HEAL_APPLIED': { this.gadgets?.pulseActivity(1, 0x34e89e); const p = this.targetPoint(event.target); if (p) fx.heal({ x: p.x, y: p.y }, event.amount); break; }
      case 'UNIT_BUFFED': { const p = this.units.get(event.unitUid)?.position; if (p) fx.buff({ x: p.x, y: p.y }, event.attackDelta, event.healthDelta); break; }
      case 'UNIT_FROZEN': { const p = this.units.get(event.unitUid)?.position; if (p) fx.freeze(p); break; }
      case 'UNIT_DIED': {
        if (event.side === 'enemy' && this.state?.activeSide === 'player') this.tactic('kill');
        const view = this.units.get(event.unitUid); if (view) { const p = { x: view.x, y: view.y }; if (CARDS_BY_ID[event.defId].cost >= 5) fx.coreHighlight(p); fx.die(p, accentFor(CARDS_BY_ID[event.defId]), view, !!CARDS_BY_ID[event.defId].onDeathEffects?.length);
          if (event.defId === 'unit_death_aoe_4_3_2') fx.wave(p, palette.moteIce, this.layout.handZone.width * .5); }
        applyViewEvent(this.state!, event); apply = false;
        const slots = event.side === 'player' ? this.layout.playerSlots : this.layout.enemySlots;
        centeredUnitPositions(slots, this.state![event.side].board.length).forEach((pos, idx) => {
          const u = this.state![event.side].board[idx];
          if (u) this.unitTargets.set(u.uid, pos);
        });
        break;
      }
      case 'UNIT_BOUNCED': {
        const p = this.units.get(event.unitUid)?.position; if (p) fx.wave(p, palette.riftViolet, 75, true);
        applyViewEvent(this.state!, event); apply = false;
        const slots = event.owner === 'player' ? this.layout.playerSlots : this.layout.enemySlots;
        centeredUnitPositions(slots, this.state![event.owner].board.length).forEach((pos, idx) => {
          const u = this.state![event.owner].board[idx];
          if (u) this.unitTargets.set(u.uid, pos);
        });
        break;
      }
      case 'HERO_POWER_USED': {
        const heroView = this.heroes.get(event.side);
        if (event.side === 'enemy') {
          const enc = this.theme?.encounters[this.encounterId];
          if (enc?.skillQuote) this.enemyQuote(enc.skillQuote, 'reaction');
          heroView?.triggerSkillBreakout(enc?.breakoutStyle);
          const tier = heroView?.tier ?? 'normal';
          if (tier === 'boss') fx.shake(5);
          else if (tier === 'elite') fx.shake(2.5);
        } else {
          const classId = this.state?.playerClassId ?? 'concurrency';
          heroView?.triggerSkillBreakout(classId);
          const line = this.theme?.heroClasses[classId].tapQuips?.[0];
          if (line && this.state && !this.state.player.heroPowerUsedThisBattle) {
            if (this.shiftingPhase) this.pendingReply = { text: line, kind: 'hero' };
            else this.heroSkillQuote(line);
          }
        }
        this.sound.play('heroPower');
        fx.wave(event.side === 'player' ? this.layout.heroPower : this.layout.enemyHero, event.side === 'enemy' ? palette.riftAlert : palette.riftCyan, 84);
        break;
      }
      case 'FATIGUE_DAMAGE': {
        // DAMAGE_DEALT 已负责受击闪白、伤害数字与震屏，此处仅补疲劳标记避免双重受击动画。
        this.heroes.get(event.side)?.triggerHeavyHit(event.amount);
        fx.relicPulse(event.side === 'player' ? '牌库耗尽 · 疲劳伤害' : '敌方牌库耗尽 · 疲劳');
        break;
      }
      case 'BOSS_PHASE_SHIFT': {
        this.setBattleIntensity('boss_phase2');
        this.heroes.get('enemy')?.triggerPhaseTwoShatter();
        // 过场组件负责启动对白。主动跳过时清掉过场下方的字幕。
        fx.hideSpeech();
        fx.boss(this.layout.enemyHero, this.layout.center, this.layout.width, this.layout.height);
        break;
      }
      case 'LOAD_CHANGED': {
        const tint = event.after >= 10 ? palette.riftAlert : event.after >= 6 ? palette.atkBorder : palette.riftCyan;
        this.gadgets?.pulseActivity(event.after >= 10 ? 1.8 : 1, tint);
        if (event.after >= 10 && event.before < 10) {
          this.syncAudioDynamics(true, event.after);
        } else if (event.before >= 10 && event.after < 10 && event.reason !== 'meltdown_reset') {
          this.sound.play('loadRelease');
          fx.relicPulse('满载泄压 · 安全降载');
          if (this.visual.quality !== 'eco' && !this.reducedMotion?.matches) {
            fx.wave(this.layout.playerHero, palette.riftCyan, 92);
          }
          this.syncAudioDynamics(false, event.after);
        } else if ((event.before < 6) !== (event.after < 6)) {
          this.syncAudioDynamics(false, event.after);
        }
        break;
      }
      case 'BOSS_VARIANT_TRIGGERED': {
        const badge = BOSS_VARIANTS_BY_ID[event.variantId]?.badge ?? event.variantId;
        fx.relicPulse(badge);
        this.sound.play('gadgetZap');
        if (this.visual.quality !== 'eco' && !this.reducedMotion?.matches) {
          fx.wave(this.layout.enemyHero, palette.riftAlert, 86);
        }
        break;
      }
      case 'LOAD_CLASS_TRIGGERED': {
        const traitName = this.theme?.heroClasses[event.classId]?.loadTrait.name ?? '高负载特性';
        fx.relicPulse(`${traitName} · 高负载触发`);
        this.sound.play('gadgetZap');
        this.heroes.get('player')?.triggerSkillBreakout(event.classId);
        break;
      }
      case 'LOAD_TRIPPED': {
        fx.shake(6);
        fx.relicPulse(`系统满载 · 熔断 −${event.damage}`);
        this.sound.play('heroHit');
        break;
      }
      case 'TRANSACTION_RESOLVED': {
        fx.relicPulse(event.outcome === 'commit' ? 'TCC 事务确认 · 全队强化' : 'TCC 事务取消 · 护甲 +3');
        break;
      }
      case 'UNIT_STATE_CHANGED': {
        const pos = this.units.get(event.unitUid)?.position;
        if (event.to === 'ready') {
          if (pos) fx.wave(pos, palette.riftCyan, 58);
          fx.relicPulse('状态机 · 进入就绪并获盾');
          this.sound.play('armorGain');
        } else if (event.to === 'completed') {
          if (pos) fx.wave(pos, palette.atkBorder, 72);
          fx.relicPulse('状态机 · 完成降载 −3');
          this.sound.play('triad');
        }
        break;
      }
      case 'BATTLE_ENDED': {
        this.pendingReply = undefined;
        this.sound.clearBattleDynamics();
        const isPlayerWin = event.winner === 'player';
        const isComeback = isPlayerWin && !!(
          this.state?.liveStats?.dippedBelowQuarterHp
          || (this.state && this.state.player.hp <= Math.floor(this.state.player.maxHp * 0.25))
        );
        if (isPlayerWin) {
          this.heroes.get('player')?.triggerSkillBreakout(this.state?.playerClassId ?? 'concurrency', true);
          this.sound.play('lethalFinish');
          if (isComeback) {
            this.sound.play('comebackTriumph');
            fx.relicPulse('低血逆转 · 绝地清零');
          }
        }
        this.gadgets?.pulseActivity(2, palette.riftAlert);
        fx.finisher(isPlayerWin ? this.layout.enemyHero : this.layout.playerHero, isPlayerWin);
        this.sound.play(isPlayerWin ? 'victory' : 'defeat');
        void fx.banner(isPlayerWin ? '战斗胜利' : '战斗结束', this.layout.center, Math.min(400, this.layout.width - 24), !isPlayerWin);
        break;
      }
    }
    if (apply) applyViewEvent(this.state!, event);
  }
  private unitName(uid: string) {
    const unit = this.state?.player.board.find(u => u.uid === uid) ?? this.state?.enemy.board.find(u => u.uid === uid);
    return unit && this.theme?.cards[unit.defId]?.name || '节点';
  }
  private targetName(t: Target) {
    return t.kind === 'unit' ? this.unitName(t.uid) : t.side === 'player' ? '我方英雄' : '敌方首领';
  }
  /** 从本次动作的已结算事件提取战果，连牌与转阶段分开记录。 */
  private resultText(events: readonly GameEvent[], start: number) {
    const changes: string[] = [];
    for (let i = start + 1; i < events.length; i++) {
      const e = events[i];
      if (e.type === 'SPELL_CAST') continue;
      if (sequenceStarts.has(e.type)) break;
      switch (e.type) {
        case 'DAMAGE_DEALT': changes.push(this.targetName(e.target) + ' −' + e.amount); break;
        case 'SHIELD_BROKEN': changes.push(this.unitName(e.unitUid) + ' 破盾'); break;
        case 'UNIT_FROZEN': changes.push(this.unitName(e.unitUid) + ' 冻结'); break;
        case 'UNIT_DIED': changes.push((this.theme?.cards[e.defId]?.name ?? '节点') + ' 阵亡'); break;
        case 'HEAL_APPLIED': changes.push(this.targetName(e.target) + ' +' + e.amount); break;
        case 'ARMOR_GAINED': changes.push((e.side === 'player' ? '我方' : '敌方') + '护甲 +' + e.amount); break;
        case 'CARD_DRAWN': changes.push('抽牌 +1'); break;
        case 'UNIT_SUMMONED': changes.push('部署' + (this.theme?.cards[e.unit.defId]?.name ?? '节点')); break;
        case 'UNIT_BUFFED': changes.push(this.unitName(e.unitUid) + ' 攻防变化 ' + e.attackDelta + '/' + e.healthDelta); break;
      }
    }
    return changes.slice(0, 4).join(' · ') + (changes.length > 4 ? ' …' : '');
  }
  private logEvent(event: GameEvent, detail?: string): void {
    const name = (id: string) => this.theme?.cards[id]?.name ?? id;
    switch (event.type) {
      case 'CARD_PLAYED': this.callbacks.onCombatLog?.({ side: event.side, defId: event.defId, detail, text: `打出 ${name(event.defId)}` }); break;
      case 'SPELL_CAST': this.callbacks.onCombatLog?.({ side: event.side, defId: event.defId, text: `施放 ${name(event.defId)}` }); break;
      case 'ATTACK_DECLARED': this.callbacks.onCombatLog?.({ side: event.attackerSide, defId: this.state?.[event.attackerSide].board.find(u => u.uid === event.attackerUid)?.defId, detail, text: this.unitName(event.attackerUid) + ' 攻击' + this.targetName(event.target) }); break;
      case 'DAMAGE_DEALT': {
        const victim = event.target.kind === 'hero' ? event.target.side : this.state?.player.board.some(u => event.target.kind === 'unit' && u.uid === event.target.uid) ? 'player' : 'enemy';
        const targetLabel = this.targetName(event.target);
        this.callbacks.onCombatLog?.({ side: victim, text: `${targetLabel} 受到 ${event.amount} 点伤害` }); break;
      }
      case 'HERO_POWER_USED': this.callbacks.onCombatLog?.({ side: event.side, text: '使用英雄技能' }); break;
      case 'RELIC_TRIGGERED': this.callbacks.onCombatLog?.({ side: 'player', text: `${this.theme?.relics[event.relicId]?.name ?? event.relicId} 生效` }); break;
      case 'TURN_START': this.callbacks.onCombatLog?.({ side: event.side, text: `第 ${event.turn} 回合` }); break;
      case 'FATIGUE_DAMAGE': this.callbacks.onCombatLog?.({ side: event.side, text: `牌库耗尽受到 ${event.amount} 点疲劳伤害` }); break;
      case 'ENEMY_CARD_REMOVED': this.callbacks.onCombatLog?.({ side: 'player', defId: event.defId, text: `先手优势：敌方 ${name(event.defId)} 已被移除` }); break;
      case 'LOAD_CLASS_TRIGGERED': this.callbacks.onCombatLog?.({ side: 'player', text: `高负载触发：${this.theme?.heroClasses[event.classId]?.loadTrait.name ?? '高负载特性'}` }); break;
      case 'LOAD_TRIPPED': this.callbacks.onCombatLog?.({ side: 'player', text: `系统满载熔断：承受 ${event.damage} 点伤害，负载重置为 ${event.loadAfter}` }); break;
      case 'TRANSACTION_RESOLVED': this.callbacks.onCombatLog?.({ side: 'player', defId: 'spell_tcc_combo_5', text: event.outcome === 'commit' ? 'TCC 事务确认：全体友方获得强化' : 'TCC 事务取消：转为获得 3 点护甲' }); break;
      case 'UNIT_STATE_CHANGED': this.callbacks.onCombatLog?.({ side: 'player', defId: event.defId, text: event.to === 'ready' ? '状态机引擎进入就绪并获得护盾' : '状态机引擎进入完成状态并降载 3 点' }); break;
      case 'CARD_GENERATED': this.callbacks.onCombatLog?.({ side: event.side, defId: event.defId, text: event.failed === 'hand_full' ? `手牌已满，未能回收复制 ${name(event.defId)}` : `核心插件回收复制 0 费 ${name(event.defId)} 至手牌` }); break;
      case 'SPELL_REPLAYED': this.callbacks.onCombatLog?.({ side: event.side, defId: event.defId, text: `事件溯源重放 ${name(event.defId)}` }); break;
      case 'OVERDRAFT_USED': this.callbacks.onCombatLog?.({ side: event.side, text: `过载调度器透支 ${event.amount} 算力（下回合锁定 ${event.amount} 算力，负载 +${event.extraLoad}）` }); break;
      case 'BOSS_VARIANT_TRIGGERED': {
        const badge = BOSS_VARIANTS_BY_ID[event.variantId]?.badge ?? event.variantId;
        this.callbacks.onCombatLog?.({ side: 'enemy', text: `首领变体触发：${badge}` });
        break;
      }
      case 'BATTLE_ENDED': this.callbacks.onCombatLog?.({ side: event.winner, text: '获得战斗胜利' }); break;
    }
  }
  private disposeApplication(): void {
    if (this.initialized) {
      this.app.canvas.removeEventListener('webglcontextlost', this.onContextLost);
      this.app.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
      document.removeEventListener('visibilitychange', this.onVisibility);
      document.removeEventListener('pointerdown', this.onDismissSpeech, true);
    }
    if (this.initialized) { this.app.ticker?.remove(this.tick); this.app.destroy({ removeView: true }, { children: true }); this.initialized = false; }
    else if (this.app.renderer) this.app.renderer.destroy({ removeView: true });
  }
  destroy(): void {
    if (this.disposed) return;
    this.synced = false;
    this.sound.clearBattleDynamics();
    this.cancelBanter();
    this.publishPreview(null);
    this.disposed = true; this.revision++;
    this.observer?.disconnect(); this.drag?.destroy(); this.effects?.destroy();
    if (this.ownsSound) this.sound.destroy();
    this.releaseAvatars();
    this.scene?.destroy(); this.art?.destroy(); this.disposeApplication(); this.fallback?.remove(); this.safeProbe?.remove();
    if (!this.root.destroyed) this.root.destroy({ children: true });

  }
}
