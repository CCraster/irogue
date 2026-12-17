import { Container, Graphics, Sprite, Text, Texture, TextureSource } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CARDS_BY_ID, getEffectiveCardDef } from '../../engine/cards';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { CYBER_A_TOKENS, TITANIUM_BRONZE_TOKENS } from '../../themeTokens';
import { CardArt } from '../CardArt';
import { CardSprite, RARITY_METALS } from '../CardSprite';
import { BoardScene } from '../BoardScene';
import { Gadgets } from '../Gadgets';
import { Effects } from '../Effects';
import { computeLayout } from '../Layout';
import { SoundEngine } from '../Sound';
import { loadTexture } from '../Textures';
import { mockTextMetrics, renderer } from './fixtures';
vi.mock('../Textures', () => ({ loadTexture: vi.fn(async () => undefined) }));
function descendants(root: Container): Container[] { return root.children.flatMap(child => [child, ...descendants(child)]); }
beforeEach(() => { mockTextMetrics(); });
afterEach(() => vi.restoreAllMocks());
describe('真实展示对象与场景', () => {
  it('四视口的所有手牌标题完整位于费用宝石右侧，升级后同样保留安全间距', () => {
    const art = new CardArt(renderer);
    for (const [width, height] of [[1280, 800], [390, 844], [393, 852], [844, 390]]) {
      const layout = computeLayout(width, height);
      for (const def of Object.values(CARDS_BY_ID)) for (const upgraded of [false, true]) {
        const card = new CardSprite({ def, theme, art, mode: 'hand', width: layout.handWidth, height: layout.handHeight, upgraded });
        const title = descendants(card).find((v): v is Text => v instanceof Text && v.text === `${theme.cards[def.id].name}${upgraded ? ' +' : ''}`)!;
        expect(title.x - title.width / 2).toBeGreaterThanOrEqual(-layout.handWidth / 2 + 4 + 16 + 1.5 + 4 - .01);
        expect(title.x + title.width / 2).toBeLessThanOrEqual(layout.handWidth / 2 - 9 + .01);
        expect(title.scale.y).toBeGreaterThan(0);
        expect(title.resolution).toBe(2);
        expect(title.roundPixels).toBe(true);
        card.destroy({ children: true });
      }
    }
    art.destroy();
  });
  it('每张 V2 手牌正面含 shortEffect；升级随从显示有效数值和 + 牌名', () => {
    const art = new CardArt(renderer);
    for (const def of Object.values(CARDS_BY_ID)) {
      const card = new CardSprite({ def, theme, art, mode: 'hand', width: 102, height: 146 });
      const texts = descendants(card).filter((v): v is Text => v instanceof Text);
      const effect = texts.find(v => v.text === theme.cards[def.id].shortEffect)!;
      expect(effect).toBeDefined(); expect(effect.style.wordWrap).toBe(true); expect(effect.scale.y).toBeGreaterThan(0);
      card.destroy({ children: true });
    }
    const def = getEffectiveCardDef('unit_rush_1_1', true);
    const gold = new CardSprite({ def, upgraded: true, theme, art, mode: 'hand', width: 136, height: 192 });
    expect(descendants(gold).some(v => v instanceof Text && v.text === `${theme.cards[def.id].name} +`)).toBe(true);
    expect(descendants(gold).filter(v => v instanceof Text && ['3', '2'].includes(v.text))).toHaveLength(2);
    gold.destroy({ children: true }); art.destroy();
  });
  it('四级稀有度按主题生成独立金属与宝石，升级虹彩/徽记和传说流光在小卡仍可用', () => {
    const art = new CardArt(renderer), def = CARDS_BY_ID.unit_rush_1_1;
    const counts: number[] = [];
    for (const rarity of ['common', 'rare', 'epic', 'legendary'] as const) {
      const pack = { ...theme, cards: { ...theme.cards, [def.id]: { ...theme.cards[def.id], rarity } } };
      const card = new CardSprite({ def, theme: pack, art, mode: 'hand', width: 102, height: 146, upgraded: true });
      expect(card.rarity).toBe(rarity); expect(new Set(Object.values(RARITY_METALS).map(m => m.metal)).size).toBe(4);
      expect(descendants(card).some(c => c instanceof Text && c.text === '+')).toBe(true);
      const sheen = (card as unknown as { sheen: Graphics }).sheen;
      card.tick(550);
      expect(sheen.visible).toBe(true);
      expect(sheen.mask).toBeUndefined();
      expect(['inherit', 'normal']).toContain(sheen.blendMode);
      const strokes = card.hoverRim!.context.instructions.filter(i => i.action === 'stroke');
      expect(strokes).toHaveLength(3);
      for (const { data } of strokes) {
        expect(data.path.bounds.width).toBeGreaterThan(card.widthPx);
        expect(data.path.bounds.height).toBeGreaterThan(card.heightPx);
      }
      counts.push(descendants(card).filter((c): c is Graphics => c instanceof Graphics).reduce((n, g) => n + g.context.instructions.length, 0));
      const before = descendants(card); for (let t = 0; t < 1000; t += 16) card.tick(t); expect(descendants(card)).toEqual(before);
      card.destroy({ children: true });
    }
    expect(counts[1]).toBeGreaterThan(counts[0]); expect(counts[2]).toBeGreaterThan(counts[1]); expect(counts[3]).toBeGreaterThan(counts[2]);
    const missing = { ...theme, cards: {} };
    const fallback = new CardSprite({ def, theme: missing, art, mode: 'hand', width: 102, height: 146 }); expect(fallback.rarity).toBe('common');
    fallback.destroy({ children: true });
    // 验证过载角标严格收在卡画内侧、指令文字与手牌攻血底栏居中不压框。
    const overloadDef = Object.values(CARDS_BY_ID).find(c => (c.overload ?? 0) > 0)!;
    const spellDef = Object.values(CARDS_BY_ID).find(c => c.type === 'spell')!;
    const unitDef = CARDS_BY_ID.unit_rush_1_1;
    for (const [w, h] of [[136, 192], [102, 146], [88, 124]]) {
      const ov = new CardSprite({ def: overloadDef, theme, art, mode: 'hand', width: w, height: h });
      const debt = descendants(ov).find((v): v is Text => v instanceof Text && v.text === `+${overloadDef.overload}`)!;
      expect(debt.x + debt.width / 2).toBeLessThan(w / 2 - 8);
      ov.destroy({ children: true });
      const sp = new CardSprite({ def: spellDef, theme, art, mode: 'hand', width: w, height: h });
      const tag = descendants(sp).find((v): v is Text => v instanceof Text && v.text === '指令')!;
      expect(tag.y).toBeCloseTo(h / 2 - 17.5, 2);
      sp.destroy({ children: true });
      const un = new CardSprite({ def: unitDef, theme, art, mode: 'hand', width: w, height: h });
      expect(un.stats.children).toHaveLength(2);
      for (const b of un.stats.children) {
        expect(b.y).toBeCloseTo(h / 2 - 17.5, 2);
        expect(Math.abs(b.x) + 15 * b.scale.x).toBeLessThan(w / 2 - 6);
      }
      un.destroy({ children: true });
    }
    art.destroy();
  });
  it('卡图晚到安全淡入；卸载后的异步结果不复活对象', async () => {
    let resolve!: (texture: Texture) => void;
    vi.mocked(loadTexture).mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const art = new CardArt(renderer), def = CARDS_BY_ID.unit_rush_1_1;
    const card = new CardSprite({ def, theme, art, mode: 'hand', width: 136, height: 192 });
    const texture = new Texture({ source: new TextureSource({ width: 600, height: 900 }) });
    resolve(texture); await Promise.resolve(); card.tick(0); card.tick(200);
    expect(descendants(card).some(v => v instanceof Sprite && v.texture === texture && v.alpha === 1)).toBe(true);
    card.destroy({ children: true }); art.destroy(); texture.destroy(true);
  });
  it('无背景纹理仍保留底盘；eco 的微粒数量减半，tick 不重建几何或纹理', async () => {
    const spy = vi.spyOn(renderer, 'generateTexture');
    const high = new BoardScene(renderer, computeLayout(390, 844), theme, 'high');
    const eco = new BoardScene(renderer, computeLayout(390, 844), theme, 'eco'); await Promise.resolve();
    const highSprites = descendants(high).filter(v => v instanceof Sprite), ecoSprites = descendants(eco).filter(v => v instanceof Sprite);
    expect(highSprites.length - ecoSprites.length).toBe(12);
    const geometry = descendants(high).filter((v): v is Graphics => v instanceof Graphics).map(v => v.context.instructions);
    for (let i = 0; i < 100; i++) high.tick(i * 16);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(descendants(high).filter(v => v instanceof Sprite)).toEqual(highSprites);
    expect(descendants(high).filter((v): v is Graphics => v instanceof Graphics).map(v => v.context.instructions)).toEqual(geometry);
    high.destroy(); eco.destroy();
  });
  it('桌面双装置独立发声，涡轮三连点过载；移动端零子节点，波形不重建几何', () => {
    const sound = new SoundEngine(), layer = new Container(), fx = new Effects(renderer, layer, new Container(), sound);
    const play = vi.spyOn(sound, 'play'), haptic = vi.spyOn(sound, 'haptic'), easter = vi.fn(), rects = computeLayout(1280, 800).gadgets;
    const gadgets = new Gadgets(rects, fx, easter), before = descendants(gadgets);
    const shake = vi.spyOn(fx, 'shake');
    rects.forEach((rect, i) => { expect(gadgets.hit({ x: rect.x + 5, y: rect.y + 5 })).toBe(i); gadgets.activate(i); });
    expect(play.mock.calls.map(c => c[0])).toEqual(['gadgetFan', 'gadgetScope']);
    // 示波器首次切档即给即时仪态反馈；随后涡轮三连点过载触发重震与第二条彩蛋。
    expect(easter).toHaveBeenCalledTimes(1);
    expect(haptic).not.toHaveBeenCalled(); gadgets.activate(0); gadgets.activate(0);
    expect(haptic).toHaveBeenCalledWith('heavy'); expect(play).toHaveBeenLastCalledWith('gadgetZap'); expect(easter).toHaveBeenCalledTimes(2);
    gadgets.pulseActivity(2, 0xff5c7c); gadgets.activate(1); gadgets.activate(1);
    expect(shake.mock.calls).toEqual([[2.5], [2.5], [5], [3.5]]);
    for (let i = 0; i < 100; i++) gadgets.tick(i * 16, 16);
    expect(descendants(gadgets)).toEqual(before);
    const mobile = new Gadgets(computeLayout(390, 844).gadgets, fx);
    expect(mobile.children).toHaveLength(0); mobile.syncBattleState(); mobile.pulseActivity(1); mobile.tick(100, 16); mobile.activate(0);
    expect(mobile.children).toHaveLength(0);
    mobile.destroy(); gadgets.destroy({ children: true }); fx.destroy(); layer.destroy(); sound.destroy();
  });
});

