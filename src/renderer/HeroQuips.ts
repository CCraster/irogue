import type { BattleState, PlayerAction, Side } from '../engine/types';

/** 纯文字停留 2.8–4.5 秒。长录音从起播开始计时，结束后再保留 400 毫秒供阅读。 */
export function readableMessageMs(text: string, durationMs = 0): number {
  return Math.max(2800, Math.min(4500, 1800 + text.length * 120), durationMs + 400);
}

/** 拒绝提示 Toast 停留时长（2.4s–2.8s）。 */
export function rejectToastMs(text: string): number {
  return Math.max(2400, Math.min(2800, 1800 + text.length * 60));
}

export interface ShuffleBagState {
  signature?: string;
  queue: string[];
  last?: string;
}

export interface ShuffleDrawOptions {
  rng?: () => number;
  /** 传入后在本地记住上次说出的句子，跨刷新或重进场景时避免首句与上次末尾重复。 */
  persistKey?: string;
  /** 首次起手抽句时顺延靠后的句子（例如带轻度吐槽语气的台词，避免刚进场景第一下就触发）。 */
  avoidFirst?: readonly string[];
}

const PERSIST_PREFIX = 'irogue.quip.last.';

function readPersistedLine(key: string): string | undefined {
  try {
    return globalThis.localStorage?.getItem(PERSIST_PREFIX + key) ?? undefined;
  } catch {
    return undefined;
  }
}

function writePersistedLine(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(PERSIST_PREFIX + key, value);
  } catch {
    // 隐私模式或存储受限时退回内存防重，不影响台词展示与播音。
  }
}

export function createShuffleBag(): ShuffleBagState {
  return { queue: [] };
}

/** 洗牌袋抽句：一轮内每句不重样，跨轮与跨刷新首尾衔接也不连续重复。 */
export function drawFromShuffleBag(
  bag: ShuffleBagState,
  pool: readonly string[],
  options?: ShuffleDrawOptions,
): string {
  if (!pool.length) return '';
  if (pool.length === 1) {
    bag.last = pool[0];
    return pool[0];
  }
  const signature = `${pool.length}:${pool[0]}|${pool[pool.length - 1]}`;
  if (bag.signature !== signature) {
    bag.signature = signature;
    bag.queue = [];
  }
  const persistKey = options?.persistKey;
  if (bag.last === undefined && persistKey) {
    bag.last = readPersistedLine(persistKey);
  }
  if (!bag.queue.length) {
    const rng = options?.rng ?? Math.random;
    const next = [...pool];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    if (bag.last !== undefined && next[0] === bag.last) {
      const swapIndex = 1 + Math.floor(rng() * (next.length - 1));
      [next[0], next[swapIndex]] = [next[swapIndex], next[0]];
    }
    if (options?.avoidFirst?.length) {
      const avoid = new Set(options.avoidFirst);
      if (avoid.has(next[0])) {
        const candidates = next
          .map((line, idx) => ({ line, idx }))
          .filter(item => item.idx > 0 && !avoid.has(item.line) && item.line !== bag.last);
        const fallback = candidates.length
          ? candidates
          : next.map((line, idx) => ({ line, idx })).filter(item => item.idx > 0 && !avoid.has(item.line));
        if (fallback.length) {
          const pickedSwap = fallback[Math.floor(rng() * fallback.length)].idx;
          [next[0], next[pickedSwap]] = [next[pickedSwap], next[0]];
        }
      }
    }
    bag.queue = next;
  }
  const picked = bag.queue.shift()!;
  bag.last = picked;
  if (persistKey) writePersistedLine(persistKey, picked);
  return picked;
}

export interface TapEmotionTracker {
  baseBag: ShuffleBagState;
  teaseBag: ShuffleBagState;
  frenzyBag: ShuffleBagState;
  situationalBags: Partial<Record<BattleSituation, ShuffleBagState>>;
  streak: number;
  lastTapAt: number;
  lastSituationalAt: number;
  lastSituationalTag?: string;
}

