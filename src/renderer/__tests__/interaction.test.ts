import { describe, expect, it } from 'vitest';
import { createBattle, reduceBattle } from '../../engine/reducer';
import { ENCOUNTERS } from '../../engine/encounters';
import { dragTilt, rejectionReason, visualResolution } from '../Interaction';
import type { Hit } from '../DragController';
function setup(defId = 'unit_rush_1_1') {
  const initial = createBattle(ENCOUNTERS[0]).state; initial.player.energy = 10; initial.player.hand = [{ uid: 'card', defId }];
  const state = reduceBattle(initial, { type: 'PLAY_CARD', cardUid: 'card' }).state;
  const unit = state.player.board[0], hit: Hit = { kind: 'unit', uid: unit.uid, defId, side: 'player', draggable: false };
  return { state, unit, hit };
}
describe('合法动作拒绝原因与视觉设置边界', () => {
  it('明确区分费用不足与5槽已满', () => {
    const { state, unit } = setup(); state.player.hand = [{ uid: 'card', defId: 'unit_van_2_3' }]; state.player.energy = 1;
    const hit: Hit = { kind: 'hand', uid: 'card', defId: 'unit_van_2_3', draggable: false };
    expect(rejectionReason(state, hit)).toBe('算力不足'); state.player.energy = 10;
    state.player.board = Array.from({ length: 5 }, (_, i) => ({ ...unit, uid: `u${i}` })); expect(rejectionReason(state, hit)).toBe('战场已满（5/5）');
  });
  it('冻结、刚部署、突袭限制与嘲讽阻挡均使用准确原因', () => {
    const { state, unit, hit } = setup(); unit.frozenTurns = 1; expect(rejectionReason(state, hit)).toBe('该节点已被冻结'); unit.frozenTurns = 0;
    expect(rejectionReason(state, hit, { kind: 'hero', side: 'enemy' })).toBe('突袭首回合只能攻击敌方节点');
    state.enemy.board = [{ ...unit, uid: 'taunt', owner: 'enemy', hasTaunt: true }];
    expect(rejectionReason(state, hit, { kind: 'hero', side: 'enemy' })).toBe('必须先攻击嘲讽目标');
    expect(rejectionReason(state, hit, { kind: 'unit', uid: 'taunt' })).toBeUndefined();
    const fresh = setup('unit_van_2_3'); expect(rejectionReason(fresh.state, fresh.hit)).toBe('本回合刚部署，下回合才能攻击');
  });
  it('弹性倾角受速度驱动且限幅；高低画质均限制渲染分辨率', () => {
    expect(dragTilt(1)).toBe(.015); expect(dragTilt(100)).toBe(.26); expect(dragTilt(-100)).toBe(-.26);
    expect(visualResolution(3, 'eco')).toBe(1.5); expect(visualResolution(3, 'high')).toBe(2); expect(visualResolution(1, 'high')).toBe(1); expect(visualResolution(NaN, 'eco')).toBe(1);
  });
});