it('Pixi升级法术手牌同步展示实际伤害及伤害升级摘要', () => {
  const art = new CardArt(renderer), def = getEffectiveCardDef('spell_aoe_3_2', true);
  const card = new CardSprite({ def, upgraded: true, theme, art, mode: 'hand', width: 136, height: 192 });
  const texts = descendants(card).filter((v): v is Text => v instanceof Text);
  expect(texts.some(text => text.text.includes('敌方全场节点打 3') && text.text.includes('伤害 +1'))).toBe(true);
  card.destroy({ children: true }); art.destroy();
});

it('护甲光壳、独立数值、二阶段血线与零费技能使用真实展示对象', async () => {
  const { createBattle } = await import('../../engine/reducer'), { ENCOUNTERS } = await import('../../engine/encounters');
  const { HeroView } = await import('../HeroView'), state = createBattle(ENCOUNTERS[0]).state;
  state.player.armor = 7; state.enemy.heroPowerCooldownLeft = 0; state.enemy.hp = state.enemy.maxHp = 40;
  const player = new HeroView('player', state.player, theme, 34, false, true, 'concurrency', undefined, 0);
  const enemy = new HeroView('enemy', state.enemy, theme, 34, false, false, 'concurrency', 19);
  expect(player.armorShell.context.instructions.length).toBeGreaterThan(0);
  expect(descendants(player).filter(c => c instanceof Text).map(c => (c as Text).text)).toContain('7');
  const free = descendants(player.power).find(c => c instanceof Text && c.text === '0') as Text;
  expect(free.style.fill).toBe(0x9affb9); expect(player.powerGlow.visible).toBe(true);
  const powerLabel = descendants(player.power).find(c => c instanceof Text && c.text === theme.hero.heroPowerName) as Text;
  expect(powerLabel.y - powerLabel.height / 2).toBeGreaterThan(free.y + 10.75);
  expect(descendants(enemy).some(c => c instanceof Text && c.text === '二阶段 ≤19')).toBe(true); expect(enemy.powerGlow.visible).toBe(true);
  const phase = new HeroView('enemy', state.enemy, theme, 34, true, false, 'concurrency', 19);
  expect(descendants(phase).some(c => c instanceof Text && c.text.includes('二阶段 ≤'))).toBe(false);
  const caption = descendants(enemy).find(c => c instanceof Text && c.text === '二阶段 ≤19') as Text;
  const bar = enemy.children[enemy.children.indexOf(caption) - 1];
  expect(bar.getLocalBounds().width).toBe(69); // 68px 血条加 1px 外描边。
  for (const threshold of [undefined, 0, -1]) {
    const noPhase = new HeroView('enemy', state.enemy, theme, 34, false, false, 'concurrency', threshold);
    expect(descendants(noPhase).some(c => c instanceof Text && c.text.includes('二阶段 ≤'))).toBe(false);
    noPhase.destroy({ children: true });
  }
  player.destroy({ children: true }); enemy.destroy({ children: true }); phase.destroy({ children: true });
});
it('战局联动使涡轮加速变红并喷汽，示波器随护甲脉冲变金，三种波形可切换', async () => {
  const { createBattle } = await import('../../engine/reducer'), { ENCOUNTERS } = await import('../../engine/encounters');
  const sound = new SoundEngine(), layer = new Container(), fx = new Effects(renderer, layer, new Container(), sound), gadgets = new Gadgets(computeLayout(1280, 800).gadgets, fx);
  const state = createBattle(ENCOUNTERS[0]).state, rotor = gadgets.children[0].children[1], scope = gadgets.children[1].children[2];
  gadgets.syncBattleState(state); gadgets.tick(100, 16); const normal = rotor.rotation;
  state.enemy.hp = state.enemy.maxHp / 2; gadgets.syncBattleState(state); for (let i = 0; i < 80; i++) gadgets.tick(100 + i * 16, 16);
  const start = rotor.rotation; gadgets.tick(1400, 16); expect(rotor.rotation - start).toBeGreaterThan(normal); expect(rotor.tint).toBe(0xff627c); expect(fx.particles.activeCount()).toBeGreaterThan(0);
  gadgets.pulseActivity(2, 0xffd27c); gadgets.tick(1416, 16); expect(scope.tint).toBe(0xffd27c); expect(scope.scale.y).toBeGreaterThan(1);
  for (let i = 1; i <= 3; i++) { gadgets.activate(1); expect(scope.children.findIndex(c => c.visible)).toBe(i % 3); }
  gadgets.destroy({ children: true }); fx.destroy(); layer.destroy(); sound.destroy();
});

