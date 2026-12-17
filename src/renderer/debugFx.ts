// 调试面板在首页也能打开，读取动效清单时无需加载 PixiJS。
export const DEBUG_FX_KINDS = ['attackHitstop', 'heavySlam', 'armorGain', 'shieldBreak', 'freeze', 'rollback', 'frostNova', 'shatter', 'heal',
  'aoeLightning', 'legendary', 'epic', 'enemyReveal', 'bossSpeech', 'bossPhase2', 'playerBreakout', 'enemyBreakout', 'frameCrack', 'frameShatter', 'finisher', 'turnPlayer', 'turnEnemy', 'cardDraw', 'relicPulse', 'gadgetTurbine', 'gadgetScope'] as const;
export type DebugFxKind = typeof DEBUG_FX_KINDS[number];
