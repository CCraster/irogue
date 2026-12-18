/** 固定种子的 32 位伪随机序列，返回 [0, 1)。 */
export function createSeededRng(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let mixed = value;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export type SeedNamespace =
  | 'battle'
  | 'reward'
  | 'reroll'
  | 'relic'
  | 'shop'
  | 'event'
  | 'boss_variant'
  | 'daily';

/** 按业务域隔离确定性随机种子，确保重随、商店、事件与战斗彼此互不干扰。 */
export function deriveSeed(runSeed: number, namespace: SeedNamespace, nodeId = '', sequence = 0): number {
  let hash = 0x811c9dc5 ^ (runSeed >>> 0);
  hash = Math.imul(hash, 0x01000193) >>> 0;
  const tag = `${namespace}:${nodeId}:${sequence}`;
  for (let i = 0; i < tag.length; i++) {
    hash ^= tag.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
}

export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
