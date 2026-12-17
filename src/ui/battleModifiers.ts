import type { BattleModifier } from '../engine';
/** 同一结构化收益在诊断结论与星图中使用一致的玩家文案。 */
export function battleModifierLabel(modifier: BattleModifier): string {
  switch (modifier.kind) {
    case 'weaken_enemy_hp': return `下战敌方生命 -${modifier.amount}`;
    case 'strip_enemy_card': return '移除敌方王牌';
    case 'player_start_armor': return `开局 +${modifier.amount} 护甲`;
    case 'player_start_draw': return `开局额外抽 ${modifier.amount} 张牌`;
  }
}
