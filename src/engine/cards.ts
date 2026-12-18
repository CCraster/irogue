import type { ArchetypeId, CardDef, CardEffect, CardLabMod, CardRarity, HeroClassId, Keyword, RulesVersion, TargetSpec } from './types';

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

/** 规则版本 1+ 的四张重做技术卡定义；绝不原地修改旧版 CARDS_BY_ID，保证旧征程行为稳定。 */
const V1_REWORKED_CARDS: Readonly<Record<string, (upgraded: boolean) => CardDef>> = {
  spell_idempotent_3: upgraded => ({
    ...CARDS_BY_ID.spell_idempotent_3,
    cost: 3,
    keywords: [],
    targetSpec: 'none',
    onPlayEffects: [
      { type: 'draw', amount: 2 },
      { type: 'gain_armor', amount: 2 },
      { type: 'idempotent_mark', ...(upgraded ? { loadReduction: 2 } : {}) },
    ],
  }),
  spell_tcc_combo_5: upgraded => ({
    ...CARDS_BY_ID.spell_tcc_combo_5,
    cost: 5,
    keywords: [],
    targetSpec: 'none',
    onPlayEffects: [
      { type: 'damage_all_enemies', amount: upgraded ? 3 : 2 },
      { type: 'tcc_transaction', upgraded },
    ],
  }),
  spell_cas_buff_1: upgraded => ({
    ...CARDS_BY_ID.spell_cas_buff_1,
    cost: 1,
    keywords: [],
    targetSpec: 'ally_unit',
    onPlayEffects: [
      { type: 'cas_verify', successAtk: 2, successHp: upgraded ? 1 : 0, failAtk: 1, failLoadReduction: upgraded ? 3 : 2 },
    ],
  }),
  unit_fsm_dispatcher_5_4_5: upgraded => ({
    ...CARDS_BY_ID.unit_fsm_dispatcher_5_4_5,
    cost: 5,
    attack: 4,
    health: upgraded ? 6 : 5,
    keywords: [],
    targetSpec: 'none',
    onPlayEffects: undefined,
    fsmEngine: true,
  }),
};

const EPIC_CARD_IDS = new Set<string>([
  'spell_canary_fanout_2', 'spell_circuit_counter_3', 'unit_script_runner_3_2_3',
  'spell_team_buff_4', 'unit_rush_big_5_5_3', 'unit_onplay_heal_4_3_4', 'unit_death_aoe_4_3_2',
  'spell_aoe_freeze_4', 'spell_destroy_5', 'spell_spawn_three_4', 'unit_aura_rush_5_3_5',
  'unit_taunt_death_heal_5_3_6', 'spell_aoe_heavy_5_4', 'unit_onplay_dmg_4_4_3',
  'unit_onplay_spawn_4_2_4', 'unit_death_buff_4_3_4', 'unit_mvcc_5_4_5', 'unit_ledger_projector_4_3_5',
]);
const LEGENDARY_CARD_IDS = new Set<string>([
  'unit_gc_reaper_5_4_4', 'unit_fortress_bastion_5_3_7', 'spell_cryo_shatter_4',
  'unit_onplay_buff_all_6_4_5', 'unit_tank_6_4_8', 'spell_big_burst_6', 'unit_big_shield_7_5_7',
  'spell_tcc_combo_5', 'unit_fsm_dispatcher_5_4_5', 'unit_dag_orchestrator_6_5_5', 'spell_reconcile_audit_4',
]);

/** 引擎侧稀有度分级（与主题层卡牌稀有度保持一致，用于市场定价与构筑统计）。 */
export function getCardRarity(defId: string): CardRarity {
  if (LEGENDARY_CARD_IDS.has(defId)) return 'legendary';
  if (EPIC_CARD_IDS.has(defId)) return 'epic';
  const card = CARDS_BY_ID[defId];
  return card && card.archetype === 'starter' ? 'common' : 'rare';
}

