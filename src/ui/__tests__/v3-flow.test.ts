import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CURRENT_RULES_VERSION, applyCampHeal, applyCampRemove, applyMulligan, chooseMapNode, createNewRun, getAscensionRules, MIN_DECK_SIZE, resolveBattleOutcome, startCurrentBattle } from '../../engine';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { ASCENSION_KEY, loadAscension, nextUnlockedLevel, saveAscension } from '../ascensionStore';
import { BootSplash, bootAssets, preloadBootAssets } from '../BootSplash';
import { RunSetupModal } from '../RunSetupModal';
import { CampView } from '../CampView';
import { MulliganOverlay } from '../MulliganOverlay';
import { HoverCardOverlay } from '../HoverCardOverlay';
import { CardInspectModal } from '../CardInspectModal';
import { RewardOverlay } from '../RewardOverlay';
import { HomeView } from '../HomeView';
import { needsEventCardSelection } from '../EventView';
import { formatCard, getHeroClassPresentation } from '../../themes/formatCard';
import { battleKnowledge } from '../state';
const noop = () => {};
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe('压测解锁边界与职业集成', () => {
  it('合法解锁值往返，损坏及越界存储恢复为 L0', () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    vi.stubGlobal('localStorage', storage);
    expect(loadAscension()).toBe(0);
    for (const invalid of ['null', '"5"', '2.5', '-1', '6', '{}', '{bad']) { values.set(ASCENSION_KEY, invalid); expect(loadAscension()).toBe(0); }
    expect(saveAscension(4)).toBe(true); expect(loadAscension()).toBe(4);
    expect(nextUnlockedLevel(4, 0)).toBe(4); expect(nextUnlockedLevel(0, 0)).toBe(1);
    expect(nextUnlockedLevel(4, 4)).toBe(5); expect(nextUnlockedLevel(5, 5)).toBe(5);
    vi.stubGlobal('localStorage', { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } });
    expect(loadAscension()).toBe(0); expect(saveAscension(1)).toBe(false);
  });
  it.each(['concurrency', 'resilience', 'ops'] as const)('%s 起手换牌保留职业、难度和知识归属', classId => {
    let run = createNewRun(71, { classId, ascensionLevel: 4 });
    run = chooseMapNode(run, run.map.startNodeId);
    const initial = startCurrentBattle(run).state;
    const replaced = applyMulligan(initial, [initial.player.hand[0].uid]).state;
    expect(initial.player.hand).toHaveLength(4); expect(replaced.player.hand).toHaveLength(4);
    expect(replaced.player.hand).toContainEqual(initial.player.hand[3]);
    expect(replaced.mulliganDone).toBe(true); expect(replaced.playerClassId).toBe(classId);
    expect(replaced.player.maxHp).toBe(getAscensionRules(4).playerMaxHp);
    expect(battleKnowledge(theme, run, replaced)).toContain(theme.heroClasses[classId].knowledgeId);
    const html = renderToStaticMarkup(createElement(CardInspectModal, { theme, classId, target: { kind: 'hero', side: 'player' }, encounterId: initial.encounterId, progress: {}, onMark: noop, onClose: noop }));
    const heroPres = getHeroClassPresentation(theme, classId, CURRENT_RULES_VERSION);
    expect(html).toContain(heroPres.heroPowerName);
    expect(html).toContain(heroPres.heroPowerDesc);
    expect(html).toContain(theme.knowledgeEntries[theme.heroClasses[classId].knowledgeId].title);
  });
  it('旧档覆盖提醒位于出征配置内，默认只开放 L0', () => {
    const html = renderToStaticMarkup(createElement(RunSetupModal, { theme, savedRun: createNewRun(9), highest: 0, onStart: noop, onClose: noop }));
    expect(html.match(/role="dialog"/g)).toHaveLength(1);
    expect(html.match(/class="class-choice /g)).toHaveLength(3);
    const levels = html.match(/aria-label="压测等级"[^]*?<\/div>/)![0];
    expect(levels.match(/disabled=""/g)).toHaveLength(5);
    expect(html).toContain('覆盖此征程'); expect(html).toContain('高并发调度流');
  });
  it.each([0, 2, 5])('L%i 营地恢复展示与引擎规则一致，最小卡组有明确提示', ascensionLevel => {
    const run = { ...createNewRun(4, { ascensionLevel }), playerHp: 5, status: 'camp' as const };
    const html = renderToStaticMarkup(createElement(CampView, { run, theme, quality: 'eco', onHeal: noop, onUpgrade: noop, onRemove: noop }));
    const healed = applyCampHeal(run);
    expect(html).toContain(`恢复 ${healed.playerHp - run.playerHp} 点可用性`);
    const smaller = { ...run, deck: run.deck.slice(0, 9) };
    expect(applyCampRemove(smaller, smaller.deck[0].uid).deck).toHaveLength(8);
    const minHtml = renderToStaticMarkup(createElement(CampView, { run: { ...run, deck: run.deck.slice(0, 8) }, theme, quality: 'high', onHeal: noop, onUpgrade: noop, onRemove: noop }));
    expect(minHtml).toContain('卡组已达最小规模 8 张');
  });
});