export function createTapTracker(): TapEmotionTracker {
  return {
    baseBag: createShuffleBag(),
    teaseBag: createShuffleBag(),
    frenzyBag: createShuffleBag(),
    situationalBags: {},
    streak: 0,
    lastTapAt: -Infinity,
    lastSituationalAt: -Infinity,
  };
}

const RAPID_WINDOW_MS = 4000;
const CALM_RESET_MS = 6500;
const SITUATIONAL_COOLDOWN_MS = 9000;

export const HERO_TEASE_QUIPS: Record<Side, readonly string[]> = {
  player: [
    '喂，狂点我也不会多给你 1 点算力啊！',
    '护目镜都让你点出指纹了！',
    '别戳了别戳了，出牌区在下面呢！',
    '这点击 QPS 都快触发我自己限流了！',
    '手速挺快啊，要不要把这劲儿留着打连击？',
  ],
  enemy: [
    '你以为戳我头像就能把我戳宕机？',
    '再戳一下，小心我提前开技能！',
    '住手！你这样高频戳脸算违规压测！',
    '戳我也不会掉 1 点血，省省力气吧！',
    '喂，面板都被你点抖了，懂不懂礼貌？',
  ],
};

export const HERO_FRENZY_QUIPS: Record<Side, readonly string[]> = {
  player: [
    '行行行，算你手速比协程还快，快出牌吧！',
    '投降了投降了，别戳了，我认真打还不行吗！',
    '检测到指挥官沉迷戳头像，全场节点正在围观……',
    '再点我真要给自己加个防抖锁了！',
    '好好好，全机房就你手速最快，现在能出牌了吗？',
  ],
  enemy: [
    '警告！检测到人类玩家发起无意义高频点击攻击！',
    '有本事用牌砸我，光戳脸算什么英雄！',
    '够了！就算我只是个 Boss 也是要面子的！',
    '再戳我就把你的点击事件全丢进死信队列！',
    '已触发防骚扰熔断——停手，正经打牌！',
  ],
};

export const MICRO_TEASE_QUIPS: readonly string[] = [
  '别急别急，再点我也不会掉隐藏装备的！',
  '喂，机壳都被你敲出回音啦！',
  '这个频率……你是在做手工压力测试吗？',
  '停一停，指标面板都要被你晃晕了！',
];

export const MICRO_FRENZY_QUIPS: readonly string[] = [
  '投降！已检测到超高频连点，自动为你颁发光速手勋章！',
  '再戳下去我真要触发限流保护了啊！',
  '行行行，算你赢了，快去开一局实战吧！',
  '警告：交互装置情绪值已拉满，请温柔对待设备！',
];

type BattleSituation = 'enemy_crisis' | 'player_crisis' | 'player_dominating' | 'hand_stuck';

export const SITUATIONAL_QUIPS: Record<BattleSituation, Record<Side, readonly string[]>> = {
  enemy_crisis: {
    player: [
      '对面核心快顶不住了，趁现在一波带走！',
      '红警拉满，是时候给这波事故画上句号了！',
      '斩杀线就在眼前，稳稳拿下这一局！',
    ],
    enemy: [
      '别得意太早，降级兜底还没交完呢！',
      '警告！核心承压过载，全员进入紧急保活状态！',
      '可恶……你这套组合拳怎么这么痛！',
    ],
  },
  player_crisis: {
    player: [
      '可用性拉响红警，稳住节奏还能极限翻盘！',
      '剩血皮才叫刺激，看这手兜底止血！',
      '别慌，先保住防线再反打！',
    ],
    enemy: [
      '你的系统快撑不住了，准备写复盘报告吧！',
      '红警闪成那样，这波胜率我拿捏了。',
      '再来一轮洪峰，你的可用性就要归零咯！',
    ],
  },
  player_dominating: {
    player: [
      '满血巡航，今天机房温度格外宜人。',
      '这波压制力，对面错误日志都要写不下了。',
      '调度丝滑如水，完全按我们的剧本走！',
    ],
    enemy: [
      '你这卡组是不是偷偷开了性能挂？',
      '怎么打都不掉血，你的防线也太稳了吧！',
      '喂，能不能给反派留一点游戏体验？',
    ],
  },
  hand_stuck: {
    player: [
      '算力见底了，先结束回合攒波资源吧。',
      '满手好牌就是算力差一点，太真实了。',
      '这回合先收手养精蓄锐，下回合再爆发！',
    ],
    enemy: [
      '哈哈，算力耗光了吧？轮到我反击了！',
      '出不了牌就早点结束回合，别硬撑啦。',
    ],
  },
};

