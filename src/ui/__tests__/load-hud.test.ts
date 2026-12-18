import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chooseMapNode,
  createNewRun,
  getEffectiveCardDef,
  getUpgradeSummary,
  startCurrentBattle,
  type BattleState,
} from '../../engine';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { formatCard } from '../../themes/formatCard';
import { BattleHUD } from '../BattleHUD';
import { GuideContent } from '../GuideModal';
import { ManaCurveBar } from '../ManaCurveBar';
import { DEBUG_BATTLE_PRESETS } from '../debugPresets';
import { isBattleState } from '../../engine/snapshot';
import { saveRun } from '../../engine';
import { matchingBattle, saveSession } from '../sessionStore';
import { buildSaveArchive, parseSaveImport, type SaveTransferPort } from '../saveTransfer';
import type { LoadPreviewInfo } from '../../renderer/BattlePreview';

const noop = () => {};
afterEach(() => vi.unstubAllGlobals());

function renderHud(state: BattleState, run: ReturnType<typeof createNewRun>, extra: { hint?: boolean; loadPreview?: LoadPreviewInfo | null } = {}) {
  vi.stubGlobal('document', { fullscreenEnabled: false, fullscreenElement: null, documentElement: {} });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  return renderToStaticMarkup(createElement(BattleHUD, {
    theme,
    run,
    state,
    busy: false,
    review: 0,
    hint: extra.hint ?? false,
    loadPreview: extra.loadPreview ?? null,
    onHint: noop,
    onGuide: noop,
    onHome: noop,
    onCodex: noop,
    onInspect: noop,
    onSkip: noop,
    onDeck: noop,
    onDiscard: noop,
    onHistory: noop,
    onSettings: noop,
    onFullscreen: noop,
  }));
}

