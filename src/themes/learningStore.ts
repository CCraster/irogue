import { loadMigrated } from '../storageMigration';
import { getThemeStorage } from './storage';
import type { ThemeStorage } from './storage';
import type { ThemePack } from './types';

export type KnowledgeStatus = 'unseen' | 'seen' | 'review' | 'mastered';
export type LearningProgress = Record<string, KnowledgeStatus>;
export interface LearningUpdateResult { progress: LearningProgress; persisted: boolean }
export const LEARNING_STORAGE_KEY = 'irogue.learning.v2';

function isStatus(value: unknown): value is KnowledgeStatus {
  return value === 'unseen' || value === 'seen' || value === 'review' || value === 'mastered';
}

/** 保留其他主题或未来版本的合法 ID；排除原型属性与异常长键。 */
function isKnowledgeId(id: string): boolean {
  return /^[a-z][a-z0-9_-]{0,127}$/.test(id) && id !== 'constructor' && id !== 'prototype';
}

function isProgress(value: unknown): value is LearningProgress {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Reflect.ownKeys(value).every(key => typeof key === 'string' && isKnowledgeId(key) &&
    isStatus(Object.getOwnPropertyDescriptor(value, key)?.value));
}

/** 损坏数据按整份存档恢复为空，避免部分损坏被静默当作有效进度。 */
export function loadLearningProgress(storage: ThemeStorage | undefined = getThemeStorage()): LearningProgress {
  if (!storage) return {};
  try {
    return loadMigrated(storage, LEARNING_STORAGE_KEY, 'deck-rogue.learning.v1', value => isProgress(value) ? value : undefined) ?? {};
  } catch {
    return {};
  }
}

export function saveLearningProgress(progress: LearningProgress,
  storage: ThemeStorage | undefined = getThemeStorage()): boolean {
  // 程序调用违反契约时显式报错；存储权限与配额失败通过返回值报告。
  if (!isProgress(progress)) throw new TypeError('Invalid learning progress');
  if (!storage) return false;
  try {
    storage.setItem(LEARNING_STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

/** 自动发现仅把未见知识升级为 seen，保留用户主动设置的复习与掌握状态。 */
export function markKnowledgeSeen(ids: readonly string[],
  storage: ThemeStorage | undefined = getThemeStorage()): LearningUpdateResult {
  if (!ids.every(isKnowledgeId)) throw new TypeError('Invalid knowledge ID');
  const progress = loadLearningProgress(storage);
  for (const id of ids) {
    if (!Object.hasOwn(progress, id) || progress[id] === 'unseen') progress[id] = 'seen';
  }
  return { progress, persisted: saveLearningProgress(progress, storage) };
}

/** 手动标记允许任意状态转换，包括重置为 unseen。 */
export function setKnowledgeStatus(id: string, status: KnowledgeStatus,
  storage: ThemeStorage | undefined = getThemeStorage()): LearningUpdateResult {
  if (!isKnowledgeId(id) || !isStatus(status)) throw new TypeError('Invalid knowledge status');
  const progress = loadLearningProgress(storage);
  progress[id] = status;
  return { progress, persisted: saveLearningProgress(progress, storage) };
}

export function getLearningSummary(theme: ThemePack,
  storage: ThemeStorage | undefined = getThemeStorage()): {
    total: number; discovered: number; review: number; mastered: number;
  } {
  const progress = loadLearningProgress(storage);
  const ids = Object.keys(theme.knowledgeEntries);
  return {
    total: ids.length,
    discovered: ids.filter(id => Object.hasOwn(progress, id) && progress[id] !== 'unseen').length,
    review: ids.filter(id => progress[id] === 'review').length,
    mastered: ids.filter(id => progress[id] === 'mastered').length,
  };
}
