/** 布局坐标为逻辑像素；安全区输入为画布内的 CSS 像素。 */
export interface Point { x: number; y: number }
export interface Rect extends Point { width: number; height: number }
export interface CardPlacement extends Point { rotation: number; scale: number }
export type SafeInsets = { top: number; bottom: number; left: number; right: number };
export interface BoardLayout {
  width: number; height: number; scale: number; portrait: boolean; compactLandscape: boolean; safeInsets: SafeInsets;
  hud: Rect; controls: Rect; gadgets: Rect[]; handZone: Rect; playThreshold: number;
  enemyHero: Point; playerHero: Point; heroRadius: number; heroPower: Point;
  drawPile: Rect; discardPile: Rect; enemyIntent: Rect;
  enemySlots: Point[]; playerSlots: Point[];
  unitWidth: number; unitHeight: number; handWidth: number; handHeight: number;
  hand: CardPlacement[]; center: Point;
}
/** 七枚 28px 按钮，另计六处间距、托盘内边和边框。按手牌区留白判断，抽牌时保持位置稳定。 */
export function canExpandBattleShortcuts(layout: BoardLayout) {
  const trayHeight = 7 * 28 + 6 * 2 + 2 * 4;
  const available = layout.handZone.y * layout.scale - Math.max(6, layout.safeInsets.top);
  return layout.compactLandscape && layout.height * layout.scale >= 340 && available >= trayHeight + 14;
}

/** 星盘用 CSS 像素保持固定触控面积。手牌和 DOM 共用同一尺寸，缩放时仍留有间隔。 */
export const ADVISOR_HIT_SIZE = 40;
export const ADVISOR_HERO_GAP = 10;
export function badgePosition(l: BoardLayout): Point {
  const gap = l.portrait ? 12 : ADVISOR_HERO_GAP;
  const x = (l.playerHero.x - l.heroRadius) * l.scale - ADVISOR_HIT_SIZE / 2 - gap;
  let y = Math.round(l.playerHero.y * l.scale);
  if (l.portrait) {
    // 护甲随画布缩放，星盘保持 40px 触区。给盾尖和星盘外环留 4px，避免获得护甲时按钮跳动。
    const armorTop = (l.playerHero.y + l.heroRadius + 8 - 17 * .84) * l.scale;
    const dialRadius = ADVISOR_HIT_SIZE / 2 - 3;
    y = Math.min(y, Math.floor(armorTop - dialRadius - 4));
  }
  return { x: Math.max(l.safeInsets.left + ADVISOR_HIT_SIZE / 2, Math.round(x)), y };
}