/** 规则版本 2+ 的十二张专项机制升级定义，覆盖原有通用属性升级，保持旧版本 0/1 行为不变。 */
export const V2_BESPOKE_UPGRADE_IDS: readonly string[] = [
  'unit_rush_draw_2_2_1',
  'unit_death_summon_4_3_3',
  'unit_hpa_autoscaler_3_2_3',
  'unit_gc_reaper_5_4_4',
  'unit_shield_reflector_3_2_4',
  'unit_shield_draw_3_3_2',
  'unit_fortress_bastion_5_3_7',
  'unit_frost_sentinel_2_2_3',
  'unit_script_runner_3_2_3',
  'spell_canary_fanout_2',
  'spell_armor_slam_2',
  'spell_cryo_shatter_4',
];

const V2_BESPOKE_UPGRADES: Readonly<Record<string, (base: CardDef) => CardDef>> = {
  unit_rush_draw_2_2_1: base => ({
    ...base,
    onDeathEffects: [{ type: 'draw', amount: 1 }, { type: 'change_load', delta: -2 }],
  }),
  unit_death_summon_4_3_3: base => ({
    ...base,
    onDeathEffects: [{ type: 'summon', defId: 'token_copy_2_2', count: 2 }],
  }),
  unit_hpa_autoscaler_3_2_3: base => ({
    ...base,
    onPlayEffects: [{ type: 'scale_self_by_allies', atkPerAlly: 1, hpPerAlly: 1, thresholdForSummon: 1, summonDefId: 'token_rush_1_1' }],
  }),
  unit_gc_reaper_5_4_4: base => ({
    ...base,
    onPlayEffects: [{ type: 'reaper_entry_burst', aoePerDeath: 1, selfBuffPerDeath: 1, shieldIfDeathsAtLeast: 2 }],
  }),
  unit_shield_reflector_3_2_4: base => ({
    ...base,
    shieldBreakFirstLoadReduction: 2,
  }),
  unit_shield_draw_3_3_2: base => ({
    ...base,
    onPlayEffects: [{ type: 'draw', amount: 1 }, { type: 'high_load_taunt_hp', healthBonus: 2 }],
  }),
  unit_fortress_bastion_5_3_7: base => ({
    ...base,
    onPlayEffects: [{ type: 'gain_armor', amount: 4 }, { type: 'damage_equal_armor', minDamage: 2, halfAoe: true, roundUpHalf: true }],
  }),
  unit_frost_sentinel_2_2_3: base => ({
    ...base,
    keywords: base.keywords.includes('onPlay') ? [...base.keywords] : ['onPlay', ...base.keywords],
    onPlayEffects: [{ type: 'freeze_highest_enemy' }],
  }),
  unit_script_runner_3_2_3: base => ({
    ...base,
    onPlayEffects: [{ type: 'spell_chain_random_hits', damagePerHit: 2, minHits: 1, maxHits: 7 }],
  }),
  spell_canary_fanout_2: base => ({
    ...base,
    onPlayEffects: [
      { type: 'buff_all_allies', attack: 1, health: 1 },
      { type: 'if_allies_at_least', count: 2, draw: 1, gainEnergy: 1 },
    ],
  }),
  spell_armor_slam_2: base => ({
    ...base,
    onPlayEffects: [
      { type: 'gain_armor', amount: 3 },
      { type: 'damage_equal_armor', minDamage: 2, onKillLoadDelta: -3 },
    ],
  }),
  spell_cryo_shatter_4: base => ({
    ...base,
    onPlayEffects: [
      { type: 'cryo_shatter_all', frozenDamage: 5, energyPerHit: 1, loadReductionPerFrozen: 1, maxLoadReduction: 3 },
    ],
  }),
};

/** 实验室永久改造仅修改该实例对应的有效卡牌定义，与营地升级可共存。 */
export function applyLabModToCardDef(card: CardDef, labMod?: CardLabMod): CardDef {
  if (!labMod) return card;
  const copy = structuredClone(card);
  if (labMod.kind === 'cost_minus_1') {
    copy.cost = Math.max(0, copy.cost - 1);
    return copy;
  }
  if (copy.type === 'unit' && !copy.keywords.includes(labMod.keyword)) {
    copy.keywords.push(labMod.keyword);
  }
  return copy;
}

