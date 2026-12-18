import { CARDS_BY_ID, COLLECTIBLE_CARD_IDS } from './cards';
import { createSeededRng, shuffle } from './random';
import type { BattleModifier, EventDef, RulesVersion, RunState } from './types';

export const V2_DECISION_EVENT_IDS: readonly string[] = [
  'event_entry_boundary',
  'event_concurrency_contract',
  'event_index_route',
  'event_consistency_recovery',
  'event_release_drill',
  'event_failover_drill',
];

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

/** 规则版本 2+ 友好化诊断：最佳处置给修正+2预算，稳妥处置给1预算，错误处置不扣血不给奖。 */
const v2Diagnostic = (id: string, modifiers: BattleModifier[], optimal: 'a' | 'b' | 'c', steady: 'a' | 'b' | 'c'): EventDef => ({
  id,
  kind: 'diagnostic',
  options: (['a', 'b', 'c'] as const).map(optionId => {
    if (optionId === optimal) {
      return {
        id: optionId,
        isOptimalDiagnosis: true,
        diagnosisTier: 'optimal',
        effects: [
          ...modifiers.map(modifier => ({ type: 'next_battle_modifier' as const, modifier })),
          { type: 'gain_budget' as const, amount: 2 },
        ],
      };
    }
    if (optionId === steady) {
      return {
        id: optionId,
        isOptimalDiagnosis: false,
        diagnosisTier: 'steady',
        effects: [{ type: 'gain_budget' as const, amount: 1 }],
      };
    }
    return {
      id: optionId,
      isOptimalDiagnosis: false,
      diagnosisTier: 'wrong',
      effects: [],
    };
  }),
});

const V2_DIAGNOSTIC_EVENTS: Readonly<Record<string, EventDef>> = Object.fromEntries([
  v2Diagnostic('diag_idl_breaking_change', [
    { kind: 'strip_enemy_card', defId: 'enemy_deadlock_chain_3', sourceEventId: 'diag_idl_breaking_change' },
    { kind: 'player_start_draw', amount: 1, sourceEventId: 'diag_idl_breaking_change' },
  ], 'a', 'b'),
  v2Diagnostic('diag_race_detector', [
    { kind: 'player_start_armor', amount: 5, sourceEventId: 'diag_race_detector' },
  ], 'b', 'a'),
  v2Diagnostic('diag_online_ddl_lock', [
    { kind: 'strip_enemy_card', defId: 'enemy_lock_table_tx_4_2_6', sourceEventId: 'diag_online_ddl_lock' },
    { kind: 'weaken_enemy_hp', amount: 5, sourceEventId: 'diag_online_ddl_lock' },
  ], 'c', 'b'),
  v2Diagnostic('diag_redis_bigkey', [
    { kind: 'weaken_enemy_hp', amount: 6, sourceEventId: 'diag_redis_bigkey' },
  ], 'a', 'b'),
  v2Diagnostic('diag_golden_five_min', [
    { kind: 'player_start_armor', amount: 5, sourceEventId: 'diag_golden_five_min' },
    { kind: 'strip_enemy_card', defId: 'enemy_timeout_flood_4', sourceEventId: 'diag_golden_five_min' },
  ], 'b', 'a'),
  v2Diagnostic('diag_pprof_flamegraph', [
    { kind: 'player_start_draw', amount: 1, sourceEventId: 'diag_pprof_flamegraph' },
    { kind: 'weaken_enemy_hp', amount: 4, sourceEventId: 'diag_pprof_flamegraph' },
  ], 'a', 'b'),
].map(event => [event.id, event]));

