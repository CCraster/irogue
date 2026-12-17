import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { chooseMapNode, createNewRun, resolveBattleOutcome, startCurrentBattle } from '../../engine';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { ManaCurveBar } from '../ManaCurveBar';
import { RewardOverlay } from '../RewardOverlay';

describe('v0.10.0 六档曲线虚线预览与智能三槽位选牌 UI', () => {
  it('普通战渲染单卡补强三选一、三槽位标签、单协同标签、均费变化与已有角标', () => {
    const start = createNewRun(42, { classId: 'concurrency' });
    const entered = chooseMapNode(start, start.map.startNodeId);
    const battle = startCurrentBattle(entered);
    const rewardRun = resolveBattleOutcome(battle.run, 'player', {
      playerHp: 28, turns: 4, cardsPlayed: 9, encounteredCardIds: [],
    });
    // 确保第一张候选卡存在于当前卡组，以验证「已有 ×N」角标渲染
    const candidateId = rewardRun.rewardOffer!.cardPacks[0].cardIds[0];
    rewardRun.deck.push({ uid: `card_${rewardRun.nextCardUid++}`, defId: candidateId });
    const noop = vi.fn();
    const html = renderToStaticMarkup(createElement(RewardOverlay, {
      run: rewardRun, theme, progress: {},
      onPack: noop, onRelic: noop, onSkip: noop, onInspect: noop, onMark: noop,
      onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop,
    }));
    expect(html).toContain('选择单卡补强');
    expect(html).toContain('职业核心');
    expect(html).toContain('曲线补强');
    expect(html).toContain('跨轴变阵');
    expect(html).toContain('已有 ×');
    expect(html).toContain('mana-columns-6');
    expect(html).toContain('is-single-draft');
  });

  it('精英战渲染双卡联动包与六档曲线虚线预览增量', () => {
    const start = createNewRun(77, { classId: 'ops' });
    const eliteNode = start.map.nodes.find(n => n.type === 'elite')!;
    const rewardRun = resolveBattleOutcome({
      ...start,
      status: 'in_battle',
      stage: eliteNode.layer,
      currentNodeId: eliteNode.id,
      visitedNodeIds: [eliteNode.id],
    }, 'player', { playerHp: 24, turns: 6, cardsPlayed: 12, encounteredCardIds: [] });
    const noop = vi.fn();
    const html = renderToStaticMarkup(createElement(RewardOverlay, {
      run: rewardRun, theme, progress: {},
      onPack: noop, onRelic: noop, onSkip: noop, onInspect: noop, onMark: noop,
      onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop,
    }));
    expect(html).toContain('选择精英联动卡包');
    expect(html).toContain('精英双卡联动');

    const previewHtml = renderToStaticMarkup(createElement(ManaCurveBar, {
      cards: rewardRun.deck,
      previewCardIds: rewardRun.rewardOffer!.cardPacks[0].cardIds,
      compact: true,
    }));
    expect(previewHtml).toContain('mana-bar-ghost');
    expect(previewHtml).toContain('mana-count-delta');
    expect(previewHtml).toContain('mana-avg-preview');
  });
});