/** 规则版本 2+ 的防御续航校准：压缩永久回血与廉价叠甲，使容灾体系与跨战血量压力保持一致。 */
function applyV2BaseBalance(card: CardDef): void {
  if (card.id === 'unit_onplay_heal_4_3_4' && card.onPlayEffects?.[0]?.type === 'heal_hero') {
    card.onPlayEffects[0].amount = 3;
  } else if (card.id === 'unit_taunt_death_heal_5_3_6' && card.onDeathEffects?.[0]?.type === 'heal_hero') {
    card.onDeathEffects[0].amount = 3;
  } else if (card.id === 'spell_give_shield_heal_2' && card.onPlayEffects?.[1]?.type === 'gain_armor_per_shield') {
    card.onPlayEffects[1].amount = 1;
  } else if (card.id === 'unit_taunt_heal_2_1_4' && card.onPlayEffects?.[0]?.type === 'gain_armor') {
    card.health = 3;
    card.onPlayEffects[0].amount = 1;
  } else if (card.id === 'spell_reconcile_audit_4' && card.onPlayEffects?.[0]?.type === 'gain_armor') {
    card.onPlayEffects[0].amount = 2;
  } else if (card.id === 'unit_big_shield_7_5_7' && card.onPlayEffects?.[0]?.type === 'gain_armor') {
    card.onPlayEffects[0].amount = 2;
  } else if (card.id === 'unit_replica_canary_3_2_4' && card.onPlayEffects?.[0]?.type === 'heal_hero') {
    card.onPlayEffects[0].amount = 1;
  } else if (card.id === 'unit_tank_6_4_8') {
    card.health = 7;
  } else if (card.id === 'unit_fortress_bastion_5_3_7') {
    card.health = 6;
    if (card.onPlayEffects?.[0]?.type === 'gain_armor') card.onPlayEffects[0].amount = 3;
  } else if (card.id === 'unit_shield_draw_3_3_2') {
    card.attack = 2;
  }
}