it.each(['player', 'enemy'] as const)('%s 轻拍 220ms 内回到原位，重复轻拍复用显示对象和几何', async side => {
  const { createBattle } = await import('../../engine/reducer'), { ENCOUNTERS } = await import('../../engine/encounters');
  const { HeroView } = await import('../HeroView'), state = createBattle(ENCOUNTERS[0]).state;
  const hero = new HeroView(side, state[side], theme, 34, false, true);
  const before = descendants(hero), graphics = before.filter((v): v is Graphics => v instanceof Graphics);
  const geometry = graphics.map(g => g.context.instructions);
  hero.tick(1000); hero.pulseTap(); hero.tick(1000);
  expect(before.some(v => v.scale.x > 1.06)).toBe(true);
  hero.tick(1050); expect(before.some(v => Math.abs(v.rotation) > .01 && Math.abs(v.rotation) <= .06)).toBe(true);
  for (let i = 0; i < 5; i++) { hero.pulseTap(); hero.tick(1050 + i * 16); }
  hero.tick(1500);
  expect(before.every(v => Math.abs(v.rotation) < .0001)).toBe(true);
  expect(descendants(hero)).toEqual(before); expect(graphics.map(g => g.context.instructions)).toEqual(geometry);
  hero.destroy({ children: true });
});


