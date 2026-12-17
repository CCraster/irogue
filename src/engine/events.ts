import type { EventDef } from './types';

/** 事件只描述结算规则；名称、选项说明和题材关联由主题层提供。 */
const baseEvents: readonly EventDef[] = [
  { id: 'event_hot_key', options: [
    { id: 'a', effects: [{ type: 'gain_relic' }, { type: 'lose_hp', amount: 5 }] },
    { id: 'b', effects: [{ type: 'remove_card', defId: 'unit_van_2_3' }, { type: 'heal', amount: 8 }] },
  ] },
  { id: 'event_split_choice', options: [
    { id: 'a', effects: [{ type: 'upgrade_random', amount: 2 }, { type: 'add_card', defId: 'unit_big_shield_7_5_7' }] },
    { id: 'b', effects: [{ type: 'heal', amount: 8 }] },
    { id: 'c', effects: [{ type: 'gain_relic' }, { type: 'lose_hp', amount: 5 }] },
  ] },
  { id: 'event_lock_tradeoff', options: [
    { id: 'a', effects: [{ type: 'upgrade_random', amount: 2 }, { type: 'lose_hp', amount: 3 }] },
    { id: 'b', effects: [{ type: 'remove_card', defId: 'spell_draw_2' }, { type: 'heal', amount: 8 }] },
  ] },
  { id: 'event_cache_pattern', options: [
    { id: 'a', effects: [{ type: 'gain_relic' }, { type: 'add_card', defId: 'unit_tank_6_4_8' }] },
    { id: 'b', effects: [{ type: 'heal', amount: 8 }] },
  ] },
  { id: 'event_sharding_key', options: [
    { id: 'a', effects: [{ type: 'remove_card', defId: 'unit_taunt_1_3' }, { type: 'upgrade_random', amount: 2 }] },
    { id: 'b', effects: [{ type: 'add_card', defId: 'unit_rush_draw_2_2_1' }, { type: 'lose_hp', amount: 3 }] },
  ] },
  { id: 'event_retry_storm', options: [
    { id: 'a', effects: [{ type: 'gain_relic' }, { type: 'lose_hp', amount: 5 }] },
    { id: 'b', effects: [{ type: 'upgrade_random', amount: 2 }, { type: 'add_card', defId: 'unit_tank_6_4_8' }] },
    { id: 'c', effects: [{ type: 'heal', amount: 8 }] },
  ] },
  { id: 'event_replica_cutover', options: [
    { id: 'a', effects: [{ type: 'gain_relic' }, { type: 'add_card', defId: 'unit_replica_canary_3_2_4' }, { type: 'lose_hp', amount: 3 }] },
    { id: 'b', effects: [{ type: 'upgrade_random', amount: 2 }, { type: 'heal', amount: 5 }] },
  ] },
  { id: 'event_ledger_reconcile', options: [
    { id: 'a', effects: [{ type: 'gain_relic' }, { type: 'add_card', defId: 'spell_reconcile_audit_4' }, { type: 'lose_hp', amount: 4 }] },
    { id: 'b', effects: [{ type: 'remove_card', defId: 'unit_van_2_3' }, { type: 'heal', amount: 8 }] },
  ] },
];

const diagnostic = (id: string, modifiers: import('./types').BattleModifier[], optimal = 'a'): EventDef => ({
  id, kind: 'diagnostic', options: ['a', 'b', 'c'].map(optionId => ({ id: optionId,
    isOptimalDiagnosis: optionId === optimal,
    effects: optionId === optimal ? modifiers.map(modifier => ({ type: 'next_battle_modifier' as const, modifier })) : [{ type: 'lose_hp' as const, amount: 2 }],
  })),
});
const diagnostics: EventDef[] = [
  diagnostic('diag_idl_breaking_change', [{ kind: 'strip_enemy_card', defId: 'enemy_deadlock_chain_3', sourceEventId: 'diag_idl_breaking_change' }, { kind: 'player_start_draw', amount: 1, sourceEventId: 'diag_idl_breaking_change' }]),
  diagnostic('diag_race_detector', [{ kind: 'player_start_armor', amount: 5, sourceEventId: 'diag_race_detector' }], 'b'),
  diagnostic('diag_online_ddl_lock', [{ kind: 'strip_enemy_card', defId: 'enemy_lock_table_tx_4_2_6', sourceEventId: 'diag_online_ddl_lock' }, { kind: 'weaken_enemy_hp', amount: 5, sourceEventId: 'diag_online_ddl_lock' }], 'c'),
  diagnostic('diag_redis_bigkey', [{ kind: 'weaken_enemy_hp', amount: 6, sourceEventId: 'diag_redis_bigkey' }]),
  diagnostic('diag_golden_five_min', [{ kind: 'player_start_armor', amount: 5, sourceEventId: 'diag_golden_five_min' }, { kind: 'strip_enemy_card', defId: 'enemy_timeout_flood_4', sourceEventId: 'diag_golden_five_min' }], 'b'),
  diagnostic('diag_pprof_flamegraph', [{ kind: 'player_start_draw', amount: 1, sourceEventId: 'diag_pprof_flamegraph' }, { kind: 'weaken_enemy_hp', amount: 4, sourceEventId: 'diag_pprof_flamegraph' }]),
];
const decisions: EventDef[] = ['event_entry_boundary', 'event_concurrency_contract', 'event_index_route', 'event_consistency_recovery', 'event_release_drill', 'event_failover_drill'].map(id => ({
  id, kind: 'decision', options: [
    { id: 'a', effects: [{ type: 'upgrade_random', amount: 1 }] },
    { id: 'b', effects: [{ type: 'heal', amount: 6 }] },
    { id: 'c', effects: [{ type: 'gain_relic' }, { type: 'lose_hp', amount: 3 }] },
  ],
}));

export const EVENTS: readonly EventDef[] = [...baseEvents, ...diagnostics, ...decisions];
export const EVENTS_BY_ID: Readonly<Record<string, EventDef>> = Object.fromEntries(EVENTS.map(event => [event.id, event]));
