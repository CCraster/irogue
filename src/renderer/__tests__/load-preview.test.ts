import { describe, expect, it } from 'vitest';
import {
  createBattle,
  createSeededRng,
  ENCOUNTERS_BY_ID,
  getEffectiveCardDef,
  getLegalActions,
  previewEndTurnLoadOutcome,
  reduceBattle,
  type BattleState,
  type BoardUnit,
  type HeroClassId,
} from '../../engine';
import { battlePreview, formatEndTurnButton, previewActionLoad, previewHandOrPowerLoad } from '../BattlePreview';
import { computeControlsRenderSnapshot } from '../BoardApp';
import { computeLayout } from '../Layout';
import { applyViewEvent } from '../ViewState';

function v1Board(options: {
  classId?: HeroClassId;
  encounterId?: string;
  load?: number;
  hp?: number;
  armor?: number;
  enemyHp?: number;
  relicIds?: string[];
  energy?: number;
} = {}): BattleState {
  const { state } = createBattle(ENCOUNTERS_BY_ID[options.encounterId ?? 'enc_1_script'], {
    rulesVersion: 1,
    playerClassId: options.classId ?? 'concurrency',
    relicIds: options.relicIds ?? [],
    rng: createSeededRng(7),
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

function addUnit(state: BattleState, defId: string, side: 'player' | 'enemy' = 'player', extra: Partial<BoardUnit> = {}): BoardUnit {
  const def = getEffectiveCardDef(defId, !!extra.upgraded, 1);
  const unit: BoardUnit = {
    uid: `entity_${state.nextUid++}`,
    defId,
    owner: side,
    baseAttack: def.attack ?? 1,
    baseHealth: def.health ?? 1,
    attack: extra.attack ?? def.attack ?? 1,
    health: extra.health ?? def.health ?? 1,
    maxHealth: extra.maxHealth ?? def.health ?? 1,
    keywords: [...def.keywords],
    hasShield: extra.hasShield ?? def.keywords.includes('shield'),
    hasTaunt: extra.hasTaunt ?? def.keywords.includes('taunt'),
    hasRush: extra.hasRush ?? def.keywords.includes('rush'),
    ...(def.fsmEngine ? { fsmState: extra.fsmState ?? 'idle' } : {}),
    summonedThisTurn: false,
    attacksRemaining: extra.attacksRemaining ?? 1,
    frozenTurns: extra.frozenTurns ?? 0,
    auraAtkBonus: 0,
    ...extra,
  };
  state[side].board.push(unit);
  return unit;
}

function giveHand(state: BattleState, defId: string, upgraded = false): string {
  const uid = `entity_${state.nextUid++}`;
  state.player.hand.push({ uid, defId, ...(upgraded ? { upgraded: true } : {}) });
  return uid;
}

describe('P1-04 & P0-01/P2-02 renderer preview parity for CAS, hand load, and end-turn button', () => {
  it('reports actual clamped CAS load drop and net delta across loads 0, 1, 6, 8, 9, 10 with idempotent/FSM/ops synergies', () => {
    // Load 0 + upgraded CAS fail: +2 -> 2, -2 (clamped from -3) -> 0, net 0!
    const l0 = v1Board({ load: 0 });
    const u0 = addUnit(l0, 'unit_van_2_3', 'player', { attack: 4 });
    const c0 = giveHand(l0, 'spell_cas_buff_1', true);
    const p0 = battlePreview(l0, { type: 'PLAY_CARD', cardUid: c0, target: { kind: 'unit', uid: u0.uid } });
    expect(p0.text).toContain('校验失败');
    expect(p0.text).toContain('降载 2');
    expect(p0.text).not.toContain('-3');
    expect(p0.text).toContain('净变化 0（0/10）');
    expect(p0.loadAfter).toBe(0);

    // Load 1 + upgraded CAS fail: +2 -> 3, -3 -> 0, net -1!
    const l1 = v1Board({ load: 1 });
    const u1 = addUnit(l1, 'unit_van_2_3', 'player', { attack: 4 });
    const c1 = giveHand(l1, 'spell_cas_buff_1', true);
    const p1 = battlePreview(l1, { type: 'PLAY_CARD', cardUid: c1, target: { kind: 'unit', uid: u1.uid } });
    expect(p1.text).toContain('降载 3');
    expect(p1.text).toContain('净负载 -1（0/10）');

    // Load 6 + base CAS fail with idempotent active & repeat play: +0 -> 6, -2 -> 4, net -2!
    const l6 = v1Board({ load: 6 });
    l6.player.cardsPlayedThisBattle = 2;
    l6.player.cardsPlayedThisTurn = 2;
    l6.load!.idempotentActive = true;
    l6.load!.playedDefIds = ['spell_idempotent_3', 'spell_cas_buff_1'];
    const u6 = addUnit(l6, 'unit_van_2_3', 'player', { attack: 4 });
    const c6 = giveHand(l6, 'spell_cas_buff_1', false);
    const p6 = battlePreview(l6, { type: 'PLAY_CARD', cardUid: c6, target: { kind: 'unit', uid: u6.uid } });
    expect(p6.text).toContain('降载 2');
    expect(p6.text).toContain('净负载 -2（4/10）');
    expect(p6.loadAfter).toBe(4);

    // Load 8 + base CAS fail + Ops frozen enemy: +2 -> 10, CAS -2 -> 8, Ops trait -2 -> 6!
    const l8 = v1Board({ classId: 'ops', load: 8 });
    const u8 = addUnit(l8, 'unit_van_2_3', 'player', { attack: 4 });
    addUnit(l8, 'enemy_full_scan_2_1_4', 'enemy', { frozenTurns: 1 });
    const c8 = giveHand(l8, 'spell_cas_buff_1', false);
    const p8 = battlePreview(l8, { type: 'PLAY_CARD', cardUid: c8, target: { kind: 'unit', uid: u8.uid } });
    expect(p8.loadAfter).toBe(6);
    expect(p8.text).toContain('降载 2');
    expect(p8.text).toContain('高载特性');
    expect(p8.text).toContain('净负载 -2（6/10）');

    // Load 9 + CAS success + ready FSM: +2 -> 10, ready FSM -3 -> 7!
    const l9 = v1Board({ load: 9 });
    const u9 = addUnit(l9, 'unit_van_2_3', 'player');
    addUnit(l9, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'ready', hasShield: true });
    const c9 = giveHand(l9, 'spell_cas_buff_1', false);
    const p9 = battlePreview(l9, { type: 'PLAY_CARD', cardUid: c9, target: { kind: 'unit', uid: u9.uid } });
    expect(p9.text).toContain('校验成功');
    expect(p9.text).toContain('状态机降载');
    expect(p9.loadAfter).toBe(7);

    // Load 10 + upgraded CAS fail: +0 -> 10, -3 -> 7!
    const l10 = v1Board({ load: 10 });
    const u10 = addUnit(l10, 'unit_van_2_3', 'player', { attack: 5 });
    const c10 = giveHand(l10, 'spell_cas_buff_1', true);
    const p10 = battlePreview(l10, { type: 'PLAY_CARD', cardUid: c10, target: { kind: 'unit', uid: u10.uid } });
    expect(p10.loadAfter).toBe(7);
    expect(p10.text).toContain('降载 3');
    expect(p10.text).toContain('净负载 -3（7/10）');
  });

  it('returns an explicit load range instead of target #0 when hovering CAS with mixed-attack allies', () => {
    const state = v1Board({ load: 6 });
    addUnit(state, 'unit_van_2_3', 'player'); // clean -> +2 => load 8
    addUnit(state, 'unit_van_2_3', 'player', { attack: 4 }); // buffed -> +2 -2 => load 6
    const casUid = giveHand(state, 'spell_cas_buff_1', false);
    const legal = getLegalActions(state);
    const hover = previewHandOrPowerLoad(state, legal, { kind: 'hand', cardUid: casUid });
    expect(hover).toEqual({ kind: 'range', before: 6, minAfter: 6, maxAfter: 8, uncertain: true });

    const powerHover = previewHandOrPowerLoad(state, legal, { kind: 'power' });
    expect(powerHover).toEqual({ kind: 'exact', before: 6, after: 3 });
  });

  it('formats End-Turn button accurately across lethal, possible-lethal, boss kill, cheat-death, and full armor', () => {
    // 1. Single-target coil + Abyss Boss phase2 recoil -> lethal button!
    const single = v1Board({
      classId: 'resilience',
      encounterId: 'enc_boss_abyss',
      hp: 2,
      armor: 1,
      load: 8,
      enemyHp: 22,
      relicIds: ['relic_armor_forge_coil'],
    });
    single.enemyPhaseTwoHpThreshold = 21;
    const tccUid = giveHand(single, 'spell_tcc_combo_5');
    const afterTcc = reduceBattle(single, { type: 'PLAY_CARD', cardUid: tccUid }).state;
    expect(formatEndTurnButton(afterTcc, true, previewEndTurnLoadOutcome(afterTcc))).toEqual({
      label: '结束 · 熔断致死',
      tone: 'danger',
    });

    // 2. Multi-target random branch -> possible lethal button!
    const multi = structuredClone(afterTcc);
    addUnit(multi, 'enemy_full_scan_2_1_4', 'enemy');
    expect(formatEndTurnButton(multi, true, previewEndTurnLoadOutcome(multi))).toEqual({
      label: '结束 · 可能致死',
      tone: 'danger',
    });

    // 3. Coil kills Boss before meltdown -> victory button!
    const kill = v1Board({
      encounterId: 'enc_boss_abyss',
      hp: 1,
      armor: 4,
      load: 10,
      enemyHp: 3,
      relicIds: ['relic_armor_forge_coil'],
    });
    expect(formatEndTurnButton(kill, true, previewEndTurnLoadOutcome(kill))).toEqual({
      label: '结束 · 击杀获胜',
      tone: 'victory',
    });

    // 4. Cheat death triggers -> explicit cheat-death button (never 甲挡 0!).
    const cheat = v1Board({ hp: 1, armor: 0, load: 10, relicIds: ['relic_cheat_death'] });
    expect(formatEndTurnButton(cheat, true, previewEndTurnLoadOutcome(cheat))).toEqual({
      label: '结束 · 触发免死',
      tone: 'warn',
    });

    // 5. Full armor absorption -> 甲挡 3!
    const armored = v1Board({ hp: 10, armor: 4, load: 10 });
    expect(formatEndTurnButton(armored, true, previewEndTurnLoadOutcome(armored))).toEqual({
      label: '结束 · 甲挡 3',
      tone: 'warn',
    });

    // 6. P2-03: Truncated branch enumeration never claims safe or exact armor block!
    const multiTrunc = v1Board({
      encounterId: 'enc_boss_abyss',
      hp: 10,
      armor: 4,
      load: 10,
      enemyHp: 30,
      relicIds: ['relic_armor_forge_coil'],
    });
    addUnit(multiTrunc, 'enemy_full_scan_2_1_4', 'enemy');
    const truncPreview = previewEndTurnLoadOutcome(multiTrunc, 1)!;
    expect(truncPreview.complete).toBe(false);
    expect(truncPreview.truncated).toBe(true);
    expect(truncPreview.uncertain).toBe(true);
    expect(formatEndTurnButton(multiTrunc, true, truncPreview)).toEqual({
      label: '结束 · 风险待定',
      tone: 'danger',
    });
  });

  it('P0-01: invalidates controls cache across all 6 viewports when sequential actions flip End-Turn outcome', () => {
    const viewports = [
      [1280, 800],
      [390, 664],
      [375, 667],
      [390, 844],
      [844, 390],
      [667, 375],
    ] as const;

    // Sequence 1: Play TCC -> safe (甲挡 3), then patrol attacks Boss (25->23) -> lethal (熔断致死)!
    const s1 = v1Board({
      classId: 'resilience',
      encounterId: 'enc_boss_abyss',
      hp: 2,
      armor: 1,
      load: 8,
      enemyHp: 25,
      energy: 7,
      relicIds: ['relic_armor_forge_coil'],
    });
    s1.enemyPhaseTwoHpThreshold = 21;
    const patrol = addUnit(s1, 'unit_van_2_3', 'player', { attack: 2, health: 3, hasShield: false, attacksRemaining: 1 });
    const tccUid = giveHand(s1, 'spell_tcc_combo_5');
    const afterTcc = reduceBattle(s1, { type: 'PLAY_CARD', cardUid: tccUid }).state;
    const atkResult = reduceBattle(afterTcc, { type: 'ATTACK', attackerUid: patrol.uid, target: { kind: 'hero', side: 'enemy' } });
    const afterAttack = atkResult.state;
    expect(afterAttack.enemy.hp).toBe(23);

    for (const [w, h] of viewports) {
      const l1 = computeLayout(w, h, afterTcc.player.hand.length);
      const l2 = computeLayout(w, h, afterAttack.player.hand.length);
      const snap1 = computeControlsRenderSnapshot(afterTcc, l1, getLegalActions(afterTcc));
      const snap2 = computeControlsRenderSnapshot(afterAttack, l2, getLegalActions(afterAttack));
      expect(snap1.endButton).toEqual({ label: '结束 · 甲挡 3', tone: 'warn' });
      expect(snap2.endButton).toEqual({ label: '结束 · 熔断致死', tone: 'danger' });
      expect(snap2.cacheKey).not.toBe(snap1.cacheKey);
    }

    // Sequence 2: Killing enemy minion turns random coil into deterministic lethal!
    const s2 = structuredClone(afterAttack);
    const foe = addUnit(s2, 'enemy_zombie_coro_1_2_1', 'enemy', { health: 1 });
    const killer = addUnit(s2, 'unit_rush_1_1', 'player', { attack: 2, health: 2, attacksRemaining: 1 });
    const lDesk = computeLayout(1280, 800, s2.player.hand.length);
    const snapRand = computeControlsRenderSnapshot(s2, lDesk, getLegalActions(s2));
    expect(snapRand.endButton).toEqual({ label: '结束 · 可能致死', tone: 'danger' });
    const afterKill = reduceBattle(s2, { type: 'ATTACK', attackerUid: killer.uid, target: { kind: 'unit', uid: foe.uid } }).state;
    const snapDet = computeControlsRenderSnapshot(afterKill, lDesk, getLegalActions(afterKill));
    expect(snapDet.endButton).toEqual({ label: '结束 · 熔断致死', tone: 'danger' });
    expect(snapDet.cacheKey).not.toBe(snapRand.cacheKey);

    // Sequence 3: Attacking Boss into coil lethal flips End-Turn button to 结束 · 击杀获胜!
    const s3 = v1Board({
      classId: 'resilience',
      encounterId: 'enc_boss_abyss',
      hp: 10,
      armor: 4,
      load: 10,
      enemyHp: 5,
      relicIds: ['relic_armor_forge_coil'],
    });
    s3.enemyPhaseTwoTriggered = true;
    const hitter = addUnit(s3, 'unit_van_2_3', 'player', { attack: 2, health: 3, attacksRemaining: 1 });
    const snapBeforeWin = computeControlsRenderSnapshot(s3, lDesk, getLegalActions(s3));
    expect(snapBeforeWin.endButton).toEqual({ label: '结束 · 甲挡 3', tone: 'warn' });
    const winStep = reduceBattle(s3, { type: 'ATTACK', attackerUid: hitter.uid, target: { kind: 'hero', side: 'enemy' } });
    const snapAfterWin = computeControlsRenderSnapshot(winStep.state, lDesk, getLegalActions(winStep.state));
    expect(snapAfterWin.endButton).toEqual({ label: '结束 · 击杀获胜', tone: 'victory' });
    expect(snapAfterWin.cacheKey).not.toBe(snapBeforeWin.cacheKey);

    // Sequence 4: Animation playback (applyViewEvent) and skip converge to identical authoritative controls state.
    const animatedView = structuredClone(afterTcc);
    for (const ev of atkResult.events) applyViewEvent(animatedView, ev);
    const snapAnimated = computeControlsRenderSnapshot(animatedView, lDesk, getLegalActions(animatedView));
    const snapSkipped = computeControlsRenderSnapshot(afterAttack, lDesk, getLegalActions(afterAttack));
    expect(snapAnimated.endButton).toEqual(snapSkipped.endButton);
  });

  it('P1-03: random play with ready FSM resolves exact final load 7 across all branches and uses unknown when truncated', () => {
    const state = v1Board({ classId: 'ops', load: 8, energy: 3, enemyHp: 30 });
    addUnit(state, 'unit_fsm_dispatcher_5_4_5', 'player', { fsmState: 'ready', hasShield: true });
    addUnit(state, 'enemy_full_scan_2_1_4', 'enemy', { health: 10 });
    const runnerUid = giveHand(state, 'unit_script_runner_3_2_3');
    const legal = getLegalActions(state);

    // Hover preview: all branches go 8 -> 10 -> FSM 7!
    const hover = previewHandOrPowerLoad(state, legal, { kind: 'hand', cardUid: runnerUid });
    expect(hover).toEqual({ kind: 'exact', before: 8, after: 7 });

    // Direct battlePreview also reports final load 7, never intermediate 10!
    const bp = battlePreview(state, { type: 'PLAY_CARD', cardUid: runnerUid, position: 0 });
    expect(bp.loadPreview).toEqual({ kind: 'exact', before: 8, after: 7 });
    expect(bp.loadAfter).toBe(7);

    // Verify actual executions across extreme rng values match load 7.
    expect(reduceBattle(state, { type: 'PLAY_CARD', cardUid: runnerUid, position: 0 }, () => 0).state.load?.value).toBe(7);
    expect(reduceBattle(state, { type: 'PLAY_CARD', cardUid: runnerUid, position: 0 }, () => 0.95).state.load?.value).toBe(7);

    // When branch enumeration truncates (maxBranches = 1), preview must return unknown instead of intermediate 10!
    const trunc = previewActionLoad(state, { type: 'PLAY_CARD', cardUid: runnerUid, position: 0 }, 1);
    expect(trunc).toEqual({ kind: 'unknown', before: 8, uncertain: true });
  });

  it('P2-02 R3: irrelevant random end-turn buff preserves exact armor absorption label (甲挡 3 & 扣血2 甲挡1)', () => {
    const armored3 = v1Board({ hp: 10, armor: 3, load: 10, relicIds: ['relic_end_turn_buff'] });
    addUnit(armored3, 'unit_van_2_3', 'player');
    addUnit(armored3, 'unit_taunt_1_3', 'player');
    const p3 = previewEndTurnLoadOutcome(armored3)!;
    expect(p3.hasRandomBranch).toBe(true);
    expect(p3.uncertain).toBe(false);
    expect(p3.armorAbsorbed).toBe(3);
    expect(formatEndTurnButton(armored3, true, p3)).toEqual({ label: '结束 · 甲挡 3', tone: 'warn' });

    const armored1 = v1Board({ hp: 10, armor: 1, load: 10, relicIds: ['relic_end_turn_buff'] });
    addUnit(armored1, 'unit_van_2_3', 'player');
    addUnit(armored1, 'unit_taunt_1_3', 'player');
    const p1 = previewEndTurnLoadOutcome(armored1)!;
    expect(p1.hasRandomBranch).toBe(true);
    expect(p1.uncertain).toBe(false);
    expect(p1.armorAbsorbed).toBe(1);
    expect(p1.hpLoss).toBe(2);
    expect(formatEndTurnButton(armored1, true, p1)).toEqual({ label: '结束 · 扣血2 甲挡1', tone: 'danger' });
  });
});
