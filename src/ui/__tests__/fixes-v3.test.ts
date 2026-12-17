import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseMapNode, createNewRun, getEffectiveCardDef, startCurrentBattle, CARDS_BY_ID } from '../../engine';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { formatCard, parseCardRules } from '../../themes/formatCard';
import { GameCard } from '../GameCard';
import { CardInspectModal } from '../CardInspectModal';
import { HoverCardOverlay } from '../HoverCardOverlay';
import { CardRulesText } from '../CardRulesText';
import { advanceBootProgress } from '../BootSplash';
import { shouldOfferMulligan } from '../state';
const noop = () => {};
afterEach(() => vi.unstubAllGlobals());

describe('升级后真实展示', () => {
  it.each(Object.values(CARDS_BY_ID).filter(def => def.type === 'spell' && def.archetype !== 'enemy').map(def => def.id))('%s 的法术文案与升级后结构化效果一致且剥离重复费用前缀', defId => {
    const card = formatCard(theme, defId, true), def = getEffectiveCardDef(defId, true);
    expect(card.rulesText).not.toMatch(/^\d+\s*算力/);
    expect(card.upgradeSummary).not.toContain('攻击 +0'); expect(card.upgradeSummary).not.toContain('生命 +0');
    expect(card.upgradeSummary.length).toBeGreaterThan(0);
    expect(card.shortEffect.length).toBeLessThanOrEqual(26);
    expect(card.shortEffect).not.toMatch(/undefined|NaN/);
    if (def.overload) expect(card.shortEffect.replace(/\s/g, '')).toContain(`过载${def.overload}`);
    for (const effect of def.onPlayEffects ?? []) {
      if ('amount' in effect) expect(card.rulesText).toContain(String(effect.amount));
      if ('attack' in effect) expect(card.rulesText).toContain(`+${effect.attack}/+${effect.health}`);
    }
  });
  it('全卡正文去除前置费用攻血，并按炉石式关键词置顶与触发词高亮分层', () => {
    for (const id of Object.keys(theme.cards)) {
      const base = formatCard(theme, id, false);
      expect(base.rulesText, id).not.toMatch(/^\d+\s*算力|^\d+\s*攻击/);
      expect(base.rulesText.trim().length, id).toBeGreaterThan(0);
    }
    const doubleDome = parseCardRules(formatCard(theme, 'unit_big_shield_7_5_7').rulesText, ['taunt', 'shield']);
    expect(doubleDome.keywords).toEqual(['taunt', 'shield']);
    expect(doubleDome.clauses).toEqual([{ trigger: '入场', triggerKind: 'play', body: '己方英雄获得 4 点可用性护甲。' }]);
    const kafka = parseCardRules(formatCard(theme, 'unit_onplay_draw_2_1').rulesText, ['onPlay', 'onDeath']);
    expect(kafka.keywords).toEqual([]);
    expect(kafka.clauses).toEqual([
      { trigger: '入场', triggerKind: 'play', body: '抽 1 张牌。' },
      { trigger: '宕机', triggerKind: 'death', body: '获得 1 点护甲。' },
    ]);
    const html = renderToStaticMarkup(createElement(CardRulesText, {
      theme,
      rulesText: formatCard(theme, 'unit_big_shield_7_5_7').rulesText,
      keywords: ['taunt', 'shield'],
    }));
    expect(html).toContain('card-keyword-chip" data-kw="taunt"');
    expect(html).toContain('card-keyword-chip" data-kw="shield"');
    expect(html).toContain('card-trigger-badge" data-kind="play">入场');
    expect(html).toContain('card-hl hl-def">4 点可用性护甲');
  });
  it('全场伤害金卡在实体卡面、缩略和原理详情均显示伤害3及升级差异', () => {
    vi.stubGlobal('window', { innerWidth: 390, innerHeight: 844 });
    const defId = 'spell_aoe_3_2', upgraded = true;
    const htmls = [renderToStaticMarkup(createElement(GameCard, { theme, defId, upgraded })),
      renderToStaticMarkup(createElement(HoverCardOverlay, { theme, preview: { kind: 'card', source: 'hand', defId, upgraded, cost: 3, unitWidth: 80, x: 195, y: 680 } })),
      renderToStaticMarkup(createElement(CardInspectModal, { theme, target: { kind: 'card', defId, upgraded }, encounterId: 'enc_1_script', progress: {}, onMark: noop, onClose: noop }))];
    for (const html of htmls) { expect(html).toContain('敌方全场节点打 3'); expect(html).toContain('伤害 +1'); expect(html).not.toContain('攻击 +0'); }
  });
});

it('Mulligan 仅覆盖尚未出牌的第一回合，结束态直接交给结算', () => {
  const run = createNewRun(81), state = startCurrentBattle(chooseMapNode(run, run.map.startNodeId)).state;
  expect(shouldOfferMulligan(state)).toBe(true); expect(shouldOfferMulligan(null)).toBe(false);
  for (const patch of [{ phase: 'ended' as const }, { turn: 2 }, { mulliganDone: true }, { player: { ...state.player, cardsPlayedThisBattle: 1 } }])
    expect(shouldOfferMulligan({ ...state, ...patch })).toBe(false);
});

it('开场进度平滑推进至少一秒，等待真实资源，后续进度也连续过渡', () => {
  let progress = 0;
  for (let ms = 16; ms < 1000; ms += 16) {
    const next = advanceBootProgress(progress, 100, ms, 16);
    expect(next).toBeGreaterThanOrEqual(progress); expect(next - progress).toBeLessThan(6); expect(next).toBeLessThan(100); progress = next;
  }
  for (let ms = 1000; ms <= 1300; ms += 16) progress = advanceBootProgress(progress, 100, ms, 16);
  expect(progress).toBe(100);
  progress = 0;
  for (let ms = 16; ms <= 2000; ms += 16) progress = advanceBootProgress(progress, 70, ms, 16);
  expect(progress).toBeCloseTo(70); expect(advanceBootProgress(progress, 100, 2016, 16) - progress).toBeLessThan(7);
});
