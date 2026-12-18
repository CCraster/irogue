import { describe, expect, it } from 'vitest';
import {
  CARDS_BY_ID,
  CORE_RELIC_IDS,
  ENCOUNTERS,
  ENCOUNTERS_BY_ID,
  V2_BESPOKE_UPGRADE_IDS,
  applyLabModToCardDef,
  chooseAiAction,
  chooseMapNode,
  createBattle,
  createNewRun,
  createSeededRng,
  findLethal,
  getCardCost,
  getCardOverdraftAmount,
  getEffectiveCardDef,
  getLegalActions,
  getPlayCardImmediateLoadDelta,
  getUpgradeSummary,
  isBattleState,
  leaveLab,
  leaveMarket,
  pickRewardCardPack,
  pickRewardRelic,
  reduceBattle,
  resolveBattleOutcome,
  resolveEventChoice,
  resolvePostBattleQuiz,
  RuleInvariantError,
  startCurrentBattle,
  type BattleState,
  type BoardUnit,
  type CardLabMod,
} from '../index';
import { advise } from '../advisor';
import { getEventDef, getReleaseDrillTempChoices } from '../events';
import { nextOwnTurn } from './helpers';
function addCardV2(state: BattleState, defId: string, side: 'player' | 'enemy' = 'player'): string {
  const uid = `entity_${state.nextUid++}`;
  state[side].hand.push({ uid, defId });
  return uid;
}

function v2Fixture(relicIds: string[] = [], classId: BattleState['playerClassId'] = 'concurrency', seed = 101): BattleState {
  const { state } = createBattle(ENCOUNTERS[0], {
    relicIds,
    playerClassId: classId,
    rulesVersion: 2,
    rng: createSeededRng(seed),
  });
  state.mulliganDone = true;
  state.turn = 3;
  state.activeSide = 'player';
  state.player.energy = 10;
  state.player.maxEnergy = 10;
  state.player.hand = [];
  state.player.board = [];
  state.enemy.board = [];
  state.player.deck = [
    { uid: `entity_${state.nextUid++}`, defId: 'unit_rush_1_1' },
    { uid: `entity_${state.nextUid++}`, defId: 'spell_dmg_1_2' },
    { uid: `entity_${state.nextUid++}`, defId: 'unit_taunt_1_3' },
    { uid: `entity_${state.nextUid++}`, defId: 'unit_van_2_3' },
    { uid: `entity_${state.nextUid++}`, defId: 'spell_draw_2' },
    { uid: `entity_${state.nextUid++}`, defId: 'unit_rush_1_1' },
    { uid: `entity_${state.nextUid++}`, defId: 'unit_van_2_3' },
  ];
  state.load = { value: 2, classBonusUsed: false, playedDefIds: [], idempotentActive: false, pendingTransactions: [] };
  return state;
}

function addUnitEx(
  state: BattleState,
  defId: string,
  side: 'player' | 'enemy' = 'player',
  opts: { upgraded?: boolean; labMod?: CardLabMod; ready?: boolean } = {},
): BoardUnit {
  const def = getEffectiveCardDef(defId, opts.upgraded, 2, opts.labMod);
  const unit: BoardUnit = {
    uid: `entity_${state.nextUid++}`,
    defId,
    owner: side,
    ...(opts.upgraded ? { upgraded: true } : {}),
    ...(opts.labMod ? { labMod: structuredClone(opts.labMod) } : {}),
    baseAttack: def.attack!,
    baseHealth: def.health!,
    attack: def.attack!,
    health: def.health!,
    maxHealth: def.health!,
    ...(def.passiveTrigger ? { passiveTrigger: def.passiveTrigger } : {}),
    keywords: [...def.keywords],
    hasShield: def.keywords.includes('shield'),
    hasTaunt: def.keywords.includes('taunt'),
    hasRush: def.keywords.includes('rush'),
    summonedThisTurn: opts.ready === false,
    attacksRemaining: opts.ready === false ? 0 : 1,
    frozenTurns: 0,
    auraAtkBonus: 0,
  };
  state[side].board.push(unit);
  return unit;
}

function playV2(state: BattleState, defId: string, target?: Parameters<typeof reduceBattle>[1] extends infer A ? A extends { type: 'PLAY_CARD'; target?: infer T } ? T : never : never, upgraded = false, labMod?: CardLabMod) {
  const input = structuredClone(state);
  const uid = `entity_${input.nextUid++}`;
  input.player.hand.push({ uid, defId, ...(upgraded ? { upgraded: true } : {}), ...(labMod ? { labMod } : {}) });
  return reduceBattle(input, { type: 'PLAY_CARD', cardUid: uid, target });
}

