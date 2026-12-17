import { describe, expect, it } from 'vitest';
import { Graphics } from 'pixi.js';
import { backendCyberTheme } from '../../themes/backend-cyber';
import { CARDS_BY_ID } from '../../engine/cards';
import { ENCOUNTERS } from '../../engine/encounters';
import { createBattle, getLegalActions, reduceBattle } from '../../engine/reducer';
import { CARD_ART_KEYS, drawCardArt } from '../CardArt';
import { SoundEngine, type SoundKind } from '../Sound';
import { applyViewEvent } from '../ViewState';

describe('渲染层外部契约', () => {
  it('V2 主题数量跟随引擎；新增和未知图案均有矢量兜底', () => {
    const keys = Object.values(backendCyberTheme.cards).map(card => card.iconKey);
    expect(keys).toHaveLength(Object.keys(CARDS_BY_ID).length);
    for (const key of [...keys, ...CARD_ART_KEYS, 'future-theme-icon']) {
      const g = new Graphics(); drawCardArt(g, key, 0x55dfff);
      expect(g.context.instructions.length).toBeGreaterThan(30); g.destroy();
    }
  });
  it('无 AudioContext 的 Node 环境支持完整音效 API 和重复销毁', async () => {
    const sound = new SoundEngine(); await sound.unlock();
    const kinds: SoundKind[] = ['draw', 'hover', 'playUnit', 'playSpell', 'attack', 'hit', 'shieldBreak', 'freeze', 'heal', 'heroHit', 'turnChange', 'victory', 'defeat', 'uiClick', 'cardPick'];
    for (const kind of kinds) sound.play(kind);
    sound.setMuted(true); expect(sound.isMuted()).toBe(true); sound.destroy(); sound.destroy(); await sound.unlock();
  });
  it('展示事件推进保留引擎输入，抽牌和召唤不会重复插入', () => {
    const input = createBattle(ENCOUNTERS[0], { deckIds: Array(12).fill('unit_rush_1_1') }).state, original = structuredClone(input), visual = structuredClone(input);
    const action = getLegalActions(input).find(a => a.type === 'PLAY_CARD')!;
    const result = reduceBattle(input, action);
    for (const event of result.events) applyViewEvent(visual, event);
    expect(input).toEqual(original);
    expect(visual.player.hand).toEqual(result.state.player.hand);
    expect(visual.player.board.map(u => u.uid)).toEqual(result.state.player.board.map(u => u.uid));
    for (const event of result.events) if (event.type === 'UNIT_SUMMONED') applyViewEvent(visual, event);
    expect(visual.player.board).toHaveLength(result.state.player.board.length);
  });
  it('V2 升级抽牌保留牌库实例属性，gain_energy 和回合末插件事件照常推进', () => {
    const state = createBattle(ENCOUNTERS[0]).state;
    state.player.deck = [{ uid: 'gold', defId: 'spell_draw_2', upgraded: true, costModifier: -1 }];
    applyViewEvent(state, { type: 'CARD_DRAWN', side: 'player', cardUid: 'gold', defId: 'spell_draw_2' });
    expect(state.player.hand.find(c => c.uid === 'gold')).toMatchObject({ upgraded: true, costModifier: -1 });
    applyViewEvent(state, { type: 'ENERGY_CHANGE', side: 'player', energy: 4, maxEnergy: 3, lockedNextTurn: 1 });
    applyViewEvent(state, { type: 'RELIC_TRIGGERED', relicId: 'relic_end_turn_buff' }); expect(state.player.energy).toBe(4);
  });

});

it('展示副本顺序推进护甲吸收、连击计数和首次技能使用，最终与引擎数值一致', () => {
  const state = createBattle(ENCOUNTERS[0]).state;
  applyViewEvent(state, { type: 'ARMOR_GAINED', side: 'player', amount: 5, totalArmor: 5 });
  const hp = state.player.hp;
  applyViewEvent(state, { type: 'DAMAGE_DEALT', target: { kind: 'hero', side: 'player' }, amount: 3, source: 'test', remainingHp: hp });
  expect(state.player.armor).toBe(2);
  applyViewEvent(state, { type: 'DAMAGE_DEALT', target: { kind: 'hero', side: 'player' }, amount: 4, source: 'test', remainingHp: hp - 2 });
  expect(state.player.armor).toBe(0); expect(state.player.hp).toBe(hp - 2);
  applyViewEvent(state, { type: 'CARD_PLAYED', side: 'player', cardUid: 'test', defId: 'spell_draw_2', costPaid: 2 });
  expect(state.player.cardsPlayedThisTurn).toBe(1);
  applyViewEvent(state, { type: 'HERO_POWER_USED', side: 'player' }); expect(state.player.heroPowerUsedThisBattle).toBe(true);
  applyViewEvent(state, { type: 'TURN_START', side: 'player', turn: 2, maxEnergy: 2, energy: 2, lockedEnergy: 0 });
  expect(state.player.cardsPlayedThisTurn).toBe(0); expect(state.player.heroPowerUsedThisBattle).toBe(true);
});
