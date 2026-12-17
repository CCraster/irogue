import { Application, Assets, Container, Graphics, Sprite, Text, Texture, TextureSource, type Renderer, type Ticker } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedSound, SoundEngine } from '../Sound';
import { voiceLineByText } from '../VoicePlayer';
import * as forecasts from '../BattlePreview';
import { Effects } from '../Effects';
import { Gadgets } from '../Gadgets';
import { HeroView } from '../HeroView';
import { createBattle, reduceBattle } from '../../engine/reducer';
import { ENCOUNTERS } from '../../engine/encounters';
import { createPuzzle, PUZZLES } from '../../engine/puzzles';
import { CARDS_BY_ID } from '../../engine/cards';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { TITANIUM_BRONZE_TOKENS } from '../../themeTokens';
import { CardSprite } from '../CardSprite';
import { BoardApp, DEBUG_FX_KINDS, type BoardCallbacks } from '../BoardApp';
import { mockTextMetrics, renderer } from './fixtures';
// 仅使用 Assets 的单 URL 重载，保留真实共享对象供模块读取。
const assets: { get: (url: string) => unknown; load: (url: string) => Promise<unknown> } = Assets;
class Element extends EventTarget {
  style = { touchAction: '', cssText: '', display: '', cursor: '' }; children: Element[] = []; captures = new Set<number>();
  clientWidth = 390; clientHeight = 844; textContent = ''; parent?: Element;
  setAttribute = vi.fn();
  appendChild(child: Element) { this.children.push(child); child.parent = this; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
  setPointerCapture(id: number) { this.captures.add(id); }
  releasePointerCapture(id: number) { this.captures.delete(id); }
  hasPointerCapture(id: number) { return this.captures.has(id); }
}
let canvas: Element, host: Element, doc: EventTarget & { hidden: boolean }, board: BoardApp | undefined;
let ticks: Set<(ticker: Ticker) => void>;
const disconnect = vi.fn();
function pointer(type: string, x: number, y: number, extra = {}) {
  const event = new Event(type, { cancelable: true }); Object.assign(event, { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, clientX: x, clientY: y }, extra); canvas.dispatchEvent(event);
}
async function advance(ms: number) { for (let i = 0; i < ms; i += 16) { for (const tick of ticks) tick({ deltaMS: 16 } as Ticker); await Promise.resolve(); } }
async function setup(callbacks: BoardCallbacks = {}) {
  board = await BoardApp.create(host as unknown as HTMLElement, { callbacks });
  const state = createBattle(ENCOUNTERS[0]).state;
  state.player.hand = [{ uid: 'card', defId: 'spell_draw_2', upgraded: true }]; state.player.energy = 1;
  board.syncState(state, theme); return { board, state };
}
beforeEach(() => {
  mockTextMetrics(); ticks = new Set(); canvas = new Element(); host = new Element();
  doc = Object.assign(new EventTarget(), { hidden: false, createElement: () => new Element(), querySelector: () => null });
  vi.stubGlobal('document', doc); vi.stubGlobal('window', Object.assign(new EventTarget(), { devicePixelRatio: 3 }));
  disconnect.mockClear(); vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); disconnect = disconnect; });
  vi.spyOn(assets, 'get').mockReturnValue(undefined); vi.spyOn(assets, 'load').mockRejectedValue(new Error('offline')); vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(Application.prototype, 'init').mockImplementation(async function (this: Application) {
    const screen = { width: 390, height: 844 };
    const fakeRenderer = { canvas, screen, generateTexture: renderer.generateTexture, resolution: 2, destroy: vi.fn(),
      resize: vi.fn((w: number, h: number, resolution: number) => { screen.width = w; screen.height = h; fakeRenderer.resolution = resolution; }) };
    this.renderer = fakeRenderer as unknown as Renderer;
    Object.assign(this, { ticker: { add: (f: (t: Ticker) => void) => ticks.add(f), remove: (f: (t: Ticker) => void) => ticks.delete(f) }, start: vi.fn(), stop: vi.fn() });
  });
  vi.spyOn(Application.prototype, 'destroy').mockImplementation(function (this: Application) { this.stage.destroy({ children: true }); this.renderer?.destroy(); canvas.remove(); });
});
afterEach(async () => { board?.destroy(); board = undefined; await Promise.resolve(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('战场系统播报', () => {
  it.each(['touch', 'mouse'])('%s 轻点不可用手牌时：触控静默看预览，鼠标提示算力不足并保留预览', async pointerType => {
    const onRejectHint = vi.fn(), { board, state } = await setup({ onRejectHint });
    state.player.energy = 0; board.syncState(state, theme);
    const speak = vi.spyOn(board.sound, 'playSystemPrompt'), p = board.layout.hand[0];
    const tap = () => { pointer('pointerdown', p.x, p.y, { pointerType }); pointer('pointerup', p.x, p.y, { pointerType }); };
    tap();
    expect(board.getActivePreview()).toMatchObject({ pinned: true });
    if (pointerType === 'touch') {
      expect(onRejectHint).not.toHaveBeenCalled();
      expect(speak).not.toHaveBeenCalled();
      tap(); expect(board.getActivePreview()).toBeNull();
      // 触控实际把不可用手牌拖入出牌区才触发算力不足提示。
      pointer('pointerdown', p.x, p.y, { pointerType: 'touch' });
      pointer('pointermove', board.layout.center.x, board.layout.playThreshold - 40, { pointerType: 'touch' });
      pointer('pointerup', board.layout.center.x, board.layout.playThreshold - 40, { pointerType: 'touch' });
      expect(onRejectHint).toHaveBeenCalledWith('算力不足');
      expect(speak.mock.calls).toEqual([['算力不足']]);
    } else {
      expect(onRejectHint).toHaveBeenCalledWith('算力不足');
      expect(speak.mock.calls).toEqual([['算力不足']]);
    }
  });

  it('悬停技能球只看说明，点击已使用的技能才播报', async () => {
    const { board, state } = await setup();
    state.player.heroPowerUsedThisTurn = true; state.player.energy = 10; board.syncState(state, theme);
    const speak = vi.spyOn(board.sound, 'playSystemPrompt'), p = board.layout.heroPower;
    pointer('pointermove', p.x, p.y); expect(speak).not.toHaveBeenCalled();
    pointer('pointerdown', p.x, p.y); pointer('pointerup', p.x, p.y);
    expect(speak.mock.calls).toEqual([['本回合已使用']]);
    expect(board.getActivePreview()).toMatchObject({ reason: '本回合已使用' });
  });

  it.each(['点选', '拖放'])('%s 指向操作全程静默，选错目标时播报具体原因', async mode => {
    const onRejectHint = vi.fn(), onAction = vi.fn(), { board, state } = await duel({ onRejectHint, onAction });
    state.player.hand = [{ uid: 'freeze', defId: 'spell_freeze_dmg_2' }]; board.syncState(state, theme);
    const speak = vi.spyOn(board.sound, 'playSystemPrompt'), p = board.layout.hand[0], hero = board.layout.enemyHero;
    if (mode === '点选') {
      expect(board.armHandCard('freeze')).toBe(true);
      pointer('pointerdown', hero.x, hero.y);
    } else {
      pointer('pointerdown', p.x, p.y); pointer('pointermove', p.x, p.y - 90);
    }
    pointer('pointermove', hero.x, hero.y); pointer('pointerup', hero.x, hero.y);
    expect(speak.mock.calls).toEqual([['只能选择敌方节点作为目标']]);
    expect(onRejectHint).toHaveBeenCalledWith('只能选择敌方节点作为目标');
    expect(onAction).not.toHaveBeenCalled();
  });

  it('非指向牌和指向牌点击空白取消均无额外播报', async () => {
    const { board, state } = await setup(), speak = vi.spyOn(board.sound, 'playSystemPrompt');
    const p = board.layout.hand[0];
    pointer('pointerdown', p.x, p.y); pointer('pointerup', p.x, p.y);
    expect(speak).not.toHaveBeenCalled();
    board.cancelAiming();
    state.player.energy = 10; state.player.hand = [{ uid: 'bolt', defId: 'spell_dmg_1_2' }]; board.syncState(state, theme);
    expect(board.armHandCard('bolt')).toBe(true);
    const blank = board.layout.center;
    pointer('pointerdown', blank.x, blank.y); pointer('pointerup', blank.x, blank.y);
    expect(speak).not.toHaveBeenCalled();
  });
});

describe('棋盘输入与生命周期', () => {
  it('卡图失败仍能 ready；悬停报告升级状态和实际费用，拖动清除预览', async () => {
    const onHoverPreview = vi.fn(), { board } = await setup({ onHoverPreview }); const p = board.layout.hand[0];
    const hand = descendants(board.app.stage).find(c => c instanceof CardSprite && c.options.mode === 'hand')!;
    expect(descendants(hand).some(c => c instanceof Text && c.text === '1' && c.style.fill === 0x72ffab)).toBe(true);
    pointer('pointermove', p.x, p.y); expect(onHoverPreview).toHaveBeenLastCalledWith(expect.objectContaining({ defId: 'spell_draw_2', upgraded: true, cost: 1 }));
    pointer('pointerdown', p.x, p.y); pointer('pointermove', p.x, p.y - 80); expect(onHoverPreview).toHaveBeenLastCalledWith(null);
    pointer('pointercancel', p.x, p.y); expect(canvas.captures.size).toBe(0);
  });
  it('悬停只修改目标，逐帧平滑放大；相邻卡让位，取消拖拽后平滑归位', async () => {
    const onHoverPreview = vi.fn(), { board, state } = await setup({ onHoverPreview });
    state.player.hand = Array.from({ length: 5 }, (_, i) => ({ uid: `card${i}`, defId: 'spell_draw_2', upgraded: true }));
    board.syncState(state, theme);
    const collect = (root: Container): CardSprite[] => root.children.flatMap(c => c instanceof CardSprite ? [c] : c instanceof Container ? collect(c) : []);
    const hands = collect(board.app.stage).filter(c => c.options.mode === 'hand');
    const poses = board.layout.hand, p = poses[2], active = hands[2];
    pointer('pointermove', p.x, p.y);
    expect(hands.map(h => h.hoverRim?.visible)).toEqual([false, false, true, false, false]);
    expect(active.y).toBe(p.y); expect(active.scale.x).toBe(1);
    expect(onHoverPreview).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'hand', x: p.x, y: p.y - 34 - board.layout.handHeight * .59 }));
    await advance(16); expect(active.y).toBeLessThan(p.y); expect(active.y).toBeGreaterThan(p.y - 34);
    expect(hands[1].x).toBeLessThan(poses[1].x); expect(hands[3].x).toBeGreaterThan(poses[3].x);
    await advance(112); expect(active.scale.x).toBeGreaterThan(1.18);
    await advance(688); expect(active.y).toBeCloseTo(p.y - 34, 2); expect(active.scale.x).toBeCloseTo(1.18, 3);
    pointer('pointerdown', p.x, p.y - 34); pointer('pointermove', p.x + 30, p.y - 90);
    const draggedY = active.y; pointer('pointercancel', p.x + 30, p.y - 90);
    expect(active.hoverRim?.visible).toBe(false);
    expect(active.y).toBe(draggedY); await advance(800);
    expect(active.y).toBeCloseTo(p.y, 2); expect(active.scale.x).toBeCloseTo(1, 3);
  });
  it('悬停锚点包含画布视口偏移，机关悬停使用 pointer 光标', async () => {
    const onHoverPreview = vi.fn(), { board } = await setup({ onHoverPreview });
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 30, top: 20, width: 390, height: 844 });
    const p = board.layout.hand[0]; pointer('pointermove', p.x + 30, p.y + 20);
    expect(onHoverPreview).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'hand', x: p.x + 30, y: p.y - 34 - board.layout.handHeight * .59 + 20 }));
    host.clientWidth = canvas.clientWidth = 1280; host.clientHeight = canvas.clientHeight = 800; board.setSafeInsets({ top: 0, bottom: 0, left: 0, right: 0 });
    vi.mocked(canvas.getBoundingClientRect).mockReturnValue({ left: 0, top: 0, width: 1280, height: 800 });
    const g = board.layout.gadgets[0]; pointer('pointermove', g.x + 35, g.y + 25); expect(canvas.style.cursor).toBe('pointer');
  });
  it('机关点击与出牌分离；算力不足即时提示并拒绝动作', async () => {
    const onAction = vi.fn(), onRejectHint = vi.fn(), { board, state } = await setup({ onAction, onRejectHint });
    host.clientWidth = canvas.clientWidth = 1280; host.clientHeight = canvas.clientHeight = 800; board.setSafeInsets({ top: 0, bottom: 0, left: 0, right: 0 });
    const play = vi.spyOn(board.sound, 'play');
    for (const g of board.layout.gadgets) { pointer('pointerdown', g.x + 8, g.y + 8); pointer('pointerup', g.x + 8, g.y + 8); }
    expect(onAction).not.toHaveBeenCalled(); expect(play.mock.calls.map(c => c[0])).toEqual(['gadgetFan', 'gadgetScope']);
    state.player.energy = 0; board.syncState(state, theme); const p = board.layout.hand[0];
    pointer('pointerdown', p.x, p.y); pointer('pointerup', p.x, p.y); expect(onRejectHint).toHaveBeenCalledWith('算力不足'); expect(onAction).not.toHaveBeenCalled();
  });
  it('运行时画质切换限制像素比；重复设置不重新生成静态纹理', async () => {
    const { board } = await setup(); const generate = vi.spyOn(board.app.renderer, 'generateTexture');
    board.setVisualOptions({ quality: 'eco', screenShake: false, speedMultiplier: 1.5 }); expect(board.app.renderer.resolution).toBe(1.5);
    const count = generate.mock.calls.length; board.setVisualOptions({ quality: 'eco' }); await advance(100); expect(generate).toHaveBeenCalledTimes(count);
    board.setVisualOptions({ quality: 'high' }); expect(board.app.renderer.resolution).toBe(2);
  });
  it('context loss 取消动画并停止 ticker；恢复最终状态，destroy 移除全部监听', async () => {
    const { board, state } = await setup(), remove = vi.spyOn(canvas, 'removeEventListener');
    const final = structuredClone(state); final.player.energy = 0;
    const job = board.playEvents([{ type: 'TURN_START', side: 'player', turn: 2, energy: 0, maxEnergy: 2, lockedEnergy: 0 }], final);
    await advance(32); const lost = new Event('webglcontextlost', { cancelable: true }); canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true); expect(board.app.stop).toHaveBeenCalled();
    canvas.dispatchEvent(new Event('webglcontextrestored')); await job; expect(board.app.start).toHaveBeenCalled();
    board.destroy(); expect(disconnect).toHaveBeenCalledOnce(); expect(ticks.size).toBe(0);
    expect(remove.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining(['webglcontextlost', 'webglcontextrestored', 'pointerdown', 'pointermove', 'pointerup', 'contextmenu']));
    const starts = vi.mocked(board.app.start).mock.calls.length; canvas.dispatchEvent(new Event('webglcontextrestored')); doc.dispatchEvent(new Event('visibilitychange')); expect(board.app.start).toHaveBeenCalledTimes(starts);
  });
  it('事件推送战斗摘要；后台停 ticker，前台恢复', async () => {
    const onCombatLog = vi.fn(), { board, state } = await setup({ onCombatLog });
    const job = board.playEvents([{ type: 'DAMAGE_DEALT', target: { kind: 'hero', side: 'enemy' }, amount: 4, source: 'test', remainingHp: 10 }, { type: 'RELIC_TRIGGERED', relicId: 'relic_end_turn_buff' }], state);
    await advance(600); await job;
    expect(onCombatLog).toHaveBeenCalledWith({ side: 'enemy', text: '敌方首领 受到 4 点伤害' }); expect(onCombatLog).toHaveBeenCalledWith(expect.objectContaining({ side: 'player', text: expect.stringContaining('生效') }));
    doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange')); expect(board.app.stop).toHaveBeenCalled(); doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange')); expect(board.app.start).toHaveBeenCalled();
  });
  it('手机扫牌即时预览、跨缝切换、松手钉住；空白清除，键盘接口可环选并清除', async () => {
    const { board, state } = await setup(); state.player.hand = Array.from({ length: 4 }, (_, i) => ({ uid: `c${i}`, defId: i === 2 ? 'spell_draw_2' : 'unit_rush_1_1' }));
    board.syncState(state, theme); const sound = vi.spyOn(board.sound, 'play'), haptic = vi.spyOn(board.sound, 'haptic');
    const cards = descendants(board.app.stage).filter((c): c is CardSprite => c instanceof CardSprite && c.options.mode === 'hand');
    const a = board.layout.hand[0], b = board.layout.hand[2], touch = { pointerType: 'touch' };
    pointer('pointerdown', a.x, a.y, touch); expect(board.getActivePreview()).toMatchObject({ scrubbing: true, defId: 'unit_rush_1_1' });
    pointer('pointermove', b.x, b.y, touch); expect(board.getActivePreview()).toMatchObject({ scrubbing: true, defId: 'spell_draw_2' });
    expect(sound).toHaveBeenLastCalledWith('cardScrub', { pitchIndex: 2 }); expect(haptic).toHaveBeenLastCalledWith('light');
    expect(cards.map(c => c.hoverRim?.visible)).toEqual([false, false, true, false]);
    await advance(600);
    pointer('pointerup', b.x, b.y, touch); expect(board.getActivePreview()).toMatchObject({ pinned: true, defId: 'spell_draw_2' });
    await advance(100);
    expect(cards[2].y).toBeCloseTo(b.y - 34, 2);
    expect(sound.mock.calls.filter(([kind]) => kind === 'cardScrub')).toHaveLength(2);
    pointer('pointerleave', b.x, b.y, touch); expect(board.getActivePreview()?.pinned).toBe(true);
    const snapshot = board.getActivePreview()!; expect(snapshot.kind).toBe('card');
    if (snapshot.kind === 'card') { snapshot.cost = 900; }
    const active = board.getActivePreview(); expect(active?.kind === 'card' ? active.cost : -1).toBe(2);
    pointer('pointerdown', 190, 370, touch); expect(board.getActivePreview()).toBeNull();
    board.selectAdjacentHand(1); expect(board.getActivePreview()).toMatchObject({ pinned: true, defId: 'unit_rush_1_1' });
    board.selectAdjacentHand(-1); board.selectAdjacentHand(-1); expect(board.getActivePreview()).toMatchObject({ kind: 'card', defId: 'spell_draw_2' });
    board.clearPinnedPreview(); expect(board.getActivePreview()).toBeNull();
  });
  it('点击英雄或 Boss 头像只触发台词互动不弹大窗；点击 Boss 技能或意图弹出轻量浮层', async () => {
    const onInspect = vi.fn(), { board } = await setup({ onInspect });
    const boss = board.layout.enemyHero, hero = board.layout.playerHero;
    pointer('pointerdown', boss.x, boss.y); pointer('pointerup', boss.x, boss.y);
    pointer('pointerdown', hero.x, hero.y); pointer('pointerup', hero.x, hero.y);
    expect(onInspect).not.toHaveBeenCalled();
    expect(board.getHeroQuip('enemy')).toBeTruthy();
    expect(board.getHeroQuip('player')).toBeTruthy();
    const powerX = boss.x + board.layout.heroRadius + 40, powerY = boss.y;
    pointer('pointerdown', powerX, powerY); pointer('pointerup', powerX, powerY);
    expect(onInspect).not.toHaveBeenCalled();
    expect(board.getActivePreview()).toMatchObject({ kind: 'boss_skill', source: 'power', pinned: true });
    const intent = board.layout.enemyIntent;
    pointer('pointerdown', intent.x + intent.width / 2, intent.y + intent.height / 2);
    pointer('pointerup', intent.x + intent.width / 2, intent.y + intent.height / 2);
    expect(onInspect).not.toHaveBeenCalled();
    expect(board.getActivePreview()).toMatchObject({ kind: 'boss_skill', source: 'intent', pinned: true });
  });
  it('手机松手钉住高清轻预览，点击画布不会直接打开原理', async () => {
    const onInspect = vi.fn(), { board } = await setup({ onInspect }); const p = board.layout.hand[0], touch = { pointerType: 'touch' };
    pointer('pointerdown', p.x, p.y, touch); pointer('pointerup', p.x, p.y, touch);
    const preview = board.getActivePreview()!; expect(preview.pinned).toBe(true);
    pointer('pointerdown', preview.x, preview.y - 220, touch); pointer('pointerup', preview.x, preview.y - 220, touch);
    expect(onInspect).not.toHaveBeenCalled();
    expect(board.getActivePreview()).toBeNull();
  });
  it('鼠标点击拿起法术后逐帧绘制箭纹；合法目标锁定只响一次，离开后重锁再响', async () => {
    const onAction = vi.fn(), { board, state } = await setup({ onAction }); state.player.hand = [{ uid: 'bolt', defId: 'spell_dmg_1_2' }]; state.player.energy = 10;
    board.syncState(state, theme); const play = vi.spyOn(board.sound, 'play'), p = board.layout.hand[0], enemy = board.layout.enemyHero;
    pointer('pointerdown', p.x, p.y); pointer('pointerup', p.x, p.y);
    const poly = vi.spyOn(Graphics.prototype, 'poly');
    pointer('pointermove', enemy.x + 5, enemy.y + 4); const lockCount = () => play.mock.calls.filter(c => c[0] === 'targetLock').length;
    expect(lockCount()).toBe(0); expect(poly.mock.calls.length).toBeGreaterThanOrEqual(16);
    const before = poly.mock.calls.length; await advance(48); expect(poly.mock.calls.length).toBeGreaterThan(before); expect(lockCount()).toBe(1);
    pointer('pointermove', 195, 370); pointer('pointermove', enemy.x, enemy.y); await advance(48); expect(lockCount()).toBe(1);
    pointer('pointermove', 195, 370); await advance(160); pointer('pointermove', enemy.x, enemy.y); await advance(48); expect(lockCount()).toBe(2);
    pointer('pointerdown', enemy.x, enemy.y); pointer('pointerup', enemy.x, enemy.y);
    expect(onAction).toHaveBeenCalledOnce(); expect(onAction).toHaveBeenCalledWith({ type: 'PLAY_CARD', cardUid: 'bolt', target: { kind: 'hero', side: 'enemy' } });
  });
  it('友方战吼的瞄准和插入位置共同进入动作，随从支持点击拿起攻击', async () => {
    const onAction = vi.fn(), { board, state } = await setup({ onAction }); state.player.energy = 10;
    state.player.hand = [{ uid: 'first', defId: 'unit_rush_1_1' }];
    const summoned = reduceBattle(state, { type: 'PLAY_CARD', cardUid: 'first', position: 0 }).state;
    summoned.player.energy = 10; summoned.player.hand = [{ uid: 'buff', defId: 'unit_onplay_buff_2_2_2' }];
    board.syncState(summoned, theme); const p = board.layout.hand[0], target = board.layout.playerSlots[2];
    pointer('pointerdown', p.x, p.y); pointer('pointerup', p.x, p.y);
    const fill = vi.spyOn(Graphics.prototype, 'fill'); pointer('pointermove', target.x + 4, target.y);
    expect(fill.mock.calls.some(([style]) => typeof style === 'number' ? style === 0x50efad : typeof style === 'object' && style !== null && 'color' in style && style.color === 0x50efad)).toBe(true);
    pointer('pointerdown', target.x + 4, target.y); pointer('pointerup', target.x + 4, target.y);
    expect(onAction).toHaveBeenLastCalledWith({ type: 'PLAY_CARD', cardUid: 'buff', position: 1, target: { kind: 'unit', uid: summoned.player.board[0].uid } });
    board.syncState(summoned, theme); pointer('pointerdown', target.x, target.y); pointer('pointerup', target.x, target.y);
    const enemy = board.layout.enemyHero; pointer('pointermove', enemy.x, enemy.y); pointer('pointerdown', enemy.x, enemy.y); pointer('pointerup', enemy.x, enemy.y);
    // 突袭首回合不允许攻击英雄，点击非法目标取消而不会提交。
    expect(onAction).toHaveBeenCalledOnce();
    summoned.player.board[0].summonedThisTurn = false; board.syncState(summoned, theme);
    pointer('pointerdown', target.x, target.y); pointer('pointerup', target.x, target.y); pointer('pointermove', enemy.x, enemy.y); pointer('pointerdown', enemy.x, enemy.y); pointer('pointerup', enemy.x, enemy.y);
    expect(onAction).toHaveBeenLastCalledWith({ type: 'ATTACK', attackerUid: summoned.player.board[0].uid, target: { kind: 'hero', side: 'enemy' } });
  });
  it('无目标随从显示落位光柱；法术显示奥术环，拖回手牌取消', async () => {
    const onAction = vi.fn(), { board, state } = await setup({ onAction }); state.player.hand = [{ uid: 'u', defId: 'unit_rush_1_1' }]; state.player.energy = 10; board.syncState(state, theme);
    const p = board.layout.hand[0], rect = vi.spyOn(Graphics.prototype, 'rect'), ellipse = vi.spyOn(Graphics.prototype, 'ellipse');
    pointer('pointerdown', p.x, p.y); pointer('pointermove', 195, 400);
    expect(rect.mock.calls.some(c => c[3] === 160)).toBe(true); expect(ellipse.mock.calls.some(c => c[2] === 36)).toBe(true);
    pointer('pointerup', 195, 400); expect(onAction).toHaveBeenCalledWith({ type: 'PLAY_CARD', cardUid: 'u', position: 0 });
    state.player.hand = [{ uid: 's', defId: 'spell_draw_2' }]; board.syncState(state, theme); ellipse.mockClear();
    pointer('pointerdown', p.x, p.y); pointer('pointermove', 195, 370); expect(ellipse.mock.calls.some(c => c[2] > 100)).toBe(true);
    pointer('pointerup', p.x, p.y); expect(onAction).toHaveBeenCalledOnce();
  });
  it.each(['attack', 'spell'])('%s 越过生命阈值，等待一次独立转阶段演出', async kind => {
    const onBossPhaseShift = vi.fn();
    const { board } = await setup({ onBossPhaseShift });
    const state = createPuzzle(PUZZLES[0]);
    state.player.energy = 1;
    state.player.hand = [{ uid: 'test_spell', defId: 'spell_dmg_1_2' }];
    board.syncState(state, theme);
    const target = { kind: 'hero', side: 'enemy' } as const;
    const result = reduceBattle(state, kind === 'attack'
      ? { type: 'ATTACK', attackerUid: state.player.board[0].uid, target }
      : { type: 'PLAY_CARD', cardUid: 'test_spell', target });
    const job = board.playEvents(result.events, result.state);
    await advance(2500); await job;
    expect(onBossPhaseShift).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ phaseTwoStyle: 'deadlock_chains' }));
  });

  it('BoardApp通过 sharedSound 唯一实例同步Boss强度，二阶段事件自动升级', async () => {
    const shared = vi.spyOn(sharedSound, 'setBattleIntensity'), { board, state } = await setup();
    expect(board.sound).toBe(sharedSound);
    board.setBattleIntensity('boss'); expect(shared).toHaveBeenLastCalledWith('boss');
    const final = structuredClone(state); final.enemyPhaseTwoTriggered = true;
    const job = board.playEvents([{ type: 'BOSS_PHASE_SHIFT', encounterId: state.encounterId, newPhase: 2 }], final); await advance(700); await job;
    expect(shared).toHaveBeenLastCalledWith('boss_phase2');
  });
  it('无 WebGL 显示恢复说明并报告错误', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); vi.mocked(Application.prototype.init).mockRejectedValueOnce(new Error('No WebGL')); const onError = vi.fn();
    board = new BoardApp(host as unknown as HTMLElement, { callbacks: { onError } });
    await expect(board.ready).rejects.toThrow('No WebGL'); expect(host.children.some(c => c.textContent.includes('WebGL'))).toBe(true); expect(onError).toHaveBeenCalledOnce();
  });
});