describe('Phase 2 six core relics & anti-loop contracts', () => {
  it('relic_gc_collector: triggers every 3 ally deaths (counting tokens), copies last non-token at cost 0, skips when hand full, max 2/battle', () => {
    // Synergy 1: token deaths feed counter and recycle a high-value non-token unit
    const state = v2Fixture(['relic_gc_collector']);
    const heavy = addUnitEx(state, 'unit_mvcc_5_4_5', 'player', { upgraded: true });
    heavy.health = 1;
    heavy.hasShield = false;
    const tok1 = addUnitEx(state, 'token_rush_1_1', 'player');
    const tok2 = addUnitEx(state, 'token_rush_1_1', 'player');
    const enemy = addUnitEx(state, 'unit_tank_6_4_8', 'enemy');
    enemy.attack = 10;

    let res = reduceBattle(state, { type: 'ATTACK', attackerUid: heavy.uid, target: { kind: 'unit', uid: enemy.uid } });
    expect(res.state.coreRelic?.allyDeathsTotal).toBe(1);
    expect(res.state.coreRelic?.lastNonTokenAllyDead?.defId).toBe('unit_mvcc_5_4_5');
    res = reduceBattle(res.state, { type: 'ATTACK', attackerUid: tok1.uid, target: { kind: 'unit', uid: enemy.uid } });
    expect(res.state.coreRelic?.allyDeathsTotal).toBe(2);
    res = reduceBattle(res.state, { type: 'ATTACK', attackerUid: tok2.uid, target: { kind: 'unit', uid: enemy.uid } });
    expect(res.state.coreRelic?.gcTriggers).toBe(1);
    expect(res.state.coreRelic?.allyDeathsTotal).toBe(3);
    const copied = res.state.player.hand.find(c => c.defId === 'unit_mvcc_5_4_5');
    expect(copied).toBeDefined();
    expect(copied!.generated).toBe(true);
    expect(copied!.upgraded).toBe(true);
    expect(getCardCost(res.state, 'player', copied!)).toBe(0);
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'CARD_GENERATED', defId: 'unit_mvcc_5_4_5', source: 'relic_gc_collector' }));
    expect(isBattleState(res.state)).toBe(true);

    // Synergy 2: full hand consumes charge, records failed:'hand_full' without fatigue; cap at 2 triggers/battle
    const s2 = v2Fixture(['relic_gc_collector']);
    s2.coreRelic!.allyDeathsTotal = 2;
    s2.coreRelic!.lastNonTokenAllyDead = { defId: 'unit_van_2_3' };
    const sac = addUnitEx(s2, 'unit_rush_1_1', 'player');
    s2.player.hand = Array.from({ length: 10 }, () => ({ uid: `entity_${s2.nextUid++}`, defId: 'unit_rush_1_1' }));
    const e2 = addUnitEx(s2, 'unit_tank_6_4_8', 'enemy');
    const fullHandRes = reduceBattle(s2, { type: 'ATTACK', attackerUid: sac.uid, target: { kind: 'unit', uid: e2.uid } });
    expect(fullHandRes.state.player.hand).toHaveLength(10);
    expect(fullHandRes.state.coreRelic!.gcTriggers).toBe(1);
    expect(fullHandRes.events).toContainEqual(expect.objectContaining({ type: 'CARD_GENERATED', source: 'relic_gc_collector', failed: 'hand_full' }));

    s2.player.hand.pop();
    s2.coreRelic!.gcTriggers = 2;
    const cappedRes = reduceBattle(s2, { type: 'ATTACK', attackerUid: sac.uid, target: { kind: 'unit', uid: e2.uid } });
    expect(cappedRes.state.player.hand).toHaveLength(9);
    expect(cappedRes.state.coreRelic!.gcTriggers).toBe(2);
  });

  it('relic_event_sourcing: replays 1st eligible spell after 3rd hand-played spell once/turn, excludes forbidden spells, no extra energy/load', () => {
    // Synergy 1: draw + AOE + shield spells trigger replay of 1st eligible spell with zero extra load/energy
    const state = v2Fixture(['relic_event_sourcing'], 'concurrency');
    addUnitEx(state, 'unit_van_2_3', 'enemy');
    const c1 = addCardV2(state, 'spell_draw_2');
    const c2 = addCardV2(state, 'spell_shield_all_3');
    const c3 = addCardV2(state, 'spell_aoe_3_2');

    let res = reduceBattle(state, { type: 'PLAY_CARD', cardUid: c1 });
    expect(res.state.coreRelic?.firstEligibleSpellThisTurn?.defId).toBe('spell_draw_2');
    expect(res.state.player.spellsPlayedThisTurn).toBe(1);
    res = reduceBattle(res.state, { type: 'PLAY_CARD', cardUid: c2 });
    expect(res.state.player.spellsPlayedThisTurn).toBe(2);
    const loadBeforeThird = res.state.load!.value;
    const handBeforeThird = res.state.player.hand.length;
    res = reduceBattle(res.state, { type: 'PLAY_CARD', cardUid: c3 });
    expect(res.state.coreRelic?.eventSourcingUsedThisTurn).toBe(true);
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'SPELL_REPLAYED', defId: 'spell_draw_2', source: 'relic_event_sourcing' }));
    expect(res.state.player.hand.length).toBe(handBeforeThird + 1); // -1 played +2 replayed draw
    expect(res.state.load!.value).toBe(Math.min(10, loadBeforeThird + 2)); // only c3 added load
    // 4th spell does not trigger replay again
    const c4 = addCardV2(res.state, 'spell_aoe_3_2');
    const res4 = reduceBattle(res.state, { type: 'PLAY_CARD', cardUid: c4 });
    expect(res4.events.some(e => e.type === 'SPELL_REPLAYED')).toBe(false);
    expect(isBattleState(res4.state)).toBe(true);

    // Synergy 2: excludes idempotent / tcc / bounce / sacrifice spells from replay candidate
    const s2 = v2Fixture(['relic_event_sourcing'], 'concurrency');
    addUnitEx(s2, 'unit_van_2_3', 'enemy');
    const idemp = addCardV2(s2, 'spell_idempotent_3');
    const bounce = addCardV2(s2, 'spell_bounce_1');
    const drawSpell = addCardV2(s2, 'spell_draw_2');
    let r2 = reduceBattle(s2, { type: 'PLAY_CARD', cardUid: idemp });
    expect(r2.state.coreRelic?.firstEligibleSpellThisTurn).toBeUndefined();
    r2 = reduceBattle(r2.state, { type: 'PLAY_CARD', cardUid: bounce, target: { kind: 'unit', uid: r2.state.enemy.board[0].uid } });
    expect(r2.state.coreRelic?.firstEligibleSpellThisTurn).toBeUndefined();
    r2 = reduceBattle(r2.state, { type: 'PLAY_CARD', cardUid: drawSpell });
    expect(r2.events).toContainEqual(expect.objectContaining({ type: 'SPELL_REPLAYED', defId: 'spell_draw_2' }));
    expect(r2.state.coreRelic?.eventSourcingUsedThisTurn).toBe(true);
  });

  it('relic_occ_amplifier: doubles numeric buff on 2nd distinct source card to same unit in same turn, ignores aura & same card', () => {
    // Synergy 1: two distinct buff spells on the same unit amplify the 2nd buff's ATK/HP
    const state = v2Fixture(['relic_occ_amplifier'], 'concurrency');
    const ally = addUnitEx(state, 'unit_van_2_3', 'player');
    const b1 = addCardV2(state, 'spell_buff_2'); // +2/+2
    const b2 = addCardV2(state, 'spell_buff_2'); // +2/+2 -> amplified to +4/+4
    let res = reduceBattle(state, { type: 'PLAY_CARD', cardUid: b1, target: { kind: 'unit', uid: ally.uid } });
    expect(res.state.player.board[0]).toMatchObject({ attack: 4, health: 5 });
    expect(res.state.coreRelic?.occUsedThisTurn).toBe(false);

    res = reduceBattle(res.state, { type: 'PLAY_CARD', cardUid: b2, target: { kind: 'unit', uid: ally.uid } });
    expect(res.state.player.board[0]).toMatchObject({ attack: 8, health: 9 });
    expect(res.state.coreRelic?.occUsedThisTurn).toBe(true);
    expect(res.events).toContainEqual({ type: 'RELIC_TRIGGERED', relicId: 'relic_occ_amplifier' });
    expect(isBattleState(res.state)).toBe(true);

    // Synergy 2: board-wide buff after single-target buff triggers OCC once/turn; aura does not count
    const s2 = v2Fixture(['relic_occ_amplifier'], 'concurrency');
    const u1 = addUnitEx(s2, 'unit_van_2_3', 'player');
    const aura = addCardV2(s2, 'unit_aura_atk_3_2_3');
    let r2 = reduceBattle(s2, { type: 'PLAY_CARD', cardUid: aura });
    expect(r2.state.coreRelic?.occBuffSourcesByUnit).toEqual({});
    const single = addCardV2(r2.state, 'spell_buff_2');
    const wide = addCardV2(r2.state, 'spell_team_buff_4'); // +2/+2 all allies
    r2 = reduceBattle(r2.state, { type: 'PLAY_CARD', cardUid: single, target: { kind: 'unit', uid: u1.uid } });
    r2 = reduceBattle(r2.state, { type: 'PLAY_CARD', cardUid: wide });
    expect(r2.state.coreRelic?.occUsedThisTurn).toBe(true);
    const u1After = r2.state.player.board.find(u => u.uid === u1.uid)!;
    // base 2/3 + aura(+1 atk) + single(+2/+2) + spell_team_buff_4(+2/+1) doubled(+4/+2) = 9/7
    expect(u1After.attack).toBe(9);
    expect(u1After.health).toBe(7);
  });

  it('relic_active_active_cluster: revives first dying non-token baseCost>=3 ally at 1 HP preserving upgraded & labMod, once/battle', () => {
    // Synergy 1: upgraded & labMod unit (baseCost 4) dies and revives at 1 HP keeping upgraded & labMod
    const state = v2Fixture(['relic_active_active_cluster'], 'resilience');
    const labMod: CardLabMod = { kind: 'keyword', keyword: 'rush' };
    const unit = addUnitEx(state, 'unit_death_aoe_4_3_2', 'player', { upgraded: true, labMod });
    unit.health = 1;
    const killer = addUnitEx(state, 'unit_tank_6_4_8', 'enemy');
    killer.attack = 10;

    const res = reduceBattle(state, { type: 'ATTACK', attackerUid: unit.uid, target: { kind: 'unit', uid: killer.uid } });
    expect(res.state.coreRelic?.activeClusterUsed).toBe(true);
    expect(res.events).toContainEqual({ type: 'RELIC_TRIGGERED', relicId: 'relic_active_active_cluster' });
    expect(res.state.player.board).toHaveLength(1);
    const revived = res.state.player.board[0];
    expect(revived.defId).toBe('unit_death_aoe_4_3_2');
    expect(revived.health).toBe(1);
    expect(revived.upgraded).toBe(true);
    expect(revived.labMod).toEqual(labMod);
    expect(revived.hasRush).toBe(true);
    expect(isBattleState(res.state)).toBe(true);

    // Synergy 2: low-cost unit (<3) does NOT consume charge; 2nd eligible death does NOT revive again
    const s2 = v2Fixture(['relic_active_active_cluster'], 'resilience');
    const cheap = addUnitEx(s2, 'unit_van_2_3', 'player');
    cheap.health = 1;
    const big = addUnitEx(s2, 'unit_tank_6_4_8', 'player');
    big.health = 1;
    big.hasShield = false;
    const k2 = addUnitEx(s2, 'unit_tank_6_4_8', 'enemy');
    k2.attack = 10;
    let r2 = reduceBattle(s2, { type: 'ATTACK', attackerUid: cheap.uid, target: { kind: 'unit', uid: k2.uid } });
    expect(r2.state.coreRelic?.activeClusterUsed).toBe(false);
    r2 = reduceBattle(r2.state, { type: 'ATTACK', attackerUid: big.uid, target: { kind: 'unit', uid: k2.uid } });
    expect(r2.state.coreRelic?.activeClusterUsed).toBe(true);
    const revivedBig = r2.state.player.board[0];
    revivedBig.hasShield = false;
    revivedBig.attacksRemaining = 1;
    const r3 = reduceBattle(r2.state, { type: 'ATTACK', attackerUid: revivedBig.uid, target: { kind: 'unit', uid: k2.uid } });
    expect(r3.state.player.board).toHaveLength(0);
  });

  it('relic_overload_scheduler: allows 1..2 energy shortfall overdraft once/turn, locks next turn energy, adds +2 load, blocks shortfall>=3 & hero power', () => {
    // Synergy 1: 4-cost card playable at 2 energy -> shortfall 2, next turn locked 2, load +2 extra
    // Use resilience so Load-6 trait does not add bonus energy (keeping energy === 0 exact)
    const state = v2Fixture(['relic_overload_scheduler'], 'resilience');
    state.player.energy = 2;
    state.player.maxEnergy = 4;
    const cardUid = addCardV2(state, 'unit_death_aoe_4_3_2');
    const tooExpensive = addCardV2(state, 'unit_tank_6_4_8');
    const card = state.player.hand.find(c => c.uid === cardUid)!;
    const bigCard = state.player.hand.find(c => c.uid === tooExpensive)!;

    expect(getCardOverdraftAmount(state, 'player', card)).toBe(2);
    expect(getCardOverdraftAmount(state, 'player', bigCard)).toBe(0);
    expect(getPlayCardImmediateLoadDelta(state, card)).toBe(4); // base unit +2 + overdraft +2

    const legal = getLegalActions(state);
    expect(legal.some(a => a.type === 'PLAY_CARD' && a.cardUid === cardUid)).toBe(true);
    expect(legal.some(a => a.type === 'PLAY_CARD' && a.cardUid === tooExpensive)).toBe(false);

    const res = reduceBattle(state, { type: 'PLAY_CARD', cardUid });
    expect(res.state.player.energy).toBe(0);
    expect(res.state.coreRelic?.overdraftLockedNextTurn).toBe(2);
    expect(res.state.coreRelic?.overloadSchedulerUsedThisTurn).toBe(true);
    expect(res.state.load!.value).toBe(6); // 2 + 2 (unit) + 2 (overdraft)
    expect(res.events).toContainEqual(expect.objectContaining({ type: 'OVERDRAFT_USED', amount: 2, extraLoad: 2 }));
    expect(isBattleState(res.state)).toBe(true);

    // Synergy 2: next player turn deducts overdraftLockedThisTurn independently of relic_overload_immune
    const nextTurn = nextOwnTurn(res.state);
    expect(nextTurn.coreRelic?.overdraftLockedThisTurn).toBe(2);
    expect(nextTurn.player.maxEnergy).toBe(5);
    expect(nextTurn.player.energy).toBe(3);
    expect(nextTurn.coreRelic?.overloadSchedulerUsedThisTurn).toBe(false);

    // Hero power cannot overdraft
    const hpState = v2Fixture(['relic_overload_scheduler'], 'ops');
    hpState.player.energy = 1;
    expect(getLegalActions(hpState).some(a => a.type === 'USE_HERO_POWER')).toBe(false);
  });

  it('relic_hot_cold_migration: triggers when hand-played card crosses load <6 into 6..9, freezes strongest unfrozen enemy or grants +2 armor once/turn', () => {
    // Synergy 1: crossing 4 -> 6 freezes strongest unfrozen enemy
    const state = v2Fixture(['relic_hot_cold_migration'], 'ops');
    state.load!.value = 4;
    addUnitEx(state, 'unit_taunt_1_3', 'enemy'); // 1 atk
    const strong = addUnitEx(state, 'unit_tank_6_4_8', 'enemy'); // 4 atk
    const u1 = addCardV2(state, 'unit_van_2_3');
    const res1 = reduceBattle(state, { type: 'PLAY_CARD', cardUid: u1 });
    expect(res1.state.coreRelic?.hotColdUsedThisTurn).toBe(true);
    expect(res1.events).toContainEqual({ type: 'RELIC_TRIGGERED', relicId: 'relic_hot_cold_migration' });
    expect(res1.state.enemy.board.find(u => u.uid === strong.uid)!.frozenTurns).toBe(1);
    expect(isBattleState(res1.state)).toBe(true);

    // Synergy 2: crossing 4 -> 6 with no unfrozen enemy grants +2 armor; starting >=6 does NOT trigger
    const s2 = v2Fixture(['relic_hot_cold_migration'], 'concurrency');
    s2.load!.value = 4;
    const u2 = addCardV2(s2, 'unit_van_2_3');
    const res2 = reduceBattle(s2, { type: 'PLAY_CARD', cardUid: u2 });
    expect(res2.state.coreRelic?.hotColdUsedThisTurn).toBe(true);
    expect(res2.state.player.armor).toBe(2);

    const s3 = v2Fixture(['relic_hot_cold_migration'], 'concurrency');
    s3.load!.value = 6; // already >= 6
    const u3 = addCardV2(s3, 'unit_van_2_3');
    const res3 = reduceBattle(s3, { type: 'PLAY_CARD', cardUid: u3 });
    expect(res3.state.coreRelic?.hotColdUsedThisTurn).toBe(false);
  });

  it('throws RuleInvariantError and leaves input state untouched when maxRelicTriggers is exceeded', () => {
    const state = v2Fixture(['relic_overload_scheduler', 'relic_hot_cold_migration'], 'concurrency');
    state.load!.value = 4; // crosses 4 -> 8 (base +2 + overdraft +2), triggering both overload_scheduler AND hot_cold_migration (2 > max 1)
    state.player.energy = 1;
    const uid = addCardV2(state, 'unit_van_2_3');
    const snapshot = structuredClone(state);
    expect(() => reduceBattle(state, { type: 'PLAY_CARD', cardUid: uid }, undefined, { maxRelicTriggers: 1 })).toThrow(RuleInvariantError);
    expect(state).toEqual(snapshot);
  });

  it('validates coreRelic & labMod strictly at the BattleState snapshot boundary', () => {
    const s = v2Fixture(CORE_RELIC_IDS.slice(0, 2));
    expect(isBattleState(s)).toBe(true);

    // Missing coreRelic on rv=2 rejected
    const missingCore = structuredClone(s);
    delete missingCore.coreRelic;
    expect(isBattleState(missingCore)).toBe(false);

    // Present coreRelic on rv=1 rejected
    const v1 = createBattle(ENCOUNTERS[0], { rulesVersion: 1, rng: createSeededRng(7) }).state;
    expect(isBattleState(v1)).toBe(true);
    expect(isBattleState({ ...v1, coreRelic: s.coreRelic })).toBe(false);

    // Invalid labMod on spell rejected
    const badSpellLab = structuredClone(s);
    badSpellLab.player.hand.push({ uid: `entity_${badSpellLab.nextUid++}`, defId: 'spell_dmg_1_2', labMod: { kind: 'keyword', keyword: 'rush' } });
    expect(isBattleState(badSpellLab)).toBe(false);

    // Invalid cost_minus_1 on 1-cost card rejected
    const badCostLab = structuredClone(s);
    badCostLab.player.hand.push({ uid: `entity_${badCostLab.nextUid++}`, defId: 'unit_rush_1_1', labMod: { kind: 'cost_minus_1' } });
    expect(isBattleState(badCostLab)).toBe(false);
  });
});