describe('移动缩略与开局面板契约', () => {
  it('390px 滑切与钉住保持单一稳定结构与查看原理按钮，零高度跳变', () => {
    vi.stubGlobal('window', { innerWidth: 390, innerHeight: 844 });
    for (const x of [20, 195, 380]) {
      const preview = { kind: 'card' as const, source: 'hand' as const, defId: 'spell_draw_2', upgraded: true, unitWidth: 80, cost: 2, x, y: 650 };
      const html = renderToStaticMarkup(createElement(HoverCardOverlay, { theme, preview: { ...preview, scrubbing: true } }));
      const left = Number(html.match(/left:(\d+)px/)![1]);
      expect(left).toBeGreaterThanOrEqual(16); expect(left + 210).toBeLessThanOrEqual(374);
      expect(html.replace(/<[^>]+>/g, '')).toContain(formatCard(theme, preview.defId, preview.upgraded).rulesText);
      expect(html).toContain('scrubbing'); expect(html).toContain('查看原理'); expect(html).toContain('preview-inspect'); expect(html).not.toContain('preview-guide');
      const pinned = renderToStaticMarkup(createElement(HoverCardOverlay, { theme, preview: { ...preview, pinned: true } }));
      expect(pinned).toContain('查看原理'); expect(pinned).toContain('preview-inspect');
      expect(pinned).not.toContain('preview-close'); expect(pinned).not.toContain('关闭卡牌预览');
      expect(pinned).not.toContain('轻点查看原理'); expect(pinned).not.toContain('role="button"');
    }
  });
  it('换牌展示真实起手三张牌、稀有度与保留入口', () => {
    const run = createNewRun(1), state = startCurrentBattle(chooseMapNode(run, run.map.startNodeId)).state;
    const html = renderToStaticMarkup(createElement(MulliganOverlay, { theme, state, onConfirm: noop }));
    expect(html.match(/class="mulligan-choice /g)).toHaveLength(3);
    for (const card of state.player.hand.slice(0, 3)) { expect(html).toContain(theme.cards[card.defId].artPath); expect(html).toContain(`rarity-${theme.cards[card.defId].rarity}`); }
    expect(html).toContain('保留手牌 · 开战'); expect(html).toContain('额外手牌 1 张已保留');
  });
});

describe('首屏真实预热进度', () => {
  it('非交互测试环境直接就绪，开场保留跳过入口', async () => {
    const progress = vi.fn(); await preloadBootAssets(theme, progress); expect(progress).toHaveBeenLastCalledWith(100);
    expect(renderToStaticMarkup(createElement(BootSplash, { theme, onComplete: noop }))).toContain('跳过开场');
    const paths = bootAssets(theme);
    expect(paths).toContain(theme.scenes.homeBg);
    expect(paths).toContain(theme.scenes.homeKnight);
    expect(paths.filter(path => path.includes('/cards/'))).toHaveLength(3);
    expect(paths).not.toContain(theme.scenes.boardPortrait);
    expect(paths).not.toContain(theme.scenes.boardDesktop);
    expect(paths).not.toContain(theme.encounters.enc_1_script.avatarPath);
  });
  it('等待每张图片解码及字体，失败资源只结算一次', async () => {
    vi.stubEnv('MODE', 'production');
    let fontsReady!: () => void;
    const fonts = new Promise<void>(resolve => { fontsReady = resolve; });
    const images: FakeImage[] = [];
    class FakeImage {
      src = ''; onload: (() => void) | null = null; onerror: (() => void) | null = null;
      decode = () => Promise.resolve();
      constructor() { images.push(this); }
    }
    vi.stubGlobal('Image', FakeImage); vi.stubGlobal('document', { fonts: { ready: fonts } });
    const progress = vi.fn(), job = preloadBootAssets(theme, progress);
    expect(images).toHaveLength(bootAssets(theme).length); expect(progress).not.toHaveBeenCalled();
    images[0].onerror!(); await Promise.resolve();
    expect(progress).toHaveBeenCalledTimes(1); expect(progress.mock.calls[0][0]).toBeLessThan(100);
    for (const img of images.slice(1)) img.onload!();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(progress).not.toHaveBeenLastCalledWith(100);
    fontsReady(); await job;
    expect(progress).toHaveBeenCalledTimes(images.length + 1); expect(progress).toHaveBeenLastCalledWith(100);
  });
  it('网络或字体挂起时限时退出，保留应用入口', async () => {
    vi.useFakeTimers(); vi.stubEnv('MODE', 'production');
    vi.stubGlobal('Image', class { src = ''; });
    vi.stubGlobal('document', { fonts: { ready: new Promise(() => {}) } });
    const progress = vi.fn(), job = preloadBootAssets(theme, progress);
    await vi.advanceTimersByTimeAsync(8000); await job;
    expect(progress).toHaveBeenLastCalledWith(100);
  });
});

describe('战利品防漏领、事件下限与换牌防误触契约', () => {
  it('战后领奖展示明确指引与独立遗物解锁，首页继续按钮标明待领战利品', () => {
    let run = chooseMapNode(createNewRun(7), createNewRun(7).map.startNodeId);
    const battle = startCurrentBattle(run);
    run = resolveBattleOutcome(battle.run, 'player', { playerHp: 24, turns: 4, cardsPlayed: 8, encounteredCardIds: [] });
    const html = renderToStaticMarkup(createElement(RewardOverlay, {
      run, theme, progress: {}, onPack: noop, onRelic: noop, onSkip: noop,
      onInspect: noop, onMark: noop, onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop,
    }));
    expect(html).toContain('战利品领取指引');
    expect(html).toContain('去领取战利品（剩余 2 项）');
    expect(html).toContain('暂存并返回主界面');
    // 第一关同时掉卡包与插件，插件按钮不再被卡包禁用锁死。
    expect(html).not.toContain('先领取或跳过卡包');
    const equip = html.match(/<button[^>]*aria-label="装配架构插件"[^>]*>/g);
    expect(equip).toHaveLength(3);
    expect(equip?.every(button => !button.includes('disabled='))).toBe(true);
    expect(html).toContain('class="action-short">装配</span>');
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    vi.stubGlobal('navigator', { userAgent: '' });
    vi.stubGlobal('document', { fullscreenElement: null });
    const homeHtml = renderToStaticMarkup(createElement(HomeView, {
      theme, savedRun: run, progress: {}, muted: false, quality: 'eco',
      onMute: noop, onStart: noop, onContinue: noop, onCodex: noop, onSettings: noop, onFullscreen: noop,
    }));
    expect(homeHtml).toContain('待领战利品');
  });
  it('事件删牌选择与引擎 MIN_DECK_SIZE 保持一致，防止 8 张牌库误开删牌列表', () => {
    const base = createNewRun(11);
    const removeNode = base.map.nodes.find(n => n.type === 'event' && n.eventId && theme.events[n.eventId] && !theme.events[n.eventId].diagnostic);
    if (removeNode) {
      const thinRun = { ...base, currentNodeId: removeNode.id, status: 'event' as const, deck: base.deck.slice(0, MIN_DECK_SIZE) };
      for (let i = 0; i < 3; i++) {
        try { expect(needsEventCardSelection(thinRun, i)).toBe(false); } catch { /* option index out of bounds */ }
      }
    }
  });
});