it('指向手牌越过取消线后停泊在原位上方，瞄准Boss时卡面始终留在手牌区', async () => {
  const { board, state } = await setup();
  state.player.hand = [{ uid: 'targeted', defId: 'spell_dmg_1_2' }];
  board.syncState(state, theme);
  const home = board.layout.hand[0], boss = board.layout.enemyHero;
  pointer('pointerdown', home.x, home.y);
  pointer('pointermove', boss.x, boss.y);
  await advance(120);
  const collect = (root: Container): CardSprite[] => root.children.flatMap(c => c instanceof CardSprite ? [c] : c instanceof Container ? collect(c) : []);
  const hand = collect(board.app.stage).find(c => c.options.mode === 'hand')!;
  expect(hand.x).toBe(home.x); expect(hand.y).toBe(home.y - 28);
  expect(hand.y - board.layout.handHeight / 2).toBeGreaterThan(boss.y + board.layout.heroRadius);
  pointer('pointercancel', boss.x, boss.y);
});

it('Boss、敌方技能、己方头像与升级敌方随从单击直接查看，合法目标优先出牌', async () => {
  const onInspect = vi.fn(), onAction = vi.fn(), { board, state } = await setup({ onInspect, onAction });
  const enemyState = structuredClone(state); enemyState.activeSide = 'enemy'; enemyState.enemy.energy = 10;
  enemyState.enemy.hand = [{ uid: 'enemyCard', defId: 'unit_rush_1_1', upgraded: true }];
  const populated = reduceBattle(enemyState, { type: 'PLAY_CARD', cardUid: 'enemyCard', position: 0 }).state;
  populated.activeSide = 'player'; populated.player.energy = 10; populated.player.hand = [{ uid: 'bolt', defId: 'spell_dmg_1_2' }];
  board.syncState(populated, theme);
  for (const p of [board.layout.enemyHero, { x: board.layout.enemyHero.x + board.layout.heroRadius + 40, y: board.layout.enemyHero.y }, board.layout.playerHero, board.layout.enemySlots[2]]) {
    pointer('pointerdown', p.x, p.y); pointer('pointerup', p.x, p.y);
  }
  expect(onInspect).not.toHaveBeenCalled();
  expect(board.getHeroQuip('enemy')).toBeTruthy();
  expect(board.getHeroQuip('player')).toBeTruthy();
  expect(board.getActivePreview()).toMatchObject({ kind: 'card', source: 'unit', pinned: true });
  const hand = board.layout.hand[0], target = board.layout.enemySlots[2];
  // 移动端轻点指向性手牌只钉住预览并给出“选目标施放”入口，不意外直接全盘瞄准；点击选目标施放后轻点合法目标提交出牌。
  pointer('pointerdown', hand.x, hand.y, { pointerType: 'touch' }); pointer('pointerup', hand.x, hand.y, { pointerType: 'touch' });
  expect(board.getActivePreview()).toMatchObject({ kind: 'card', source: 'hand', pinned: true, canTargetCast: true, cardUid: 'bolt' });
  board.armHandCard('bolt');
  pointer('pointerdown', target.x, target.y, { pointerType: 'touch' }); pointer('pointerup', target.x, target.y, { pointerType: 'touch' });
  expect(onAction).toHaveBeenCalledWith({ type: 'PLAY_CARD', cardUid: 'bolt', target: { kind: 'unit', uid: populated.enemy.board[0].uid } });
  expect(onInspect).not.toHaveBeenCalled();
});

