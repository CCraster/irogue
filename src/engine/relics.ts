import type { RelicDef } from './types';
export const RELICS: readonly RelicDef[] = [
  { id: 'relic_class_concurrency', trigger: 'first_hero_power', starterClass: 'concurrency', tier: 'starter' },
  { id: 'relic_class_resilience', trigger: 'shield_broken', starterClass: 'resilience', tier: 'starter' },
  { id: 'relic_class_ops', trigger: 'first_spell_and_frozen_damage', starterClass: 'ops', tier: 'starter' },
  { id: 'relic_spell_discount', trigger: 'spell_cost', tier: 'normal' },
  { id: 'relic_extra_draw', trigger: 'turn_start', tier: 'normal' },
  { id: 'relic_start_energy', trigger: 'battle_start', tier: 'normal' },
  { id: 'relic_unit_hp_plus_1', trigger: 'unit_summoned', tier: 'normal' },
  { id: 'relic_hero_power_1', trigger: 'hero_power_cost', tier: 'normal' },
  { id: 'relic_first_unit_shield', trigger: 'first_unit_played', tier: 'normal' },
  { id: 'relic_spell_damage_plus_1', trigger: 'spell_damage', tier: 'normal' },
  { id: 'relic_cheat_death', trigger: 'lethal_damage', tier: 'normal' },
  { id: 'relic_rush_atk_plus_1', trigger: 'unit_summoned', tier: 'normal' },
  { id: 'relic_taunt_hp_plus_2', trigger: 'unit_summoned', tier: 'normal' },
  { id: 'relic_battle_start_draw', trigger: 'battle_start', tier: 'normal' },
  { id: 'relic_overload_immune', trigger: 'overload', tier: 'normal' },
  { id: 'relic_death_heal', trigger: 'unit_died', tier: 'normal' },
  { id: 'relic_end_turn_buff', trigger: 'turn_end', tier: 'normal' },
  { id: 'relic_cdc_sync_heal', trigger: 'turn_start', tier: 'normal' },
  { id: 'relic_ab_experiment_discount', trigger: 'battle_start', tier: 'normal' },
  { id: 'relic_dynamic_pacing_atk', trigger: 'turn_start', tier: 'normal' },
  { id: 'relic_bff_hydration_shield', trigger: 'battle_start', tier: 'normal' },
  { id: 'relic_swarm_elastic_core', trigger: 'unit_summoned', tier: 'normal' },
  { id: 'relic_reclaim_capacitor', trigger: 'unit_died', tier: 'normal' },
  { id: 'relic_shield_prism_array', trigger: 'shield_broken', tier: 'normal' },
  { id: 'relic_armor_forge_coil', trigger: 'turn_end', tier: 'normal' },
  { id: 'relic_cryo_resonance_lens', trigger: 'unit_frozen', tier: 'normal' },
  { id: 'relic_script_macro_engine', trigger: 'spell_cast', tier: 'normal' },
  // 规则版本 2+ 新增六件核心破规插件（每职业两件），不出现在普通一层遗物池。
  { id: 'relic_gc_collector', trigger: 'ally_death_every_3', tier: 'core', classAffinity: 'concurrency' },
  { id: 'relic_event_sourcing', trigger: 'third_spell_replay', tier: 'core', classAffinity: 'ops' },
  { id: 'relic_occ_amplifier', trigger: 'second_distinct_buff', tier: 'core', classAffinity: 'concurrency' },
  { id: 'relic_active_active_cluster', trigger: 'first_cost3_ally_death', tier: 'core', classAffinity: 'resilience' },
  { id: 'relic_overload_scheduler', trigger: 'energy_overdraft', tier: 'core', classAffinity: 'ops' },
  { id: 'relic_hot_cold_migration', trigger: 'enter_high_load', tier: 'core', classAffinity: 'resilience' },
  // 规则版本 3+ 新增三套第二开局配置专属初始插件（每次仅装备一个初始插件，不进入奖励或商店池）。
  { id: 'relic_loadout_recycle', trigger: 'first_ally_death_player_turn', starterClass: 'concurrency', tier: 'starter' },
  { id: 'relic_loadout_counter', trigger: 'first_armor_loss_damage', starterClass: 'resilience', tier: 'starter' },
  { id: 'relic_loadout_script', trigger: 'first_discounted_zero_spell', starterClass: 'ops', tier: 'starter' },
];
export const RELICS_BY_ID: Readonly<Record<string, RelicDef>> = Object.fromEntries(RELICS.map(relic => [relic.id, relic]));
export const CORE_RELIC_IDS: readonly string[] = RELICS.filter(r => r.tier === 'core').map(r => r.id);
export const NORMAL_RELIC_IDS: readonly string[] = RELICS.filter(r => r.tier === 'normal').map(r => r.id);
export const LOADOUT_STARTER_RELIC_IDS: readonly string[] = [
  'relic_loadout_recycle',
  'relic_loadout_counter',
  'relic_loadout_script',
];
