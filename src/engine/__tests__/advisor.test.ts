import { describe, expect, it } from 'vitest';
import { advise, publicPosition } from '../advisor';
import { ENCOUNTERS } from '../encounters';
import { getLegalActions, previewAction, reduceBattle } from '../reducer';
import { addCard, addUnit, fixture } from './helpers';

function position() {
  const state = fixture();
  state.player.deck.length = state.enemy.deck.length = 5;
  state.mulliganDone = true;
  return state;
}

describe('战术参谋只提供当前可见局面的合法第一步', () => {
  it('换牌、敌方回合及结束后静默', () => {
    const state = position();
    expect(advise({ ...state, mulliganDone: false })).toBeNull();
    expect(advise({ ...state, activeSide: 'enemy' })).toBeNull();
    expect(advise({ ...state, phase: 'ended', winner: 'player' })).toBeNull();
  });
  it('预演不修改真实状态，移除嘲讽后能继续斩杀', () => {
    const state = position();
    state.enemy.hp = 4;
    const blocker = addUnit(state, 'unit_taunt_1_3', 'enemy'); blocker.health = 2;
    addUnit(state, 'unit_tank_6_4_8');
    addCard(state, 'spell_dmg_1_2');
    const before = structuredClone(state);
    const result = advise(state)!;
    expect(result).toMatchObject({ kind: 'lethal', steps: 2, action: { type: 'PLAY_CARD', target: { uid: blocker.uid } } });
    expect(getLegalActions(state)).toContainEqual(result.action);
    expect(advise(state)).toEqual(result);
    expect(state).toEqual(before);
    const next = reduceBattle(state, result.action).state;
    expect(reduceBattle(next, advise(next)!.action).state.winner).toBe('player');
  });
  it('计入群体增益，护甲足以抵挡时撤销斩杀', () => {
    const state = position();
    state.player.energy = 4; state.enemy.hp = 4;
    addUnit(state, 'unit_van_2_3'); addCard(state, 'spell_team_buff_4');
    expect(advise(state)).toMatchObject({ kind: 'lethal', action: { type: 'PLAY_CARD' } });
    state.enemy.armor = 3;
    expect(advise(state)?.kind).not.toBe('lethal');
  });
  it('未知抽牌和敌方手牌顺序无法影响建议', () => {
    const state = position();
    state.player.energy = 3; state.enemy.hp = 3;
    addCard(state, 'spell_dmg_draw_2_1'); addCard(state, 'spell_big_burst_6');
    addCard(state, 'enemy_timeout_flood_4', 'enemy');
    state.player.deck[0].defId = 'spell_dmg_1_2';
    const first = advise(state);
    expect(first?.kind).not.toBe('lethal');
    state.player.deck.reverse();
    state.enemy.hand[0].defId = 'enemy_zombie_coro_1_2_1';
    state.enemy.deck[0].defId = 'enemy_timeout_flood_4';
    expect(advise(state)).toEqual(first);
    const visible = publicPosition(state);
    expect(visible.enemy.hand).toEqual([]);
    expect(visible.player.deck).toHaveLength(state.player.deck.length);
    expect(JSON.stringify(visible)).not.toContain('spell_dmg_1_2');
  });
  it('随机反射只有部分结果可赢时不能断言斩杀', () => {
    const state = position();
    state.player.energy = 0; state.enemy.hp = 2;
    addUnit(state, 'unit_shield_reflector_3_2_4'); addUnit(state, 'enemy_full_scan_2_1_4', 'enemy');
    const attack = getLegalActions(state).find(a => a.type === 'ATTACK')!;
    expect(previewAction(state, attack).random).toBe(true);
    expect(advise(state)?.kind).not.toBe('lethal');
  });
  it.each(ENCOUNTERS.filter(e => e.hasPhaseTwo))('只有现在能触发 $id 时提醒，护甲会改变结论', boss => {
    const state = position();
    state.encounterId = boss.id; state.enemy.hp = boss.phaseTwoHpThreshold! + 1;
    state.player.energy = 1; state.player.heroPowerUsedThisTurn = true;
    addCard(state, 'spell_dmg_1_2');
    expect(advise(state)?.kind).toBe('boss_hazard');
    state.enemy.armor = 2;
    expect(advise(state)?.kind).toBe('tactical');
    state.enemy.armor = 0; state.enemy.hp = 2;
    expect(advise(state)?.kind).toBe('lethal');
  });
  it('禁止为了抢在冻结前攻击而触发致死的亡语抽牌', () => {
    const state = position();
    state.encounterId = 'enc_boss_deadlock'; state.enemy.hp = 18;
    state.player.hp = 1; state.player.deck = []; state.player.energy = 4;
    addUnit(state, 'unit_rush_draw_2_2_1'); addUnit(state, 'enemy_full_scan_2_1_4', 'enemy');
    addCard(state, 'spell_dmg_1_2');
    const attack = getLegalActions(state).find(a => a.type === 'ATTACK')!;
    expect(reduceBattle(state, attack).state.winner).toBe('enemy');
    const advice = advise(state)!;
    expect(advice.kind).toBe('boss_hazard');
    expect(advice.action.type).not.toBe('ATTACK');
    expect(advice.reason).not.toContain('先攻击');
    expect(reduceBattle(state, advice.action).state.winner).not.toBe('enemy');
  });
  it('无可用动作时只建议结束回合', () => {
    const state = position(); state.player.energy = 0; state.player.heroPowerUsedThisTurn = true;
    expect(advise(state)).toMatchObject({ kind: 'tactical', action: { type: 'END_TURN' } });
  });
});
