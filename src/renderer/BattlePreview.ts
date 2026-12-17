import { getEffectiveCardDef } from '../engine/cards';
import { MAX_HAND_SIZE, previewAction } from '../engine/reducer';
import type { BattleState, GameEvent, PlayerAction, Target } from '../engine/types';

function phaseSummary(events: GameEvent[]) {
  const index = events.findIndex(e => e.type === 'BOSS_PHASE_SHIFT');
  const shift = events[index];
  if (shift?.type !== 'BOSS_PHASE_SHIFT') return '';
  const aftermath = events.slice(index + 1);
  const count = aftermath.filter(e => e.type === 'UNIT_SUMMONED' && e.side === 'enemy').length;
  const summoned = count > 0;
  const recoil = aftermath.reduce((n, e) => e.type === 'DAMAGE_DEALT' && e.target.kind === 'hero' && e.target.side === 'player'
    && (e.source === shift.phaseTwoStyle || e.source === 'summon_phase') ? n + e.amount : n, 0);
  const frozen = aftermath.some(e => e.type === 'UNIT_FROZEN' && e.side === 'player');
  switch (shift.phaseTwoStyle) {
    case 'abyss_adaptive':
      if (shift.adaptiveMode === 'anti_swarm') return [aftermath.some(e => e.type === 'DAMAGE_DEALT' && e.source === shift.phaseTwoStyle && e.target.kind === 'unit') && '群伤 2', aftermath.some(e => e.type === 'SHIELD_BROKEN' && e.side === 'player') && '破盾', summoned && '召唤嘲讽'].filter(Boolean).join(' · ') || '反铺场';
      if (shift.adaptiveMode === 'anti_armor') return [aftermath.some(e => e.type === 'SHIELD_BROKEN' && e.side === 'player') && '破盾', recoil ? '反甲 ' + recoil : '反甲'].filter(Boolean).join(' · ');
      return (frozen ? '冻结 · ' : '') + '敌方护甲 +5';
    case 'partition_split': return !summoned ? '敌方全体 +1/+1' : count > 1 ? '双嘲讽' : '复制最强节点';
    case 'spike_flood': return (summoned ? '突袭增援 · ' : '') + '我方受击 2';
    case 'deadlock_chains': return (frozen ? '冻结' : '我方受击 2') + ' · 敌甲 +3 · 冷却 1 回合';
    default: return '技能强化';
  }
}

const matches = (a: Target, b: Target) => a.kind === 'unit' ? b.kind === 'unit' && a.uid === b.uid : b.kind === 'hero' && a.side === b.side;

/** 调用方仅传入已验证的动作。复用实际结算，不访问将要抽取的牌或消耗实战随机源。 */
export function battlePreview(state: BattleState, action: PlayerAction) {
  const target = 'target' in action ? action.target : undefined;
  const card = action.type === 'PLAY_CARD' ? state.player.hand.find(c => c.uid === action.cardUid) : undefined;
  const effects = card && getEffectiveCardDef(card.defId, card.upgraded).onPlayEffects;
  const preview = previewAction(state, action);
  const { events } = preview;
  const parts: string[] = [];
  const phase = phaseSummary(events);
  const damage = events.reduce((n, e) => e.type === 'DAMAGE_DEALT' && target && matches(e.target, target) ? n + e.amount : n, 0);
  if (preview.random) {
    // 如直伤先触发转阶段，随机反击只影响后续，已发生的跨线仍需预警。
    if (damage && phase) parts.push('-' + damage);
    if (phase) parts.push('转阶段 · ' + phase);
    parts.push('随机目标');
    return { damageToTarget: undefined, targetKilled: false, attackerKilled: false, phase: phase || false, defeat: false, text: parts.join('  ') };
  }
  const after = preview.state;
  const died = (uid: string) => events.some(e => e.type === 'UNIT_DIED' && e.unitUid === uid);
  const attackerKilled = action.type === 'ATTACK' && died(action.attackerUid);
  const targetKilled = target?.kind === 'unit' ? died(target.uid) : !!target && after[target.side].hp <= 0;
  if (damage) parts.push('-' + damage);
  if (target?.kind === 'unit' && events.some(e => e.type === 'SHIELD_BROKEN' && e.unitUid === target.uid)) parts.push('破盾');
  if (target?.kind === 'unit' && events.some(e => e.type === 'UNIT_FROZEN' && e.unitUid === target.uid)) parts.push('冻结');
  if (target?.kind === 'unit' && effects?.some(e => e.type.includes('bounce'))) {
    const owner = state.player.board.some(u => u.uid === target.uid) ? 'player' : 'enemy';
    if (targetKilled && state[owner].hand.length >= MAX_HAND_SIZE) parts.push('满手 · 回手阵亡');
    else parts.push('回手');
  }
  const friendly = target?.kind === 'unit' && state.player.board.some(unit => unit.uid === target.uid);
  if (after.winner === 'enemy') parts.push('我方败北');
  else if (after.winner === 'player') parts.push('斩杀');
  else if (targetKilled && !parts.some(p => p.includes('阵亡'))) parts.push(friendly ? '己方阵亡' : '斩杀');
  if (target?.kind === 'unit') {
    const final = after.player.board.find(u => u.uid === target.uid);
    if (final?.hasShield && !state.player.board.find(u => u.uid === target.uid)?.hasShield) parts.push('护盾');
    if (events.some(e => e.type === 'UNIT_BUFFED' && e.unitUid === target.uid)) parts.push('强化');
  }
  const armor = events.reduce((n,e) => e.type === 'ARMOR_GAINED' && e.side === 'player' ? n + e.amount : n,0);
  const heal = events.reduce((n,e) => e.type === 'HEAL_APPLIED' && e.target.kind === 'hero' && e.target.side === 'player' ? n + e.amount : n,0);
  if (armor) parts.push('护甲 +' + armor);
  if (heal) parts.push('治疗 +' + heal);
  if (attackerKilled) parts.push('己方阵亡');
  if (phase) parts.push('转阶段 · ' + phase);
  return { damageToTarget: damage, targetKilled, attackerKilled, phase, defeat: after.winner === 'enemy', text: parts.join('  ') };
}
