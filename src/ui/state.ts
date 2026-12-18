import type { BattleState, CardLabMod, GameEvent, RunState } from '../engine';
import type { InspectTarget } from '../renderer';
import type { ThemePack } from '../themes/types';
import type { LearningProgress, KnowledgeStatus } from '../themes/learningStore';
export type Inspection = Exclude<InspectTarget, { kind: 'card' }> | { kind: 'card'; defId: string; upgraded?: boolean; labMod?: CardLabMod } | { kind: 'relic'; relicId: string } | { kind: 'knowledge'; knowledgeId: string };
export type MarkKnowledge = (id: string, status: KnowledgeStatus) => void;
export function knowledgeFor(target: Inspection, theme: ThemePack, encounterId: string): string {
  if (target.kind === 'card') return theme.cards[target.defId].knowledgeId;
  if (target.kind === 'relic') return theme.relics[target.relicId].knowledgeId;
  if (target.kind === 'knowledge') return target.knowledgeId;
  return target.knowledgeId ?? (target.side === 'player' ? theme.hero.knowledgeId : theme.encounters[encounterId].postBattleInsight.knowledgeId);
}
export function battleKnowledge(theme: ThemePack, run: RunState, state: BattleState): string[] {
  return [...new Set([theme.heroClasses[run.classId ?? 'concurrency'].knowledgeId, theme.encounters[state.encounterId].postBattleInsight.knowledgeId,
    ...[...state.player.hand, ...state.player.deck].map(c => theme.cards[c.defId].knowledgeId),
    ...(theme.encounters[state.encounterId].knowledgeIds ?? []),
    ...run.relicIds.map(id => theme.relics[id].knowledgeId)])];
}
export function eventKnowledge(theme: ThemePack, events: readonly GameEvent[]): string[] {
  return events.flatMap(e => e.type === 'CARD_PLAYED' || e.type === 'CARD_DRAWN' && e.side === 'player' ? [theme.cards[e.defId].knowledgeId] : []);
}
export function summary(theme: ThemePack, progress: LearningProgress) {
  const statuses = Object.keys(theme.knowledgeEntries).map(id => progress[id] ?? 'unseen');
  return { total: statuses.length, discovered: statuses.filter(s => s !== 'unseen').length,
    review: statuses.filter(s => s === 'review').length, mastered: statuses.filter(s => s === 'mastered').length };
}

/** 起手疲劳可能在首帧结束战斗；此时直接结算。 */
export function shouldOfferMulligan(state: import("../engine").BattleState | null): boolean {
  return !!state && state.phase === "playing" && !state.mulliganDone && state.turn === 1 && state.player.cardsPlayedThisBattle === 0;
}
