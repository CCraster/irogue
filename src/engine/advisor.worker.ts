import { advise } from './advisor';
import type { BattleState } from './types';

self.onmessage = ({ data }: MessageEvent<{ revision: number; state: BattleState }>) => {
  self.postMessage({ revision: data.revision, advice: advise(data.state) });
};
