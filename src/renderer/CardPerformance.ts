import type { CardDef } from '../engine/types';

/** 仅由表现层识别卡牌。升级与复制沿用同一个演出标识。 */
export const signatures: Record<string, string> = {
  unit_gc_reaper_5_4_4: 'scythes',
  unit_fortress_bastion_5_3_7: 'cannons',
  unit_onplay_buff_all_6_4_5: 'gateway',
  unit_tank_6_4_8: 'mutex',
  unit_big_shield_7_5_7: 'domes',
  unit_fsm_dispatcher_5_4_5: 'gears',
  unit_dag_orchestrator_6_5_5: 'orbit',
  spell_cryo_shatter_4: 'crystal',
  spell_big_burst_6: 'rail',
  spell_tcc_combo_5: 'trinity',
  spell_reconcile_audit_4: 'scales',
};

export function trajectory(def: CardDef) {
  const has = (...types: string[]) => def.onPlayEffects?.some(e => types.includes(e.type));
  if (has('summon')) return 'portal';
  if (has('damage_all_enemies','cryo_shatter_all','spell_chain_random_hits') || def.onPlayEffects?.some(e => e.type === 'damage_equal_armor' && e.halfAoe)) return 'storm';
  if (has('damage','damage_equal_armor','destroy_unit','freeze_unit','sacrifice_ally','bounce_unit')) return 'beam';
  if (has('give_shield','give_shield_all_allies','buff_unit','buff_all_allies')) return 'aegis';
  return 'circuit';
}

export function epicMotif(def: CardDef) {
  if (def.keywords.includes('taunt') || def.keywords.includes('shield') || trajectory(def) === 'aegis') return 'aegis';
  if (def.keywords.includes('rush') || trajectory(def) === 'beam') return 'blades';
  if (def.keywords.includes('onDeath') || trajectory(def) === 'storm') return 'shock';
  return 'relay';
}
