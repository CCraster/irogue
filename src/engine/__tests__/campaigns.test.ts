import { describe, expect, it } from 'vitest';
import { CAMPAIGNS, type CampaignId } from '../campaigns';
import { CARDS_BY_ID } from '../cards';
import { createRunMap } from '../map';
import { EVENTS_BY_ID, getEventDef, getReleaseDrillTempChoices } from '../events';
import { leaveLab, leaveMarket } from '../economy';
import { RELICS_BY_ID } from '../relics';
import { getRulesVersion } from '../rules';
import { ENCOUNTERS_BY_ID } from '../encounters';
import { createBattle, createSeededRng } from '../reducer';
import { createV4RunMap } from '../legacy';
import { applyCampHeal, chooseMapNode, createNewRun, isRunState, loadRun, pickRewardRelic, resolveBattleOutcome, resolveEventChoice, skipReward, startCurrentBattle, RUN_STORAGE_KEY } from '../run';
import type { RunState } from '../types';
import { isBattleState } from '../snapshot';
import { addUnit, fixture, play } from './helpers';
const win = (run: RunState) => {
  const started = startCurrentBattle(run).run;
  let next = resolveBattleOutcome(started, 'player', { playerHp: 24, turns: 6, cardsPlayed: 4, encounteredCardIds: [] });
  if (next.status === 'reward') { next = skipReward(next); if (next.rewardOffer) next = pickRewardRelic(next, next.rewardOffer.relicIds[0]); }
  return next;
};
function resolveAnyEvent(run: RunState): RunState {
  const node = run.map.nodes.find(n => n.id === run.currentNodeId)!;
  const def = getEventDef(node.eventId!, getRulesVersion(run));
  const idx = Math.max(0, def.options.findIndex(o => o.isOptimalDiagnosis));
  const opt = def.options[idx];
  let selectedCardUid: string | undefined;
  let selectedTempDefId: string | undefined;
  for (const e of opt.effects) {
    if (e.type === 'remove_chosen_card') selectedCardUid = run.deck.find(c => c.temporaryBattlesLeft === undefined)?.uid;
    else if (e.type === 'upgrade_chosen_card') selectedCardUid = run.deck.find(c => !c.upgraded && c.temporaryBattlesLeft === undefined && (e.filter !== 'unit' || CARDS_BY_ID[c.defId].type === 'unit'))?.uid;
    else if (e.type === 'add_timed_effect' && e.requiresTargetCard) selectedCardUid = run.deck[0]?.uid;
    else if (e.type === 'choose_temp_upgraded_card') selectedTempDefId = getReleaseDrillTempChoices(run, node.id)[0];
  }
  return resolveEventChoice(run, idx, selectedCardUid, selectedTempDefId);
}
function enterDiagnostic(campaignId: CampaignId, eventId: string) {
  let run = createNewRun(7, { campaignId, debug: true });
  const target = run.map.nodes.find(n => n.eventId === eventId)!;
  function path(id: string): string[] | undefined {
    if (id === target.id) return [id];
    for (const next of run.map.nodes.find(n => n.id === id)!.nextIds) { const tail = path(next); if (tail) return [id, ...tail]; }
  }
  for (const id of path(run.map.startNodeId)!) {
    run = chooseMapNode(run, id);
    if (id === target.id) return run;
    if (run.status === 'in_battle') run = win(run);
    else if (run.status === 'camp') run = applyCampHeal(run);
    else if (run.status === 'market') run = leaveMarket(run);
    else if (run.status === 'lab') run = leaveLab(run);
    else if (run.status === 'event') run = resolveAnyEvent(run);
  }
  throw new Error('Unreachable diagnostic');
}
describe('campaign contract', () => {
  it('isolates chapter rewards and gates the mixed mode', () => {
    expect(CAMPAIGNS).toHaveLength(4);
    expect(() => createNewRun(1, { campaignId: 'campaign_abyss' })).toThrow();
    const clearedCampaignIds: CampaignId[] = ['campaign_genesis', 'campaign_surge', 'campaign_incident'];
    expect(createNewRun(1, { campaignId: 'campaign_abyss', clearedCampaignIds }).campaignId).toBe('campaign_abyss');
    expect(createNewRun(1, { campaignId: 'campaign_abyss', debug: true }).map.nodes.at(-1)?.layer).toBe(10);
    for (const a of CAMPAIGNS.slice(0, 3)) for (const b of CAMPAIGNS.slice(0, 3)) if (a.id !== b.id) {
      expect(a.cardPoolIds.filter(id => b.cardPoolIds.includes(id))).toEqual([]);
      expect(a.relicPoolIds.filter(id => b.relicPoolIds.includes(id))).toEqual([]);
    }
  });
  it.each(CAMPAIGNS)('$id has ten connected noncrossing layers and no three empty rooms on any route', campaign => {
    const layouts = new Set<string>(), edges = new Set<string>();
    for (let seed = 0; seed < 32; seed++) {
      const map = createRunMap(seed, campaign.id), seen = new Set<string>();
      expect(map.campaignId).toBe(campaign.id);
      const normal = map.nodes.find(n => n.layer === 7 && n.type === 'battle')!;
      expect(map.layoutVersion).toBe(7);
      expect(map).toEqual(createRunMap(seed, campaign.id));
      layouts.add(map.nodes.map(n => n.type).join());
      edges.add(JSON.stringify(map.nodes.map(n => n.nextIds)));
      expect(normal.empowered).toBeUndefined();
      const events = map.nodes.filter(n => n.eventId);
      expect(new Set(events.map(n => n.eventId)).size).toBe(5);
      expect(events.filter(n => EVENTS_BY_ID[n.eventId!].kind === 'diagnostic').map(n => n.layer)).toEqual([3, 6]);
      expect(map.nodes.filter(n => n.type === 'camp').map(n => n.layer)).toEqual([4, 9]);
      const elites = map.nodes.filter(n => n.type === 'elite');
      expect(elites.map(n => n.layer)).toEqual([4, 7]);
      expect(new Set(elites.map(n => n.encounterId))).toEqual(new Set([campaign.encounterByLayer.l4Elite, campaign.encounterByLayer.l7Elite]));
      const regular = map.nodes.filter(n => n.type === 'battle').map(n => n.encounterId!);
      expect(new Set(regular).size).toBeGreaterThanOrEqual(3);
      expect(regular.every((id, i) => ENCOUNTERS_BY_ID[id].tier === 'normal' && id !== regular[i - 1])).toBe(true);
      expect(ENCOUNTERS_BY_ID[normal.encounterId!].isElite).toBeFalsy();
      const elite = map.nodes.find(n => n.layer === 7 && n.type === 'elite')!;
      expect(ENCOUNTERS_BY_ID[elite.encounterId!].isElite).toBe(true);
      expect(elite.empowered).toBeUndefined();
      expect(new Set(map.nodes.map(n => n.layer)).size).toBe(10);
      expect(map.nodes.filter(n => n.type === 'event' && EVENTS_BY_ID[n.eventId!].kind === 'diagnostic')).toHaveLength(2);
      const walk = (id: string, empty: number) => {
        const n = map.nodes.find(n => n.id === id)!; seen.add(id);
        const nextEmpty = n.encounterId ? 0 : empty + 1;
        expect(nextEmpty).toBeLessThan(3);
        if (!n.nextIds.length) expect(n.type).toBe('boss');
        for (const next of n.nextIds) { expect(map.nodes.find(n => n.id === next)!.layer).toBe(n.layer + 1); walk(next, nextEmpty); }
      };
      walk(map.startNodeId, 0); expect(seen.size).toBe(map.nodes.length);
      for (let layer = 1; layer < 10; layer++) {
        const sources = map.nodes.filter(n => n.layer === layer), targets = map.nodes.filter(n => n.layer === layer + 1);
        const links = sources.flatMap((n, source) => n.nextIds.map(id => ({ source, target: targets.findIndex(n => n.id === id) })));
        for (const a of links) for (const b of links) expect((a.source - b.source) * (a.target - b.target)).toBeGreaterThanOrEqual(0);
      }
    }
    expect(layouts.size).toBeGreaterThan(1);
    expect(edges.size).toBeGreaterThan(1);
  });
  it.each(CAMPAIGNS.slice(0, 3).flatMap(c => c.diagnosticEventIds.map(eventId => ({ campaignId: c.id, eventId }))))('$eventId applies every choice once and consumes rewards at battle entry', ({ campaignId, eventId }) => {
    const input = enterDiagnostic(campaignId, eventId), original = structuredClone(input), event = EVENTS_BY_ID[eventId];
    for (let i = 0; i < event.options.length; i++) {
      let run = resolveEventChoice(input, i); expect(input).toEqual(original); expect(isRunState(run)).toBe(true);
      expect(run.lastEventOutcome?.isOptimal).toBe(event.options[i].isOptimalDiagnosis);
      expect(() => resolveEventChoice(run, i)).toThrow();
      // Reach the next fight through valid transitions, preserving delayed modifiers across a camp.
      while (run.status === 'map') {
        const ids = run.map.nodes.find(n => n.id === run.currentNodeId)!.nextIds;
        const node = run.map.nodes.find(n => ids.includes(n.id) && n.encounterId) ?? run.map.nodes.find(n => n.id === ids[0])!;
        run = chooseMapNode(run, node.id);
        if (run.status === 'camp') run = applyCampHeal(run);
        else if (run.status === 'market') run = leaveMarket(run);
        else if (run.status === 'lab') run = leaveLab(run);
        else if (run.status === 'event') run = resolveAnyEvent(run);
      }
      const snapshot = structuredClone(run), modifiers = run.nextBattleModifiers ?? [], result = startCurrentBattle(run);
      expect(run).toEqual(snapshot); expect(result.run.nextBattleModifiers).toBeUndefined(); expect(isRunState(result.run)).toBe(true);
      expect(isBattleState(result.state)).toBe(true);
      const baseline = startCurrentBattle({ ...run, nextBattleModifiers: [] }).state;
      for (const m of modifiers) {
        if (m.kind === 'weaken_enemy_hp') expect(result.state.enemy.hp).toBe(baseline.enemy.hp - modifiers.reduce((sum, x) => sum + (x.kind === 'weaken_enemy_hp' ? x.amount : 0), 0));
        if (m.kind === 'player_start_armor') expect(result.state.player.armor).toBe(baseline.player.armor + m.amount);
        if (m.kind === 'player_start_draw') expect(result.state.player.hand.length).toBe(baseline.player.hand.length + m.amount);
        if (m.kind === 'strip_enemy_card') {
          const count = (state: typeof baseline) => [...state.enemy.hand, ...state.enemy.deck].filter(c => c.defId === m.defId).length;
          expect(count(result.state)).toBe(Math.max(0, count(baseline) - 1));
          expect(result.state.enemy.deck).toHaveLength(baseline.enemy.deck.length - 1);
          expect(result.events).toContainEqual(expect.objectContaining({ type: 'ENEMY_CARD_REMOVED',
            sourceEventId: eventId, requestedDefId: m.defId, reason: count(baseline) ? 'specified' : 'highest_cost' }));
        }
      }
      expect(ENCOUNTERS_BY_ID[result.state.encounterId]).toBeDefined();
    }
    expect(isRunState({ ...input, nextBattleModifiers: [{ kind: 'weaken_enemy_hp', amount: 999, sourceEventId: eventId }] })).toBe(false);
  });
  it.each([5, 6] as const)('restores map v%i rewards and never stacks normal bonuses on an elite deck', version => {
    let run = createNewRun(41, { campaignId: 'campaign_abyss', debug: true, rulesVersion: 1 });
    run.map = createRunMap(run.seed, run.campaignId, version);
    const entered = chooseMapNode(run, run.map.startNodeId);
    const pending = resolveBattleOutcome(entered, 'player', { playerHp: 24, turns: 6, cardsPlayed: 4, encounteredCardIds: [] });
    const reload = (input: RunState) => loadRun({ getItem: () => JSON.stringify(input), setItem() {}, removeItem() {} });
    expect(reload(pending)).toEqual(pending);
    run = win(entered);
    for (const layer of [2, 3, 4, 5, 6, 7]) {
      run = chooseMapNode(run, `node_${layer}_1`);
      if (layer < 7) run = run.status === 'camp' ? applyCampHeal(run) : run.status === 'event' ? resolveEventChoice(run, 0) : win(run);
    }
    expect(reload(run)).toEqual(run);
    const { state } = startCurrentBattle(run);
    expect(state.encounterId).toBe(version === 5 ? 'enc_elite_split_brain' : 'enc_3_slow_query');
    expect(state.enemy).toMatchObject(version === 5 ? { maxHp: 34, maxEnergy: 0 } : { maxHp: 32, maxEnergy: 1 });
    const won = win(run);
    expect(reload(won)).toEqual(won);
    const forged = structuredClone(won); forged.map.layoutVersion = version === 5 ? 6 : 5;
    expect(isRunState(forged)).toBe(false);
  });
  it('migrates the shipped v0.4 map and pending rewards under the new key', () => {
    const fresh = createNewRun(1, { rulesVersion: 0 }); fresh.map = createV4RunMap(1);
    const entered = chooseMapNode(fresh, fresh.map.startNodeId);
    const rewarded = resolveBattleOutcome(entered, 'player', { playerHp: 20, turns: 8, cardsPlayed: 4, encounteredCardIds: [] });
    const raw = JSON.parse(JSON.stringify(rewarded)); delete raw.campaignId; delete raw.map.campaignId; delete raw.map.layoutVersion;
    const values = new Map([['deck-rogue.run.v2', JSON.stringify(raw)]]);
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { expect(k).toBe(RUN_STORAGE_KEY); values.set(k, v); }, removeItem: (k: string) => { values.delete(k); } };
    const loaded = loadRun(storage)!; expect(loaded).toBeTruthy(); expect(loaded.map.nodes).toEqual(rewarded.map.nodes);
    expect(loaded.rewardOffer).toEqual(rewarded.rewardOffer); expect(values.has(RUN_STORAGE_KEY)).toBe(true);
  });
});
describe('mechanism calibration', () => {
  it('removes the specified card before higher costs, then the first highest cost before shuffling', () => {
    const target = 'enemy_deadlock_chain_3', first = 'enemy_lock_table_tx_4_2_6', second = 'enemy_timeout_flood_4';
    const encounter = { ...ENCOUNTERS_BY_ID.enc_elite_race,
      deckCardIds: ['enemy_zombie_coro_1_2_1', first, target, second, 'enemy_retry_storm_3', 'enemy_mem_leak_3_2_4'] };
    const modifier = { kind: 'strip_enemy_card', defId: target, sourceEventId: 'diag_idl_breaking_change' } as const;
    const snapshot = structuredClone(encounter);
    const start = (seed: number) => createBattle(encounter, { modifiers: [modifier, modifier], rng: createSeededRng(seed) });
    for (const seed of [1, 21, 99]) {
      const result = start(seed);
      expect(result).toEqual(start(seed));
      const event = { type: 'ENEMY_CARD_REMOVED', sourceEventId: modifier.sourceEventId, requestedDefId: target };
      expect(result.events.slice(0, 2)).toEqual([{ ...event, defId: target, reason: 'specified' },
        { ...event, defId: first, reason: 'highest_cost' }]);
      const { hand, deck } = result.state.enemy;
      expect([...hand, ...deck].map(c => c.defId).sort()).toEqual(snapshot.deckCardIds.filter(id => id !== target && id !== first).sort());
    }
    expect(encounter).toEqual(snapshot);
  });
  it('removes one copy of the first highest-cost card in a real encounter without the target', () => {
    const encounter = ENCOUNTERS_BY_ID.enc_elite_race;
    const { state, events } = createBattle(encounter, { modifiers: [
      { kind: 'strip_enemy_card', defId: 'enemy_deadlock_chain_3', sourceEventId: 'diag_idl_breaking_change' },
    ] });
    expect(events[0]).toMatchObject({ type: 'ENEMY_CARD_REMOVED', reason: 'highest_cost', defId: 'enemy_mem_leak_3_2_4' });
    const remaining = [...state.enemy.hand, ...state.enemy.deck];
    expect(remaining).toHaveLength(encounter.deckCardIds.length - 1);
    expect(remaining.filter(c => c.defId === 'enemy_mem_leak_3_2_4')).toHaveLength(4);
  });
  it('rolls back into a full hand by destroying and grants armor plus combo draw', () => {
    const state = fixture(), enemy = addUnit(state, 'unit_van_2_3', 'enemy');
    state.enemy.hand = Array.from({ length: 10 }, (_, i) => ({ uid: `full_${i}`, defId: 'unit_rush_1_1' })); state.player.cardsPlayedThisTurn = 1;
    const result = play(state, 'spell_instant_rollback_2', { kind: 'unit', uid: enemy.uid });
    expect(result.state.enemy.board).toHaveLength(0); expect(result.state.player.armor).toBe(4); expect(result.state.player.hand).toHaveLength(1);
  });
  it('releases energy only after killing a unit, respecting shields and hero targets', () => {
    for (const mode of ['kill', 'shield', 'hero']) {
      const state = fixture(); const enemy = addUnit(state, mode === 'shield' ? 'unit_shield_2_2' : 'unit_rush_1_1', 'enemy');
      const result = play(state, 'spell_flamegraph_probe_2', mode === 'hero' ? { kind: 'hero', side: 'enemy' } : { kind: 'unit', uid: enemy.uid });
      expect(result.state.player.energy).toBe(mode === 'kill' ? 9 : 8); expect(result.state.player.hand).toHaveLength(1);
    }
  });
  it('summons two independent rush tokens and supports empty-board detection', () => {
    const shadow = play(fixture(), 'spell_shadow_loadtest_3'); expect(shadow.state.player.board).toHaveLength(2);
    expect(shadow.state.player.board.every(u => u.hasRush && u.attack === 1 && u.health === 1)).toBe(true); expect(shadow.state.player.armor).toBe(3);
    expect(play(fixture(), 'unit_race_detector_2_2_2').state.player.armor).toBe(2);
    const state = fixture(); addUnit(state, 'unit_van_2_3', 'enemy'); const result = play(state, 'enemy_lock_table_tx_4_2_6');
    expect(result.state.enemy.board[0].frozenTurns).toBe(1); expect(result.state.player.board[0].hasTaunt).toBe(true);
  });
});

