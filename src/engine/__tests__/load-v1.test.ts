import { describe, expect, it } from 'vitest';
import { advise } from '../advisor';
import { assessActionSurvival, chooseAiAction, findLethal, isDeterministicEndTurnWin, runAiTurn } from '../ai';
import { CARDS_BY_ID, getEffectiveCardDef, getUpgradeSummary } from '../cards';
import { analyzeDraftOption, computeManaCurve6 } from '../draftHints';
import { ENCOUNTERS, ENCOUNTERS_BY_ID } from '../encounters';
import { CLASS_LOAD_TRAIT_RULES } from '../load';
import {
  applyMulligan,
  canUsePower,
  createBattle,
  getLegalActions,
  previewAction,
  previewEndTurnLoadOutcome,
  reduceBattle,
} from '../reducer';
import { createSeededRng, deriveSeed } from '../random';
import { chooseMapNode, createNewRun, isRunState, resolveBattleOutcome, startCurrentBattle } from '../run';
import { CURRENT_RULES_VERSION, getRulesVersion, hasSystemLoad } from '../rules';
import { isBattleState } from '../snapshot';
import type { BattleState, BoardUnit, HeroClassId, PlayerAction, Target } from '../types';

function v1Fixture(options: {
  classId?: HeroClassId;
  relicIds?: string[];
  encounterId?: string;
  load?: number;
  energy?: number;
  hp?: number;
  armor?: number;
  enemyHp?: number;
} = {}): BattleState {
  const encounter = ENCOUNTERS_BY_ID[options.encounterId ?? 'enc_1_script'];
  const { state } = createBattle(encounter, {
    rulesVersion: 1,
    playerClassId: options.classId ?? 'concurrency',
    relicIds: options.relicIds ?? [],
    rng: createSeededRng(42),
  });
  state.mulliganDone = true;
  state.player.hand = [];
  state.player.board = [];
  state.enemy.board = [];
  state.player.energy = state.player.maxEnergy = options.energy ?? 10;
  if (options.hp !== undefined) state.player.hp = options.hp;
  if (options.armor !== undefined) state.player.armor = options.armor;
  if (options.enemyHp !== undefined) state.enemy.hp = options.enemyHp;
  if (options.load !== undefined && state.load) state.load.value = options.load;
  return state;
}

function giveHand(state: BattleState, defId: string, upgraded = false): string {
  const uid = `entity_${state.nextUid++}`;
  state.player.hand.push({ uid, defId, ...(upgraded ? { upgraded: true } : {}) });
  return uid;
}

function putUnit(state: BattleState, defId: string, owner: 'player' | 'enemy' = 'player', overrides: Partial<BoardUnit> = {}): BoardUnit {
  const rv = getRulesVersion(state);
  const def = getEffectiveCardDef(defId, !!overrides.upgraded, rv);
  const unit: BoardUnit = {
    uid: `entity_${state.nextUid++}`,
    defId,
    owner,
    ...(overrides.upgraded ? { upgraded: true } : {}),
    baseAttack: def.attack!,
    baseHealth: def.health!,
    attack: overrides.attack ?? def.attack!,
    health: overrides.health ?? def.health!,
    maxHealth: overrides.maxHealth ?? Math.max(overrides.health ?? def.health!, def.health!),
    keywords: [...def.keywords],
    hasShield: overrides.hasShield ?? def.keywords.includes('shield'),
    hasTaunt: overrides.hasTaunt ?? def.keywords.includes('taunt'),
    hasRush: overrides.hasRush ?? def.keywords.includes('rush'),
    summonedThisTurn: overrides.summonedThisTurn ?? false,
    attacksRemaining: overrides.attacksRemaining ?? (owner === 'player' ? 1 : 0),
    frozenTurns: overrides.frozenTurns ?? 0,
    auraAtkBonus: overrides.auraAtkBonus ?? 0,
    ...(def.passiveTrigger ? { passiveTrigger: def.passiveTrigger } : {}),
    ...(def.aura ? { allyAtkAura: def.aura.allyAtkBonus } : {}),
    ...(def.fsmEngine && hasSystemLoad(state) ? { fsmState: overrides.fsmState ?? 'idle' } : {}),
  };
  state[owner].board.push(unit);
  return unit;
}

function playCard(state: BattleState, defId: string, target?: Target, upgraded = false) {
  const cardUid = giveHand(state, defId, upgraded);
  return reduceBattle(state, { type: 'PLAY_CARD', cardUid, target }, createSeededRng(17));
}

describe('rules version, seed isolation, and legacy v0 compatibility', () => {
  it('derives deterministic namespace-isolated seeds', () => {
    const a = deriveSeed(7919, 'reward', 'node_1_0', 0);
    const b = deriveSeed(7919, 'reroll', 'node_1_0', 0);
    const c = deriveSeed(7919, 'relic', 'node_1_0', 0);
    const d = deriveSeed(7919, 'reward', 'node_1_0', 1);
    expect(a).toBe(deriveSeed(7919, 'reward', 'node_1_0', 0));
    expect(new Set([a, b, c, d]).size).toBe(4);
    expect(Number.isInteger(a) && a >= 0 && a <= 0xffffffff).toBe(true);
  });

  it('writes CURRENT_RULES_VERSION on new runs while preserving omitted rulesVersion as legacy 0', () => {
    const fresh = createNewRun(101);
    expect(fresh.rulesVersion).toBe(CURRENT_RULES_VERSION);
    expect(hasSystemLoad(fresh)).toBe(true);
    const freshBattle = startCurrentBattle(chooseMapNode(fresh, fresh.map.startNodeId)).state;
    expect(freshBattle.rulesVersion).toBe(CURRENT_RULES_VERSION);
    expect(freshBattle.load?.value).toBe(2);

    const v1Run = createNewRun(101, { rulesVersion: 1 });
    const legacy = structuredClone(v1Run);
    delete legacy.rulesVersion;
    expect(isRunState(legacy)).toBe(true);
    expect(getRulesVersion(legacy)).toBe(0);
    expect(hasSystemLoad(legacy)).toBe(false);
    const legacyBattle = startCurrentBattle(chooseMapNode(legacy, legacy.map.startNodeId)).state;
    expect(getRulesVersion(legacyBattle)).toBe(0);
    expect(legacyBattle.load).toBeUndefined();
    expect(isBattleState(legacyBattle)).toBe(true);
  });

  it('keeps v0 behavior untouched for all four reworked cards and respects rulesVersion in mana curve / draft analysis', () => {
    expect(CARDS_BY_ID.spell_idempotent_3.onPlayEffects).toEqual([{ type: 'draw', amount: 2 }, { type: 'gain_armor', amount: 4 }]);
    expect(getEffectiveCardDef('spell_idempotent_3', true, 0).onPlayEffects).toEqual([{ type: 'draw', amount: 2 }, { type: 'gain_armor', amount: 6 }]);
    expect(getEffectiveCardDef('spell_cas_buff_1', true, 0).cost).toBe(0);
    expect(getEffectiveCardDef('unit_fsm_dispatcher_5_4_5', false, 0).onPlayEffects).toHaveLength(2);
    expect(getEffectiveCardDef('spell_tcc_combo_5', false, 0).onPlayEffects).toHaveLength(3);

    // P1-05: rulesVersion flows through mana curve and draft option analysis.
    const upgradedCas = [{ uid: 'c1', defId: 'spell_cas_buff_1', upgraded: true }];
    expect(computeManaCurve6(upgradedCas, 0).avgCost).toBe(0);
    expect(computeManaCurve6(upgradedCas, 1).avgCost).toBe(1);
    expect(computeManaCurve6(upgradedCas, 1).bins[1].count).toBe(1);

    expect(analyzeDraftOption([], ['unit_fsm_dispatcher_5_4_5'], 'class_core', 0).synergyTag).toBe('铺场扩容');
    expect(analyzeDraftOption([], ['unit_fsm_dispatcher_5_4_5'], 'class_core', 1).synergyTag).not.toBe('铺场扩容');
    expect(analyzeDraftOption([], ['unit_fsm_dispatcher_5_4_5'], 'class_core', 1).synergyTag).toBe('破盾反击');
  });
});

