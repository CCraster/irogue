import type { AmbienceScene, BattleIntensity } from './Sound';
export type MusicVoice = 'pad' | 'bass' | 'arp' | 'lead' | 'kick' | 'rim' | 'hat' | 'snare';
export interface MusicNote { voice: MusicVoice; midi: number; duration: number; volume: number; pan: number; delay?: number }
interface Score { bpm: number; roots: number[]; minor: boolean; melody: number[]; arp: number[]; bass: number[] }
/** 四小节主题素材；-1 表示休止，由完整曲式编排展开。 */
const MOTIFS: Record<Exclude<AmbienceScene, 'none'>, Score> = {
  home: { bpm: 80, roots: [50, 46, 53, 48], minor: true,
    melody: [12,-1,19,22,24,-1,22,19,17,-1,15,19,22,-1,19,-1,24,-1,27,26,24,22,19,-1,17,19,22,-1,19,15,14,12], arp: [0,7,12,15,7,12,19,15], bass: [0,-1,-1,7,0,-1,7,-1] },
  map: { bpm: 104, roots: [52, 55, 50, 47], minor: true,
    melody: [12,-1,-1,14,15,-1,19,-1,14,-1,12,10,7,-1,10,-1,19,-1,22,19,15,-1,14,12,10,-1,14,-1,12,7,10,-1], arp: [0,12,7,15,12,19,7,14], bass: [0,-1,0,-1,7,-1,-1,7] },
  battle: { bpm: 140, roots: [50, 46, 48, 45], minor: true,
    melody: [12,12,-1,19,15,14,12,-1,10,12,15,-1,19,17,15,14,24,22,19,22,24,-1,27,26,22,19,17,15,14,15,19,14], arp: [0,7,12,19,15,12,7,12], bass: [0,0,-1,7,0,-1,7,12] },
  event: { bpm: 66, roots: [57, 53, 52, 55], minor: true,
    melody: [12,-1,-1,19,13,-1,12,-1,20,-1,19,-1,15,-1,13,-1,24,-1,25,-1,19,-1,20,19,15,-1,13,-1,12,-1,7,-1], arp: [0,12,13,19,7,20,12,19], bass: [0,-1,-1,-1,7,-1,-1,-1] },
  camp: { bpm: 86, roots: [48, 53, 45, 55], minor: false,
    melody: [12,-1,16,19,21,-1,19,16,17,-1,16,14,12,-1,7,-1,19,-1,24,23,21,-1,19,16,17,16,14,-1,12,7,11,12], arp: [0,4,7,12,16,12,7,4], bass: [0,-1,-1,7,0,-1,-1,-1] },
};
export const MUSIC_STEPS = 128;
/** 16 小节 A/B/C/D，每段四小节；和声与旋律变化让主题在结尾回到主音。 */
export const SCORES = Object.fromEntries(Object.entries(MOTIFS).map(([scene, motif]) => {
  const [a, b, c, d] = motif.roots;
  const bpm = { home: 156, map: 164, battle: 160, event: 144, camp: 152 }[scene as keyof typeof MOTIFS];
  const melody = Array.from({ length: MUSIC_STEPS }, (_, i) => {
    const section = Math.floor(i / 32), n = motif.melody[i % 32];
    if (section === 2) return i % 4 === 0 ? motif.arp[(i / 4) % 8] + 12 : -1;
    if (section === 1) return n < 0 ? (i % 8 === 7 ? 19 : -1) : n + (i % 8 < 4 ? 0 : 3);
    if (section === 3) return i >= 124 ? (i === 124 ? 12 : -1) : n < 0 ? -1 : n + (i % 8 < 2 ? 12 : 0);
    return n;
  });
  return [scene, { ...motif, bpm, roots: [a,b,c,d, b,c,d,a, c,d,a+5,b, a,c,d,a], melody }];
})) as Record<Exclude<AmbienceScene, 'none'>, Score>;

export function musicStep(scene: Exclude<AmbienceScene, 'none'>, index: number, intensity: BattleIntensity): MusicNote[] {
  const score = SCORES[scene], i = index % MUSIC_STEPS, step = 30 / score.bpm, root = score.roots[Math.floor(i / 8)];
  const tense = scene === 'battle' && intensity !== 'normal', phase2 = tense && intensity === 'boss_phase2';
  const section = Math.floor(i / 32), dynamics = [.78, 1, .64, 1.08][section];
  const notes: MusicNote[] = [];
  const add = (voice: MusicVoice, midi: number, duration: number, volume: number, pan = 0, delay = 0) => notes.push({ voice, midi, duration, volume: volume * dynamics, pan, delay });
  if (i % 8 === 0) for (const [j, interval] of [0, score.minor ? 3 : 4, tense ? 10 : 7].entries())
    add('pad', root + interval, step * 7.8, .028, (j - 1) * .5);
  const bass = score.bass[i % 8];
  if (bass >= 0) add('bass', root - 12 + bass + (section === 1 && i % 8 === 7 ? 12 : 0), step * .7, tense ? .15 : .1);
  if (section !== 2 || i % 2 === 0) add('arp', root + 12 + score.arp[i % 8], Math.min(.75, step * 2.2), .045, i % 2 ? .4 : -.4);
  const melody = score.melody[i];
  if (melody >= 0) {
    add('lead', root + melody, step * (score.melody[(i + 1) % MUSIC_STEPS] < 0 ? 1.8 : .88), tense ? .08 : .055, Math.sin(i * .7) * .28);
    if (phase2) add('lead', root + melody + 12, step * .7, .032, -.35);
  }
  if (scene === 'map' || scene === 'battle') {
    const battle = scene === 'battle';
    if (i % (battle ? 4 : 8) === 0 || tense && i % 8 === 6) add('kick', 36, .22, battle ? .3 : .1);
    if (i % 8 === 4) add('rim', 78, .07, battle ? .14 : .07, .18);
    if (battle || i % 2 === 1) add('hat', 100, .045, i % 2 ? .048 : .032, i % 2 ? -.55 : .55);
    if (phase2 && i % 4 === 2) {
      add('snare', 55, .12, .19, -.15); add('snare', 55, .1, .12, .15, step / 2);
    }
  }
  return notes;
}
