import type { ArchetypeId, CardDef, CardEffect, HeroClassId, Keyword, TargetSpec } from './types';

const unit = (id: string, cost: number, attack: number, health: number, archetype: ArchetypeId,
  keywords: Keyword[] = [], extra: Partial<CardDef> = {}): CardDef =>
  ({ id, type: 'unit', cost, attack, health, archetype, keywords, targetSpec: 'none', ...extra });
const spell = (id: string, cost: number, archetype: ArchetypeId, effects: CardEffect[],
  targetSpec: TargetSpec = 'none', extra: Partial<CardDef> = {}): CardDef =>
  ({ id, type: 'spell', cost, archetype, keywords: [], targetSpec, onPlayEffects: effects, ...extra });
const definitions: CardDef[] = [
  unit('enemy_zombie_coro_1_2_1', 1, 2, 1, 'enemy', ['rush']),
  unit('enemy_full_scan_2_1_4', 2, 1, 4, 'enemy', ['taunt']),
  spell('enemy_penetration_wave_2', 2, 'enemy', [{ type: 'damage', amount: 2 }, { type: 'draw', amount: 1 }], 'enemy_character'),
  spell('enemy_retry_storm_3', 3, 'enemy', [{ type: 'summon', defId: 'token_boss_1_1', count: 2 }]),
  unit('enemy_mem_leak_3_2_4', 3, 2, 4, 'enemy', ['onDeath'], {
    onDeathEffects: [{ type: 'summon', defId: 'token_boss_1_1', count: 1 }],
  }),
  spell('enemy_deadlock_chain_3', 3, 'enemy', [{ type: 'damage', amount: 1 }, { type: 'freeze_unit' }], 'enemy_unit'),
  spell('enemy_timeout_flood_4', 4, 'enemy', [{ type: 'damage_all_enemies', amount: 2 }]),
  unit('enemy_split_pulse_5_4_5', 5, 4, 5, 'enemy', ['shield', 'onPlay'], {
    onPlayEffects: [{ type: 'damage_all_enemies', amount: 1 }],
  }),
  unit('token_rush_1_1', 1, 1, 1, 'token', ['rush'], { isToken: true }),
  unit('token_copy_2_2', 2, 2, 2, 'token', ['rush'], { isToken: true }),
  unit('token_taunt_2_2', 2, 2, 2, 'token', ['taunt'], { isToken: true }),
  unit('token_boss_1_1', 1, 1, 1, 'token', [], { isToken: true }),
  unit('token_boss_3_2', 3, 3, 2, 'token', ['rush'], { isToken: true }),
  unit('unit_rush_1_1', 1, 2, 1, 'starter', ['rush']),
  unit('unit_taunt_1_3', 1, 1, 3, 'starter', ['taunt']),
  unit('unit_shield_2_2', 2, 2, 2, 'starter', ['shield']),
  unit('unit_onplay_draw_2_1', 2, 2, 1, 'starter', ['onPlay', 'onDeath'], { onPlayEffects: [{ type: 'draw', amount: 1 }], onDeathEffects: [{ type: 'gain_armor', amount: 1 }] }),
  unit('unit_van_2_3', 2, 2, 3, 'starter', [], { shieldIfSolo: true }),
  unit('unit_taunt_3_2_5', 3, 2, 5, 'starter', ['taunt']),
  unit('unit_onplay_dmg_3_3_2', 3, 3, 2, 'starter', ['onPlay'], {
    targetSpec: 'any_character', onPlayEffects: [{ type: 'damage', amount: 2 }],
  }),
  spell('spell_dmg_1_2', 1, 'starter', [{ type: 'damage', amount: 2 }, { type: 'combo_damage', amount: 1 }], 'any_character'),
  spell('spell_buff_2', 2, 'starter', [{ type: 'buff_unit', attack: 2, health: 2 }], 'ally_unit'),
  spell('spell_draw_2', 2, 'starter', [{ type: 'draw', amount: 2 }]),
  spell('spell_aoe_3_2', 3, 'starter', [{ type: 'damage_all_enemies', amount: 2 }]),
  unit('unit_death_summon_4_3_3', 4, 3, 3, 'starter', ['onDeath'], {
    onDeathEffects: [{ type: 'summon', defId: 'token_copy_2_2', count: 1 }],
  }),
  unit('unit_onplay_spawn_2_1_1', 2, 1, 1, 'swarm', ['onPlay'], {
    onPlayEffects: [{ type: 'summon', defId: 'token_rush_1_1', count: 1 }],
  }),
  spell('spell_spawn_two_3', 3, 'swarm', [{ type: 'summon', defId: 'token_copy_2_2', count: 2 }], 'none', {
    overload: 1, keywords: ['overload'],
  }),
  unit('unit_aura_atk_3_2_3', 3, 2, 3, 'swarm', [], { aura: { allyAtkBonus: 1 } }),
  spell('spell_team_buff_4', 4, 'swarm', [{ type: 'buff_all_allies', attack: 2, health: 1 }, { type: 'gain_energy', amount: 1 }]),
  unit('unit_rush_big_5_5_3', 5, 5, 3, 'swarm', ['rush', 'onPlay'], { onPlayEffects: [{ type: 'draw', amount: 1 }] }),
  unit('unit_onplay_buff_all_6_4_5', 6, 4, 5, 'swarm', ['onPlay'], {
    costReductionPerAllyUnit: 1,
    onPlayEffects: [{ type: 'buff_all_allies', attack: 1, health: 1, otherOnly: true, grantRush: true }],
  }),
  unit('unit_shield_taunt_3_2_3', 3, 2, 3, 'defense', ['taunt', 'shield']),
  spell('spell_give_shield_heal_2', 2, 'defense', [{ type: 'give_shield' }, { type: 'gain_armor_per_shield', amount: 2 }], 'ally_unit'),
  unit('unit_onplay_heal_4_3_4', 4, 3, 4, 'defense', ['onPlay'], { onPlayEffects: [{ type: 'heal_hero', amount: 5 }] }),
  unit('unit_death_aoe_4_3_2', 4, 3, 2, 'defense', ['taunt', 'onDeath'], {
    onDeathEffects: [{ type: 'damage_all_enemies', amount: 2 }],
  }),
  unit('unit_tank_6_4_8', 6, 4, 8, 'defense', ['taunt', 'shield']),
  spell('spell_bounce_1', 1, 'control', [{ type: 'bounce_unit' }], 'any_unit'),
  spell('spell_freeze_dmg_2', 2, 'control', [{ type: 'damage', amount: 2, doubleIfFrozen: true }, { type: 'freeze_unit' }], 'enemy_unit'),
  spell('spell_aoe_freeze_4', 4, 'control', [{ type: 'damage_all_enemies', amount: 1 }, { type: 'freeze_all_enemies' }]),
  spell('spell_destroy_5', 5, 'control', [{ type: 'destroy_unit' }], 'enemy_unit'),
  spell('spell_big_burst_6', 6, 'control', [{ type: 'damage', amount: 6, doubleIfFrozen: true }], 'any_character'),
  unit('unit_rush_draw_2_2_1', 2, 2, 1, 'swarm', ['rush', 'onDeath'], { onDeathEffects: [{ type: 'draw', amount: 1 }] }),
  spell('spell_spawn_three_4', 4, 'swarm', [{ type: 'summon', defId: 'token_rush_1_1', count: 3 }], 'none', { overload: 1, keywords: ['overload'] }),
  unit('unit_onplay_energy_3_2_3', 3, 2, 4, 'swarm', ['onPlay'], { onPlayEffects: [{ type: 'gain_energy', amount: 1 }] }),
  unit('unit_aura_rush_5_3_5', 5, 3, 5, 'swarm', ['taunt'], { aura: { allyAtkBonus: 1 } }),
  unit('unit_taunt_heal_2_1_4', 2, 1, 4, 'defense', ['taunt', 'onPlay'], { onPlayEffects: [{ type: 'gain_armor', amount: 2 }] }),
  spell('spell_shield_all_3', 3, 'defense', [{ type: 'give_shield_all_allies' }]),
  unit('unit_shield_draw_3_3_2', 3, 3, 2, 'defense', ['shield', 'onPlay'], { onPlayEffects: [{ type: 'draw', amount: 1 }] }),
  unit('unit_taunt_death_heal_5_3_6', 5, 3, 6, 'defense', ['taunt', 'onDeath'], { onDeathEffects: [{ type: 'heal_hero', amount: 5 }] }),
  unit('unit_big_shield_7_5_7', 7, 5, 7, 'defense', ['taunt', 'shield', 'onPlay'], { onPlayEffects: [{ type: 'gain_armor', amount: 4 }] }),
  spell('spell_dmg_draw_2_1', 2, 'control', [{ type: 'damage', amount: 1 }, { type: 'draw', amount: 1 }], 'any_character'),
  spell('spell_aoe_heavy_5_4', 5, 'control', [{ type: 'damage_all_enemies', amount: 4 }], 'none', { overload: 1, keywords: ['overload'] }),
  unit('unit_onplay_freeze_3_2_4', 3, 2, 4, 'control', ['onPlay', 'freeze'], { targetSpec: 'enemy_unit', targetOptionalWhenEmpty: true, onPlayEffects: [{ type: 'freeze_unit' }] }),
  unit('unit_onplay_dmg_4_4_3', 4, 4, 3, 'control', ['onPlay'], { onPlayEffects: [{ type: 'damage_all_enemies', amount: 1 }] }),
  spell('spell_debuff_draw_1', 1, 'control', [{ type: 'freeze_unit' }, { type: 'draw', amount: 1 }], 'enemy_unit'),
  unit('unit_onplay_buff_2_2_2', 2, 2, 2, 'data', ['onPlay'], { targetSpec: 'ally_unit', targetOptionalWhenEmpty: true, onPlayEffects: [{ type: 'buff_unit', attack: 1, health: 2 }, { type: 'gain_armor', amount: 1 }] }),
  unit('unit_draw_death_3_3_3', 3, 3, 2, 'data', ['onPlay'], { onPlayEffects: [{ type: 'draw', amount: 1 }, { type: 'combo_gain_energy', amount: 1 }] }),
  spell('spell_cas_buff_1', 1, 'data', [{ type: 'buff_unit', attack: 2, health: 0 }, { type: 'give_shield' }], 'ally_unit'),
  unit('unit_onplay_spawn_4_2_4', 4, 2, 4, 'data', ['onPlay'], { onPlayEffects: [{ type: 'summon', defId: 'token_copy_2_2', count: 1 }] }),
  spell('spell_idempotent_3', 3, 'data', [{ type: 'draw', amount: 2 }, { type: 'gain_armor', amount: 4 }]),
  unit('unit_death_buff_4_3_4', 4, 3, 4, 'data', ['onDeath'], { onDeathEffects: [{ type: 'buff_all_allies', attack: 1, health: 1 }] }),
  unit('unit_mvcc_5_4_5', 5, 4, 5, 'data', ['shield', 'onPlay'], { onPlayEffects: [{ type: 'summon', defId: 'token_rush_1_1', count: 1 }] }),
  spell('spell_tcc_combo_5', 5, 'data', [{ type: 'damage_all_enemies', amount: 2 }, { type: 'buff_all_allies', attack: 1, health: 1 }, { type: 'heal_hero', amount: 3 }]),
  unit('unit_replica_canary_3_2_4', 3, 2, 4, 'defense', ['shield', 'onPlay'], { onPlayEffects: [{ type: 'heal_hero', amount: 2 }] }),
  unit('unit_atomic_view_2_2_3', 2, 2, 2, 'data', ['onPlay'], { onPlayEffects: [{ type: 'combo_draw', amount: 1 }] }),
  unit('unit_ledger_projector_4_3_5', 4, 3, 5, 'data', ['onPlay', 'onDeath'], {
    onPlayEffects: [{ type: 'draw', amount: 1 }], onDeathEffects: [{ type: 'heal_hero', amount: 3 }],
  }),
  unit('unit_spi_hook_3_3_3', 3, 3, 2, 'swarm', ['rush', 'onPlay'], { onPlayEffects: [{ type: 'combo_gain_energy', amount: 1 }] }),
  unit('unit_fsm_dispatcher_5_4_5', 5, 4, 5, 'defense', ['onPlay'], {
    onPlayEffects: [{ type: 'summon', defId: 'token_taunt_2_2', count: 1 }, { type: 'heal_hero', amount: 2 }],
  }),
  unit('unit_dag_orchestrator_6_5_5', 6, 5, 5, 'control', ['onPlay'], { onPlayEffects: [{ type: 'damage_all_enemies', amount: 2 }, { type: 'draw', amount: 1 }] }),
  spell('spell_two_phase_freeze_2', 2, 'control', [{ type: 'damage', amount: 2, doubleIfFrozen: true }, { type: 'freeze_unit' }, { type: 'on_kill_draw', amount: 1 }], 'enemy_unit'),
  spell('spell_delayed_draw_ticket_3', 3, 'swarm', [{ type: 'draw', amount: 2 }, { type: 'gain_energy', amount: 1 }]),
  spell('spell_fatigue_exit_2', 2, 'control', [{ type: 'bounce_unit' }, { type: 'heal_hero', amount: 3 }], 'enemy_unit'),
  spell('spell_reconcile_audit_4', 5, 'defense', [{ type: 'gain_armor', amount: 4 }, { type: 'buff_all_allies', attack: 1, health: 1 }, { type: 'give_shield_all_allies' }]),
  spell('spell_instant_rollback_2', 2, 'control', [{ type: 'bounce_unit', costModifier: 0 }, { type: 'gain_armor', amount: 4 }, { type: 'combo_draw', amount: 1 }], 'enemy_unit'),
  spell('spell_flamegraph_probe_2', 2, 'control', [{ type: 'damage', amount: 3 }, { type: 'draw', amount: 1 }, { type: 'on_kill_gain_energy', amount: 1 }], 'enemy_character'),
  spell('spell_shadow_loadtest_3', 3, 'swarm', [{ type: 'summon', defId: 'token_shadow_1_1', count: 2 }, { type: 'gain_armor', amount: 3 }]),
  unit('unit_race_detector_2_2_2', 2, 2, 2, 'data', ['onPlay'], { targetSpec: 'enemy_unit', targetOptionalWhenEmpty: true,
    onPlayEffects: [{ type: 'freeze_unit' }, { type: 'gain_armor', amount: 2 }] }),
  unit('token_shadow_1_1', 1, 1, 1, 'token', ['rush'], { isToken: true }),
  unit('enemy_lock_table_tx_4_2_6', 4, 2, 6, 'enemy', ['taunt', 'onPlay'], { onPlayEffects: [{ type: 'freeze_random_enemy' }] }),
  unit('unit_hpa_autoscaler_3_2_3', 3, 2, 3, 'swarm', ['taunt', 'onPlay'], {
    onPlayEffects: [{ type: 'scale_self_by_allies', atkPerAlly: 1, hpPerAlly: 1, thresholdForSummon: 2, summonDefId: 'token_rush_1_1' }],
  }),
  spell('spell_canary_fanout_2', 2, 'swarm', [
    { type: 'buff_all_allies', attack: 1, health: 1 }, { type: 'if_allies_at_least', count: 3, draw: 1, gainEnergy: 1 },
  ]),
  spell('spell_graceful_drain_1', 1, 'swarm', [{ type: 'sacrifice_ally', draw: 1, gainEnergy: 1 }], 'ally_unit'),
  unit('unit_gc_reaper_5_4_4', 5, 4, 4, 'swarm', ['rush', 'onPlay'], {
    costReductionPerAllyDiedThisTurn: 1, onPlayEffects: [{ type: 'reaper_entry_burst', aoePerDeath: 1, selfBuffPerDeath: 1 }],
  }),
  unit('unit_shield_reflector_3_2_4', 3, 2, 4, 'defense', ['shield'], { passiveTrigger: 'on_ally_shield_break' }),
  spell('spell_circuit_counter_3', 3, 'defense', [
    { type: 'give_shield' }, { type: 'buff_unit', attack: 1, health: 2 },
    { type: 'if_shield_broken_this_turn', damageAllEnemies: 2, draw: 1 },
  ], 'ally_unit'),
  spell('spell_armor_slam_2', 2, 'defense', [
    { type: 'gain_armor', amount: 2 }, { type: 'damage_equal_armor', minDamage: 2 },
  ], 'enemy_character'),
  unit('unit_fortress_bastion_5_3_7', 5, 3, 7, 'defense', ['taunt', 'onPlay'], {
    onPlayEffects: [{ type: 'gain_armor', amount: 4 }, { type: 'damage_equal_armor', minDamage: 1, halfAoe: true }],
  }),
  unit('unit_frost_sentinel_2_2_3', 2, 2, 3, 'control', ['freeze'], { passiveTrigger: 'on_enemy_frozen' }),
  spell('spell_cryo_shatter_4', 4, 'control', [
    { type: 'cryo_shatter_all', frozenDamage: 5, energyPerHit: 1 },
  ], 'none', { keywords: ['freeze'] }),
  spell('spell_pipeline_zero_0', 0, 'control', [{ type: 'discount_spells_this_turn', amount: 1, drawIfSpellPlayed: 1 }]),
  unit('unit_script_runner_3_2_3', 3, 2, 3, 'control', ['onPlay'], {
    onPlayEffects: [{ type: 'spell_chain_random_hits', damagePerHit: 2, minHits: 1, maxHits: 5 }],
  }),
];
export const CARDS_BY_ID: Readonly<Record<string, CardDef>> = Object.fromEntries(definitions.map(card => [card.id, card]));
export const STARTER_DECK_IDS = definitions.filter(card => card.archetype === 'starter').map(card => card.id);
export const COLLECTIBLE_CARD_IDS = definitions.filter(card => !card.isToken && card.archetype !== 'enemy').map(card => card.id);
export const ENEMY_CARD_IDS = definitions.filter(card => card.archetype === 'enemy').map(card => card.id);
export const TOKEN_CARD_IDS = definitions.filter(card => card.isToken).map(card => card.id);
const sharedStarterIds = ['unit_rush_1_1', 'unit_taunt_1_3', 'unit_onplay_draw_2_1', 'spell_dmg_1_2'];
export const CLASS_STARTER_DECK_IDS: Readonly<Record<HeroClassId, readonly string[]>> = {
  concurrency: [...sharedStarterIds, 'unit_onplay_spawn_2_1_1', 'unit_rush_draw_2_2_1', 'unit_aura_atk_3_2_3',
    'spell_spawn_two_3', 'spell_team_buff_4', 'unit_death_summon_4_3_3', 'spell_graceful_drain_1', 'unit_hpa_autoscaler_3_2_3'],
  resilience: [...sharedStarterIds, 'unit_shield_2_2', 'unit_van_2_3', 'unit_taunt_heal_2_1_4', 'spell_give_shield_heal_2',
    'unit_death_aoe_4_3_2', 'spell_shield_all_3', 'unit_shield_reflector_3_2_4', 'spell_armor_slam_2'],
  ops: [...sharedStarterIds, 'spell_debuff_draw_1', 'unit_race_detector_2_2_2', 'spell_aoe_freeze_4', 'spell_dmg_draw_2_1',
    'spell_draw_2', 'unit_onplay_freeze_3_2_4', 'unit_frost_sentinel_2_2_3', 'spell_pipeline_zero_0'],
};