it('只有并发流首次零费技能使用翡翠读数，常规费用和 Boss 冷却分别为冰青和玫瑰粉', async () => {
  const { HeroView } = await import('../HeroView');
  const { createBattle, getHeroPowerCost } = await import('../../engine/reducer');
  const { ENCOUNTERS } = await import('../../engine/encounters');
  const state = createBattle(ENCOUNTERS[0]).state;
  state.relicIds = ['relic_class_concurrency'];
  for (const used of [false, true]) {
    state.player.heroPowerUsedThisBattle = used;
    const cost = getHeroPowerCost(state, 'player');
    const hero = new HeroView('player', state.player, theme, 34, false, true, 'concurrency', undefined, cost);
    const value = descendants(hero.power).find(c => c instanceof Text && c.text === String(cost)) as Text;
    expect(cost).toBe(used ? 2 : 0); expect(value.style.fill).toBe(used ? TITANIUM_BRONZE_TOKENS.pixi.costRim : 0x9affb9);
    hero.destroy({ children: true });
  }
  const cyberHero = new HeroView('player', state.player, theme, 34, false, true, 'concurrency', undefined, 2, 'cyber-cyan');
  expect((descendants(cyberHero.power).find(c => c instanceof Text && c.text === '2') as Text).style.fill).toBe(CYBER_A_TOKENS.pixi.costRim);
  cyberHero.destroy({ children: true });
  state.enemy.heroPowerCooldownLeft = 0;
  const enemy = new HeroView('enemy', state.enemy, theme, 34, false, false);
  expect((descendants(enemy.power).find(c => c instanceof Text && c.text === '0') as Text).style.fill).toBe(CYBER_A_TOKENS.pixi.hpText);
  enemy.destroy({ children: true });
});