it.each(['blank', 'self', 'escape', 'right'] as const)('点击瞄准后%s取消，再点击Boss只触发互动台词不出牌不弹大窗', async cancel => {
  const onAction = vi.fn(), onInspect = vi.fn(), { board, state } = await setup({ onAction, onInspect });
  state.player.energy = 10; state.player.hand = [{ uid: 'bolt', defId: 'spell_dmg_1_2' }]; board.syncState(state, theme);
  const p = board.layout.hand[0], boss = board.layout.enemyHero;
  pointer('pointerdown', p.x, p.y); pointer('pointerup', p.x, p.y);
  if (cancel === 'escape') { const e = new Event('keydown'); Object.assign(e, { key: 'Escape' }); window.dispatchEvent(e); }
  else if (cancel === 'right') pointer('contextmenu', p.x, p.y);
  else { const end = cancel === 'self' ? p : board.layout.center; pointer('pointerdown', end.x, end.y); pointer('pointerup', end.x, end.y); }
  pointer('pointerdown', boss.x, boss.y); pointer('pointerup', boss.x, boss.y);
  expect(onAction).not.toHaveBeenCalled(); expect(onInspect).not.toHaveBeenCalled();
  expect(board.getHeroQuip('enemy')).toBeTruthy();
});

it('无需目标手牌支持桌面点选出牌；手机端已钉住手牌再次轻点直接收起预览平滑归位', async () => {
  const onAction = vi.fn(), { board, state } = await setup({ onAction });
  state.player.energy = 10; state.player.hand = [{ uid: 'draw', defId: 'spell_draw_2' }]; board.syncState(state, theme);
  const p = board.layout.hand[0], center = board.layout.center;
  pointer('pointerdown', p.x, p.y); pointer('pointerup', p.x, p.y); pointer('pointerdown', center.x, center.y); pointer('pointerup', center.x, center.y);
  expect(onAction).toHaveBeenLastCalledWith({ type: 'PLAY_CARD', cardUid: 'draw' });
  board.syncState(state, theme); const touch = { pointerType: 'touch' };
  const handSprite = descendants(board.app.stage).find(c => c instanceof CardSprite && c.options.mode === 'hand') as CardSprite;
  // 首次轻点钉住预览并抬升放大
  pointer('pointerdown', p.x, p.y, touch); pointer('pointerup', p.x, p.y, touch);
  expect(board.getActivePreview()?.pinned).toBe(true);
  await advance(400);
  expect(handSprite.scale.x).toBeCloseTo(1.18, 2);
  // 再次轻点同一张手牌应立即收起预览并平滑落回原扇形，不进入半拖拽悬空态
  pointer('pointerdown', p.x, p.y, touch); pointer('pointerup', p.x, p.y, touch);
  expect(board.getActivePreview()).toBeNull();
  await advance(600);
  expect(handSprite.y).toBeCloseTo(p.y, 1);
  expect(handSprite.scale.x).toBeCloseTo(1, 2);
  pointer('pointerdown', center.x, center.y, touch); pointer('pointerup', center.x, center.y, touch);
  expect(onAction).toHaveBeenCalledOnce();
});

