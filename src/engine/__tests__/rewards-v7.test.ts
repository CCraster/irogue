import { describe, expect, it } from 'vitest';
import { CAMPAIGNS, type CampaignId } from '../campaigns';
import { CARDS_BY_ID } from '../cards';
import { ENCOUNTERS_BY_ID } from '../encounters';
import { applyCampHeal, chooseMapNode, createNewRun, isRunState, loadRun, pickRewardCardPack, pickRewardRelic,
  rerollRewardPacks, resolveBattleOutcome, resolveEventChoice, resolvePostBattleQuiz, skipReward, startCurrentBattle } from '../run';
import type { MapNode, RunState } from '../types';

function win(run: RunState, playerHp = 10) {
  return resolveBattleOutcome(run, 'player', { playerHp, turns: 6, cardsPlayed: 4, encounteredCardIds: [] });
}
function first(seed = 7, campaignId: CampaignId = 'campaign_genesis', hp = 10) {
  const run = createNewRun(seed, { campaignId, debug: true, rulesVersion: 1 });
  return win(chooseMapNode(run, run.map.startNodeId), hp);
}
function reload(run: RunState) {
  const restored = loadRun({ getItem: () => JSON.stringify(run), setItem() {}, removeItem() {} });
  expect(restored).toEqual(run);
  return restored!;
}
/** 沿实际连线推进，覆盖不同种子下两侧的普通战和精英战。 */
function enter(seed: number, campaignId: CampaignId, layer: number, type: MapNode['type']) {
  let run = createNewRun(seed, { campaignId, debug: true, rulesVersion: 1 });
  const target = run.map.nodes.find(n => n.layer === layer && n.type === type)!;
  const path = [target];
  while (path[0].layer > 1) path.unshift(run.map.nodes.find(n => n.nextIds.includes(path[0].id))!);
  for (const node of path) {
    run = chooseMapNode(run, node.id);
    if (node === target) return startCurrentBattle(run);
    if (node.encounterId) {
      run = skipReward(win(startCurrentBattle(run).run, 24));
      if (run.rewardOffer) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]);
    } else run = node.type === 'camp' ? applyCampHeal(run) : resolveEventChoice(run, 0);
  }
  throw new Error('Unreachable battle');
}

describe('reward history and late picks', () => {
  it.each(CAMPAIGNS)('displays three disjoint offers in $id even after restoring a reroll', campaign => {
    const all = new Set<string>();
    for (let seed = 0; seed < 16; seed++) {
      let run = resolvePostBattleQuiz(first(seed, campaign.id), true);
      const relics = run.rewardOffer!.relicIds;
      const seen: string[] = [];
      for (let roll = 0; roll < 3; roll++) {
        if (roll) run = rerollRewardPacks(roll === 2 ? reload(run) : run);
        const offer = run.rewardOffer!;
        expect(offer.relicIds).toEqual(relics);
        expect(offer.cardPacks).toHaveLength(3);
        for (const pack of offer.cardPacks) {
          expect(pack.cardIds.length).toBeGreaterThan(0);
          for (const id of pack.cardIds) {
            expect(seen).not.toContain(id);
            expect(CARDS_BY_ID[id].archetype).toBe(pack.archetype);
            expect(CARDS_BY_ID[id].archetype).not.toBe('starter');
            expect(CARDS_BY_ID[id].cost).toBeLessThanOrEqual(4);
            seen.push(id); all.add(id);
          }
        }
        expect(offer.seenCardIds).toEqual(seen);
        expect(isRunState(run)).toBe(true);
      }
      run.rewardOffer!.seenCardIds!.pop();
      expect(isRunState(run)).toBe(false);
    }
    expect(all.size).toBeGreaterThanOrEqual(10);
    const small = campaign.cardPoolIds.filter(id => CARDS_BY_ID[id].archetype !== 'starter' && CARDS_BY_ID[id].cost <= 3).length < 10;
    if (small) expect([...all].some(id => !campaign.cardPoolIds.includes(id))).toBe(true);
  });
  it.each(CAMPAIGNS)('offers every top-cost featured card on real layers 7 and 8 of $id', campaign => {
    const featured = ['unit_dag_orchestrator_6_5_5', 'unit_onplay_buff_all_6_4_5', 'unit_big_shield_7_5_7', 'spell_big_burst_6'];
    for (const layer of [7, 8]) {
      const seen = new Set<string>();
      for (let seed = 0; seed < 24; seed++) {
        const { run, state } = enter(seed, campaign.id, layer, 'battle');
        expect(state.enemy.maxEnergy).toBe(0);
        expect(state.enemy.maxHp).toBe(ENCOUNTERS_BY_ID[state.encounterId].maxHp);
        const offer = win(run).rewardOffer!;
        expect(offer.relicIds).toEqual([]);
        for (const pack of offer.cardPacks) for (const id of pack.cardIds) seen.add(id);
      }
      for (const id of featured) expect(seen.has(id), id).toBe(true);
    }
    const elite = enter(7, campaign.id, 7, 'elite');
    expect(win(elite.run).rewardOffer!.relicIds.length).toBeGreaterThan(0);
  });
  it.each([10, 21, 24])('converts the unused quiz reroll after picking cards at %i HP', hp => {
    const picked = pickRewardCardPack(first(17, 'campaign_genesis', hp), 0);
    const solved = resolvePostBattleQuiz(picked, true);
    expect(solved.playerHp).toBe(Math.min(picked.playerHp + 5, picked.playerMaxHp));
    expect(solved.rewardOffer!.rerollsRemaining).toBe(picked.rewardOffer!.rerollsRemaining);
    expect(isRunState({ ...solved, playerHp: solved.playerHp - 1 })).toBe(false);
    const claimed = pickRewardRelic(reload(solved), solved.rewardOffer!.relicIds[0]);
    expect(reload(claimed).status).toBe('map');
    const incorrect = resolvePostBattleQuiz(picked, false);
    expect(incorrect.playerHp).toBe(picked.playerHp);
    expect(isRunState(incorrect)).toBe(true);
    const early = pickRewardCardPack(resolvePostBattleQuiz(first(), true), 0);
    expect(early.playerHp).toBe(19);
    expect(isRunState({ ...early, lastQuizRerollConverted: true })).toBe(false);
  });
});