it('双方自主呼吸与蓄力只复用既有图形，轻拍优先，省电立即复位', async () => {
  const { createBattle } = await import('../../engine/reducer'), { ENCOUNTERS } = await import('../../engine/encounters');
  const { HeroView } = await import('../HeroView'), state = createBattle(ENCOUNTERS[0]).state;
  state.enemy.heroPowerCooldownLeft = 2;
  for (const side of ['enemy', 'player'] as const) {
    const boss = side === 'enemy';
    const hero = new HeroView(side, state[side], theme, 34, boss, true);
    const { portrait, idleRing } = hero as unknown as { portrait: Container; idleRing: Graphics };
    const before = descendants(hero);
    const peak = boss ? 2925 : 3550;
    hero.tick(peak - 600, 'high'); expect(idleRing.alpha).toBe(0);
    hero.tick(peak, 'high');
    expect(idleRing.alpha).toBeCloseTo(boss ? .86 : .56);
    expect(portrait.scale.x).toBeCloseTo(boss ? 1.062 : 1.028, 4);
    expect(portrait.rotation).toBeCloseTo(boss ? .068 : 0, 4);
    expect(portrait.y).toBeCloseTo(boss ? -4.5 : -1.8, 3);
    expect(hero.powerGlow.visible).toBe(true);
    hero.pulseTap(); hero.tick(peak + 16, 'high');
    expect(idleRing.alpha).toBe(0); expect(portrait.scale.x).toBeGreaterThan(1.05); expect(portrait.y).toBe(0);
    hero.tick(peak + 230, 'high'); expect(idleRing.alpha).toBe(0); expect(portrait.rotation).toBeCloseTo(0, 6);
    const next = peak + (boss ? 4800 : 5600);
    hero.tick(next, 'high'); expect(idleRing.alpha).toBeGreaterThan(0);
    if (boss) expect(portrait.rotation).toBeCloseTo(-.068, 4);
    hero.tick(next, 'eco');
    expect(idleRing.alpha).toBe(0); expect(portrait.scale.x).toBe(1); expect(portrait.rotation).toBeCloseTo(0, 6); expect(portrait.y).toBe(0);
    expect(descendants(hero)).toEqual(before);
    hero.destroy({ children: true });
  }
});

