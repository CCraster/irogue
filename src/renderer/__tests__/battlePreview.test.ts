import { describe, it, expect } from 'vitest';
import { createBattle, reduceBattle, MAX_HAND_SIZE } from '../../engine/reducer';
import { getEnemyNextIntent } from '../../engine/ai';
import { ENCOUNTERS_BY_ID } from '../../engine/encounters';
import { CARDS_BY_ID } from '../../engine/cards';
import { addCard, addUnit, attack } from '../../engine/__tests__/helpers';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { formatCard } from '../../themes/formatCard';
import { battlePreview } from '../BattlePreview';
import { epicMotif, signatures, trajectory } from '../CardPerformance';

const face = { kind: 'hero', side: 'enemy' } as const;

function abyss() {
  const s = createBattle(ENCOUNTERS_BY_ID.enc_boss_abyss, { playerClassId: 'ops' }).state;
  s.enemy.hp = 22;
  s.player.hand = [];
  s.enemy.hand = [];
  s.enemy.board = [];
  s.player.board = [];
  s.player.energy = 10;
  s.mulliganDone = true;
  return s;
}

describe('出手预判和实战共用同一次动作的规则', () => {
  it('箭手入场后达到三个友军，本次转阶段改判反铺场，预览保留原局面', () => {
    const s = abyss();
    addUnit(s, 'unit_rush_1_1');
    addUnit(s, 'unit_rush_1_1');
    const action = { type: 'PLAY_CARD', cardUid: addCard(s, 'unit_onplay_dmg_3_3_2'), target: face } as const;
    const before = structuredClone(s);
    expect(battlePreview(s, action).text).toContain('群伤 2');
    expect(s).toEqual(before);
    const result = reduceBattle(s, action).state;
    expect(result.enemyAdaptiveMode).toBe('anti_swarm');
    expect(result.player.board).toHaveLength(0);
  });
  it('先加甲再出伤，动态识别反甲而非冻结', () => {
    const s = abyss();
    s.player.armor = 2;
    const cardUid = addCard(s, 'spell_armor_slam_2');
    s.player.hand[0].upgraded = true;
    const action = { type: 'PLAY_CARD', cardUid, target: face } as const;
    const view = battlePreview(s, action);
    expect(view.text).toContain('反甲 3');
    expect(reduceBattle(s, action).state.enemyAdaptiveMode).toBe('anti_armor');
  });
  it.each(['法术自伤', '空牌疲劳'])('%s 造成己方失败时不提示斩杀', reason => {
    const s = abyss();
    s.player.hp = 1;
    s.player.deck = [];
    const self = reason === '法术自伤';
    const cardUid = addCard(s, self ? 'spell_big_burst_6' : 'spell_dmg_draw_2_1');
    const view = battlePreview(s, { type: 'PLAY_CARD', cardUid, target: self ? {kind: 'hero', side:'player'} : face });
    expect(view.text).toContain('我方败北');
    expect(view.text).not.toContain('斩杀');
  });
  it('反伤被动涉及随机数时不预测确定的伤亡和阶段', () => {
    const s = abyss();
    const a = addUnit(s, 'unit_shield_reflector_3_2_4');
    a.hasShield = true;
    const b = addUnit(s, 'enemy_full_scan_2_1_4', 'enemy');
    expect(battlePreview(s, attack(a.uid, {kind:'unit', uid:b.uid}))).toMatchObject({
      text: '随机目标', targetKilled: false, attackerKilled: false, phase: false,
    });
  });
  it('直接伤害已经跨线，破盾随机反击保留之前的确定结果', () => {
    const s = abyss();
    s.enemy.hp = 31;
    s.player.armor = 8;
    addUnit(s, 'unit_shield_reflector_3_2_4').hasShield = true;
    addUnit(s, 'enemy_full_scan_2_1_4', 'enemy');
    const action = { type: 'PLAY_CARD', cardUid: addCard(s, 'spell_armor_slam_2'), target: face } as const;
    expect(getEnemyNextIntent(s).kind).toBe('phase2');
    expect(battlePreview(s, action).text).toContain('-10  转阶段 · 破盾 · 反甲  随机目标');
    for (const r of [0, .99]) expect(reduceBattle(s, action, () => r).state.enemyAdaptiveMode).toBe('anti_armor');
  });
  it('无目标的入场抽牌也会预警疲劳败北', () => {
    const s = abyss();
    s.player.hp = 1;
    s.player.deck = [];
    const cardUid = addCard(s, 'unit_onplay_draw_2_1');
    expect(battlePreview(s, {type: 'PLAY_CARD', cardUid})).toMatchObject({ defeat: true, text: '我方败北' });
  });
  it('回手按目标所属阵营检查手牌上限', () => {
    const s = abyss();
    const b = addUnit(s, 'enemy_full_scan_2_1_4', 'enemy');
    const cardUid = addCard(s, 'spell_bounce_1');
    const action = { type: 'PLAY_CARD', cardUid, target: {kind:'unit', uid:b.uid} } as const;
    for (let i = 0; i < MAX_HAND_SIZE - 1; i++) addCard(s, 'enemy_full_scan_2_1_4', 'enemy');
    expect(battlePreview(s, action).text).toBe('回手');
    addCard(s, 'enemy_full_scan_2_1_4', 'enemy');
    expect(battlePreview(s, action).text).toContain('满手');
  });
  it('11 张传说各自拥有演出，21 张史诗覆盖四种演出，法术覆盖五种轨迹', () => {
    const cards = Object.values(CARDS_BY_ID).filter(c => !c.isToken);
    const rarity = (value: string) => cards.filter(c => theme.cards[c.id]?.rarity === value);
    expect(Object.keys(signatures).sort()).toEqual(rarity('legendary').map(c => c.id).sort());
    expect(new Set(Object.values(signatures)).size).toBe(11);
    expect(rarity('epic')).toHaveLength(21);
    expect(new Set(rarity('epic').map(epicMotif)).size).toBe(4);
    expect(new Set(cards.filter(c => c.type === 'spell').map(trajectory)).size).toBe(5);
  });
});

it('升级文案精确区分敌方角色与场上节点', () => {
  for (const id of ['spell_flamegraph_probe_2', 'spell_armor_slam_2', 'enemy_penetration_wave_2']) {
    expect(formatCard(theme, id, true).rulesText).toContain('敌方角色');
  }
  expect(formatCard(theme, 'spell_bounce_1', true).rulesText).toContain('场上节点');
});