describe('system load boundaries and settlement order', () => {
  it('starts at 2, adds +2 on play, -3 on hero power, -1 on normal end turn, and clamps to [0, 10]', () => {
    const state = v1Fixture({ load: 2 });
    const played = playCard(state, 'unit_rush_1_1');
    expect(played.state.load?.value).toBe(4);
    expect(played.events).toContainEqual({
      type: 'LOAD_CHANGED', before: 2, after: 4, delta: 2, source: 'unit_rush_1_1', reason: 'play_card',
    });

    const cooled = reduceBattle(played.state, { type: 'USE_HERO_POWER' });
    expect(cooled.state.load?.value).toBe(1);
    expect(cooled.events).toContainEqual({
      type: 'LOAD_CHANGED', before: 4, after: 1, delta: -3, source: 'hero_power', reason: 'hero_power',
    });

    const decayed = reduceBattle(cooled.state, { type: 'END_TURN' });
    expect(decayed.state.load?.value).toBe(0);

    // Clamping at 0: end turn at 0 stays 0, hero power at 1 clamps to 0.
    const low = v1Fixture({ load: 0 });
    const stayZero = reduceBattle(low, { type: 'END_TURN' });
    expect(stayZero.state.load?.value).toBe(0);
    expect(stayZero.events.some(e => e.type === 'LOAD_CHANGED')).toBe(false);
  });

  it('keeps load unchanged on attack, enemy actions, token summons, relics, and mulligan', () => {
    const created = createBattle(ENCOUNTERS[0], { rulesVersion: 1, rng: createSeededRng(7) });
    expect(created.state.load?.value).toBe(2);
    const mulliganed = applyMulligan(created.state, [created.state.player.hand[0].uid]);
    expect(mulliganed.state.load?.value).toBe(2);

    const state = v1Fixture({ load: 5 });
    const attacker = putUnit(state, 'unit_van_2_3', 'player', { attacksRemaining: 1 });
    const attacked = reduceBattle(state, { type: 'ATTACK', attackerUid: attacker.uid, target: { kind: 'hero', side: 'enemy' } });
    expect(attacked.state.load?.value).toBe(5);

    const ended = reduceBattle(attacked.state, { type: 'END_TURN' });
    expect(ended.state.load?.value).toBe(4);
    const afterEnemy = runAiTurn(ended.state, createSeededRng(9));
    expect(afterEnemy.state.load?.value).toBe(4);
  });

  it('allows playing cards at load 10 to finish lethal or cool down before ending turn', () => {
    const lethal = v1Fixture({ load: 10, enemyHp: 2 });
    const res = playCard(lethal, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' });
    expect(res.state.phase).toBe('ended');
    expect(res.state.winner).toBe('player');
    expect(res.events.some(e => e.type === 'LOAD_TRIPPED')).toBe(false);

    const cool = v1Fixture({ load: 10 });
    const afterPower = reduceBattle(cool, { type: 'USE_HERO_POWER' });
    expect(afterPower.state.load?.value).toBe(7);
    const ended = reduceBattle(afterPower.state, { type: 'END_TURN' });
    expect(ended.state.load?.value).toBe(6);
    expect(ended.events.some(e => e.type === 'LOAD_TRIPPED')).toBe(false);
  });

  it('triggers meltdown at load 10 on end turn: deals 3 damage, resets to 2, respects armor, cheat death, and lethal stop', () => {
    const armored = v1Fixture({ load: 10, hp: 20, armor: 2 });
    const r1 = reduceBattle(armored, { type: 'END_TURN' });
    expect(r1.state.load?.value).toBe(2);
    expect(r1.state.player).toMatchObject({ armor: 0, hp: 19 });
    expect(r1.events).toContainEqual({ type: 'LOAD_TRIPPED', damage: 3, loadBefore: 10, loadAfter: 2 });

    const saved = v1Fixture({ load: 10, hp: 2, armor: 0, relicIds: ['relic_cheat_death'] });
    const r2 = reduceBattle(saved, { type: 'END_TURN' });
    expect(r2.state.phase).toBe('playing');
    expect(r2.state.cheatDeathUsed).toBe(true);
    expect(r2.state.player.hp).toBe(1);
    expect(r2.state.player.board).toHaveLength(2);
    expect(r2.state.load?.value).toBe(2);

    const fatal = v1Fixture({ load: 10, hp: 3, armor: 0 });
    const r3 = reduceBattle(fatal, { type: 'END_TURN' });
    expect(r3.state.phase).toBe('ended');
    expect(r3.state.winner).toBe('enemy');
    expect(r3.state.activeSide).toBe('player');
    expect(r3.events.some(e => e.type === 'TURN_START' && e.side === 'enemy')).toBe(false);
  });
});

describe('three class load traits and concurrency full-board hero power', () => {
  it('triggers concurrency High Throughput once per turn at 6..9 and allows temporary energy above maxEnergy', () => {
    const state = v1Fixture({ classId: 'concurrency', load: 5, energy: 10 });
    const r1 = playCard(state, 'unit_rush_1_1'); // cost 1 -> energy 9, load 7 -> +1 energy -> 10
    expect(r1.state.load?.value).toBe(7);
    expect(r1.state.load?.classBonusUsed).toBe(true);
    expect(r1.state.player.energy).toBe(10);
    expect(r1.events).toContainEqual({ type: 'LOAD_CLASS_TRIGGERED', classId: 'concurrency', loadValue: 7 });

    // 0-cost play exceeding maxEnergy
    const over = v1Fixture({ classId: 'concurrency', load: 5, energy: 10 });
    const rOver = playCard(over, 'spell_pipeline_zero_0');
    expect(rOver.state.player.energy).toBe(11);

    // Second play in same turn does not trigger again.
    const r2 = playCard(r1.state, 'unit_rush_1_1');
    expect(r2.events.some(e => e.type === 'LOAD_CLASS_TRIGGERED')).toBe(false);
  });

  it('triggers resilience Circuit Guard once per turn, adds +1 damage only when shield broken this turn, and ignores spell damage bonus', () => {
    const state = v1Fixture({ classId: 'resilience', load: 4, relicIds: ['relic_spell_damage_plus_1'] });
    const r1 = playCard(state, 'unit_rush_1_1'); // load 6, no shield broken
    expect(r1.state.player.armor).toBe(1);
    expect(r1.state.enemy.hp).toBe(state.enemy.hp);

    const broken = v1Fixture({ classId: 'resilience', load: 4, relicIds: ['relic_spell_damage_plus_1'] });
    broken.player.shieldBrokenThisTurn = true;
    const r2 = playCard(broken, 'unit_rush_1_1');
    expect(r2.state.player.armor).toBe(1);
    expect(r2.state.enemy.hp).toBe(broken.enemy.hp - 1);
  });

  it('triggers ops Fault Backfeed only when an enemy unit is frozen, preserves trigger otherwise, and triggers Boss Phase 2 cleanly', () => {
    const noFreeze = v1Fixture({ classId: 'ops', load: 4, relicIds: ['relic_spell_damage_plus_1'] });
    const foe = putUnit(noFreeze, 'enemy_full_scan_2_1_4', 'enemy');
    const r1 = playCard(noFreeze, 'unit_rush_1_1'); // load 6, enemy not frozen -> preserved
    expect(r1.state.load?.classBonusUsed).toBe(false);
    expect(r1.state.load?.value).toBe(6);

    const r2 = playCard(r1.state, 'spell_debuff_draw_1', { kind: 'unit', uid: foe.uid }); // load 8, freezes foe -> triggers ops (-2 load -> 6, 2 dmg)
    expect(r2.state.load?.classBonusUsed).toBe(true);
    expect(r2.state.load?.value).toBe(6);
    expect(r2.state.enemy.hp).toBe(noFreeze.enemy.hp - 2);
    expect(r2.events).toContainEqual({ type: 'LOAD_CLASS_TRIGGERED', classId: 'ops', loadValue: 8 });

    // Boss phase shift triggered by ops class load damage
    const boss = v1Fixture({ classId: 'ops', encounterId: 'enc_5_spike', load: 6, enemyHp: 19 });
    putUnit(boss, 'enemy_full_scan_2_1_4', 'enemy', { frozenTurns: 1 });
    const rBoss = playCard(boss, 'unit_rush_1_1');
    expect(rBoss.state.enemyPhaseTwoTriggered).toBe(true);
    expect(rBoss.events.some(e => e.type === 'BOSS_PHASE_SHIFT')).toBe(true);
  });

  it('enables concurrency hero power on a full board only when load >= 6, cooling -3 and buffing leftmost ally +1 atk', () => {
    const low = v1Fixture({ classId: 'concurrency', load: 5 });
    for (let i = 0; i < 5; i++) putUnit(low, 'unit_rush_1_1');
    expect(canUsePower(low)).toBe(false);

    const high = v1Fixture({ classId: 'concurrency', load: 6 });
    for (let i = 0; i < 5; i++) putUnit(high, 'unit_rush_1_1');
    expect(canUsePower(high)).toBe(true);
    const leftmostAtk = high.player.board[0].attack;
    const res = reduceBattle(high, { type: 'USE_HERO_POWER' });
    expect(res.state.load?.value).toBe(3);
    expect(res.state.player.board).toHaveLength(5);
    expect(res.state.player.board[0].attack).toBe(leftmostAtk + 1);
  });
});

describe('reworked card 1: spell_idempotent_3', () => {
  it('1. base draws 2, grants 2 armor, and activates idempotent flag', () => {
    const state = v1Fixture({ load: 2 });
    const r = playCard(state, 'spell_idempotent_3');
    expect(r.state.player.hand).toHaveLength(2);
    expect(r.state.player.armor).toBe(2);
    expect(r.state.load?.idempotentActive).toBe(true);
  });

  it('2. pays its own +2 base load before activating on first play', () => {
    const state = v1Fixture({ load: 2 });
    const r = playCard(state, 'spell_idempotent_3');
    expect(r.state.load?.value).toBe(4);
    expect(r.state.load?.playedDefIds).toContain('spell_idempotent_3');
  });

  it('3. exempts repeat play of same-name cards (including normal + upgraded sharing defId)', () => {
    const state = v1Fixture({ load: 0 });
    const r1 = playCard(state, 'spell_idempotent_3'); // load 2
    const r2 = playCard(r1.state, 'unit_rush_1_1'); // first copy -> load 4
    const r3 = playCard(r2.state, 'unit_rush_1_1', undefined, true); // upgraded same defId -> load 4!
    expect(r2.state.load?.value).toBe(4);
    expect(r3.state.load?.value).toBe(4);
  });

  it('4. honors cards played earlier in the turn before spell_idempotent_3 was cast', () => {
    const state = v1Fixture({ load: 0 });
    const r1 = playCard(state, 'unit_rush_1_1'); // load 2, playedDefIds: [unit_rush_1_1]
    const r2 = playCard(r1.state, 'spell_idempotent_3'); // load 4, idempotentActive: true
    const r3 = playCard(r2.state, 'unit_rush_1_1'); // repeat -> load stays 4
    expect(r3.state.load?.value).toBe(4);
  });

  it('5. second spell_idempotent_3 in the same turn pays 0 base load and refreshes the flag', () => {
    const state = v1Fixture({ load: 0 });
    const r1 = playCard(state, 'spell_idempotent_3'); // load 2
    const r2 = playCard(r1.state, 'spell_idempotent_3'); // repeat -> load 2
    expect(r2.state.load?.value).toBe(2);
    expect(r2.state.load?.idempotentActive).toBe(true);
  });

  it('6. upgraded version additionally lowers load by 2', () => {
    const state = v1Fixture({ load: 4 });
    const r1 = playCard(state, 'spell_idempotent_3', undefined, true); // +2 then -2 => 4
    expect(r1.state.load?.value).toBe(4);
    const r2 = playCard(r1.state, 'spell_idempotent_3', undefined, true); // +0 then -2 => 2
    expect(r2.state.load?.value).toBe(2);
  });

  it('7. resets idempotentActive and playedDefIds on next player turn', () => {
    const state = v1Fixture({ load: 2 });
    const r1 = playCard(state, 'spell_idempotent_3');
    const afterPlayerEnd = reduceBattle(r1.state, { type: 'END_TURN' }).state;
    const nextTurn = runAiTurn(afterPlayerEnd, createSeededRng(5)).state;
    expect(nextTurn.load?.idempotentActive).toBe(false);
    expect(nextTurn.load?.playedDefIds).toEqual([]);
  });

  it('8. still charges +2 base load for the first copy of a new card name after activation', () => {
    const state = v1Fixture({ load: 0 });
    const r1 = playCard(state, 'spell_idempotent_3'); // load 2
    const r2 = playCard(r1.state, 'unit_taunt_1_3'); // first copy -> load 4
    expect(r2.state.load?.value).toBe(4);
  });
});

describe('reworked card 2: spell_tcc_combo_5', () => {
  it('1. deals 2 AOE (3 upgraded) immediately and queues a pending transaction', () => {
    const base = v1Fixture({ load: 2 });
    const foe1 = putUnit(base, 'enemy_full_scan_2_1_4', 'enemy');
    const r1 = playCard(base, 'spell_tcc_combo_5');
    expect(r1.state.enemy.board.find(u => u.uid === foe1.uid)?.health).toBe(2);
    expect(r1.state.load?.pendingTransactions).toEqual([{ upgraded: false }]);

    const up = v1Fixture({ load: 2 });
    const foe2 = putUnit(up, 'enemy_full_scan_2_1_4', 'enemy');
    const r2 = playCard(up, 'spell_tcc_combo_5', undefined, true);
    expect(r2.state.enemy.board.find(u => u.uid === foe2.uid)?.health).toBe(1);
    expect(r2.state.load?.pendingTransactions).toEqual([{ upgraded: true }]);
  });

  it('2. commits at end turn when load < 10 and buffs all allies +1/+1', () => {
    const state = v1Fixture({ load: 2 });
    const ally = putUnit(state, 'unit_van_2_3');
    const r1 = playCard(state, 'spell_tcc_combo_5');
    const r2 = reduceBattle(r1.state, { type: 'END_TURN' });
    expect(r2.events).toContainEqual({ type: 'TRANSACTION_RESOLVED', outcome: 'commit', upgraded: false, loadValue: 4 });
    expect(r2.state.player.board.find(u => u.uid === ally.uid)).toMatchObject({ attack: 3, health: 4 });
  });

  it('3. upgraded commit buffs all allies +2/+1', () => {
    const state = v1Fixture({ load: 2 });
    const ally = putUnit(state, 'unit_van_2_3');
    const r1 = playCard(state, 'spell_tcc_combo_5', undefined, true);
    const r2 = reduceBattle(r1.state, { type: 'END_TURN' });
    expect(r2.state.player.board.find(u => u.uid === ally.uid)).toMatchObject({ attack: 4, health: 4 });
  });

  it('4. cancels at load 10: skips ally buff and grants 3 armor', () => {
    const state = v1Fixture({ load: 8, hp: 20, armor: 0 });
    const ally = putUnit(state, 'unit_van_2_3');
    const r1 = playCard(state, 'spell_tcc_combo_5'); // load 10
    const r2 = reduceBattle(r1.state, { type: 'END_TURN' });
    expect(r2.events).toContainEqual({ type: 'TRANSACTION_RESOLVED', outcome: 'cancel', upgraded: false, loadValue: 10 });
    expect(r2.state.player.board.find(u => u.uid === ally.uid)).toMatchObject({ attack: 2, health: 3 });
  });

  it('5. cancelled TCC 3 armor fully absorbs the same-turn meltdown 3 damage', () => {
    const state = v1Fixture({ load: 8, hp: 20, armor: 0 });
    const r1 = playCard(state, 'spell_tcc_combo_5');
    const r2 = reduceBattle(r1.state, { type: 'END_TURN' });
    expect(r2.state.player.hp).toBe(20);
    expect(r2.state.player.armor).toBe(0);
    expect(r2.state.load?.value).toBe(2);
  });

  it('6. resolves multiple queued transactions in play order using a single load snapshot', () => {
    const state = v1Fixture({ load: 2 });
    const ally = putUnit(state, 'unit_van_2_3');
    const r1 = playCard(state, 'spell_tcc_combo_5', undefined, false);
    const r2 = playCard(r1.state, 'spell_tcc_combo_5', undefined, true);
    const r3 = reduceBattle(r2.state, { type: 'END_TURN' });
    const txEvents = r3.events.filter(e => e.type === 'TRANSACTION_RESOLVED');
    expect(txEvents).toEqual([
      { type: 'TRANSACTION_RESOLVED', outcome: 'commit', upgraded: false, loadValue: 6 },
      { type: 'TRANSACTION_RESOLVED', outcome: 'commit', upgraded: true, loadValue: 6 },
    ]);
    expect(r3.state.player.board.find(u => u.uid === ally.uid)).toMatchObject({ attack: 5, health: 5 });
  });

  it('7. discards pending transactions immediately if the battle ends before end turn', () => {
    const state = v1Fixture({ load: 2, enemyHp: 2 });
    const r1 = playCard(state, 'spell_tcc_combo_5');
    const r2 = playCard(r1.state, 'spell_dmg_1_2', { kind: 'hero', side: 'enemy' });
    expect(r2.state.phase).toBe('ended');
    expect(r2.state.load?.pendingTransactions).toEqual([]);
    expect(r2.events.some(e => e.type === 'TRANSACTION_RESOLVED')).toBe(false);
  });

  it('8. cancelled TCC armor resolves before end-of-turn relics like relic_armor_forge_coil', () => {
    const state = v1Fixture({ load: 8, armor: 1, relicIds: ['relic_armor_forge_coil'] });
    const r1 = playCard(state, 'spell_tcc_combo_5'); // load 10, armor 1
    const r2 = reduceBattle(r1.state, { type: 'END_TURN' }, createSeededRng(3));
    // Cancel adds +3 armor -> 4 >= 4 -> relic_armor_forge_coil fires before meltdown reduces armor!
    expect(r2.events.some(e => e.type === 'RELIC_TRIGGERED' && e.relicId === 'relic_armor_forge_coil')).toBe(true);
    expect(r2.state.player.hp).toBe(30);
    expect(r2.state.player.armor).toBe(1);
  });
});

describe('reworked card 3: spell_cas_buff_1', () => {
  it('1. grants +2 attack and shield when target current attack equals baseAttack', () => {
    const state = v1Fixture({ load: 2 });
    const ally = putUnit(state, 'unit_van_2_3');
    const r = playCard(state, 'spell_cas_buff_1', { kind: 'unit', uid: ally.uid });
    expect(r.state.player.board[0]).toMatchObject({ attack: 4, health: 3, hasShield: true });
    expect(r.state.load?.value).toBe(4);
  });

  it('2. upgraded success grants +2/+1 and shield while staying 1 cost', () => {
    expect(getEffectiveCardDef('spell_cas_buff_1', true, 1).cost).toBe(1);
    const state = v1Fixture({ load: 2 });
    const ally = putUnit(state, 'unit_van_2_3');
    const r = playCard(state, 'spell_cas_buff_1', { kind: 'unit', uid: ally.uid }, true);
    expect(r.state.player.board[0]).toMatchObject({ attack: 4, health: 4, hasShield: true });
  });

  it('3. shield remains boolean and never stacks when target already has shield', () => {
    const state = v1Fixture({ load: 2 });
    const ally = putUnit(state, 'unit_shield_2_2');
    const r = playCard(state, 'spell_cas_buff_1', { kind: 'unit', uid: ally.uid });
    expect(r.state.player.board[0].hasShield).toBe(true);
    expect(r.state.player.board[0].keywords.filter(k => k === 'shield')).toHaveLength(1);
  });

  it('4. fails verification when buffed by an attack aura: +1 attack and -2 load', () => {
    const state = v1Fixture({ load: 6 });
    const ally = putUnit(state, 'unit_van_2_3', 'player', { attack: 3, auraAtkBonus: 1 });
    const r = playCard(state, 'spell_cas_buff_1', { kind: 'unit', uid: ally.uid });
    // +2 play load (8) then -2 fail reduction (6) -> triggers class trait or stays 6
    expect(r.state.player.board[0]).toMatchObject({ attack: 4, hasShield: false });
    expect(r.state.load?.value).toBe(6);
  });

  it('5. upgraded fail branch grants +1 attack and reduces load by 3', () => {
    const state = v1Fixture({ load: 8 });
    const ally = putUnit(state, 'unit_van_2_3', 'player', { attack: 4 });
    const r = playCard(state, 'spell_cas_buff_1', { kind: 'unit', uid: ally.uid }, true); // +2 -> 10, -3 -> 7
    expect(r.state.player.board[0]).toMatchObject({ attack: 5, health: 3, hasShield: false });
    expect(r.state.load?.value).toBe(7);
  });

  it('6. compares against permanently upgraded baseAttack for upgraded units', () => {
    const state = v1Fixture({ load: 2 });
    const upAlly = putUnit(state, 'unit_van_2_3', 'player', { upgraded: true });
    expect(upAlly.baseAttack).toBe(3);
    expect(upAlly.attack).toBe(3);
    const r = playCard(state, 'spell_cas_buff_1', { kind: 'unit', uid: upAlly.uid });
    expect(r.state.player.board[0]).toMatchObject({ attack: 5, hasShield: true });
  });

  it('7. previewAction emits exact card_effect LOAD_CHANGED delta clamped at 0 when verification fails at load 0', () => {
    const state = v1Fixture({ load: 0 });
    const buffed = putUnit(state, 'unit_van_2_3', 'player', { attack: 4 });
    const cardUid = giveHand(state, 'spell_cas_buff_1', true);

    const preview = previewAction(state, { type: 'PLAY_CARD', cardUid, target: { kind: 'unit', uid: buffed.uid } });
    expect(preview.random).toBe(false);
    if (!preview.random) {
      expect(preview.state.load?.value).toBe(0);
      const cardDropEvent = preview.events.find(e => e.type === 'LOAD_CHANGED' && e.reason === 'card_effect');
      expect(cardDropEvent).toEqual({
        type: 'LOAD_CHANGED', before: 2, after: 0, delta: -2, source: 'spell_cas_buff_1', reason: 'card_effect',
      });
    }
  });

  it('8. rejects non-ally or missing targets cleanly', () => {
    const state = v1Fixture({ load: 2 });
    const foe = putUnit(state, 'enemy_full_scan_2_1_4', 'enemy');
    const cardUid = giveHand(state, 'spell_cas_buff_1');
    expect(() => reduceBattle(state, { type: 'PLAY_CARD', cardUid })).toThrow();
    expect(() => reduceBattle(state, { type: 'PLAY_CARD', cardUid, target: { kind: 'unit', uid: foe.uid } })).toThrow();
  });
});

describe('reworked card 4: unit_fsm_dispatcher_5_4_5', () => {
  it('1. base is 5-cost 4/5 entering idle; upgraded is 5-cost 4/6', () => {
    const baseDef = getEffectiveCardDef('unit_fsm_dispatcher_5_4_5', false, 1);
    const upDef = getEffectiveCardDef('unit_fsm_dispatcher_5_4_5', true, 1);
    expect(baseDef).toMatchObject({ cost: 5, attack: 4, health: 5, fsmEngine: true });
    expect(upDef).toMatchObject({ cost: 5, attack: 4, health: 6, fsmEngine: true });
    expect(getUpgradeSummary('unit_fsm_dispatcher_5_4_5', 1)).toMatchObject({ attackDelta: 0, healthDelta: 1 });

    const state = v1Fixture({ load: 0 });
    const r = playCard(state, 'unit_fsm_dispatcher_5_4_5');
    expect(r.state.player.board[0]).toMatchObject({ fsmState: 'idle', hasShield: false });
  });

  it('2. entry play itself pushing load into 6..9 immediately transitions idle -> ready and grants shield', () => {
    const state = v1Fixture({ load: 4 });
    const r = playCard(state, 'unit_fsm_dispatcher_5_4_5'); // load 6
    expect(r.state.player.board[0]).toMatchObject({ fsmState: 'ready', hasShield: true });
    expect(r.events).toContainEqual({
      type: 'UNIT_STATE_CHANGED', unitUid: r.state.player.board[0].uid, defId: 'unit_fsm_dispatcher_5_4_5', from: 'idle', to: 'ready',
    });
  });

  it('3. advances at most one state per check (entering at load 10 stays idle)', () => {
    const state = v1Fixture({ load: 8 });
    const r = playCard(state, 'unit_fsm_dispatcher_5_4_5'); // load 10 -> not 6..9 -> stays idle
    expect(r.state.player.board[0]).toMatchObject({ fsmState: 'idle', hasShield: false });
  });

  it('4. ready unit seeing load 10 after a play transitions to completed and reduces load by 3', () => {
    const state = v1Fixture({ load: 8 });
    const fsm = putUnit(state, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'ready', hasShield: true });
    const r = playCard(state, 'unit_rush_1_1'); // load 10 -> FSM completes -> load 7
    expect(r.state.player.board.find(u => u.uid === fsm.uid)?.fsmState).toBe('completed');
    expect(r.state.load?.value).toBe(7);
    expect(r.events).toContainEqual({
      type: 'UNIT_STATE_CHANGED', unitUid: fsm.uid, defId: 'unit_fsm_dispatcher_5_4_5', from: 'ready', to: 'completed',
    });
  });

  it('5. upgraded completion additionally provides 2 hero armor', () => {
    const state = v1Fixture({ load: 8, armor: 0 });
    putUnit(state, 'unit_fsm_dispatcher_5_4_5', 'player', { upgraded: true, fsmState: 'ready', hasShield: true });
    const r = playCard(state, 'unit_rush_1_1');
    expect(r.state.load?.value).toBe(7);
    expect(r.state.player.armor).toBe(2);
  });

  it('6. multiple ready engines check left-to-right on live load; only the first triggers when load drops below 10', () => {
    const state = v1Fixture({ load: 8 });
    const left = putUnit(state, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'ready', hasShield: true });
    const right = putUnit(state, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'ready', hasShield: true });
    const r = playCard(state, 'unit_rush_1_1');
    expect(r.state.player.board.find(u => u.uid === left.uid)?.fsmState).toBe('completed');
    expect(r.state.player.board.find(u => u.uid === right.uid)?.fsmState).toBe('ready');
    expect(r.state.load?.value).toBe(7);
  });

  it('7. FSM cooling from 10 -> 7 happens before class load trait check, unlocking high-load bonus in the same action', () => {
    const state = v1Fixture({ classId: 'concurrency', load: 8, energy: 5 });
    putUnit(state, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'ready', hasShield: true });
    const r = playCard(state, 'unit_rush_1_1'); // cost 1 -> energy 4, load 10 -> FSM -3 -> load 7 -> concurrency +1 energy -> 5
    expect(r.state.load?.value).toBe(7);
    expect(r.state.load?.classBonusUsed).toBe(true);
    expect(r.state.player.energy).toBe(5);
  });

  it('8. completed stays completed on board, and bouncing + replaying resets to a fresh idle instance', () => {
    const state = v1Fixture({ load: 8 });
    const fsm = putUnit(state, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'completed' });
    const rStay = playCard(state, 'unit_rush_1_1');
    expect(rStay.state.player.board.find(u => u.uid === fsm.uid)?.fsmState).toBe('completed');
    expect(rStay.state.load?.value).toBe(10);

    const bounced = playCard(rStay.state, 'spell_bounce_1', { kind: 'unit', uid: fsm.uid });
    const returned = bounced.state.player.hand.find(c => c.defId === 'unit_fsm_dispatcher_5_4_5')!;
    bounced.state.load!.value = 0;
    const replayed = reduceBattle(bounced.state, { type: 'PLAY_CARD', cardUid: returned.uid });
    expect(replayed.state.player.board.find(u => u.defId === 'unit_fsm_dispatcher_5_4_5')?.fsmState).toBe('idle');
  });
});