describe('Phase 2 twelve bespoke v2 upgrades & labMod coexistence', () => {
  it('registers all 12 bespoke upgrades with structured mechanism changes while freezing v0/v1', () => {
    expect(V2_BESPOKE_UPGRADE_IDS).toHaveLength(12);
    for (const id of V2_BESPOKE_UPGRADE_IDS) {
      const sumV2 = getUpgradeSummary(id, 2);
      expect(sumV2.mechanismChanges.length, id).toBeGreaterThan(0);
      const sumV1 = getUpgradeSummary(id, 1);
      expect(sumV1.mechanismChanges, id).toEqual([]);
      const sumV0 = getUpgradeSummary(id, 0);
      expect(sumV0.mechanismChanges, id).toEqual([]);
    }
  });

  it('executes each bespoke v2 upgrade mechanism accurately in battle', () => {
    // 1. unit_rush_draw_2_2_1+: death reduces load by 2
    {
      const s = v2Fixture();
      s.load!.value = 5;
      const u = addUnitEx(s, 'unit_rush_draw_2_2_1', 'player', { upgraded: true });
      const e = addUnitEx(s, 'unit_tank_6_4_8', 'enemy');
      const r = reduceBattle(s, { type: 'ATTACK', attackerUid: u.uid, target: { kind: 'unit', uid: e.uid } });
      expect(r.state.load!.value).toBe(3);
    }
    // 2. unit_death_summon_4_3_3+: death summons 2 copy tokens
    {
      const s = v2Fixture();
      const u = addUnitEx(s, 'unit_death_summon_4_3_3', 'player', { upgraded: true });
      u.health = 1;
      const e = addUnitEx(s, 'unit_tank_6_4_8', 'enemy');
      const r = reduceBattle(s, { type: 'ATTACK', attackerUid: u.uid, target: { kind: 'unit', uid: e.uid } });
      expect(r.state.player.board.filter(b => b.defId === 'token_copy_2_2')).toHaveLength(2);
    }
    // 3. unit_hpa_autoscaler_3_2_3+: summons extra token with >=1 other ally (instead of >=2)
    {
      const s = v2Fixture();
      addUnitEx(s, 'unit_van_2_3', 'player');
      const r = playV2(s, 'unit_hpa_autoscaler_3_2_3', undefined, true);
      expect(r.state.player.board.some(b => b.defId === 'token_rush_1_1')).toBe(true);
    }
    // 4. unit_gc_reaper_5_4_4+: gains shield on entry when >=2 allies died this turn
    {
      const s = v2Fixture();
      s.player.unitsDiedThisTurn = 2;
      const r = playV2(s, 'unit_gc_reaper_5_4_4', undefined, true);
      expect(r.state.player.board[0].hasShield).toBe(true);
    }
    // 5. unit_shield_reflector_3_2_4+: first own-turn shield break reduces load by 2
    {
      const s = v2Fixture();
      s.load!.value = 6;
      const u = addUnitEx(s, 'unit_shield_reflector_3_2_4', 'player', { upgraded: true });
      u.shieldBreakFirstLoadReduction = 2;
      const e = addUnitEx(s, 'unit_van_2_3', 'enemy');
      const r = reduceBattle(s, { type: 'ATTACK', attackerUid: u.uid, target: { kind: 'unit', uid: e.uid } });
      expect(r.state.load!.value).toBe(4);
    }
    // 6. unit_shield_draw_3_3_2+: gains taunt and +2 HP when at high load after drawing
    {
      const s = v2Fixture();
      s.load!.value = 5; // +2 on unit play => 7 (high load)
      const r = playV2(s, 'unit_shield_draw_3_3_2', undefined, true);
      const u = r.state.player.board[0];
      expect(u.hasTaunt).toBe(true);
      expect(u.health).toBe(4);
    }
    // 7. unit_fortress_bastion_5_3_7+: ceil(armor/2) with min 2
    {
      const s = v2Fixture();
      s.player.armor = 1; // +4 armor = 5 -> ceil(5/2)=3 damage to enemy
      const e = addUnitEx(s, 'unit_tank_6_4_8', 'enemy');
      e.hasShield = false;
      const hpBefore = e.health;
      expect(hpBefore).toBe(7); // v2 base balance trimmed unit_tank_6_4_8 HP to 7
      const r = playV2(s, 'unit_fortress_bastion_5_3_7', undefined, true);
      expect(r.state.enemy.board.find(x => x.uid === e.uid)!.health).toBe(hpBefore - 3);
    }
    // 8. unit_frost_sentinel_2_2_3+: onPlay freezes highest-ATK unfrozen enemy
    {
      const s = v2Fixture();
      addUnitEx(s, 'unit_taunt_1_3', 'enemy');
      const high = addUnitEx(s, 'unit_tank_6_4_8', 'enemy');
      const r = playV2(s, 'unit_frost_sentinel_2_2_3', undefined, true);
      expect(r.state.enemy.board.find(x => x.uid === high.uid)!.frozenTurns).toBe(1);
    }
    // 9. unit_script_runner_3_2_3+: spell chain hits cap raised to 7
    {
      const def = getEffectiveCardDef('unit_script_runner_3_2_3', true, 2);
      expect(def.onPlayEffects?.[0]).toMatchObject({ type: 'spell_chain_random_hits', maxHits: 7 });
    }
    // 10. spell_canary_fanout_2+: triggers extra draw+energy at >=2 allies
    {
      const s = v2Fixture();
      addUnitEx(s, 'unit_van_2_3', 'player');
      addUnitEx(s, 'unit_van_2_3', 'player');
      const energyBefore = s.player.energy;
      const r = playV2(s, 'spell_canary_fanout_2', undefined, true);
      expect(r.state.player.hand.length).toBe(1);
      expect(r.state.player.energy).toBe(energyBefore - 2 + 1);
    }
    // 11. spell_armor_slam_2+: +3 armor, kill reduces load by 3
    {
      const s = v2Fixture();
      s.load!.value = 6;
      const e = addUnitEx(s, 'unit_rush_1_1', 'enemy');
      const r = playV2(s, 'spell_armor_slam_2', { kind: 'unit', uid: e.uid }, true);
      expect(r.state.player.armor).toBe(3);
      expect(r.state.enemy.board).toHaveLength(0);
      expect(r.state.load!.value).toBe(5); // 6 + 2 (spell) - 3 (kill)
    }
    // 12. spell_cryo_shatter_4+: reduces load by 1 per originally frozen enemy (max 3)
    {
      const s = v2Fixture();
      s.load!.value = 6;
      const e1 = addUnitEx(s, 'unit_tank_6_4_8', 'enemy'); e1.frozenTurns = 1;
      const e2 = addUnitEx(s, 'unit_tank_6_4_8', 'enemy'); e2.frozenTurns = 1;
      const r = playV2(s, 'spell_cryo_shatter_4', undefined, true);
      expect(r.state.load!.value).toBe(6); // 6 + 2 (spell) - 2 (2 frozen hits)
    }
  });

  it('supports labMod + upgraded coexistence without clobbering either', () => {
    const def = getEffectiveCardDef('unit_fortress_bastion_5_3_7', true, 2, { kind: 'cost_minus_1' });
    expect(def.cost).toBe(4);
    expect(def.onPlayEffects?.some(e => e.type === 'damage_equal_armor' && e.roundUpHalf)).toBe(true);

    const kwDef = applyLabModToCardDef(CARDS_BY_ID.unit_van_2_3, { kind: 'keyword', keyword: 'rush' });
    expect(kwDef.keywords).toContain('rush');
    expect(CARDS_BY_ID.unit_van_2_3.keywords).not.toContain('rush');
  });
});

