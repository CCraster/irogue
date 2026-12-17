import { distinctActions, findLethal, getEnemyNextIntent, phaseWarning, score } from './ai';
import { ENCOUNTERS_BY_ID } from './encounters';
import { previewAction, strongest } from './reducer';
import type { BattleState, PlayerAction } from './types';

export interface TacticalAdvice {
  readonly kind: 'lethal' | 'boss_hazard' | 'tactical';
  readonly action: PlayerAction;
  readonly reason: string;
  readonly steps?: number;
}

/** 只保留牌库长度，保证疲劳、抽牌和手牌上限结算准确。未知抽牌不可用于后续行动。 */
export function publicPosition(state: BattleState): BattleState {
  const hidden = (length: number) => Array.from({ length }, (_, i) =>
    ({ uid: 'unknown-' + i, defId: 'token_copy_2_2', costModifier: 100 }));
  return { ...state, player: { ...state.player, deck: hidden(state.player.deck.length) },
    enemy: { ...state.enemy, deck: hidden(state.enemy.deck.length), hand: [] } };
}

function reasonFor(state: BattleState, action: PlayerAction, result: ReturnType<typeof previewAction>): string {
  const events = result.events;
  const target = 'target' in action ? action.target : undefined;
  const foe = target?.kind === 'unit' ? state.enemy.board.find(u => u.uid === target.uid) : undefined;
  if (foe?.hasTaunt && events.some(e => e.type === 'UNIT_DIED' && e.unitUid === foe.uid)) return '先清除嘲讽，其他节点就能攻击后排。';
  if (events.some(e => e.type === 'SHIELD_BROKEN' && e.side === 'enemy')) return '先破盾，把高伤害留给没有护盾的目标。';
  if (events.some(e => e.type === 'UNIT_DIED' && e.side === 'enemy')) {
    if (action.type === 'ATTACK' && !events.some(e => e.type === 'UNIT_DIED' && e.unitUid === action.attackerUid))
      return '能消灭对手，己方节点还能留在场上。';
    return '先消灭敌方节点，下回合就少承受一次攻击。';
  }
  if (events.some(e => e.type === 'UNIT_FROZEN' && e.side === 'enemy')) return '冻结后对手会错过一次攻击机会。';
  if (events.some(e => e.type === 'UNIT_BUFFED' && e.attackDelta > 0)) return '先提高攻击力，再让节点出手。';
  if (events.some(e => e.type === 'ARMOR_GAINED' && e.side === 'player')) return '先叠护甲，为下次反击留出余地。';
  if (events.some(e => e.type === 'HEAL_APPLIED' && e.target.kind === 'hero')) return '先为英雄恢复生命。';
  if (events.some(e => e.type === 'CARD_DRAWN')) return '先补充手牌，再决定下一步。';
  if (events.some(e => e.type === 'UNIT_SUMMONED')) return '先补充场上的节点，为下一次进攻做准备。';
  if (result.random) return '目标由随机效果决定，结算后再决定下一步。';
  if ('target' in action && action.target?.kind === 'hero') return '现在可以直接攻击对方英雄，先压低它的生命。';
  return '先削弱敌方防线，为下一步进攻创造机会。';
}

const end: TacticalAdvice = { kind: 'tactical', action: { type: 'END_TURN' }, reason: '暂时没有更有利的操作，保留手牌等下回合。' };

/** 纯推演。固定候选和结算次数，设备快慢不影响排序。实际战斗在独立线程调用。 */
export function advise(input: BattleState): TacticalAdvice | null {
  if (input.phase !== 'playing' || input.activeSide !== 'player' || input.mulliganDone === false) return null;
  const state = publicPosition(input);
  const rank = (position: BattleState) => distinctActions(position)
    .filter(action => action.type !== 'END_TURN')
    .map(action => ({ action, value: score(position, action) }))
    .sort((a, b) => b.value - a.value);
  const ranked = rank(state);
  if (!ranked.length) return end;
  const boss = ENCOUNTERS_BY_ID[state.encounterId];
  const threshold = state.enemyPhaseTwoHpThreshold ?? boss.phaseTwoHpThreshold ?? 0;
  const danger = boss.hasPhaseTwo && !state.enemyPhaseTwoTriggered;
  // 所有直接命中英雄的动作都排在首轮检查中，避免满场交换挤掉一步斩杀和转阶段。
  const hitsHero = (a: PlayerAction) => (a.type === 'USE_HERO_POWER' && state.playerClassId === 'ops') ||
    ('target' in a && a.target?.kind === 'hero' && a.target.side === 'enemy');
  const checked = new Map<PlayerAction, ReturnType<typeof previewAction>>();
  for (const { action } of ranked) {
    if (checked.size >= 14 && !hitsHero(action)) continue;
    const result = previewAction(state, action);
    checked.set(action, result);
    if (!result.random && result.state.winner === 'player') {
      return { kind: 'lethal', steps: 1, action, reason: '已算入护甲和护盾，这一步就能结束战斗。' };
    }
  }
  let remaining = 32;
  const lethal = findLethal(state, {
    candidates: current => {
      if (remaining <= 0) return [];
      const candidates = current === state ? ranked : rank(current);
      return candidates.filter(({ value }) => value >= 0)
        .sort((a, b) => Number(hitsHero(b.action)) - Number(hitsHero(a.action)))
        .slice(0, 10).map(item => item.action);
    },
    next: (current, action) => {
      if (remaining-- <= 0) return;
      const result = checked.get(action) ?? previewAction(current, action);
      if (!result.random) return result.state;
    },
  });
  if (lethal) return { kind: 'lethal', action: lethal[0], steps: lethal.length,
    reason: '按这一步起手，现有手牌和场上节点足以取胜。行动后会重新标出下一步。' };

  const crosses = (action: PlayerAction) => checked.get(action)?.events.some(e => e.type === 'BOSS_PHASE_SHIFT');
  const risky = danger && ranked.some(({ action }) => crosses(action));
  // 所有推荐（包括抢在冻结前攻击）都必须经过同一次完整结算，覆盖反伤、亡语与疲劳。
  const safe = (action: PlayerAction) => {
    const result = checked.get(action);
    return result && !crosses(action) && (result.random || result.state.winner !== 'enemy');
  };
  const best = ranked.find(({ action, value }) => value > 0 && safe(action));
  if (risky) {
    const first = strongest(state.player.board.filter(u => !u.frozenTurns));
    const beforeFreeze = boss.phaseTwoStyle === 'deadlock_chains' && first && ranked.find(({ action }) =>
      action.type === 'ATTACK' && action.attackerUid === first.uid && safe(action));
    const action = (beforeFreeze || best)?.action ?? end.action;
    const warning = phaseWarning(state).split('。')[0];
    const order = beforeFreeze ? '让它先攻击。' : action.type === 'END_TURN' ? '先停手，保留手牌。' : '先处理当前场面。';
    return { kind: 'boss_hazard', action, reason: '降至 ' + threshold + ' 即转阶段。' + warning + '。' + order };
  }
  if (!best) return end;
  const preview = checked.get(best.action)!;
  const intent = getEnemyNextIntent(state);
  const mitigates = intent.kind === 'burst' && preview.events.some(e =>
    (e.type === 'UNIT_DIED' || e.type === 'UNIT_FROZEN') && e.side === 'enemy');
  return { kind: 'tactical', action: best.action, reason: (mitigates ? '对方场上伤害已足以致命。' : '') + reasonFor(state, best.action, preview) };
}
