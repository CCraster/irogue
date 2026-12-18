/**
 * 视觉外观（金青双极 · 战术钛铜）唯一配色与材质契约。
 * DOM CSS、系统栏底色与 PixiJS 渲染器统一以此为事实源。
 */
export interface PixiPalette {
  boardFallback: number;
  photoTint: number;
  photoAlpha: number;
  slotFill: number;
  slotStroke: number;
  slotCore: number;
  trackStroke: number;
  riftCyan: number;
  riftRail: number;
  riftViolet: number;
  riftAlert: number;
  moteCyan: number;
  moteIce: number;
  costOuter: number;
  costOuterStroke: number;
  costMid: number;
  costMidDiscount: number;
  costInner: number;
  costRim: number;
  costFacetLight: number;
  costFacetDark: number;
  atkBg: number;
  atkBorder: number;
  atkText: number;
  hpBg: number;
  hpBorder: number;
  hpText: number;
  controlsBg: number;
  controlsBorder: number;
  controlsBtnReady: number;
  controlsBtnRim: number;
  controlsText: number;
  pileDrawRim: number;
  heroFrameOuter: number;
  heroFrameInner: number;
  heroNameColor: number;
  gadgetFrame: number;
  gadgetBorder: number;
  gadgetInner: number;
  gadgetRivet: number;
  gadgetRim: number;
  rarity: {
    common: { dark: number; metal: number; light: number; gem: number };
    rare: { dark: number; metal: number; light: number; gem: number };
    epic: { dark: number; metal: number; light: number; gem: number };
    legendary: { dark: number; metal: number; light: number; gem: number };
    hostile: { dark: number; metal: number; light: number; gem: number };
  };
}

export interface VisualThemeTokens {
  id: 'titanium-bronze';
  name: string;
  subtitle: string;
  bg: string;
  bgPanel: string;
  bgCard: string;
  border: string;
  borderStrong: string;
  accentCyan: string;
  accentIce: string;
  accentViolet: string;
  accentTitaniumGold: string;
  danger: string;
  success: string;
  text: string;
  textMuted: string;
  textDim: string;
  sceneColors: {
    boot: string;
    home: string;
    map: string;
    battle: string;
    event: string;
    camp: string;
    reward: string;
  };
  pixi: PixiPalette;
}

const SHARED_RARITY_HIGH = {
  rare: { dark: 0x092244, metal: 0x1d82e6, light: 0x8ce8ff, gem: 0x26d9ff },
  epic: { dark: 0x220f46, metal: 0x8b44f7, light: 0xe4b8ff, gem: 0xc270ff },
  legendary: { dark: 0x241d11, metal: 0xc29e4c, light: 0xfff0be, gem: 0xe6cd8a },
  hostile: { dark: 0x331024, metal: 0xa42a4b, light: 0xff829f, gem: 0xff3b69 },
} as const;

const BRONZE_RARITY = {
  common: { dark: 0x171411, metal: 0x6c5e4b, light: 0xc2b197, gem: 0x9b886c },
  ...SHARED_RARITY_HIGH,
} as const;

export const VISUAL_TOKENS: VisualThemeTokens = {
  id: 'titanium-bronze',
  name: '金青双极',
  subtitle: '拉丝钛铜 × 电光青',
  bg: '#070a13',
  bgPanel: '#0e1422',
  bgCard: '#111827',
  border: '#5f4d32',
  borderStrong: '#dfb36c',
  accentCyan: '#38f2e6',
  accentIce: '#56c2ff',
  accentViolet: '#8b6eff',
  accentTitaniumGold: '#dfb36c',
  danger: '#ff5d78',
  success: '#34e89e',
  text: '#f4eee2',
  textMuted: '#a7a49f',
  textDim: '#73706c',
  sceneColors: {
    boot: '#070a13',
    home: '#070a13',
    map: '#080b14',
    battle: '#070a13',
    event: '#080b14',
    camp: '#0b0e16',
    reward: '#080b14',
  },
  pixi: {
    boardFallback: 0x070a13,
    photoTint: 0xd8dce8,
    photoAlpha: .72,
    slotFill: 0x0c111e,
    slotStroke: 0xdfb36c,
    slotCore: 0x38f2e6,
    trackStroke: 0x625036,
    riftCyan: 0x38f2e6,
    riftRail: 0xdfb36c,
    riftViolet: 0x8b6eff,
    riftAlert: 0xff5d78,
    moteCyan: 0x38f2e6,
    moteIce: 0xdfb36c,
    costOuter: 0x091628,
    costOuterStroke: 0x56c2ff,
    costMid: 0x167db6,
    costMidDiscount: 0x148c74,
    costInner: 0x0a3468,
    costRim: 0x8efaff,
    costFacetLight: 0xdcfcff,
    costFacetDark: 0x051a40,
    atkBg: 0x182538,
    atkBorder: 0xdfb36c,
    atkText: 0xffe9ba,
    hpBg: 0x4d152b,
    hpBorder: 0xff6b8b,
    hpText: 0xffb8c8,
    controlsBg: 0x0e1422,
    controlsBorder: 0x7c6440,
    controlsBtnReady: 0x4a361a,
    controlsBtnRim: 0xdfb36c,
    controlsText: 0xfff8ea,
    pileDrawRim: 0xdfb36c,
    heroFrameOuter: 0xdfb36c,
    heroFrameInner: 0x38f2e6,
    heroNameColor: 0xf5dfb2,
    gadgetFrame: 0x111724,
    gadgetBorder: 0x7c6440,
    gadgetInner: 0x473a27,
    gadgetRivet: 0xdfb36c,
    gadgetRim: 0xdfb36c,
    rarity: BRONZE_RARITY,
  },
};

export function getVisualTokens(): VisualThemeTokens {
  return VISUAL_TOKENS;
}