it.each(CAMPAIGNS.flatMap(c => Array.from({ length: 6 }, (_, level) => ({ campaignId: c.id, level }))))('persists all ten layers at $campaignId L$level', ({ campaignId, level }) => {
  let run = createNewRun(41, { campaignId, ascensionLevel: level, debug: true });
  for (let layer = 1; layer <= 10; layer++) {
    const ids = run.currentNodeId ? run.map.nodes.find(n => n.id === run.currentNodeId)!.nextIds : [run.map.startNodeId];
    run = chooseMapNode(run, ids[0]);
    expect(isRunState(JSON.parse(JSON.stringify(run)))).toBe(true);
    if (run.status === 'in_battle') {
      const started = startCurrentBattle(run); run = started.run;
      expect(isBattleState(started.state)).toBe(true);
      const node = run.map.nodes.find(n => n.id === run.currentNodeId)!;
      const reward = resolveBattleOutcome(run, 'player', { playerHp: 24, turns: 5, cardsPlayed: 2, encounteredCardIds: [] });
      if (reward.rewardOffer) {
        const max = node.type === 'elite' || node.layer >= 7 ? 7 : node.layer >= 4 ? 5 : 3;
        for (const id of reward.rewardOffer.cardPacks.flatMap(p => p.cardIds)) {
          expect(CARDS_BY_ID[id].archetype).not.toBe('starter');
          expect(CARDS_BY_ID[id].cost).toBeLessThanOrEqual(max);
        }
        expect(reward.rewardOffer.relicIds.every(id => !!RELICS_BY_ID[id] && !RELICS_BY_ID[id].starterClass)).toBe(true);
      }
      if (node.type === 'boss') expect(started.state.enemyPhaseTwoHpThreshold ?? ENCOUNTERS_BY_ID[started.state.encounterId].phaseTwoHpThreshold).toBe(Math.ceil(started.state.enemy.maxHp * (level === 5 ? 0.6 : 0.5)));
      run = reward;
      if (run.status === 'reward') { run = skipReward(run); if (run.rewardOffer) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]); }
    } else if (run.status === 'event') {
      run = resolveAnyEvent(run);
    } else if (run.status === 'camp') run = applyCampHeal(run);
    else if (run.status === 'market') run = leaveMarket(run);
    else if (run.status === 'lab') run = leaveLab(run);
    expect(isRunState(JSON.parse(JSON.stringify(run)))).toBe(true);
  }
  expect(run.status).toBe('victory'); expect(run.totalBattleTurns).toBeGreaterThan(0);
});

it('rejects forged, duplicate and reserved-property diagnostic modifiers while accepting reordered JSON fields', () => {
  const input = enterDiagnostic('campaign_genesis', 'diag_race_detector');
  const solved = resolveEventChoice(input, 1);
  const modifier = solved.nextBattleModifiers![0];
  expect(isRunState({ ...solved, nextBattleModifiers: [{ sourceEventId: modifier.sourceEventId, amount: 5, kind: modifier.kind }] })).toBe(true);
  for (const bad of [
    { ...solved, nextBattleModifiers: [modifier, modifier] },
    { ...solved, nextBattleModifiers: [{ ...modifier, sourceEventId: '__proto__' }] },
    { ...solved, lastEventOutcome: { eventId: 'constructor', optionId: 'a' } },
    { ...createNewRun(1), nextBattleModifiers: [modifier] },
    { ...solved, lastEventOutcome: { ...solved.lastEventOutcome, appliedModifiers: [{ kind: 'player_start_draw', amount: 1, sourceEventId: 'diag_idl_breaking_change' }] } },
  ]) expect(isRunState(bad)).toBe(false);
});
