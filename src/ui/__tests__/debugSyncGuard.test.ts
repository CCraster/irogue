import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_KEYWORDS,
  CAMPAIGNS,
  CARDS_BY_ID,
  ENCOUNTERS,
  HERO_CLASS_IDS,
  isBattleState,
  isRunState,
} from '../../engine';
import { DEBUG_FX_KINDS } from '../../renderer/BoardApp';
import { HERO_FRENZY_QUIPS, HERO_TEASE_QUIPS, MICRO_FRENZY_QUIPS, MICRO_TEASE_QUIPS, SITUATIONAL_QUIPS } from '../../renderer/HeroQuips';
import { SYSTEM_PROMPTS } from '../../renderer/Interaction';
import { voiceLine, voiceLineByText } from '../../renderer/VoicePlayer';
import voiceManifest from '../../renderer/voice-manifest.json';
import { KNIGHT_QUIPS } from '../HomeView';
import { VISUAL_THEMES } from '../../themeTokens';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import {
  DEBUG_BATTLE_PRESETS,
  DEBUG_FX_LABELS,
  DEBUG_VISUAL_STATE_TAGS,
  DEBUG_VISUAL_THEME_IDS,
  createDebugCampaign,
  createDebugEncounter,
  getDebugBossAndEliteEncounters,
  getDebugVoices,
} from '../debugPresets';

it('语音清单中的每一条，都能在调试面板试听且与原气泡台词一致', () => {
  const expected = new Map<string, string | undefined>();
  function pool(id: string, prefix: string, lines: readonly string[], start = 1) {
    lines.forEach((text, i) => expected.set(id + '/' + prefix + (i + start), text));
  }
  function reactions(id: string, side: 'player' | 'enemy') {
    pool(id, 'tease_', HERO_TEASE_QUIPS[side]);
    pool(id, 'frenzy_', HERO_FRENZY_QUIPS[side]);
    for (const [tag, quips] of Object.entries(SITUATIONAL_QUIPS)) pool(id, 'sit_' + tag + '_', quips[side]);
  }
  pool('knight', '', KNIGHT_QUIPS);
  pool('knight', 'tease_', MICRO_TEASE_QUIPS);
  pool('knight', 'frenzy_', MICRO_FRENZY_QUIPS);
  for (const id of HERO_CLASS_IDS) {
    const hero = theme.heroClasses[id];
    expected.set(id + '/select', hero.tagline);
    expected.set(id + '/skill', hero.tapQuips?.[0]);
    pool(id, 'tap_', hero.tapQuips!.slice(1), 2);
    reactions(id, 'player');
  }
  for (const { id, hasPhaseTwo } of ENCOUNTERS) {
    const presentation = theme.encounters[id];
    expected.set(id + '/intro', presentation.introQuote);
    expected.set(id + '/skill', presentation.skillQuote);
    expected.set(id + '/heavyHit', presentation.heavyHitQuote);
    expected.set(id + '/lowHp', presentation.lowHpQuote);
    if (hasPhaseTwo) expected.set(id + '/phase2', presentation.phaseTwoQuote);
    pool(id, 'quip_', presentation.idleQuips!);
    reactions(id, 'enemy');
  }
  for (const [cue, text] of Object.entries(SYSTEM_PROMPTS)) expected.set('system/' + cue, text);
  const add = (id: string, cue: string) => {
    const text = voiceLine(id, cue)?.text;
    expect(text, id + '/' + cue).toBeTruthy();
    expected.set(id + '/' + cue, text);
  };
  for (const def of Object.values(CARDS_BY_ID)) {
    if (def.isToken) continue;
    if (def.archetype === 'enemy' ? theme.cards[def.id]?.rarity === 'epic' : def.type === 'unit') add('card', def.id);
    if (voiceLine('card_atk', def.id)) { expect(def.type).toBe('unit'); add('card_atk', def.id); }
  }
  for (const id of HERO_CLASS_IDS) for (const cue of [
    'leg_cryo_shatter','leg_big_burst','leg_tcc_combo','leg_reconcile_audit',
    'tac_combo','tac_spell','tac_defense','tac_kill','tac_rally','tac_end_turn',
    'emote_steady','emote_nice','emote_power','emote_bring_it','banter_reply','victory_boss',
  ]) add(id, cue);
  for (const cue of ['camp_upgrade_1','camp_upgrade_2','camp_upgrade_3','camp_heal_1']) add('knight', cue);
  for (const n of [1,2]) add('system', 'legendary_drop_' + n);
  const roles = getDebugVoices(theme);
  expect(roles.find(role => role.id === 'card')?.lines).toHaveLength(46);
  expect(roles.find(role => role.id === 'card_atk')?.lines).toHaveLength(12);
  expect(roles.find(role => role.id === 'system')?.label).toBe('机房中枢系统');
  expect(Object.keys(voiceManifest)).toHaveLength(expected.size);
  expect(roles.flatMap(role => role.lines)).toHaveLength(Object.keys(voiceManifest).length);
  for (const { id, lines } of roles) {
    for (const { cue, text } of lines) {
      expect(text, id + '/' + cue).toBe(expected.get(id + '/' + cue));
      expect(voiceLineByText(id, text)).toBe(voiceLine(id, cue));
    }
  }
});