export function computeLayout(width: number, height: number, handCount = 8,
  safeInsets: SafeInsets = { top: 0, bottom: 0, left: 0, right: 0 }): BoardLayout {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 ||
    [safeInsets.top, safeInsets.bottom, safeInsets.left, safeInsets.right].some(n => !Number.isFinite(n) || n < 0)) {
    throw new RangeError('Board dimensions and safe insets must be finite and valid');
  }
  const compactLandscape = width > height && height <= 520;
  const portrait = !compactLandscape && (width < height || width < 760);
  // 顶部两行 HUD 使用 CSS 像素。竖屏扣除 HUD 和安全区后，给两名英雄、两排随从
  // 和完整手牌至少留出 620 个逻辑像素。空间不足时等比缩放战场。
  const portraitTop = Math.max(8, safeInsets.top) + 82;
  const portraitBody = Math.max(1, height - portraitTop - safeInsets.bottom);
  const scale = compactLandscape ? Math.min(1, width / 600, height / 360)
    : Math.min(1, width / 320, portrait ? portraitBody / 620 : height / 700);
  const w = width / scale, h = height / scale;
  const left = Math.ceil(safeInsets.left / scale), right = Math.ceil(safeInsets.right / scale);
  const bottomSafe = Math.ceil(safeInsets.bottom / scale);
  const top = compactLandscape
    ? Math.max(8, Math.ceil(safeInsets.top / scale) + 4)
    : portrait
      ? Math.ceil(portraitTop / scale)
      : Math.max(56, Math.ceil(safeInsets.top / scale) + 46);
  // 横屏顶部为状态徽章（压测/护甲/连击就绪，底沿 24px）预留独立行道，确保与敌方前排嘲讽盾尖保持 >= 8px 间距。
  const landscapeEnemyTop = compactLandscape ? Math.max(42, top + 34) : top;
  const rail = portrait ? 0 : 210;
  const boardRight = w - right - rail, boardWidth = boardRight - left, cx = left + boardWidth / 2;
  const body = h - top - bottomSafe;
  const growth = Math.max(0, Math.min(1, portrait ? (body - 620) / 48 : (h - 700) / 100));
  const slotGap = portrait ? 18 : compactLandscape ? 16 : 22;
  // 横屏的战斗菜单和状态竖排在左侧，留出 58px 侧栏及边距。手牌仍使用完整宽度。
  const hudRail = compactLandscape ? 64 / scale : 0;
  const maxUnitW = (boardWidth - hudRail - (portrait || compactLandscape ? 32 : 192) - 4 * slotGap) / 5;
  // 横屏先确保两排随从获得充裕竖高，再按竖卡纵横比反推宽度，杜绝压扁成横矩形。
  let unitWidth: number, unitHeight: number;
  if (portrait) {
    unitWidth = Math.min(64, maxUnitW);
    unitHeight = unitWidth * 1.35;
  } else if (compactLandscape) {
    const laneBody = h - landscapeEnemyTop - bottomSafe;
    const rawH = Math.min(96, Math.max(80, Math.floor(laneBody * .25)));
    unitWidth = Math.min(Math.floor(rawH / 1.22), maxUnitW);
    unitHeight = Math.min(rawH, Math.floor(unitWidth * 1.42));
  } else {
    // 桌面两排中心相距战场高度的 20%，留出 28px 给徽章和行间距，竖卡等比缩放。
    const maxUnitH = body * .2 - 28;
    unitWidth = Math.min(116, maxUnitW, maxUnitH / 1.25);
    unitHeight = unitWidth * 1.25;
  }
  const heroRadius = portrait ? 29 + growth * 5 : compactLandscape ? Math.max(26, Math.min(30, body * .075)) : 42;
  const enemyY = portrait ? top + heroRadius * 2 + 78 + unitHeight / 2 : compactLandscape ? landscapeEnemyTop + unitHeight / 2 : top + body * .26;
  const playerY = portrait ? Math.max(enemyY + unitHeight + 25, top + body * .46) : compactLandscape ? enemyY + unitHeight + 25 : top + body * .46;
  const heroX = boardRight + (compactLandscape ? 45 : 55);
  // 横屏保留顶部状态文字与技能球外发光的空间，菜单统一停靠左侧。
  const enemyHero = { x: portrait ? cx : heroX, y: top + heroRadius + (compactLandscape ? 28 : 24) };
  const playerHero = { x: portrait ? cx - 64 : heroX,
    y: portrait ? playerY + unitHeight / 2 + heroRadius + 36 : compactLandscape ? h - bottomSafe - heroRadius - 30 : top + body * .77 };
  const controls = portrait
    ? { x: w - right - Math.min(130, boardWidth * .34) - 12, y: playerHero.y - 32, width: Math.min(130, boardWidth * .34), height: 76 }
    : { x: boardRight + 10, y: compactLandscape ? (enemyHero.y + 72 + playerHero.y - 138) / 2 : h * .47,
      width: compactLandscape ? 140 : rail - 24, height: compactLandscape ? 74 : 116 };
  if (compactLandscape) controls.y = Math.max(controls.y, enemyHero.y + heroRadius + 84);
  // 以 92 × 134 牌框为基准，在英雄和操作区下方为旋转、描边与扇形弧度预留空间。
  const portraitHandFloor = Math.max(playerHero.y + heroRadius + 26, controls.y + controls.height, playerHero.y + 41);
  const portraitHandAvail = Math.floor((h - bottomSafe - 16 - 10 - 11.6 - portraitHandFloor) / 1.022);
  const handHeight = portrait
    ? Math.max(84, Math.min((82 + growth * 10) * 134 / 92, portraitHandAvail))
    : compactLandscape
      ? Math.min(116, Math.max(84, Math.floor(h - bottomSafe - (playerY + unitHeight / 2 + 12) - 28)))
      : 148 + growth * 44;
  const handWidth = portrait ? handHeight * 92 / 134 : compactLandscape ? 74 : 105 + growth * 31;
  const count = Math.max(0, Math.min(8, Math.trunc(handCount)));
  const rot = compactLandscape ? .045 : .065;
  // 手牌旋转后上角会超出原矩形。给右侧星盘和卡牌描边预留空间，少量手牌维持原有间距。
  const halfExtent = Math.cos(rot) * (handWidth / 2 + 10 / scale) + Math.sin(rot) * (handHeight / 2 + 7);
  const portraitHalfExtent = Math.cos(rot) * (handWidth / 2 + 10) + Math.sin(rot) * (handHeight / 2 + 7);
  const halfSpan = portrait ? Math.min((boardWidth - handWidth - 32) / 2, boardWidth / 2 - portraitHalfExtent)
    : heroX - heroRadius - (ADVISOR_HIT_SIZE + ADVISOR_HERO_GAP + 1) / scale - cx - halfExtent;
  const span = Math.max(0, Math.min(halfSpan * 2, (count - 1) * (portrait ? 94 : compactLandscape ? 84 : 146)));
  // 紧凑横屏适当放宽底部留白至 12px，避免旋转手牌底角外羽化光效贴边裁切。
  const handY = h - bottomSafe - handHeight / 2 - (portrait ? 16 : compactLandscape ? 12 : 24);
  const hand = Array.from({ length: count }, (_, i) => {
    const t = count <= 1 ? 0 : i / (count - 1) * 2 - 1;
    const arc = compactLandscape ? 5 : 10;
    return { x: cx + t * span / 2, y: handY - t * t * arc, rotation: t * rot, scale: 1 };
  });
  const slots = (y: number) => Array.from({ length: 5 }, (_, i) => ({ x: cx + hudRail / 2 + (i - 2) * (unitWidth + slotGap), y }));
  // 装置嵌入桌面两侧留白，移动设备完整让出战场区域。
  const gadgets: Rect[] = portrait || compactLandscape ? [] : [
    { x: left + 16, y: top + body * .46 - 32, width: 64, height: 64 },
    { x: boardRight - 88, y: top + body * .46 - 26, width: 72, height: 52 },
  ];
  const pileWidth = portrait ? 40 : compactLandscape ? 38 : 52, pileHeight = compactLandscape ? 34 : 48;
  const pileY = compactLandscape ? enemyHero.y + heroRadius + 34 : portrait ? enemyHero.y : top + body * .36;
  const drawPile = { x: compactLandscape ? boardRight + 160 : w - right - pileWidth - (portrait ? 10 : 16), y: pileY - pileHeight / 2, width: pileWidth, height: pileHeight };
  const desktopDiscardY = Math.min(h - bottomSafe - pileHeight - 10, Math.max(playerHero.y + 44, top + body * .92 - pileHeight / 2));
  const discardPile = { x: portrait ? left + 10 : compactLandscape ? w - right - pileWidth - 10 : drawPile.x,
    y: portrait ? drawPile.y : compactLandscape ? controls.y + 20 : desktopDiscardY, width: pileWidth, height: pileHeight };
  const enemyIntent = { x: portrait ? left + 12 : boardRight + 10,
    y: enemyHero.y + heroRadius + (portrait ? 17 : compactLandscape ? 54 : 56), width: portrait ? Math.min(110, enemyHero.x - heroRadius - left - 30) : compactLandscape ? 132 : 160, height: 24 };
  const handTop = handY - handHeight / 2 - 14;
  return { width: w, height: h, scale, portrait, compactLandscape, safeInsets: { ...safeInsets }, gadgets,
    drawPile, discardPile, enemyIntent,
    hud: { x: 0, y: 0, width: w, height: top }, controls,
    handZone: { x: left, y: handTop, width: boardWidth, height: h - bottomSafe - handTop },
    playThreshold: handTop - 16, enemyHero, playerHero, heroRadius,
    heroPower: { x: playerHero.x + heroRadius + 40, y: playerHero.y },
    enemySlots: slots(enemyY), playerSlots: slots(playerY), unitWidth, unitHeight, handWidth, handHeight, hand,
    center: { x: cx, y: (enemyY + playerY) / 2 } };
}
/** 正常与消耗预览复用同一组晶体中心。数字槽为五个等宽字符（10/10）保留空间。 */
export function computeEnergyTrayGeometry(c: Rect) {
  const mobile = c.width <= 140;
  const padX = mobile ? 8 : 12, slotWidth = mobile ? 32 : 38;
  const trayTop = c.y + 42, trayBottom = c.y + c.height - 2;
  const cy = (trayTop + trayBottom) / 2;
  const left = c.x + padX + slotWidth + (mobile ? 7 : 10), right = c.x + c.width - padX;
  // 五列四段间隙至少 2px。两行以托盘中线为轴，紧凑屏仍留出上下边距。
  const radius = Math.min(mobile ? 5 : 8, (right - left - 8) / 10, (trayBottom - trayTop - 12) / 4);
  const halfPitch = radius + (mobile ? 1.5 : 4);
  const step = (right - left - 2 * radius) / 4;
  const crystals = Array.from({ length: 10 }, (_, i) => ({
    x: left + radius + (i % 5) * step, y: cy + (i < 5 ? -halfPitch : halfPitch),
  }));
  return { radius, crystals, number: { x: c.x + padX + slotWidth / 2, y: cy, size: mobile ? 10.5 : 12, slotWidth } };
}