/** 规则版本 2+ 六个全面重写的架构决策事件，拥有六组不同长期取舍。 */
const V2_DECISION_EVENTS: Readonly<Record<string, EventDef>> = {
  event_entry_boundary: {
    id: 'event_entry_boundary',
    kind: 'decision',
    options: [
      { id: 'a', effects: [{ type: 'spend_budget', amount: 2 }, { type: 'remove_chosen_card' }] },
      { id: 'b', effects: [{ type: 'gain_budget', amount: 5 }, { type: 'add_timed_effect', kind: 'start_load_plus_2', remainingBattles: 2, clearableNegative: true }] },
      { id: 'c', effects: [{ type: 'leave' }] },
    ],
  },
  event_concurrency_contract: {
    id: 'event_concurrency_contract',
    kind: 'decision',
    options: [
      { id: 'a', effects: [{ type: 'add_timed_effect', kind: 'start_summon_rush_1_1', remainingBattles: 2 }] },
      { id: 'b', effects: [{ type: 'upgrade_chosen_card', filter: 'unit' }, { type: 'add_timed_effect', kind: 'turn2_energy_minus_1', remainingBattles: 2, clearableNegative: true }] },
    ],
  },
  event_index_route: {
    id: 'event_index_route',
    kind: 'decision',
    options: [
      { id: 'a', effects: [{ type: 'add_timed_effect', kind: 'first_draw_discount_1', remainingBattles: 3, requiresTargetCard: true }] },
      { id: 'b', effects: [{ type: 'gain_budget', amount: 4 }, { type: 'add_timed_effect', kind: 'enemy_start_armor_4', remainingBattles: 1, clearableNegative: true }] },
    ],
  },
  event_consistency_recovery: {
    id: 'event_consistency_recovery',
    kind: 'decision',
    options: [
      { id: 'a', effects: [{ type: 'heal', amount: 5 }, { type: 'clear_negative_timed_effect' }] },
      { id: 'b', effects: [{ type: 'lose_hp', amount: 4 }, { type: 'gain_relic' }] },
    ],
  },
  event_release_drill: {
    id: 'event_release_drill',
    kind: 'decision',
    options: [
      { id: 'a', effects: [{ type: 'choose_temp_upgraded_card', battles: 2 }] },
      { id: 'b', effects: [{ type: 'upgrade_chosen_card', filter: 'any' }, { type: 'add_timed_effect', kind: 'first_card_extra_load_1', remainingBattles: 2, clearableNegative: true }] },
    ],
  },
  event_failover_drill: {
    id: 'event_failover_drill',
    kind: 'decision',
    options: [
      { id: 'a', effects: [{ type: 'add_timed_effect', kind: 'start_armor_3', remainingBattles: 2 }] },
      { id: 'b', effects: [{ type: 'gain_budget', amount: 6 }, { type: 'add_timed_effect', kind: 'enemy_first_cd_minus_1', remainingBattles: 2, clearableNegative: true }] },
    ],
  },
};

/** 按规则版本获取事件定义；规则版本 0/1 始终沿用历史事件定义不变。 */
export function getEventDef(eventId: string, rulesVersion: RulesVersion = 0): EventDef {
  if (rulesVersion >= 2) {
    if (Object.hasOwn(V2_DECISION_EVENTS, eventId)) return V2_DECISION_EVENTS[eventId];
    if (Object.hasOwn(V2_DIAGNOSTIC_EVENTS, eventId)) return V2_DIAGNOSTIC_EVENTS[eventId];
  }
  const event = EVENTS_BY_ID[eventId];
  if (!event) throw new Error(`Unknown event: ${eventId}`);
  return event;
}

/** 为临时升级牌事件确定性生成三张不重复的非起始可收集候选牌。 */
export function getReleaseDrillTempChoices(run: Pick<RunState, 'seed' | 'stage' | 'classId'>, nodeId: string): string[] {
  const hashNode = [...nodeId].reduce((acc, ch) => ((acc * 33) ^ ch.charCodeAt(0)) >>> 0, 5381);
  const rng = createSeededRng((run.seed ^ hashNode ^ (run.stage * 49999) ^ 0x54454d50) >>> 0);
  const classAxis = run.classId === 'resilience' ? 'defense' : run.classId === 'ops' ? 'control' : 'swarm';
  const pool = COLLECTIBLE_CARD_IDS.filter(id => CARDS_BY_ID[id].archetype !== 'starter' && CARDS_BY_ID[id].cost >= 2 && CARDS_BY_ID[id].cost <= 5);
  const ownAxis = shuffle(pool.filter(id => CARDS_BY_ID[id].archetype === classAxis), rng);
  const otherAxis = shuffle(pool.filter(id => CARDS_BY_ID[id].archetype !== classAxis), rng);
  const picks: string[] = [];
  if (ownAxis[0]) picks.push(ownAxis[0]);
  if (ownAxis[1]) picks.push(ownAxis[1]);
  for (const id of otherAxis) {
    if (picks.length >= 3) break;
    if (!picks.includes(id)) picks.push(id);
  }
  return picks;
}