it('双视觉外观的牌桌叠染、底边高度与二阶段中线光粒同步切换', async () => {
  const { createBattle } = await import('../../engine/reducer'), { ENCOUNTERS } = await import('../../engine/encounters');
  const { VISUAL_THEMES } = await import('../../themeTokens');
  const state = createBattle(ENCOUNTERS[0]).state;
  for (const visualTheme of ['titanium-bronze', 'cyber-cyan'] as const) {
    const palette = VISUAL_THEMES[visualTheme].pixi;
    for (const [w, h] of [[390, 844], [844, 390]]) {
      const scene = new BoardScene(renderer, computeLayout(w, h), theme, 'high', visualTheme);
      const { photo, rift, nodes, motes } = scene as unknown as { photo: Sprite; rift: Graphics; nodes: Sprite[]; motes: { sprite: Sprite }[] };
      expect(photo.tint).toBe(palette.photoTint); expect(photo.alpha).toBeCloseTo(palette.photoAlpha);
      expect(scene.children.at(-1)!.height).toBeCloseTo(Math.min(h * .12, 90));
      scene.tick(10, state); expect(rift.tint).toBe(palette.riftCyan);
      expect(nodes[1].tint).toBe(palette.moteIce); expect(motes[0].sprite.tint).toBe(palette.moteCyan);
      scene.tick(20, { ...state, enemyPhaseTwoTriggered: true });
      expect(rift.tint).toBe(palette.riftAlert); expect(nodes[1].tint).toBe(palette.riftViolet);
      expect(motes[0].sprite.tint).toBe(palette.riftAlert);
      scene.destroy();
    }
  }
});

