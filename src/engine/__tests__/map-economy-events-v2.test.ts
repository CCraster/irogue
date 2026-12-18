import { describe, expect, it } from 'vitest';
import {
  CAMPAIGNS,
  CARDS_BY_ID,
  CORE_RELIC_IDS,
  CORE_RELIC_PRICE,
  ECONOMY_MIN_DECK_SIZE,
  LAB_DUPLICATE_COST,
  LAB_KEYWORD_COST,
  NORMAL_RELIC_PRICE,
  V2_DECISION_EVENT_IDS,
  EconomyError,
  applyCampHeal,
  applyCampRemove,
  applyCampUpgrade,
  applyLabDuplicate,
  applyLabExtremeOptimize,
  applyLabKeyword,
  applyLabRemove,
  buildMarketInventory,
  buyMarketCard,
  buyMarketRelic,
  buyMarketRemove,
  chooseMapNode,
  createNewRun,
  createRunMap,
  getCardCost,
  getCardMarketPrice,
  getCardRemovePrice,
  getEventDef,
  getReleaseDrillTempChoices,
  isBattleState,
  isRunState,
  leaveLab,
  leaveMarket,
  pickRewardRelic,
  reduceBattle,
  skipReward,
  resolveBattleOutcome,
  resolveEventChoice,
  startCurrentBattle,
  type RunState,
} from '../index';

function walkToNodeType(seed: number, targetType: 'market' | 'lab' | 'event' | 'boss', layerFilter?: number): RunState {
  let run = createNewRun(seed, { campaignId: 'campaign_genesis', debug: true });
  const target = run.map.nodes.find(n => n.type === targetType && (layerFilter === undefined || n.layer === layerFilter))!;
  const path = [target];
  while (path[0].layer > 1) {
    path.unshift(run.map.nodes.find(n => n.nextIds.includes(path[0].id))!);
  }
  for (const node of path) {
    run = chooseMapNode(run, node.id);
    if (node.id === target.id) return run;
    if (run.status === 'in_battle') {
      run = startCurrentBattle(run).run;
      run = resolveBattleOutcome(run, 'player', { playerHp: 24, turns: 5, cardsPlayed: 3, encounteredCardIds: [] });
      if (run.status === 'reward') {
        run.rewardOffer!.cardPicked = true;
        run.rewardOffer!.cardSkipped = true;
        if (!run.rewardOffer!.relicPicked) {
          run.relicIds.push(run.rewardOffer!.relicIds[0]);
          run.rewardOffer!.relicPicked = true;
        }
        run.rewardOffer = undefined;
        run.status = 'map';
      }
    } else if (run.status === 'event') {
      const def = getEventDef(node.eventId!, 2);
      const idx = Math.max(0, def.options.findIndex(o => o.isOptimalDiagnosis || o.effects.every(e => e.type !== 'lose_hp' && e.type !== 'spend_budget')));
      const opt = def.options[idx];
      let uid: string | undefined;
      let tempId: string | undefined;
      for (const e of opt.effects) {
        if (e.type === 'remove_chosen_card') uid = run.deck.find(c => c.temporaryBattlesLeft === undefined)?.uid;
        else if (e.type === 'upgrade_chosen_card') uid = run.deck.find(c => !c.upgraded && c.temporaryBattlesLeft === undefined && (e.filter !== 'unit' || CARDS_BY_ID[c.defId].type === 'unit'))?.uid;
        else if (e.type === 'add_timed_effect' && e.requiresTargetCard) uid = run.deck[0]?.uid;
        else if (e.type === 'choose_temp_upgraded_card') tempId = getReleaseDrillTempChoices(run, node.id)[0];
      }
      run = resolveEventChoice(run, idx, uid, tempId);
    } else if (run.status === 'market') {
      run = leaveMarket(run);
    } else if (run.status === 'lab') {
      run = leaveLab(run);
    } else if (run.status === 'camp') {
      run.status = 'map';
    }
  }
  throw new Error(`Unable to reach ${targetType}`);
}