describe('Phase 2 anti-loop stress test (5,000 random legal-action battles)', () => {
  it('completes 5,000 random legal-action battles with core relics & bespoke upgrades with zero loops, zero invalid snapshots, zero post-end events', () => {
    const encounters = Object.values(ENCOUNTERS_BY_ID);
    const classes: BattleState['playerClassId'][] = ['concurrency', 'resilience', 'ops'];
    const deckTemplate = [
      'unit_rush_draw_2_2_1', 'unit_death_summon_4_3_3', 'unit_hpa_autoscaler_3_2_3',
      'unit_gc_reaper_5_4_4', 'unit_shield_reflector_3_2_4', 'unit_shield_draw_3_3_2',
      'unit_fortress_bastion_5_3_7', 'unit_frost_sentinel_2_2_3', 'unit_script_runner_3_2_3',
      'spell_canary_fanout_2', 'spell_armor_slam_2', 'spell_cryo_shatter_4',
      'spell_buff_2', 'spell_draw_2', 'spell_aoe_3_2', 'unit_mvcc_5_4_5',
    ];
    for (let i = 0; i < 5000; i++) {
      const seed = (i + 1) * 7919;
      const rng = createSeededRng(seed);
      const enc = encounters[i % encounters.length];
      const classId = classes[i % 3];
      const r1 = CORE_RELIC_IDS[i % CORE_RELIC_IDS.length];
      const r2 = CORE_RELIC_IDS[(i + 2) % CORE_RELIC_IDS.length];
      const deck = deckTemplate.map((defId, idx) => ({
        uid: `card_${idx + 1}`,
        defId,
        upgraded: (i + idx) % 2 === 0,
        ...(idx === 0 ? { labMod: { kind: 'cost_minus_1' as const } } : {}),
      }));
      let { state } = createBattle(enc, {
        playerClassId: classId,
        relicIds: [`relic_class_${classId}`, r1, r2],
        deck,
        rulesVersion: 2,
        rng,
      });
      state.mulliganDone = true;
      let steps = 0;
      while (state.phase === 'playing' && steps < 400 && state.turn < 60) {
        if (state.activeSide === 'enemy') {
          const actions = getLegalActions(state);
          const pick = actions[Math.floor(rng() * actions.length)];
          const res = reduceBattle(state, pick, rng);
          const endIdx = res.events.findIndex(e => e.type === 'BATTLE_ENDED');
          expect(endIdx === -1 || endIdx === res.events.length - 1).toBe(true);
          state = res.state;
        } else {
          const actions = getLegalActions(state);
          const nonEnd = actions.filter(a => a.type !== 'END_TURN');
          const pick = nonEnd.length && rng() < 0.8 ? nonEnd[Math.floor(rng() * nonEnd.length)] : actions[Math.floor(rng() * actions.length)];
          const res = reduceBattle(state, pick, rng);
          const endIdx = res.events.findIndex(e => e.type === 'BATTLE_ENDED');
          expect(endIdx === -1 || endIdx === res.events.length - 1).toBe(true);
          state = res.state;
        }
        steps++;
      }
      expect(state.phase, `battle ${i} stuck at turn ${state.turn}`).toBe('ended');
      if (i % 25 === 0) {
        expect(isBattleState(JSON.parse(JSON.stringify(state)))).toBe(true);
      }
    }
  }, 60000);
});

