import type { LearningProgress } from '../themes/learningStore';
export const RUN_LEARNING_KEY = 'irogue.run-learning.v1';
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** 保存本局开始时的学习状态，刷新后的战报仍能区分本局新增内容。 */
export function beginRunLearning(seed: number, progress: LearningProgress, storage?: StoragePort): boolean {
  try { (storage ?? localStorage).setItem(RUN_LEARNING_KEY, JSON.stringify({ seed, progress })); return true; } catch { return false; }
}
export function readRawRunLearning(storage?: StoragePort): { seed: number; progress: LearningProgress } | null {
  try {
    const value = JSON.parse((storage ?? localStorage).getItem(RUN_LEARNING_KEY) ?? 'null');
    const baseline = value?.progress;
    if (typeof value?.seed !== 'number' || !Number.isInteger(value.seed) || value.seed < 0 || value.seed > 0xffffffff) return null;
    if (!baseline || typeof baseline !== 'object' || Array.isArray(baseline)) return null;
    if (Object.values(baseline).every(s => s === 'unseen' || s === 'seen' || s === 'review' || s === 'mastered')) {
      return { seed: value.seed, progress: baseline as LearningProgress };
    }
    return null;
  } catch { return null; }
}
export function readRunLearning(seed: number, storage?: StoragePort): LearningProgress | undefined {
  const saved = readRawRunLearning(storage);
  return saved?.seed === seed ? saved.progress : undefined;
}
export function clearRunLearning(storage?: StoragePort): boolean {
  try { (storage ?? localStorage).removeItem(RUN_LEARNING_KEY); return true; } catch { return false; }
}

export function learningChanges(baseline: LearningProgress | undefined, progress: LearningProgress, entries?: object) {
  const ids = baseline ? Object.keys(progress).filter(id => !entries || Object.hasOwn(entries, id)) : [];
  return {
    discovered: ids.filter(id => progress[id] !== 'unseen' && (!baseline?.[id] || baseline[id] === 'unseen')),
    mastered: ids.filter(id => progress[id] === 'mastered' && baseline?.[id] !== 'mastered'),
  };
}

export function runLearningChanges(seed: number, progress: LearningProgress) {
  return learningChanges(readRunLearning(seed), progress);
}
