import { assessActionSurvival, distinctActions, findLethal, getEnemyNextIntent, isDeterministicEndTurnWin, isLethalCandidate, phaseWarning, score, type ActionSurvivalAssessment } from './ai';
import { ENCOUNTERS_BY_ID } from './encounters';
import { isFullLoad } from './load';
import { getCardCost, previewAction, previewEndTurnLoadOutcome, strongest } from './reducer';
import { hasSystemLoad } from './rules';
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
  if (state.load && isFullLoad(state.load.value) && events.some(e => e.type === 'LOAD_CHANGED' && e.after < 10))
    return '先降低系统负载，解除回合末满载熔断风险。';
  if (foe?.hasTaunt && events.some(e => e.type === 'UNIT_DIED' && e.unitUid === foe.uid)) return '先清除嘲讽，其他节点就能攻击后排。';
  if (events.some(e => e.type === 'SHIELD_BROKEN' && e.side === 'enemy')) return '先破盾，把高伤害留给没有护盾的目标。';
  if (events.some(e => e.type === 'UNIT_DIED' && e.side === 'enemy')) {
    if (action.type === 'ATTACK' && !events.some(e => e.type === 'UNIT_DIED' && e.unitUid === action.attackerUid))
      return '能消灭对手，己方节点还能留在场上。';
    return '先消灭敌方节点，下回合就少承受一次攻击。';
  }
  if (events.some(e => e.type === 'UNIT_STATE_CHANGED' && e.to === 'completed')) return '触发状态机完成态，自动降低 3 点负载。';
  if (events.some(e => e.type === 'LOAD_CLASS_TRIGGERED')) return '触发高负载职业特性，拿到额外节奏收益。';
  if (events.some(e => e.type === 'UNIT_STATE_CHANGED' && e.to === 'ready')) return '推进状态机进入就绪状态并获得护盾。';
  if (events.some(e => e.type === 'SPELL_REPLAYED')) return '打出第三张指令触发重放，拿到额外法术收益。';
  if (events.some(e => e.type === 'OVERDRAFT_USED')) return '借助透支提前抢占关键节奏，注意下回合算力锁定与负载。';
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
  const endPreview = previewAction(state, { type: 'END_TURN' });
  const endLoad = previewEndTurnLoadOutcome(state);
  const endTurnLethal = !!(endLoad?.lethal || endLoad?.possibleLethal || endLoad?.truncated) || (!endPreview.random && endPreview.state.winner === 'enemy');
  const endTurnRiskReason = endLoad?.truncated
    ? '结束回合随机分支超过预演上限，存在未知致死风险，当前已无可确认保命操作。'
    : endLoad?.possibleLethal && !endLoad.lethal
      ? '结束回合存在随机分支致死风险，当前已无可降载或保命操作。'
      : endLoad?.willMeltdown
        ? '满载结束回合会触发熔断致死，当前已无可降载或保命操作。'
        : '当前结束回合将承受致命伤害。';
  if (isDeterministicEndTurnWin(state) || (!endPreview.random && endPreview.state.winner === 'player')) {
    return {
      kind: 'lethal',
      steps: 1,
      action: { type: 'END_TURN' },
      reason: endLoad?.enemyDefeated ? '结束回合后己方回合末效果即可直接击败对手。' : '结束回合后对手将因抽牌疲劳落败。',
    };
  }
  if (!ranked.length) {
    if (endTurnLethal) {
      return { kind: 'boss_hazard', action: { type: 'END_TURN' }, reason: endTurnRiskReason };
    }
    return end;
  }
  const boss = ENCOUNTERS_BY_ID[state.encounterId];
  const threshold = state.enemyPhaseTwoHpThreshold ?? boss.phaseTwoHpThreshold ?? 0;
  const danger = boss.hasPhaseTwo && !state.enemyPhaseTwoTriggered;
  // 所有直接命中英雄、或可触发职业高载直伤/新配置技能/满载反伤/降载保命的动作都排在首轮检查中。
  const lethalPriority = (cur: BattleState, a: PlayerAction): number => {
    const curLoad = cur.load;
    const isCounterReady = cur.relicIds.includes('relic_loadout_counter') && !cur.loadoutState?.counterUsedThisTurn;
    if ('target' in a && a.target?.kind === 'hero' && a.target.side === 'enemy') return 2;
    if (a.type === 'USE_HERO_POWER') {
      if (cur.playerClassId === 'ops' || cur.playerLoadoutId === 'concurrency_recycle' || cur.playerLoadoutId === 'ops_script') return 2;
      if (cur.playerLoadoutId === 'resilience_counter' && isCounterReady && hasSystemLoad(cur) && !!curLoad && cur.player.armor === 0 && curLoad.value >= 8) {
        return 2;
      }
      if ((cur.playerLoadoutId === 'resilience_counter' && isCounterReady && hasSystemLoad(cur) && !!curLoad && cur.player.armor === 0) || endTurnLethal) {
        return 1;
      }
      return 0;
    }
    if (a.type === 'PLAY_CARD' && hasSystemLoad(cur) && !!curLoad) {
      const card = cur.player.hand.find(c => c.uid === a.cardUid);
      if (cur.relicIds.includes('relic_loadout_script') && !cur.loadoutState?.scriptUsedThisTurn && card && getCardCost(cur, 'player', card) === 0) {
        return 2;
      }
      if (
        (!curLoad.classBonusUsed && (cur.playerClassId === 'ops' || cur.playerClassId === 'resilience')) ||
        (isCounterReady && (cur.player.armor > 0 || (!curLoad.classBonusUsed && cur.playerClassId === 'resilience'))) ||
        (cur.relicIds.includes('relic_loadout_script') && !cur.loadoutState?.scriptUsedThisTurn)
      ) {
        return 1;
      }
    }
    return 0;
  };
  const hitsHero = (cur: BattleState, a: PlayerAction) => lethalPriority(cur, a) > 0;
  const checked = new Map<PlayerAction, ReturnType<typeof previewAction>>();
  const getPreview = (action: PlayerAction) => {
    let cached = checked.get(action);
    if (!cached) {
      cached = previewAction(state, action);
      checked.set(action, cached);
    }
    return cached;
  };
  const survivalCache = new Map<PlayerAction, ActionSurvivalAssessment>();
  const getSurvival = (action: PlayerAction) => {
    let cached = survivalCache.get(action);
    if (!cached) {
      cached = assessActionSurvival(state, action);
      survivalCache.set(action, cached);
    }
    return cached;
  };
  for (const { action } of ranked) {
    if (checked.size >= 14 && !hitsHero(state, action)) continue;
    const result = getPreview(action);
    if (!result.random && result.state.winner === 'player') {
      return { kind: 'lethal', steps: 1, action, reason: '已算入护甲和护盾，这一步就能结束战斗。' };
    }
    if (result.random) {
      const surv = getSurvival(action);
      if (surv.status === 'wins') {
        return surv.immediateWin
          ? { kind: 'lethal', steps: 1, action, reason: '全部随机分支均可直接结束战斗。' }
          : { kind: 'lethal', steps: 2, action, reason: '全部随机分支均可在本回合确保获胜（部分分支需再结束回合结算）。' };
      }
    }
  }
  let remaining = 32;
  const lethal = findLethal(state, {
    candidates: current => {
      if (remaining <= 0 || current.activeSide !== 'player') return [];
      const candidates = current === state ? ranked : rank(current);
      const list: PlayerAction[] = candidates
        .filter(({ action, value }) => value >= 0 || isLethalCandidate(current, action))
        .sort((a, b) => lethalPriority(current, b.action) - lethalPriority(current, a.action) || Number(b.value >= 0) - Number(a.value >= 0))
        .slice(0, 12).map(item => item.action);
      if (current.enemy.deck.length === 0 || current.relicIds.includes('relic_armor_forge_coil') ||
          (current.relicIds.includes('relic_loadout_counter') && !current.loadoutState?.counterUsedThisTurn)) {
        list.push({ type: 'END_TURN' });
      }
      return list;
    },
    next: (current, action) => {
      if (remaining-- <= 0) return;
      const result = current === state ? getPreview(action) : previewAction(current, action);
      if (result.random) return;
      if (result.state.phase === 'ended' || result.state.activeSide === 'player') return result.state;
    },
  });
  if (lethal) return { kind: 'lethal', action: lethal[0], steps: lethal.length,
    reason: '按这一步起手，现有手牌和场上节点足以取胜。行动后会重新标出下一步。' };

  const crosses = (action: PlayerAction) => getPreview(action).events.some(e => e.type === 'BOSS_PHASE_SHIFT');
  const risky = danger && ranked.some(({ action }) => crosses(action));
  // 生存优先于规避首领转阶段：所有最终推荐统一经由含随机分支的 assessActionSurvival 核验，
  // 禁止未确认安全的随机操作凭启发式评分压过已确认安全的保命操作。
  const isProvenSafe = (action: PlayerAction) => {
    const s = getSurvival(action);
    return s.status === 'wins' || s.status === 'proven_safe';
  };
  const safe = (action: PlayerAction) => !crosses(action) && isProvenSafe(action);
  const findSurvivalRescue = (): { action: PlayerAction; mode: 'proven' | 'partial' | 'unproven' } | undefined => {
    const direct = ranked.find(({ action }) => {
      const s = getSurvival(action);
      return (s.status === 'wins' || s.status === 'proven_safe') && s.safeAfterAction;
    });
    if (direct) return { action: direct.action, mode: 'proven' };
    const recoverable = ranked.find(({ action }) => isProvenSafe(action));
    if (recoverable) return { action: recoverable.action, mode: 'proven' };
    if (endLoad?.lethal) {
      const partial = ranked.find(({ action }) => {
        const s = getSurvival(action);
        return s.status === 'lethal_risk' && s.hasSurvivalChance;
      });
      if (partial) return { action: partial.action, mode: 'partial' };
      const unproven = ranked.find(({ action }) => getSurvival(action).status === 'unproven');
      if (unproven) return { action: unproven.action, mode: 'unproven' };
    }
    return undefined;
  };
  const rescueReason = (mode: 'proven' | 'partial' | 'unproven', crossesBoss: boolean) => {
    if (mode === 'partial') return '直接结束回合必死，此操作虽含随机分支致死风险，但存在可生还分支，建议优先尝试。';
    if (mode === 'unproven') return '直接结束回合必死，当前无法穷举全部后续分支，此操作仅作为求生尝试。';
    return crossesBoss
      ? '直接结束回合会触发致死风险，即使会触发首领转阶段也应先用此操作降温保命。'
      : '结束回合会触发熔断致死，先按保命路线降低负载或叠甲存活。';
  };
  const provenBest = ranked.find(({ action, value }) => value > 0 && safe(action));
  const safeUnprovenFallback = !provenBest && !endTurnLethal && (state.load?.value ?? 0) < 8 && state.player.hp > 6
    ? ranked.find(({ action, value }) => value > 0 && !crosses(action) && getSurvival(action).status === 'unproven')
    : undefined;
  const best = provenBest ?? safeUnprovenFallback;
  if (risky) {
    const first = strongest(state.player.board.filter(u => !u.frozenTurns));
    const beforeFreeze = boss.phaseTwoStyle === 'deadlock_chains' && first && ranked.find(({ action }) =>
      action.type === 'ATTACK' && action.attackerUid === first.uid && safe(action));
    const preferred = (beforeFreeze || best)?.action;
    if (preferred) {
      const warning = phaseWarning(state).split('。')[0];
      const order = beforeFreeze ? '让它先攻击。' : '先处理当前场面。';
      return { kind: 'boss_hazard', action: preferred, reason: '降至 ' + threshold + ' 即转阶段。' + warning + '。' + order };
    }
    if (endTurnLethal) {
      const rescue = findSurvivalRescue();
      if (rescue) {
        return {
          kind: 'boss_hazard',
          action: rescue.action,
          reason: rescueReason(rescue.mode, true),
        };
      }
      return { kind: 'boss_hazard', action: { type: 'END_TURN' }, reason: endTurnRiskReason };
    }
    const warning = phaseWarning(state).split('。')[0];
    return { kind: 'boss_hazard', action: end.action, reason: '降至 ' + threshold + ' 即转阶段。' + warning + '。先停手，保留手牌。' };
  }
  if (!best) {
    if (endTurnLethal) {
      const rescue = findSurvivalRescue();
      if (rescue) {
        return {
          kind: 'boss_hazard',
          action: rescue.action,
          reason: rescueReason(rescue.mode, false),
        };
      }
      return { kind: 'boss_hazard', action: { type: 'END_TURN' }, reason: endTurnRiskReason };
    }
    return end;
  }
  const preview = getPreview(best.action);
  if (safeUnprovenFallback && best === safeUnprovenFallback) {
    return { kind: 'tactical', action: best.action, reason: '目标由随机效果决定，结算后再决定下一步。' };
  }
  const intent = getEnemyNextIntent(state);
  const mitigates = intent.kind === 'burst' && preview.events.some(e =>
    (e.type === 'UNIT_DIED' || e.type === 'UNIT_FROZEN') && e.side === 'enemy');
  return { kind: 'tactical', action: best.action, reason: (mitigates ? '对方场上伤害已足以致命。' : '') + reasonFor(state, best.action, preview) };
}
