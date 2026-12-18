import type { BattleState, GameEvent, Target } from '../engine/types';

/** 仅推进事件播放用的展示副本；规则结算始终来自 engine，最终由 finalState 校准。 */
export function applyViewEvent(state: BattleState, event: GameEvent): void {
  const unit = (uid: string) => state.player.board.find(u => u.uid === uid) ?? state.enemy.board.find(u => u.uid === uid);
  const setHp = (target: Target, hp: number) => {
    if (target.kind === 'hero') state[target.side].hp = hp;
    else { const found = unit(target.uid); if (found) found.health = hp; }
  };
  switch (event.type) {
    case 'TURN_START': {
      state.activeSide = event.side; state.turn = event.turn;
      const own = state[event.side]; own.energy = event.energy; own.maxEnergy = event.maxEnergy; own.lockedEnergyThisTurn = event.lockedEnergy;
      // TURN_START 的 lockedEnergy 已汇总透支债务，动画视图副本同步清零独立字段避免重复计数，最终由 finalState 校准。
      if (event.side === 'player' && state.coreRelic) state.coreRelic.overdraftLockedThisTurn = 0;
      own.cardsPlayedThisTurn = 0; own.heroPowerUsedThisTurn = false; own.heroPowerCooldownLeft = Math.max(0, own.heroPowerCooldownLeft - 1);
      for (const u of own.board) { u.summonedThisTurn = false; u.attacksRemaining = u.frozenTurns > 0 ? 0 : 1; }
      break;
    }
    case 'ENERGY_CHANGE': Object.assign(state[event.side], { energy: event.energy, maxEnergy: event.maxEnergy, lockedEnergyNextTurn: event.lockedNextTurn }); break;
    case 'CARD_DRAWN': {
      const own = state[event.side], drawn = own.deck.find(c => c.uid === event.cardUid);
      own.deck = own.deck.filter(c => c.uid !== event.cardUid);
      if (!own.hand.some(c => c.uid === event.cardUid)) own.hand.push(drawn ? { ...drawn } : { uid: event.cardUid, defId: event.defId }); break;
    }
    case 'CARD_PLAYED': state[event.side].cardsPlayedThisTurn++; state[event.side].hand = state[event.side].hand.filter(c => c.uid !== event.cardUid); break;
    case 'UNIT_SUMMONED': if (!unit(event.unit.uid)) state[event.side].board.push(structuredClone(event.unit)); break;
    case 'ATTACK_DECLARED': { const u = unit(event.attackerUid); if (u) u.attacksRemaining--; break; }
    case 'ARMOR_GAINED': state[event.side].armor = event.totalArmor; break;
    case 'DAMAGE_DEALT':
      if (event.target.kind === 'hero') {
        const own = state[event.target.side], absorbed = Math.max(0, event.amount - (own.hp - event.remainingHp));
        own.armor = Math.max(0, own.armor - absorbed);
      }
      setHp(event.target, event.remainingHp); break;
    case 'HEAL_APPLIED': setHp(event.target, event.remainingHp); break;
    case 'SHIELD_BROKEN': { const u = unit(event.unitUid); if (u) u.hasShield = false; break; }
    case 'UNIT_BUFFED': {
      const u = unit(event.unitUid); if (u) { u.attack += event.attackDelta; u.health += event.healthDelta; u.maxHealth += event.healthDelta; } break;
    }
    case 'UNIT_FROZEN': { const u = unit(event.unitUid); if (u) u.frozenTurns = Math.max(1, u.frozenTurns); break; }
    case 'UNIT_DIED': state[event.side].board = state[event.side].board.filter(u => u.uid !== event.unitUid); break;
    case 'UNIT_BOUNCED': state[event.owner].board = state[event.owner].board.filter(u => u.uid !== event.unitUid); break;
    case 'HERO_POWER_USED': state[event.side].heroPowerUsedThisTurn = true; state[event.side].heroPowerUsedThisBattle = true; break;
    case 'FATIGUE_DAMAGE': state[event.side].hp = event.remainingHp; break;
    case 'BOSS_PHASE_SHIFT': state.enemyPhaseTwoTriggered = true; break;
    case 'LOAD_CHANGED': if (state.load) state.load.value = event.after; break;
    case 'LOAD_CLASS_TRIGGERED': if (state.load) state.load.classBonusUsed = true; break;
    case 'LOAD_TRIPPED': if (state.load) state.load.value = event.loadAfter; break;
    case 'TRANSACTION_RESOLVED': if (state.load) state.load.pendingTransactions.shift(); break;
    case 'UNIT_STATE_CHANGED': {
      const u = unit(event.unitUid);
      if (u) {
        u.fsmState = event.to;
        if (event.to === 'ready') {
          u.hasShield = true;
          if (!u.keywords.includes('shield')) u.keywords.push('shield');
        }
      }
      break;
    }
    case 'BATTLE_ENDED': state.phase = 'ended'; state.winner = event.winner; break;
  }
}