function updateStreak(tracker: TapEmotionTracker, now: number): number {
  const delta = now - tracker.lastTapAt;
  if (delta > CALM_RESET_MS) tracker.streak = 1;
  else if (delta <= RAPID_WINDOW_MS) tracker.streak += 1;
  else tracker.streak = 1;
  tracker.lastTapAt = now;
  return tracker.streak;
}

export function detectBattleSituation(state: BattleState | undefined, legal: readonly PlayerAction[]): BattleSituation | undefined {
  if (!state || state.phase !== 'playing') return undefined;
  if (state.enemy.hp <= 8 || state.enemyPhaseTwoTriggered) return 'enemy_crisis';
  if (state.player.hp <= 8) return 'player_crisis';
  if (state.activeSide === 'player' && state.player.hand.length > 0 && !legal.some(a => a.type === 'PLAY_CARD')) {
    return 'hand_stuck';
  }
  if (state.player.hp >= state.player.maxHp - 2 && state.player.hp - state.enemy.hp >= 10) return 'player_dominating';
  return undefined;
}

export function pickHeroTapQuip(
  side: Side,
  basePool: readonly string[],
  fallback: string,
  state: BattleState | undefined,
  legal: readonly PlayerAction[],
  tracker: TapEmotionTracker,
  now: number,
  options?: ShuffleDrawOptions,
): { text: string; tier: 'normal' | 'situational' | 'tease' | 'frenzy'; streak: number } {
  const streak = updateStreak(tracker, now);
  if (streak >= 6) {
    return { text: drawFromShuffleBag(tracker.frenzyBag, HERO_FRENZY_QUIPS[side], { rng: options?.rng }), tier: 'frenzy', streak };
  }
  if (streak >= 3) {
    return { text: drawFromShuffleBag(tracker.teaseBag, HERO_TEASE_QUIPS[side], { rng: options?.rng }), tier: 'tease', streak };
  }
  const situation = detectBattleSituation(state, legal);
  if (situation && (tracker.lastSituationalTag !== situation || now - tracker.lastSituationalAt >= SITUATIONAL_COOLDOWN_MS)) {
    const pool = SITUATIONAL_QUIPS[situation][side];
    if (pool.length) {
      tracker.lastSituationalAt = now;
      tracker.lastSituationalTag = situation;
      const bag = tracker.situationalBags[situation] ??= createShuffleBag();
      return { text: drawFromShuffleBag(bag, pool, { rng: options?.rng }), tier: 'situational', streak };
    }
  }
  const text = basePool.length ? drawFromShuffleBag(tracker.baseBag, basePool, options) : fallback;
  return { text, tier: 'normal', streak };
}

export function pickMicroQuip(
  basePool: readonly string[],
  tracker: TapEmotionTracker,
  now: number,
  customEscalation?: { tease?: readonly string[]; frenzy?: readonly string[] },
  options?: ShuffleDrawOptions,
): { text: string; tier: 'normal' | 'tease' | 'frenzy'; streak: number } {
  const streak = updateStreak(tracker, now);
  const frenzy = customEscalation?.frenzy?.length ? customEscalation.frenzy : MICRO_FRENZY_QUIPS;
  const tease = customEscalation?.tease?.length ? customEscalation.tease : MICRO_TEASE_QUIPS;
  if (streak >= 6) {
    return { text: drawFromShuffleBag(tracker.frenzyBag, frenzy, { rng: options?.rng }), tier: 'frenzy', streak };
  }
  if (streak >= 3) {
    return { text: drawFromShuffleBag(tracker.teaseBag, tease, { rng: options?.rng }), tier: 'tease', streak };
  }
  const text = basePool.length ? drawFromShuffleBag(tracker.baseBag, basePool, options) : '';
  return { text, tier: 'normal', streak };
}
