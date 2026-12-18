import { getEffectiveCardDef } from '../engine/cards';
import { getMeltdownDamage, isFullLoad } from '../engine/load';
import { enumerateActionBranches, MAX_HAND_SIZE, previewAction, type EndTurnLoadPreview } from '../engine/reducer';
import { getRulesVersion, hasSystemLoad } from '../engine/rules';
import type { BattleState, GameEvent, PlayerAction, Target } from '../engine/types';

export type LoadPreviewInfo =
  | { kind: 'exact'; before: number; after: number; uncertain?: false }
  | { kind: 'range'; before: number; minAfter: number; maxAfter: number; uncertain: true }
  | { kind: 'unknown'; before: number; uncertain: true };

/** 统一根据引擎结束回合预演生成按钮文案和警示级别，确保致死/随机致死/截断/免死/击杀永不误报安全。 */
export function formatEndTurnButton(
  state: Pick<BattleState, 'phase' | 'winner'>,
  ready: boolean,
  endLoad: EndTurnLoadPreview | null,
): { label: string; tone: 'normal' | 'warn' | 'danger' | 'victory' } {
  if (state.phase === 'ended') {
    return { label: state.winner === 'player' ? '战斗胜利' : '战斗结束', tone: 'normal' };
  }
  if (!ready) return { label: '敌方行动', tone: 'normal' };
  if (!endLoad) return { label: '结束回合', tone: 'normal' };
  if (endLoad.enemyDefeated) return { label: '结束 · 击杀获胜', tone: 'victory' };
  if (endLoad.lethal) return { label: endLoad.willMeltdown ? '结束 · 熔断致死' : '结束 · 结束致死', tone: 'danger' };
  if (endLoad.possibleLethal) return { label: '结束 · 可能致死', tone: 'danger' };
  if (endLoad.truncated) return { label: '结束 · 风险待定', tone: endLoad.willMeltdown ? 'danger' : 'warn' };
  if (endLoad.cheatDeathTriggered) return { label: '结束 · 触发免死', tone: 'warn' };
  if (endLoad.willMeltdown && endLoad.uncertain) {
    if (endLoad.anyCheatDeath) return { label: '结束 · 可能免死', tone: 'warn' };
    if (endLoad.minHpLoss !== endLoad.maxHpLoss) return { label: `结束 · 伤 ${endLoad.minHpLoss}–${endLoad.maxHpLoss}`, tone: 'danger' };
    if (endLoad.maxHpLoss > 0 && endLoad.minArmorAbsorbed === endLoad.maxArmorAbsorbed && endLoad.minArmorAbsorbed > 0) {
      return { label: `结束 · 扣血${endLoad.maxHpLoss} 甲挡${endLoad.minArmorAbsorbed}`, tone: 'danger' };
    }
    if (endLoad.maxHpLoss === 0 && endLoad.minArmorAbsorbed !== endLoad.maxArmorAbsorbed) {
      return { label: `结束 · 甲挡 ${endLoad.minArmorAbsorbed}–${endLoad.maxArmorAbsorbed}`, tone: 'warn' };
    }
    return { label: endLoad.maxHpLoss > 0 ? `结束 · 熔断 −${endLoad.maxHpLoss}` : '结束 · 随机熔断', tone: endLoad.maxHpLoss > 0 ? 'danger' : 'warn' };
  }
  if (endLoad.willMeltdown) {
    if (endLoad.hpLoss > 0 && endLoad.armorAbsorbed > 0) return { label: `结束 · 扣血${endLoad.hpLoss} 甲挡${endLoad.armorAbsorbed}`, tone: 'danger' };
    if (endLoad.hpLoss > 0) return { label: `结束 · 熔断 −${endLoad.hpLoss}`, tone: 'danger' };
    return { label: `结束 · 甲挡 ${endLoad.armorAbsorbed}`, tone: 'warn' };
  }
  if (endLoad.hpLoss > 0) return { label: `结束 · 受击 −${endLoad.hpLoss}`, tone: 'warn' };
  return { label: '结束回合', tone: 'normal' };
}