it('空场安全播放全部调试动效，遥测保留安全区和实际布局模式', async () => {
  const { board, state } = await setup(); state.player.hand = []; board.syncState(state, theme);
  board.setSafeInsets({ top: 59, bottom: 34, left: 0, right: 0 });
  for (const kind of DEBUG_FX_KINDS) { expect(() => board.triggerDebugFx(kind)).not.toThrow(); await advance(1800); }
  const info = board.getTelemetry(); expect(info).toMatchObject({ layoutMode: 'portrait', width: 390, height: 844, scale: 1, safeInsets: { top: 59, bottom: 34, left: 0, right: 0 } });
  expect(info.fps).toBeCloseTo(62.5); expect(info.activeParticles).toBe(0);
  info.safeInsets.top = 0; expect(board.getTelemetry().safeInsets.top).toBe(59);
  host.clientWidth = 844; host.clientHeight = 390; board.setSafeInsets({ top: 0, bottom: 21, left: 44, right: 44 });
  expect(board.getTelemetry().layoutMode).toBe('compactLandscape');
  expect(board.layout.unitHeight).toBeGreaterThanOrEqual(80);
  expect(board.layout.unitHeight / board.layout.unitWidth).toBeGreaterThanOrEqual(1.18);
  const sampleUnit = Object.values(CARDS_BY_ID).find(c => c.type === 'unit')!;
  const compactUnit = new CardSprite({
    def: sampleUnit,
    theme,
    art: { get: () => new Texture({ source: new TextureSource({ width: 120, height: 120 }) }) } as never,
    mode: 'board',
    width: board.layout.unitWidth,
    height: board.layout.unitHeight,
    unit: { uid: 'u1', defId: sampleUnit.id, owner: 'player', attack: sampleUnit.attack ?? 2, health: sampleUnit.health ?? 2, maxHealth: sampleUnit.health ?? 2, baseAttack: sampleUnit.attack ?? 2, baseHealth: sampleUnit.health ?? 2, attacksRemaining: 1, keywords: ['rush'], auraAtkBonus: 0, hasTaunt: false, hasRush: true, hasShield: false, frozenTurns: 0, summonedThisTurn: true },
  });
  const artWindow = compactUnit.body.children.find((c): c is Container => c instanceof Container && c.children.some(ch => ch instanceof Sprite))!;
  const fallbackSprite = artWindow.children[0] as Sprite;
  expect(fallbackSprite.scale.x).toBeCloseTo(fallbackSprite.scale.y, 4);
  compactUnit.destroy({ children: true });
  for (const kind of DEBUG_FX_KINDS) board.triggerDebugFx(kind);
  board.destroy(); for (const kind of DEBUG_FX_KINDS) expect(() => board.triggerDebugFx(kind)).not.toThrow();
  await Promise.resolve();
});

function descendants(root: Container): Container[] { return root.children.flatMap(child => [child, ...descendants(child)]); }
it('终极遭遇显示真实二阶段阈值，支持遭遇缺省值和压测覆盖值', async () => {
  const { board } = await setup(), encounter = ENCOUNTERS.find(e => e.hasPhaseTwo)!;
  const state = createBattle(encounter).state;
  delete state.enemyPhaseTwoHpThreshold;
  board.syncState(state, theme, state.encounterId);
  const hasCaption = (threshold: number) => descendants(board.app.stage).some(c => c instanceof Text && c.text === `二阶段 ≤${threshold}`);
  expect(hasCaption(encounter.phaseTwoHpThreshold!)).toBe(true);
  state.enemyPhaseTwoHpThreshold = 27;
  board.syncState(state, theme);
  expect(hasCaption(27)).toBe(true); expect(hasCaption(encounter.phaseTwoHpThreshold!)).toBe(false);
  state.enemyPhaseTwoTriggered = true;
  board.syncState(state, theme);
  expect(hasCaption(27)).toBe(false);
});
async function duel(callbacks: BoardCallbacks = {}) {
  const { board, state } = await setup(callbacks); state.player.energy = 10; state.player.hand = [{ uid: 'summon', defId: 'unit_rush_1_1' }];
  const populated = reduceBattle(state, { type: 'PLAY_CARD', cardUid: 'summon', position: 0 }).state;
  const unit = populated.player.board[0]; unit.summonedThisTurn = false; unit.attacksRemaining = 1;
  populated.enemy.board = [{ ...structuredClone(unit), uid: 'enemyUnit', owner: 'enemy' }];
  return { board, state: populated, unit, enemy: populated.enemy.board[0] };
}
it.each(['斩杀', '互换', '破盾', '-2'])('随从瞄准显示引擎交换预览：%s；逐帧复用结果', async expected => {
  const { board, state, unit, enemy } = await duel();
  Object.assign(unit, { attack: 2, health: expected === '互换' ? 1 : 9 });
  Object.assign(enemy, { attack: 1, health: expected === '-2' ? 9 : 1, hasShield: expected === '破盾' });
  board.syncState(state, theme); const preview = vi.spyOn(forecasts, 'battlePreview');
  const start = board.layout.playerSlots[2], end = board.layout.enemySlots[2];
  pointer('pointerdown', start.x, start.y); pointer('pointerup', start.x, start.y); pointer('pointermove', end.x, end.y);
  expect(preview).toHaveBeenCalledWith(expect.anything(), { type: 'ATTACK', attackerUid: unit.uid, target: { kind: 'unit', uid: enemy.uid } });
  expect(descendants(board.app.stage).some(c => c instanceof Text && c.text.includes(expected === '互换' ? '己方阵亡' : expected) && c.parent?.visible)).toBe(true);
  await advance(400); expect(preview).toHaveBeenCalledOnce();
  expect(unit.health).toBe(expected === '互换' ? 1 : 9); expect(enemy.hasShield).toBe(expected === '破盾');
});
it('英雄交换预览沿用护甲伤害计算；移动到非法目标不调用预览', async () => {
  const { board, state, unit } = await duel(); state.enemy.armor = 5; unit.attack = 3; board.syncState(state, theme);
  const preview = vi.spyOn(forecasts, 'battlePreview'), start = board.layout.playerSlots[2], boss = board.layout.enemyHero;
  pointer('pointerdown', start.x, start.y); pointer('pointerup', start.x, start.y); pointer('pointermove', board.layout.center.x, board.layout.center.y);
  expect(preview).not.toHaveBeenCalled(); pointer('pointermove', boss.x, boss.y);
  expect(preview).toHaveLastReturnedWith(expect.objectContaining({ damageToTarget: 3, targetKilled: false }));
});
it('护甲、碎冰、治疗与遗物事件同时驱动音画、示波器和顶部回调', async () => {
  const onRelicTriggered = vi.fn(), { board, state, enemy } = await duel({ onRelicTriggered }); enemy.frozenTurns = 1;
  board.syncState(state, theme);
  const armor = vi.spyOn(Effects.prototype, 'armorGain'), shatter = vi.spyOn(Effects.prototype, 'shatter'), relic = vi.spyOn(Effects.prototype, 'relicPulse'), pulse = vi.spyOn(Gadgets.prototype, 'pulseActivity');
  const job = board.playEvents([
    { type: 'ARMOR_GAINED', side: 'player', amount: 4, totalArmor: 4 },
    { type: 'RELIC_TRIGGERED', relicId: 'relic_end_turn_buff' },
    { type: 'DAMAGE_DEALT', target: { kind: 'unit', uid: enemy.uid }, amount: 4, source: 'spell_freeze_dmg_2', remainingHp: -3 },
    { type: 'HEAL_APPLIED', target: { kind: 'hero', side: 'player' }, amount: 2, remainingHp: 20 },
  ], state);
  await advance(900); await job;
  expect(armor).toHaveBeenCalledWith(board.layout.playerHero); expect(shatter).toHaveBeenCalledWith(expect.anything(), 4);
  expect(relic).toHaveBeenCalledWith(expect.stringContaining('触发')); expect(onRelicTriggered).toHaveBeenCalledWith('relic_end_turn_buff');
  expect(pulse.mock.calls.map(c => c[1])).toEqual(expect.arrayContaining([TITANIUM_BRONZE_TOKENS.pixi.atkBorder, TITANIUM_BRONZE_TOKENS.pixi.riftAlert, 0x34e89e]));
});
it('未冻结目标的普通伤害保持普通命中', async () => {
  const { board, state, enemy } = await duel(); board.syncState(state, theme); const shatter = vi.spyOn(Effects.prototype, 'shatter');
  const job = board.playEvents([{ type: 'DAMAGE_DEALT', target: { kind: 'unit', uid: enemy.uid }, amount: 2, source: 'spell_freeze_dmg_2', remainingHp: 1 }], state);
  await advance(500); await job; expect(shatter).not.toHaveBeenCalled();
});
it.each(['concurrency', 'resilience', 'ops'] as const)('%s 职业请求独立头像，实际加载完成后应用于当前英雄', async classId => {
  const texture = new Texture({ source: new TextureSource({ width: 128, height: 128 }) });
  vi.mocked(assets.load).mockResolvedValue(texture); const { board, state } = await setup(); state.playerClassId = classId; board.syncState(state, theme);
  await Promise.resolve(); await Promise.resolve();
  expect(assets.load).toHaveBeenCalledWith(theme.heroClasses[classId].avatarPath);
  const hero = descendants(board.app.stage).find(c => c instanceof HeroView && c.x === board.layout.playerHero.x && c.y === board.layout.playerHero.y)!;
  expect(descendants(hero).some(c => 'texture' in c && c.texture === texture)).toBe(true);
});
it('自动读取CSS安全区，显式API可覆盖；缺少必填安全区数值会拒绝', async () => {
  Object.assign(window, { getComputedStyle: () => ({ paddingTop: '59px', paddingBottom: '34px', paddingLeft: '0px', paddingRight: '0px' }) });
  const { board } = await setup(); expect(board.layout.safeInsets).toEqual({ top: 59, bottom: 34, left: 0, right: 0 });
  board.setSafeInsets({ top: 10, bottom: 20, left: 0, right: 0 }); expect(board.layout.safeInsets.top).toBe(10);
  expect(() => board.setSafeInsets({ top: -1, bottom: 0, left: 0, right: 0 })).toThrow(RangeError);
});
it('初始化前、ready后无战斗状态、失去WebGL与销毁时全部调试入口安全', async () => {
  board = new BoardApp(host as unknown as HTMLElement);
  for (const kind of DEBUG_FX_KINDS) expect(() => board!.triggerDebugFx(kind)).not.toThrow();
  await board.ready;
  for (const kind of DEBUG_FX_KINDS) { expect(() => board!.triggerDebugFx(kind)).not.toThrow(); await advance(1800); }
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  for (const kind of DEBUG_FX_KINDS) expect(() => board!.triggerDebugFx(kind)).not.toThrow();
  board.destroy(); for (const kind of DEBUG_FX_KINDS) expect(() => board!.triggerDebugFx(kind)).not.toThrow();
});
it('手牌攻血徽章严格归属各自卡牌层级，不越层压盖邻牌；出牌弧线与销毁同步清理', async () => {
  const { board, state } = await setup(); state.player.energy = 10;
  state.player.hand = [{ uid: 'u1', defId: 'unit_rush_1_1' }, { uid: 'u2', defId: 'unit_van_2_3' }];
  board.syncState(state, theme);
  const cards = descendants(board.app.stage).filter((c): c is CardSprite => c instanceof CardSprite && c.options.mode === 'hand');
  expect(cards).toHaveLength(2);
  for (const c of cards) expect(c.stats.parent).toBe(c);
  const parent = cards[0].parent!;
  expect(parent.getChildIndex(cards[0])).toBeLessThan(parent.getChildIndex(cards[1]));
  // 悬停左侧手牌时整张牌连同攻血徽章一起置顶，不再被右侧牌或孤立徽章遮挡
  pointer('pointermove', board.layout.hand[0].x, board.layout.hand[0].y);
  expect(parent.getChildIndex(cards[0])).toBeGreaterThan(parent.getChildIndex(cards[1]));
  const card = cards[0];
  const final = reduceBattle(state, { type: 'PLAY_CARD', cardUid: 'u1', position: 0 });
  const job = board.playEvents(final.events, final.state); await advance(100);
  expect(card.destroyed).toBe(false); expect(card.stats.parent).toBe(card);
  expect(card.y).toBeLessThan(board.layout.hand[0].y);
  await advance(1400); await job; expect(card.destroyed).toBe(true); expect(card.stats.destroyed).toBe(true);
});
it('连击、空场护盾与铺场减费条件决定手牌连击光效，费用与英雄首次免费保持实时', async () => {
  const { board, state, unit } = await duel();
  state.player.energy = 10; state.relicIds = ['relic_class_concurrency']; state.playerClassId = 'concurrency';
  state.player.cardsPlayedThisTurn = 1; state.player.hand = [{ uid: 'combo', defId: 'spell_dmg_1_2' }, { uid: 'swarm', defId: 'unit_onplay_buff_all_6_4_5' }];
  board.syncState(state, theme);
  const cards = descendants(board.app.stage).filter((c): c is CardSprite => c instanceof CardSprite && c.options.mode === 'hand');
  expect(cards.map(c => c.options.comboActive)).toEqual([true, true]); expect(cards[1].options.cost).toBe(cards[1].options.def.cost - 1);
  const hero = descendants(board.app.stage).find(c => c instanceof HeroView && c.y === board.layout.playerHero.y) as HeroView;
  expect(descendants(hero.power).some(c => c instanceof Text && c.text === '0')).toBe(true);
  state.player.board = []; state.player.cardsPlayedThisTurn = 0; state.player.hand = [{ uid: 'solo', defId: 'unit_van_2_3' }]; board.syncState(state, theme);
  expect(descendants(board.app.stage).some(c => c instanceof CardSprite && c.defId === 'unit_van_2_3' && c.options.comboActive)).toBe(true);
  state.player.board = [unit]; board.syncState(state, theme);
  expect(descendants(board.app.stage).some(c => c instanceof CardSprite && c.defId === 'unit_van_2_3' && c.options.comboActive)).toBe(false);
});

