/// <reference types="vite/client" />
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARDS_BY_ID, EVENTS, getEffectiveCardDef, isBattleState, isRunState, rerollRewardPacks, resolveEventChoice, resolvePostBattleQuiz, type DeckCardEntry } from '../../engine';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { KnowledgeDetail, CardInspectModal } from '../CardInspectModal';
import { CodexModal } from '../CodexModal';
import { ManaCurveBar, manaDistribution } from '../ManaCurveBar';
import { RewardOverlay } from '../RewardOverlay';
import { needsEventCardSelection } from '../EventView';
import { createDebugScene, type DebugScene } from '../DebugPanel';
import { CLASS_RECORD_KEY, loadClassRecords, recordClassClear } from '../ascensionStore';
import { beginRunLearning, runLearningChanges, RUN_LEARNING_KEY } from '../runLearningStore';
const noop = () => {};
const markup = renderToStaticMarkup;
afterEach(() => vi.unstubAllGlobals());
function buttons(node: ReactNode): ReactElement<{ onClick: () => void; children?: ReactNode }>[] {
  return Children.toArray(node).flatMap(child => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return [];
    return child.type === 'button' ? [child as ReactElement<{ onClick: () => void; children?: ReactNode }>] : buttons(child.props.children);
  });
}
describe('深度知识与延伸阅读', () => {
  it('137 条知识均渲染五段正文，关联胶囊传递真实 ID 并能打开完整详情', () => {
    for (const entry of Object.values(theme.knowledgeEntries)) {
      const onRelated = vi.fn(), tree = KnowledgeDetail({ entry, theme, onRelated });
      const html = markup(tree);
      expect(html.match(/<section>/g)).toHaveLength(5);
      expect(html).toContain('2 分钟架构原理');
      expect(html).toContain('GO · 实战片段');
      for (const heading of ['一句话本质', '没有它会出什么事', '核心工作原理', '选型权衡与常见踩坑', 'Go 实战核心片段']) expect(html).toContain(heading);
      expect(html.match(/<ol>/g)).toHaveLength(1); expect(html.match(/<code>/g)).toHaveLength(1);
      const relatedButtons = buttons(tree);
      expect(relatedButtons).toHaveLength(entry.relatedIds.length);
      for (const [index, button] of relatedButtons.entries()) {
        button.props.onClick();
        expect(onRelated).toHaveBeenLastCalledWith(entry.relatedIds[index]);
        const id = onRelated.mock.lastCall![0];
        const detail = markup(createElement(CardInspectModal, { target: { kind: 'knowledge', knowledgeId: id }, theme, encounterId: 'enc_1_script', progress: {}, onMark: noop, onClose: noop }));
        expect(detail).toContain(theme.knowledgeEntries[id].title);
        expect(detail).toContain('5. Go 实战核心片段');
      }
    }
  });
  it('六大后端支柱使用单行发现进度，完整学习状态保留在提示中', () => {
    const ids = Object.keys(theme.knowledgeEntries), progress = { [ids[0]]: 'mastered' as const, [ids[1]]: 'review' as const };
    const html = markup(createElement(CodexModal, { theme, progress, onMark: noop, onClose: noop }));
    expect(theme.knowledgeDomains).toHaveLength(6);
    for (const d of theme.knowledgeDomains) expect(html).toContain(`aria-label="${d.name}已发现"`);
    expect(html).toContain('待复习 1'); expect(html).toContain('已掌握 1');
    expect(html.match(/<progress /g)).toHaveLength(6);
  });
});
describe('费用曲线、微挑战与事件自选删牌', () => {
  it('费用档位包含 0 费至 5+ 六档分布，数量、卡种占比与虚线预览完整', () => {
    const cards: DeckCardEntry[] = Object.values(CARDS_BY_ID).filter(d => d.archetype !== 'enemy').map((d, i) => ({ defId: d.id, uid: `card_${i}`, upgraded: true }));
    const dist = manaDistribution(cards);
    expect(dist.bins).toHaveLength(6);
    expect(dist.bins.reduce((a, b) => a + b, 0)).toBe(cards.length);
    expect(dist.units + dist.spells).toBe(cards.length);
    expect(dist.bins[0]).toBe(cards.filter(c => getEffectiveCardDef(c.defId, true).cost === 0).length);
    expect(dist.bins[5]).toBe(cards.filter(c => getEffectiveCardDef(c.defId, true).cost >= 5).length);
    expect(markup(createElement(ManaCurveBar, { cards: [] }))).not.toMatch(/NaN|Infinity/);
    const previewHtml = markup(createElement(ManaCurveBar, { cards: [{ uid: 'c1', defId: 'unit_rush_1_1' }], previewCardIds: ['spell_pipeline_zero_0'], compact: true }));
    expect(previewHtml).toContain('mana-bar-ghost');
    expect(previewHtml).toContain('mana-avg-preview');
  });
  it.each([true, false])('微挑战答题 %s 的恢复、重随、解析与刷新展示一致', correct => {
    const run = createDebugScene('reward').run!;
    run.playerHp = 20;
    const beforeBudget = run.budget ?? 0;
    const next = resolvePostBattleQuiz(run, correct);
    expect(next.playerHp).toBe(20);
    expect(next.budget).toBe(beforeBudget + (correct ? 1 : 0));
    expect(next.rewardOffer?.rerollsRemaining).toBe(1);
    const html = markup(createElement(RewardOverlay, { run: next, theme, progress: {}, onSkip: noop, onPack: noop, onRelic: noop, onInspect: noop, onMark: noop, onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop }));
    expect(html).toContain('战后 10 秒架构排障微挑战'); expect(html).toContain('完全可选');
    expect(html).toContain(theme.encounters.enc_1_script.postBattleQuiz.explanation);
    if (correct) expect(html).toContain('预算 +1');
    expect(html).toContain('卡组费用曲线');
    expect(() => resolvePostBattleQuiz(next, correct)).toThrow();
    const rerolled = rerollRewardPacks(next);
    expect(rerolled.rewardOffer?.quizAnswered).toBe(true);
    expect(rerolled.rewardOffer?.quizCorrect).toBe(correct);
    expect(rerolled.rewardOffer?.rerollsRemaining).toBe(0);
    expect(rerolled.rewardOffer?.cardPacks).not.toEqual(next.rewardOffer?.cardPacks);
  });
  it('缺少指定基础牌时使用自选 UID，最小牌库保留事件其他收益', () => {
    const run = createDebugScene('event').run!;
    const node = run.map.nodes.find(n => n.id === run.currentNodeId)!;
    const event = EVENTS.find(e => e.options.some(o => o.effects.some(f => f.type === 'remove_card')))!;
    node.eventId = event.id;
    const index = event.options.findIndex(o => o.effects.some(e => e.type === 'remove_card'));
    const remove = event.options[index].effects.find(e => e.type === 'remove_card')!;
    if (remove.type !== 'remove_card') throw new Error('Missing removal effect');
    run.deck = run.deck.filter(c => c.defId !== remove.defId);
    run.playerHp = 12;
    expect(needsEventCardSelection(run, index)).toBe(true);
    const selected = run.deck[2].uid, next = resolveEventChoice(run, index, selected);
    expect(next.deck).toHaveLength(run.deck.length - 1); expect(next.deck.some(c => c.uid === selected)).toBe(false);
    expect(next.playerHp).toBe(20);
    const minimal = { ...run, deck: run.deck.slice(0, 1) };
    expect(needsEventCardSelection(minimal, index)).toBe(false);
    const kept = resolveEventChoice(minimal, index); expect(kept.deck).toHaveLength(1); expect(kept.playerHp).toBe(20);
  });
});
describe('调试场景与本地记录边界', () => {
  it.each(['home', 'map', 'battle1', 'battle4', 'battle6', 'battle8', 'camp', 'event', 'reward', 'victory'] as DebugScene[])('%s 演示状态满足真实引擎契约', scene => {
    const value = createDebugScene(scene);
    if (value.run) expect(isRunState(value.run)).toBe(true);
    if (value.battle) { expect(isBattleState(value.battle)).toBe(true); expect(value.battle.encounterId).toBe(value.run!.map.nodes.find(n => n.id === value.run!.currentNodeId)?.encounterId); }
    if (scene === 'victory') expect(value.run?.status).toBe('victory');
    if (scene === 'reward') expect(value.run?.status).toBe('reward');
  });
  it('普通 URL 不执行调试模块导入；入口使用条件渲染和 lazy 动态导入', () => {
    const sources = import.meta.glob<string>(['../../App.tsx', '../debugStore.ts'], { eager: true, query: '?raw', import: 'default' });
    const app = sources['../../App.tsx'], store = sources['../debugStore.ts'];
    expect(app).toContain('loadInitialDebugEnabled()');
    expect(store).toContain("new URLSearchParams(search).get('debug') === '1'");
    expect(app).toMatch(/lazy\(\(\) => import\('\.\/ui\/DebugPanel'\)/);
    expect(app).toMatch(/\{debugEnabled && !practiceOpen && <Suspense[^>]*><DebugPanel/);
    expect(app).not.toMatch(/import\s+(?!type\b)[^;]*from ['"]\.\/ui\/DebugPanel['"]/);
  });
  it('职业记录单独累计，损坏字段忽略，战报刷新只统计本局学习变化', () => {
    const values = new Map<string, string>();
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); } };
    vi.stubGlobal('localStorage', storage);
    expect(recordClassClear('ops', 3)).toBe(true); recordClassClear('ops', 1); recordClassClear('resilience', 0);
    expect(loadClassRecords()).toEqual({ ops: 3, resilience: 0 });
    storage.setItem(CLASS_RECORD_KEY, '{"ops":"5","concurrency":6,"resilience":0}');
    expect(loadClassRecords()).toEqual({ resilience: 0 });
    beginRunLearning(9, { mutex: 'seen', cas: 'mastered' });
    expect(runLearningChanges(9, { mutex: 'mastered', cas: 'mastered', mvcc: 'seen' })).toEqual({ discovered: ['mvcc'], mastered: ['mutex'] });
    expect(runLearningChanges(10, { mvcc: 'seen' })).toEqual({ discovered: [], mastered: [] });
    storage.setItem(RUN_LEARNING_KEY, '{"seed":9,"progress":{"mutex":17}}');
    expect(runLearningChanges(9, { mutex: 'mastered' })).toEqual({ discovered: [], mastered: [] });
  });
});


it('战报计数与明细共用一份基线，区分零变化、缺失和已下线的知识', () => {
  const run = createDebugScene('victory').run!;
  const id = Object.keys(theme.knowledgeEntries)[0];
  const render = (baseline?: Record<string, 'seen'>) => markup(createElement(RewardOverlay, {
    run, theme, baseline, progress: { [id]: 'seen', removed: 'seen' }, onSkip: noop, onPack: noop, onRelic: noop,
    onInspect: noop, onMark: noop, onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop,
  }));
  vi.stubGlobal('localStorage', { getItem: () => null });
  expect(render()).toContain('缺少本局开始时的记录');
  expect(render()).toContain('<b>—</b><span>图鉴新解锁');
  expect(render({[id]: 'seen'})).toContain('<b>0</b><span>图鉴新解锁');
  expect(render({[id]: 'seen'})).toContain('本局尚无新增记录');
  expect(render({})).toContain('<b>1</b><span>图鉴新解锁');
  expect(render({})).toContain(theme.knowledgeEntries[id].title);
});

it('六个架构决策分别解释三种方案，文案使用架构插件', () => {
  const ids = ['entry_boundary', 'concurrency_contract', 'index_route', 'consistency_recovery', 'release_drill', 'failover_drill'];
  for (const id of ids) {
    const event = theme.events['event_' + id];
    const hints = Object.values(event.options).map(o => o.insightHint);
    expect(new Set([event.description, ...hints]).size).toBe(4);
    expect(JSON.stringify(event)).not.toContain('遗物');
  }
});
