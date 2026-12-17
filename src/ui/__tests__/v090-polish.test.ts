import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNewRun, chooseMapNode, startCurrentBattle, resolveBattleOutcome } from '../../engine';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { createDebugEncounter, createDebugScene } from '../debugPresets';
import { VsTransition, resolveVsTier, vsDurationMs } from '../VsTransition';
import { BossCutscene } from '../BossCutscene';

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
}));

import { RelicBar } from '../RelicBar';
import { BattleHUD } from '../BattleHUD';
import { StageProgressIcon, RelicIcon } from '../Icons';
import { MapView } from '../MapView';
import { RewardOverlay } from '../RewardOverlay';

const cssFiles = import.meta.glob<string>(['../../styles.css'], { eager: true, query: '?raw', import: 'default' });
const css = cssFiles['../../styles.css'];

function render<T>(component: () => T): T { hooks.cursor = 0; return component(); }
function elements(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(tree).flatMap(child => (isValidElement<Record<string, unknown>>(child)
    ? [child, ...elements(child.props.children as ReactNode)]
    : []));
}

beforeEach(() => { hooks.slots = []; hooks.cursor = 0; });
afterEach(() => { vi.restoreAllMocks(); });

describe('v0.9.0 顶栏插件收口、三层级破框演出、四 Boss 二阶段过场与非战斗界面升级', () => {
  it('顶栏 .relics 彻底移除 55px 窄洞与四向 overflow:auto，桌面超 4 枚折叠 +N，点击打开总览弹窗', () => {
    expect(css).not.toContain('max-width: 55px');
    expect(css).not.toContain('max-width: 58px');
    const relicIds = Object.keys(theme.relics).slice(0, 6);
    const onInspect = vi.fn();
    const view = () => RelicBar({ relicIds, theme, triggeredRelicId: relicIds[5], onInspect });
    let tree = render(view);
    const overflowBtn = elements(tree).find(el => String(el.props.className).includes('relics-overflow-btn'))!;
    expect(overflowBtn).toBeDefined();
    expect(JSON.stringify(overflowBtn.props.children)).toContain('+2');
    const summaryBtn = elements(tree).find(el => String(el.props.className).includes('relics-summary-btn'))!;
    expect(summaryBtn).toBeDefined();
    expect(elements(summaryBtn).some(el => el.type === RelicIcon)).toBe(true);
    expect(String(summaryBtn.props.className)).toContain('relic-triggered');
    (summaryBtn.props.onClick as () => void)();
    tree = render(view);
    const overviewItems = elements(tree).filter(el => String(el.props.className).includes('relic-overview-item'));
    expect(overviewItems).toHaveLength(6);
    (overviewItems[0].props.onClick as () => void)();
    expect(onInspect).toHaveBeenCalledWith({ kind: 'relic', relicId: relicIds[0] });
  });

  it.each(['enc_1_script', 'enc_elite_deadlock', 'enc_4_avalanche', 'enc_boss_deadlock'])(
    '顶栏和横屏工具栏统一使用阶梯表示层数进度 %s', id => {
      const scene = createDebugEncounter(id);
      const noop = vi.fn();
      const tree = render(() => BattleHUD({
        theme, run: scene.run!, state: scene.battle!, busy: false, review: 0, hint: false,
        onHint: noop, onHome: noop, onCodex: noop, onInspect: noop, onSkip: noop,
        onDeck: noop, onHistory: noop, onSettings: noop, onFullscreen: noop,
      }));
      const badges = elements(tree).filter(el => el.props.className === 'boss-badge');
      expect(badges).toHaveLength(2);
      for (const badge of badges) expect(elements(badge).some(el => el.type === StageProgressIcon)).toBe(true);
    });

  it('BattleHUD 将动态增益标签与顶栏解耦，横竖屏均具备独立非阻塞状态副条', () => {
    const scene = createDebugEncounter('enc_5_spike', { ascensionLevel: 2 });
    const battle = scene.battle!;
    battle.player.armor = 5;
    battle.player.cardsPlayedThisTurn = 1;
    const noop = vi.fn();
    const tree = render(() => BattleHUD({
      theme, run: scene.run!, state: battle, busy: false, review: 0, hint: false,
      onHint: noop, onHome: noop, onCodex: noop, onInspect: noop, onSkip: noop,
      onDeck: noop, onHistory: noop, onSettings: noop, onFullscreen: noop,
    }));
    expect(elements(tree).some(el => el.props.className === 'hud-mobile-status-strip')).toBe(true);
    expect(elements(tree).some(el => el.props.className === 'compact-status-strip')).toBe(true);
  });

  it('星图移动端触屏采用首点预览底板 + 二次确认防误触，桌面鼠标保持单击直入', () => {
    const run = createNewRun(42);
    const onNode = vi.fn(), noop = vi.fn();
    const view = () => MapView({ run, theme, onNode, onDeck: noop, onCodex: noop, onSettings: noop, onHome: noop, onInspect: noop });
    let tree = render(view);
    const startBtn = elements(tree).find(el => String(el.props.className).startsWith('map-node') && !el.props.disabled)!;
    // 模拟移动端触控首点
    (startBtn.props.onPointerDown as (e: { pointerType: string }) => void)({ pointerType: 'touch' });
    (startBtn.props.onClick as () => void)();
    expect(onNode).not.toHaveBeenCalled();
    tree = render(view);
    const sheet = elements(tree).find(el => String(el.props.className).includes('map-node-sheet'))!;
    expect(sheet).toBeDefined();
    // 点击底板「进入节点」进入该节点
    const enterBtn = elements(sheet).find(el => el.type === 'button' && String(el.props.className).includes('primary'))!;
    (enterBtn.props.onClick as () => void)();
    expect(onNode).toHaveBeenCalledWith(run.map.startNodeId);
  });

  it('星图触屏预览期间失焦不闪烁顶部文案，且横竖屏切换保持定位校准逻辑', () => {
    const run = createNewRun(42);
    const noop = vi.fn();
    const view = () => MapView({ run, theme, onNode: noop, onDeck: noop, onCodex: noop, onSettings: noop, onHome: noop, onInspect: noop });
    let tree = render(view);
    const startBtn = elements(tree).find(el => String(el.props.className).startsWith('map-node') && !el.props.disabled)!;
    (startBtn.props.onPointerDown as (e: { pointerType: string }) => void)({ pointerType: 'touch' });
    (startBtn.props.onClick as () => void)();
    tree = render(view);
    const tipBeforeBlur = elements(tree).find(el => el.props.className === 'map-tactical-tip')!.props.children;
    const expectedSubtitle = theme.encounters[run.map.nodes.find(n => n.id === run.map.startNodeId)!.encounterId!].subtitle;
    expect(tipBeforeBlur).toBe(expectedSubtitle);
    // 模拟移动端滑动时按钮失焦，预览底板仍在，顶部战术文案必须保持稳定不跳变
    const activeBtn = elements(tree).find(el => String(el.props.className).includes('preview-selected'))!;
    (activeBtn.props.onBlur as () => void)();
    tree = render(view);
    const tipAfterBlur = elements(tree).find(el => el.props.className === 'map-tactical-tip')!.props.children;
    expect(tipAfterBlur).toBe(expectedSubtitle);
  });

  it('三层级 VsTransition 区分常规/精英/终局 Boss 时长与结构，四大 Boss 二阶段过场均正常渲染', () => {
    expect(resolveVsTier('enc_1_script')).toBe('normal');
    expect(resolveVsTier('enc_4_avalanche')).toBe('elite');
    expect(resolveVsTier('enc_boss_abyss')).toBe('boss');
    expect(vsDurationMs('normal')).toBeLessThan(vsDurationMs('elite'));
    expect(vsDurationMs('elite')).toBeLessThan(vsDurationMs('boss'));

    const normalHtml = renderToStaticMarkup(createElement(VsTransition, {
      theme, encounterId: 'enc_1_script', ready: true, onSkip: () => {},
    }));
    expect(normalHtml).toContain('vs-tier-normal');
    expect(normalHtml).toContain('boss-dirty-script-body.webp');

    const bossHtml = renderToStaticMarkup(createElement(VsTransition, {
      theme, encounterId: 'enc_boss_abyss', ready: true, onSkip: () => {},
    }));
    expect(bossHtml).toContain('vs-tier-boss');
    expect(bossHtml).toContain('hero-concurrency-body.webp');
    expect(bossHtml).toContain('boss-abyss-body.webp');

    for (const [encounterId, phaseTwoStyle] of [
      ['enc_boss_deadlock', 'deadlock_chains'],
      ['enc_boss_partition', 'partition_split'],
      ['enc_5_spike', 'spike_flood'],
      ['enc_boss_abyss', 'abyss_adaptive'],
    ] as const) {
      const cutHtml = renderToStaticMarkup(createElement(BossCutscene, {
        theme,
        request: { encounterId, phaseTwoStyle, ...(phaseTwoStyle === 'abyss_adaptive' ? { adaptiveMode: 'anti_swarm' } : {}) },
        onComplete: () => {},
      }));
      expect(cutHtml).toContain(`style-${phaseTwoStyle}`);
      expect(cutHtml).toContain(theme.encounters[encounterId].bodyArtPath!);
      if (phaseTwoStyle === 'abyss_adaptive') expect(cutHtml).toContain('反制姿态 · 铺场清扫');
    }
  });

  it('领奖页微挑战前置折叠条位于卡包上方；胜利战报渲染英雄全身立绘、评级勋章与圣殿背景', () => {
    let run = chooseMapNode(createNewRun(9), createNewRun(9).map.startNodeId);
    const battle = startCurrentBattle(run);
    run = resolveBattleOutcome(battle.run, 'player', { playerHp: 26, turns: 4, cardsPlayed: 8, encounteredCardIds: [] });
    const noop = vi.fn();
    const rewardHtml = renderToStaticMarkup(createElement(RewardOverlay, {
      run, theme, progress: {},
      onPack: noop, onRelic: noop, onSkip: noop, onInspect: noop, onMark: noop,
      onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop,
    }));
    expect(rewardHtml).toContain('reward-hall-bg.webp');
    expect(rewardHtml.indexOf('quiz-collapsible')).toBeLessThan(rewardHtml.indexOf('reward-choice-heading'));
    expect(rewardHtml).toContain('draft-slot-chip');
    expect(rewardHtml).not.toContain('draft-synergy-chip');
    expect(rewardHtml).not.toContain('draft-cost-chip');

    const victoryRun = createDebugScene('victory').run!;
    const victoryHtml = renderToStaticMarkup(createElement(RewardOverlay, {
      run: victoryRun, theme, progress: {},
      onPack: noop, onRelic: noop, onSkip: noop, onInspect: noop, onMark: noop,
      onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop,
    }));
    expect(victoryHtml).toContain('report-triumph-banner');
    expect(victoryHtml).toContain('report-rank-stamp');
    expect(victoryHtml).toContain('hero-concurrency-body.webp');
  });
});
