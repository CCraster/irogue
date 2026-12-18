import type { StoragePort } from '../storageMigration';

export const ONBOARDING_KEY = 'irogue.onboarding.v1';

export type OnboardingStepId =
  | 'battle_basics'
  | 'high_load'
  | 'full_load'
  | 'first_reward'
  | 'first_elite'
  | 'first_economy';

export interface OnboardingStepDef {
  readonly id: OnboardingStepId;
  readonly title: string;
  readonly body: string;
}

export const ONBOARDING_STEPS: readonly OnboardingStepDef[] = [
  {
    id: 'battle_basics',
    title: '首战基础',
    body: '点击或拖拽手牌消耗算力出牌，选中场上节点攻击敌方，操作完毕后点击「结束回合」。',
  },
  {
    id: 'high_load',
    title: '进入高负载（6～9）',
    body: '手打卡牌每次负载 +2。进入 6～9 高负载区后，每回合首次出牌将触发当前职业的专属收益。',
  },
  {
    id: 'full_load',
    title: '满载警戒（10/10）',
    body: '满载结束回合会触发熔断伤害并重置负载。使用英雄技能可立即降载 3 点，解除熔断风险。',
  },
  {
    id: 'first_reward',
    title: '三栏选牌与重随',
    body: '奖励固定分为职业核心、曲线补强、跨轴变阵三栏，提供 1 次免费重随与 1 次付费重随，也可跳过保牌组精简。',
  },
  {
    id: 'first_elite',
    title: '精英压测节点',
    body: '精英战压力更高，但胜利后必获额外架构插件、双卡联动包与更高预算，是构筑起飞的关键节点。',
  },
  {
    id: 'first_economy',
    title: '预算与定向改造',
    body: '本局预算可在资源市场购入卡牌、插件或删牌，也可在架构实验室复制牌、注入关键词或极限减费。',
  },
];

export const ONBOARDING_BY_ID: Readonly<Record<OnboardingStepId, OnboardingStepDef>> = Object.fromEntries(
  ONBOARDING_STEPS.map(s => [s.id, s]),
) as Readonly<Record<OnboardingStepId, OnboardingStepDef>>;

const VALID_STEPS = new Set<string>(ONBOARDING_STEPS.map(s => s.id));

export interface OnboardingProgress {
  seen: OnboardingStepId[];
  skippedAll: boolean;
}

export function sanitizeOnboarding(raw: unknown): OnboardingProgress {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { seen: [], skippedAll: false };
  }
  const r = raw as Record<string, unknown>;
  const seen = Array.isArray(r.seen)
    ? Array.from(new Set(r.seen.filter((id): id is OnboardingStepId => typeof id === 'string' && VALID_STEPS.has(id))))
    : [];
  return {
    seen,
    skippedAll: r.skippedAll === true,
  };
}

export function loadOnboarding(storage?: StoragePort): OnboardingProgress {
  try {
    return sanitizeOnboarding(JSON.parse((storage ?? localStorage).getItem(ONBOARDING_KEY) ?? '{}'));
  } catch {
    return { seen: [], skippedAll: false };
  }
}

export function saveOnboarding(progress: OnboardingProgress, storage?: StoragePort): boolean {
  try {
    (storage ?? localStorage).setItem(ONBOARDING_KEY, JSON.stringify(sanitizeOnboarding(progress)));
    return true;
  } catch {
    return false;
  }
}

export function shouldShowOnboardingStep(progress: OnboardingProgress, step: OnboardingStepId): boolean {
  return !progress.skippedAll && !progress.seen.includes(step);
}

export function markOnboardingSeen(progress: OnboardingProgress, step: OnboardingStepId, storage?: StoragePort): OnboardingProgress {
  if (progress.seen.includes(step)) return progress;
  const next: OnboardingProgress = { ...progress, seen: [...progress.seen, step] };
  saveOnboarding(next, storage);
  return next;
}

export function skipAllOnboarding(progress: OnboardingProgress, storage?: StoragePort): OnboardingProgress {
  const next: OnboardingProgress = { ...progress, skippedAll: true };
  saveOnboarding(next, storage);
  return next;
}

export function resetOnboarding(storage?: StoragePort): OnboardingProgress {
  const next: OnboardingProgress = { seen: [], skippedAll: false };
  saveOnboarding(next, storage);
  return next;
}

export function mergeOnboarding(a: OnboardingProgress, b: OnboardingProgress): OnboardingProgress {
  return {
    seen: Array.from(new Set([...a.seen, ...b.seen])),
    skippedAll: a.skippedAll || b.skippedAll,
  };
}
