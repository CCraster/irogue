import { CARDS_BY_ID, COLLECTIBLE_CARD_IDS } from './cards';
import { RELICS } from './relics';

export type CampaignId = 'campaign_genesis' | 'campaign_surge' | 'campaign_incident' | 'campaign_abyss';
export interface CampaignDef {
  id: CampaignId; order: number; layers: number; requiresCleared?: CampaignId[];
  supportsAscension: boolean;
  cardPoolIds: readonly string[]; relicPoolIds: readonly string[];
  eventIds: readonly string[]; diagnosticEventIds: readonly string[];
  /** v7 中段开始轮换的普通战池，前三层分别使用 l1 和打乱后的 l2、l3。 */
  regularEncounterIds: readonly string[];
  encounterByLayer: { l1: string; l2: string; l3: string; l4Elite: string; l5: string; l6: string; l7Elite: string; l7Battle: string; l8: string; l10Boss: string };
}
const genesis = ['unit_onplay_spawn_2_1_1', 'unit_rush_draw_2_2_1', 'unit_aura_atk_3_2_3', 'unit_rush_big_5_5_3', 'unit_aura_rush_5_3_5', 'unit_spi_hook_3_3_3', 'spell_spawn_two_3', 'spell_spawn_three_4', 'unit_shield_taunt_3_2_3', 'unit_taunt_heal_2_1_4', 'spell_give_shield_heal_2', 'unit_onplay_heal_4_3_4', 'spell_bounce_1', 'spell_freeze_dmg_2', 'unit_onplay_freeze_3_2_4', 'spell_cas_buff_1', 'unit_atomic_view_2_2_3', 'spell_two_phase_freeze_2', 'unit_race_detector_2_2_2',
  'unit_hpa_autoscaler_3_2_3', 'spell_canary_fanout_2', 'unit_frost_sentinel_2_2_3', 'spell_cryo_shatter_4'];
const surge = ['unit_onplay_buff_2_2_2', 'unit_draw_death_3_3_3', 'unit_onplay_spawn_4_2_4', 'spell_idempotent_3', 'unit_death_buff_4_3_4', 'unit_mvcc_5_4_5', 'spell_tcc_combo_5', 'unit_ledger_projector_4_3_5', 'spell_reconcile_audit_4', 'unit_shield_draw_3_3_2', 'spell_shield_all_3', 'unit_tank_6_4_8', 'unit_taunt_death_heal_5_3_6', 'spell_delayed_draw_ticket_3', 'spell_dmg_draw_2_1', 'spell_debuff_draw_1',
  'spell_graceful_drain_1', 'unit_gc_reaper_5_4_4', 'unit_shield_reflector_3_2_4', 'spell_circuit_counter_3'];
// 应急战役收录重甲和连招组件，以及前两章以外的通用牌。
const incident = COLLECTIBLE_CARD_IDS.filter(id => CARDS_BY_ID[id].archetype !== 'starter' && !genesis.includes(id) && !surge.includes(id));
const relicIds = RELICS.filter(r => r.tier === 'normal').map(r => r.id);
const chapterRelics = [
  ['relic_swarm_elastic_core', 'relic_cryo_resonance_lens'],
  ['relic_reclaim_capacitor', 'relic_shield_prism_array'],
  ['relic_armor_forge_coil', 'relic_script_macro_engine'],
];
const make = (id: CampaignId, order: number, cardPoolIds: readonly string[], eventIds: string[], diagnosticEventIds: string[],
  [entry, regular, alternate, elite, secondElite, boss]: [string, string, string, string, string, string], l7Battle = regular): CampaignDef => ({
  id, order, layers: 10, supportsAscension: true, cardPoolIds,
  relicPoolIds: id === 'campaign_abyss' ? relicIds : [...relicIds.slice(0, 18).filter((_, i) => i % 3 === order - 1), ...chapterRelics[order - 1]],
  eventIds: [...eventIds, ...diagnosticEventIds], diagnosticEventIds,
  regularEncounterIds: [entry, regular, alternate],
  encounterByLayer: { l1: entry, l2: regular, l3: alternate, l4Elite: elite, l5: regular, l6: regular, l7Elite: secondElite, l7Battle, l8: regular, l10Boss: boss },
});
const chapters: readonly CampaignDef[] = [
  make('campaign_genesis', 1, genesis, ['event_entry_boundary', 'event_concurrency_contract'], ['diag_idl_breaking_change', 'diag_race_detector'], ['enc_1_script', 'enc_2_leak', 'enc_genesis_chan_block', 'enc_elite_race', 'enc_elite_wild_coro', 'enc_boss_deadlock']),
  make('campaign_surge', 2, surge, ['event_index_route', 'event_consistency_recovery', 'event_cache_pattern'], ['diag_online_ddl_lock', 'diag_redis_bigkey'], ['enc_surge_entry', 'enc_surge_cache', 'enc_surge_replica_lag', 'enc_elite_lock_table', 'enc_elite_bigkey', 'enc_boss_partition']),
  make('campaign_incident', 3, incident, ['event_release_drill', 'event_failover_drill'], ['diag_golden_five_min', 'diag_pprof_flamegraph'], ['enc_incident_entry', 'enc_incident_retry', 'enc_incident_cascade', 'enc_incident_pressure', 'enc_elite_split_brain', 'enc_5_spike']),
];
// 混合战役前段沿用各章低费阵容，高生命前排从中段开始出现。
const abyss = make('campaign_abyss', 4, COLLECTIBLE_CARD_IDS, chapters.flatMap(c => [...c.eventIds].filter(id => !c.diagnosticEventIds.includes(id))), chapters.flatMap(c => [...c.diagnosticEventIds]), ['enc_1_script', 'enc_surge_cache', 'enc_incident_entry', 'enc_elite_split_brain', 'enc_4_avalanche', 'enc_boss_abyss'], 'enc_3_slow_query');
abyss.regularEncounterIds = ['enc_surge_cache', 'enc_3_slow_query', 'enc_incident_retry'];
abyss.requiresCleared = ['campaign_genesis', 'campaign_surge', 'campaign_incident'];
export const CAMPAIGNS: readonly CampaignDef[] = [...chapters, abyss];
export const CAMPAIGNS_BY_ID: Readonly<Record<CampaignId, CampaignDef>> = Object.fromEntries(CAMPAIGNS.map(c => [c.id, c])) as Record<CampaignId, CampaignDef>;
export function isCampaignId(value: unknown): value is CampaignId { return typeof value === 'string' && Object.hasOwn(CAMPAIGNS_BY_ID, value); }
export function isCampaignUnlocked(id: CampaignId, cleared: readonly CampaignId[], debug = false): boolean {
  return debug || (CAMPAIGNS_BY_ID[id].requiresCleared ?? []).every(required => cleared.includes(required));
}
