import { describe, expect, it } from 'vitest';
import { createNewRun, ENEMY_CARD_IDS, TOKEN_CARD_IDS } from '../../engine';
import { addCard, fixture } from '../../engine/__tests__/helpers';
import { getThemePack } from '../gameRegistry';
import { battleCollection, COLLECTION_KEY, GALLERY_IDS, loadCollection, mergeCollection, runCollection, saveCollection } from '../collectionStore';

const theme = getThemePack();
const [card, second] = GALLERY_IDS.cards;
const [relic] = GALLERY_IDS.relics;
const [enemy] = GALLERY_IDS.encounters;
function storage(value?: string) {
  return { getItem: () => value ?? null, setItem(key: string, raw: string) { expect(key).toBe(COLLECTION_KEY); value = raw; } };
}

describe('独立收集记录', () => {
  it('仅展示非衍生卡，校验未知、重复和非法 ID', () => {
    expect(GALLERY_IDS.cards).toHaveLength(85);
    expect(GALLERY_IDS.cards).toEqual(expect.arrayContaining(ENEMY_CARD_IDS));
    const port = storage(JSON.stringify({ version: 1, cards: ['__proto__', 'bad', card, 42, card, ...TOKEN_CARD_IDS], relics: [card], encounters: [null, enemy] }));
    expect(loadCollection(theme, {}, null, null, port)).toEqual({ cards: [card], relics: [], encounters: [enemy] });
  });
  it('旧存档的牌组、已访问节点、领奖和重随历史全部保留，未来节点保持隐藏', () => {
    const run = createNewRun(29);
    const node = run.map.nodes.find(n => n.encounterId)!;
    run.visitedNodeIds = [node.id];
    run.rewardOffer = { rerollsRemaining: 0, cardPicked: false, relicPicked: false, seenCardIds: [second],
      cardPacks: [{ archetype: 'control', cardIds: [card] }], relicIds: [relic] };
    const result = loadCollection(theme, {}, run, null, storage('{'));
    expect(result.cards).toEqual(expect.arrayContaining([...run.deck.map(c => c.defId), card, second]));
    expect(result.relics).toEqual(expect.arrayContaining([...run.relicIds, relic]));
    expect(result.encounters).toEqual([node.encounterId]);
    expect(mergeCollection(result, runCollection(run))).toBe(result);
  });
  it('按首次学习记录回填，有效空档独立于后续图鉴阅读', () => {
    const progress = { [theme.cards[card].knowledgeId]: 'review', [theme.relics[relic].knowledgeId]: 'mastered',
      [theme.encounters[enemy].postBattleInsight.knowledgeId]: 'seen' } as const;
    const port = storage();
    const old = loadCollection(theme, progress, null, null, port);
    expect(old.cards).toContain(card); expect(old.relics).toContain(relic); expect(old.encounters).toContain(enemy);
    const empty = loadCollection(theme, {}, null, null, port);
    expect(saveCollection(empty, port)).toBe(true);
    expect(loadCollection(theme, progress, null, null, port)).toEqual(empty);
    saveCollection(old, port); saveCollection(empty, port);
    expect(loadCollection(theme, {}, null, null, port)).toEqual(old);
  });
  it('只记录实际展示的手牌与公开出牌，写失败仍保留内存', () => {
    const battle = fixture();
    addCard(battle, card); addCard(battle, ENEMY_CARD_IDS[0], 'enemy');
    const additions = battleCollection(battle, [
      { type: 'CARD_DRAWN', side: 'enemy', cardUid: 'hidden', defId: ENEMY_CARD_IDS[0] },
      { type: 'CARD_DRAWN', side: 'player', cardUid: 'drawn', defId: second },
      { type: 'CARD_PLAYED', side: 'enemy', cardUid: 'visible', defId: ENEMY_CARD_IDS[1], costPaid: 2 },
    ]);
    expect(additions.cards).toEqual([card, second, ENEMY_CARD_IDS[1]]);
    expect(saveCollection(additions, { getItem: () => null, setItem() { throw new Error('quota'); } })).toBe(false);
    expect(additions.encounters).toEqual([battle.encounterId]);
  });
});