export function contains(rect: Rect, point: Point): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
}
export function isHandCancelPoint(layout: BoardLayout, point: Point): boolean {
  return point.y >= layout.playThreshold && point.x >= layout.handZone.x && point.x < layout.handZone.x + layout.handZone.width;
}
/** 炉石式动态居中站位：1/3/5 个随从中心精准对齐五槽底座，2/4 个随从居中对称排布。 */
export function centeredUnitPositions(slots: readonly Point[], count: number): Point[] {
  const n = Math.max(0, Math.min(slots.length, Math.trunc(count)));
  if (n === 0 || slots.length === 0) return [];
  const cx = slots[Math.floor(slots.length / 2)].x;
  const y = slots[0].y;
  const step = slots.length > 1 ? slots[1].x - slots[0].x : 0;
  return Array.from({ length: n }, (_, i) => ({
    x: cx + (i - (n - 1) / 2) * step,
    y,
  }));
}
/** 己方英雄技能长按划选快捷「施放」按钮的逻辑坐标，确保三端视口与安全区内完整不裁切。 */
/** 拖拽随从实时插队时计算已有随从向两侧让位后的目标坐标与插入位中心。 */
export function partedUnitPositions(slots: readonly Point[], count: number, insertIndex: number): { unitPositions: Point[]; insertPoint: Point } {
  const n = Math.max(0, Math.min(slots.length - 1, Math.trunc(count)));
  const clamped = Math.max(0, Math.min(n, Math.trunc(insertIndex)));
  const preview = centeredUnitPositions(slots, n + 1);
  const unitPositions: Point[] = [];
  for (let i = 0; i < n; i++) unitPositions.push(preview[i < clamped ? i : i + 1]);
  return { unitPositions, insertPoint: preview[clamped] ?? slots[Math.floor(slots.length / 2)] };
}