describe('snapshot roundtrip, AI/advisor load awareness, and 100% preview consistency', () => {
  it('roundtrips load 6/9/10, pending transactions, and all 3 FSM states and rejects malformed or inconsistent load snapshots', () => {
    for (const loadVal of [6, 9, 10]) {
      const state = v1Fixture({ load: loadVal });
      state.player.cardsPlayedThisBattle = 3;
      state.player.cardsPlayedThisTurn = 3;
      state.player.spellsPlayedThisTurn = 2;
      state.load!.idempotentActive = true;
      state.load!.playedDefIds = ['spell_idempotent_3', 'spell_tcc_combo_5'];
      state.load!.pendingTransactions = [{ upgraded: false }, { upgraded: true }];
      putUnit(state, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'idle' });
      putUnit(state, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'ready', hasShield: true });
      putUnit(state, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'completed' });
      expect(isBattleState(JSON.parse(JSON.stringify(state)))).toBe(true);
    }

    const base = v1Fixture({ load: 6 });
    const bad: unknown[] = [
      { ...base, load: undefined },
      { ...base, load: { ...base.load!, value: 11 } },
      { ...base, load: { ...base.load!, value: -1 } },
      { ...base, rulesVersion: 0, load: base.load },
      { ...base, rulesVersion: 99 },
      { ...base, load: { ...base.load!, playedDefIds: ['not_a_card'] } },
      { ...base, load: { ...base.load!, pendingTransactions: [{ upgraded: 'yes' }] } },
      // P2-01 cross-field invariants: 50 forged transactions with 0 cards played, duplicate playedDefIds, mismatched idempotentActive, enemy-turn pending tx.
      { ...base, load: { ...base.load!, pendingTransactions: Array.from({ length: 50 }, () => ({ upgraded: false })) } },
      { ...base, player: { ...base.player, cardsPlayedThisBattle: 2, cardsPlayedThisTurn: 2 }, load: { ...base.load!, playedDefIds: ['unit_rush_1_1', 'unit_rush_1_1'] } },
      { ...base, load: { ...base.load!, idempotentActive: true, playedDefIds: [] } },
      { ...base, activeSide: 'enemy', player: { ...base.player, cardsPlayedThisBattle: 1, cardsPlayedThisTurn: 1, spellsPlayedThisTurn: 1 }, load: { ...base.load!, playedDefIds: ['spell_tcc_combo_5'], pendingTransactions: [{ upgraded: false }] } },
    ];
    for (const item of bad) expect(isBattleState(item)).toBe(false);

    const badFsm = v1Fixture({ load: 6 });
    const u = putUnit(badFsm, 'unit_fsm_dispatcher_5_4_5', 'player');
    (u as unknown as Record<string, unknown>).fsmState = 'broken';
    expect(isBattleState(badFsm)).toBe(false);
  });

  it('P0-01: accurately previews full end-turn chains across single-target coil+phase2 lethal, multi-target branch lethal, coil boss kill, and cheat death', () => {
    // 1. Single-target coil + Abyss Boss phase2 recoil -> deterministic meltdown death (never falsely safe!).
    const single = v1Fixture({
      classId: 'resilience',
      encounterId: 'enc_boss_abyss',
      hp: 2,
      armor: 1,
      load: 8,
      energy: 5,
      enemyHp: 22,
      relicIds: ['relic_armor_forge_coil'],
    });
    single.enemyPhaseTwoHpThreshold = 21;
    const afterTcc = playCard(single, 'spell_tcc_combo_5').state;
    expect(afterTcc.load?.value).toBe(10);
    const singleOutcome = previewEndTurnLoadOutcome(afterTcc)!;
    expect(singleOutcome.uncertain).toBe(false);
    expect(singleOutcome.lethal).toBe(true);
    expect(singleOutcome.possibleLethal).toBe(true);
    expect(singleOutcome.armorAbsorbed).toBe(1);
    expect(singleOutcome.hpLoss).toBe(2);
    expect(reduceBattle(afterTcc, { type: 'END_TURN' }, () => 0).state.winner).toBe('enemy');
    expect(reduceBattle(afterTcc, { type: 'END_TURN' }, () => 0.95).state.winner).toBe('enemy');

    // 2. Multi-target coil (1 enemy unit + Boss 22 HP) -> branch 0 kills player, branch 1 survives -> uncertain + possibleLethal!
    const multi = structuredClone(afterTcc);
    putUnit(multi, 'enemy_full_scan_2_1_4', 'enemy');
    const multiOutcome = previewEndTurnLoadOutcome(multi)!;
    expect(multiOutcome.uncertain).toBe(true);
    expect(multiOutcome.lethal).toBe(false);
    expect(multiOutcome.possibleLethal).toBe(true);
    expect(multiOutcome.minHpLoss).toBe(0);
    expect(multiOutcome.maxHpLoss).toBe(2);
    expect(reduceBattle(multi, { type: 'END_TURN' }, () => 0).state.winner).toBe('enemy');
    expect(reduceBattle(multi, { type: 'END_TURN' }, () => 0.95).state.winner).toBeNull();

    // 3. Coil kills Boss before meltdown -> enemyDefeated: true, lethal: false!
    const bossKill = v1Fixture({
      classId: 'resilience',
      encounterId: 'enc_boss_abyss',
      hp: 1,
      armor: 4,
      load: 10,
      enemyHp: 3,
      relicIds: ['relic_armor_forge_coil'],
    });
    const killOutcome = previewEndTurnLoadOutcome(bossKill)!;
    expect(killOutcome.uncertain).toBe(false);
    expect(killOutcome.enemyDefeated).toBe(true);
    expect(killOutcome.lethal).toBe(false);
    expect(killOutcome.possibleLethal).toBe(false);
    expect(killOutcome.hpLoss).toBe(0);
    expect(reduceBattle(bossKill, { type: 'END_TURN' }).state.winner).toBe('player');

    // 4. Cheat death triggers on meltdown -> cheatDeathTriggered: true, lethal: false, hpLoss: 0!
    const cheat = v1Fixture({
      hp: 1,
      armor: 0,
      load: 10,
      relicIds: ['relic_cheat_death'],
    });
    const cheatOutcome = previewEndTurnLoadOutcome(cheat)!;
    expect(cheatOutcome.uncertain).toBe(false);
    expect(cheatOutcome.cheatDeathTriggered).toBe(true);
    expect(cheatOutcome.lethal).toBe(false);
    expect(cheatOutcome.hpLoss).toBe(0);
    expect(cheatOutcome.armorAbsorbed).toBe(0);
    const cheatActual = reduceBattle(cheat, { type: 'END_TURN' });
    expect(cheatActual.state.player.hp).toBe(1);
    expect(cheatActual.state.cheatDeathUsed).toBe(true);
  });

  it('P1-01: advisor prioritizes survival over boss phase avoidance and never claims lethal across enemy turn', () => {
    // Repro A: Ops 3 HP, load 10, 2 energy, Deadlock Boss 18 HP (phase2 at 17), no hand -> USE_HERO_POWER survives while END_TURN dies!
    const rescueState = v1Fixture({
      classId: 'ops',
      encounterId: 'enc_boss_deadlock',
      hp: 3,
      armor: 0,
      load: 10,
      energy: 2,
      enemyHp: 18,
    });
    rescueState.enemyPhaseTwoHpThreshold = 17;
    const rescueAdvice = advise(rescueState)!;
    expect(rescueAdvice.action).toEqual({ type: 'USE_HERO_POWER' });
    const afterPower = reduceBattle(rescueState, rescueAdvice.action).state;
    expect(afterPower.player.hp).toBe(1);
    expect(afterPower.load?.value).toBe(7);
    expect(reduceBattle(afterPower, { type: 'END_TURN' }).state.winner).toBeNull();

    // Repro B: 1 HP, enemy 2 HP empty deck/hand with attacker -> must NOT claim multi-step lethal across enemy turn!
    const crossTurn = v1Fixture({
      hp: 1,
      load: 2,
      energy: 2,
      enemyHp: 2,
    });
    crossTurn.player.heroPowerUsedThisTurn = true;
    crossTurn.enemy.deck = [];
    crossTurn.enemy.hand = [];
    putUnit(crossTurn, 'enemy_full_scan_2_1_4', 'enemy', { attacksRemaining: 1 });
    giveHand(crossTurn, 'unit_van_2_3');
    const crossAdvice = advise(crossTurn)!;
    expect(crossAdvice.kind).not.toBe('lethal');
  });

  it('P1-02: AI hides unknown deck order in decisions and finds FSM + class load combo lethal', () => {
    // Repro A: swapping top 2 unknown deck cards must not alter chooseAiAction.
    const a = v1Fixture({ classId: 'ops', load: 1, energy: 3, enemyHp: 4 });
    a.player.instructionPlayedThisBattle = true;
    giveHand(a, 'spell_dmg_draw_2_1');
    giveHand(a, 'unit_onplay_dmg_3_3_2');
    a.player.deck = [
      { uid: 'entity_901', defId: 'spell_dmg_1_2' },
      { uid: 'entity_902', defId: 'unit_fsm_dispatcher_5_4_5' },
    ];
    a.nextUid = 910;
    const b = structuredClone(a);
    b.player.deck.reverse();
    expect(isBattleState(a)).toBe(true);
    expect(isBattleState(b)).toBe(true);
    expect(chooseAiAction(a)).toEqual(chooseAiAction(b));

    // Repro B: Ops load 8 + ready FSM + frozen enemy + 1-cost card -> 8->10 -> FSM->7 -> Ops -2 & 2 dmg lethal!
    const combo = v1Fixture({ classId: 'ops', load: 8, energy: 1, enemyHp: 2 });
    putUnit(combo, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'ready', hasShield: true, attacksRemaining: 0 });
    putUnit(combo, 'enemy_full_scan_2_1_4', 'enemy', { frozenTurns: 1 });
    const rushUid = giveHand(combo, 'unit_rush_1_1');
    const path = findLethal(combo);
    expect(path).toBeDefined();
    expect(path?.[0]).toMatchObject({ type: 'PLAY_CARD', cardUid: rushUid });
    expect(reduceBattle(combo, path![0]).state.winner).toBe('player');
  });

  it('P1-03: emits zero events after BATTLE_ENDED across deadlock recoil and abyss adaptive powers', () => {
    const assertEndIsLast = (events: ReturnType<typeof reduceBattle>['events']) => {
      const idx = events.findIndex(e => e.type === 'BATTLE_ENDED');
      expect(idx === -1 || idx === events.length - 1).toBe(true);
    };

    // Deadlock phase2 recoil kills 2 HP player -> no enemy ARMOR_GAINED after BATTLE_ENDED.
    const deadlock = v1Fixture({ classId: 'ops', encounterId: 'enc_boss_deadlock', hp: 2, armor: 0, energy: 2, enemyHp: 18 });
    deadlock.enemyPhaseTwoHpThreshold = 17;
    const rDeadlock = reduceBattle(deadlock, { type: 'USE_HERO_POWER' });
    expect(rDeadlock.state.winner).toBe('enemy');
    assertEndIsLast(rDeadlock.events);

    // Abyss anti_armor hero power kills 3 HP player -> no UNIT_BUFFED after BATTLE_ENDED.
    const abyssArmor = v1Fixture({ encounterId: 'enc_boss_abyss', hp: 3, armor: 0 });
    abyssArmor.activeSide = 'enemy';
    abyssArmor.enemy.energy = 10;
    abyssArmor.enemyPhaseTwoTriggered = true;
    abyssArmor.enemyAdaptiveMode = 'anti_armor';
    putUnit(abyssArmor, 'enemy_full_scan_2_1_4', 'enemy');
    const rAbyssArmor = reduceBattle(abyssArmor, { type: 'USE_HERO_POWER' });
    expect(rAbyssArmor.state.winner).toBe('enemy');
    assertEndIsLast(rAbyssArmor.events);
  });

  it('AI and advisor avoid lethal meltdown when a cooling action exists and warn when no cards are playable', () => {
    const danger = v1Fixture({ classId: 'concurrency', load: 10, hp: 3, armor: 0, energy: 2 });
    const aiAction = chooseAiAction(danger);
    expect(aiAction).toEqual({ type: 'USE_HERO_POWER' });

    const advice = advise(danger);
    expect(advice?.action).toEqual({ type: 'USE_HERO_POWER' });

    // No playable actions at all + lethal meltdown -> advisor must warn instead of generic hold message.
    const doomed = v1Fixture({ classId: 'concurrency', load: 10, hp: 3, armor: 0, energy: 0 });
    doomed.player.heroPowerUsedThisTurn = true;
    const doomedAdvice = advise(doomed);
    expect(doomedAdvice?.kind).toBe('boss_hazard');
    expect(doomedAdvice?.reason).toContain('熔断');

    // Lethal via ops class load direct damage (+2) takes priority over load management.
    const opsLethal = v1Fixture({ classId: 'ops', load: 4, enemyHp: 2, energy: 1 });
    putUnit(opsLethal, 'enemy_full_scan_2_1_4', 'enemy', { frozenTurns: 1 });
    const cardUid = giveHand(opsLethal, 'unit_rush_1_1');
    const path = findLethal(opsLethal);
    expect(path).toBeDefined();
    expect(path?.[0]).toMatchObject({ type: 'PLAY_CARD', cardUid });
  });

  it('P1-01 R2: random card cannot bypass survival check in AI or advisor (4-spell + script runner repro)', () => {
    let state = v1Fixture({
      classId: 'ops',
      encounterId: 'enc_boss_abyss',
      hp: 2,
      armor: 0,
      load: 2,
      energy: 10,
      enemyHp: 38,
    });
    state.player.instructionPlayedThisBattle = true;
    putUnit(state, 'enemy_full_scan_2_1_4', 'enemy');
    const s1 = giveHand(state, 'spell_dmg_1_2');
    const s2 = giveHand(state, 'spell_draw_2');
    const s3 = giveHand(state, 'spell_dmg_draw_2_1');
    const s4 = giveHand(state, 'spell_dmg_draw_2_1');
    const runner = giveHand(state, 'unit_script_runner_3_2_3');
    // Unplayable expensive cards in deck so only hero power (2 mana) and script runner (3 mana) matter afterward.
    state.player.deck = [
      { uid: 'entity_910', defId: 'unit_big_shield_7_5_7' },
      { uid: 'entity_911', defId: 'unit_big_shield_7_5_7' },
      { uid: 'entity_912', defId: 'unit_big_shield_7_5_7' },
      { uid: 'entity_913', defId: 'unit_big_shield_7_5_7' },
      { uid: 'entity_914', defId: 'unit_big_shield_7_5_7' },
    ];
    state.nextUid = 920;

    state = reduceBattle(state, { type: 'PLAY_CARD', cardUid: s1, target: { kind: 'hero', side: 'enemy' } }).state;
    state = reduceBattle(state, { type: 'PLAY_CARD', cardUid: s2 }).state;
    state = reduceBattle(state, { type: 'PLAY_CARD', cardUid: s3, target: { kind: 'hero', side: 'enemy' } }).state;
    state = reduceBattle(state, { type: 'PLAY_CARD', cardUid: s4, target: { kind: 'hero', side: 'enemy' } }).state;

    expect(state.load?.value).toBe(10);
    expect(state.player.energy).toBe(3);
    expect(state.player.hp).toBe(2);

    const runnerSurvival = assessActionSurvival(state, { type: 'PLAY_CARD', cardUid: runner, position: 0 });
    expect(runnerSurvival.status).toBe('certain_death');
    const powerSurvival = assessActionSurvival(state, { type: 'USE_HERO_POWER' });
    expect(powerSurvival.status).toBe('proven_safe');
    expect(powerSurvival.safeAfterAction).toBe(true);

    expect(chooseAiAction(state)).toEqual({ type: 'USE_HERO_POWER' });
    const advice = advise(state)!;
    expect(advice.action).toEqual({ type: 'USE_HERO_POWER' });
  });

  it('P1-02 R2: AI and findLethal recognize deterministic end-turn coil victory (1-step and TCC+END_TURN 2-step)', () => {
    const preTcc = v1Fixture({
      classId: 'resilience',
      encounterId: 'enc_boss_abyss',
      hp: 2,
      armor: 1,
      load: 8,
      energy: 7,
      enemyHp: 3,
      relicIds: ['relic_armor_forge_coil'],
    });
    preTcc.enemyPhaseTwoTriggered = true;
    const tccUid = giveHand(preTcc, 'spell_tcc_combo_5');

    // 2-step lethal: PLAY_CARD(TCC) -> END_TURN (TCC cancel +3 armor -> coil 3 dmg kills Boss!)
    const twoStep = findLethal(preTcc);
    expect(twoStep).toBeDefined();
    expect(twoStep?.[0]).toMatchObject({ type: 'PLAY_CARD', cardUid: tccUid });
    expect(twoStep?.at(-1)).toEqual({ type: 'END_TURN' });

    // 1-step lethal after TCC is played
    const afterTcc = reduceBattle(preTcc, { type: 'PLAY_CARD', cardUid: tccUid }).state;
    expect(previewEndTurnLoadOutcome(afterTcc)?.enemyDefeated).toBe(true);
    expect(isDeterministicEndTurnWin(afterTcc)).toBe(true);
    expect(findLethal(afterTcc)).toEqual([{ type: 'END_TURN' }]);
    expect(chooseAiAction(afterTcc)).toEqual({ type: 'END_TURN' });
    expect(advise(afterTcc)).toMatchObject({ kind: 'lethal', action: { type: 'END_TURN' } });
    expect(reduceBattle(afterTcc, { type: 'END_TURN' }).state.winner).toBe('player');
  });

  it('P1-04 R2: preserves exact v0 RNG consumption order for single-target end-turn buff and single-target freeze', () => {
    // Repro A (exact e54e492 snapshot): single ally unit with relic_end_turn_buff + relic_armor_forge_coil vs 3 HP Boss + 1 enemy unit.
    // createSeededRng(15 * 65537 + 40): roll #1 = 0.8665 (idx 1 -> minion), roll #2 = 0.0813 (idx 0 -> hero!).
    // Under v0, single-target end-turn buff consumes roll #1 so coil gets roll #2 and kills Boss!
    const v0EndTurn = createBattle(ENCOUNTERS_BY_ID.enc_boss_abyss, {
      rulesVersion: 0,
      playerClassId: 'resilience',
      relicIds: ['relic_end_turn_buff', 'relic_armor_forge_coil'],
      rng: createSeededRng(1),
    }).state;
    delete v0EndTurn.rulesVersion;
    v0EndTurn.mulliganDone = true;
    v0EndTurn.turn = 15;
    v0EndTurn.nextUid = 40;
    v0EndTurn.player.armor = 4;
    v0EndTurn.enemy.hp = 3;
    v0EndTurn.player.board = [];
    v0EndTurn.enemy.board = [];
    putUnit(v0EndTurn, 'unit_van_2_3', 'player', { hasShield: false });
    putUnit(v0EndTurn, 'enemy_full_scan_2_1_4', 'enemy');
    expect(isBattleState(v0EndTurn)).toBe(true);
    const v0Res = reduceBattle(v0EndTurn, { type: 'END_TURN' });
    expect(v0Res.state.winner).toBe('player');

    // Repro B: single enemy unit with freeze_random_enemy consumes 1 RNG step under v0 identically to e54e492.
    const v0Freeze = createBattle(ENCOUNTERS_BY_ID.enc_1_script, {
      rulesVersion: 0,
      playerClassId: 'ops',
      rng: createSeededRng(2),
    }).state;
    delete v0Freeze.rulesVersion;
    v0Freeze.mulliganDone = true;
    v0Freeze.activeSide = 'enemy';
    v0Freeze.enemy.energy = 10;
    v0Freeze.enemy.board = [];
    v0Freeze.player.board = [];
    putUnit(v0Freeze, 'unit_van_2_3', 'player');
    const lockUid = `entity_${v0Freeze.nextUid++}`;
    v0Freeze.enemy.hand = [{ uid: lockUid, defId: 'enemy_lock_table_tx_4_2_6' }];
    let calls = 0;
    reduceBattle(v0Freeze, { type: 'PLAY_CARD', cardUid: lockUid, position: 0 }, () => { calls++; return 0.5; });
    expect(calls).toBe(1);

    // Under v1, single-target freeze does NOT consume RNG.
    const v1Freeze = structuredClone(v0Freeze);
    v1Freeze.rulesVersion = 1;
    let v1Calls = 0;
    reduceBattle(v1Freeze, { type: 'PLAY_CARD', cardUid: lockUid, position: 0 }, () => { v1Calls++; return 0.5; });
    expect(v1Calls).toBe(0);
  });

  it('P2-01 & P2-02: reducer consumes CLASS_LOAD_TRAIT_RULES and elite draft partner uses rulesVersion', () => {
    expect(CLASS_LOAD_TRAIT_RULES.concurrency.energyGain).toBe(1);
    expect(CLASS_LOAD_TRAIT_RULES.resilience.armorGain).toBe(1);
    expect(CLASS_LOAD_TRAIT_RULES.resilience.shieldBreakBonusDamage).toBe(1);
    expect(CLASS_LOAD_TRAIT_RULES.ops.loadReduction).toBe(2);
    expect(CLASS_LOAD_TRAIT_RULES.ops.heroDamage).toBe(2);

    const run = createNewRun(12345, { classId: 'resilience', rulesVersion: 1 });
    const eliteNode = run.map.nodes.find(n => n.type === 'elite')!;
    const atElite = structuredClone(run);
    atElite.currentNodeId = eliteNode.id;
    atElite.stage = eliteNode.layer;
    atElite.status = 'in_battle';
    atElite.visitedNodeIds = [run.map.startNodeId];
    const rewarded = resolveBattleOutcome(atElite, 'player', { playerHp: 20, cardsPlayed: 4, turns: 4, encounteredCardIds: [] });
    expect(rewarded.rewardOffer?.draftMode).toBe('synergy_pack');
    expect(rewarded.rewardOffer?.cardPacks.every(p => p.cardIds.length === 2)).toBe(true);
  });

  it('P1-01 R3-A: multi-step deterministic survival (3-card shield armor chain) and budget-exhaustion safety', () => {
    const state = v1Fixture({
      classId: 'ops',
      encounterId: 'enc_boss_abyss',
      hp: 1,
      armor: 0,
      load: 10,
      energy: 5,
      enemyHp: 29,
      relicIds: ['relic_class_ops'],
    });
    state.player.heroPowerUsedThisTurn = true;
    state.player.instructionPlayedThisBattle = true;
    const u1 = giveHand(state, 'unit_taunt_1_3');
    const u3 = giveHand(state, 'unit_shield_taunt_3_2_3');
    const shieldSpell = giveHand(state, 'spell_give_shield_heal_2');
    state.player.hand.find(c => c.uid === shieldSpell)!.tempCostDiscountThisTurn = 1;
    giveHand(state, 'unit_tank_6_4_8');

    expect(isBattleState(state)).toBe(true);
    expect(assessActionSurvival(state, { type: 'PLAY_CARD', cardUid: u1, position: 0 }).status).toBe('proven_safe');
    expect(assessActionSurvival(state, { type: 'PLAY_CARD', cardUid: u3, position: 0 }).status).toBe('proven_safe');
    // Budget/depth exhaustion must return unproven, never certain_death!
    expect(assessActionSurvival(state, { type: 'PLAY_CARD', cardUid: u1, position: 0 }, { maxDepth: 1, budget: 1 }).status).toBe('unproven');

    const aiFirst = chooseAiAction(state)!;
    expect(aiFirst.type).toBe('PLAY_CARD');
    const adviceFirst = advise(state)!;
    expect(adviceFirst.action.type).toBe('PLAY_CARD');

    // Stepping chooseAiAction through the whole turn executes the 3-card combo and survives meltdown at 1 HP!
    let cur = state;
    for (let i = 0; i < 6 && cur.activeSide === 'player' && cur.phase === 'playing'; i++) {
      const act = chooseAiAction(cur)!;
      cur = reduceBattle(cur, act).state;
    }
    expect(cur.phase).toBe('playing');
    expect(cur.player.hp).toBe(1);
    expect(cur.player.armor).toBe(1);
  });

  it('P1-01 R3-B: partial random survival beats certain END_TURN death and warns explicitly', () => {
    const state = v1Fixture({
      classId: 'ops',
      encounterId: 'enc_boss_abyss',
      hp: 2,
      armor: 0,
      load: 10,
      energy: 5,
      enemyHp: 23,
      relicIds: ['relic_class_ops', 'relic_armor_forge_coil'],
    });
    state.enemyPhaseTwoHpThreshold = 21;
    state.player.heroPowerUsedThisTurn = true;
    putUnit(state, 'enemy_full_scan_2_1_4', 'enemy');
    const auditUid = giveHand(state, 'spell_reconcile_audit_4');

    expect(previewEndTurnLoadOutcome(state)?.lethal).toBe(true);
    const surv = assessActionSurvival(state, { type: 'PLAY_CARD', cardUid: auditUid });
    expect(surv.status).toBe('lethal_risk');
    expect(surv.hasSurvivalChance).toBe(true);

    expect(chooseAiAction(state)).toEqual({ type: 'PLAY_CARD', cardUid: auditUid });
    const advice = advise(state)!;
    expect(advice.kind).toBe('boss_hazard');
    expect(advice.action).toEqual({ type: 'PLAY_CARD', cardUid: auditUid });
    expect(advice.reason).toContain('风险');
  });

  it('P1-02 R3: findLethal, chooseAiAction, and advise find resilience high-load armor -> coil 3-step lethal', () => {
    const state = v1Fixture({
      classId: 'resilience',
      encounterId: 'enc_boss_abyss',
      hp: 15,
      armor: 3,
      load: 2,
      energy: 3,
      enemyHp: 3,
      relicIds: ['relic_class_resilience', 'relic_armor_forge_coil'],
    });
    state.enemyPhaseTwoTriggered = true;
    const c3 = giveHand(state, 'unit_shield_reflector_3_2_4');
    const c1 = giveHand(state, 'unit_taunt_1_3');
    const c2 = giveHand(state, 'unit_shield_2_2');

    const lethal = findLethal(state);
    expect(lethal).toBeDefined();
    expect(lethal!.length).toBe(3);
    expect(lethal![0].type).toBe('PLAY_CARD');
    expect((lethal![0] as Extract<PlayerAction, { type: 'PLAY_CARD' }>).cardUid).not.toBe(c3);
    expect([c1, c2]).toContain((lethal![0] as Extract<PlayerAction, { type: 'PLAY_CARD' }>).cardUid);
    expect(lethal!.at(-1)).toEqual({ type: 'END_TURN' });

    const advice = advise(state)!;
    expect(advice.kind).toBe('lethal');
    expect(advice.steps).toBe(3);

    // Follow chooseAiAction to victory!
    let cur = state;
    for (let i = 0; i < 4 && cur.phase === 'playing'; i++) {
      const act = chooseAiAction(cur)!;
      cur = reduceBattle(cur, act).state;
    }
    expect(cur.winner).toBe('player');
  });

  it('P2-01 R3: random win requiring END_TURN on one branch reports steps: 2 instead of immediate 1-step win', () => {
    const state = v1Fixture({
      classId: 'resilience',
      encounterId: 'enc_boss_abyss',
      hp: 15,
      armor: 3,
      load: 4,
      energy: 3,
      enemyHp: 2,
      relicIds: ['relic_class_resilience', 'relic_armor_forge_coil'],
    });
    state.enemyPhaseTwoTriggered = true;
    putUnit(state, 'enemy_zombie_coro_1_2_1', 'enemy', { health: 1 });
    const runner = giveHand(state, 'unit_script_runner_3_2_3');

    const surv = assessActionSurvival(state, { type: 'PLAY_CARD', cardUid: runner, position: 0 });
    expect(surv.status).toBe('wins');
    expect(surv.immediateWin).toBe(false);

    const advice = advise(state)!;
    expect(advice.kind).toBe('lethal');
    expect(advice.steps).toBe(2);
    expect(advice.reason).toContain('结束回合');
  });

  it('P1-01 R4: unknown draw survival matrix (draw-to-save, hidden deck parity, empty fatigue death, proven rescue priority, burned draw)', () => {
    const buildDrawState = (deckDefIds: string[], extra: { heroPowerUsed?: boolean; fullHandBurn?: boolean } = {}) => {
      const state = v1Fixture({
        classId: 'ops',
        encounterId: 'enc_boss_abyss',
        hp: 1,
        armor: 0,
        load: 10,
        energy: 5,
        enemyHp: 29,
        relicIds: ['relic_class_ops'],
      });
      state.player.heroPowerUsedThisTurn = extra.heroPowerUsed ?? true;
      state.player.instructionPlayedThisBattle = true;
      state.player.deck = deckDefIds.map((defId, i) => ({
        uid: `entity_${930 + i}`,
        defId,
        ...(defId === 'spell_reconcile_audit_4' ? { tempCostDiscountThisTurn: 1 } : {}),
      }));
      state.nextUid = 960;
      if (extra.fullHandBurn) {
        // 8 unplayable cards in hand so onDeath draw burns and adds zero unknown cards to hand.
        for (let i = 0; i < 8; i++) giveHand(state, 'unit_tank_6_4_8');
        putUnit(state, 'unit_rush_draw_2_2_1', 'player', { attack: 2, health: 1, attacksRemaining: 1 });
        putUnit(state, 'enemy_full_scan_2_1_4', 'enemy', { attack: 2, health: 4 });
        return { state, drawUid: '' };
      }
      const drawUid = giveHand(state, 'spell_draw_2');
      state.player.hand.find(c => c.uid === drawUid)!.tempCostDiscountThisTurn = 1;
      giveHand(state, 'unit_tank_6_4_8');
      return { state, drawUid };
    };

    // 1. Unknown deck contains life-saving armor card -> recommends trying draw, then survives!
    const { state: canDrawSave, drawUid } = buildDrawState(['spell_reconcile_audit_4', 'unit_tank_6_4_8']);
    expect(assessActionSurvival(canDrawSave, { type: 'PLAY_CARD', cardUid: drawUid }).status).toBe('unproven');
    expect(chooseAiAction(canDrawSave)).toEqual({ type: 'PLAY_CARD', cardUid: drawUid });
    expect(advise(canDrawSave)?.action).toEqual({ type: 'PLAY_CARD', cardUid: drawUid });
    const afterDraw = reduceBattle(canDrawSave, { type: 'PLAY_CARD', cardUid: drawUid }).state;
    const followUp = chooseAiAction(afterDraw)!;
    expect(followUp.type).toBe('PLAY_CARD');
    const afterSave = reduceBattle(afterDraw, followUp).state;
    const afterEnd = reduceBattle(afterSave, { type: 'END_TURN' }).state;
    expect(afterEnd.phase).toBe('playing');
    expect(afterEnd.player.hp).toBe(1);

    // 2. Swapping unknown deck to unplayable bricks keeps exact same first-step recommendation (zero deck leak).
    const { state: brickDeck, drawUid: brickDrawUid } = buildDrawState(['unit_tank_6_4_8', 'unit_tank_6_4_8']);
    expect(chooseAiAction(brickDeck)).toEqual({ type: 'PLAY_CARD', cardUid: brickDrawUid });
    expect(advise(brickDeck)?.action).toEqual({ type: 'PLAY_CARD', cardUid: brickDrawUid });

    // 3. Empty deck: drawing causes deterministic fatigue lethal -> certain_death!
    const { state: emptyDeck, drawUid: emptyDrawUid } = buildDrawState([]);
    expect(assessActionSurvival(emptyDeck, { type: 'PLAY_CARD', cardUid: emptyDrawUid }).status).toBe('certain_death');

    // 4. Deterministic cooling hero power + draw card both available -> strictly prefer proven-safe hero power!
    const { state: withPower } = buildDrawState(['spell_reconcile_audit_4', 'unit_tank_6_4_8'], { heroPowerUsed: false });
    expect(chooseAiAction(withPower)).toEqual({ type: 'USE_HERO_POWER' });
    expect(advise(withPower)?.action).toEqual({ type: 'USE_HERO_POWER' });

    // 5. Full hand (8/8): onDeath draw burns card (not added to hand) -> stays certain_death!
    const { state: fullHand } = buildDrawState(['spell_reconcile_audit_4', 'unit_tank_6_4_8'], { fullHandBurn: true });
    const suicideAttacker = fullHand.player.board[0];
    const enemyTarget = fullHand.enemy.board[0];
    const burnSurv = assessActionSurvival(fullHand, {
      type: 'ATTACK',
      attackerUid: suicideAttacker.uid,
      target: { kind: 'unit', uid: enemyTarget.uid },
    });
    expect(burnSurv.status).toBe('certain_death');
  });

  it('P1-02 R4: parameterized resilience high-load armor -> coil lethal across loads 2, 6, 7, 8, 9, 10 and negative controls', () => {
    const makeCoilState = (load: number, opts: { classBonusUsed?: boolean; hasCoil?: boolean; powerUsed?: boolean } = {}) => {
      const state = v1Fixture({
        classId: 'resilience',
        encounterId: 'enc_boss_abyss',
        hp: 30,
        armor: 3,
        load,
        energy: 3,
        enemyHp: 3,
        relicIds: opts.hasCoil === false ? ['relic_class_resilience'] : ['relic_class_resilience', 'relic_armor_forge_coil'],
      });
      state.enemyPhaseTwoTriggered = true;
      if (opts.classBonusUsed && state.load) state.load.classBonusUsed = true;
      if (opts.powerUsed) state.player.heroPowerUsedThisTurn = true;
      giveHand(state, 'unit_shield_reflector_3_2_4');
      giveHand(state, 'unit_taunt_1_3');
      giveHand(state, 'unit_shield_2_2');
      return state;
    };

    for (const load of [2, 6, 7, 8, 9, 10]) {
      const state = makeCoilState(load);
      const path = findLethal(state);
      expect(path, `findLethal must find coil lethal at load ${load}`).toBeDefined();
      expect(path!.at(-1)).toEqual({ type: 'END_TURN' });
      const advice = advise(state)!;
      expect(advice.kind, `advise must find lethal at load ${load}`).toBe('lethal');

      // Stepping chooseAiAction wins deterministically!
      let cur = state;
      for (let i = 0; i < 4 && cur.phase === 'playing'; i++) {
        const act = chooseAiAction(cur)!;
        cur = reduceBattle(cur, act).state;
      }
      expect(cur.winner, `chooseAiAction must win at load ${load}`).toBe('player');
    }

    // Negative controls: classBonusUsed, no coil, or hero power already used at load 8/9/10 -> no lethal!
    expect(findLethal(makeCoilState(10, { classBonusUsed: true }))).toBeUndefined();
    expect(findLethal(makeCoilState(10, { hasCoil: false }))).toBeUndefined();
    for (const load of [8, 9, 10]) {
      expect(findLethal(makeCoilState(load, { powerUsed: true }))).toBeUndefined();
    }
  });

  it('keeps 100% parity between previewAction and actual reduceBattle across >= 1,200 deterministic legal actions', () => {
    let checked = 0;
    const classes: HeroClassId[] = ['concurrency', 'resilience', 'ops'];
    const showcaseCards = ['spell_idempotent_3', 'spell_tcc_combo_5', 'spell_cas_buff_1', 'unit_fsm_dispatcher_5_4_5'];

    for (let seedIdx = 0; seedIdx < 24 && checked < 1350; seedIdx++) {
      const classId = classes[seedIdx % classes.length];
      const run = createNewRun((seedIdx + 1) * 7919, { classId });
      // Seed showcase reworked cards into the deck so every new mechanism is exercised heavily.
      const patchedRun = structuredClone(run);
      for (const defId of showcaseCards) {
        patchedRun.deck.push({ uid: `card_${patchedRun.nextCardUid++}`, defId, upgraded: seedIdx % 2 === 1 });
        if (!patchedRun.encounteredCardIds.includes(defId)) patchedRun.encounteredCardIds.push(defId);
      }
      const started = startCurrentBattle(chooseMapNode(patchedRun, patchedRun.map.startNodeId));
      let state = started.state;
      state.mulliganDone = true;
      const rng = createSeededRng(seedIdx * 997 + 13);

      for (let step = 0; step < 80 && state.phase === 'playing' && checked < 1350; step++) {
        if (state.activeSide === 'enemy') {
          state = runAiTurn(state, rng).state;
          continue;
        }
        const actions = getLegalActions(state).filter(
          (a: PlayerAction) => a.type !== 'PLAY_CARD' || a.position === undefined || a.position === 0,
        );
        for (const action of actions) {
          const preview = previewAction(state, action);
          if (!preview.random) {
            const actual = reduceBattle(state, action, createSeededRng(123456 + checked));
            expect(actual.state).toEqual(preview.state);
            expect(actual.events).toEqual(preview.events);
            checked++;
            if (action.type === 'END_TURN') {
              const endSummary = previewEndTurnLoadOutcome(state);
              expect(endSummary).not.toBeNull();
              expect(endSummary!.lethal).toBe(actual.state.winner === 'enemy');
              expect(endSummary!.loadAfter).toBe(actual.state.load?.value);
            }
          }
        }
        const chosen = chooseAiAction(state) ?? { type: 'END_TURN' as const };
        state = reduceBattle(state, chosen, rng).state;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(1200);
  });
});
