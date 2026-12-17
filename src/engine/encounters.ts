import type { EncounterDef } from './types';

const baseEncounters: readonly EncounterDef[] = [
  { id: 'enc_1_script', tier: 'normal', stage: 1, maxHp: 16, heroPowerCooldown: 2, heroPowerId: 'summon_small',
    // 低费突袭与定点伤害持续抢占前期节奏。
    deckCardIds: [
      'enemy_zombie_coro_1_2_1', 'enemy_zombie_coro_1_2_1', 'enemy_zombie_coro_1_2_1', 'enemy_zombie_coro_1_2_1',
      'enemy_zombie_coro_1_2_1', 'enemy_zombie_coro_1_2_1', 'enemy_penetration_wave_2', 'enemy_penetration_wave_2',
      'enemy_penetration_wave_2', 'enemy_penetration_wave_2', 'enemy_retry_storm_3', 'enemy_retry_storm_3',
      'enemy_zombie_coro_1_2_1', 'enemy_penetration_wave_2',
    ] },
  { id: 'enc_2_leak', tier: 'normal', stage: 2, maxHp: 22, heroPowerCooldown: 1, heroPowerId: 'summon_small',
    // 亡语补位与多体召唤迫使玩家反复处理场面。
    deckCardIds: [
      'enemy_zombie_coro_1_2_1', 'enemy_zombie_coro_1_2_1', 'enemy_zombie_coro_1_2_1', 'enemy_zombie_coro_1_2_1',
      'enemy_mem_leak_3_2_4', 'enemy_mem_leak_3_2_4', 'enemy_mem_leak_3_2_4', 'enemy_mem_leak_3_2_4',
      'enemy_retry_storm_3', 'enemy_retry_storm_3', 'enemy_retry_storm_3', 'enemy_retry_storm_3',
      'enemy_mem_leak_3_2_4', 'enemy_retry_storm_3',
    ] },
  { id: 'enc_3_slow_query', tier: 'normal', stage: 3, maxHp: 26, heroPowerCooldown: 2, heroPowerId: 'buff_allies',
    // 高生命嘲讽拖长战线，保留场面后通过技能逐轮成长。
    deckCardIds: [
      'enemy_full_scan_2_1_4', 'enemy_full_scan_2_1_4', 'enemy_full_scan_2_1_4', 'enemy_full_scan_2_1_4',
      'enemy_full_scan_2_1_4', 'enemy_full_scan_2_1_4', 'enemy_mem_leak_3_2_4', 'enemy_mem_leak_3_2_4',
      'enemy_deadlock_chain_3', 'enemy_deadlock_chain_3', 'enemy_full_scan_2_1_4', 'enemy_deadlock_chain_3',
      'enemy_split_pulse_5_4_5', 'enemy_mem_leak_3_2_4',
    ] },
  { id: 'enc_4_avalanche', tier: 'elite', stage: 4, isElite: true, maxHp: 30, heroPowerCooldown: 2, heroPowerId: 'damage_split',
    // 有限范围伤害配合多体召唤，三种构筑均有重建场面的间隙。
    deckCardIds: [
      'enemy_penetration_wave_2', 'enemy_penetration_wave_2', 'enemy_penetration_wave_2', 'enemy_penetration_wave_2',
      'enemy_retry_storm_3', 'enemy_retry_storm_3', 'enemy_retry_storm_3', 'enemy_full_scan_2_1_4',
      'enemy_timeout_flood_4', 'enemy_timeout_flood_4', 'enemy_zombie_coro_1_2_1', 'enemy_zombie_coro_1_2_1',
      'enemy_full_scan_2_1_4', 'enemy_retry_storm_3',
    ] },
  { id: 'enc_5_spike', tier: 'boss', phaseTwoStyle: 'spike_flood', stage: 10, maxHp: 38, heroPowerCooldown: 1, heroPowerId: 'summon_phase',
    // 兼具前期展开、清场和高费护盾威胁，二阶段持续施压。
    deckCardIds: [
      'enemy_zombie_coro_1_2_1', 'enemy_zombie_coro_1_2_1', 'enemy_full_scan_2_1_4',
      'enemy_penetration_wave_2', 'enemy_penetration_wave_2', 'enemy_retry_storm_3', 'enemy_retry_storm_3',
      'enemy_mem_leak_3_2_4', 'enemy_mem_leak_3_2_4', 'enemy_deadlock_chain_3',
      'enemy_timeout_flood_4', 'enemy_timeout_flood_4', 'enemy_timeout_flood_4',
      'enemy_split_pulse_5_4_5', 'enemy_split_pulse_5_4_5', 'enemy_split_pulse_5_4_5',
    ], hasPhaseTwo: true, phaseTwoHpThreshold: 19 },
  { id: 'enc_elite_deadlock', tier: 'normal', stage: 5, maxHp: 28, heroPowerCooldown: 2, heroPowerId: 'freeze_and_ping',
    // 连续冻结限制攻击机会，嘲讽保护后排并延长消耗。
    deckCardIds: [
      'enemy_full_scan_2_1_4', 'enemy_full_scan_2_1_4', 'enemy_full_scan_2_1_4', 'enemy_full_scan_2_1_4',
      'enemy_deadlock_chain_3', 'enemy_deadlock_chain_3', 'enemy_deadlock_chain_3', 'enemy_deadlock_chain_3',
      'enemy_mem_leak_3_2_4', 'enemy_mem_leak_3_2_4', 'enemy_deadlock_chain_3', 'enemy_deadlock_chain_3',
      'enemy_deadlock_chain_3', 'enemy_timeout_flood_4',
    ] },
  { id: 'enc_elite_split_brain', tier: 'elite', stage: 6, isElite: true, maxHp: 32, heroPowerCooldown: 2, heroPowerId: 'summon_taunt_heal',
    // 护盾重型随从配合团队强化，治疗支撑后期持续交换。
    deckCardIds: [
      'enemy_full_scan_2_1_4', 'enemy_full_scan_2_1_4', 'enemy_mem_leak_3_2_4', 'enemy_mem_leak_3_2_4',
      'enemy_retry_storm_3', 'enemy_retry_storm_3', 'enemy_split_pulse_5_4_5', 'enemy_split_pulse_5_4_5',
      'enemy_split_pulse_5_4_5', 'enemy_split_pulse_5_4_5', 'enemy_split_pulse_5_4_5', 'enemy_retry_storm_3',
      'enemy_mem_leak_3_2_4', 'enemy_split_pulse_5_4_5',
    ] },
];
// 按牌数定义不同节奏，顺序参与种子洗牌。
const enemyCards = {
  rush: 'enemy_zombie_coro_1_2_1', guard: 'enemy_full_scan_2_1_4', ping: 'enemy_penetration_wave_2',
  survivor: 'enemy_mem_leak_3_2_4', swarm: 'enemy_retry_storm_3', freeze: 'enemy_deadlock_chain_3',
  area: 'enemy_timeout_flood_4', shield: 'enemy_split_pulse_5_4_5', wall: 'enemy_lock_table_tx_4_2_6',
};
function deck(counts: Partial<Record<keyof typeof enemyCards, number>>): string[] {
  return (Object.keys(enemyCards) as (keyof typeof enemyCards)[]).flatMap(key => Array<string>(counts[key] ?? 0).fill(enemyCards[key]));
}
const chapterEncounters: EncounterDef[] = [
  { id: 'enc_elite_race', stage: 4, tier: 'elite', isElite: true, maxHp: 24, heroPowerCooldown: 1, heroPowerId: 'summon_small',
    deckCardIds: deck({ rush: 4, survivor: 5, swarm: 3, ping: 2 }) },
  // 首章首领保留冻结核心，加入范围伤害和中后期威胁，迫使铺场与护盾构筑分批出牌。
  { id: 'enc_boss_deadlock', stage: 10, tier: 'boss', maxHp: 34, heroPowerCooldown: 2, heroPowerId: 'freeze_and_ping',
    phaseTwoStyle: 'deadlock_chains', hasPhaseTwo: true, phaseTwoHpThreshold: 17,
    deckCardIds: [
      'enemy_full_scan_2_1_4', 'enemy_lock_table_tx_4_2_6', 'enemy_timeout_flood_4', 'enemy_full_scan_2_1_4',
      'enemy_lock_table_tx_4_2_6', 'enemy_deadlock_chain_3', 'enemy_split_pulse_5_4_5', 'enemy_deadlock_chain_3',
      'enemy_timeout_flood_4', 'enemy_mem_leak_3_2_4', 'enemy_deadlock_chain_3', 'enemy_split_pulse_5_4_5',
      'enemy_deadlock_chain_3', 'enemy_timeout_flood_4',
    ] },
  // 减少连续高生命嘲讽与冻结，以直接伤害施压，给中期反攻留出机会。
  { id: 'enc_elite_lock_table', stage: 4, tier: 'elite', isElite: true, maxHp: 27, heroPowerCooldown: 2, heroPowerId: 'freeze_and_ping',
    deckCardIds: [
      'enemy_lock_table_tx_4_2_6', 'enemy_full_scan_2_1_4', 'enemy_deadlock_chain_3',
      'enemy_lock_table_tx_4_2_6', 'enemy_full_scan_2_1_4', 'enemy_deadlock_chain_3',
      'enemy_lock_table_tx_4_2_6', 'enemy_full_scan_2_1_4', 'enemy_deadlock_chain_3',
      'enemy_penetration_wave_2', 'enemy_full_scan_2_1_4', 'enemy_deadlock_chain_3',
      'enemy_penetration_wave_2', 'enemy_full_scan_2_1_4',
    ] },
  { id: 'enc_boss_partition', stage: 10, tier: 'boss', maxHp: 36, heroPowerCooldown: 2, heroPowerId: 'summon_taunt_heal',
    phaseTwoStyle: 'partition_split', hasPhaseTwo: true, phaseTwoHpThreshold: 18,
    deckCardIds: deck({ guard: 3, survivor: 2, swarm: 3, shield: 3, freeze: 2, ping: 1 }) },
  { id: 'enc_surge_entry', stage: 1, tier: 'normal', maxHp: 16, heroPowerCooldown: 4, heroPowerId: 'buff_allies',
    deckCardIds: deck({ guard: 6, ping: 6, freeze: 2 }) },
  { id: 'enc_surge_cache', stage: 5, tier: 'normal', maxHp: 24, heroPowerCooldown: 3, heroPowerId: 'damage_split',
    deckCardIds: deck({ rush: 2, guard: 2, ping: 4, swarm: 5, area: 1 }) },
  { id: 'enc_incident_entry', stage: 1, tier: 'normal', maxHp: 19, heroPowerCooldown: 2, heroPowerId: 'summon_small',
    deckCardIds: deck({ rush: 6, ping: 5, swarm: 3 }) },
  { id: 'enc_incident_retry', stage: 5, tier: 'normal', maxHp: 26, heroPowerCooldown: 2, heroPowerId: 'damage_split',
    deckCardIds: deck({ rush: 3, ping: 4, swarm: 5, area: 2 }) },
  { id: 'enc_incident_pressure', stage: 7, tier: 'elite', isElite: true, maxHp: 30, heroPowerCooldown: 2, heroPowerId: 'damage_split',
    deckCardIds: deck({ rush: 4, ping: 3, swarm: 3, area: 2, shield: 2 }) },
  { id: 'enc_genesis_chan_block', stage: 3, tier: 'normal', maxHp: 23, heroPowerCooldown: 2, heroPowerId: 'summon_guard',
    deckCardIds: deck({ guard: 3, ping: 3, freeze: 3, swarm: 3, wall: 2 }) },
  { id: 'enc_elite_wild_coro', stage: 7, tier: 'elite', isElite: true, maxHp: 26, heroPowerCooldown: 1, heroPowerId: 'summon_pair',
    deckCardIds: deck({ rush: 5, swarm: 4, ping: 3, survivor: 2 }) },
  { id: 'enc_surge_replica_lag', stage: 3, tier: 'normal', maxHp: 25, heroPowerCooldown: 2, heroPowerId: 'shield_heal',
    deckCardIds: deck({ rush: 3, guard: 2, ping: 3, swarm: 3, shield: 3 }) },
  { id: 'enc_elite_bigkey', stage: 7, tier: 'elite', isElite: true, maxHp: 29, heroPowerCooldown: 2, heroPowerId: 'buff_allies',
    deckCardIds: deck({ guard: 3, swarm: 4, survivor: 3, ping: 2, shield: 2 }) },
  { id: 'enc_incident_cascade', stage: 3, tier: 'normal', maxHp: 27, heroPowerCooldown: 2, heroPowerId: 'freeze_area',
    deckCardIds: deck({ rush: 3, ping: 3, freeze: 3, area: 2, survivor: 3 }) },
  { id: 'enc_boss_abyss', stage: 10, tier: 'boss', maxHp: 42, heroPowerCooldown: 1, heroPowerId: 'abyss_adaptive',
    hasPhaseTwo: true, phaseTwoStyle: 'abyss_adaptive', phaseTwoHpThreshold: 21,
    deckCardIds: deck({ rush: 3, guard: 2, ping: 2, swarm: 2, freeze: 2, wall: 1, area: 2, shield: 2 }) },
];
export const ENCOUNTERS: readonly EncounterDef[] = [...baseEncounters, ...chapterEncounters];
export const ENCOUNTERS_BY_ID: Readonly<Record<string, EncounterDef>> = Object.fromEntries(ENCOUNTERS.map(enc => [enc.id, enc]));