describe('Wave 1 Codex audit regressions (P0-01, P1-02 battle, P1-03, P1-05, P2-03)', () => {
  it('P0-01: settles unit deaths before 3rd-spell draw when Ops 3rd-spell relic damage triggers Abyss Boss anti_swarm phase shift and across seed 403869 runs', () => {
    // 1. Direct minimal repro matching the exact original anti_swarm failure:
    //    3 player units (>=3 forces Abyss adaptiveMode = 'anti_swarm' -> 2 AoE dmg to all player units!)
    //    Ops 3rd spell relic 2-dmg crosses phase 2 -> AoE kills 2-HP ally -> MUST emit UNIT_DIED BEFORE 3rd-spell CARD_DRAWN and leave zero 0-HP units!
    const { state: s } = createBattle(ENCOUNTERS_BY_ID.enc_boss_abyss, {
      relicIds: ['relic_class_ops'],
      playerClassId: 'ops',
      rulesVersion: 2,
      rng: createSeededRng(403869),
    });
    s.mulliganDone = true;
    s.player.energy = 10;
    s.player.maxEnergy = 10;
    s.player.cardsPlayedThisBattle = 2;
    s.player.cardsPlayedThisTurn = 2;
    s.player.spellsPlayedThisTurn = 2;
    s.load!.playedDefIds = ['spell_pipeline_zero_0'];
    s.player.discardPile = [
      { uid: `entity_${s.nextUid++}`, defId: 'spell_pipeline_zero_0', playedTurn: s.turn },
      { uid: `entity_${s.nextUid++}`, defId: 'spell_pipeline_zero_0', playedTurn: s.turn },
    ];
    s.enemy.hp = (s.enemyPhaseTwoHpThreshold ?? 22) + 3; // spell_dmg_1_2 deals 2 -> threshold+1; ops 3rd spell deals 2 -> crosses phase 2!
    s.enemy.armor = 0;
    s.enemyPhaseTwoTriggered = false;
    s.player.board = [];
    const survivorA = addUnitEx(s, 'unit_taunt_3_2_5', 'player');
    survivorA.health = 4;
    const survivorB = addUnitEx(s, 'unit_taunt_3_2_5', 'player');
    survivorB.health = 4;
    const victim = addUnitEx(s, 'unit_race_detector_2_2_2', 'player');
    victim.health = 2;
    victim.hasShield = false;
    // Ensure >= 3 cards in deck and hand room so Ops 3rd spell triggers draw(1)
    while (s.player.deck.length < 5) s.player.deck.push({ uid: `entity_${s.nextUid++}`, defId: 'unit_van_2_3' });
    s.player.hand = [];
    const cardUid = addCardV2(s, 'spell_dmg_1_2', 'player');
    const res = reduceBattle(s, { type: 'PLAY_CARD', cardUid, target: { kind: 'hero', side: 'enemy' } }, createSeededRng(403869));
    expect(res.state.enemyPhaseTwoTriggered).toBe(true);
    expect(res.state.enemyAdaptiveMode).toBe('anti_swarm');
    const diedIdx = res.events.findIndex(e => e.type === 'UNIT_DIED' && e.unitUid === victim.uid);
    const drawIdx = res.events.findIndex(e => e.type === 'CARD_DRAWN' && e.side === 'player');
    expect(diedIdx).toBeGreaterThan(-1);
    expect(drawIdx).toBeGreaterThan(diedIdx);
    expect(res.state.player.board).toHaveLength(2);
    expect(res.state.player.board.every(u => u.health > 0)).toBe(true);
    expect(res.state.enemy.board.every(u => u.health > 0)).toBe(true);
    expect(isBattleState(JSON.parse(JSON.stringify(res.state)))).toBe(true);

    // 2. Full seed 403869 Abyss Ops run at L0 and L5 checking isBattleState after EVERY single action
    for (const asc of [0, 5]) {
      let run = createNewRun(403869, { campaignId: 'campaign_abyss', classId: 'ops', ascensionLevel: asc, rulesVersion: 2, debug: true });
      const rng = createSeededRng(403869 ^ 0x53494d);
      for (let layer = 1; layer <= 10 && run.status !== 'defeat'; layer++) {
        const reachable = run.currentNodeId
          ? run.map.nodes.find(n => n.id === run.currentNodeId)!.nextIds
          : [run.map.startNodeId];
        run = chooseMapNode(run, reachable[Math.floor(rng() * reachable.length)]);
        const node = run.map.nodes.find(n => n.id === run.currentNodeId)!;
        if (run.status === 'in_battle') {
          const started = startCurrentBattle(run);
          run = started.run;
          let b = started.state;
          b.mulliganDone = true;
          let steps = 0;
          while (b.phase === 'playing' && steps < 600 && b.turn < 70) {
            const act = chooseAiAction(b) ?? { type: 'END_TURN' as const };
            const r = reduceBattle(b, act, rng);
            const endIdx = r.events.findIndex(e => e.type === 'BATTLE_ENDED');
            expect(endIdx === -1 || endIdx === r.events.length - 1).toBe(true);
            expect(r.state.player.board.every(u => u.health > 0)).toBe(true);
            expect(r.state.enemy.board.every(u => u.health > 0)).toBe(true);
            expect(isBattleState(JSON.parse(JSON.stringify(r.state)))).toBe(true);
            b = r.state;
            steps++;
          }
          expect(b.phase).toBe('ended');
          run = resolveBattleOutcome(run, b.winner!, { playerHp: b.player.hp, cardsPlayed: b.player.cardsPlayedThisBattle, turns: b.turn, encounteredCardIds: [] });
          if (run.status === 'reward') {
            run = resolvePostBattleQuiz(run, true);
            run = pickRewardCardPack(run, 0);
            if (run.rewardOffer && !run.rewardOffer.relicPicked) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]);
          }
        } else if (run.status === 'event') {
          const ev = getEventDef(node.eventId!, 2);
          const opt = ev.options[0];
          const tempId = opt.effects.some(e => e.type === 'choose_temp_upgraded_card') ? getReleaseDrillTempChoices(run, node.id)[0] : undefined;
          const uid = opt.effects.some(e => e.type === 'remove_chosen_card' || e.type === 'upgrade_chosen_card' || (e.type === 'add_timed_effect' && e.requiresTargetCard)) ? run.deck[0]?.uid : undefined;
          run = resolveEventChoice(run, 0, uid, tempId);
        } else if (run.status === 'market') {
          run = leaveMarket(run);
        } else if (run.status === 'lab') {
          run = leaveLab(run);
        } else if (run.status === 'camp') {
          run.status = 'map';
        }
      }
    }
  });

  it('P1-05: marks Active-Active Cluster clone as generated, keeps GC Collector copying real unit B, and preserves generated across bounce/replay', () => {
    const s = v2Fixture(['relic_gc_collector', 'relic_active_active_cluster'], 'concurrency');
    const unitA = addUnitEx(s, 'unit_draw_death_3_3_3', 'player'); // cost 3
    const unitB = addUnitEx(s, 'unit_taunt_1_3', 'player');
    const sac1 = addCardV2(s, 'spell_graceful_drain_1', 'player');
    const sac2 = addCardV2(s, 'spell_graceful_drain_1', 'player');
    const sac3 = addCardV2(s, 'spell_graceful_drain_1', 'player');

    // 1. Kill real unit A -> Active-Active summons 1-HP clone A' with generated: true
    let r = reduceBattle(s, { type: 'PLAY_CARD', cardUid: sac1, target: { kind: 'unit', uid: unitA.uid } });
    const cloneA = r.state.player.board.find(u => u.defId === 'unit_draw_death_3_3_3');
    expect(cloneA).toBeDefined();
    expect(cloneA!.health).toBe(1);
    expect(cloneA!.generated).toBe(true);
    expect(r.state.coreRelic?.lastNonTokenAllyDead?.defId).toBe('unit_draw_death_3_3_3');

    // 2. Kill real unit B -> lastNonTokenAllyDead updates to unit_taunt_1_3
    r = reduceBattle(r.state, { type: 'PLAY_CARD', cardUid: sac2, target: { kind: 'unit', uid: unitB.uid } });
    expect(r.state.coreRelic?.lastNonTokenAllyDead?.defId).toBe('unit_taunt_1_3');

    // 3. Kill clone A' (3rd death) -> clone A' MUST NOT overwrite lastNonTokenAllyDead; GC copies unit B!
    r = reduceBattle(r.state, { type: 'PLAY_CARD', cardUid: sac3, target: { kind: 'unit', uid: cloneA!.uid } });
    const genEv = r.events.find(e => e.type === 'CARD_GENERATED' && e.source === 'relic_gc_collector');
    expect(genEv?.type === 'CARD_GENERATED' ? genEv.defId : undefined).toBe('unit_taunt_1_3');
    expect(r.state.coreRelic?.lastNonTokenAllyDead?.defId).toBe('unit_taunt_1_3');

    // 4. Bounce clone A' to hand and replay it -> generated flag survives bounce -> replay -> cannot trigger Active-Active!
    const s2 = v2Fixture(['relic_active_active_cluster', 'relic_gc_collector'], 'concurrency');
    const clone2 = addUnitEx(s2, 'unit_draw_death_3_3_3', 'player');
    clone2.generated = true;
    const bounceCard = addCardV2(s2, 'spell_bounce_1', 'player');
    const afterBounce = reduceBattle(s2, { type: 'PLAY_CARD', cardUid: bounceCard, target: { kind: 'unit', uid: clone2.uid } });
    const handClone = afterBounce.state.player.hand.find(c => c.uid === clone2.uid);
    expect(handClone?.generated).toBe(true);
    const afterReplay = reduceBattle(afterBounce.state, { type: 'PLAY_CARD', cardUid: handClone!.uid, position: 0 });
    const boardClone = afterReplay.state.player.board.find(u => u.defId === 'unit_draw_death_3_3_3')!;
    expect(boardClone.generated).toBe(true);
    const killClone = addCardV2(afterReplay.state, 'spell_graceful_drain_1', 'player');
    const afterKill = reduceBattle(afterReplay.state, { type: 'PLAY_CARD', cardUid: killClone, target: { kind: 'unit', uid: boardClone.uid } });
    // Active-Active must NOT trigger on generated unit!
    expect(afterKill.state.coreRelic?.activeClusterUsed).toBe(false);
    expect(afterKill.state.coreRelic?.lastNonTokenAllyDead).toBeUndefined();
  });

  it('P1-03: Ops AI lethal search finds both v2 3-dmg hero power lethal and 3rd-spell relic + hero power lethal consistently with advise()', () => {
    // Case 1: Enemy hero 6 HP, empty enemy board, player has 3 energy + spell_dmg_1_2 (1 cost, 3 dmg with spell+1 or 2 dmg -> wait: base 2 dmg + 1? Let's match exact 6 HP with spell_dmg_1_2 upgraded or spell_dmg_1_2 + relic_spell_damage_plus_1 -> 3+3=6!)
    const s1 = v2Fixture(['relic_class_ops', 'relic_spell_damage_plus_1'], 'ops');
    s1.turn = 9;
    s1.player.energy = 3;
    s1.player.maxEnergy = 9;
    s1.load!.value = 4;
    s1.load!.classBonusUsed = true;
    s1.enemy.hp = 6;
    s1.enemy.armor = 0;
    s1.enemy.board = [];
    s1.player.board = [];
    s1.player.hand = [];
    addCardV2(s1, 'spell_dmg_1_2', 'player'); // 1 cost -> 3 dmg (with relic_spell_damage_plus_1), refunds +1 energy on 1st spell
    addCardV2(s1, 'unit_shield_2_2', 'player');

    const lethal1 = findLethal(s1);
    expect(lethal1).toBeDefined();
    expect(advise(s1)?.kind).toBe('lethal');
    let cur1 = structuredClone(s1);
    for (let step = 0; step < 5 && cur1.phase === 'playing' && cur1.activeSide === 'player'; step++) {
      const act = chooseAiAction(cur1)!;
      cur1 = reduceBattle(cur1, act).state;
    }
    expect(cur1.winner).toBe('player');

    // Case 2: 3rd spell triggers Ops relic +2 hero dmg + energy refund unlocking 3-dmg hero power = 5 dmg lethal
    const s2 = v2Fixture(['relic_class_ops'], 'ops');
    s2.turn = 7;
    s2.player.energy = 1; // 0-cost spell -> 3rd spell grants +1 energy -> total 2 energy -> hero power 3 dmg!
    s2.player.maxEnergy = 7;
    s2.player.spellsPlayedThisTurn = 2;
    s2.load!.value = 2;
    s2.load!.classBonusUsed = true;
    s2.enemy.hp = 5;
    s2.enemy.armor = 0;
    s2.enemy.board = [];
    s2.player.board = [];
    s2.player.hand = [];
    addCardV2(s2, 'spell_pipeline_zero_0', 'player'); // 0 cost non-damage spell -> 3rd spell triggers 2 hero dmg + 1 energy -> hero power 3 dmg = 5!

    const lethal2 = findLethal(s2);
    expect(lethal2).toBeDefined();
    let cur2 = structuredClone(s2);
    for (let step = 0; step < 4 && cur2.phase === 'playing' && cur2.activeSide === 'player'; step++) {
      const act = chooseAiAction(cur2)!;
      cur2 = reduceBattle(cur2, act).state;
    }
    expect(cur2.winner).toBe('player');

    // Case 3 (Codex R2 exact 8-HP repro): Ops + relic_event_sourcing, first spell_dmg_1_2 -> hero, 2nd spell_draw_2,
    // 3rd spell_pipeline_zero_0 triggers Event Sourcing replay (3 dmg) + Ops 3rd spell (2 dmg, +1 energy) + Hero Power (3 dmg) = 8 lethal!
    const s3 = v2Fixture(['relic_class_ops', 'relic_event_sourcing'], 'ops');
    s3.turn = 7;
    s3.player.energy = 2;
    s3.player.maxEnergy = 7;
    s3.player.cardsPlayedThisBattle = 2;
    s3.player.cardsPlayedThisTurn = 2;
    s3.player.spellsPlayedThisTurn = 2;
    s3.load!.value = 6;
    s3.load!.classBonusUsed = true;
    s3.load!.playedDefIds = ['spell_dmg_1_2', 'spell_draw_2'];
    const s3FirstUid = `entity_${s3.nextUid++}`;
    s3.player.discardPile = [
      { uid: s3FirstUid, defId: 'spell_dmg_1_2', playedTurn: 7 },
      { uid: `entity_${s3.nextUid++}`, defId: 'spell_draw_2', playedTurn: 7 },
    ];
    s3.coreRelic!.firstEligibleSpellThisTurn = { cardUid: s3FirstUid, defId: 'spell_dmg_1_2', target: { kind: 'hero', side: 'enemy' } };
    s3.enemy.hp = 8;
    s3.enemy.armor = 0;
    s3.enemy.board = [];
    s3.player.board = [];
    s3.player.hand = [];
    addCardV2(s3, 'spell_pipeline_zero_0', 'player');
    addCardV2(s3, 'unit_race_detector_2_2_2', 'player');
    expect(isBattleState(JSON.parse(JSON.stringify(s3)))).toBe(true);
    const lethal3 = findLethal(s3);
    expect(lethal3).toBeDefined();
    expect(advise(s3)?.kind).toBe('lethal');
    let cur3 = structuredClone(s3);
    for (let step = 0; step < 5 && cur3.phase === 'playing' && cur3.activeSide === 'player'; step++) {
      const act = chooseAiAction(cur3)!;
      cur3 = reduceBattle(cur3, act).state;
    }
    expect(cur3.winner).toBe('player');

    // Case 4 (Codex R3 exact 9-HP CAS + Event Sourcing repro): Ops + relic_event_sourcing, played 2 ineligible spells
    // (spell_pipeline_zero_0 + spell_idempotent_3), 3rd spell CAS buffs ready 1/3 taunt (+2 -> 3, replay +1 -> 4)
    // + Ops 3rd spell (2 dmg, +1 energy) + Hero Power (3 dmg) = 9 exact deterministic lethal!
    const s4 = v2Fixture(['relic_class_ops', 'relic_event_sourcing'], 'ops', 252);
    s4.turn = 5;
    s4.player.energy = 2;
    s4.player.maxEnergy = 5;
    s4.player.cardsPlayedThisBattle = 2;
    s4.player.cardsPlayedThisTurn = 2;
    s4.player.spellsPlayedThisTurn = 2;
    s4.load!.value = 5;
    s4.load!.playedDefIds = ['spell_pipeline_zero_0', 'spell_idempotent_3'];
    s4.load!.idempotentActive = true;
    s4.player.discardPile = [
      { uid: `entity_${s4.nextUid++}`, defId: 'spell_pipeline_zero_0', playedTurn: 5 },
      { uid: `entity_${s4.nextUid++}`, defId: 'spell_idempotent_3', playedTurn: 5 },
    ];
    s4.enemy.hp = 9;
    s4.enemy.armor = 0;
    s4.enemy.board = [];
    s4.player.board = [];
    const taunt = addUnitEx(s4, 'unit_taunt_1_3', 'player');
    taunt.summonedThisTurn = false;
    taunt.attacksRemaining = 1;
    s4.player.hand = [];
    addCardV2(s4, 'spell_cas_buff_1', 'player');
    addCardV2(s4, 'unit_race_detector_2_2_2', 'player');
    expect(isBattleState(JSON.parse(JSON.stringify(s4)))).toBe(true);
    const lethal4 = findLethal(s4);
    expect(lethal4).toBeDefined();
    expect(advise(s4)?.kind).toBe('lethal');
    let cur4 = structuredClone(s4);
    for (let step = 0; step < 6 && cur4.phase === 'playing' && cur4.activeSide === 'player'; step++) {
      const act = chooseAiAction(cur4)!;
      cur4 = reduceBattle(cur4, act).state;
    }
    expect(cur4.winner).toBe('player');

    // Case 5 (Codex R4 P1-01 seed 383): v0/v1 Ops + relic_spell_discount, 4 energy, 10 HP enemy:
    // 0-cost spell_dmg_1_2 (+1 energy -> 5, 2 dmg) -> 5-cost spell_big_burst_6 (6 dmg) -> 2-atk unit = exact 10 lethal!
    for (const rv of [0, 1] as const) {
      const legacy = createBattle(ENCOUNTERS[0], {
        rulesVersion: rv,
        playerClassId: 'ops',
        relicIds: ['relic_class_ops', 'relic_spell_discount'],
        rng: createSeededRng(383),
      }).state;
      legacy.turn = 7;
      legacy.mulliganDone = true;
      legacy.player.energy = 4;
      legacy.player.maxEnergy = 7;
      legacy.player.heroPowerUsedThisTurn = true;
      legacy.enemy.hp = 10;
      legacy.enemy.armor = 0;
      legacy.enemy.board = [];
      legacy.player.board = [];
      const u = addUnitEx(legacy, 'unit_van_2_3', 'player');
      u.summonedThisTurn = false;
      u.attacksRemaining = 1;
      legacy.player.hand = [];
      addCardV2(legacy, 'spell_dmg_1_2', 'player');
      addCardV2(legacy, 'spell_big_burst_6', 'player');
      addCardV2(legacy, 'spell_aoe_freeze_4', 'player');
      expect(isBattleState(legacy)).toBe(true);
      expect(findLethal(legacy)).toBeDefined();
      let curL = structuredClone(legacy);
      for (let step = 0; step < 6 && curL.phase === 'playing' && curL.activeSide === 'player'; step++) {
        curL = reduceBattle(curL, chooseAiAction(curL)!).state;
      }
      expect(curL.winner).toBe('player');
    }

    // Case 6 (Codex R4 P1-01 seed 181): v2 Ops + relic_spell_discount + relic_script_macro_engine, 2 energy -> 3 -> 3 -> 5 -> 5-cost burst + Ops 3rd spell + board = 10 lethal!
    const s181 = v2Fixture(['relic_class_ops', 'relic_spell_discount', 'relic_script_macro_engine'], 'ops', 181);
    s181.turn = 7;
    s181.player.energy = 2;
    s181.player.maxEnergy = 7;
    s181.player.heroPowerUsedThisTurn = true;
    s181.enemy.hp = 10;
    s181.enemy.armor = 0;
    s181.enemy.board = [];
    addUnitEx(s181, 'enemy_zombie_coro_1_2_1', 'enemy');
    s181.player.board = [];
    const u181 = addUnitEx(s181, 'unit_van_2_3', 'player');
    u181.summonedThisTurn = false;
    u181.attacksRemaining = 1;
    s181.player.hand = [];
    addCardV2(s181, 'spell_debuff_draw_1', 'player');
    addCardV2(s181, 'spell_debuff_draw_1', 'player');
    addCardV2(s181, 'spell_bounce_1', 'player');
    addCardV2(s181, 'spell_big_burst_6', 'player');
    expect(isBattleState(s181)).toBe(true);
    expect(findLethal(s181)).toBeDefined();
    let cur181 = structuredClone(s181);
    for (let step = 0; step < 8 && cur181.phase === 'playing' && cur181.activeSide === 'player'; step++) {
      cur181 = reduceBattle(cur181, chooseAiAction(cur181)!).state;
    }
    expect(cur181.winner).toBe('player');

    // Case 7 (Codex R5 P1-01-A / R6 P2-01 seed 496): v0/v1 strictly preserve Phase 1 canUsePower(state) semantics
    // even with an unaffordable combo_gain_energy card in hand AND 1 played unit earlier this turn (distinguishes ea6f806!)
    const enc2 = ENCOUNTERS.find(e => e.id === 'enc_2_leak')!;
    for (const rv of [0, 1] as const) {
      const s496 = createBattle(enc2, {
        rulesVersion: rv,
        playerClassId: 'ops',
        relicIds: ['relic_class_ops', 'relic_spell_discount'],
        rng: createSeededRng(496),
      }).state;
      s496.turn = 11;
      s496.mulliganDone = true;
      s496.player.energy = 1;
      s496.player.maxEnergy = 10;
      s496.player.cardsPlayedThisBattle = 5;
      s496.player.cardsPlayedThisTurn = 1;
      s496.player.unitsPlayedThisTurn = 1;
      if (s496.load) {
        s496.load.value = 6;
        s496.load.classBonusUsed = true;
        s496.load.playedDefIds = ['unit_rush_1_1'];
      }
      s496.player.heroPowerUsedThisTurn = false;
      s496.player.heroPowerCooldownLeft = 0;
      s496.enemy.hp = 5;
      s496.enemy.armor = 0;
      s496.enemy.board = [];
      s496.player.board = [];
      s496.player.hand = [];
      addCardV2(s496, 'spell_dmg_1_2', 'player');
      const pipeUid = addCardV2(s496, 'spell_pipeline_zero_0', 'player');
      addCardV2(s496, 'unit_spi_hook_3_3_3', 'player');
      expect(isBattleState(s496)).toBe(true);
      expect(findLethal(s496)).toBeUndefined();
      const firstAct = chooseAiAction(s496);
      expect(firstAct?.type).toBe('PLAY_CARD');
      if (firstAct?.type === 'PLAY_CARD') expect(firstAct.cardUid).toBe(pipeUid);
    }

    // Case 8 (Codex R5 P1-01-B seeds 1 & 39): v2 Concurrency 2nd-card +1 atk is deterministic with 1 ally
    // (8 HP enemy: 4-atk unit + 3 combo dmg + 1 concurrency 2nd-card buff = 8 exact lethal),
    // and stays non-deterministic (findLethal === undefined) when 2 allies make the +1 atk target random!
    for (const seed of [1, 39]) {
      const sConc = v2Fixture(['relic_class_concurrency'], 'concurrency', seed);
      sConc.turn = 11;
      sConc.player.energy = 3;
      sConc.player.maxEnergy = 10;
      sConc.player.cardsPlayedThisBattle = 2;
      sConc.player.cardsPlayedThisTurn = 1;
      sConc.player.spellsPlayedThisTurn = 1;
      sConc.load!.value = 2;
      sConc.load!.playedDefIds = ['spell_team_buff_4'];
      const teamBuffUid = `entity_${sConc.nextUid++}`;
      sConc.player.discardPile = [{ uid: teamBuffUid, defId: 'spell_team_buff_4', playedTurn: 11 }];
      sConc.coreRelic!.firstEligibleSpellThisTurn = { cardUid: teamBuffUid, defId: 'spell_team_buff_4' };
      sConc.enemy.hp = 8;
      sConc.enemy.armor = 0;
      sConc.enemy.board = [];
      sConc.player.board = [];
      const solo = addUnitEx(sConc, 'unit_rush_1_1', 'player');
      solo.attack = 4;
      solo.health = 2;
      solo.maxHealth = 2;
      solo.summonedThisTurn = false;
      solo.attacksRemaining = 1;
      sConc.player.hand = [];
      addCardV2(sConc, 'spell_dmg_1_2', 'player');
      addCardV2(sConc, 'unit_onplay_spawn_2_1_1', 'player');
      expect(isBattleState(sConc)).toBe(true);
      expect(findLethal(sConc)).toBeDefined();
      let curC = structuredClone(sConc);
      for (let step = 0; step < 5 && curC.phase === 'playing' && curC.activeSide === 'player'; step++) {
        curC = reduceBattle(curC, chooseAiAction(curC)!, createSeededRng(seed)).state;
      }
      expect(curC.winner).toBe('player');

      // Multi-ally case: second ally has attacksRemaining=0 -> +1 atk buff target is random (1/2 chance) -> findLethal MUST NOT claim deterministic lethal!
      const sRand = structuredClone(sConc);
      const sleepy = addUnitEx(sRand, 'unit_taunt_1_3', 'player');
      sleepy.summonedThisTurn = true;
      sleepy.attacksRemaining = 0;
      expect(isBattleState(sRand)).toBe(true);
      expect(findLethal(sRand)).toBeUndefined();
    }

    // Case 9 (Codex R6 P1-01 seed 285084): Concurrency 2nd-card sacrifice removes spent ally so sole remaining ally deterministically gains +1 atk -> lethal for BOTH AI and Tactical Advisor!
    {
      const sSac = v2Fixture(['relic_class_concurrency'], 'concurrency', 285084);
      sSac.turn = 9;
      sSac.player.energy = 1;
      sSac.player.maxEnergy = 9;
      sSac.player.cardsPlayedThisBattle = 6;
      sSac.player.cardsPlayedThisTurn = 1;
      sSac.player.unitsPlayedThisTurn = 1;
      sSac.load!.value = 4;
      sSac.load!.playedDefIds = ['unit_rush_1_1'];
      sSac.enemy.hp = 4;
      sSac.enemy.armor = 0;
      sSac.enemy.board = [];
      sSac.player.board = [];
      const spent = addUnitEx(sSac, 'unit_van_2_3', 'player');
      spent.attack = 4;
      spent.summonedThisTurn = false;
      spent.attacksRemaining = 0;
      const ready = addUnitEx(sSac, 'unit_van_2_3', 'player');
      ready.attack = 3;
      ready.summonedThisTurn = false;
      ready.attacksRemaining = 1;
      sSac.player.hand = [];
      addCardV2(sSac, 'spell_graceful_drain_1', 'player');
      expect(isBattleState(sSac)).toBe(true);
      expect(findLethal(sSac)).toBeDefined();
      expect(advise(sSac)?.kind).toBe('lethal');
      let curS = structuredClone(sSac);
      for (let step = 0; step < 5 && curS.phase === 'playing' && curS.activeSide === 'player'; step++) {
        curS = reduceBattle(curS, chooseAiAction(curS)!, createSeededRng(285084)).state;
      }
      expect(curS.winner).toBe('player');

      // 3-ally variant: sacrificing 1 leaves 2 allies -> +1 atk target stays random -> findLethal MUST return undefined!
      const sSac3 = structuredClone(sSac);
      const extra = addUnitEx(sSac3, 'unit_taunt_1_3', 'player');
      extra.summonedThisTurn = true;
      extra.attacksRemaining = 0;
      expect(isBattleState(sSac3)).toBe(true);
      expect(findLethal(sSac3)).toBeUndefined();
    }

    // Case 10 (Codex R6 P1-02 seeds 166299 & 31676): Resilience Armor Slam lethal setups via Hero Power (+1 armor) and gain_armor spell (+3 armor)
    {
      // 166299: 8 armor, 4 energy, 11 HP enemy -> Hero Power (+1 -> 9) -> spell_armor_slam_2 (+2 -> 11 dmg) = 11 exact lethal!
      const sArm1 = v2Fixture(['relic_class_resilience'], 'resilience', 166299);
      sArm1.turn = 11;
      sArm1.player.energy = 4;
      sArm1.player.maxEnergy = 10;
      sArm1.player.armor = 8;
      sArm1.player.heroPowerUsedThisTurn = false;
      sArm1.player.heroPowerCooldownLeft = 0;
      sArm1.enemy.hp = 11;
      sArm1.enemy.armor = 0;
      sArm1.enemy.board = [];
      sArm1.player.board = [];
      sArm1.player.hand = [];
      addCardV2(sArm1, 'spell_armor_slam_2', 'player');
      expect(isBattleState(sArm1)).toBe(true);
      expect(findLethal(sArm1)).toBeDefined();
      expect(advise(sArm1)?.kind).toBe('lethal');
      let curA1 = structuredClone(sArm1);
      for (let step = 0; step < 5 && curA1.phase === 'playing' && curA1.activeSide === 'player'; step++) {
        curA1 = reduceBattle(curA1, chooseAiAction(curA1)!, createSeededRng(166299)).state;
      }
      expect(curA1.winner).toBe('player');

      // 31676: 0 armor, 5 energy, 5 HP enemy -> spell_shadow_loadtest_3 (+3 armor) -> spell_armor_slam_2 (+2 -> 5 dmg) = 5 exact lethal!
      const sArm2 = v2Fixture(['relic_class_resilience'], 'resilience', 31676);
      sArm2.turn = 9;
      sArm2.player.energy = 5;
      sArm2.player.maxEnergy = 9;
      sArm2.player.armor = 0;
      sArm2.player.heroPowerUsedThisTurn = true;
      sArm2.enemy.hp = 5;
      sArm2.enemy.armor = 0;
      sArm2.enemy.board = [];
      sArm2.player.board = [];
      sArm2.player.hand = [];
      addCardV2(sArm2, 'spell_shadow_loadtest_3', 'player');
      addCardV2(sArm2, 'spell_armor_slam_2', 'player');
      expect(isBattleState(sArm2)).toBe(true);
      expect(findLethal(sArm2)).toBeDefined();
      expect(advise(sArm2)?.kind).toBe('lethal');
      let curA2 = structuredClone(sArm2);
      for (let step = 0; step < 5 && curA2.phase === 'playing' && curA2.activeSide === 'player'; step++) {
        curA2 = reduceBattle(curA2, chooseAiAction(curA2)!, createSeededRng(31676)).state;
      }
      expect(curA2.winner).toBe('player');
    }
  });

  it('P1-02 (battle): rejects tampered v1 core relics, temp+labMod, low-cost upgraded labMod, overdraft cap violation, and excluded event sourcing spell', () => {
    // 1. v1 battle with v2 core relic
    const v1 = createBattle(ENCOUNTERS[0], { rulesVersion: 1, relicIds: ['relic_class_ops'] }).state;
    const v1Tampered = structuredClone(v1);
    v1Tampered.relicIds.push('relic_event_sourcing');
    expect(isBattleState(v1Tampered)).toBe(false);

    // 2. Temp card with labMod
    const sTemp = v2Fixture();
    sTemp.player.hand.push({ uid: `entity_${sTemp.nextUid++}`, defId: 'unit_tank_6_4_8', temporaryBattlesLeft: 1, labMod: { kind: 'cost_minus_1' } });
    expect(isBattleState(sTemp)).toBe(false);

    // 3. Upgraded spell_draw_2 (becomes 1-cost in v2!) with cost_minus_1 labMod
    const sLow = v2Fixture();
    expect(getEffectiveCardDef('spell_draw_2', true, 2).cost).toBe(1);
    sLow.player.hand.push({ uid: `entity_${sLow.nextUid++}`, defId: 'spell_draw_2', upgraded: true, labMod: { kind: 'cost_minus_1' } });
    expect(isBattleState(sLow)).toBe(false);

    // 4. overdraftLockedNextTurn = 20 without relic_overload_scheduler (or > 2 with it)
    const sOver1 = v2Fixture();
    sOver1.coreRelic!.overdraftLockedNextTurn = 20;
    expect(isBattleState(sOver1)).toBe(false);
    const sOver2 = v2Fixture(['relic_overload_scheduler']);
    sOver2.coreRelic!.overloadSchedulerUsedThisTurn = true;
    sOver2.coreRelic!.overdraftLockedNextTurn = 3;
    expect(isBattleState(sOver2)).toBe(false);

    // 5. Excluded spell_tcc_combo_5 injected into firstEligibleSpellThisTurn
    const sEs = v2Fixture(['relic_event_sourcing']);
    sEs.player.cardsPlayedThisBattle = 1;
    sEs.player.cardsPlayedThisTurn = 1;
    sEs.player.spellsPlayedThisTurn = 1;
    sEs.coreRelic!.firstEligibleSpellThisTurn = { defId: 'spell_tcc_combo_5' };
    expect(isBattleState(sEs)).toBe(false);

    // 6. Codex R2 P1-02 event sourcing provenance & targetSpec counterexamples:
    // (a) spellsPlayedThisTurn === 0 yet firstEligibleSpellThisTurn is populated
    const sEsZero = v2Fixture(['relic_event_sourcing']);
    sEsZero.player.spellsPlayedThisTurn = 0;
    sEsZero.coreRelic!.firstEligibleSpellThisTurn = { defId: 'spell_dmg_1_2', target: { kind: 'hero', side: 'enemy' } };
    expect(isBattleState(sEsZero)).toBe(false);
    // (b) targeted spell_dmg_1_2 missing required target
    const sEsNoTarget = v2Fixture(['relic_event_sourcing']);
    sEsNoTarget.player.cardsPlayedThisBattle = 1;
    sEsNoTarget.player.cardsPlayedThisTurn = 1;
    sEsNoTarget.player.spellsPlayedThisTurn = 1;
    sEsNoTarget.coreRelic!.firstEligibleSpellThisTurn = { defId: 'spell_dmg_1_2' };
    expect(isBattleState(sEsNoTarget)).toBe(false);
    // (c) ally_unit spell_buff_2 pointing at enemy hero
    const sEsWrongTarget = v2Fixture(['relic_event_sourcing']);
    sEsWrongTarget.player.cardsPlayedThisBattle = 1;
    sEsWrongTarget.player.cardsPlayedThisTurn = 1;
    sEsWrongTarget.player.spellsPlayedThisTurn = 1;
    sEsWrongTarget.load!.playedDefIds = ['spell_buff_2'];
    sEsWrongTarget.player.discardPile = [{ uid: `entity_${sEsWrongTarget.nextUid++}`, defId: 'spell_buff_2' }];
    sEsWrongTarget.coreRelic!.firstEligibleSpellThisTurn = { defId: 'spell_buff_2', target: { kind: 'hero', side: 'enemy' } };
    expect(isBattleState(sEsWrongTarget)).toBe(false);

    // 7. Codex R3 P1-02 (seed 39595): forging unplayed spell_big_burst_6 or upgraded flag into firstEligibleSpellThisTurn MUST fail,
    // while legitimately retaining a dead target uid so replay skips cleanly MUST pass!
    const sReal = v2Fixture(['relic_event_sourcing'], 'ops');
    const cDmg = addCardV2(sReal, 'spell_dmg_1_2');
    const cDraw = addCardV2(sReal, 'spell_draw_2');
    let rReal = reduceBattle(sReal, { type: 'PLAY_CARD', cardUid: cDmg, target: { kind: 'hero', side: 'enemy' } });
    rReal = reduceBattle(rReal.state, { type: 'PLAY_CARD', cardUid: cDraw });
    expect(isBattleState(rReal.state)).toBe(true);
    const forgedBurst = structuredClone(rReal.state);
    forgedBurst.coreRelic!.firstEligibleSpellThisTurn = { defId: 'spell_big_burst_6', target: { kind: 'hero', side: 'enemy' } };
    expect(isBattleState(forgedBurst)).toBe(false);
    const forgedUpgrade = structuredClone(rReal.state);
    forgedUpgrade.coreRelic!.firstEligibleSpellThisTurn!.upgraded = true;
    expect(isBattleState(forgedUpgrade)).toBe(false);

    // Dead original target remains valid in snapshot and skips replay cleanly on 3rd spell
    const sDeadTarget = v2Fixture(['relic_event_sourcing'], 'ops');
    const foe = addUnitEx(sDeadTarget, 'unit_rush_1_1', 'enemy'); // 1 HP
    const killSpell = addCardV2(sDeadTarget, 'spell_dmg_1_2');
    const sp2 = addCardV2(sDeadTarget, 'spell_pipeline_zero_0');
    const sp3 = addCardV2(sDeadTarget, 'spell_pipeline_zero_0');
    let rDead = reduceBattle(sDeadTarget, { type: 'PLAY_CARD', cardUid: killSpell, target: { kind: 'unit', uid: foe.uid } });
    expect(rDead.state.enemy.board.length).toBe(0);
    expect(isBattleState(rDead.state)).toBe(true);
    rDead = reduceBattle(rDead.state, { type: 'PLAY_CARD', cardUid: sp2 });
    rDead = reduceBattle(rDead.state, { type: 'PLAY_CARD', cardUid: sp3 });
    expect(rDead.events.some(e => e.type === 'SPELL_REPLAYED')).toBe(false);
    expect(isBattleState(rDead.state)).toBe(true);

    // 8. Codex R4 P1-02 (seed 39595): playing normal + upgraded copies of same spell in same turn,
    // plus prior-turn upgraded discard & overdraw burn (no playedTurn): tampering upgraded or cardUid MUST fail!
    const sMix = v2Fixture(['relic_event_sourcing'], 'ops', 39595);
    sMix.turn = 7;
    sMix.player.energy = 10;
    sMix.player.maxEnergy = 10;
    const priorUpgradedUid = `entity_${sMix.nextUid++}`;
    const burnedUpgradedUid = `entity_${sMix.nextUid++}`;
    sMix.player.discardPile = [
      { uid: priorUpgradedUid, defId: 'spell_dmg_draw_2_1', upgraded: true, playedTurn: 3 },
      { uid: burnedUpgradedUid, defId: 'spell_dmg_draw_2_1', upgraded: true },
    ];
    const normalCopyUid = addCardV2(sMix, 'spell_dmg_draw_2_1', 'player');
    const upgradedCopyUid = addCardV2(sMix, 'spell_dmg_draw_2_1', 'player');
    sMix.player.hand.find(c => c.uid === upgradedCopyUid)!.upgraded = true;
    let rMix = reduceBattle(sMix, { type: 'PLAY_CARD', cardUid: normalCopyUid, target: { kind: 'hero', side: 'enemy' } });
    rMix = reduceBattle(rMix.state, { type: 'PLAY_CARD', cardUid: upgradedCopyUid, target: { kind: 'hero', side: 'enemy' } });
    expect(rMix.state.coreRelic?.firstEligibleSpellThisTurn?.cardUid).toBe(normalCopyUid);
    expect(rMix.state.coreRelic?.firstEligibleSpellThisTurn?.upgraded).toBeUndefined();
    expect(isBattleState(rMix.state)).toBe(true);

    // Tamper 1: flip upgraded = true only
    const tFlip = structuredClone(rMix.state);
    tFlip.coreRelic!.firstEligibleSpellThisTurn!.upgraded = true;
    expect(isBattleState(tFlip)).toBe(false);
    // Tamper 2: point cardUid at 2nd (upgraded) copy played this turn
    const tSwap2nd = structuredClone(rMix.state);
    tSwap2nd.coreRelic!.firstEligibleSpellThisTurn = { cardUid: upgradedCopyUid, defId: 'spell_dmg_draw_2_1', upgraded: true, target: { kind: 'hero', side: 'enemy' } };
    expect(isBattleState(tSwap2nd)).toBe(false);
    // Tamper 3: point cardUid at prior-turn (Turn 3) upgraded discard
    const tPrior = structuredClone(rMix.state);
    tPrior.coreRelic!.firstEligibleSpellThisTurn = { cardUid: priorUpgradedUid, defId: 'spell_dmg_draw_2_1', upgraded: true, target: { kind: 'hero', side: 'enemy' } };
    expect(isBattleState(tPrior)).toBe(false);
    // Tamper 4: point cardUid at overdrawn burned upgraded card (no playedTurn)
    const tBurn = structuredClone(rMix.state);
    tBurn.coreRelic!.firstEligibleSpellThisTurn = { cardUid: burnedUpgradedUid, defId: 'spell_dmg_draw_2_1', upgraded: true, target: { kind: 'hero', side: 'enemy' } };
    expect(isBattleState(tBurn)).toBe(false);
  });

  it('P2-03: executes all 12 concrete synergy combos (6 core relics x 2 distinct combos each) with measurable gains', () => {
    // 1a. relic_gc_collector + sacrifice chain -> 0-cost unit in hand
    {
      const s = v2Fixture(['relic_gc_collector'], 'concurrency');
      const u1 = addUnitEx(s, 'unit_taunt_1_3', 'player');
      const u2 = addUnitEx(s, 'unit_taunt_1_3', 'player');
      const u3 = addUnitEx(s, 'unit_draw_death_3_3_3', 'player');
      const c1 = addCardV2(s, 'spell_graceful_drain_1');
      const c2 = addCardV2(s, 'spell_graceful_drain_1');
      const c3 = addCardV2(s, 'spell_graceful_drain_1');
      let r = reduceBattle(s, { type: 'PLAY_CARD', cardUid: c1, target: { kind: 'unit', uid: u1.uid } });
      r = reduceBattle(r.state, { type: 'PLAY_CARD', cardUid: c2, target: { kind: 'unit', uid: u2.uid } });
      r = reduceBattle(r.state, { type: 'PLAY_CARD', cardUid: c3, target: { kind: 'unit', uid: u3.uid } });
      const freeCopy = r.state.player.hand.find(c => c.generated && c.defId === 'unit_draw_death_3_3_3');
      expect(freeCopy && getCardCost(r.state, 'player', freeCopy)).toBe(0);
    }
    // 1b. relic_gc_collector + cheap rush combat trades -> 0-cost rush unit copied
    {
      const s = v2Fixture(['relic_gc_collector'], 'concurrency');
      const wall = addUnitEx(s, 'unit_tank_6_4_8', 'enemy');
      wall.health = 20; wall.maxHealth = 20;
      const r1 = addUnitEx(s, 'unit_rush_1_1', 'player'); r1.attacksRemaining = 1;
      const r2 = addUnitEx(s, 'unit_rush_1_1', 'player'); r2.attacksRemaining = 1;
      const r3 = addUnitEx(s, 'unit_rush_big_5_5_3', 'player'); r3.attacksRemaining = 1;
      let res = reduceBattle(s, { type: 'ATTACK', attackerUid: r1.uid, target: { kind: 'unit', uid: wall.uid } });
      res = reduceBattle(res.state, { type: 'ATTACK', attackerUid: r2.uid, target: { kind: 'unit', uid: wall.uid } });
      res = reduceBattle(res.state, { type: 'ATTACK', attackerUid: r3.uid, target: { kind: 'unit', uid: wall.uid } });
      const freeRush = res.state.player.hand.find(c => c.generated && c.defId === 'unit_rush_big_5_5_3');
      expect(freeRush && getCardCost(res.state, 'player', freeRush)).toBe(0);
    }
    // 2a. relic_occ_amplifier + spell_buff_2 -> CAS fail (+1 -> +2)
    {
      const s = v2Fixture(['relic_occ_amplifier'], 'resilience');
      const u = addUnitEx(s, 'unit_taunt_1_3', 'player');
      const b1 = addCardV2(s, 'spell_buff_2');
      const cas = addCardV2(s, 'spell_cas_buff_1');
      let r = reduceBattle(s, { type: 'PLAY_CARD', cardUid: b1, target: { kind: 'unit', uid: u.uid } });
      const atkBeforeCas = r.state.player.board[0].attack;
      r = reduceBattle(r.state, { type: 'PLAY_CARD', cardUid: cas, target: { kind: 'unit', uid: u.uid } });
      expect(r.state.player.board[0].attack - atkBeforeCas).toBe(2);
    }
    // 2b. relic_occ_amplifier + unit_onplay_buff_2_2_2 + spell_buff_2 (+2/+2 doubled to +4/+4)
    {
      const s = v2Fixture(['relic_occ_amplifier'], 'concurrency');
      const u = addUnitEx(s, 'unit_van_2_3', 'player');
      const initAtk = u.attack, initHp = u.health;
      const uBuff = addCardV2(s, 'unit_onplay_buff_2_2_2');
      const sBuff = addCardV2(s, 'spell_buff_2');
      let r = reduceBattle(s, { type: 'PLAY_CARD', cardUid: uBuff, target: { kind: 'unit', uid: u.uid }, position: 1 });
      r = reduceBattle(r.state, { type: 'PLAY_CARD', cardUid: sBuff, target: { kind: 'unit', uid: u.uid } });
      const boosted = r.state.player.board.find(x => x.uid === u.uid)!;
      // +1/+2 from unit_onplay_buff_2_2_2 + (+2/+2 * 2 from spell_buff_2 + OCC) = +5/+6
      expect(boosted.attack - initAtk).toBe(5);
      expect(boosted.health - initHp).toBe(6);
    }
    // 3a. relic_event_sourcing + 3-spell chain replays spell_dmg_1_2 onto enemy hero
    {
      const s = v2Fixture(['relic_event_sourcing'], 'ops');
      s.enemy.hp = 30;
      const p1 = addCardV2(s, 'spell_dmg_1_2');
      const p2 = addCardV2(s, 'spell_pipeline_zero_0');
      const p3 = addCardV2(s, 'spell_pipeline_zero_0');
      let r = reduceBattle(s, { type: 'PLAY_CARD', cardUid: p1, target: { kind: 'hero', side: 'enemy' } });
      r = reduceBattle(r.state, { type: 'PLAY_CARD', cardUid: p2 });
      r = reduceBattle(r.state, { type: 'PLAY_CARD', cardUid: p3 });
      expect(r.events.some(e => e.type === 'SPELL_REPLAYED' && e.defId === 'spell_dmg_1_2')).toBe(true);
      expect(r.state.enemy.hp).toBe(25);
    }
    // 3b. relic_event_sourcing + spell_armor_slam_2 replays armor-scaled damage onto enemy hero
    {
      const s = v2Fixture(['relic_event_sourcing'], 'resilience');
      s.enemy.hp = 30;
      s.player.armor = 5;
      const slam = addCardV2(s, 'spell_armor_slam_2');
      const p2 = addCardV2(s, 'spell_pipeline_zero_0');
      const p3 = addCardV2(s, 'spell_pipeline_zero_0');
      let r = reduceBattle(s, { type: 'PLAY_CARD', cardUid: slam, target: { kind: 'hero', side: 'enemy' } });
      expect(r.state.player.armor).toBe(7); // 5 + 2
      expect(r.state.enemy.hp).toBe(23); // 30 - 7
      r = reduceBattle(r.state, { type: 'PLAY_CARD', cardUid: p2 });
      r = reduceBattle(r.state, { type: 'PLAY_CARD', cardUid: p3 });
      expect(r.events.some(e => e.type === 'SPELL_REPLAYED' && e.defId === 'spell_armor_slam_2')).toBe(true);
      expect(r.state.player.armor).toBe(10); // 7 + 1 Resilience high-load + 2 replayed
      expect(r.state.enemy.hp).toBe(13); // 23 - 10 replayed armor-scaled damage
    }
    // 4a. relic_active_active_cluster + 3+ cost deathrattle unit revives at 1 HP & preserves labMod
    {
      const s = v2Fixture(['relic_active_active_cluster'], 'resilience');
      const u = addUnitEx(s, 'unit_taunt_death_heal_5_3_6', 'player');
      u.labMod = { kind: 'keyword', keyword: 'rush' };
      const sac = addCardV2(s, 'spell_graceful_drain_1');
      const r = reduceBattle(s, { type: 'PLAY_CARD', cardUid: sac, target: { kind: 'unit', uid: u.uid } });
      const revived = r.state.player.board.find(x => x.defId === 'unit_taunt_death_heal_5_3_6');
      expect(revived?.health).toBe(1);
      expect(revived?.labMod?.kind).toBe('keyword');
      expect(revived?.generated).toBe(true);
    }
    // 4b. relic_active_active_cluster + upgraded 4-cost deathrattle unit revives upgraded & triggers second deathrattle on kill
    {
      const s = v2Fixture(['relic_active_active_cluster'], 'concurrency');
      s.player.hp = 15;
      const u = addUnitEx(s, 'unit_ledger_projector_4_3_5', 'player');
      u.upgraded = true;
      const sac1 = addCardV2(s, 'spell_graceful_drain_1');
      const sac2 = addCardV2(s, 'spell_graceful_drain_1');
      const r1 = reduceBattle(s, { type: 'PLAY_CARD', cardUid: sac1, target: { kind: 'unit', uid: u.uid } });
      const clone = r1.state.player.board.find(x => x.defId === 'unit_ledger_projector_4_3_5')!;
      expect(clone.upgraded).toBe(true);
      expect(clone.health).toBe(1);
      const hpAfterFirst = r1.state.player.hp;
      expect(hpAfterFirst).toBeGreaterThan(15);
      const r2 = reduceBattle(r1.state, { type: 'PLAY_CARD', cardUid: sac2, target: { kind: 'unit', uid: clone.uid } });
      expect(r2.state.player.hp).toBeGreaterThan(hpAfterFirst);
      expect(r2.state.player.board.some(x => x.defId === 'unit_ledger_projector_4_3_5')).toBe(false);
    }
    // 5a. relic_overload_scheduler + 4-cost unit overdrafts 2 energy, locks next turn by 2, and crosses into high load
    {
      const s = v2Fixture(['relic_overload_scheduler'], 'concurrency');
      s.player.energy = 2;
      s.load!.value = 2;
      const c = addCardV2(s, 'unit_death_summon_4_3_3');
      const r = reduceBattle(s, { type: 'PLAY_CARD', cardUid: c, position: 0 });
      expect(r.state.coreRelic?.overdraftLockedNextTurn).toBe(2);
      expect(r.state.load!.value).toBe(6);
    }
    // 5b. relic_overload_scheduler + relic_overload_immune keeps overdraft debt independent on next turn while exempting card overload
    {
      const s = v2Fixture(['relic_overload_scheduler', 'relic_overload_immune'], 'ops');
      s.player.energy = 2;
      s.player.maxEnergy = 2;
      s.load!.value = 2;
      const c = addCardV2(s, 'spell_spawn_two_3'); // cost 3, overload 1 -> overdraft 1, card overload immune!
      let r = reduceBattle(s, { type: 'PLAY_CARD', cardUid: c });
      expect(r.state.player.lockedEnergyNextTurn).toBe(0);
      expect(r.state.coreRelic?.overdraftLockedNextTurn).toBe(1);
      r = reduceBattle(r.state, { type: 'END_TURN' }); // enemy turn
      r = reduceBattle(r.state, { type: 'END_TURN' }); // player turn: maxEnergy 3 - 1 overdraft = 2
      expect(r.state.coreRelic?.overdraftLockedThisTurn).toBe(1);
      expect(r.state.player.energy).toBe(r.state.player.maxEnergy - 1);
    }
    // 6a. relic_hot_cold_migration + enemy board freezes strongest enemy when crossing <6 -> 6..9
    {
      const s = v2Fixture(['relic_hot_cold_migration'], 'ops');
      s.load!.value = 4;
      const foe = addUnitEx(s, 'unit_tank_6_4_8', 'enemy');
      const c = addCardV2(s, 'spell_pipeline_zero_0');
      const r = reduceBattle(s, { type: 'PLAY_CARD', cardUid: c });
      expect(r.state.enemy.board.find(x => x.uid === foe.uid)?.frozenTurns).toBe(1);
    }
    // 6b. relic_hot_cold_migration + empty enemy board grants +2 armor fallback (stacking with Resilience high-load armor)
    {
      const sEmpty = v2Fixture(['relic_hot_cold_migration'], 'resilience');
      sEmpty.load!.value = 4;
      sEmpty.enemy.board = [];
      const c2 = addCardV2(sEmpty, 'spell_pipeline_zero_0');
      const r2 = reduceBattle(sEmpty, { type: 'PLAY_CARD', cardUid: c2 });
      expect(r2.state.player.armor).toBe(3);
    }
  });
});
