import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { createBattle, ENCOUNTERS } from '../../engine';
import { computeLayout } from '../../renderer/Layout';
import { getThemePack } from '../../themes/gameRegistry';
import TacticalAdvisor, { placeAdvisorPanel } from '../TacticalAdvisor';

it('换牌后战术星盘常驻，预览收起建议，结算或敌方回合暂停操作', () => {
  const state = createBattle(ENCOUNTERS[0]).state;
  const render = (stable = true, covered = false) => renderToStaticMarkup(createElement(TacticalAdvisor, {
    state, stable, covered, board: { layout: computeLayout(667, 375) }, theme: getThemePack(),
    enabled: true, toggle() {}, clearPreview() {},
  }));
  state.mulliganDone = false;
  expect(render()).toBe('');
  state.mulliganDone = true;
  const preview = render(true, true);
  expect(preview).toContain('class="advisor-badge"');
  expect(preview).toContain('data-open="false"');
  expect(preview).not.toContain('advisor-panel');
  expect(render(false)).toMatch(/class="advisor-badge"[^>]+disabled/);
  state.activeSide = 'enemy';
  expect(render()).toMatch(/class="advisor-badge"[^>]+disabled/);
});

it.each([
  [390, 844, 240, 120],
  [844, 390, 240, 118],
  [1280, 800, 248, 126],
])('战术参谋面板在 %i×%i 严格避开结束回合控制区、英雄铭牌与手牌区', (w, h, pw, ph) => {
  const l = computeLayout(w, h, 4);
  const pos = placeAdvisorPanel(l, [], pw, ph);
  const panel = { x: pos.left, y: pos.top, width: pw, height: ph };
  const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
    a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  const s = l.scale;
  const ctrl = { x: l.controls.x * s, y: l.controls.y * s, width: l.controls.width * s, height: l.controls.height * s };
  const discard = { x: l.discardPile.x * s, y: l.discardPile.y * s, width: l.discardPile.width * s, height: l.discardPile.height * s };
  expect(overlaps(panel, ctrl)).toBe(false);
  expect(overlaps(panel, discard)).toBe(false);
  for (const card of l.hand) {
    const rect = { x: (card.x - l.handWidth / 2) * s, y: (card.y - l.handHeight / 2) * s, width: l.handWidth * s, height: l.handHeight * s };
    expect(overlaps(panel, rect)).toBe(false);
  }
});