it('外圈发光仅表实时战斗状态（翡翠绿可操作、炽琥珀金连击互斥），场上随从暖金护盾贴框、攻增变绿且亡语/光环带战术徽标', () => {
  const art = new CardArt(renderer);
  const playable = new CardSprite({ def: CARDS_BY_ID.unit_rush_1_1, theme, art, mode: 'hand', width: 102, height: 146, canPlay: true });
  playable.tick(200);
  const pulse = (playable as unknown as { pulse: Graphics; comboGlow: Graphics }).pulse;
  const combo = (playable as unknown as { pulse: Graphics; comboGlow: Graphics }).comboGlow;
  expect(pulse.visible).toBe(true); expect(combo.visible).toBe(false);
  expect(pulse.context.instructions.some(i => i.action === 'stroke' && i.data.style.color === 0x4ef2a1)).toBe(true);
  playable.destroy({ children: true });

  const comboCard = new CardSprite({ def: CARDS_BY_ID.spell_dmg_1_2, theme, art, mode: 'hand', width: 102, height: 146, canPlay: true, comboActive: true });
  comboCard.tick(200);
  const cPulse = (comboCard as unknown as { pulse: Graphics; comboGlow: Graphics }).pulse;
  const cGlow = (comboCard as unknown as { pulse: Graphics; comboGlow: Graphics }).comboGlow;
  expect(cGlow.visible).toBe(true); expect(cPulse.visible).toBe(false);
  expect(cGlow.context.instructions.some(i => i.action === 'stroke' && i.data.style.color === 0xffc94d)).toBe(true);
  comboCard.destroy({ children: true });
  const unplayableCombo = new CardSprite({ def: CARDS_BY_ID.unit_van_2_3, theme, art, mode: 'hand', width: 102, height: 146, canPlay: false, comboActive: true });
  unplayableCombo.tick(200);
  expect((unplayableCombo as unknown as { comboGlow: Graphics }).comboGlow.visible).toBe(false);
  expect((unplayableCombo as unknown as { pulse: Graphics }).pulse.visible).toBe(false);
  // 投影严格位于状态光晕之下，且所有外圈光效均挂入 body 随卡面同步浮动；外圈采用多层柔化羽化而非单层硬边。
  const dropIdx = unplayableCombo.body.getChildIndex(unplayableCombo.dropShadow);
  const pulseIdx = unplayableCombo.body.getChildIndex(unplayableCombo.pulse);
  const hoverIdx = unplayableCombo.body.getChildIndex(unplayableCombo.hoverRim!);
  expect(dropIdx).toBeLessThan(pulseIdx);
  expect(pulseIdx).toBeLessThan(hoverIdx);
  const pulseStrokes = unplayableCombo.pulse.context.instructions.filter(i => i.action === 'stroke');
  expect(pulseStrokes.length).toBeGreaterThanOrEqual(5);
  expect(pulseStrokes[0].data.style.alpha).toBeLessThanOrEqual(.06);
  unplayableCombo.destroy({ children: true });

  // 场上嘲讽随从：外圈绿光与红框贴合盾牌轮廓并跟随 body 浮动，不再被盾牌吞没截断。
  const tauntDef = Object.values(CARDS_BY_ID).find(d => d.type === 'unit' && d.keywords.includes('taunt'))!;
  const tauntUnit = new CardSprite({
    def: tauntDef, theme, art, mode: 'board', width: 116, height: 145, canAttack: true,
    unit: {
      uid: 't', defId: tauntDef.id, owner: 'player', baseAttack: tauntDef.attack ?? 1, baseHealth: tauntDef.health ?? 3,
      attack: tauntDef.attack ?? 1, health: tauntDef.health ?? 3, maxHealth: tauntDef.health ?? 3,
      keywords: [...tauntDef.keywords], auraAtkBonus: 0, hasTaunt: true, hasShield: false, hasRush: false, frozenTurns: 0, summonedThisTurn: false, attacksRemaining: 1,
    },
  });
  tauntUnit.setTarget(true);
  tauntUnit.tick(300);
  expect(tauntUnit.pulse.parent).toBe(tauntUnit.body);
  expect(tauntUnit.targetRing.parent).toBe(tauntUnit.body);
  expect(tauntUnit.body.getChildIndex(tauntUnit.dropShadow)).toBeLessThan(tauntUnit.body.getChildIndex(tauntUnit.pulse));
  expect(tauntUnit.pulse.getLocalBounds().height).toBeGreaterThan(tauntUnit.heightPx + 24);
  expect(tauntUnit.pulse.getLocalBounds().height).toBeLessThan(tauntUnit.heightPx + 48);
  expect(tauntUnit.targetRing.getLocalBounds().height).toBeGreaterThan(tauntUnit.heightPx + 24);
  tauntUnit.destroy({ children: true });

  // 场上随从：暖金护盾贴合卡框不溢出、攻击 Buff 变亮绿、亡语与光环生成专属战术徽标
  const auraDef = CARDS_BY_ID.unit_aura_atk_3_2_3;
  const deathDef = Object.values(CARDS_BY_ID).find(d => d.type === 'unit' && (d.onDeathEffects?.length ?? 0) > 0)!;
  const makeBoardUnit = (def: typeof auraDef, extra: Partial<import('../../engine/types').BoardUnit> = {}) => ({
    uid: 'u', defId: def.id, owner: 'player' as const, baseAttack: def.attack ?? 2, baseHealth: def.health ?? 3,
    attack: (def.attack ?? 2) + 2, health: def.health ?? 3, maxHealth: def.health ?? 3,
    keywords: [...def.keywords], auraAtkBonus: 0, hasTaunt: false, hasShield: true, hasRush: false, frozenTurns: 0, summonedThisTurn: false, attacksRemaining: 1, ...extra,
  });
  const auraCard = new CardSprite({ def: auraDef, theme, art, mode: 'board', width: 116, height: 145, unit: makeBoardUnit(auraDef), canAttack: true });
  const { shield, effectEmblem } = auraCard as unknown as { shield?: Graphics; effectEmblem?: Graphics };
  expect(shield).toBeDefined();
  expect(shield!.context.instructions.some(i => i.action === 'stroke' && i.data.style.color === 0xffe08a)).toBe(true);
  expect(shield!.getLocalBounds().width).toBeLessThanOrEqual(auraCard.widthPx + 2);
  const statTexts = descendants(auraCard.stats).filter((c): c is Text => c instanceof Text);
  expect(statTexts.find(t => t.text === String((auraDef.attack ?? 2) + 2))?.style.fill).toBe(0x70f6a7);
  expect(effectEmblem).toBeDefined();
  auraCard.destroy({ children: true });

  const deathCard = new CardSprite({ def: deathDef, theme, art, mode: 'board', width: 64, height: 86, unit: makeBoardUnit(deathDef, { hasShield: false }) });
  expect((deathCard as unknown as { effectEmblem?: Graphics }).effectEmblem).toBeDefined();
  deathCard.destroy({ children: true });
  art.destroy();
});