it.each(['normal', 'elite', 'boss'] as const)('%s 首次互动即时反馈，英雄说完后回应，11 秒内不重复回应', async tier => {
  vi.useFakeTimers();
  try {
    const { board } = await setup();
    const state = createBattle(ENCOUNTERS.find(e => e.tier === tier)!).state;
    state.mulliganDone = true;
    board.syncState(state, theme);
    const pulse = vi.spyOn(HeroView.prototype, 'pulseTap');
    const reply = vi.spyOn(board, 'showBossSpeech');
    const end = vi.spyOn(sharedSound, 'onVoiceEnd').mockImplementation(callback => callback());
    const play = vi.spyOn(sharedSound, 'playVoiceText').mockImplementation((id, text, _kind, caption, start) => {
      expect(voiceLineByText(id, text)).toBeDefined();
      caption?.(1200);
      start?.(1200);
      return 1200;
    });
    board.emote('bring_it', '放马过来');
    expect(pulse).toHaveBeenCalledWith(true);
    expect(end).toHaveBeenCalledOnce();
    expect(reply).not.toHaveBeenCalled();
    vi.advanceTimersByTime(350);
    expect(reply).toHaveBeenCalledOnce();
    expect(play.mock.calls[1].slice(0, 3)).toEqual([state.encounterId, reply.mock.calls[0][0], 'command']);
    vi.advanceTimersByTime(3000);
    board.emote('steady', '稳住');
    vi.advanceTimersByTime(8000);
    expect(reply).toHaveBeenCalledOnce();
    board.emote('nice', '漂亮');
    vi.advanceTimersByTime(350);
    expect(reply).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});

it('静音互动保留文字，战局切换取消尚未播放的应答', async () => {
  vi.useFakeTimers();
  try {
    const { board, state } = await setup();
    const show = vi.spyOn(Effects.prototype, 'showBossSpeech');
    const prepare = vi.spyOn(sharedSound, 'prepareReply');
    const play = vi.spyOn(sharedSound, 'playVoiceText').mockImplementation((_id, _text, _kind, caption) => {
      caption?.();
      return undefined;
    });
    board.emote('power', '算力拉满');
    expect(show).toHaveBeenCalledOnce();
    expect(prepare).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3100);
    vi.spyOn(sharedSound, 'onVoiceEnd').mockImplementation(callback => callback());
    play.mockImplementation((_id, _text, _kind, caption, start) => { caption?.(); start?.(1700); return 1700; });
    board.emote('nice', '漂亮');
    expect(prepare).toHaveBeenCalledOnce();
    board.syncState({ ...state, activeSide: 'enemy' }, theme);
    vi.advanceTimersByTime(1000);
    expect(play.mock.calls.map(call => call[2])).toEqual(['emote', 'emote']);
  } finally { vi.useRealTimers(); }
});

it('轻拍两侧头像按点击频率情绪递进并感知战局时机，自适应时长可读，冷却后恢复平静', async () => {
  vi.useFakeTimers();
  try {
    const onInspect = vi.fn(), { board, state } = await setup({ onInspect });
    state.playerClassId = 'ops'; state.player.hp = 20; state.enemy.hp = 20; state.player.energy = 5;
    state.player.hand = [{ uid: 'h1', defId: 'unit_rush_1_1' }];
    board.syncState(state, theme);
    const pulse = vi.spyOn(HeroView.prototype, 'pulseTap'), speech = vi.spyOn(Effects.prototype, 'showBossSpeech');
    const pPt = board.layout.playerHero, ePt = board.layout.enemyHero;
    // 1. 常规轻点（1–2次）使用主题常规台词且时长 >= 2800ms
    pointer('pointerdown', pPt.x, pPt.y); pointer('pointerup', pPt.x, pPt.y);
    expect(onInspect).not.toHaveBeenCalled();
    expect(theme.heroClasses.ops.tapQuips).toContain(board.getHeroQuip('player'));
    expect(speech.mock.calls.at(-1)?.[3]).toBeGreaterThanOrEqual(2800);
    // 2. 高频连点到第 3 次进入调侃档，连戳到第 6 次进入破防档
    for (let i = 0; i < 2; i++) { vi.advanceTimersByTime(300); pointer('pointerdown', pPt.x, pPt.y); pointer('pointerup', pPt.x, pPt.y); }
    const tease = board.getHeroQuip('player')!;
    expect(theme.heroClasses.ops.tapQuips).not.toContain(tease);
    for (let i = 0; i < 3; i++) { vi.advanceTimersByTime(300); pointer('pointerdown', pPt.x, pPt.y); pointer('pointerup', pPt.x, pPt.y); }
    const frenzy = board.getHeroQuip('player')!;
    expect(frenzy).not.toBe(tease);
    expect(pulse.mock.calls.length).toBeGreaterThanOrEqual(6);
    // 3. 冷却 7 秒后重置情绪槽；残血危机时优先触发战局情境台词
    vi.advanceTimersByTime(7000);
    state.player.hp = 6; board.syncState(state, theme);
    pointer('pointerdown', ePt.x, ePt.y); pointer('pointerup', ePt.x, ePt.y);
    expect(theme.encounters[state.encounterId].tapQuips).not.toContain(board.getHeroQuip('enemy'));
  } finally {
    vi.useRealTimers();
  }
});

it('physical pile clicks open the matching viewer and intent clicks open lightweight boss skill preview', async () => {
  const onOpenPile = vi.fn(), onInspect = vi.fn(), { board } = await setup({ onOpenPile, onInspect });
  for (const rect of [board.layout.drawPile, board.layout.discardPile]) {
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    pointer('pointerdown', x, y); pointer('pointerup', x, y);
  }
  expect(onOpenPile.mock.calls.map(c => c[0])).toEqual(['deck','discard']);
  const rect = board.layout.enemyIntent;
  pointer('pointerdown', rect.x+8, rect.y+8); pointer('pointerup', rect.x+8, rect.y+8);
  expect(onInspect).not.toHaveBeenCalled();
  expect(board.getActivePreview()).toMatchObject({ kind: 'boss_skill', source: 'intent', pinned: true });
});

it('draw animation starts at the physical draw pile center', async () => {
  const { board,state } = await setup(); const card = state.player.deck[0];
  const next = structuredClone(state); next.player.deck.shift(); next.player.hand.push(card);
  const draw = vi.spyOn(Effects.prototype,'drawCard');
  const job = board.playEvents([{ type:'CARD_DRAWN',side:'player',cardUid:card.uid,defId:card.defId }],next);
  await advance(1000); await job;
  const pile=board.layout.drawPile;
  expect(draw).toHaveBeenCalledWith(expect.anything(), { x:pile.x+pile.width/2,y:pile.y+pile.height/2 },expect.anything(),expect.any(Number));
});

it('targeted cards show cached numeric damage and shield break previews', async () => {
  const { board,state,enemy } = await duel();
  state.player.hand=[{ uid:'bolt',defId:'spell_freeze_dmg_2' }]; enemy.hasShield=true;
  board.syncState(state,theme); const preview=vi.spyOn(forecasts,'battlePreview');
  const hand=board.layout.hand[0],target=board.layout.enemySlots[2];
  pointer('pointerdown',hand.x,hand.y); pointer('pointerup',hand.x,hand.y); pointer('pointermove',target.x,target.y);
  expect(preview).toHaveBeenCalledWith(expect.anything(),{ type:'PLAY_CARD',cardUid:'bolt',target:{ kind:'unit',uid:enemy.uid } });
  expect(descendants(board.app.stage).some(c=>c instanceof Text&&c.text.includes('破盾')&&c.text.includes('冻结')&&c.parent?.visible)).toBe(true);
  await advance(200); expect(preview).toHaveBeenCalledOnce();
});

