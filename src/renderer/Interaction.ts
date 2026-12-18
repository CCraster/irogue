import { getCardCost } from '../engine/reducer';
import { getEffectiveCardDef } from '../engine/cards';
import { getRulesVersion } from '../engine/rules';
import type { BattleState, Target } from '../engine/types';
import type { Hit } from './DragController';

/** 战场提示原文与录音一一对应。技能预览可展示具体消耗，播报复用通用拒绝原因。 */
export const SYSTEM_PROMPTS = {
  no_energy: '算力不足',
  wait_turn: '请等待你的回合',
  board_full: '战场已满（5/5）',
  target_ally: '只能选择友方节点作为目标',
  target_enemy_unit: '只能选择敌方节点作为目标',
  target_enemy: '只能选择敌方目标',
  target_any_unit: '只能选择场上节点作为目标',
  unit_frozen: '该节点已被冻结',
  summon_sick: '本回合刚部署，下回合才能攻击',
  already_acted: '该节点本回合已行动',
  taunt_required: '必须先攻击嘲讽目标',
  rush_unit_only: '突袭首回合只能攻击敌方节点',
  need_target: '请选择有效目标',
  pick_target: '选择目标 · 点空白处取消',
  card_gone: '卡牌已离开手牌',
  unit_gone: '节点已离场',
  invalid_action: '当前无法执行此操作',
  power_used: '本回合已使用',
  drag_target: '拖至目标松开 · 移至空白处取消',
} as const;
export type SystemPrompt = typeof SYSTEM_PROMPTS[keyof typeof SYSTEM_PROMPTS];

/** 只解释引擎拒绝的动作；动作是否合法仍以 getLegalActions / getValidTargets 为准。 */
export function rejectionReason(state: BattleState, hit: Hit, target?: Target): SystemPrompt | undefined {
  if (state.activeSide !== 'player' || state.phase !== 'playing') return SYSTEM_PROMPTS.wait_turn;
  if (hit.kind === 'hand') {
    const card = state.player.hand.find(c => c.uid === hit.uid); if (!card) return SYSTEM_PROMPTS.card_gone;
    if (getCardCost(state, 'player', card) > state.player.energy) return SYSTEM_PROMPTS.no_energy;
    const def = getEffectiveCardDef(card.defId, card.upgraded, getRulesVersion(state));
    if (def.type === 'unit' && state.player.board.length >= 5) return SYSTEM_PROMPTS.board_full;
    if (target) {
      if (def.targetSpec === 'ally_unit') return SYSTEM_PROMPTS.target_ally;
      if (def.targetSpec === 'enemy_unit') return SYSTEM_PROMPTS.target_enemy_unit;
      if (def.targetSpec === 'enemy_character') return SYSTEM_PROMPTS.target_enemy;
      if (def.targetSpec === 'any_unit') return SYSTEM_PROMPTS.target_any_unit;
    }
  }
  if (hit.kind === 'unit' && hit.side === 'player') {
    const unit = state.player.board.find(u => u.uid === hit.uid); if (!unit) return SYSTEM_PROMPTS.unit_gone;
    if (unit.frozenTurns > 0) return SYSTEM_PROMPTS.unit_frozen;
    if (unit.summonedThisTurn && !unit.hasRush) return SYSTEM_PROMPTS.summon_sick;
    if (unit.attacksRemaining <= 0) return SYSTEM_PROMPTS.already_acted;
    if (target) {
      const taunts = state.enemy.board.filter(u => u.hasTaunt);
      if (taunts.length && (target.kind === 'hero' || !taunts.some(u => u.uid === target.uid))) return SYSTEM_PROMPTS.taunt_required;
      if (unit.summonedThisTurn && unit.hasRush && target.kind === 'hero') return SYSTEM_PROMPTS.rush_unit_only;
    }
  }
  return undefined;
}
export function dragTilt(vx: number): number { return Math.max(-.26, Math.min(.26, vx * .015)); }
export function visualResolution(dpr: number, quality: 'high' | 'eco'): number {
  return Math.min(Number.isFinite(dpr) && dpr > 0 ? dpr : 1, quality === 'eco' ? 1.5 : 2);
}
