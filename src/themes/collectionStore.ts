import { COLLECTIBLE_CARD_IDS, ENEMY_CARD_IDS, ENCOUNTERS, RELICS, type BattleState, type GameEvent, type RunState } from '../engine';
import type { ThemePack } from './types';
import type { LearningProgress } from './learningStore';
import { getThemeStorage, type ThemeStorage } from './storage';

export const COLLECTION_KEY = 'irogue.collection.v1';
export const GALLERY_IDS = {
  cards: [...COLLECTIBLE_CARD_IDS, ...ENEMY_CARD_IDS],
  relics: RELICS.map(r => r.id),
  encounters: ENCOUNTERS.map(e => e.id),
};
export type Collection = Record<keyof typeof GALLERY_IDS, string[]>;
const groups = Object.keys(GALLERY_IDS) as (keyof Collection)[];
const empty = (): Collection => ({ cards: [], relics: [], encounters: [] });

/** 按引擎的展示顺序去重，同时过滤衍生物和旧档中不存在的 ID。未新增时沿用原对象。 */
export function mergeCollection(previous: Collection, additions: Partial<Collection>): Collection {
  const next = { ...previous };
  let changed = false;
  for (const group of groups) {
    if (!additions[group]?.length) continue;
    const seen = new Set([...previous[group], ...additions[group]]);
    const ids = GALLERY_IDS[group].filter(id => seen.has(id));
    if (ids.length > previous[group].length) { next[group] = ids; changed = true; }
  }
  return changed ? next : previous;
}

export function runCollection(run: RunState): Collection {
  const offer = run.rewardOffer;
  return {
    cards: [...run.deck.map(c => c.defId), ...run.encounteredCardIds, ...offer?.seenCardIds ?? [],
      ...offer?.cardPacks.flatMap(p => p.cardIds) ?? []],
    relics: [...run.relicIds, ...offer?.relicIds ?? []],
    encounters: [...run.defeatedEncounterIds, ...run.map.nodes.flatMap(node =>
      node.encounterId && (run.visitedNodeIds.includes(node.id) || run.currentNodeId === node.id) ? [node.encounterId] : [])],
  };
}

/** 只记录玩家看得见的牌，包含敌方打出后立即离场的指令。 */
export function battleCollection(battle: BattleState, events: readonly GameEvent[] = []): Collection {
  return {
    cards: [...[...battle.player.hand, ...battle.player.board, ...battle.enemy.board, ...battle.player.discardPile ?? [],
      ...battle.enemy.discardPile ?? []].map(c => c.defId), ...events.flatMap(e =>
      e.type === 'CARD_PLAYED' || e.type === 'CARD_DRAWN' && e.side === 'player' ? [e.defId] : [])],
    encounters: [battle.encounterId], relics: battle.relicIds,
  };
}

function read(storage?: ThemeStorage): Collection | undefined {
  try {
    const raw = storage?.getItem(COLLECTION_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data?.version !== 1 || !groups.every(group => Array.isArray(data[group]))) return;
    return mergeCollection(empty(), data);
  } catch { return; }
}

/** 只有旧版本没有独立记录时才以知识推断收集。之后在图鉴阅读原理不会点亮尚未遇到的实体。 */
export function loadCollection(theme: ThemePack, progress: LearningProgress, run: RunState | null, battle: BattleState | null,
  storage = getThemeStorage()): Collection {
  let result = read(storage);
  if (!result) {
    const seen = (id?: string) => !!id && !!progress[id] && progress[id] !== 'unseen';
    result = mergeCollection(empty(), {
      cards: GALLERY_IDS.cards.filter(id => seen(theme.cards[id].knowledgeId)),
      relics: GALLERY_IDS.relics.filter(id => seen(theme.relics[id].knowledgeId)),
      encounters: GALLERY_IDS.encounters.filter(id => {
        const entry = theme.encounters[id];
        return seen(entry.knowledgeId) || seen(entry.postBattleInsight.knowledgeId) || entry.knowledgeIds?.some(seen);
      }),
    });
  }
  if (run) result = mergeCollection(result, runCollection(run));
  if (battle) result = mergeCollection(result, battleCollection(battle));
  return result;
}

export function readStoredCollection(storage = getThemeStorage()): Collection | undefined {
  return read(storage);
}

export function saveCollection(collection: Collection, storage = getThemeStorage()) {
  if (!storage) return false;
  try {
    const union = mergeCollection(collection, read(storage) ?? {});
    storage.setItem(COLLECTION_KEY, JSON.stringify({ version: 1, ...union }));
    return true;
  } catch { return false; }
}

/** 覆盖导入存档时直接以清洗后的集合覆盖本地存储，不与旧收集并集回写。 */
export function overwriteCollection(collection: Collection, storage = getThemeStorage()): boolean {
  if (!storage) return false;
  try {
    const clean = mergeCollection(empty(), collection);
    storage.setItem(COLLECTION_KEY, JSON.stringify({ version: 1, ...clean }));
    return true;
  } catch { return false; }
}