describe('Phase 3 Map v8 structural invariants (4 campaigns x 1,000 seeds = 4,000 maps)', () => {
  it('satisfies reachability, zero crossings, zero dead ends, pacing, >=5 battles, and fixed node contracts across 4,000 maps', () => {
    for (const campaign of CAMPAIGNS) {
      for (let seed = 0; seed < 1000; seed++) {
        const map = createRunMap(seed, campaign.id, 8);
        expect(map.layoutVersion).toBe(8);
        const byId = new Map(map.nodes.map(n => [n.id, n]));
        const visited = new Set<string>();
        let minBattles = Infinity;

        const dfs = (id: string, nonBattleStreak: number, battles: number) => {
          visited.add(id);
          const node = byId.get(id)!;
          const isBattle = !!node.encounterId;
          const streak = isBattle ? 0 : nonBattleStreak + 1;
          expect(streak, `${campaign.id}/${seed}/${id} streak`).toBeLessThan(3);
          const nextBattles = battles + Number(isBattle);
          if (!node.nextIds.length) {
            expect(node.type).toBe('boss');
            expect(node.layer).toBe(10);
            if (nextBattles < minBattles) minBattles = nextBattles;
            return;
          }
          for (const nxt of node.nextIds) {
            const target = byId.get(nxt)!;
            expect(target.layer).toBe(node.layer + 1);
            dfs(nxt, streak, nextBattles);
          }
        };
        dfs(map.startNodeId, 0, 0);
        expect(visited.size).toBe(map.nodes.length);
        expect(minBattles).toBeGreaterThanOrEqual(5);

        // Zero planar edge crossings
        for (let layer = 1; layer < 10; layer++) {
          const sources = map.nodes.filter(n => n.layer === layer);
          const targets = map.nodes.filter(n => n.layer === layer + 1);
          const links = sources.flatMap((n, s) => n.nextIds.map(id => ({ s, t: targets.findIndex(x => x.id === id) })));
          for (const a of links) for (const b of links) {
            expect((a.s - b.s) * (a.t - b.t)).toBeGreaterThanOrEqual(0);
          }
        }

        // Fixed wave1 node layout contracts: L5 market, L9 lab, L2 decision -> L3 battle, L3 diag -> L4 elite
        expect(map.nodes.some(n => n.layer === 5 && n.type === 'market')).toBe(true);
        expect(map.nodes.some(n => n.layer === 9 && n.type === 'lab')).toBe(true);
        for (const n of map.nodes.filter(x => x.layer === 2 && x.type === 'event')) {
          expect(V2_DECISION_EVENT_IDS).toContain(n.eventId);
          expect(n.nextIds.every(id => byId.get(id)!.type === 'battle')).toBe(true);
        }
        for (const n of map.nodes.filter(x => x.layer === 3 && x.type === 'event')) {
          expect(n.nextIds.every(id => byId.get(id)!.type === 'elite')).toBe(true);
        }
      }
    }
  }, 30000);
});

