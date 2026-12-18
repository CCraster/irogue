import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CARDS_BY_ID,
  CURRENT_RULES_VERSION,
  ENCOUNTERS,
  applyCampHeal,
  chooseMapNode,
  createBattle,
  createNewRun,
  getEventDef,
  getLockedEnergyThisTurn,
  getReleaseDrillTempChoices,
  leaveLab,
  leaveMarket,
  pickRewardRelic,
  reduceBattle,
  resolveBattleOutcome,
  resolveEventChoice,
  skipReward,
  startCurrentBattle,
  type BattleState,
  type RunState,
} from '../../engine';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { formatCard, getHeroClassPresentation, getRelicPresentation } from '../../themes/formatCard';
import { battlePreview } from '../../renderer/BattlePreview';
import { applyViewEvent } from '../../renderer/ViewState';
import { ACTIVE_RUN_KEY, clearActiveRun, loadActiveRunAndSession, saveActiveRunAndSession } from '../sessionStore';
import { applySaveImport, buildSaveArchive, encodeSaveCodeSync, parseSaveImport } from '../saveTransfer';
import { MarketView } from '../MarketView';
import { LabView } from '../LabView';
import { CardInspectModal } from '../CardInspectModal';
import { GuideContent } from '../GuideModal';
import { RewardOverlay } from '../RewardOverlay';

function memStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => { data.clear(); },
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size; },
  } as unknown as Storage & { data: Map<string, string> };
}