it.each(['spell_reconcile_audit_4', 'unit_tank_6_4_8', 'unit_gc_reaper_5_4_4'])('传说 %s 以实际落点或施法中心为锚点，演出只触发一次', async id => {
  const { board, state } = await setup();
  state.player.energy = 10;
  state.player.hand = [{ uid: 'other', defId: 'unit_rush_1_1' }, { uid: 'core', defId: id }];
  const initial = reduceBattle(state, { type: 'PLAY_CARD', cardUid: 'other' }).state;
  board.syncState(initial, theme);
  const highlight = vi.spyOn(Effects.prototype, 'highlightCard'), summon = vi.spyOn(Effects.prototype, 'summon');
  const result = reduceBattle(initial, { type: 'PLAY_CARD', cardUid: 'core', ...(id.startsWith('unit') ? { position: 0 } : {}) });
  const job = board.playEvents(result.events, result.state);
  await advance(3000);
  await job;
  const anchor = id.startsWith('unit') ? summon.mock.calls[0][0] : board.layout.center;
  expect(highlight).toHaveBeenCalledExactlyOnceWith(id, anchor, true);
  if (id.startsWith('unit')) expect(anchor.x).toBeLessThan(board.layout.center.x);
});

it.each(['unit_rush_big_5_5_3', 'spell_aoe_heavy_5_4'])('五费史诗 %s 保留专属演出，跳过通用重击', async id => {
  const { board, state } = await setup();
  state.player.energy = 10;
  state.player.hand = [{ uid: 'epic', defId: id }];
  board.syncState(state, theme);
  const highlight = vi.spyOn(Effects.prototype, 'highlightCard'), slam = vi.spyOn(Effects.prototype, 'heavySlam');
  const core = vi.spyOn(Effects.prototype, 'coreHighlight'), spot = vi.spyOn(Effects.prototype, 'spotlight');
  const shake = vi.spyOn(Effects.prototype, 'shake');
  const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid: 'epic' });
  const job = board.playEvents(result.events, result.state);
  await advance(3000);
  await job;
  expect(highlight).toHaveBeenCalledExactlyOnceWith(id, expect.anything(), false);
  expect(shake.mock.calls.every(([power]) => power !== undefined && power <= 4.5)).toBe(true);
  expect(slam).not.toHaveBeenCalled();
  expect(core).not.toHaveBeenCalled();
  expect(spot).not.toHaveBeenCalled();
});

it('棋盘默认复用唯一 sharedSound，销毁棋盘和显式 ownsSound 均保持全局音频', async () => {
  const destroy = vi.spyOn(sharedSound, 'destroy');
  board = await BoardApp.create(host as unknown as HTMLElement, { ownsSound: true });
  expect(board.sound).toBe(sharedSound); board.destroy(); expect(destroy).not.toHaveBeenCalled();
  board = await BoardApp.create(host as unknown as HTMLElement, { sound: sharedSound, ownsSound: true });
  board.destroy(); expect(destroy).not.toHaveBeenCalled();
});
it.each([false, true])('独立注入音频 ownsSound=%s 时严格按所有权释放', async ownsSound => {
  const sound = new SoundEngine(), destroy = vi.spyOn(sound, 'destroy');
  board = await BoardApp.create(host as unknown as HTMLElement, { sound, ownsSound });
  expect(board.sound).toBe(sound); board.destroy(); board.destroy();
  expect(destroy).toHaveBeenCalledTimes(ownsSound ? 1 : 0);
});
it('WebGL 恢复卸载头像 GPU 缓存并按当前职业/敌方重载，销毁继续释放新纹理', async () => {
  const oldTexture = new Texture({ source: new TextureSource({ width: 128, height: 128 }) });
  const nextTexture = new Texture({ source: new TextureSource({ width: 128, height: 128 }) });
  const oldUnload = vi.spyOn(oldTexture.source, 'unload'), nextUnload = vi.spyOn(nextTexture.source, 'unload');
  vi.mocked(assets.load).mockResolvedValue(oldTexture);
  const { board, state } = await setup(); state.playerClassId = 'ops'; board.syncState(state, theme);
  await Promise.resolve(); await Promise.resolve();
  vi.mocked(assets.load).mockClear().mockResolvedValue(nextTexture);
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  await Promise.resolve(); await Promise.resolve();
  expect(oldUnload).toHaveBeenCalledOnce();
  expect(assets.load).toHaveBeenCalledWith(theme.heroClasses.ops.avatarPath);
  expect(assets.load).toHaveBeenCalledWith(theme.encounters[state.encounterId].avatarPath);
  expect(descendants(board.app.stage).some(c => 'texture' in c && c.texture === nextTexture)).toBe(true);
  expect(descendants(board.app.stage).some(c => 'texture' in c && c.texture === oldTexture)).toBe(false);
  board.destroy(); expect(nextUnload).toHaveBeenCalledOnce();
});
it('上下文丢失前的延迟头像加载结果不会覆盖恢复后的当前纹理', async () => {
  let finish!: (texture: Texture) => void;
  const stale = new Texture({ source: new TextureSource({ width: 64, height: 64 }) });
  const fresh = new Texture({ source: new TextureSource({ width: 128, height: 128 }) });
  vi.mocked(assets.load).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(fresh);
  const { board } = await setup();
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })); canvas.dispatchEvent(new Event('webglcontextrestored'));
  await Promise.resolve(); finish(stale); await Promise.resolve(); await Promise.resolve();
  expect(descendants(board.app.stage).some(c => 'texture' in c && c.texture === stale)).toBe(false);
  expect(descendants(board.app.stage).some(c => 'texture' in c && c.texture === fresh)).toBe(true);
});


it('棋盘同步和重绘都不重复播放由 App 新战入口负责的转场音', async () => {
  const play = vi.spyOn(sharedSound, 'play');
  const { board, state } = await setup();
  board.syncState(state, theme); board.syncState({ ...state, turn: state.turn + 1 }, theme);
  expect(play.mock.calls.filter(([kind]) => kind === 'vsTransition')).toHaveLength(0);
});

it('每五秒轮到一名存活随从挺身，受击、拖拽和省电会让出动效', async () => {
  const { board, state } = await duel();
  board.syncState(state, theme);
  const units = descendants(board.app.stage).filter((c): c is CardSprite => c instanceof CardSprite && c.options.mode === 'board');
  const ally = units.find(c => c.options.unit?.owner === 'player')!;
  const enemy = units.find(c => c.options.unit?.owner === 'enemy')!;
  await advance(2912);
  expect(ally.body.scale.x).toBeCloseTo(1.055, 3); expect(enemy.body.scale.x).toBe(1);
  ally.flashLayer.alpha = .5; await advance(16);
  expect(ally.body.scale.x).toBe(1); ally.flashLayer.alpha = 0;
  await advance(5200);
  expect(enemy.body.scale.x).toBeCloseTo(1.055, 3); expect(ally.body.scale.x).toBe(1);
  await advance(400);
  expect(enemy.body.scale.x).toBe(1);
  const p = board.layout.playerSlots[2];
  pointer('pointerdown', p.x, p.y); pointer('pointermove', p.x, p.y - 45);
  await advance(4800);
  expect(ally.body.scale.x).toBe(1); expect(enemy.body.scale.x).toBeCloseTo(1.055, 3);
  pointer('pointercancel', p.x, p.y);
  const tick = vi.spyOn(HeroView.prototype, 'tick');
  board.setVisualOptions({ quality: 'eco' }); await advance(5500);
  expect(tick).toHaveBeenLastCalledWith(expect.any(Number), 'eco');
  expect(ally.body.scale.x).toBe(1); expect(enemy.body.scale.x).toBe(1);
});

it('系统减弱动态效果覆盖高画质的自主微动，并可在运行中恢复', async () => {
  const motion = { matches: true };
  Object.assign(window, { matchMedia: () => motion });
  const { board, state } = await duel(); board.syncState(state, theme);
  const tick = vi.spyOn(HeroView.prototype, 'tick');
  await advance(16); expect(tick).toHaveBeenLastCalledWith(16, 'eco');
  motion.matches = false;
  await advance(16); expect(tick).toHaveBeenLastCalledWith(32, 'high');
});

it('炉石式动态居中站位：1-5 个随从对称排布，拖牌插队实时让位并精准落位', async () => {
  const onAction = vi.fn(), { board, state } = await setup({ onAction });
  const slots = board.layout.playerSlots;
  const step = slots[1].x - slots[0].x;
  const makeUnit = (id: string) => ({ uid: id, defId: 'unit_rush_1_1', owner: 'player' as const, baseAttack: 1, baseHealth: 1, attack: 1, health: 1, maxHealth: 1, keywords: ['rush' as const], auraAtkBonus: 0, hasTaunt: false, hasShield: false, hasRush: true, frozenTurns: 0, summonedThisTurn: false, attacksRemaining: 1 });
  // 1/2/3/4/5 随从居中对称校验
  for (const count of [1, 2, 3, 4, 5]) {
    state.player.board = Array.from({ length: count }, (_, i) => makeUnit(`u${i}`));
    board.syncState(state, theme);
    const xs = state.player.board.map(u => descendants(board.app.stage).find(c => c instanceof CardSprite && c.options.unit?.uid === u.uid)!.x);
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean).toBeCloseTo(slots[2].x, 4);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeCloseTo(step, 4);
    if (count === 1) expect(xs[0]).toBeCloseTo(slots[2].x, 4);
    if (count === 3) expect(xs).toEqual([slots[1].x, slots[2].x, slots[3].x]);
  }
  // 2 随从在场时拖新随从牌到中央插队：两侧已有随从向 slots[1] 和 slots[3] 平滑分开
  state.player.board = [makeUnit('left'), makeUnit('right')];
  state.player.hand = [{ uid: 'newUnit', defId: 'unit_rush_1_1' }];
  state.player.energy = 10;
  board.syncState(state, theme);
  const leftSprite = descendants(board.app.stage).find(c => c instanceof CardSprite && c.options.unit?.uid === 'left')!;
  const rightSprite = descendants(board.app.stage).find(c => c instanceof CardSprite && c.options.unit?.uid === 'right')!;
  const home = board.layout.hand[0];
  pointer('pointerdown', home.x, home.y);
  pointer('pointermove', slots[2].x, slots[2].y);
  await advance(400);
  expect(leftSprite.x).toBeCloseTo(slots[1].x, 1);
  expect(rightSprite.x).toBeCloseTo(slots[3].x, 1);
  // 拖回手牌取消后平滑回归 2 随从对称位置
  pointer('pointermove', home.x, home.y);
  await advance(400);
  expect(leftSprite.x).toBeCloseTo(slots[2].x - step / 2, 1);
  expect(rightSprite.x).toBeCloseTo(slots[2].x + step / 2, 1);
  // 重新拖到中间松手提交 position: 1，并验证从松手到 UNIT_SUMMONED 期间已有随从保持让位不往返回弹
  pointer('pointermove', slots[2].x, slots[2].y);
  await advance(400);
  pointer('pointerup', slots[2].x, slots[2].y);
  expect(onAction).toHaveBeenLastCalledWith({ type: 'PLAY_CARD', cardUid: 'newUnit', position: 1 });
  const result = reduceBattle(state, { type: 'PLAY_CARD', cardUid: 'newUnit', position: 1 });
  const job = board.playEvents(result.events, result.state);
  await advance(160);
  expect(leftSprite.x).toBeCloseTo(slots[1].x, 1);
  expect(rightSprite.x).toBeCloseTo(slots[3].x, 1);
  await advance(800); await job;
  // 触摸端轻点指向性手牌仅钉住预览并提供「选目标施放」标记，不自动切入瞄准态；点击按钮（armHandCard）后才进入瞄准态
  state.player.hand = [{ uid: 'bolt', defId: 'spell_dmg_1_2' }];
  board.syncState(state, theme);
  const boltPos = board.layout.hand[0];
  pointer('pointerdown', boltPos.x, boltPos.y, { pointerType: 'touch' });
  pointer('pointerup', boltPos.x, boltPos.y, { pointerType: 'touch' });
  expect(board.getActivePreview()).toMatchObject({ kind: 'card', source: 'hand', cardUid: 'bolt', canTargetCast: true, pinned: true, aiming: false });
  expect(board.armHandCard('bolt')).toBe(true);
  expect(board.getActivePreview()).toMatchObject({ kind: 'card', source: 'hand', pinned: true, aiming: true });
});