describe('Phase 3 Market & Architecture Lab economy contracts', () => {
  it('generates deterministic market inventory without shifting slots after purchase, rejects double buy & tampered saves', () => {
    const market = walkToNodeType(17, 'market');
    market.budget = 40;
    market.marketState!.entryBudget = 40;
    const nodeId = market.currentNodeId!;
    const inv0 = buildMarketInventory(market, nodeId);
    expect(inv0).toEqual(buildMarketInventory(market, nodeId));
    expect(inv0.cards).toHaveLength(3);
    expect(inv0.normalRelic?.price).toBe(NORMAL_RELIC_PRICE);
    expect(inv0.coreRelic?.price).toBe(CORE_RELIC_PRICE);
    expect(inv0.removePrice).toBe(getCardRemovePrice(0));
    for (const item of inv0.cards) {
      expect(item.price).toBe(getCardMarketPrice(item.defId));
    }

    // Buy normal relic -> slot identity stays stable, cannot buy twice
    const afterNormal = buyMarketRelic(market, 'normal');
    expect(afterNormal.budget).toBe(40 - NORMAL_RELIC_PRICE);
    expect(afterNormal.relicIds).toContain(inv0.normalRelic!.relicId);
    expect(isRunState(afterNormal)).toBe(true);
    const invAfterNormal = buildMarketInventory(afterNormal, nodeId);
    expect(invAfterNormal.normalRelic!.relicId).toBe(inv0.normalRelic!.relicId);
    expect(invAfterNormal.normalRelic!.purchased).toBe(true);
    expect(invAfterNormal.coreRelic!.relicId).toBe(inv0.coreRelic!.relicId);
    expect(() => buyMarketRelic(afterNormal, 'normal')).toThrow(EconomyError);

    // Buy core relic & card & remove -> increments shared cardRemoveCount
    let cur = buyMarketRelic(afterNormal, 'core');
    expect(CORE_RELIC_IDS).toContain(inv0.coreRelic!.relicId);
    expect(cur.relicIds).toContain(inv0.coreRelic!.relicId);
    cur = buyMarketCard(cur, 0);
    expect(() => buyMarketCard(cur, 0)).toThrow(EconomyError);
    const removeUid = cur.deck.find(c => c.temporaryBattlesLeft === undefined)!.uid;
    cur = buyMarketRemove(cur, removeUid);
    expect(cur.cardRemoveCount).toBe(1);
    expect(isRunState(cur)).toBe(true);

    // Tampered marketState (claim bought without owning relic) rejected by isRunState
    const forged = structuredClone(market);
    forged.marketState!.coreRelicBought = true;
    expect(isRunState(forged)).toBe(false);

    // Insufficient budget rejected without mutation
    const poor = structuredClone(market);
    poor.budget = 0;
    expect(() => buyMarketCard(poor, 0)).toThrow(EconomyError);
    expect(() => buyMarketRelic(poor, 'normal')).toThrow(EconomyError);
    expect(() => buyMarketRemove(poor, poor.deck[0].uid)).toThrow(EconomyError);
  });

  it('enforces Lab duplicate/remove/keyword/extreme_optimize rules, shared remove count, min deck 8, and temp card restrictions', () => {
    const lab = walkToNodeType(23, 'lab');
    lab.budget = 20;
    lab.cardRemoveCount = 1;
    const tempUid = `card_${lab.nextCardUid++}`;
    lab.deck.push({ uid: tempUid, defId: 'unit_mvcc_5_4_5', upgraded: true, temporaryBattlesLeft: 2 });
    if (!lab.encounteredCardIds.includes('unit_mvcc_5_4_5')) lab.encounteredCardIds.push('unit_mvcc_5_4_5');

    // Temporary card forbidden from all lab actions & camp actions
    expect(() => applyLabDuplicate(lab, tempUid)).toThrow(EconomyError);
    expect(() => applyLabRemove(lab, tempUid)).toThrow(EconomyError);
    expect(() => applyLabKeyword(lab, tempUid, 'rush')).toThrow(EconomyError);
    expect(() => applyLabExtremeOptimize(lab, tempUid)).toThrow(EconomyError);
    const campView = { ...structuredClone(lab), status: 'camp' as const, labState: undefined };
    expect(() => applyCampUpgrade(campView, tempUid)).toThrow();
    expect(() => applyCampRemove(campView, tempUid)).toThrow();

    // Duplicate: preserves upgraded & labMod, costs LAB_DUPLICATE_COST
    const src = lab.deck.find(c => c.temporaryBattlesLeft === undefined)!;
    src.upgraded = true;
    const dup = applyLabDuplicate(lab, src.uid);
    expect(dup.status).toBe('map');
    expect(dup.budget).toBe(20 - LAB_DUPLICATE_COST);
    expect(dup.deck).toHaveLength(lab.deck.length + 1);
    expect(dup.deck.at(-1)!.defId).toBe(src.defId);
    expect(dup.deck.at(-1)!.upgraded).toBe(true);
    expect(isRunState(dup)).toBe(true);

    // Remove: uses shared price 4 + 2*1 = 6 and increments cardRemoveCount -> 2; min deck 8 enforced
    const rem = applyLabRemove(lab, src.uid);
    expect(rem.budget).toBe(20 - getCardRemovePrice(1));
    expect(rem.cardRemoveCount).toBe(2);
    expect(isRunState(rem)).toBe(true);
    const tiny = structuredClone(lab);
    tiny.deck = tiny.deck.slice(0, ECONOMY_MIN_DECK_SIZE);
    expect(() => applyLabRemove(tiny, tiny.deck[0].uid)).toThrow(EconomyError);

    // Keyword inject: costs LAB_KEYWORD_COST, sets labMod, rejects duplicate keyword or spell
    const unitWithoutRush = lab.deck.find(c => c.temporaryBattlesLeft === undefined && CARDS_BY_ID[c.defId].type === 'unit' && !CARDS_BY_ID[c.defId].keywords.includes('rush'))!;
    const kw = applyLabKeyword(lab, unitWithoutRush.uid, 'rush');
    expect(kw.budget).toBe(20 - LAB_KEYWORD_COST);
    expect(kw.deck.find(c => c.uid === unitWithoutRush.uid)!.labMod).toEqual({ kind: 'keyword', keyword: 'rush' });
    expect(isRunState(kw)).toBe(true);

    // Extreme optimize: 0 budget, requires base cost >= 2, adds boss_start_load_plus_3 (bossOnly)
    const zeroBudgetLab = { ...structuredClone(lab), budget: 0 };
    const cost2Card = zeroBudgetLab.deck.find(c => c.temporaryBattlesLeft === undefined && CARDS_BY_ID[c.defId].cost >= 2)!;
    const opt = applyLabExtremeOptimize(zeroBudgetLab, cost2Card.uid);
    expect(opt.budget).toBe(0);
    expect(opt.deck.find(c => c.uid === cost2Card.uid)!.labMod).toEqual({ kind: 'cost_minus_1' });
    expect(opt.timedEffects).toContainEqual(expect.objectContaining({ kind: 'boss_start_load_plus_3', bossOnly: true }));
    expect(isRunState(opt)).toBe(true);
    // Applying to Boss increases player starting load by 3 (2 -> 5)
    const bossNode = opt.map.nodes.find(n => n.type === 'boss')!;
    const bossRun = chooseMapNode(opt, bossNode.id);
    const baselineBoss = startCurrentBattle({ ...structuredClone(bossRun), timedEffects: undefined }).state;
    const boostedBoss = startCurrentBattle(bossRun).state;
    expect(boostedBoss.load!.value).toBe(baselineBoss.load!.value + 3);
  });
});

