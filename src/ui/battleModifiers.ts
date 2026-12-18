import type { BattleModifier, DeckCardEntry, TimedRunEffect } from '../engine';
import type { ThemePack } from '../themes/types';
/** 同一结构化收益在诊断结论与星图中使用一致的玩家文案。 */
export function battleModifierLabel(modifier: BattleModifier): string {
  switch (modifier.kind) {
    case 'weaken_enemy_hp': return `下战敌方生命 -${modifier.amount}`;
    case 'strip_enemy_card': return '移除敌方王牌';
    case 'player_start_armor': return `开局 +${modifier.amount} 护甲`;
    case 'player_start_draw': return `开局额外抽 ${modifier.amount} 张牌`;
  }
}

/** 长期持续效果的统一展示文案，用于星图、事件结果、实验室与战前提示。 */
export function timedRunEffectLabel(effect: TimedRunEffect, theme?: ThemePack, deck?: readonly DeckCardEntry[]): string {
  const duration = effect.bossOnly ? '首领战生效' : `剩 ${effect.remainingBattles} 战`;
  switch (effect.kind) {
    case 'start_load_plus_2': return `开局负载 +2（${duration}）`;
    case 'start_summon_rush_1_1': return `开局召唤 1/1 突袭（${duration}）`;
    case 'turn2_energy_minus_1': return `第 2 回合算力 -1（${duration}）`;
    case 'first_draw_discount_1': {
      const card = effect.targetCardUid ? deck?.find(c => c.uid === effect.targetCardUid) : undefined;
      const name = card && theme ? theme.cards[card.defId]?.name : undefined;
      return `${name ? `「${name}」` : '指定牌'}首抽费用 -1（${duration}）`;
    }
    case 'enemy_start_armor_4': return `敌方开局 +4 护甲（${duration}）`;
    case 'first_card_extra_load_1': return `每回合首牌负载 +1（${duration}）`;
    case 'start_armor_3': return `开局 +3 护甲（${duration}）`;
    case 'enemy_first_cd_minus_1': return `敌首技后冷却 -1（${duration}）`;
    case 'boss_start_load_plus_3': return `首领战开局负载 +3（${duration}）`;
  }
}
