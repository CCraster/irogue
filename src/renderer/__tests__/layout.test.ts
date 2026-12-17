import { describe, expect, it } from 'vitest';
import { canExpandBattleShortcuts, computeEnergyTrayGeometry, badgePosition, ADVISOR_HIT_SIZE, computeLayout, isHandCancelPoint, type Rect, type Point } from '../Layout';
const intersects = (a: Rect, b: Rect) => a.x < b.x + b.width - .01 && a.x + a.width > b.x + .01 && a.y < b.y + b.height - .01 && a.y + a.height > b.y + .01;
const centered = (p: Point, w: number, h: number): Rect => ({ x: p.x - w / 2, y: p.y - h / 2, width: w, height: h });
describe('三种布局与画布安全区', () => {
  for (const [width, height, customSafe] of [
    [390, 844, undefined], [390, 664, { top: 0, bottom: 0, left: 0, right: 0 }], [393, 659, { top: 0, bottom: 0, left: 0, right: 0 }],
    [375, 667, { top: 0, bottom: 0, left: 0, right: 0 }], [320, 700, undefined], [760, 700, undefined],
    [1280, 800, undefined], [1366, 768, undefined], [1440, 900, undefined], [1920, 1080, undefined],
    [844, 390, undefined], [667, 375, undefined], [932, 430, undefined], [1024, 520, undefined],
  ] as const) {
    it(`${width}×${height} 保留完整五槽、英雄、控制区和八张手牌`, () => {
      const compact = width > height && height <= 520;
      const safe = customSafe ? { ...customSafe } : compact ? { top: 0, bottom: 21, left: 44, right: 44 } : width < height ? { top: 59, bottom: 34, left: 0, right: 0 } : { top: 0, bottom: 0, left: 0, right: 0 };
      const l = computeLayout(width, height, 8, safe), left = safe.left / l.scale, right = (width - safe.right) / l.scale;
      if (compact) expect((l.enemySlots[0].x - l.unitWidth / 2 - 8) * l.scale).toBeGreaterThanOrEqual(safe.left + 54);
      expect(l.compactLandscape).toBe(compact); expect(l.gadgets).toHaveLength(l.portrait || compact ? 0 : 2);
      if (!l.portrait && !compact) expect(l.unitHeight / l.unitWidth).toBeGreaterThanOrEqual(1.18);
      const heroes = [l.enemyHero, l.playerHero].map(p => ({ x: p.x - l.heroRadius - 10, y: p.y - l.heroRadius - 21,
        width: l.heroRadius * 2 + 20, height: l.heroRadius * 2 + 47 }));
      const units = [...l.enemySlots, ...l.playerSlots].map(p => centered(p, l.unitWidth + 16, l.unitHeight + 24));
      const powers = [l.heroPower, { x: l.enemyHero.x + l.heroRadius + 40, y: l.enemyHero.y }].map(p => centered(p, 54, 82));
      const regions = [...heroes, ...units, ...powers, l.controls, ...l.gadgets, l.drawPile, l.discardPile, l.enemyIntent];
      for (const r of regions) {
        expect(r.x).toBeGreaterThanOrEqual(left); expect(r.y).toBeGreaterThanOrEqual(l.hud.height);
        expect(r.x + r.width).toBeLessThanOrEqual(right + .01); expect(r.y + r.height).toBeLessThanOrEqual(l.height - safe.bottom / l.scale);
      }
      for (let i = 0; i < regions.length; i++) for (let j = i + 1; j < regions.length; j++) expect(intersects(regions[i], regions[j]), `${i}/${j}`).toBe(false);
      const badge = badgePosition(l), size = ADVISOR_HIT_SIZE / l.scale;
      expect(ADVISOR_HIT_SIZE).toBeGreaterThanOrEqual(40);
      const centerY = Math.round(l.playerHero.y * l.scale);
      if (l.portrait) {
        const shieldTop = (l.playerHero.y + l.heroRadius + 8 - 17 * .84) * l.scale;
        const gap = shieldTop - (badge.y + ADVISOR_HIT_SIZE / 2 - 3);
        expect(gap).toBeGreaterThanOrEqual(4);
        expect(badge.y).toBeLessThanOrEqual(centerY);
        if (badge.y < centerY) expect(gap).toBeLessThan(5);
      } else expect(badge.y).toBe(centerY);
      expect(badge.x - ADVISOR_HIT_SIZE / 2).toBeGreaterThanOrEqual(safe.left);
      const gap = (l.playerHero.x - l.heroRadius) * l.scale - badge.x - ADVISOR_HIT_SIZE / 2;
      expect(Math.abs(gap - (l.portrait ? 12 : 10))).toBeLessThanOrEqual(.5);
      if (!l.portrait) {
        const last = l.hand[7];
        const edge = last.x + Math.cos(last.rotation) * l.handWidth / 2 + Math.sin(last.rotation) * l.handHeight / 2;
        expect(badge.x - ADVISOR_HIT_SIZE / 2 - edge * l.scale).toBeGreaterThanOrEqual(10);
      }
      regions.push(centered({ x: badge.x / l.scale, y: badge.y / l.scale }, size, size));
      for (const hand of l.hand) {
        const ex = Math.cos(hand.rotation) * (l.handWidth / 2 + 10) + Math.abs(Math.sin(hand.rotation)) * (l.handHeight / 2 + 7);
        const ey = Math.abs(Math.sin(hand.rotation)) * (l.handWidth / 2 + 10) + Math.cos(hand.rotation) * (l.handHeight / 2 + 7);
        expect(hand.x - ex).toBeGreaterThanOrEqual(left); expect(hand.x + ex).toBeLessThanOrEqual(l.handZone.x + l.handZone.width);
        expect(hand.y + ey).toBeLessThanOrEqual(l.height - safe.bottom / l.scale);
        const bounds = centered(hand, ex * 2, ey * 2);
        for (const region of regions) expect(intersects(bounds, region)).toBe(false);
      }
    });
  }
  it.each([[360, 640, 0, 0], [375, 667, 0, 0], [390, 664, 0, 0], [412, 732, 24, 18],
    [390, 700, 59, 34], [390, 844, 59, 34], [360, 800, 0, 0]])(
    '%i×%i 竖屏手牌保持标准比例，地址栏和安全区变化时避开英雄与结束回合按钮', (w, h, top, bottom) => {
      for (const count of [1, 4, 8]) {
        const l = computeLayout(w, h, count, { top, bottom, left: 0, right: 0 });
        expect(l.handHeight / l.handWidth).toBeCloseTo(134 / 92);
        expect(l.handHeight).toBeGreaterThanOrEqual(119);
        const occupied = Math.max(l.playerHero.y + l.heroRadius + 26, l.controls.y + l.controls.height);
        for (const hand of l.hand) {
          const extent = Math.cos(hand.rotation) * (l.handHeight / 2 + 7)
            + Math.abs(Math.sin(hand.rotation)) * (l.handWidth / 2 + 10);
          expect(hand.y - extent - occupied).toBeGreaterThan(4);
          expect((hand.y + extent) * l.scale).toBeLessThan(h - bottom);
        }
      }
    });
  it('竖屏按安全区预留双行顶部HUD与状态条，抬高手牌且输入与输出互不共享引用', () => {
    const safe = { top: 59, bottom: 34, left: 0, right: 0 }, l = computeLayout(390, 844, 5, safe);
    expect(l.hud.height).toBe(Math.max(90, Math.ceil(safe.top / l.scale) + 82));
    expect(l.hand[2].y).toBe(l.height - Math.ceil(safe.bottom / l.scale) - l.handHeight / 2 - 16);
    expect(l.hand[0].rotation).toBe(-.065); safe.top = 0; expect(l.safeInsets.top).toBe(59);
    for (const count of [4, 5]) {
      const layout = computeLayout(390, 844, count);
      // 攻血徽章内缩23px，独立显示层保留相邻数字之间的距离。
      for (let i = 1; i < count; i++) expect(layout.hand[i].x - layout.hand[i - 1].x - (layout.handWidth - 46)).toBeGreaterThan(20);
    }
  });
  it('紧凑横屏使用8px起始留白和210px控制栏，场上单位保持竖卡纵横比，520px以上恢复桌面', () => {
    const l = computeLayout(844, 390, 5);
    expect(l.hud.height).toBe(8); expect(l.width - l.handZone.width).toBe(210);
    expect(l.heroRadius).toBeGreaterThanOrEqual(26); expect(l.heroRadius).toBeLessThanOrEqual(30);
    expect(l.unitHeight).toBeGreaterThanOrEqual(80);
    expect(l.unitHeight / l.unitWidth).toBeGreaterThanOrEqual(1.18);
    for (const [w, h] of [[844, 390], [667, 375], [932, 430], [1024, 520]]) {
      const compact = computeLayout(w, h, 8, { top: 0, bottom: 21, left: 44, right: 44 });
      expect(compact.unitHeight / compact.unitWidth, `${w}x${h}`).toBeGreaterThanOrEqual(1.18);
      expect(compact.unitHeight, `${w}x${h}`).toBeGreaterThan(compact.unitWidth);
    }
    expect(computeLayout(844, 521).compactLandscape).toBe(false);
  });
  it('横屏英雄状态、费用圆标和二阶段提示均位于安全区内并避开控制区', () => {
    for (const [w, h] of [[844, 390], [667, 375], [932, 430]]) for (const safe of [{ top: 0, bottom: 0, left: 0, right: 0 }, { top: 10, bottom: 21, left: 44, right: 44 }]) {
      const l = computeLayout(w, h, 5, safe);
      const powerX = l.enemyHero.x + l.heroRadius + 40;
      expect(powerX + 25 + 10.75).toBeLessThanOrEqual(l.width - safe.right / l.scale);
      expect(l.enemyHero.y - l.heroRadius - 16).toBeGreaterThan(l.hud.height);
      expect(l.enemyHero.y + l.heroRadius + 28 + 17 + 6).toBeLessThan(l.controls.y);
    }
  });
  it('桌面两处装置位于战场边缘，全部手牌数量均保持独立命中区', () => {
    for (const [w, h] of [[1280, 800], [760, 700], [1920, 1080]]) for (let count = 1; count <= 8; count++) {
      const l = computeLayout(w, h, count);
      expect(l.gadgets.map(g => [g.width, g.height])).toEqual([[64, 64], [72, 52]]);
      for (const pose of l.hand) for (const g of l.gadgets) expect(intersects(centered(pose, l.handWidth + 40, l.handHeight + 40), g)).toBe(false);
    }
  });
  it('拒绝无效外部尺寸与安全区，保留空手牌和八张上限', () => {
    expect(() => computeLayout(0, 844)).toThrow(RangeError); expect(() => computeLayout(NaN, 844)).toThrow(RangeError);
    expect(() => computeLayout(390, 844, 5, { top: NaN, bottom: 0, left: 0, right: 0 })).toThrow(RangeError);
    expect(computeLayout(390, 844, 0).hand).toHaveLength(0); expect(computeLayout(390, 844, 30).hand).toHaveLength(8);
  });
  it('桌面右侧英雄区域可以接收法术，手牌区仍可取消', () => {
    const l = computeLayout(1280, 700, 8);
    expect(isHandCancelPoint(l, l.playerHero)).toBe(false);
    expect(isHandCancelPoint(l, { x: l.center.x, y: l.playThreshold + 10 })).toBe(true);
  });
  it('跨层回归守卫：竖屏 Safari/SE/PWA 与横屏满态状态条均与画布牌堆/英雄/敌方嘲讽保持 >= 8px 安全间距', () => {
    // 竖屏：DOM 状态条底沿（8 + 52 + 20 = 80px）与右侧结算提示底沿（8 + 50 + 24 = 82px）严格高于敌方冷却标签与抽/弃牌堆角标
    for (const [w, h] of [[390, 664], [375, 667], [390, 844]] as const) {
      const l = computeLayout(w, h, 8);
      const statusStripBottom = 80;
      const battleStatusBottom = 82;
      const enemyCooldownTop = (l.enemyHero.y - l.heroRadius - 18) * l.scale;
      const discardBadgeTop = (l.discardPile.y - 8) * l.scale;
      const drawBadgeTop = (l.drawPile.y - 8) * l.scale;
      expect(enemyCooldownTop - statusStripBottom, `${w}x${h} enemyCooldown`).toBeGreaterThanOrEqual(8);
      expect(discardBadgeTop - statusStripBottom, `${w}x${h} discardBadge`).toBeGreaterThanOrEqual(8);
      expect(enemyCooldownTop - battleStatusBottom, `${w}x${h} battleStatus vs enemyCooldown`).toBeGreaterThanOrEqual(8);
      expect(drawBadgeTop - battleStatusBottom, `${w}x${h} battleStatus vs drawBadge`).toBeGreaterThanOrEqual(8);
    }
    // 横屏：DOM 状态条底沿（6 + 0 + 18 = 24px）严格高于敌方前排嘲讽盾尖（topPeak ≈ -h/2 - 10）
    for (const [w, h] of [[844, 390], [667, 375], [932, 430]] as const) {
      const l = computeLayout(w, h, 8);
      const statusStripBottom = 24;
      const enemyTauntTop = (l.enemySlots[0].y - l.unitHeight / 2 - 10) * l.scale;
      expect(enemyTauntTop - statusStripBottom, `${w}x${h} enemyTauntTop`).toBeGreaterThanOrEqual(8);
    }
  });
  it('手牌纵横比守卫：手机 Safari 浏览器栏、SE、PWA、横屏与桌面均保持标准竖卡比例，绝不压扁成方卡', () => {
    for (const [w, h, safe] of [
      [390, 664, { top: 0, bottom: 0, left: 0, right: 0 }],
      [393, 659, { top: 0, bottom: 0, left: 0, right: 0 }],
      [375, 667, { top: 0, bottom: 0, left: 0, right: 0 }],
      [360, 640, { top: 0, bottom: 0, left: 0, right: 0 }],
      [390, 740, { top: 0, bottom: 0, left: 0, right: 0 }],
      [390, 844, { top: 59, bottom: 34, left: 0, right: 0 }],
      [430, 932, { top: 59, bottom: 34, left: 0, right: 0 }],
      [320, 700, { top: 59, bottom: 34, left: 0, right: 0 }],
      [667, 375, { top: 0, bottom: 21, left: 44, right: 44 }],
      [844, 390, { top: 0, bottom: 21, left: 44, right: 44 }],
      [1280, 800, { top: 0, bottom: 0, left: 0, right: 0 }],
    ] as const) {
      const l = computeLayout(w, h, 8, safe);
      const ratio = l.handHeight / l.handWidth;
      expect(ratio, `${w}x${h} handRatio`).toBeGreaterThanOrEqual(l.compactLandscape ? 1.3 : 1.38);
      if (l.portrait && safe.top === 0) {
        expect(l.handHeight, `${w}x${h} portrait safari handHeight`).toBeGreaterThanOrEqual(118);
      }
    }
  });
});

