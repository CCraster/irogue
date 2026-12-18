import type { AmbienceScene, BattleIntensity } from './Sound';

export type BossThemeKey = 'deadlock' | 'partition' | 'spike' | 'chaos';

/** 13 首运行期配乐与 32 小节合成回退共享的唯一首领主题注册表。 */
export const BOSS_BGM_BY_ENCOUNTER: Readonly<Record<string, BossThemeKey>> = {
  enc_boss_deadlock: 'deadlock',
  enc_boss_partition: 'partition',
  enc_5_spike: 'spike',
  enc_boss_abyss: 'chaos',
};

export type MusicVoice = 'pad' | 'bass' | 'arp' | 'lead' | 'kick' | 'rim' | 'hat' | 'snare';
export interface MusicNote { voice: MusicVoice; midi: number; duration: number; volume: number; pan: number; delay?: number }
interface Score { bpm: number; roots: number[]; minor: boolean; melody: number[]; arp: number[]; bass: number[] }

/** 32 小节（A/B/Bridge/Climax 各 8 小节），每小节 8 个八分音步进。 */
export const MUSIC_STEPS = 256;

const MOTIFS: Record<Exclude<AmbienceScene, 'none'>, Score> = {
  home: { bpm: 80, roots: [50, 46, 53, 48], minor: true,
    melody: [12,-1,19,22,24,-1,22,19,17,-1,15,19,22,-1,19,-1,24,-1,27,26,24,22,19,-1,17,19,22,-1,19,15,14,12], arp: [0,7,12,15,7,12,19,15], bass: [0,-1,-1,7,0,-1,7,-1] },
  map: { bpm: 104, roots: [52, 55, 50, 47], minor: true,
    melody: [12,-1,-1,14,15,-1,19,-1,14,-1,12,10,7,-1,10,-1,19,-1,22,19,15,-1,14,12,10,-1,14,-1,12,7,10,-1], arp: [0,12,7,15,12,19,7,14], bass: [0,-1,0,-1,7,-1,-1,7] },
  battle: { bpm: 144, roots: [50, 46, 48, 45], minor: true,
    melody: [12,12,-1,19,15,14,12,-1,10,12,15,-1,19,17,15,14,24,22,19,22,24,-1,27,26,22,19,17,15,14,15,19,14], arp: [0,7,12,19,15,12,7,12], bass: [0,0,-1,7,0,-1,7,12] },
  event: { bpm: 66, roots: [57, 53, 52, 55], minor: true,
    melody: [12,-1,-1,19,13,-1,12,-1,20,-1,19,-1,15,-1,13,-1,24,-1,25,-1,19,-1,20,19,15,-1,13,-1,12,-1,7,-1], arp: [0,12,13,19,7,20,12,19], bass: [0,-1,-1,-1,7,-1,-1,-1] },
  camp: { bpm: 86, roots: [48, 53, 45, 55], minor: false,
    melody: [12,-1,16,19,21,-1,19,16,17,-1,16,14,12,-1,7,-1,19,-1,24,23,21,-1,19,16,17,16,14,-1,12,7,11,12], arp: [0,4,7,12,16,12,7,4], bass: [0,-1,-1,7,0,-1,-1,-1] },
};

const BOSS_MOTIFS: Record<BossThemeKey, Score> = {
  // 死锁监牢（132 BPM）：低音持续音、循环停顿与金属锁链节奏。
  deadlock: { bpm: 132, roots: [45, 45, 46, 43], minor: true,
    melody: [12,-1,13,-1,12,7,-1,-1,15,-1,13,12,10,-1,7,-1,12,-1,19,18,15,-1,13,-1,12,10,7,-1,6,7,12,-1], arp: [0,6,12,6,0,7,13,7], bass: [0,-1,0,-1,0,6,0,-1] },
  // 分区脑裂双魂（144 BPM）：双声部对位与错位切分。
  partition: { bpm: 144, roots: [52, 48, 55, 50], minor: true,
    melody: [12,-1,19,15,-1,14,12,19,17,-1,15,12,-1,14,15,19,24,19,-1,22,19,15,-1,14,12,15,19,-1,17,15,14,12], arp: [0,12,7,15,3,15,10,19], bass: [0,-1,7,0,-1,10,7,-1] },
  // 十倍流量洪峰（164 BPM）：高速推进与逐层上行分解。
  spike: { bpm: 164, roots: [50, 53, 48, 55], minor: true,
    melody: [12,15,19,22,24,22,19,15,14,17,21,24,26,24,21,17,15,19,22,27,26,22,19,15,19,22,24,27,26,24,22,19], arp: [0,7,12,15,19,15,12,7], bass: [0,0,7,0,10,0,7,12] },
  // 混沌仲裁者（152 BPM）：不稳定减五度和声并引用前三位首领短动机。
  chaos: { bpm: 152, roots: [49, 46, 52, 48], minor: true,
    melody: [12,13,18,-1,19,15,12,-1,24,22,18,19,15,-1,13,12,18,19,24,25,22,19,18,-1,15,18,19,22,24,19,15,12], arp: [0,6,12,18,7,13,19,12], bass: [0,6,-1,7,0,10,6,-1] },
};