const hooks = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0 }));
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useState: <T,>(initial: T | (() => T)) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [hooks.slots[i], (next: T | ((old: T) => T)) => {
      hooks.slots[i] = typeof next === 'function' ? (next as (old: T) => T)(hooks.slots[i] as T) : next;
    }];
  },
  useRef: <T,>(initial: T) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = { current: initial };
    return hooks.slots[i];
  },
  useEffect: () => {},
  useCallback: <T,>(fn: T) => fn,
}));

import DebugPanel from '../DebugPanel';

function render<T>(component: () => T): T { hooks.cursor = 0; return component(); }
function elements(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(tree).flatMap(child => (isValidElement<Record<string, unknown>>(child)
    ? [child, ...elements(child.props.children as ReactNode)]
    : []));
}

beforeEach(() => {
  hooks.slots = []; hooks.cursor = 0;
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Debug 实验室与游戏内容同步守卫', () => {
  it('所有动效类型、视觉主题、流派与战役 Boss/精英均自动派生且可无报错直达', () => {
    for (const kind of DEBUG_FX_KINDS) {
      expect(DEBUG_FX_LABELS[kind]?.trim().length, `缺少动效中文名: ${kind}`).toBeGreaterThan(0);
    }
    expect(new Set(DEBUG_VISUAL_THEME_IDS)).toEqual(new Set(Object.keys(VISUAL_THEMES)));
    expect(HERO_CLASS_IDS.length).toBeGreaterThanOrEqual(3);

    const { bosses, elites } = getDebugBossAndEliteEncounters();
    const reachableIds = new Set([...bosses, ...elites].map(e => e.id));
    for (const campaign of CAMPAIGNS) {
      expect(reachableIds.has(campaign.encounterByLayer.l10Boss), `战役终局 Boss 缺失: ${campaign.id}`).toBe(true);
      expect(reachableIds.has(campaign.encounterByLayer.l4Elite), `战役 L4 精英缺失: ${campaign.id}`).toBe(true);
      expect(reachableIds.has(campaign.encounterByLayer.l7Elite), `战役 L7 精英缺失: ${campaign.id}`).toBe(true);
      const run = createDebugCampaign(campaign.id, false, { classId: HERO_CLASS_IDS[0], ascensionLevel: 1 }).run!;
      expect(isRunState(run)).toBe(true);
    }

    for (const enc of ENCOUNTERS) {
      if (enc.isElite || enc.hasPhaseTwo || enc.stage >= 8) {
        const state = createDebugEncounter(enc.id, { classId: 'resilience', ascensionLevel: 2 });
        expect(isRunState(state.run!)).toBe(true);
        expect(isBattleState(state.battle!)).toBe(true);
        expect(state.battle!.encounterId).toBe(enc.id);
        expect(state.run!.map.nodes.find(n => n.id === state.run!.currentNodeId)?.encounterId).toBe(enc.id);
      }
    }
  });

  it('战场状态预设覆盖引擎全部关键词与核心视觉战斗态，且每套预设均满足真实引擎契约', () => {
    const coveredKeywords = new Set<string>();
    const coveredStates = new Set<string>();
    const runtimeKeywords = new Set<string>();

    for (const preset of DEBUG_BATTLE_PRESETS) {
      for (const kw of preset.coveredKeywords) coveredKeywords.add(kw);
      for (const tag of preset.coveredStates) coveredStates.add(tag);
      const built = preset.build({ classId: 'concurrency', ascensionLevel: 0 });
      expect(isRunState(built.run!), `${preset.id} run 契约失败`).toBe(true);
      expect(isBattleState(built.battle!), `${preset.id} battle 契约失败`).toBe(true);
      const battle = built.battle!;
      for (const card of battle.player.hand) {
        for (const kw of CARDS_BY_ID[card.defId].keywords) runtimeKeywords.add(kw);
      }
      for (const unit of [...battle.player.board, ...battle.enemy.board]) {
        for (const kw of unit.keywords) runtimeKeywords.add(kw);
        if (unit.hasTaunt) runtimeKeywords.add('taunt');
        if (unit.hasShield) runtimeKeywords.add('shield');
        if (unit.hasRush) runtimeKeywords.add('rush');
        if (unit.frozenTurns > 0) runtimeKeywords.add('freeze');
      }
    }

    for (const kw of ALL_KEYWORDS) {
      expect(coveredKeywords.has(kw), `DEBUG_BATTLE_PRESETS 未声明覆盖关键词: ${kw}`).toBe(true);
      expect(runtimeKeywords.has(kw), `DEBUG_BATTLE_PRESETS 运行时手牌/场面未实际构造关键词: ${kw}`).toBe(true);
    }
    for (const tag of DEBUG_VISUAL_STATE_TAGS) {
      expect(coveredStates.has(tag), `DEBUG_BATTLE_PRESETS 缺少视觉战斗态覆盖: ${tag}`).toBe(true);
    }
  });

  it('DebugPanel 场景页渲染全部派生入口（流派、主题、状态预设、全量 Boss 与精英）', () => {
    const noop = vi.fn();
    const view = () => DebugPanel({
      theme,
      visualTheme: 'titanium-bronze',
      onVisualTheme: noop,
      onGuide: noop,
      board: () => null,
      battle: () => null,
      onBoot: noop,
      onScene: noop,
      onBattle: noop,
      onPreview: noop,
      onDisableDebug: noop,
    });
    let tree = render(view);
    const fab = elements(tree).find(el => String(el.props.className).includes('debug-fab'))!;
    (fab.props.onClick as () => void)();
    tree = render(view);
    const sceneTab = elements(tree).find(el => el.type === 'button' && el.props.children === '场景与遥测')!;
    (sceneTab.props.onClick as () => void)();
    tree = render(view);

    const buttonLabels = elements(tree)
      .filter(el => el.type === 'button')
      .map(el => (Array.isArray(el.props.children) ? el.props.children.join('') : String(el.props.children ?? '')));

    for (const preset of DEBUG_BATTLE_PRESETS) expect(buttonLabels).toContain(preset.label);
    for (const id of HERO_CLASS_IDS) expect(buttonLabels).toContain(theme.heroClasses[id].name);
    for (const id of DEBUG_VISUAL_THEME_IDS) expect(buttonLabels).toContain(VISUAL_THEMES[id].name);
    const { bosses } = getDebugBossAndEliteEncounters();
    for (const boss of bosses) {
      expect(buttonLabels.some(text => text.includes(theme.encounters[boss.id]?.name ?? boss.id))).toBe(true);
    }
  });
});
