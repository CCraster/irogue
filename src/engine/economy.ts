import { CARDS_BY_ID, COLLECTIBLE_CARD_IDS, getCardRarity, getEffectiveCardDef } from './cards';
import { createSeededRng, shuffle } from './random';
import { CORE_RELIC_IDS, NORMAL_RELIC_IDS } from './relics';
import { getRulesVersion } from './rules';
import type { CardRarity, ChallengeModeId, MapNodeType, RunState } from './types';

export const START_BUDGET = 2;
export const TIGHT_BUDGET_START = 0;
export const NORMAL_WIN_BUDGET = 3;
export const TIGHT_BUDGET_NORMAL_WIN = 2;
export const ELITE_WIN_BUDGET = 5;
export const TIGHT_BUDGET_MARKET_SURCHARGE = 1;
export const QUIZ_CORRECT_BUDGET = 1;
export const DIAG_OPTIMAL_BUDGET = 2;
export const DIAG_STEADY_BUDGET = 1;
export const PAID_REROLL_COST = 2;
export const NORMAL_RELIC_PRICE = 8;
export const CORE_RELIC_PRICE = 12;
export const LAB_DUPLICATE_COST = 8;
export const LAB_KEYWORD_COST = 6;
export const ECONOMY_MIN_DECK_SIZE = 8;

export function getStartBudget(challengeMode?: ChallengeModeId): number {
  return challengeMode === 'tight_budget' ? TIGHT_BUDGET_START : START_BUDGET;
}

export function getBattleBudgetReward(nodeType: MapNodeType, challengeMode?: ChallengeModeId): number {
  if (nodeType === 'elite') return ELITE_WIN_BUDGET;
  return challengeMode === 'tight_budget' ? TIGHT_BUDGET_NORMAL_WIN : NORMAL_WIN_BUDGET;
}

export function getMarketPriceSurcharge(challengeMode?: ChallengeModeId): number {
  return challengeMode === 'tight_budget' ? TIGHT_BUDGET_MARKET_SURCHARGE : 0;
}

export type EconomyErrorCode =
  | 'INVALID_STATE'
  | 'INSUFFICIENT_BUDGET'
  | 'ALREADY_PURCHASED'
  | 'INVALID_TARGET'
  | 'MIN_DECK_SIZE'
  | 'TEMP_CARD_FORBIDDEN'
  | 'MOD_LIMIT_REACHED'
  | 'DUPLICATE_KEYWORD'
  | 'COST_TOO_LOW';