function walkToNodeType(seed: number, targetType: 'market' | 'lab'): RunState {
  let run = createNewRun(seed, { campaignId: 'campaign_genesis', debug: true });
  const target = run.map.nodes.find(n => n.type === targetType)!;
  const path = [target];
  while (path[0].layer > 1) {
    path.unshift(run.map.nodes.find(n => n.nextIds.includes(path[0].id))!);
  }
  for (const node of path) {
    run = chooseMapNode(run, node.id);
    if (node.id === target.id) return run;
    if (run.status === 'in_battle') {
      const started = startCurrentBattle(run);
      run = resolveBattleOutcome(started.run, 'player', { playerHp: run.playerHp, turns: 4, cardsPlayed: 4, encounteredCardIds: [] });
      if (run.status === 'reward') {
        if (run.rewardOffer && !run.rewardOffer.cardPicked) run = skipReward(run);
        if (run.status === 'reward' && run.rewardOffer && run.rewardOffer.relicIds.length > 0 && !run.rewardOffer.relicPicked) {
          run = pickRewardRelic(run, run.rewardOffer.relicIds[0]);
        }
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
    } else if (run.status === 'camp') {
      run = applyCampHeal(run);
    } else if (run.status === 'market') {
      run = leaveMarket(run);
    } else if (run.status === 'lab') {
      run = leaveLab(run);
    }
  }
  throw new Error(`Could not reach ${targetType} for seed ${seed}`);
}

describe('Wave 1 Market/Lab UI, atomic persistence & version-aware presentation', () => {
  it('persists run + battle atomically under ACTIVE_RUN_KEY without double-consuming timed effects on reload and roundtrips saveTransfer', async () => {
    const s = memStorage();
    // Walk legally through seed 23757: L1 win -> L2 event_entry_boundary (choice B -> 2-battle timed effect) -> L3 battle start
    let run = createNewRun(23757, { campaignId: 'campaign_genesis', debug: true });
    run = chooseMapNode(run, run.map.startNodeId);
    const b1 = startCurrentBattle(run);
    run = resolveBattleOutcome(b1.run, 'player', { playerHp: 28, turns: 4, cardsPlayed: 4, encounteredCardIds: [] });
    if (run.status === 'reward') {
      run = skipReward(run);
      if (run.rewardOffer && !run.rewardOffer.relicPicked) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]);
    }
    const l2Node = run.map.nodes.find(n => n.layer === 2 && n.type === 'event')!;
    run = chooseMapNode(run, l2Node.id);
    const ev = getEventDef(l2Node.eventId!, 2);
    const timedOptIdx = Math.max(0, ev.options.findIndex(o => o.effects.some(e => e.type === 'add_timed_effect')));
    const timedOpt = ev.options[timedOptIdx];
    const targetCardUid = timedOpt.effects.some(e => e.type === 'add_timed_effect' && e.requiresTargetCard) ? run.deck[0].uid : undefined;
    run = resolveEventChoice(run, timedOptIdx, targetCardUid);
    const initialRemaining = run.timedEffects![0].remainingBattles;
    expect(initialRemaining).toBeGreaterThanOrEqual(1);

    const l3BattleId = run.map.nodes.find(n => n.id === run.currentNodeId)!.nextIds.find(id => !!run.map.nodes.find(n => n.id === id)?.encounterId)
      ?? run.map.nodes.find(n => n.id === run.currentNodeId)!.nextIds[0];
    run = chooseMapNode(run, l3BattleId);
    const started = startCurrentBattle(run);
    expect(started.run.battleStartedNodeId).toBe(started.run.currentNodeId);
    const afterStartRemaining = started.run.timedEffects?.[0]?.remainingBattles ?? 0;
    expect(afterStartRemaining).toBe(initialRemaining - 1);

    expect(saveActiveRunAndSession(started.run, { screen: 'run', battleState: started.state, updatedAt: 1000 }, s)).toBe(true);
    expect(s.data.has(ACTIVE_RUN_KEY)).toBe(true);

    // P0-02 Repro A & B: injecting corrupt battleState (missing coreRelic) OR omitting battleState MUST fail save and preserve last valid record!
    const corruptBattle = structuredClone(started.state);
    delete corruptBattle.coreRelic;
    expect(saveActiveRunAndSession(started.run, { screen: 'run', battleState: corruptBattle, updatedAt: 2000 }, s)).toBe(false);
    expect(saveActiveRunAndSession(started.run, { screen: 'run', updatedAt: 2000 }, s)).toBe(false);

    // Reloading reads the intact atomic pair without double-consuming timed effects!
    const loaded = loadActiveRunAndSession(s);
    expect(loaded.run?.timedEffects?.[0]?.remainingBattles ?? 0).toBe(afterStartRemaining);
    expect(loaded.session?.battleState?.encounterId).toBe(started.state.encounterId);
    // Calling startCurrentBattle again on an already-started run MUST throw instead of silently constructing a broken battle missing consumed effects!
    expect(() => startCurrentBattle(started.run)).toThrow();

    // P0-02 Round 2 repro: stripping battleStartedNodeId from a started v2 run (or importing R1 5b139d6 format with corrupt battleState) MUST fail validation / drop run cleanly!
    const strippedRun = structuredClone(started.run);
    delete strippedRun.battleStartedNodeId;
    // remainingBattles is already 1 while pre-start expects 2 -> isRunState rejects immediately!
    const strippedStorage = memStorage();
    expect(saveActiveRunAndSession(strippedRun, { screen: 'run', battleState: started.state, updatedAt: 3000 }, strippedStorage)).toBe(false);
    const strippedArchive = structuredClone(buildSaveArchive(s));
    delete strippedArchive.payload.run!.battleStartedNodeId;
    delete (strippedArchive.payload.session!.battleState as Partial<BattleState>).coreRelic;
    const strippedParsed = await parseSaveImport(JSON.stringify(strippedArchive.payload));
    expect(strippedParsed.ok).toBe(true);
    if (strippedParsed.ok) {
      expect(strippedParsed.preview.payload.run).toBeNull();
    }

    // saveTransfer round-trips valid v2 atomic pair cleanly
    const archive = buildSaveArchive(s);
    const code = encodeSaveCodeSync(archive);
    expect(code.length).toBeGreaterThan(20);
    const parsed = await parseSaveImport(code);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.message);
    const s2 = memStorage();
    const res = applySaveImport(parsed.preview, 'replace', s2);
    expect(res.ok).toBe(true);
    const restored = loadActiveRunAndSession(s2);
    expect(restored.run).toEqual(started.run);
    expect(restored.session?.battleState).toEqual(started.state);

    // saveTransfer with corrupted battle snapshot on a started run drops the corrupt run instead of stripping battleState & double-consuming
    const tamperedArchive = structuredClone(archive);
    delete (tamperedArchive.payload.session!.battleState as Partial<BattleState>).coreRelic;
    const tamperedParsed = await parseSaveImport(JSON.stringify(tamperedArchive.payload));
    expect(tamperedParsed.ok).toBe(true);
    if (tamperedParsed.ok) {
      expect(tamperedParsed.preview.payload.run).toBeNull();
      expect(tamperedParsed.preview.warnings.some(w => w.includes('重复扣减'))).toBe(true);
    }

    expect(clearActiveRun(s)).toBe(true);
    expect(loadActiveRunAndSession(s).run).toBeNull();
  });

  it('renders MarketView and LabView cleanly with budget, shelves, and zero NaN/undefined text', () => {
    const noop = () => {};
    const market = walkToNodeType(17, 'market');
    market.budget = 14;
    const marketHtml = renderToStaticMarkup(createElement(MarketView, {
      run: market, theme, quality: 'high',
      onBuyCard: noop, onBuyRelic: noop, onBuyRemove: noop, onLeave: noop, onInspect: noop,
    }));
    expect(marketHtml).toContain('资源市场');
    expect(marketHtml).toContain('预算 14');
    expect(marketHtml).toContain('精选卡牌');
    expect(marketHtml).not.toMatch(/NaN|undefined/);

    const lab = walkToNodeType(23, 'lab');
    lab.budget = 10;
    const labHtml = renderToStaticMarkup(createElement(LabView, {
      run: lab, theme, quality: 'high',
      onDuplicate: noop, onRemove: noop, onKeyword: noop, onExtremeOptimize: noop, onLeave: noop,
    }));
    expect(labHtml).toContain('架构实验室');
    expect(labHtml).toContain('预算 10');
    expect(labHtml).toContain('极限优化');
    expect(labHtml).not.toMatch(/NaN|undefined/);
  });

  it('switches card, relic, and hero power descriptions cleanly between legacy (v0/v1) and Wave 1 (v2)', () => {
    // Card v2BaseCopy vs v0/v1 copy
    expect(formatCard(theme, 'unit_onplay_heal_4_3_4', false, 1).rulesText).toContain('恢复 5 点');
    expect(formatCard(theme, 'unit_onplay_heal_4_3_4', false, 2).rulesText).toContain('恢复 3 点');
    expect(formatCard(theme, 'unit_fortress_bastion_5_3_7', false, 1).rulesText).toContain('获得 4 点护甲');
    expect(formatCard(theme, 'unit_fortress_bastion_5_3_7', false, 2).rulesText).toContain('获得 3 点护甲');
    expect(formatCard(theme, 'unit_fortress_bastion_5_3_7', true, 2).rulesText).toContain('获得 4 点护甲');

    // Relic v2RulesText vs legacy rulesText
    expect(getRelicPresentation(theme, 'relic_class_concurrency', 1)?.rulesText).not.toContain('第 2、3 张');
    expect(getRelicPresentation(theme, 'relic_class_concurrency', 2)?.rulesText).toContain('第 2、3 张');
    expect(getRelicPresentation(theme, 'relic_shield_prism_array', 1)?.rulesText).toContain('恢复 2 点');
    expect(getRelicPresentation(theme, 'relic_shield_prism_array', 2)?.rulesText).toContain('恢复 1 点');

    // Hero class v2HeroPowerDesc vs legacy heroPowerDesc in CardInspectModal
    const noop = () => {};
    const v1Html = renderToStaticMarkup(createElement(CardInspectModal, {
      theme, classId: 'resilience', rulesVersion: 1,
      target: { kind: 'hero', side: 'player' }, encounterId: 'enc_1_script', progress: {}, onMark: noop, onClose: noop,
    }));
    const v2Html = renderToStaticMarkup(createElement(CardInspectModal, {
      theme, classId: 'resilience', rulesVersion: CURRENT_RULES_VERSION,
      target: { kind: 'hero', side: 'player' }, encounterId: 'enc_1_script', progress: {}, onMark: noop, onClose: noop,
    }));
    expect(v1Html).toContain(getHeroClassPresentation(theme, 'resilience', 1).heroPowerDesc);
    expect(v2Html).toContain(getHeroClassPresentation(theme, 'resilience', CURRENT_RULES_VERSION).heroPowerDesc);
    expect(v1Html).not.toEqual(v2Html);

    // P1-06: GuideContent campaign tab & RewardOverlay quips respect rulesVersion AND ascensionLevel
    const guideV1 = renderToStaticMarkup(createElement(GuideContent, { theme, initialTab: 'campaign', rulesVersion: 1 }));
    const guideV1L2 = renderToStaticMarkup(createElement(GuideContent, { theme, initialTab: 'campaign', rulesVersion: 1, ascensionLevel: 2 }));
    const guideV2 = renderToStaticMarkup(createElement(GuideContent, { theme, initialTab: 'campaign', rulesVersion: 2 }));
    expect(guideV1).toContain('答对额外回血并送 1 次免费重随');
    expect(guideV1).toContain('压测 L2 起降至 4 点');
    expect(guideV1L2).toContain('压测 L2 下胜利恢复 4 点可用性');
    expect(guideV2).toContain('答对额外获得 +1 预算');
    expect(guideV2).toContain('战后不再自动回血');
    expect(guideV2).toContain('保证提供核心');
    expect(guideV2).not.toContain('必得核心');
    expect(guideV2).not.toContain('答对额外回血并送 1 次免费重随');

    const v1Run = createNewRun(31, { rulesVersion: 1, debug: true });
    const v1Enter = chooseMapNode(v1Run, v1Run.map.startNodeId);
    const v1Reward = resolveBattleOutcome(startCurrentBattle(v1Enter).run, 'player', { playerHp: 22, turns: 4, cardsPlayed: 4, encounteredCardIds: [] });
    const rewardV1Html = renderToStaticMarkup(createElement(RewardOverlay, {
      run: v1Reward, theme, progress: {}, onPack: noop, onRelic: noop, onSkip: noop, onInspect: noop, onMark: noop, onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop,
    }));
    expect(rewardV1Html).toContain('答对恢复 3 点可用性');
    expect(rewardV1Html).not.toContain('预算 +');
  });

  it('P1-04 & P2-01: summarizes CAS + OCC Amplifier total buff accurately in BattlePreview and sums overdraft locked energy without double-counting', () => {
    for (const upgraded of [false, true]) {
      for (const withOcc of [false, true]) {
        for (const preBuff of [false, true]) {
          const { state: s } = createBattle(ENCOUNTERS[0], {
            rulesVersion: 2,
            playerClassId: 'resilience',
            relicIds: withOcc ? ['relic_class_resilience', 'relic_occ_amplifier'] : ['relic_class_resilience'],
          });
          s.mulliganDone = true;
          s.player.energy = 10;
          s.player.maxEnergy = 10;
          s.load!.value = 2;
          const ally = {
            uid: `entity_${s.nextUid++}`, defId: 'unit_taunt_1_3', owner: 'player' as const,
            baseAttack: 1, baseHealth: 3, attack: 1, health: 3, maxHealth: 3,
            keywords: ['taunt' as const], hasShield: false, hasTaunt: true, hasRush: false,
            summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
          };
          s.player.board = [ally];
          let cur = s;
          if (preBuff) {
            const buffUid = `entity_${cur.nextUid++}`;
            cur.player.hand.push({ uid: buffUid, defId: 'spell_buff_2' });
            cur = reduceBattle(cur, { type: 'PLAY_CARD', cardUid: buffUid, target: { kind: 'unit', uid: ally.uid } }).state;
          }
          const casUid = `entity_${cur.nextUid++}`;
          cur.player.hand.push({ uid: casUid, defId: 'spell_cas_buff_1', upgraded });
          const action = { type: 'PLAY_CARD' as const, cardUid: casUid, target: { kind: 'unit' as const, uid: ally.uid } };
          const atkBefore = cur.player.board[0].attack;
          const preview = battlePreview(cur, action);
          const actual = reduceBattle(cur, action).state;
          const actualGain = actual.player.board[0].attack - atkBefore;
          expect(preview.text).toContain(preBuff ? '校验失败' : '校验成功');
          if (withOcc && preBuff) {
            expect(preview.text).toContain('插件追加 +1 攻');
            expect(preview.text).toContain(`合计 +${actualGain} 攻`);
          } else {
            expect(preview.text).not.toContain('插件追加');
          }
        }
      }
    }

    // P2-01: getLockedEnergyThisTurn + applyViewEvent TURN_START consistency
    const { state: b } = createBattle(ENCOUNTERS[0], { rulesVersion: 2, relicIds: ['relic_overload_scheduler'] });
    b.player.lockedEnergyThisTurn = 1;
    b.coreRelic!.overdraftLockedThisTurn = 2;
    expect(getLockedEnergyThisTurn(b, 'player')).toBe(3);
    const viewClone = structuredClone(b);
    applyViewEvent(viewClone, { type: 'TURN_START', side: 'player', turn: 3, maxEnergy: 5, energy: 2, lockedEnergy: 3 });
    expect(getLockedEnergyThisTurn(viewClone, 'player')).toBe(3);
  });
});
