import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNewRun, chooseMapNode, resolveBattleOutcome, skipReward, pickRewardRelic, resolveEventChoice, applyCampHeal, RUN_STORAGE_KEY, loadRun, saveRun, clearRun } from '../../engine';
import { loadSettings, SETTINGS_KEY, saveSettings } from '../settingsStore';
import { ASCENSION_KEY, loadAscension, saveAscension } from '../ascensionStore';
import { loadMuted, MUTED_KEY, saveMuted } from '../mutedStore';
import { loadLearningProgress, LEARNING_STORAGE_KEY, saveLearningProgress } from '../../themes/learningStore';
import { loadThemeId, THEME_STORAGE_KEY, saveThemeId } from '../../themes/registry';
import { campaignUnlocked, loadCampaignProgress, recordCampaignClear, CAMPAIGN_PROGRESS_KEY } from '../campaignStore';
const memory = () => {
  const values = new Map<string, string>(), writes: string[] = [];
  return { values, writes, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { writes.push(key); values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
};
afterEach(() => vi.unstubAllGlobals());
describe('storage namespace migration', () => {
  it('migrates all six old keys and routes subsequent saves to the new namespace', () => {
    const s = memory(); vi.stubGlobal('localStorage', s);
    s.values.set('deck-rogue.settings.v2', '{"sfxEnabled":false,"quality":"eco"}');
    s.values.set('deck-rogue.learning.v1', '{"rpc":"mastered"}');
    s.values.set('deck-rogue.theme.v1', '"backend-cyber"');
    s.values.set('deck-rogue.ascension.v1', '4');
    s.values.set('deck-rogue.muted', 'true');
    const run = createNewRun(9); s.values.set('deck-rogue.run.v2', JSON.stringify(run));
    expect(loadSettings(s)).toMatchObject({ sfxEnabled: false, quality: 'eco' });
    expect(loadLearningProgress(s)).toEqual({ rpc: 'mastered' }); expect(loadThemeId(s)).toBe('backend-cyber');
    expect(loadAscension(s)).toBe(4); expect(loadMuted(s)).toBe(true); expect(loadRun(s)).toEqual(run);
    const keys = [RUN_STORAGE_KEY, SETTINGS_KEY, LEARNING_STORAGE_KEY, THEME_STORAGE_KEY, ASCENSION_KEY, MUTED_KEY];
    expect(s.writes.sort()).toEqual(keys.sort());
    saveRun(run, s); saveSettings(loadSettings(s), s); saveLearningProgress({ rpc: 'review' }, s); saveThemeId('backend-cyber', s); saveAscension(5); saveMuted(false, s);
    expect(s.writes.every(k => k.startsWith('irogue.'))).toBe(true);
    expect(clearRun(s)).toBe(true); expect(loadRun(s)).toBeNull();
  });
  it('preserves authoritative new values, rejects corrupt data and returns valid legacy values on quota errors', () => {
    const s = memory(); s.values.set('deck-rogue.muted', 'true'); s.values.set(MUTED_KEY, 'false'); expect(loadMuted(s)).toBe(false);
    s.values.set('deck-rogue.learning.v1', '{"rpc":true}'); expect(loadLearningProgress(s)).toEqual({}); expect(s.values.has(LEARNING_STORAGE_KEY)).toBe(false);
    s.values.set('deck-rogue.ascension.v1', '99'); expect(loadAscension(s)).toBe(0);
    s.values.delete(MUTED_KEY);
    const denied = { getItem: s.getItem, setItem() { throw new Error('quota'); } };
    expect(loadMuted(denied)).toBe(true); expect(saveMuted(false, denied)).toBe(false);
  });
  it('records each chapter once per run, tracks best turns and pressure, and unlocks the mixed mode after three clears', () => {
    const s = memory(); expect(campaignUnlocked('campaign_abyss', loadCampaignProgress(s))).toBe(false);
    for (const [index, campaignId] of (['campaign_genesis', 'campaign_surge', 'campaign_incident'] as const).entries()) {
      let run = createNewRun(index, { campaignId, ascensionLevel: index });
      while (run.status !== 'victory') {
        const ids = run.currentNodeId ? run.map.nodes.find(n => n.id === run.currentNodeId)!.nextIds : [run.map.startNodeId];
        run = chooseMapNode(run, ids[0]);
        if (run.status === 'in_battle') { run = resolveBattleOutcome(run, 'player', { playerHp: 20, turns: 5, cardsPlayed: 2, encounteredCardIds: [] }); if (run.status === 'reward') { run = skipReward(run); if (run.rewardOffer) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]); } }
        else if (run.status === 'event') run = resolveEventChoice(run, 0);
        else if (run.status === 'camp') run = applyCampHeal(run);
      }
      const legacy = structuredClone(run); delete legacy.totalBattleTurns;
      const legacyStorage = memory(); expect(recordCampaignClear(legacy, legacyStorage)).toBe(true);
      expect(loadCampaignProgress(legacyStorage)[campaignId]?.fastestTurns).toBeUndefined();
      expect(recordCampaignClear(run, s)).toBe(true); expect(recordCampaignClear(run, s)).toBe(true);
      expect(loadCampaignProgress(s)[campaignId]).toMatchObject({ clears: 1, fastestTurns: run.totalBattleTurns, highestAscension: index });
    }
    expect(campaignUnlocked('campaign_abyss', loadCampaignProgress(s))).toBe(true);
    s.values.set(CAMPAIGN_PROGRESS_KEY, '{"campaign_genesis":{"clears":-1}}'); expect(loadCampaignProgress(s)).toEqual({});
  });
});