describe('Phase 1 System Load HUD, reworked card formatting, and Debug presets', () => {
  it('renders the Load capsule with threshold marks on rulesVersion 1 and hides it completely on legacy rulesVersion 0', () => {
    const v1Run = chooseMapNode(createNewRun(42), 'node_1_0');
    const v1Battle = startCurrentBattle(v1Run).state;
    const htmlV1 = renderHud(v1Battle, v1Run, { hint: true });
    expect(htmlV1).toContain('load-capsule');
    expect(htmlV1).toContain('负载 2/10');
    expect(htmlV1).toContain('mark-high');
    expect(htmlV1).toContain('mark-full');
    expect(htmlV1).toContain('出牌增加负载，6 点激活职业能力。满载结束回合会受伤，用技能降温。');

    const previewHtml = renderHud({ ...v1Battle, load: { ...v1Battle.load!, value: 8 } }, v1Run, {
      loadPreview: { kind: 'exact', before: 8, after: 10 },
    });
    expect(previewHtml).toContain('zone-full');
    expect(previewHtml).toContain('previewing');
    expect(previewHtml).toContain('preview-add');

    const rangeHtml = renderHud({ ...v1Battle, load: { ...v1Battle.load!, value: 6 } }, v1Run, {
      loadPreview: { kind: 'range', before: 6, minAfter: 6, maxAfter: 8, uncertain: true },
    });
    expect(rangeHtml).toContain('负载 6–8');
    expect(rangeHtml).toContain('zone-high');
    expect(rangeHtml).not.toContain('zone-full');

    // P1-03: unknown load preview must never flash false full-load warning.
    const unknownHtml = renderHud({ ...v1Battle, load: { ...v1Battle.load!, value: 8 } }, v1Run, {
      loadPreview: { kind: 'unknown', before: 8, uncertain: true },
    });
    expect(unknownHtml).toContain('负载 待结算');
    expect(unknownHtml).toContain('zone-high');
    expect(unknownHtml).not.toContain('zone-full');

    // P1-03: ready-FSM random play resolving to exact load 7 across all branches renders 8 -> 7 in high zone.
    const fsmExactHtml = renderHud({ ...v1Battle, load: { ...v1Battle.load!, value: 8 } }, v1Run, {
      loadPreview: { kind: 'exact', before: 8, after: 7 },
    });
    expect(fsmExactHtml).toContain('zone-high');
    expect(fsmExactHtml).toContain('preview-drop');
    expect(fsmExactHtml).not.toContain('zone-full');

    const v0Run = structuredClone(v1Run);
    delete v0Run.rulesVersion;
    const v0Battle = startCurrentBattle(v0Run).state;
    const htmlV0 = renderHud(v0Battle, v0Run, { hint: true });
    expect(htmlV0).not.toContain('load-capsule');
    expect(htmlV0).not.toContain('出牌增加负载');
  });

  it('threads rulesVersion through GuideContent, ManaCurveBar, and sessionStore matchingBattle', () => {
    const guideV1 = renderToStaticMarkup(createElement(GuideContent, { theme, rulesVersion: 1 }));
    expect(guideV1).toContain('系统负载与满载熔断');
    const guideV0 = renderToStaticMarkup(createElement(GuideContent, { theme, rulesVersion: 0 }));
    expect(guideV0).not.toContain('系统负载与满载熔断');

    const upgradedCasDeck = [{ uid: 'c1', defId: 'spell_cas_buff_1', upgraded: true }];
    expect(renderToStaticMarkup(createElement(ManaCurveBar, { cards: upgradedCasDeck, rulesVersion: 0 }))).toContain('均费 0.0');
    expect(renderToStaticMarkup(createElement(ManaCurveBar, { cards: upgradedCasDeck, rulesVersion: 1 }))).toContain('均费 1.0');

    const v1Run = chooseMapNode(createNewRun(202), 'node_1_0');
    const v1Battle = startCurrentBattle(v1Run).state;
    const v0Run = structuredClone(v1Run);
    delete v0Run.rulesVersion;
    const v0Battle = startCurrentBattle(v0Run).state;
    expect(matchingBattle(v1Battle, v1Run)).toBe(true);
    expect(matchingBattle(v0Battle, v0Run)).toBe(true);
    expect(matchingBattle(v0Battle, v1Run)).toBe(false);
    expect(matchingBattle(v1Battle, v0Run)).toBe(false);
  });

  it('formats all four reworked cards cleanly under rulesVersion 1 without exceeding card shortEffect width', () => {
    const ids = ['spell_idempotent_3', 'spell_tcc_combo_5', 'spell_cas_buff_1', 'unit_fsm_dispatcher_5_4_5'];
    for (const id of ids) {
      for (const upgraded of [false, true]) {
        const formatted = formatCard(theme, id, upgraded, 1);
        const def = getEffectiveCardDef(id, upgraded, 1);
        expect(def.id).toBe(id);
        expect(formatted.rulesText.length).toBeGreaterThan(10);
        expect(formatted.shortEffect.length).toBeLessThanOrEqual(26);
        expect(formatted.shortEffect).not.toMatch(/undefined|NaN/);
        if (upgraded) expect(formatted.upgradeSummary.length).toBeGreaterThan(0);
      }
      const summary = getUpgradeSummary(id, 1);
      expect(summary.before).not.toEqual(summary.after);
    }
  });

  it('builds valid battle snapshots for all new Phase 1 Debug presets', () => {
    const loadPresets = DEBUG_BATTLE_PRESETS.filter(p => p.id.startsWith('load_'));
    expect(loadPresets.length).toBe(2);
    for (const preset of loadPresets) {
      const built = preset.build({ classId: 'ops' });
      expect(built.battle).toBeDefined();
      expect(isBattleState(JSON.parse(JSON.stringify(built.battle)))).toBe(true);
    }
  });

  it('preserves rulesVersion 1 run+battle across saveTransfer and rejects mismatched battle rulesVersion', async () => {
    const map = new Map<string, string>();
    const storage: SaveTransferPort = {
      getItem: k => map.get(k) ?? null,
      setItem: (k, v) => { map.set(k, v); },
      removeItem: k => { map.delete(k); },
    };
    const run = chooseMapNode(createNewRun(99, { classId: 'ops', rulesVersion: 1 }), 'node_1_0');
    const battle = startCurrentBattle(run).state;
    saveRun(run, storage);
    saveSession({
      screen: 'run',
      battleState: battle,
      runSeed: run.seed,
      nodeId: run.currentNodeId,
      playerMaxHp: run.playerMaxHp,
      updatedAt: 1700000000000,
    }, storage);
    const archive = buildSaveArchive(storage, 1700000001000);
    const parsed = await parseSaveImport(JSON.stringify(archive));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.preview.payload.run?.rulesVersion).toBe(1);
      expect(parsed.preview.payload.session?.battleState?.rulesVersion).toBe(1);
      expect(parsed.preview.payload.session?.battleState?.load?.value).toBe(2);
    }

    // Mismatched battle rulesVersion (v0 battle attached to v1 run) should safely drop the battle snapshot while preserving the run.
    const mismatched = structuredClone(archive);
    if (mismatched.payload.session?.battleState) {
      mismatched.payload.session.battleState.rulesVersion = 0;
      delete mismatched.payload.session.battleState.load;
    }
    mismatched.checksum = '';
    const parsedMismatch = await parseSaveImport(JSON.stringify(mismatched));
    expect(parsedMismatch.ok).toBe(true);
    if (parsedMismatch.ok) {
      expect(parsedMismatch.preview.payload.run?.rulesVersion).toBe(1);
      expect(parsedMismatch.preview.payload.session?.battleState).toBeUndefined();
      expect(parsedMismatch.preview.warnings.length).toBeGreaterThan(0);
    }
  });
});