function expandTo32Bars(motif: Score, bpmOverride?: number): Score {
  const [a, b, c, d] = motif.roots;
  const roots = [
    a, b, c, d, a, b, c, d,
    b, c, d, a, b, c, d, a,
    c, d, a + 5, b, c, d, a + 3, b,
    a, c, d, b, a, c, d, a,
  ];
  const melody = Array.from({ length: MUSIC_STEPS }, (_, i) => {
    const section = Math.floor(i / 64); // 0=A, 1=B, 2=Bridge, 3=Climax
    const n = motif.melody[i % 32];
    if (section === 2) {
      // Bridge: 留白与悬念
      return i % 4 === 0 ? motif.arp[(i / 4) % 8] + 12 : -1;
    }
    if (section === 1) {
      // B: 对位与旋律抬升
      return n < 0 ? (i % 8 === 7 ? 19 : -1) : n + (i % 16 < 8 ? 0 : 3);
    }
    if (section === 3) {
      // Climax: 推高八度并在第 32 小节末回到可无缝循环的主音
      if (i >= 252) return i === 252 ? 12 : -1;
      return n < 0 ? -1 : n + (i % 8 < 3 ? 12 : 0);
    }
    return n;
  });
  return { ...motif, bpm: bpmOverride ?? motif.bpm, roots, melody };
}

/** 32 小节 A/B/Bridge/Climax 完整曲式（5 场景 + 4 首领专属主题）。 */
export const SCORES = Object.fromEntries(
  Object.entries(MOTIFS).map(([scene, motif]) => [scene, expandTo32Bars(motif)]),
) as Record<Exclude<AmbienceScene, 'none'>, Score>;

export const BOSS_SCORES = Object.fromEntries(
  Object.entries(BOSS_MOTIFS).map(([key, motif]) => [key, expandTo32Bars(motif)]),
) as Record<BossThemeKey, Score>;

export function resolveScore(scene: Exclude<AmbienceScene, 'none'>, intensity: BattleIntensity, encounterId?: string): Score {
  if (scene === 'battle' && intensity !== 'normal') {
    const bossKey = encounterId ? BOSS_BGM_BY_ENCOUNTER[encounterId] : undefined;
    if (bossKey) return BOSS_SCORES[bossKey];
    return BOSS_SCORES.deadlock;
  }
  return SCORES[scene];
}

export function musicStep(
  scene: Exclude<AmbienceScene, 'none'>,
  index: number,
  intensity: BattleIntensity,
  encounterId?: string,
): MusicNote[] {
  const bossKey = scene === 'battle' && intensity !== 'normal'
    ? (encounterId ? BOSS_BGM_BY_ENCOUNTER[encounterId] : 'deadlock')
    : undefined;
  const score = resolveScore(scene, intensity, encounterId);
  const i = index % MUSIC_STEPS;
  const step = 30 / score.bpm;
  const root = score.roots[Math.floor(i / 8)];
  const tense = scene === 'battle' && intensity !== 'normal';
  const phase2 = tense && intensity === 'boss_phase2';
  const section = Math.floor(i / 64);
  const dynamics = [.8, 1.0, .66, 1.12][section];
  const notes: MusicNote[] = [];
  const add = (voice: MusicVoice, midi: number, duration: number, volume: number, pan = 0, delay = 0) =>
    notes.push({ voice, midi, duration, volume: volume * dynamics, pan, delay });

  if (i % 8 === 0) {
    const third = score.minor ? 3 : 4;
    const fifth = bossKey === 'chaos' || bossKey === 'deadlock' ? 6 : tense ? 10 : 7;
    for (const [j, interval] of [0, third, fifth].entries()) {
      add('pad', root + interval, step * 7.8, .028, (j - 1) * .5);
    }
  }
  const bass = score.bass[i % 8];
  if (bass >= 0) {
    const bassShift = phase2 && i % 4 === 2 ? 12 : (section === 1 && i % 8 === 7 ? 12 : 0);
    add('bass', root - 12 + bass + bassShift, step * .7, tense ? .15 : .1);
  }
  if (section !== 2 || i % 2 === 0) {
    const pan = bossKey === 'partition' ? (i % 4 < 2 ? -.7 : .7) : (i % 2 ? .4 : -.4);
    add('arp', root + 12 + score.arp[i % 8], Math.min(.75, step * 2.2), .045, pan);
  }
  const melody = score.melody[i];
  if (melody >= 0) {
    const leadPan = bossKey === 'partition' ? (i % 2 ? -.55 : .55) : Math.sin(i * .7) * .28;
    add('lead', root + melody, step * (score.melody[(i + 1) % MUSIC_STEPS] < 0 ? 1.8 : .88), tense ? .08 : .055, leadPan);
    if (phase2) add('lead', root + melody + 12, step * .7, .034, -leadPan);
  }
  if (scene === 'map' || scene === 'battle') {
    const battle = scene === 'battle';
    const kickStride = bossKey === 'spike' ? 2 : (battle ? 4 : 8);
    if (i % kickStride === 0 || (tense && i % 8 === 6)) add('kick', 36, .22, battle ? .3 : .1);
    if (i % 8 === 4 || (bossKey === 'deadlock' && i % 8 === 7)) add('rim', bossKey === 'deadlock' ? 84 : 78, .07, battle ? .14 : .07, .18);
    if (battle || i % 2 === 1) add('hat', 100, .045, i % 2 ? .048 : .032, i % 2 ? -.55 : .55);
    if (phase2 && i % 4 === 2) {
      add('snare', 55, .12, .19, -.15);
      add('snare', 55, .1, .12, .15, step / 2);
    }
  }
  return notes;
}