it('intent and piles avoid phase labels and hero names in compact landscape', () => {
  for (const [w, h] of [[844,390],[667,375],[932,430],[1280,800]]) {
    const l = computeLayout(w,h,8,{ top:0,bottom:21,left:59,right:59 });
    const phaseCaption = centered({ x:l.enemyHero.x, y:l.enemyHero.y+l.heroRadius+45 },80,12);
    const playerName = centered({ x:l.playerHero.x, y:l.playerHero.y-l.heroRadius-11 },90,14);
    for (const rect of [l.enemyIntent,l.drawPile,l.discardPile]) {
      expect(intersects(rect, phaseCaption)).toBe(false); expect(intersects(rect, playerName)).toBe(false);
    }
  }
});

it.each([[1280, 800], [390, 844], [320, 700], [844, 390], [667, 375]])('%i×%i 算力 10/10 与两排晶体居中且互不重叠', (width, height) => {
  const c = computeLayout(width, height).controls;
  const { number, radius, crystals } = computeEnergyTrayGeometry(c);
  const top = crystals[0].y - radius - (c.y + 42);
  expect(top).toBeGreaterThanOrEqual(4);
  expect(top).toBeCloseTo(c.y + c.height - 2 - crystals[5].y - radius);
  expect(number.y).toBeCloseTo((crystals[0].y + crystals[5].y) / 2);
  expect(number.x - number.slotWidth / 2 - c.x).toBeCloseTo(c.x + c.width - crystals[4].x - radius);
  expect('10/10'.length * number.size * .6).toBeLessThanOrEqual(number.slotWidth);
  expect(crystals[0].x - radius - number.x - number.slotWidth / 2).toBeGreaterThanOrEqual(6);
  for (const [i, point] of crystals.entries()) for (const other of crystals.slice(0, i)) {
    expect(Math.hypot(point.x - other.x, point.y - other.y)).toBeGreaterThanOrEqual(2 * radius + 1.99);
  }
});

it('横屏快捷按钮按手牌区上沿和安全区收纳，手牌数量变化时托盘稳定', () => {
  for (const [w, h, side, bottom, direct] of [
    [667, 375, 0, 21, true], [844, 390, 44, 21, true], [812, 375, 44, 21, true],
    [640, 360, 0, 0, false], [600, 348, 0, 0, false], [740, 339, 0, 0, false],
  ] as const) {
    for (const count of [0, 1, 8]) {
      const layout = computeLayout(w, h, count, { top: 0, bottom, left: side, right: side });
      expect(canExpandBattleShortcuts(layout), w + '×' + h).toBe(direct);
    }
  }
});