describe('Phase 3 Events, TimedRunEffects (including Section 4.3 corrections), & Atomic Persistence', () => {
  it('enforces all 6 friendly 3-tier diagnosis events: optimal +2 budget, steady +1 budget, wrong 0 reward and zero HP loss', () => {
    const diagIds = [
      'diag_idl_breaking_change', 'diag_race_detector', 'diag_online_ddl_lock',
      'diag_redis_bigkey', 'diag_golden_five_min', 'diag_pprof_flamegraph',
    ];
    for (const diagId of diagIds) {
      const def = getEventDef(diagId, 2);
      const tiers = def.options.map(o => o.diagnosisTier);
      expect(tiers).toContain('optimal');
      expect(tiers).toContain('steady');
      expect(tiers).toContain('wrong');

      const base = walkToNodeType(7, 'event', 3);
      base.map.nodes.find(n => n.id === base.currentNodeId)!.eventId = diagId;
      const startHp = base.playerHp;
      const startBudget = base.budget ?? 0;

      const optRes = resolveEventChoice(base, def.options.findIndex(o => o.diagnosisTier === 'optimal'));
      expect(optRes.playerHp).toBe(startHp);
      expect(optRes.budget).toBe(startBudget + 2);
      expect(optRes.lastEventOutcome?.outcomeTier).toBe('optimal');

      const steadyRes = resolveEventChoice(base, def.options.findIndex(o => o.diagnosisTier === 'steady'));
      expect(steadyRes.playerHp).toBe(startHp);
      expect(steadyRes.budget).toBe(startBudget + 1);
      expect(steadyRes.lastEventOutcome?.outcomeTier).toBe('steady');

      const wrongRes = resolveEventChoice(base, def.options.findIndex(o => o.diagnosisTier === 'wrong'));
      expect(wrongRes.playerHp).toBe(startHp);
      expect(wrongRes.budget).toBe(startBudget);
      expect(wrongRes.lastEventOutcome?.outcomeTier).toBe('wrong');
    }
  });

  it('applies Section 4.3 corrections: turn2EnergyPenalty on turn===3, enemyFirstPowerCdReduction min 1, firstDrawDiscount, and temp card expiry', () => {
    const run = createNewRun(31, { campaignId: 'campaign_genesis', debug: true });
    const targetCard = run.deck.find(c => CARDS_BY_ID[c.defId].cost >= 2)!;
    run.timedEffects = [
      { id: 't1', kind: 'start_summon_rush_1_1', sourceNodeId: 'node_2_0', sourceOptionId: 'a', remainingBattles: 2 },
      { id: 't2', kind: 'turn2_energy_minus_1', sourceNodeId: 'node_2_0', sourceOptionId: 'a', remainingBattles: 2, clearableNegative: true },
      { id: 't3', kind: 'start_armor_3', sourceNodeId: 'node_2_0', sourceOptionId: 'b', remainingBattles: 2 },
      { id: 't4', kind: 'first_draw_discount_1', sourceNodeId: 'node_2_0', sourceOptionId: 'c', remainingBattles: 2, targetCardUid: targetCard.uid },
      { id: 't5', kind: 'enemy_first_cd_minus_1', sourceNodeId: 'node_2_0', sourceOptionId: 'd', remainingBattles: 2, clearableNegative: true },
    ];
    run.deck.push({ uid: `card_${run.nextCardUid++}`, defId: 'unit_mvcc_5_4_5', upgraded: true, temporaryBattlesLeft: 1 });
    run.encounteredCardIds.push('unit_mvcc_5_4_5');

    const inBattle = chooseMapNode(run, run.map.startNodeId);
    const started = startCurrentBattle(inBattle);
    expect(started.run.timedEffects!.every(e => e.remainingBattles === 1)).toBe(true);
    expect(started.state.player.armor).toBeGreaterThanOrEqual(3);
    expect(started.state.player.board.some(u => u.defId === 'token_rush_1_1')).toBe(true);
    expect(started.state.coreRelic?.turn2EnergyPenalty).toBe(1);
    expect(started.state.coreRelic?.enemyFirstPowerCdReduction).toBe(1);

    // Check firstDrawDiscount: targetCard gets -1 cost when drawn
    const allPlayerCards = [...started.state.player.hand, ...started.state.player.deck];
    const tracked = allPlayerCards.find(c => c.deckCardUid === targetCard.uid);
    expect(tracked).toBeDefined();
    if (tracked && started.state.player.hand.includes(tracked)) {
      expect(getCardCost(started.state, 'player', tracked)).toBe(Math.max(0, CARDS_BY_ID[targetCard.defId].cost - 1));
    }

    // Check turn2EnergyPenalty fires on player's 2nd turn (turn === 3): energy = maxEnergy(2) - 1 = 1!
    let b = structuredClone(started.state);
    b.mulliganDone = true;
    b = reduceBattle(b, { type: 'END_TURN' }).state;
    expect(b.turn).toBe(2);
    b = reduceBattle(b, { type: 'END_TURN' }).state;
    expect(b.turn).toBe(3);
    expect(b.player.maxEnergy).toBe(2);
    expect(b.player.energy).toBe(1);
    expect(b.coreRelic?.turn2EnergyPenalty).toBe(1);

    // Check enemyFirstPowerCdReduction: after enemy uses hero power once, cooldown is max(1, cd - 1)
    const enemyTurnState = structuredClone(b);
    enemyTurnState.activeSide = 'enemy';
    enemyTurnState.enemy.energy = 10;
    enemyTurnState.enemy.maxEnergy = 10;
    enemyTurnState.enemy.heroPowerUsedThisTurn = false;
    enemyTurnState.enemy.heroPowerCooldownLeft = 0;
    const afterEnemyPower = reduceBattle(enemyTurnState, { type: 'USE_HERO_POWER' }).state;
    expect(afterEnemyPower.enemy.heroPowerCooldownLeft).toBeGreaterThanOrEqual(1);
    expect(afterEnemyPower.coreRelic?.enemyFirstPowerCdConsumed).toBe(true);
    expect(isBattleState(afterEnemyPower)).toBe(true);

    // Check temp card expires after battle resolution
    const won = resolveBattleOutcome(started.run, 'player', { playerHp: 22, turns: 5, cardsPlayed: 3, encounteredCardIds: [] });
    expect(won.deck.some(c => c.temporaryBattlesLeft !== undefined)).toBe(false);
    // Clearing synthetic non-event-sourced timedEffects yields a completely valid v2 run state
    won.timedEffects = [];
    expect(isRunState(won)).toBe(true);
  });

  it('P1-01 & P1-02: enforces market ledger integrity (including buy-then-remove) and rejects cross-field save tampering', () => {
    // 1. Seed 7919 market tampering checks
    let market = walkToNodeType(7919, 'market');
    market.budget = 20;
    market.marketState!.entryBudget = 20;
    expect(isRunState(market)).toBe(true);

    // Buy slot 0 card -> clearing purchasedCardIndices or forging budget MUST fail isRunState
    const afterBuy = buyMarketCard(market, 0);
    expect(isRunState(afterBuy)).toBe(true);
    const clearedPurchase = structuredClone(afterBuy);
    clearedPurchase.marketState!.purchasedCardIndices = [];
    expect(isRunState(clearedPurchase)).toBe(false);
    const clearedBoth = structuredClone(afterBuy);
    clearedBoth.marketState!.purchasedCardIndices = [];
    clearedBoth.marketState!.purchasedCardUids = {};
    expect(isRunState(clearedBoth)).toBe(false);
    const forgedBudget = structuredClone(afterBuy);
    forgedBudget.budget = 20;
    expect(isRunState(forgedBudget)).toBe(false);

    // Legitimate buy-card-then-remove-that-same-card passes isRunState!
    const boughtUid = afterBuy.marketState!.purchasedCardUids[0]!;
    const afterBuyThenRemove = buyMarketRemove(afterBuy, boughtUid);
    expect(isRunState(afterBuyThenRemove)).toBe(true);
    // Flipping removeBought = false MUST fail isRunState!
    const flippedRemove = structuredClone(afterBuyThenRemove);
    flippedRemove.marketState!.removeBought = false;
    delete flippedRemove.marketState!.removedCardUid;
    delete flippedRemove.marketState!.removedCardDefId;
    expect(isRunState(flippedRemove)).toBe(false);
    // Codex R2 P1-01 repro: spoofing bought slot 0 -> same-price slot 1 after buying & removing card_13 MUST fail isRunState!
    const spoofedSlot = structuredClone(afterBuyThenRemove);
    spoofedSlot.marketState!.purchasedCardIndices = [1];
    spoofedSlot.marketState!.purchasedCardUids = { 1: boughtUid };
    expect(isRunState(spoofedSlot)).toBe(false);
    const spoofedSlotAndDef = structuredClone(spoofedSlot);
    spoofedSlotAndDef.marketState!.removedCardDefId = buildMarketInventory(market, market.currentNodeId!).cards[1].defId;
    expect(isRunState(spoofedSlotAndDef)).toBe(false);

    // Codex R3 P1-01 reverse repro (seed 7919): buy slot 1 (unseen card) -> remove -> spoof back to slot 0 (already in starter deck) MUST fail!
    const inv7919 = buildMarketInventory(market, market.currentNodeId!);
    const afterBuySlot1 = buyMarketCard(market, 1);
    const boughtUid1 = afterBuySlot1.marketState!.purchasedCardUids[1]!;
    const afterBuy1Remove = buyMarketRemove(afterBuySlot1, boughtUid1);
    expect(isRunState(afterBuy1Remove)).toBe(true);
    const reverseSpoof = structuredClone(afterBuy1Remove);
    reverseSpoof.marketState!.purchasedCardIndices = [0];
    reverseSpoof.marketState!.purchasedCardUids = { 0: boughtUid1 };
    reverseSpoof.marketState!.removedCardDefId = inv7919.cards[0].defId;
    expect(isRunState(reverseSpoof)).toBe(false);

    // 2. Cross-field save tampering counterexamples (P1-02)
    // (0) Codex R2 regression: fresh run with non-array timedEffects = {} MUST fail isRunState immediately!
    const badTimedType = createNewRun(23757, { campaignId: 'campaign_genesis', rulesVersion: 2 });
    (badTimedType as unknown as Record<string, unknown>).timedEffects = {};
    expect(isRunState(badTimedType)).toBe(false);

    // (0b) Codex R2 P1-02: mutually exclusive options from same event node AND tampered remainingBattles MUST fail isRunState!
    let incident = createNewRun(7919, { campaignId: 'campaign_incident', rulesVersion: 2, debug: true });
    incident = chooseMapNode(incident, incident.map.startNodeId);
    const bInc = startCurrentBattle(incident);
    incident = resolveBattleOutcome(bInc.run, 'player', { playerHp: 28, turns: 4, cardsPlayed: 4, encounteredCardIds: [] });
    if (incident.status === 'reward') {
      incident = skipReward(incident);
      if (incident.rewardOffer && !incident.rewardOffer.relicPicked) incident = pickRewardRelic(incident, incident.rewardOffer.relicIds[0]);
    }
    const evL2 = incident.map.nodes.find(n => n.layer === 2 && n.type === 'event')!;
    incident = chooseMapNode(incident, evL2.id);
    // Pick option B (gain 6 budget + enemy_first_cd_minus_1 for 2 battles)
    const afterOptB = resolveEventChoice(incident, 1);
    expect(isRunState(afterOptB)).toBe(true);
    // Injecting option A's mutually exclusive start_armor_3 from the SAME event node MUST fail!
    const dualOpt = structuredClone(afterOptB);
    dualOpt.timedEffects!.push({
      id: `timed_${evL2.id}_a_start_armor_3`,
      kind: 'start_armor_3',
      sourceNodeId: evL2.id,
      sourceOptionId: 'a',
      remainingBattles: 2,
    });
    expect(isRunState(dualOpt)).toBe(false);
    // Enter L3 battle, start battle (remainingBattles 2 -> 1), then tamper remainingBattles back to 2 -> MUST fail!
    const l3Id = afterOptB.map.nodes.find(n => n.id === afterOptB.currentNodeId)!.nextIds[0];
    const startedL3 = startCurrentBattle(chooseMapNode(afterOptB, l3Id));
    expect(startedL3.run.timedEffects![0].remainingBattles).toBe(1);
    expect(isRunState(startedL3.run)).toBe(true);
    const inflatedRem = structuredClone(startedL3.run);
    inflatedRem.timedEffects![0].remainingBattles = 2;
    expect(isRunState(inflatedRem)).toBe(false);
    // Stripping battleStartedNodeId after consumption -> remainingBattles is 1 vs expected 2 -> MUST fail!
    const strippedMarker = structuredClone(startedL3.run);
    delete strippedMarker.battleStartedNodeId;
    expect(isRunState(strippedMarker)).toBe(false);

    // Codex R3 P0-02 (seed 31676): re-injecting consumed nextBattleModifiers after battle start MUST fail isRunState!
    let diagRun = createNewRun(31676, { campaignId: 'campaign_genesis', rulesVersion: 2, debug: true });
    const l3DiagNode = diagRun.map.nodes.find(n => n.layer === 3 && n.type === 'event' && n.eventId &&
      getEventDef(n.eventId, 2).options.some(o => o.effects.some(e => e.type === 'next_battle_modifier')))!;
    expect(l3DiagNode).toBeDefined();
    // BFS shortest path from startNodeId to l3DiagNode
    const queue: string[][] = [[diagRun.map.startNodeId]];
    let diagPath: string[] = [];
    while (queue.length) {
      const cur = queue.shift()!;
      const tail = cur.at(-1)!;
      if (tail === l3DiagNode.id) { diagPath = cur; break; }
      const n = diagRun.map.nodes.find(x => x.id === tail)!;
      for (const nxt of n.nextIds) queue.push([...cur, nxt]);
    }
    expect(diagPath.length).toBe(3);
    for (const nid of diagPath) {
      diagRun = chooseMapNode(diagRun, nid);
      if (nid === l3DiagNode.id) break;
      if (diagRun.status === 'in_battle') {
        const sb = startCurrentBattle(diagRun);
        diagRun = resolveBattleOutcome(sb.run, 'player', { playerHp: 28, turns: 4, cardsPlayed: 4, encounteredCardIds: [] });
        if (diagRun.status === 'reward') {
          diagRun = skipReward(diagRun);
          if (diagRun.rewardOffer && !diagRun.rewardOffer.relicPicked) diagRun = pickRewardRelic(diagRun, diagRun.rewardOffer.relicIds[0]);
        }
      } else if (diagRun.status === 'camp') {
        diagRun = applyCampHeal(diagRun);
      } else if (diagRun.status === 'market') {
        diagRun = leaveMarket(diagRun);
      } else if (diagRun.status === 'lab') {
        diagRun = leaveLab(diagRun);
      } else if (diagRun.status === 'event') {
        diagRun = resolveEventChoice(diagRun, 0);
      }
    }
    const evL3Def = getEventDef(diagRun.map.nodes.find(n => n.id === diagRun.currentNodeId)!.eventId!, 2);
    const optWithModIdx = evL3Def.options.findIndex(o => o.effects.some(e => e.type === 'next_battle_modifier'));
    expect(optWithModIdx).toBeGreaterThanOrEqual(0);
    const afterDiag = resolveEventChoice(diagRun, optWithModIdx);
    expect((afterDiag.nextBattleModifiers ?? []).length).toBeGreaterThan(0);
    const consumedMods = structuredClone(afterDiag.nextBattleModifiers!);
    const l4Id = afterDiag.map.nodes.find(n => n.id === afterDiag.currentNodeId)!.nextIds[0];
    const startedL4 = startCurrentBattle(chooseMapNode(afterDiag, l4Id));
    expect((startedL4.run.nextBattleModifiers ?? []).length).toBe(0);
    expect(isRunState(startedL4.run)).toBe(true);
    const reinjected = structuredClone(startedL4.run);
    reinjected.nextBattleModifiers = consumedMods;
    expect(isRunState(reinjected)).toBe(false);

    // Codex R4 P1-03 (seed 31676): picking ANY non-modifier option (both steady A and wrong C), injecting un-earned modifier,
    // with OR without deleting lastEventOutcome MUST fail isRunState!
    const nonModIndices = evL3Def.options
      .map((o, idx) => (!o.effects.some(e => e.type === 'next_battle_modifier') ? idx : -1))
      .filter(idx => idx >= 0);
    expect(nonModIndices.length).toBeGreaterThanOrEqual(2);
    for (const optIdx of nonModIndices) {
      const afterNonMod = resolveEventChoice(diagRun, optIdx);
      expect(isRunState(afterNonMod)).toBe(true);
      const forgedWithOutcome = structuredClone(afterNonMod);
      forgedWithOutcome.nextBattleModifiers = consumedMods;
      expect(isRunState(forgedWithOutcome)).toBe(false);
      const forgedWithoutOutcome = structuredClone(forgedWithOutcome);
      delete forgedWithoutOutcome.lastEventOutcome;
      expect(isRunState(forgedWithoutOutcome)).toBe(false);
    }
    // (a) rulesVersion: 2 + layoutVersion: 7
    const mixedMap = createNewRun(101, { campaignId: 'campaign_genesis', rulesVersion: 2 });
    mixedMap.map = createRunMap(101, 'campaign_genesis', 7);
    expect(isRunState(mixedMap)).toBe(false);

    // (b) rulesVersion: 1 + core relic
    const v1Relic = createNewRun(101, { campaignId: 'campaign_genesis', rulesVersion: 1 });
    v1Relic.relicIds.push('relic_event_sourcing');
    expect(isRunState(v1Relic)).toBe(false);

    // (c) Fabricated timedEffects from nonexistent/unvisited event or duplicate same-source or excessive duration
    const fabTimed = createNewRun(101, { campaignId: 'campaign_genesis', rulesVersion: 2 });
    fabTimed.timedEffects = [
      { id: 't1', kind: 'start_armor_3', sourceNodeId: 'node_fake_99', sourceOptionId: 'a', remainingBattles: 10 },
      { id: 't2', kind: 'start_armor_3', sourceNodeId: 'node_fake_99', sourceOptionId: 'a', remainingBattles: 10 },
    ];
    expect(isRunState(fabTimed)).toBe(false);

    // (d) Temp card + labMod coexistence
    const tempMod = createNewRun(101, { campaignId: 'campaign_genesis', rulesVersion: 2 });
    tempMod.deck.push({ uid: `card_${tempMod.nextCardUid++}`, defId: 'unit_tank_6_4_8', temporaryBattlesLeft: 1, labMod: { kind: 'cost_minus_1' } });
    if (!tempMod.encounteredCardIds.includes('unit_tank_6_4_8')) tempMod.encounteredCardIds.push('unit_tank_6_4_8');
    expect(isRunState(tempMod)).toBe(false);

    // (e) Upgraded spell_draw_2 (1-cost) + cost_minus_1 labMod
    const lowCostMod = createNewRun(101, { campaignId: 'campaign_genesis', rulesVersion: 2 });
    lowCostMod.deck.push({ uid: `card_${lowCostMod.nextCardUid++}`, defId: 'spell_draw_2', upgraded: true, labMod: { kind: 'cost_minus_1' } });
    if (!lowCostMod.encounteredCardIds.includes('spell_draw_2')) lowCostMod.encounteredCardIds.push('spell_draw_2');
    expect(isRunState(lowCostMod)).toBe(false);

    // (f) v2 run trimmed to 1 card (< ECONOMY_MIN_DECK_SIZE)
    const tinyDeck = createNewRun(101, { campaignId: 'campaign_genesis', rulesVersion: 2 });
    tinyDeck.deck = [tinyDeck.deck[0]];
    expect(isRunState(tinyDeck)).toBe(false);
  });
});