/** 升级只改变当前卡牌；召唤出的衍生物沿用自身基础定义。 */
export function getEffectiveCardDef(defId: string, upgraded = false): CardDef {
  const base = CARDS_BY_ID[defId];
  if (!base) throw new Error(`Unknown card: ${defId}`);
  const card = structuredClone(base);
  if (!upgraded) return card;
  if (card.type === 'unit') {
    card.attack = card.attack! + (card.cost >= 5 ? 2 : 1);
    card.health = card.health! + 1;
    return card;
  }
  let improved = false;
  for (const effect of card.onPlayEffects ?? []) {
    if (effect.type === 'discount_spells_this_turn') { effect.amount++; improved = true; }
    if (card.cost < 2) continue;
    if (effect.type === 'damage' || effect.type === 'damage_all_enemies') { effect.amount++; improved = true; }
    if (effect.type === 'heal_hero' || effect.type === 'gain_armor') { effect.amount += 2; improved = true; }
    if (effect.type === 'buff_unit' || effect.type === 'buff_all_allies') { effect.attack++; effect.health++; improved = true; }
  }
  // 抽牌、召唤和功能效果保持数量；低费法术也通过减费获得明确收益。
  if (!improved) card.cost = Math.max(0, card.cost - 1);
  return card;
}
export interface UpgradeSummary {
  before: CardDef; after: CardDef;
  costDelta: number; attackDelta: number; healthDelta: number;
}
/** 结构化对比由主题层生成显示文案。 */
export function getUpgradeSummary(defId: string): UpgradeSummary {
  const before = getEffectiveCardDef(defId);
  const after = getEffectiveCardDef(defId, true);
  return { before, after, costDelta: after.cost - before.cost,
    attackDelta: (after.attack ?? 0) - (before.attack ?? 0), healthDelta: (after.health ?? 0) - (before.health ?? 0) };
}
