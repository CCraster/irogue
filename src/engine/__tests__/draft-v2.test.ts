import { describe, expect, it } from 'vitest';
import {
  CAMPAIGNS,
  CARDS_BY_ID,
  CORE_RELIC_IDS,
  HERO_CLASS_IDS,
  NORMAL_RELIC_IDS,
  RELICS_BY_ID,
  applyCampHeal,
  chooseMapNode,
  createNewRun,
  getDraftMaxBaseCost,
  getEventDef,
  getReleaseDrillTempChoices,
  getRulesVersion,
  isRunState,
  leaveLab,
  leaveMarket,
  pickRewardCardPack,
  pickRewardRelic,
  rerollRewardPacks,
  resolveBattleOutcome,
  resolveEventChoice,
  resolvePostBattleQuiz,
  skipReward,
  startCurrentBattle,
  type CampaignId,
  type HeroClassId,
  type RunState,
} from '../index';

function firstBattleReward(seed: number, campaignId: CampaignId, classId: HeroClassId): RunState {
  const run = createNewRun(seed, { campaignId, classId, debug: true });
  const entered = chooseMapNode(run, run.map.startNodeId);
  const started = startCurrentBattle(entered).run;
  return resolveBattleOutcome(started, 'player', { playerHp: 22, turns: 6, cardsPlayed: 4, encounteredCardIds: [] });
}

function advanceToNode(seed: number, campaignId: CampaignId, classId: HeroClassId, targetLayer: number, targetType: 'elite' | 'battle'): RunState {
  let run = createNewRun(seed, { campaignId, classId, debug: true });
  const target = run.map.nodes.find(n => n.layer === targetLayer && n.type === targetType)!;
  const path = [target];
  while (path[0].layer > 1) {
    path.unshift(run.map.nodes.find(n => n.nextIds.includes(path[0].id))!);
  }
  for (const node of path) {
    run = chooseMapNode(run, node.id);
    if (node.id === target.id) {
      const started = startCurrentBattle(run).run;
      return resolveBattleOutcome(started, 'player', { playerHp: 22, turns: 6, cardsPlayed: 4, encounteredCardIds: [] });
    }
    if (run.status === 'in_battle') {
      const started = startCurrentBattle(run).run;
      run = resolveBattleOutcome(started, 'player', { playerHp: 22, turns: 6, cardsPlayed: 4, encounteredCardIds: [] });
      if (run.status === 'reward') {
        run = skipReward(run);
        if (run.rewardOffer) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]);
      }
    } else if (run.status === 'camp') {
      run = applyCampHeal(run);
    } else if (run.status === 'market') {
      run = leaveMarket(run);
    } else if (run.status === 'lab') {
      run = leaveLab(run);
    } else if (run.status === 'event') {
      const def = getEventDef(node.eventId!, getRulesVersion(run));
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
    }
  }
  throw new Error('Unreachable target node');
}

function shannonEntropy(counts: Map<string, number>, total: number): number {
  let h = 0;
  for (const c of counts.values()) {
    if (c <= 0) continue;
    const p = c / total;
    h -= p * Math.log2(p);
  }
  return h;
}