it('手机满手牌的一键回滚升级后显示实际护甲，不把整段规则挤进卡面', () => {
  const art = new CardArt(renderer);
  const def = getEffectiveCardDef('spell_instant_rollback_2', true);
  const view = new CardSprite({ def, theme, art, mode: 'hand', width: 92, height: 140, upgraded: true });
  const text = descendants(view).find((v): v is Text => v instanceof Text && !!v.style.wordWrap);
  expect(text?.text).toBe('回手 · 护甲6 · 连击抽1');
  expect(text?.scale.y).toBeGreaterThanOrEqual(.75);
  view.destroy({ children: true });
  art.destroy();
});

it('卡牌装饰统一：双主题普卡联动、冻结晶棱冰霜框与高稀有度嘲讽零穿模', () => {
  const art = new CardArt(renderer);
  const commonDef = CARDS_BY_ID.unit_taunt_1_3;
  const bronzeCard = new CardSprite({ def: commonDef, theme, visualTheme: 'titanium-bronze', art, mode: 'hand', width: 112, height: 156 });
  const cyanCard = new CardSprite({ def: commonDef, theme, visualTheme: 'cyber-cyan', art, mode: 'hand', width: 112, height: 156 });
  const hasFillColor = (sprite: CardSprite, color: number) =>
    descendants(sprite.body).some(c => c instanceof Graphics && c.context.instructions.some(i => i.action === 'fill' && i.data.style.color === color));
  const hasStrokeColor = (sprite: CardSprite, color: number) =>
    descendants(sprite.body).some(c => c instanceof Graphics && c.context.instructions.some(i => i.action === 'stroke' && i.data.style.color === color));

  expect(hasFillColor(bronzeCard, 0x6c5e4b)).toBe(true);
  expect(hasFillColor(cyanCard, 0x4c5f73)).toBe(true);
  bronzeCard.destroy({ children: true });
  cyanCard.destroy({ children: true });

  // 冻结单位采用晶棱冰霜镀层框（#9ef0ff 外霜边 + #e6feff 内棱边）
  const rushDef = CARDS_BY_ID.unit_rush_draw_2_2_1;
  const frozenUnit = new CardSprite({
    def: rushDef, theme, visualTheme: 'titanium-bronze', art, mode: 'board', width: 100, height: 125,
    unit: {
      uid: 'f', defId: rushDef.id, owner: 'player', baseAttack: 2, baseHealth: 1, attack: 2, health: 1, maxHealth: 1,
      keywords: ['rush', 'onDeath'], hasShield: false, hasTaunt: false, hasRush: true, summonedThisTurn: false, attacksRemaining: 0, frozenTurns: 1, auraAtkBonus: 0,
    },
  });
  expect(hasStrokeColor(frozenUnit, 0x9ef0ff)).toBe(true);
  expect(hasStrokeColor(frozenUnit, 0xe6feff)).toBe(true);
  frozenUnit.destroy({ children: true });

  // 传说嘲讽单位贴合盾尖绘制冷钛金纹章盾冠并收敛外翼，边界控制在盾框安全范围内
  const legTauntDef = CARDS_BY_ID.unit_tank_6_4_8;
  const legTaunt = new CardSprite({
    def: legTauntDef, theme, visualTheme: 'titanium-bronze', art, mode: 'board', width: 100, height: 125,
    unit: {
      uid: 'lt', defId: legTauntDef.id, owner: 'player', baseAttack: 4, baseHealth: 8, attack: 4, health: 8, maxHealth: 8,
      keywords: ['taunt', 'shield'], hasShield: true, hasTaunt: true, hasRush: false, summonedThisTurn: false, attacksRemaining: 1, frozenTurns: 0, auraAtkBonus: 0,
    },
  });
  expect(hasFillColor(legTaunt, 0x38f2e6)).toBe(true);
  expect(legTaunt.body.getLocalBounds().width).toBeLessThanOrEqual(legTaunt.widthPx + 38);
  legTaunt.destroy({ children: true });
  art.destroy();
});