it('双方英雄技能统一交互：己方短点直接施放、不可用短点提示并弹卡，双方长按 300ms / 桌面悬停 / 右键均展开详情且松手不误施放', async () => {
  vi.useFakeTimers();
  try {
    const onUseHeroPower = vi.fn(), onRejectHint = vi.fn(), { board, state } = await setup({ onUseHeroPower, onRejectHint });
    state.player.energy = 10; board.syncState(state, theme);
    const power = board.layout.heroPower, boss = board.layout.enemyHero;
    const bossPower = { x: boss.x + board.layout.heroRadius + 40, y: boss.y };
    const touch = { pointerType: 'touch' };
    // 1. 桌面悬停己方与敌方技能球均显示非固定预览
    pointer('pointermove', power.x, power.y);
    expect(board.getActivePreview()).toMatchObject({ kind: 'player_skill', source: 'power', usable: true });
    pointer('pointermove', bossPower.x, bossPower.y);
    expect(board.getActivePreview()).toMatchObject({ kind: 'boss_skill', source: 'power' });
    pointer('pointermove', 10, 10);
    expect(board.getActivePreview()).toBeNull();
    // 2. 移动端短点己方可用技能球直接施放，不弹技能预览卡
    pointer('pointerdown', power.x, power.y, touch);
    pointer('pointerup', power.x, power.y, touch);
    expect(onUseHeroPower).toHaveBeenCalledTimes(1);
    expect(board.getActivePreview()).toBeNull();
    // 3. 移动端长按己方技能球 300ms 钉住详情卡，松手绝不误施放；再次轻点自身直接收起（仍不误施放）
    pointer('pointerdown', power.x, power.y, touch);
    vi.advanceTimersByTime(320);
    expect(board.getActivePreview()).toMatchObject({ kind: 'player_skill', source: 'power', pinned: true, usable: true });
    pointer('pointerup', power.x, power.y, touch);
    expect(onUseHeroPower).toHaveBeenCalledTimes(1);
    pointer('pointerdown', power.x, power.y, touch);
    pointer('pointerup', power.x, power.y, touch);
    expect(board.getActivePreview()).toBeNull();
    expect(onUseHeroPower).toHaveBeenCalledTimes(1);
    // 4. 长按敌方 Boss 技能球 300ms 与己方完全一致地钉住详情卡，再点自身收起
    pointer('pointerdown', bossPower.x, bossPower.y, touch);
    vi.advanceTimersByTime(320);
    expect(board.getActivePreview()).toMatchObject({ kind: 'boss_skill', source: 'power', pinned: true });
    pointer('pointerup', bossPower.x, bossPower.y, touch);
    pointer('pointerdown', bossPower.x, bossPower.y, touch);
    pointer('pointerup', bossPower.x, bossPower.y, touch);
    expect(board.getActivePreview()).toBeNull();
    // 5. 按住技能球划离 >=18px 取消，不误施放也不弹卡
    pointer('pointerdown', power.x, power.y, touch);
    pointer('pointermove', power.x, power.y - 24, touch);
    pointer('pointerup', power.x, power.y - 24, touch);
    expect(onUseHeroPower).toHaveBeenCalledTimes(1);
    expect(board.getActivePreview()).toBeNull();
    // 6. 预览卡按钮触发施放并自动收起预览
    pointer('pointerdown', power.x, power.y, touch);
    vi.advanceTimersByTime(320);
    pointer('pointerup', power.x, power.y, touch);
    expect(board.useHeroPower()).toBe(true);
    expect(onUseHeroPower).toHaveBeenCalledTimes(2);
    expect(board.getActivePreview()).toBeNull();
    // 7. 算力不足时短点己方技能球：不施放、提示拒绝原因并顺势展开技能详情卡
    state.player.energy = 0; board.syncState(state, theme);
    pointer('pointerdown', power.x, power.y, touch);
    pointer('pointerup', power.x, power.y, touch);
    expect(onUseHeroPower).toHaveBeenCalledTimes(2);
    expect(onRejectHint).toHaveBeenCalled();
    expect(board.getActivePreview()).toMatchObject({ kind: 'player_skill', source: 'power', pinned: true, usable: false });
  } finally {
    vi.useRealTimers();
  }
});

it('全元素再点自身收起、点选瞄准误点非法目标弹拒绝提示、长按英雄头像查看档案不触发彩蛋', async () => {
  vi.useFakeTimers();
  try {
    const onRejectHint = vi.fn(), onAction = vi.fn();
    const { board, state } = await setup({ onRejectHint, onAction });
    state.player.energy = 10;
    state.player.hand = [{ uid: 'r1', defId: 'unit_rush_1_1' }];
    const withRush = reduceBattle(state, { type: 'PLAY_CARD', cardUid: 'r1', position: 0 }).state;
    withRush.enemy.board = [{ uid: 'taunt1', defId: 'enemy_full_scan_2_1_4', owner: 'enemy', baseAttack: 1, baseHealth: 4, attack: 1, health: 4, maxHealth: 4, keywords: ['taunt'], auraAtkBonus: 0, hasTaunt: true, hasShield: false, hasRush: false, frozenTurns: 0, summonedThisTurn: false, attacksRemaining: 1 }];
    board.syncState(withRush, theme);
    const touch = { pointerType: 'touch' };
    // 1. 敌方技能球、意图与敌方随从：轻点钉住，再次轻点自身直接收起
    const enemyPower = { x: board.layout.enemyHero.x + board.layout.heroRadius + 40, y: board.layout.enemyHero.y };
    const intent = { x: board.layout.enemyIntent.x + 12, y: board.layout.enemyIntent.y + 12 };
    const enemyUnit = board.layout.enemySlots[2];
    for (const pt of [enemyPower, intent, enemyUnit]) {
      pointer('pointerdown', pt.x, pt.y, touch); pointer('pointerup', pt.x, pt.y, touch);
      expect(board.getActivePreview()?.pinned).toBe(true);
      pointer('pointerdown', pt.x, pt.y, touch); pointer('pointerup', pt.x, pt.y, touch);
      expect(board.getActivePreview()).toBeNull();
    }
    // 2. 点选可攻击随从进入瞄准后误点被嘲讽挡住的敌方英雄：明确弹出拒绝原因，不提交攻击
    const ownUnit = board.layout.playerSlots[2], enemyHero = board.layout.enemyHero;
    pointer('pointerdown', ownUnit.x, ownUnit.y, touch); pointer('pointerup', ownUnit.x, ownUnit.y, touch);
    expect(board.getActivePreview()).toMatchObject({ kind: 'card', source: 'unit', aiming: true });
    pointer('pointerdown', enemyHero.x, enemyHero.y, touch); pointer('pointerup', enemyHero.x, enemyHero.y, touch);
    expect(onAction).not.toHaveBeenCalled();
    expect(onRejectHint).toHaveBeenCalledWith('必须先攻击嘲讽目标');
    // 3. 长按己方/敌方英雄头像 >=350ms 弹出档案预览卡且松手不触发彩蛋台词
    const tapSpy = vi.spyOn(board, 'tapHero');
    for (const [pt, kind] of [[board.layout.playerHero, 'player_skill'], [board.layout.enemyHero, 'boss_skill']] as const) {
      pointer('pointerdown', pt.x, pt.y, touch);
      vi.advanceTimersByTime(360);
      expect(board.getActivePreview()).toMatchObject({ kind, source: 'hero', pinned: true });
      pointer('pointerup', pt.x, pt.y, touch);
      expect(tapSpy).not.toHaveBeenCalled();
      // 再点同一头像直接收起档案卡
      pointer('pointerdown', pt.x, pt.y, touch); pointer('pointerup', pt.x, pt.y, touch);
      expect(board.getActivePreview()).toBeNull();
    }
  } finally {
    vi.useRealTimers();
  }
});