/** 统一经由规则引擎完整分支枚举推导单次合法动作的最终负载结果，禁止将未结算完的中间值标为精确最终值。 */
export function previewActionLoad(state: BattleState, action: PlayerAction, maxBranches = 48): LoadPreviewInfo | null {
  if (!hasSystemLoad(state) || !state.load || state.phase !== 'playing' || state.activeSide !== 'player') return null;
  const before = state.load.value;
  const quick = previewAction(state, action);
  if (!quick.random) {
    const after = quick.state.load?.value;
    return after !== undefined ? { kind: 'exact', before, after } : null;
  }
  const enumRes = enumerateActionBranches(state, action, maxBranches);
  if (enumRes.truncated) return { kind: 'unknown', before, uncertain: true };
  const afters = enumRes.branches.map(b => b.state.load?.value ?? before);
  const minAfter = Math.min(...afters);
  const maxAfter = Math.max(...afters);
  if (minAfter === maxAfter) return { kind: 'exact', before, after: minAfter };
  return { kind: 'range', before, minAfter, maxAfter, uncertain: true };
}

/** 统一从规则引擎预演派生单张手牌或技能的负载变化；区分确定值、确定区间和未知结果三种明确状态。 */
export function previewHandOrPowerLoad(
  state: BattleState,
  legalActions: readonly PlayerAction[],
  query: { kind: 'power' } | { kind: 'hand'; cardUid: string },
  maxBranches = 48,
): LoadPreviewInfo | null {
  if (!hasSystemLoad(state) || !state.load || state.phase !== 'playing' || state.activeSide !== 'player') return null;
  const before = state.load.value;
  if (query.kind === 'power') {
    if (!legalActions.some(a => a.type === 'USE_HERO_POWER')) return null;
    return previewActionLoad(state, { type: 'USE_HERO_POWER' }, maxBranches);
  }
  const seenTargets = new Set<string>();
  const cardActions: PlayerAction[] = [];
  for (const act of legalActions) {
    if (act.type !== 'PLAY_CARD' || act.cardUid !== query.cardUid) continue;
    const key = !act.target ? 'none' : act.target.kind === 'hero' ? `hero:${act.target.side}` : `unit:${act.target.uid}`;
    if (seenTargets.has(key)) continue;
    seenTargets.add(key);
    cardActions.push(act);
  }
  if (!cardActions.length) return null;
  let minAfter = Infinity;
  let maxAfter = -Infinity;
  for (const act of cardActions) {
    const info = previewActionLoad(state, act, maxBranches);
    if (!info) continue;
    if (info.kind === 'unknown') return { kind: 'unknown', before, uncertain: true };
    if (info.kind === 'exact') {
      if (info.after < minAfter) minAfter = info.after;
      if (info.after > maxAfter) maxAfter = info.after;
    } else {
      if (info.minAfter < minAfter) minAfter = info.minAfter;
      if (info.maxAfter > maxAfter) maxAfter = info.maxAfter;
    }
  }
  if (minAfter === Infinity) return null;
  if (minAfter === maxAfter) return { kind: 'exact', before, after: minAfter };
  return { kind: 'range', before, minAfter, maxAfter, uncertain: true };
}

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
  const rv = getRulesVersion(state);
  const target = 'target' in action ? action.target : undefined;
  const card = action.type === 'PLAY_CARD' ? state.player.hand.find(c => c.uid === action.cardUid) : undefined;
  const effects = card && getEffectiveCardDef(card.defId, card.upgraded, rv, card.labMod).onPlayEffects;
  const preview = previewAction(state, action);
  const { events } = preview;
  const parts: string[] = [];
  const phase = phaseSummary(events);
  const damage = events.reduce((n, e) => e.type === 'DAMAGE_DEALT' && target && matches(e.target, target) ? n + e.amount : n, 0);
  const loadBefore = state.load?.value;
  const loadPreview = hasSystemLoad(state) && state.load ? previewActionLoad(state, action) : null;
  if (preview.random) {
    // 如直伤先触发转阶段，随机反击只影响后续，已发生的跨线仍需预警；
    // 负载展示复用完整分支枚举结果，禁止把随机前的中间负载当成最终负载。
    if (damage && phase) parts.push('-' + damage);
    if (phase) parts.push('转阶段 · ' + phase);
    parts.push('随机目标');
    return {
      damageToTarget: undefined, targetKilled: false, attackerKilled: false, phase: phase || false, defeat: false,
      loadBefore,
      loadAfter: loadPreview?.kind === 'exact' ? loadPreview.after : undefined,
      loadPreview,
      text: parts.join('  '),
    };
  }
  const after = preview.state;
  const loadAfter = after.load?.value;
  const died = (uid: string) => events.some(e => e.type === 'UNIT_DIED' && e.unitUid === uid);
  const attackerKilled = action.type === 'ATTACK' && died(action.attackerUid);
  const targetKilled = target?.kind === 'unit' ? died(target.uid) : !!target && after[target.side].hp <= 0;
  const casEffect = effects?.find(e => e.type === 'cas_verify');
  let casMatched: boolean | undefined;
  if (casEffect && casEffect.type === 'cas_verify' && target?.kind === 'unit') {
    const buffEvents = events.filter((e): e is Extract<GameEvent, { type: 'UNIT_BUFFED' }> => e.type === 'UNIT_BUFFED' && e.unitUid === target.uid);
    const baseBuff = buffEvents[0];
    if (baseBuff) {
      casMatched = baseBuff.attackDelta === casEffect.successAtk;
      const totalAtk = buffEvents.reduce((sum, e) => sum + e.attackDelta, 0);
      const totalHp = buffEvents.reduce((sum, e) => sum + e.healthDelta, 0);
      const bonusAtk = totalAtk - baseBuff.attackDelta;
      const bonusHp = totalHp - baseBuff.healthDelta;
      const fmtDelta = (a: number, h: number) => (h ? `+${a}/+${h}` : `+${a} 攻`);
      parts.push(casMatched ? '校验成功' : '校验失败');
      parts.push(fmtDelta(baseBuff.attackDelta, baseBuff.healthDelta));
      if (bonusAtk > 0 || bonusHp > 0) {
        parts.push(`插件追加 ${fmtDelta(bonusAtk, bonusHp)}`);
        parts.push(`合计 ${fmtDelta(totalAtk, totalHp)}`);
      }
    }
  }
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
    if (!casEffect && events.some(e => e.type === 'UNIT_BUFFED' && e.unitUid === target.uid)) parts.push('强化');
  }
  const armor = events.reduce((n, e) => e.type === 'ARMOR_GAINED' && e.side === 'player' ? n + e.amount : n, 0);
  const heal = events.reduce((n, e) => e.type === 'HEAL_APPLIED' && e.target.kind === 'hero' && e.target.side === 'player' ? n + e.amount : n, 0);
  if (armor) parts.push('护甲 +' + armor);
  if (heal) parts.push('治疗 +' + heal);
  if (casEffect && casMatched === false && loadBefore !== undefined && loadAfter !== undefined) {
    // 严格读取引擎实际 LOAD_CHANGED 事件中的卡牌降载与净变化，不展示未实际生效的理论上限。
    const cardDrop = events.reduce((sum, e) =>
      e.type === 'LOAD_CHANGED' && e.reason === 'card_effect' && e.delta < 0 ? sum + (-e.delta) : sum, 0);
    if (cardDrop > 0) parts.push(`降载 ${cardDrop}`);
    const netDelta = loadAfter - loadBefore;
    if (netDelta === 0) parts.push(`净变化 0（${loadAfter}/10）`);
    else if (netDelta < 0) parts.push(`净负载 ${netDelta}（${loadAfter}/10）`);
    else parts.push(`净负载 +${netDelta}（${loadAfter}/10）`);
  } else if (loadBefore !== undefined && loadAfter !== undefined) {
    if (loadAfter < loadBefore) parts.push(`负载 ${loadAfter - loadBefore}`);
    else if (isFullLoad(loadAfter) && !isFullLoad(loadBefore)) parts.push('满载 10/10');
  }
  if (events.some(e => e.type === 'UNIT_STATE_CHANGED' && e.to === 'completed')) parts.push('状态机降载');
  else if (events.some(e => e.type === 'UNIT_STATE_CHANGED' && e.to === 'ready')) parts.push('就绪获盾');
  if (events.some(e => e.type === 'LOAD_CLASS_TRIGGERED')) parts.push('高载特性');
  if (events.some(e => e.type === 'LOAD_TRIPPED')) parts.push(`熔断 -${getMeltdownDamage(state.challengeMode)}`);
  if (attackerKilled) parts.push('己方阵亡');
  if (phase) parts.push('转阶段 · ' + phase);
  return { damageToTarget: damage, targetKilled, attackerKilled, phase, defeat: after.winner === 'enemy', loadBefore, loadAfter, loadPreview, text: parts.join('  ') };
}
