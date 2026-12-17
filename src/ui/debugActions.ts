import { ENCOUNTERS_BY_ID, type BattleState } from '../engine';
import type { BoardApp, DebugFxKind } from '../renderer/BoardApp';
import {
  createDebugEncounter,
  createDebugScene,
  type DebugContextOptions,
  type DebugSceneState,
} from './debugPresets';

export type DebugPreviewKind =
  | 'vs'
  | 'vs_normal'
  | 'vs_elite'
  | 'vs_boss'
  | 'mulligan'
  | 'cutscene_deadlock'
  | 'cutscene_partition'
  | 'cutscene_spike'
  | 'cutscene_abyss';

/**
 * 为「起手换牌」等需要独立战局快照的预览构造安全兜底 BattleState，
 * 保证从首页/地图/营地/事件/领奖等任意页面直点预览都能零延迟弹出。
 */
export function buildDebugPreviewFallbackBattle(options: DebugContextOptions = {}): BattleState {
  const scene = createDebugScene('battle1', options);
  return scene.battle!;
}

/**
 * 统一的战斗状态修改器：
 * - 当前已在战斗中：直接克隆并应用变更（由 App 自动保护真实存档，绝不拒单）；
 * - 当前在非战斗页（首页/地图/营地/事件/领奖）：自动创建匹配的演示战斗并一次性带入修改后的状态，杜绝“点击无效果”。
 */
export function resolveDebugBattlePatch(
  currentBattle: BattleState | null,
  mutate: (state: BattleState) => void,
  options: {
    contextOptions?: DebugContextOptions;
    fallbackEncounterId?: string;
    requirePhaseTwoBoss?: boolean;
  } = {},
): { mode: 'scene'; scene: DebugSceneState } | { mode: 'battle'; battle: BattleState } {
  const currentEnc = currentBattle ? ENCOUNTERS_BY_ID[currentBattle.encounterId] : undefined;
  const needsFreshBoss = !!options.requirePhaseTwoBoss && (!currentBattle || !currentEnc?.hasPhaseTwo);
  if (!currentBattle || needsFreshBoss) {
    const encId = options.fallbackEncounterId ?? (options.requirePhaseTwoBoss ? 'enc_5_spike' : 'enc_1_script');
    const scene = createDebugEncounter(encId, options.contextOptions);
    const next = structuredClone(scene.battle!);
    mutate(next);
    return { mode: 'scene', scene: { ...scene, battle: next } };
  }
  const next = structuredClone(currentBattle);
  mutate(next);
  return { mode: 'battle', battle: next };
}

/**
 * 统一的动效触发入口：
 * - 若当前棋盘已完成初始化与首次 syncState，立即触发动效；
 * - 否则先将动效入队到 App 的 post-syncState 队列，并切到合适演示战场，
 *   彻底根除旧版 `board.ready.then(fx)` 与 `board.syncState() -> effects.cancel()` 的竞态失效。
 */
export function dispatchDebugFxAction(params: {
  kind: DebugFxKind;
  board: BoardApp | null;
  contextOptions?: DebugContextOptions;
  onQueueFx?: (kind: DebugFxKind) => void;
  onScene: (scene: DebugSceneState) => void;
}): 'immediate' | 'queued' {
  const { kind, board, contextOptions, onQueueFx, onScene } = params;
  if (board && (typeof board.isReadyForFx !== 'function' || board.isReadyForFx())) {
    void board.ready.then(() => board.triggerDebugFx(kind)).catch(error => {
      console.error('[iRogue debug FX]', error);
    });
    return 'immediate';
  }
  onQueueFx?.(kind);
  const needsBossBoard = kind === 'bossPhase2' || kind === 'frameShatter' || kind === 'enemyBreakout' || kind === 'bossSpeech';
  onScene(needsBossBoard
    ? createDebugEncounter('enc_5_spike', contextOptions)
    : createDebugScene('battle8', contextOptions));
  return 'queued';
}