it('手牌扫牌松手原地转钉住零闪灭；可攻击随从长按钉住查看原理，轻点瞄准并支持 cancelAiming 退出', async () => {
  vi.useFakeTimers();
  try {
    const previews: Array<unknown> = [];
    const onAction = vi.fn(), { board, state } = await setup({ onAction, onHoverPreview: p => previews.push(p) });
    state.player.energy = 10;
    state.player.hand = [{ uid: 'c1', defId: 'unit_rush_1_1' }, { uid: 'c2', defId: 'spell_draw_2' }];
    const withUnit = reduceBattle(state, { type: 'PLAY_CARD', cardUid: 'c1', position: 0 }).state;
    withUnit.player.board[0].summonedThisTurn = false;
    withUnit.player.energy = 10;
    withUnit.player.hand = [{ uid: 'h1', defId: 'spell_draw_2' }, { uid: 'h2', defId: 'spell_dmg_1_2' }];
    board.syncState(withUnit, theme);
    previews.length = 0;
    const touch = { pointerType: 'touch' };
    const h0 = board.layout.hand[0], h1 = board.layout.hand[1];
    pointer('pointerdown', h0.x, h0.y, touch);
    pointer('pointermove', h1.x, h1.y, touch);
    vi.advanceTimersByTime(320);
    pointer('pointerup', h1.x, h1.y, touch);
    expect(previews.some(p => p === null)).toBe(false);
    expect(board.getActivePreview()).toMatchObject({ kind: 'card', source: 'hand', defId: 'spell_dmg_1_2', pinned: true, aiming: false });
    board.clearPinnedPreview();

    const unitPos = board.layout.playerSlots[2];
    previews.length = 0;
    // 1. 长按可攻击随从 >= 300ms：原地钉住预览且松手不进入攻击瞄准态
    pointer('pointerdown', unitPos.x, unitPos.y, touch);
    vi.advanceTimersByTime(320);
    expect(board.getActivePreview()).toMatchObject({ kind: 'card', source: 'unit', pinned: true, aiming: false });
    pointer('pointerup', unitPos.x, unitPos.y, touch);
    expect(board.getActivePreview()).toMatchObject({ kind: 'card', source: 'unit', pinned: true, aiming: false });
    expect(previews.some(p => p === null)).toBe(false);
    board.clearPinnedPreview();

    // 2. 短点可攻击随从 < 300ms：进入瞄准态且不产生中间 null 闪灭；cancelAiming 可干净退出
    previews.length = 0;
    pointer('pointerdown', unitPos.x, unitPos.y, touch);
    vi.advanceTimersByTime(80);
    pointer('pointerup', unitPos.x, unitPos.y, touch);
    expect(previews.some(p => p === null)).toBe(false);
    expect(board.getActivePreview()).toMatchObject({ kind: 'card', source: 'unit', pinned: true, aiming: true });
    board.cancelAiming();
    expect(board.getActivePreview()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('互击时在进攻方原槽显示反击数字，阵亡触发的抽牌仅从抽牌堆飞入一次', async () => {
  const { board, state, unit, enemy } = await duel();
  unit.defId = 'unit_rush_draw_2_2_1';
  unit.health = 1;
  enemy.health = 5;
  board.syncState(state, theme);
  const result = reduceBattle(state, { type: 'ATTACK', attackerUid: unit.uid, target: { kind: 'unit', uid: enemy.uid } });
  const numbers = vi.spyOn(Effects.prototype, 'float');
  const draw = vi.spyOn(Effects.prototype, 'drawCard');
  const job = board.playEvents(result.events, result.state);
  await advance(1600);
  await job;
  const damageY = numbers.mock.calls.filter(([, text]) => text.startsWith('-')).map(([p]) => p.y);
  expect(damageY).toContain(board.layout.playerSlots[2].y);
  expect(damageY).toContain(board.layout.enemySlots[2].y);
  expect(draw).toHaveBeenCalledOnce();
});

it('双方头像在普通和连点彩蛋中按气泡原文发声，并显示到长录音结束', async () => {
  const { board, state } = await setup();
  state.playerClassId = 'ops';
  board.syncState(state, theme);
  const play = vi.spyOn(sharedSound, 'playVoiceText').mockImplementation((_id, _text, _kind, show) => { show?.(4400); return 4400; });
  const show = vi.spyOn(Effects.prototype, 'showBossSpeech');
  for (const side of ['player', 'enemy'] as const) {
    for (let i = 0; i < 7; i++) {
      const quote = board.tapHero(side);
      expect(play).toHaveBeenLastCalledWith(side === 'player' ? 'ops' : state.encounterId, quote, 'tap', expect.any(Function));
      expect(show.mock.calls.at(-1)?.[3]).toBe(4800);
    }
  }
  expect(play).toHaveBeenCalledTimes(14);
});

it('全体遭遇进入残血都会触发关键语音，重击和敌方技能使用自动语音', async () => {
  const { board } = await setup();
  const play = vi.spyOn(sharedSound, 'playVoiceText').mockReturnValue(undefined);
  for (const encounter of ENCOUNTERS) {
    const state = createBattle(encounter).state;
    const role = theme.encounters[encounter.id];
    board.syncState(state, theme);
    play.mockClear();
    const job = board.playEvents([
      { type: 'HERO_POWER_USED', side: 'enemy' },
      { type: 'DAMAGE_DEALT', target: { kind: 'hero', side: 'enemy' }, source: 'test', amount: 4, remainingHp: state.enemy.maxHp - 4 },
      { type: 'DAMAGE_DEALT', target: { kind: 'hero', side: 'enemy' }, source: 'test', amount: 3, remainingHp: 2 },
      { type: 'DAMAGE_DEALT', target: { kind: 'hero', side: 'enemy' }, source: 'test', amount: 1, remainingHp: 1 },
    ], state);
    await advance(500);
    await job;
    expect(play.mock.calls.map(call => call.slice(0, 3))).toEqual([
      [encounter.id, role.skillQuote, 'reaction'],
      [encounter.id, role.heavyHitQuote, 'reaction'],
      [encounter.id, role.lowHpQuote, encounter.tier === 'boss' ? 'boss' : 'event'],
    ]);
  }
});

it('换牌期间保持安静，待机只从日常台词中每十八秒轮播一句', async () => {
  const { board, state } = await setup();
  const play = vi.spyOn(sharedSound, 'playVoiceText').mockReturnValue(undefined);
  state.mulliganDone = false;
  board.syncState(state, theme);
  await advance(18000);
  expect(play).not.toHaveBeenCalled();
  state.mulliganDone = true;
  board.syncState(state, theme);
  await advance(18000);
  expect(play).toHaveBeenCalledOnce();
  expect(play.mock.calls[0][0]).toBe(state.encounterId);
  expect(theme.encounters[state.encounterId].idleQuips).toContain(play.mock.calls[0][1]);
  expect(play.mock.calls[0][2]).toBe('idle');
  expect(play.mock.calls[0][3]).toEqual(expect.any(Function));
});

it('英雄首次技能打入残血时，先完成我方台词，再同时展示并播放敌方回应', async () => {
  const { board, state } = await setup();
  state.mulliganDone = true;
  state.playerClassId = 'ops';
  state.player.energy = 3;
  state.enemy.hp = 6;
  board.syncState(state, theme);
  const active = vi.spyOn(sharedSound, 'activeVoiceKind', 'get');
  const play = vi.spyOn(sharedSound, 'playVoiceText').mockImplementation((_id, _text, _kind, show) => {
    active.mockReturnValue('event');
    show?.(2000);
    return 2000;
  });
  const show = vi.spyOn(Effects.prototype, 'showBossSpeech');
  const result = reduceBattle(state, { type: 'USE_HERO_POWER' });
  expect(result.state.enemy.hp).toBe(4);
  const job = board.playEvents(result.events, result.state);
  await advance(600);
  await job;
  const first = theme.heroClasses.ops.tapQuips![0];
  expect(play).toHaveBeenCalledExactlyOnceWith('ops', first, 'event', expect.any(Function));
  expect(show.mock.calls.map(([text]) => text)).toEqual([first]);
  active.mockReturnValue(undefined);
  await advance(32);
  const response = theme.encounters[state.encounterId].lowHpQuote;
  expect(play).toHaveBeenLastCalledWith(state.encounterId, response, 'event', expect.any(Function));
  expect(show.mock.calls.map(([text]) => text)).toEqual([first, response]);
});

it.each(['eco', 'high'] as const)('%s 画质下待机检查不覆盖正在播放的字幕，空闲后正常轮播', async quality => {
  const { board, state } = await setup();
  state.mulliganDone = true;
  board.setVisualOptions({ quality });
  board.syncState(state, theme);
  const play = vi.spyOn(sharedSound, 'playVoiceText').mockReturnValue(undefined);
  const active = vi.spyOn(sharedSound, 'activeVoiceKind', 'get').mockReturnValue('tap');
  const show = vi.spyOn(Effects.prototype, 'showBossSpeech');
  await advance(18000);
  expect(play).not.toHaveBeenCalled();
  expect(show).not.toHaveBeenCalled();
  active.mockReturnValue(undefined);
  await advance(18000);
  expect(play).toHaveBeenCalledOnce();
  expect(play.mock.calls[0][0]).toBe(state.encounterId);
  expect(theme.encounters[state.encounterId].idleQuips).toContain(play.mock.calls[0][1]);
  expect(play.mock.calls[0][2]).toBe('idle');
  expect(play.mock.calls[0][3]).toEqual(expect.any(Function));
});

it('自动反应在语音占用时同时跳过字幕与声音，致死重击不会额外触发语音', async () => {
  const { board, state } = await setup();
  state.mulliganDone = true;
  board.syncState(state, theme);
  const active = vi.spyOn(sharedSound, 'activeVoiceKind', 'get').mockReturnValue('tap');
  const play = vi.spyOn(sharedSound, 'playVoiceText').mockReturnValue(undefined);
  const show = vi.spyOn(Effects.prototype, 'showBossSpeech');
  const job = board.playEvents([{ type: 'HERO_POWER_USED', side: 'enemy' }], state);
  await advance(500);
  await job;
  expect(show).not.toHaveBeenCalled();
  active.mockReturnValue(undefined);
  await advance(32);
  expect(show).not.toHaveBeenCalled();
  const finish = board.playEvents([
    { type: 'DAMAGE_DEALT', target: { kind: 'hero', side: 'enemy' }, source: 'test', amount: 12, remainingHp: 0 },
  ], { ...state, phase: 'ended', winner: 'player' });
  await advance(500);
  await finish;
  expect(play).not.toHaveBeenCalled();
});

it('直接恢复战斗不弹开场，只有新战斗显式触发并起播后显示台词', async () => {
  const { board, state } = await setup();
  const show = vi.spyOn(Effects.prototype, 'showBossSpeech');
  const play = vi.spyOn(sharedSound, 'playVoiceText').mockReturnValue(2300);
  state.mulliganDone = true;
  board.syncState(state, theme);
  expect(show).not.toHaveBeenCalled();
  expect(play).not.toHaveBeenCalled();
  board.playEncounterIntro();
  expect(show).not.toHaveBeenCalled();
  play.mock.calls[0][3]?.(2300);
  const enc = theme.encounters[state.encounterId];
  const openingPool = [enc.introQuote, ...(enc.idleQuips ?? [])];
  expect(show).toHaveBeenCalledOnce();
  expect(openingPool).toContain(show.mock.calls[0][0]);
  const hide = vi.spyOn(Effects.prototype, 'hideSpeech');
  board.skipPhaseDialogue();
  expect(hide).toHaveBeenCalledOnce();
});

it('关底首领开场词保持固定，一阶段轻拍绝不剧透二阶段台词；普通战开场跨局洗牌防连重', async () => {
  const { board, state } = await setup();
  const play = vi.spyOn(sharedSound, 'playVoiceText').mockReturnValue(1800);
  // 关底 Boss：开场词严格固定，一阶段轻拍绝不抽到 phaseTwoQuote
  state.encounterId = 'enc_5_spike';
  state.enemyPhaseTwoTriggered = false;
  state.mulliganDone = true;
  board.syncState(state, theme, 'enc_5_spike');
  board.playEncounterIntro();
  expect(play).toHaveBeenLastCalledWith('enc_5_spike', theme.encounters.enc_5_spike.introQuote, 'boss', expect.any(Function));
  const phaseTwo = theme.encounters.enc_5_spike.phaseTwoQuote!;
  let fakeNow = 10000;
  const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakeNow);
  try {
    for (let i = 0; i < 16; i++) {
      fakeNow += 7000;
      const line = board.tapHero('enemy');
      expect(line).not.toBe(phaseTwo);
    }
  } finally {
    nowSpy.mockRestore();
  }
  // 普通战：开场从「开场词 + 日常台词」洗牌抽取，连续两次开场不重复
  state.encounterId = 'enc_1_script';
  board.syncState(state, theme, 'enc_1_script');
  play.mockClear();
  board.playEncounterIntro();
  const firstIntro = play.mock.calls[0]?.[1];
  board.playEncounterIntro();
  const secondIntro = play.mock.calls[1]?.[1];
  const pool = [theme.encounters.enc_1_script.introQuote, ...(theme.encounters.enc_1_script.idleQuips ?? [])];
  expect(pool).toContain(firstIntro);
  expect(pool).toContain(secondIntro);
  expect(secondIntro).not.toBe(firstIntro);
});