describe('Phase 2 v2 draft formula (rulesVersion 2)', () => {
  it('meets diversity, max-share, entropy, and zero-duplicate gates across all 12 class x campaign x 512 seeds (6,144 offers)', () => {
    for (const campaign of CAMPAIGNS) {
      for (const classId of HERO_CLASS_IDS) {
        const slot0Counts = new Map<string, number>();
        const allSlotCards = new Set<string>();
        const samples = 512;
        for (let i = 0; i < samples; i++) {
          const seed = ((i + 1) * 7919) >>> 0;
          const reward = firstBattleReward(seed, campaign.id, classId);
          const offer = reward.rewardOffer!;
          expect(offer.draftMode).toBe('single');
          expect(offer.cardPacks).toHaveLength(3);
          const flat = offer.cardPacks.flatMap(p => p.cardIds);
          expect(flat).toHaveLength(3);
          expect(new Set(flat).size).toBe(3);
          for (const id of flat) {
            expect(CARDS_BY_ID[id].archetype).not.toBe('starter');
            expect(CARDS_BY_ID[id].isToken).not.toBe(true);
            expect(CARDS_BY_ID[id].cost).toBeLessThanOrEqual(getDraftMaxBaseCost(1, false));
            allSlotCards.add(id);
          }
          const head0 = offer.cardPacks[0].cardIds[0];
          slot0Counts.set(head0, (slot0Counts.get(head0) ?? 0) + 1);
        }
        const distinctSlot0 = slot0Counts.size;
        const maxShare = Math.max(...slot0Counts.values()) / samples;
        const entropy = shannonEntropy(slot0Counts, samples);
        expect(distinctSlot0, `${campaign.id}/${classId} distinct slot0=${distinctSlot0}`).toBeGreaterThanOrEqual(8);
        expect(maxShare, `${campaign.id}/${classId} maxShare=${(maxShare * 100).toFixed(1)}%`).toBeLessThanOrEqual(0.30);
        expect(entropy, `${campaign.id}/${classId} entropy=${entropy.toFixed(2)}`).toBeGreaterThanOrEqual(2.7);
        expect(allSlotCards.size).toBeGreaterThanOrEqual(16);
      }
    }
  }, 30000);

  it('supports 1 free reroll + 1 paid reroll (2 budget) with deterministic replay and untouched relic offer', () => {
    const base = firstBattleReward(42, 'campaign_genesis', 'concurrency');
    expect(base.budget).toBe(5); // 2 start budget + 3 normal battle win
    expect(base.rewardOffer!.rerollsRemaining).toBe(1);
    expect(base.rewardOffer!.rerollCount).toBe(0);
    expect(base.rewardOffer!.paidRerollUsed).toBeUndefined();

    // Free reroll does not consume budget
    const r1 = rerollRewardPacks(base);
    expect(r1).toEqual(rerollRewardPacks(base));
    expect(r1.budget).toBe(5);
    expect(r1.rewardOffer!.rerollCount).toBe(1);
    expect(r1.rewardOffer!.rerollsRemaining).toBe(0);
    expect(r1.rewardOffer!.paidRerollUsed).toBeUndefined();
    expect(r1.rewardOffer!.relicIds).toEqual(base.rewardOffer!.relicIds);
    const seen0 = new Set(base.rewardOffer!.cardPacks.flatMap(p => p.cardIds));
    const cards1 = r1.rewardOffer!.cardPacks.flatMap(p => p.cardIds);
    expect(cards1.every(id => !seen0.has(id))).toBe(true);
    expect(isRunState(r1)).toBe(true);

    // Paid reroll consumes 2 budget
    const r2 = rerollRewardPacks(r1);
    expect(r2).toEqual(rerollRewardPacks(r1));
    expect(r2.budget).toBe(3);
    expect(r2.rewardOffer!.rerollCount).toBe(2);
    expect(r2.rewardOffer!.rerollsRemaining).toBe(0);
    expect(r2.rewardOffer!.paidRerollUsed).toBe(true);
    expect(r2.rewardOffer!.relicIds).toEqual(base.rewardOffer!.relicIds);
    expect(isRunState(r2)).toBe(true);

    // Third reroll rejected; insufficient budget paid reroll rejected
    expect(() => rerollRewardPacks(r2)).toThrow();
    const poorR1 = { ...structuredClone(r1), budget: 1 };
    expect(() => rerollRewardPacks(poorR1)).toThrow();
  });

  it('isolates card weights from relic pick order via preRewardRelics and validates chosenPackIndex/cardSkipped strictly', () => {
    const base = firstBattleReward(77, 'campaign_surge', 'ops');
    const relicPickedFirst = pickRewardRelic(base, base.rewardOffer!.relicIds[0]);
    expect(isRunState(relicPickedFirst)).toBe(true);
    expect(relicPickedFirst.rewardOffer!.cardPacks).toEqual(base.rewardOffer!.cardPacks);
    // Reroll after picking relic must remain valid and deterministic
    const rerolledAfterRelic = rerollRewardPacks(relicPickedFirst);
    expect(isRunState(rerolledAfterRelic)).toBe(true);
    expect(rerolledAfterRelic.rewardOffer!.cardPacks).toEqual(rerollRewardPacks(base).rewardOffer!.cardPacks);

    // Picking card records chosenPackIndex; skipping records cardSkipped
    const cardFirst = pickRewardCardPack(base, 1);
    expect(cardFirst.rewardOffer!.chosenPackIndex).toBe(1);
    expect(cardFirst.rewardOffer!.cardSkipped).toBeUndefined();
    expect(isRunState(cardFirst)).toBe(true);

    // Tampered chosenPackIndex or both chosenPackIndex + cardSkipped must be rejected
    const badIndex = structuredClone(cardFirst);
    badIndex.rewardOffer!.chosenPackIndex = 0;
    expect(isRunState(badIndex)).toBe(false);
    const badBoth = structuredClone(cardFirst);
    badBoth.rewardOffer!.cardSkipped = true;
    expect(isRunState(badBoth)).toBe(false);

    const skippedFirst = skipReward(base);
    expect(skippedFirst.rewardOffer!.cardSkipped).toBe(true);
    expect(skippedFirst.rewardOffer!.chosenPackIndex).toBeUndefined();
    expect(isRunState(skippedFirst)).toBe(true);
  });

  it('grants +1 budget only on v2 post-battle quiz without healing or granting free rerolls', () => {
    const base = firstBattleReward(19, 'campaign_incident', 'resilience');
    const beforeHp = base.playerHp;
    const beforeBudget = base.budget!;
    const ok = resolvePostBattleQuiz(base, true);
    expect(ok.playerHp).toBe(beforeHp);
    expect(ok.budget).toBe(beforeBudget + 1);
    expect(ok.rewardOffer!.rerollsRemaining).toBe(1);
    expect(ok.lastQuizRerollConverted).toBeUndefined();
    expect(isRunState(ok)).toBe(true);

    const wrong = resolvePostBattleQuiz(base, false);
    expect(wrong.playerHp).toBe(beforeHp);
    expect(wrong.budget).toBe(beforeBudget);
    expect(isRunState(wrong)).toBe(true);

    const forgedConvert = { ...structuredClone(ok), lastQuizRerollConverted: true };
    expect(isRunState(forgedConvert)).toBe(false);
  });

  it('follows core relic rhythm: L1 normal only, 1st elite guarantees class core, 2nd elite opens full core pool', () => {
    for (const classId of HERO_CLASS_IDS) {
      // L1: strictly normal relics
      for (let seed = 1; seed <= 12; seed++) {
        const l1 = firstBattleReward(seed * 31, 'campaign_genesis', classId);
        expect(l1.rewardOffer!.relicIds).toHaveLength(3);
        expect(l1.rewardOffer!.relicIds.every(id => NORMAL_RELIC_IDS.includes(id))).toBe(true);
      }
      // 1st elite (L4): at least 1 class-affinity core relic
      const elite1 = advanceToNode(17, 'campaign_genesis', classId, 4, 'elite');
      expect(elite1.rewardOffer!.draftMode).toBe('synergy_pack');
      expect(elite1.rewardOffer!.cardPacks.every(p => p.cardIds.length === 2)).toBe(true);
      expect(elite1.rewardOffer!.relicIds.some(id => CORE_RELIC_IDS.includes(id) && RELICS_BY_ID[id].classAffinity === classId)).toBe(true);
      expect(isRunState(elite1)).toBe(true);

      // 2nd elite (L7): can draw from all unowned core relics (up to 2 core relics)
      const elite2 = advanceToNode(17, 'campaign_genesis', classId, 7, 'elite');
      const coreCount = elite2.rewardOffer!.relicIds.filter(id => CORE_RELIC_IDS.includes(id)).length;
      expect(coreCount).toBeGreaterThanOrEqual(1);
      expect(coreCount).toBeLessThanOrEqual(2);
      expect(isRunState(elite2)).toBe(true);
    }
  });

  it('keeps rulesVersion 0 and 1 reward generation and quiz rules frozen', () => {
    for (const rv of [0, 1] as const) {
      const run = createNewRun(7, { rulesVersion: rv });
      const rewarded = resolveBattleOutcome(chooseMapNode(run, run.map.startNodeId), 'player', {
        playerHp: 15, turns: 5, cardsPlayed: 3, encounteredCardIds: [],
      });
      expect(rewarded.budget).toBeUndefined();
      const solved = resolvePostBattleQuiz(rewarded, true);
      expect(solved.playerHp).toBe(rewarded.playerHp + 3);
      expect(solved.rewardOffer!.rerollsRemaining).toBe(2);
      expect(isRunState(solved)).toBe(true);
    }
  });
});