/** 升级只改变当前卡牌；召唤出的衍生物沿用自身基础定义。规则版本默认为 0 以兼容历史测试与旧存档。 */
export function getEffectiveCardDef(defId: string, upgraded = false, rulesVersion: RulesVersion = 0, labMod?: CardLabMod): CardDef {
  const base = CARDS_BY_ID[defId];
  if (!base) throw new Error(`Unknown card: ${defId}`);
  if (rulesVersion >= 1 && Object.hasOwn(V1_REWORKED_CARDS, defId)) {
    return applyLabModToCardDef(structuredClone(V1_REWORKED_CARDS[defId](upgraded)), labMod);
  }
  const card = structuredClone(base);
  if (rulesVersion >= 2) applyV2BaseBalance(card);
  if (!upgraded) return applyLabModToCardDef(card, labMod);
  if (rulesVersion >= 2 && Object.hasOwn(V2_BESPOKE_UPGRADES, defId)) {
    return applyLabModToCardDef(structuredClone(V2_BESPOKE_UPGRADES[defId](card)), labMod);
  }
  if (card.type === 'unit') {
    card.attack = card.attack! + (card.cost >= 5 ? 2 : 1);
    card.health = card.health! + 1;
    return applyLabModToCardDef(card, labMod);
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
  return applyLabModToCardDef(card, labMod);
}

export type UpgradeMechanismChange =
  | { kind: 'on_death_load_delta'; delta: number }
  | { kind: 'on_death_summon_count'; before: number; after: number }
  | { kind: 'ally_threshold_reduced'; before: number; after: number }
  | { kind: 'entry_shield_on_deaths'; minDeaths: number }
  | { kind: 'first_shield_break_load_delta'; delta: number }
  | { kind: 'high_load_taunt_hp'; healthBonus: number }
  | { kind: 'armor_half_aoe_ceil'; minBefore: number; minAfter: number }
  | { kind: 'on_play_freeze_highest' }
  | { kind: 'chain_max_hits'; before: number; after: number }
  | { kind: 'armor_gain_and_kill_load'; armorBefore: number; armorAfter: number; killLoadDelta: number }
  | { kind: 'frozen_hit_load_reduction'; perFrozen: number; maxReduction: number }
  | { kind: 'idempotent_extra_load_delta'; delta: number }
  | { kind: 'tcc_upgraded_values'; aoeBefore: number; aoeAfter: number; buffAtkBefore: number; buffAtkAfter: number }
  | { kind: 'cas_upgraded_values'; successHpAfter: number; failLoadBefore: number; failLoadAfter: number }
  | { kind: 'fsm_completed_armor'; armorGain: number };

export interface UpgradeSummary {
  before: CardDef; after: CardDef;
  costDelta: number; attackDelta: number; healthDelta: number;
  mechanismChanges: UpgradeMechanismChange[];
}

function deriveMechanismChanges(defId: string, rulesVersion: RulesVersion): UpgradeMechanismChange[] {
  if (rulesVersion >= 1) {
    if (defId === 'spell_idempotent_3') return [{ kind: 'idempotent_extra_load_delta', delta: -2 }];
    if (defId === 'spell_tcc_combo_5') return [{ kind: 'tcc_upgraded_values', aoeBefore: 2, aoeAfter: 3, buffAtkBefore: 1, buffAtkAfter: 2 }];
    if (defId === 'spell_cas_buff_1') return [{ kind: 'cas_upgraded_values', successHpAfter: 1, failLoadBefore: 2, failLoadAfter: 3 }];
    if (defId === 'unit_fsm_dispatcher_5_4_5') return [{ kind: 'fsm_completed_armor', armorGain: 2 }];
  }
  if (rulesVersion < 2) return [];
  switch (defId) {
    case 'unit_rush_draw_2_2_1': return [{ kind: 'on_death_load_delta', delta: -2 }];
    case 'unit_death_summon_4_3_3': return [{ kind: 'on_death_summon_count', before: 1, after: 2 }];
    case 'unit_hpa_autoscaler_3_2_3': return [{ kind: 'ally_threshold_reduced', before: 2, after: 1 }];
    case 'unit_gc_reaper_5_4_4': return [{ kind: 'entry_shield_on_deaths', minDeaths: 2 }];
    case 'unit_shield_reflector_3_2_4': return [{ kind: 'first_shield_break_load_delta', delta: -2 }];
    case 'unit_shield_draw_3_3_2': return [{ kind: 'high_load_taunt_hp', healthBonus: 2 }];
    case 'unit_fortress_bastion_5_3_7': return [{ kind: 'armor_half_aoe_ceil', minBefore: 1, minAfter: 2 }];
    case 'unit_frost_sentinel_2_2_3': return [{ kind: 'on_play_freeze_highest' }];
    case 'unit_script_runner_3_2_3': return [{ kind: 'chain_max_hits', before: 5, after: 7 }];
    case 'spell_canary_fanout_2': return [{ kind: 'ally_threshold_reduced', before: 3, after: 2 }];
    case 'spell_armor_slam_2': return [{ kind: 'armor_gain_and_kill_load', armorBefore: 2, armorAfter: 3, killLoadDelta: -3 }];
    case 'spell_cryo_shatter_4': return [{ kind: 'frozen_hit_load_reduction', perFrozen: 1, maxReduction: 3 }];
    default: return [];
  }
}

/** 结构化对比由主题层生成显示文案。 */
export function getUpgradeSummary(defId: string, rulesVersion: RulesVersion = 0, labMod?: CardLabMod): UpgradeSummary {
  const before = getEffectiveCardDef(defId, false, rulesVersion, labMod);
  const after = getEffectiveCardDef(defId, true, rulesVersion, labMod);
  return {
    before,
    after,
    costDelta: after.cost - before.cost,
    attackDelta: (after.attack ?? 0) - (before.attack ?? 0),
    healthDelta: (after.health ?? 0) - (before.health ?? 0),
    mechanismChanges: deriveMechanismChanges(defId, rulesVersion),
  };
}
