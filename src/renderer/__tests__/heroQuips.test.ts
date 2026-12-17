import { beforeEach, describe, expect, it } from 'vitest';
import {
  createShuffleBag,
  createTapTracker,
  drawFromShuffleBag,
  HERO_FRENZY_QUIPS,
  HERO_TEASE_QUIPS,
  MICRO_FRENZY_QUIPS,
  MICRO_TEASE_QUIPS,
  pickHeroTapQuip,
  pickMicroQuip,
} from '../HeroQuips';
import { KNIGHT_QUIPS } from '../../ui/HomeView';

describe('洗牌袋台词随机与场景安全隔离', () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => { storage.set(k, v); },
        removeItem: (k: string) => { storage.delete(k); },
        clear: () => { storage.clear(); },
      },
    });
  });

  it('单轮覆盖全部句池且跨轮衔接不连重，跨刷新借助本地记录避开上一次句尾', () => {
    const pool = ['甲', '乙', '丙', '丁'] as const;
    const bag = createShuffleBag();
    let seed = 17;
    const rng = () => { seed = (seed * 48271) % 2147483647; return (seed - 1) / 2147483646; };
    const seen: string[] = [];
    for (let i = 0; i < 40; i++) seen.push(drawFromShuffleBag(bag, pool, { rng, persistKey: 'test-pool' }));
    // 每 4 句组成一轮完整覆盖，且任意相邻两句永不重复
    for (let round = 0; round < 10; round++) {
      expect(new Set(seen.slice(round * 4, (round + 1) * 4)).size).toBe(4);
    }
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]).not.toBe(seen[i - 1]);
    }
    // 模拟刷新重建空袋：首句不会与本地记住的最后一句相同
    const lastLine = seen[seen.length - 1];
    for (let trial = 0; trial < 20; trial++) {
      const fresh = createShuffleBag();
      const firstAfterReload = drawFromShuffleBag(fresh, pool, { rng, persistKey: 'test-pool' });
      expect(firstAfterReload).not.toBe(lastLine);
      storage.set('irogue.quip.last.test-pool', lastLine);
    }
  });

  it('首页骑士首次轻触必从温和欢迎池起手，绝不越级触发吐槽或烦躁台词', () => {
    const avoid = ['别光戳头盔，算力炉已经满转啦。'] as const;
    let seed = 99;
    const rng = () => { seed = (seed * 48271) % 2147483647; return (seed - 1) / 2147483646; };
    const firstPicks = new Set<string>();
    for (let visit = 0; visit < 30; visit++) {
      const tracker = createTapTracker();
      const first = pickMicroQuip(KNIGHT_QUIPS, tracker, 1000, undefined, { rng, persistKey: 'home-knight', avoidFirst: avoid });
      expect(first.tier).toBe('normal');
      expect(KNIGHT_QUIPS).toContain(first.text);
      expect(first.text).not.toBe(avoid[0]);
      expect(MICRO_TEASE_QUIPS).not.toContain(first.text);
      expect(MICRO_FRENZY_QUIPS).not.toContain(first.text);
      firstPicks.add(first.text);
    }
    // 多次重进首页应具备明显随机多样性
    expect(firstPicks.size).toBeGreaterThanOrEqual(4);
  });

  it('英雄与装置连点阶梯严格隔离：慢点永远停留常规池，3–5 次进调侃池，6 次及以上进狂躁池', () => {
    const base = ['常规 1', '常规 2', '常规 3'] as const;
    const tracker = createTapTracker();
    // 间隔超过 6.5s 的多次点击始终停留在 normal 常规池
    for (let i = 0; i < 12; i++) {
      const picked = pickHeroTapQuip('player', base, '兜底', undefined, [], tracker, i * 8000);
      expect(picked.tier).toBe('normal');
      expect(base).toContain(picked.text);
      expect(HERO_TEASE_QUIPS.player).not.toContain(picked.text);
      expect(HERO_FRENZY_QUIPS.player).not.toContain(picked.text);
    }
    // 快速连点 6 次验证情绪逐级升级
    const fast = createTapTracker();
    const tiers = Array.from({ length: 6 }, (_, i) => pickHeroTapQuip('enemy', base, '兜底', undefined, [], fast, 1000 + i * 500));
    expect(tiers.slice(0, 2).map(t => t.tier)).toEqual(['normal', 'normal']);
    expect(tiers.slice(2, 5).map(t => t.tier)).toEqual(['tease', 'tease', 'tease']);
    expect(tiers[5].tier).toBe('frenzy');
    expect(HERO_TEASE_QUIPS.enemy).toContain(tiers[2].text);
    expect(HERO_FRENZY_QUIPS.enemy).toContain(tiers[5].text);
  });
});