export class EconomyError extends Error {
  readonly code: EconomyErrorCode;
  constructor(code: EconomyErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export function getCardMarketPrice(defId: string, challengeMode?: ChallengeModeId): number {
  const rarity: CardRarity = getCardRarity(defId);
  const base = rarity === 'legendary' ? 8 : rarity === 'epic' ? 6 : 4;
  return base + getMarketPriceSurcharge(challengeMode);
}

export function getCardRemovePrice(removeCount = 0): number {
  const safe = Math.max(0, Math.trunc(removeCount));
  return 4 + safe * 2;
}

export function getMarketRemovePrice(removeCount = 0, challengeMode?: ChallengeModeId): number {
  return getCardRemovePrice(removeCount) + getMarketPriceSurcharge(challengeMode);
}

export interface MarketCardOffer {
  index: number;
  defId: string;
  rarity: CardRarity;
  price: number;
  purchased: boolean;
}

export interface MarketRelicOffer {
  slot: 'normal' | 'core';
  relicId: string;
  tier: 'normal' | 'core';
  price: number;
  purchased: boolean;
}

export interface MarketInventory {
  nodeId: string;
  cards: MarketCardOffer[];
  normalRelic?: MarketRelicOffer;
  coreRelic?: MarketRelicOffer;
  removePrice: number;
  removePurchased: boolean;
}

function hashNodeId(nodeId: string): number {
  let hash = 5381;
  for (let i = 0; i < nodeId.length; i++) hash = (((hash << 5) + hash) ^ nodeId.charCodeAt(i)) >>> 0;
  return hash;
}

/** 根据征程种子与进入市场前的遗物基线确定性重建商品库存，绝不信任外部存档中的商品或价格。 */
export function buildMarketInventory(run: RunState, nodeId: string): MarketInventory {
  const state = run.marketState?.nodeId === nodeId ? run.marketState : undefined;
  const purchasedCards = new Set(state?.purchasedCardIndices ?? []);
  const ownedAtEntry = new Set(state?.entryRelicIds ?? run.relicIds);
  const rng = createSeededRng((run.seed ^ hashNodeId(nodeId) ^ 0x4d4b54) >>> 0);
  const classAxis = run.classId === 'resilience' ? 'defense' : run.classId === 'ops' ? 'control' : 'swarm';
  const pool = COLLECTIBLE_CARD_IDS.filter(id => CARDS_BY_ID[id].archetype !== 'starter');

  const pickDistinct = (candidates: string[], used: Set<string>): string | undefined => {
    const fresh = candidates.filter(id => !used.has(id));
    if (!fresh.length) return undefined;
    const chosen = shuffle(fresh, rng)[0];
    used.add(chosen);
    return chosen;
  };

  const usedCards = new Set<string>();
  const slot1 = pickDistinct(pool.filter(id => CARDS_BY_ID[id].archetype === classAxis), usedCards) ?? pickDistinct(pool, usedCards)!;
  const slot2 = pickDistinct(pool.filter(id => CARDS_BY_ID[id].cost <= 4), usedCards) ?? pickDistinct(pool, usedCards)!;
  const slot3 = pickDistinct(pool.filter(id => CARDS_BY_ID[id].archetype !== classAxis), usedCards) ?? pickDistinct(pool, usedCards)!;
  const surcharge = getMarketPriceSurcharge(run.challengeMode);
  const cards: MarketCardOffer[] = [slot1, slot2, slot3].map((defId, index) => ({
    index,
    defId,
    rarity: getCardRarity(defId),
    price: getCardMarketPrice(defId, run.challengeMode),
    purchased: purchasedCards.has(index),
  }));

  const availableNormal = shuffle(NORMAL_RELIC_IDS.filter(id => !ownedAtEntry.has(id)), rng);
  const availableCore = shuffle(CORE_RELIC_IDS.filter(id => !ownedAtEntry.has(id)), rng);

  const normalId = availableNormal[0];
  const normalRelic: MarketRelicOffer | undefined = normalId ? {
    slot: 'normal',
    relicId: normalId,
    tier: 'normal',
    price: NORMAL_RELIC_PRICE + surcharge,
    purchased: !!state?.normalRelicBought,
  } : undefined;

  const coreFallbackNormalId = availableNormal.find(id => id !== normalId);
  const coreId = availableCore[0] ?? coreFallbackNormalId;
  const coreIsActuallyCore = !!availableCore[0];
  const coreRelic: MarketRelicOffer | undefined = coreId ? {
    slot: 'core',
    relicId: coreId,
    tier: coreIsActuallyCore ? 'core' : 'normal',
    price: (coreIsActuallyCore ? CORE_RELIC_PRICE : NORMAL_RELIC_PRICE) + surcharge,
    purchased: !!state?.coreRelicBought,
  } : undefined;

  return {
    nodeId,
    cards,
    normalRelic,
    coreRelic,
    removePrice: getMarketRemovePrice(run.cardRemoveCount ?? 0, run.challengeMode),
    removePurchased: !!state?.removeBought,
  };
}

function requireBudget(run: RunState, cost: number) {
  const budget = run.budget ?? 0;
  if (budget < cost) {
    throw new EconomyError('INSUFFICIENT_BUDGET', `预算不足：需要 ${cost}，当前 ${budget}`);
  }
}

function purgeTimedEffectsForRemovedCard(run: RunState, cardUid: string) {
  if (!run.timedEffects?.length) return;
  run.timedEffects = run.timedEffects.filter(effect => effect.targetCardUid !== cardUid);
}

/** 原子购买市场单卡：余额检查、扣款、库存占用与加牌在同一次纯函数状态转换中完成。 */
export function buyMarketCard(input: RunState, slotIndex: number): RunState {
  if (input.status !== 'market' || !input.marketState) {
    throw new EconomyError('INVALID_STATE', '当前不在资源市场节点');
  }
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 2) {
    throw new EconomyError('INVALID_TARGET', '无效的市场卡牌槽位');
  }
  if (input.marketState.purchasedCardIndices.includes(slotIndex)) {
    throw new EconomyError('ALREADY_PURCHASED', '该卡牌已购买，不可重复扣款');
  }
  const inv = buildMarketInventory(input, input.marketState.nodeId);
  const offer = inv.cards[slotIndex];
  if (!offer) throw new EconomyError('INVALID_TARGET', '商品不存在');
  requireBudget(input, offer.price);

  const run = structuredClone(input);
  run.budget = (run.budget ?? 0) - offer.price;
  const newUid = `card_${run.nextCardUid++}`;
  run.marketState!.purchasedCardIndices.push(slotIndex);
  run.marketState!.purchasedCardIndices.sort((a, b) => a - b);
  run.marketState!.purchasedCardUids[slotIndex as 0 | 1 | 2] = newUid;
  run.deck.push({ uid: newUid, defId: offer.defId });
  if (!run.encounteredCardIds.includes(offer.defId)) run.encounteredCardIds.push(offer.defId);
  return run;
}

/** 原子购买市场插件（普通槽或核心槽）。 */
export function buyMarketRelic(input: RunState, slot: 'normal' | 'core'): RunState {
  if (input.status !== 'market' || !input.marketState) {
    throw new EconomyError('INVALID_STATE', '当前不在资源市场节点');
  }
  const already = slot === 'normal' ? input.marketState.normalRelicBought : input.marketState.coreRelicBought;
  if (already) throw new EconomyError('ALREADY_PURCHASED', '该插件已购买，不可重复扣款');
  const inv = buildMarketInventory(input, input.marketState.nodeId);
  const offer = slot === 'normal' ? inv.normalRelic : inv.coreRelic;
  if (!offer || input.relicIds.includes(offer.relicId)) {
    throw new EconomyError('INVALID_TARGET', '该槽位暂无可购买的未持有插件');
  }
  requireBudget(input, offer.price);

  const run = structuredClone(input);
  run.budget = (run.budget ?? 0) - offer.price;
  if (slot === 'normal') run.marketState!.normalRelicBought = true;
  else run.marketState!.coreRelicBought = true;
  run.relicIds.push(offer.relicId);
  return run;
}

/** 原子执行市场删牌服务：与实验室共享删牌计数，禁止删除临时牌或突破 8 张下限。 */
export function buyMarketRemove(input: RunState, cardUid: string): RunState {
  if (input.status !== 'market' || !input.marketState) {
    throw new EconomyError('INVALID_STATE', '当前不在资源市场节点');
  }
  if (input.marketState.removeBought) {
    throw new EconomyError('ALREADY_PURCHASED', '本次市场的删牌服务已使用');
  }
  if (input.deck.length <= ECONOMY_MIN_DECK_SIZE) {
    throw new EconomyError('MIN_DECK_SIZE', `牌组已达最低 ${ECONOMY_MIN_DECK_SIZE} 张下限`);
  }
  const idx = input.deck.findIndex(entry => entry.uid === cardUid);
  if (idx < 0) throw new EconomyError('INVALID_TARGET', '所选卡牌不在牌组中');
  if (input.deck[idx].temporaryBattlesLeft !== undefined) {
    throw new EconomyError('TEMP_CARD_FORBIDDEN', '临时卡牌不可作为删牌服务对象');
  }
  const price = getMarketRemovePrice(input.cardRemoveCount ?? 0, input.challengeMode);
  requireBudget(input, price);

  const run = structuredClone(input);
  run.budget = (run.budget ?? 0) - price;
  run.cardRemoveCount = (run.cardRemoveCount ?? 0) + 1;
  run.marketState!.removeBought = true;
  run.marketState!.removedCardUid = cardUid;
  run.marketState!.removedCardDefId = input.deck[idx].defId;
  run.deck.splice(idx, 1);
  purgeTimedEffectsForRemovedCard(run, cardUid);
  return run;
}

export function leaveMarket(input: RunState): RunState {
  if (input.status !== 'market' || !input.marketState) {
    throw new EconomyError('INVALID_STATE', '当前不在资源市场节点');
  }
  const run = structuredClone(input);
  run.status = 'map';
  delete run.marketState;
  return run;
}

function assertLabReady(input: RunState) {
  if (input.status !== 'lab' || !input.labState || input.labState.completed) {
    throw new EconomyError('INVALID_STATE', '当前不在可用的架构实验室节点');
  }
}

/** 实验室操作 1：复制一张非临时牌（8 预算），保留永久升级与已有实验室改造，分配新 UID。 */
export function applyLabDuplicate(input: RunState, cardUid: string): RunState {
  assertLabReady(input);
  const target = input.deck.find(entry => entry.uid === cardUid);
  if (!target) throw new EconomyError('INVALID_TARGET', '所选卡牌不在牌组中');
  if (target.temporaryBattlesLeft !== undefined) {
    throw new EconomyError('TEMP_CARD_FORBIDDEN', '临时卡牌不可复制');
  }
  requireBudget(input, LAB_DUPLICATE_COST);

  const run = structuredClone(input);
  run.budget = (run.budget ?? 0) - LAB_DUPLICATE_COST;
  run.deck.push({
    uid: `card_${run.nextCardUid++}`,
    defId: target.defId,
    ...(target.upgraded ? { upgraded: true } : {}),
    ...(target.labMod ? { labMod: structuredClone(target.labMod) } : {}),
  });
  run.status = 'map';
  delete run.labState;
  return run;
}

/** 实验室操作 2：移除一张非临时牌（4 起每次 +2，与市场共享计数），保留至少 8 张牌组。 */
export function applyLabRemove(input: RunState, cardUid: string): RunState {
  assertLabReady(input);
  if (input.deck.length <= ECONOMY_MIN_DECK_SIZE) {
    throw new EconomyError('MIN_DECK_SIZE', `牌组已达最低 ${ECONOMY_MIN_DECK_SIZE} 张下限`);
  }
  const idx = input.deck.findIndex(entry => entry.uid === cardUid);
  if (idx < 0) throw new EconomyError('INVALID_TARGET', '所选卡牌不在牌组中');
  if (input.deck[idx].temporaryBattlesLeft !== undefined) {
    throw new EconomyError('TEMP_CARD_FORBIDDEN', '临时卡牌不可移除');
  }
  // 实验室删牌不叠加资源市场的预算紧缩涨价，但与市场共享删牌递增次数。
  const price = getCardRemovePrice(input.cardRemoveCount ?? 0);
  requireBudget(input, price);

  const run = structuredClone(input);
  run.budget = (run.budget ?? 0) - price;
  run.cardRemoveCount = (run.cardRemoveCount ?? 0) + 1;
  run.deck.splice(idx, 1);
  purgeTimedEffectsForRemovedCard(run, cardUid);
  run.status = 'map';
  delete run.labState;
  return run;
}

/** 实验室操作 3：关键词注入（6 预算），为非衍生随从永久增加突袭或嘲讽，每张牌至多一项改造。 */
export function applyLabKeyword(input: RunState, cardUid: string, keyword: 'rush' | 'taunt'): RunState {
  assertLabReady(input);
  if (keyword !== 'rush' && keyword !== 'taunt') {
    throw new EconomyError('INVALID_TARGET', '不支持注入的关键词类型');
  }
  const idx = input.deck.findIndex(entry => entry.uid === cardUid);
  if (idx < 0) throw new EconomyError('INVALID_TARGET', '所选卡牌不在牌组中');
  const card = input.deck[idx];
  if (card.temporaryBattlesLeft !== undefined) {
    throw new EconomyError('TEMP_CARD_FORBIDDEN', '临时卡牌不可永久改造');
  }
  if (card.labMod) {
    throw new EconomyError('MOD_LIMIT_REACHED', '每张卡牌至多接受一次实验室改造');
  }
  const def = getEffectiveCardDef(card.defId, card.upgraded, getRulesVersion(input));
  if (def.type !== 'unit' || def.isToken) {
    throw new EconomyError('INVALID_TARGET', '关键词注入仅适用于非衍生随从牌');
  }
  if (def.keywords.includes(keyword)) {
    throw new EconomyError('DUPLICATE_KEYWORD', '该随从已拥有此关键词，不可重复注入');
  }
  requireBudget(input, LAB_KEYWORD_COST);

  const run = structuredClone(input);
  run.budget = (run.budget ?? 0) - LAB_KEYWORD_COST;
  run.deck[idx].labMod = { kind: 'keyword', keyword };
  run.status = 'map';
  delete run.labState;
  return run;
}

/** 实验室操作 4：极限优化（0 预算），选择基础费用 ≥ 2 的牌永久费用 -1，首领战开局负载额外 +3。 */
export function applyLabExtremeOptimize(input: RunState, cardUid: string): RunState {
  assertLabReady(input);
  const idx = input.deck.findIndex(entry => entry.uid === cardUid);
  if (idx < 0) throw new EconomyError('INVALID_TARGET', '所选卡牌不在牌组中');
  const card = input.deck[idx];
  if (card.temporaryBattlesLeft !== undefined) {
    throw new EconomyError('TEMP_CARD_FORBIDDEN', '临时卡牌不可永久改造');
  }
  if (card.labMod) {
    throw new EconomyError('MOD_LIMIT_REACHED', '每张卡牌至多接受一次实验室改造');
  }
  const baseDef = CARDS_BY_ID[card.defId];
  const effDef = getEffectiveCardDef(card.defId, card.upgraded, getRulesVersion(input));
  if (!baseDef || baseDef.cost < 2 || effDef.cost < 2) {
    throw new EconomyError('COST_TOO_LOW', '极限优化仅适用于基础费用至少为 2 的卡牌');
  }

  const run = structuredClone(input);
  const nodeId = run.labState!.nodeId;
  run.deck[idx].labMod = { kind: 'cost_minus_1' };
  const effects = (run.timedEffects ??= []);
  const id = `timed_${nodeId}_lab_extreme_optimize`;
  if (!effects.some(effect => effect.id === id)) {
    effects.push({
      id,
      kind: 'boss_start_load_plus_3',
      sourceNodeId: nodeId,
      sourceOptionId: 'lab_extreme_optimize',
      remainingBattles: 1,
      bossOnly: true,
      clearableNegative: false,
    });
  }
  run.status = 'map';
  delete run.labState;
  return run;
}

export function leaveLab(input: RunState): RunState {
  assertLabReady(input);
  const run = structuredClone(input);
  run.status = 'map';
  delete run.labState;
  return run;
}
