import { describe, expect, it } from 'vitest';
import { battleKnowledge, eventKnowledge, knowledgeFor, summary } from '../state';
import { createNewRun, chooseMapNode, startCurrentBattle, resolveBattleOutcome, skipReward, pickRewardCardPack, pickRewardRelic, applyCampHeal, applyCampUpgrade, resolveEventChoice, isRunState, saveRun, loadRun } from '../../engine';
import { getThemePack } from '../../themes/registry';
import { SETTINGS_KEY, DEFAULT_SETTINGS, loadSettings, saveSettings, parseSettings } from '../settingsStore';
const theme = getThemePack();
function memoryStorage() { const data = new Map<string, string>(); return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } }; }
describe('V2 UI 状态集成', () => {
  it('十层路径经过战斗、事件、营地、精英与终局，存档保持合法', () => {
    let run = createNewRun(30);
    const storage = memoryStorage();
    for (let layer = 1; layer <= 10; layer++) {
      const ids = run.currentNodeId ? run.map.nodes.find(n => n.id === run.currentNodeId)!.nextIds : [run.map.startNodeId];
      const preferred = run.map.nodes.find(n => ids.includes(n.id) && (layer === 2 ? n.type === 'event' : layer === 4 ? n.type === 'elite' : n.type === 'camp'));
      run = chooseMapNode(run, preferred?.id ?? ids[0]);
      if (run.status === 'in_battle') {
        const state = startCurrentBattle(run).state;
        expect(battleKnowledge(theme, run, state)).toContain(theme.hero.knowledgeId);
        expect(knowledgeFor({ kind: 'hero', side: 'enemy' }, theme, state.encounterId)).toBe(theme.encounters[state.encounterId].postBattleInsight.knowledgeId);
        run = resolveBattleOutcome(run, 'player', { playerHp: 20, cardsPlayed: layer, turns: 3, encounteredCardIds: [] });
        if (run.status === 'reward') {
          const relic = run.rewardOffer!.relicIds[0];
          run = layer === 1 ? pickRewardCardPack(run, 0) : skipReward(run);
          if (relic) run = pickRewardRelic(run, relic);
          expect(run.status).toBe('map');
        }
      } else if (run.status === 'event') run = resolveEventChoice(run, 0);
      else if (run.status === 'camp') run = layer === 7 ? applyCampUpgrade(run, run.deck.find(c => !c.upgraded)!.uid) : applyCampHeal(run);
      expect(isRunState(run)).toBe(true);
      expect(saveRun(run, storage)).toBe(true); expect(loadRun(storage)).toEqual(run);
    }
    expect(run.status).toBe('victory'); expect(run.visitedNodeIds).toHaveLength(10);
    expect(run.deck.some(c => c.upgraded)).toBe(true);
  });
  it('败局与知识发现保留准确范围', () => {
    let run = createNewRun(9); run = chooseMapNode(run, run.map.startNodeId);
    run = resolveBattleOutcome(run, 'enemy', { playerHp: 0, cardsPlayed: 2, turns: 3, encounteredCardIds: [] });
    expect(run.status).toBe('defeat'); expect(isRunState(run)).toBe(true);
    const id = run.deck[0].defId;
    expect(eventKnowledge(theme, [{ type: 'CARD_DRAWN', side: 'enemy', cardUid: 'x', defId: id }])).toEqual([]);
    expect(eventKnowledge(theme, [{ type: 'CARD_PLAYED', side: 'enemy', cardUid: 'x', defId: id, costPaid: 1 }])).toContain(theme.cards[id].knowledgeId);
    expect(summary(theme, { [theme.cards[id].knowledgeId]: 'mastered' }).mastered).toBe(1);
    expect(summary(theme, {}).total).toBe(146);
  });
  it('跳过卡包仍要求领取首关插件，营地恢复上限与升级状态正确', () => {
    let run = createNewRun(12); run = chooseMapNode(run, run.map.startNodeId);
    run = resolveBattleOutcome(run, 'player', { playerHp: 30, cardsPlayed: 1, turns: 1, encounteredCardIds: [] });
    const count = run.deck.length; run = skipReward(run);
    expect(run.status).toBe('reward'); expect(run.deck.length).toBe(count);
    run = pickRewardRelic(run, run.rewardOffer!.relicIds[0]); expect(run.status).toBe('map');
    const camp = { ...run, status: 'camp' as const, playerHp: 27 };
    expect(applyCampHeal(camp).playerHp).toBe(30);
    const upgraded = applyCampUpgrade(camp, camp.deck[0].uid);
    expect(upgraded.deck[0].upgraded).toBe(true); expect(camp.deck[0].upgraded).toBeUndefined();
  });
});
describe('V2 设置持久化边界', () => {
  it('默认值、往返与坏 JSON 回退', () => {
    const storage = memoryStorage(); expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
    const next = { ...DEFAULT_SETTINGS, sfxEnabled: false, quality: 'eco' as const, speedMultiplier: 1.5 as const };
    expect(saveSettings(next, storage)).toBe(true); expect(loadSettings(storage)).toEqual(next);
    storage.setItem(SETTINGS_KEY, '{broken'); expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  });
  it('外部数据拒绝错误类型，限制音量范围，存储故障可恢复', () => {
    expect(parseSettings({ sfxEnabled: 'false', sfxVolume: -5, bgmVolume: 8, speedMultiplier: 9, quality: 'ultra' })).toEqual({ ...DEFAULT_SETTINGS, sfxVolume: 0, bgmVolume: 1 });
    expect(parseSettings({ sfxVolume: NaN, bgmVolume: Infinity })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings([])).toEqual(DEFAULT_SETTINGS);
    const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    expect(loadSettings(blocked)).toEqual(DEFAULT_SETTINGS); expect(saveSettings({ ...DEFAULT_SETTINGS }, blocked)).toBe(false);
  });
});
