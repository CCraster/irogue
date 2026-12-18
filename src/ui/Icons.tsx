import { useId, type SVGProps } from 'react';
type IconProps = SVGProps<SVGSVGElement> & { size?: number };
export function StageProgressIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M3 20.5V16h5.5v-4.5H14V7h7v13.5Z"/>
    <path d="m17.5 1.7 1.8 1.9-1.8 1.9-1.8-1.9Z" fill="currentColor" stroke="none"/>
  </svg>;
}

/** 双剑的后刃在交点两侧断开，保持 2D 线框通透且避免交叉内部穿线。 */
function KnightBlade({ rear = false, wide = false }: { rear?: boolean; wide?: boolean }) {
  return <g transform={wide ? 'scale(1.16 1)' : undefined}>
    <path d={rear ? 'M-2-3.4v-5.8L0-13.2l2 4v5.8M-2 3.4v2.8h4V3.4' : 'M0-13.2l2 4V6.2h-4V-9.2Z'}
      fill="none" strokeWidth="1.65"/>
    <path d="M-4.6 5.6Q0 7.6 4.6 5.6" fill="none" strokeWidth="1.75"/>
    <path d="M0 6.5v4.3" fill="none" strokeWidth="1.75"/>
    <path d="M0 10.6l1.75 1.85L0 14.3l-1.75-1.85Z" fill="currentColor" stroke="none"/>
  </g>;
}

export function NewRunIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <g transform="translate(11.8 12.1) rotate(45)"><KnightBlade wide/></g>
    <path d="M8.8 1.6l.9 2.2 2.2.9-2.2.9-.9 2.2-.9-2.2-2.2-.9 2.2-.9ZM19.8 10.2l.75 1.9 1.9.75-1.9.75-.75 1.9-.75-1.9-1.9-.75 1.9-.75Z"
      fill="currentColor" stroke="none"/>
  </svg>;
}
export function CodexIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M12 5 3 3v16l9 2 9-2V3Zm0 0v16M6 8l3 1m6 0 3-1"/></svg>; }
export function SettingsIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M10.4 2h3.2l.5 2.5 1.8.8 2.2-1.5 2.2 2.2-1.5 2.2.8 1.8 2.4.4v3.2l-2.4.4-.8 1.8 1.5 2.2-2.2 2.2-2.2-1.5-1.8.8-.5 2.5h-3.2l-.5-2.5-1.8-.8-2.2 1.5L3.7 18l1.5-2.2-.8-1.8-2.4-.4v-3.2l2.4-.4.8-1.8L3.7 6l2.2-2.2 2.2 1.5 1.8-.8Z"/>
    <circle cx="12" cy="12" r="3.4"/>
  </svg>;
}
export function VolumeOnIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M3 9h4l5-5v16l-5-5H3Zm13-2q6 5 0 10m-1-7q2 2 0 4"/></svg>; }
export function VolumeOffIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M3 9h4l5-5v16l-5-5H3Zm13 0 6 6m0-6-6 6"/></svg>; }
export function MicrophoneIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v4m-4 0h8"/></svg>; }
export function MusicIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M9 18V5l12-2v12M9 8l12-2M9 18a3 3 0 1 1-3-3q3 0 3 3Zm12-3a3 3 0 1 1-3-3q3 0 3 3Z"/></svg>; }
export function FullscreenEnterIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/></svg>; }
export function FullscreenExitIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M3 9h6V3m6 0v6h6M9 21v-6H3m12 6v-6h6"/></svg>; }
export function DeckIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M5 18.5H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>
    <rect x="7" y="6" width="14" height="16" rx="2.4"/>
    <path d="m14 9.5 3.3 4.5-3.3 4.5-3.3-4.5Z" fill="currentColor" stroke="none"/>
  </svg>;
}
export function GalleryCardsIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <rect x="3" y="2.5" width="18" height="19" rx="2.7"/>
    <path d="M7.5 3v18M2 8h3m-3 8h3"/>
    <path d="M14.3 6.3Q15 11 19 12q-4 1-4.7 5.7Q13.5 13 9.5 12q4-1 4.8-5.7Z" fill="currentColor" strokeWidth=".8"/>
  </svg>;
}
export function RelicIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <rect x="4.5" y="4.5" width="15" height="15" rx="2.3"/>
    <path d="M8 2v2m8-2v2M8 20v2m8-2v2M2 8h2m-2 8h2m16-8h2m-2 8h2M12 8l4 4-4 4-4-4Z"/>
  </svg>;
}
export function PuzzleTargetIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <circle cx="12" cy="12" r="8.2"/>
    <path d="M12 1.5V5m0 14v3.5M1.5 12H5m14 0h3.5"/>
    <path d="m13.5 6.8-5.3 6H12l-1.5 4.4 5.3-6H12Z" fill="currentColor" strokeWidth="1.1"/>
  </svg>;
}
export function AdvisorAstrolabeIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size * 40 / 36} viewBox="0 0 36 40" aria-hidden="true" {...props}>
    <path d="M18 1 35 10.5v19L18 39 1 29.5v-19Z" stroke="currentColor" fill="var(--card)" strokeWidth="1.3"/>
    <path d="M3 14v-2L18 3.5 33 12v2L18 7Z" fill="currentColor" opacity=".42"/>
    <path d="M3 25v3l15 8.5L33 28v-3l-15 8Z" fill="currentColor" opacity=".26"/>
    <circle cx="18" cy="20" r="11" fill="none" stroke="currentColor" strokeWidth="2.1" strokeDasharray="1.4 2.92" opacity=".82"/>
    <path d="M18 6 21 17 31 20 21 23 18 34 15 23 5 20 15 17Z" fill="currentColor"/>
    <path d="m18 14 4 6-4 6-4-6Z" fill="var(--space)"/>
    <path className="advisor-core" d="m18 16.5 2.4 3.5-2.4 3.5-2.4-3.5Z" fill="currentColor"/>
  </svg>;
}
export function ShieldIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="m12 2 9 4-1 9-8 7-8-7-1-9Zm0 4v11"/></svg>; }
export function SwordIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="m5 19 13-15 3-1-1 4L7 20m-4-6 7 7m-7 0 3-3"/></svg>; }
export function HeartIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M12 21 3 12C-2 4 7 0 12 7c5-7 14-3 9 5Z"/></svg>; }
export function SparkIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="m12 1 3 8 8 3-8 3-3 8-3-8-8-3 8-3Z"/></svg>; }
export function StarIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="m12 2 3 6 7 2-5 5 1 7-6-3-6 3 1-7-5-5 7-2Z"/></svg>; }
export function CheckIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="m4 12 5 5L21 5"/></svg>; }
export function BookIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M4 3h16v18H4Zm4 4h8m-8 5h8m-8 5h4"/></svg>; }
export function CampFireIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M12 2c3 6 9 8 7 14s-13 7-14-1c-1-5 5-6 7-13Zm0 9q-7 8 0 9 7-1 0-9M3 23l18-3m-18 0 18 3"/></svg>; }
export function EliteSkullIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M12 2.2 17.8 3.8 20.8 8.2l-.7 5.8-3 2.1-.6 4.2-4.5 1.4-4.5-1.4-.6-4.2-3-2.1-.7-5.8 3-4.4Z"/>
    <path d="m6.2 9.2 4.3 1.9-1.1 2-2.6-.4Zm11.6 0-4.3 1.9 1.1 2 2.6-.4ZM12 13.3l1.5 2.7h-3Z"
      fill="currentColor" stroke="none"/>
    <path d="M9.8 18.6v2.1m4.4-2.1v2.1" strokeWidth="1.5"/>
  </svg>;
}
export function BossCrownIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="m2.8 8.6 4.7 3L12 5.4l4.5 6.2 4.7-3-2.2 9H5Z"/>
    <path d="M12 1.1l1.5 1.7-1.5 1.7-1.5-1.7ZM2.5 4.6l1.4 1.5-1.4 1.5-1.4-1.5Zm19 0 1.4 1.5-1.4 1.5-1.4-1.5ZM12 10.6l1.6 2.1-1.6 2.1-1.6-2.1Z"
      fill="currentColor" stroke="none"/>
    <path d="M5.2 21h13.6"/>
  </svg>;
}
export function EventOrbIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM2 12q10-18 20 0Q12 30 2 12Zm10-9v18"/></svg>; }
export function BattleSwordsIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <g transform="translate(12 11.6) rotate(-45)"><KnightBlade rear/></g>
    <g transform="translate(12 11.6) rotate(45)"><KnightBlade/></g>
  </svg>;
}
export function HistoryIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M3 7a10 10 0 1 1-1 9M3 2v6h6m3-2v7l4 2"/></svg>; }
export function CloseIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="m5 5 14 14m0-14L5 19"/></svg>; }
export function InfoIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 5v1m0 3v6"/></svg>; }
export function VibrateIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M8 4h8v16H8ZM4 6l-2 3 2 3-2 3 2 3m16-12 2 3-2 3 2 3-2 3"/></svg>; }
export function FastForwardIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="m2 5 9 7-9 7Zm11 0 9 7-9 7Z"/></svg>; }
export function UpgradeAnvilIcon({ size = 22, className, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}><path d="M2 11h20l-4 5h-4v4h4v2H6v-2h4v-4H6Zm10-3V1m-4 4 4-4 4 4"/></svg>; }/** 透明矢量盾徽，以分层描边表现盾甲与卡芯，无位图底色。 */
export function BrandEmblem({ size = 60, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" {...props}>
    <path d="M32 2 57 16v29L32 62 7 45V16Z" fill="#101c24" stroke="#cba05b" strokeWidth="2"/>
    <path d="M32 7 52 19v23L32 56 12 42V19Z" stroke="#735637" strokeWidth="2"/>
    <path d="m15 20 17-10 17 10M15 43l17 11 17-11" stroke="#ffe1a0" strokeOpacity=".65"/>
    <path d="M24 18h19v26H24z" fill="#163a40" stroke="#68d5ce" transform="rotate(12 32 32)"/>
    <path d="M21 19h20v27H21z" fill="#0c252d" stroke="#98f7e7" strokeWidth="1.5"/>
    <path d="m33 23-7 11h6l-2 9 8-13h-6Z" fill="#9affea"/>
    <path d="M18 26h-3m3 6h-3m3 6h-3m29-12h4m-4 6h4m-4 6h4" stroke="#b9945d"/>
    {[ [10,17],[54,17],[10,44],[54,44] ].map(([x,y]) => <circle key={`${x}:${y}`} cx={x} cy={y} r="1.4" fill="#e5c58a"/>)}
  </svg>;
}

export function ScreenShakeIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M6 5h12v12H6Zm3 15h6m-3-3v3M2 6l-1 3 2 3-1 3m20-9 1 3-2 3 1 3"/></svg>;
}
export function LockIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4m-4 5v2"/></svg>;
}
export function RecycleIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M8 5h11l-3-3m3 3-3 3M19 11v8l3-3m-3 3-3-3M13 19H5l3 3m-3-3 3-3M5 13V5L2 8m3-3 3 3"/></svg>;
}

export function HomeIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="m3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9"/></svg>; }

export function RefreshIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M20 11a8 8 0 0 0-14.2-4.8L4 8m0-4v4h4M4 13a8 8 0 0 0 14.2 4.8L20 16m0 4v-4h-4"/></svg>; }

export function StatChangeIcon({ size = 12, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label="至" {...props}>
    <path d="M1 8h13m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
  </svg>;
}

export function ChevronRightIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="m9 5 7 7-7 7"/></svg>; }

export function ChevronLeftIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="m15 5-7 7 7 7"/></svg>; }

export function SparkleIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z"/></svg>; }

export function DiamondIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="m12 2 9 10-9 10-9-10Z"/></svg>; }

export function MenuIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M4 6h16M4 12h16M4 18h16"/></svg>; }

export function BugIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M8 8h8v8a4 4 0 0 1-8 0Zm2-3h4v3M4 10h4m8 0h4M3 15h5m8 0h5M5 21l4-3m6 0 4 3M12 8v12"/></svg>; }

export function ArmorIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="m12 2 9 4-2 10-7 6-7-6L3 6Zm-5 7 5 7 5-7"/></svg>; }

export function QuizIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M6 3h12v18H6Zm4 6a2 2 0 1 1 3 2v2m-1 3h.01"/></svg>; }

export function ChartIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M4 3v18h17M8 17v-5m5 5V6m5 11v-8"/></svg>; }

export function TrophyIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M7 3h10v7a5 5 0 0 1-10 0Zm0 2H3v4q0 4 5 4m9-8h4v4q0 4-5 4m-4 2v5m-4 1h8"/></svg>; }

export function ShareIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M12 3v12m-4-8 4-4 4 4M5 12v7h14v-7"/></svg>; }

export function AddHomeIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8m-4-4h8"/></svg>; }

export function MoreDotsIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><circle cx="6" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>; }

export function CompassIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 5.2-4.8 1.8 2.2-5.2Z"/></svg>; }
export function CopyIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>; }
export function DownloadIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M12 3v12m-4-4 4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>; }
export function UploadIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M12 15V3m-4 4 4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>; }
export function UndoIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>; }
export function BoltIcon({ size = 22, ...props }: IconProps) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d="M13 2 4 14h7l-1 8 9-12h-7Z"/></svg>; }

/** 换牌重抽小徽标（14px 底部状态胶囊用）。 */
export function CardSwapIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><rect x="3" y="3" width="11" height="14" rx="2" strokeDasharray="2.6 2.2" opacity=".55"/><rect x="10" y="7" width="11" height="14" rx="2" fill="currentColor" fillOpacity=".14"/><path d="m15.5 11.4 2.2 2.6-2.2 2.6-2.2-2.6Z" fill="currentColor" stroke="none"/></svg>;
}

export function MarketIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M3 9 5 4h14l2 5M4 9v10a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19V9"/>
    <path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/>
    <path d="M9.5 20.5V15h5v5.5"/>
  </svg>;
}
export function LabIcon({ size = 22, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M9 3h6M10 3v5.4L4.7 17.7A2 2 0 0 0 6.4 20.5h11.2a2 2 0 0 0 1.7-2.8L14 8.4V3"/>
    <path d="M7.4 14.5h9.2"/>
    <circle cx="10.5" cy="17.2" r=".9" fill="currentColor" stroke="none"/>
    <circle cx="14.2" cy="16.4" r="1.1" fill="currentColor" stroke="none"/>
  </svg>;
}
export function BudgetIcon({ size = 20, ...props }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M12 2.5 20 7v10l-8 4.5L4 17V7Z"/>
    <path d="M12 7v10m-3.2-7.5c0-1.1 1.4-2 3.2-2s3.2.9 3.2 2-1.4 2-3.2 2-3.2.9-3.2 2 1.4 2 3.2 2 3.2-.9 3.2-2"/>
  </svg>;
}

/** 六大构筑分支统一矢量流派标识（分叉节点 / 循环箭头 / 破裂盾牌 / 装甲炮口 / 六角冰晶 / 连续指令轨迹）。 */
export function BranchCrestIcon({ branch, size = 12, ...props }: IconProps & { branch: '铺场扩容' | '回收联动' | '破盾反击' | '叠甲重炮' | '冰冻碎甲' | '脚本连招' }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    {branch === '铺场扩容' && <>
      <circle cx="12" cy="5.5" r="2.2"/><circle cx="6" cy="18.5" r="2.2"/><circle cx="18" cy="18.5" r="2.2"/>
      <path d="M12 7.7V12m0 0-4.8 4.6M12 12l4.8 4.6"/>
    </>}
    {branch === '回收联动' && <>
      <path d="M4.5 11.5A7.5 7.5 0 0 1 17.8 6.8"/><path d="M15 4.2l3.4 2.4-2.5 3.1"/>
      <path d="M19.5 12.5A7.5 7.5 0 0 1 6.2 17.2"/><path d="M9 19.8l-3.4-2.4 2.5-3.1"/>
    </>}
    {branch === '破盾反击' && <>
      <path d="M12 3 5 6v5.5c0 4.6 3 8 7 9.5 4-1.5 7-4.9 7-9.5V6Z"/>
      <path d="M12.8 6.5 10 12h4l-2.8 5.5"/>
    </>}
    {branch === '叠甲重炮' && <>
      <path d="M4 16h12l4-4-4-4H4v8Z"/><path d="M8 12h6"/><path d="M17.5 5.5 21 9M17.5 18.5 21 15"/>
    </>}
    {branch === '冰冻碎甲' && <>
      <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/>
      <polygon points="12,7 16.3,9.5 16.3,14.5 12,17 7.7,14.5 7.7,9.5"/>
    </>}
    {branch === '脚本连招' && <>
      <path d="M4 7.5 8.5 12 4 16.5"/><path d="M10.5 7.5 15 12l-4.5 4.5"/><path d="M16.5 16.5H21"/>
    </>}
  </svg>;
}

/** 起手换牌卡背主图（BC-1 · 双卡跃出）：暗态虚线旧卡退场，电青金框新卡带棱镜问号悬浮跃出。 */
export function MulliganSwapArt(props: SVGProps<SVGSVGElement>) {
  const uid = useId().replace(/:/g, '');
  const cardGrad = `ms-card-${uid}`;
  const haloGrad = `ms-halo-${uid}`;
  return (
    <svg viewBox="0 0 92 88" fill="none" aria-hidden="true" {...props}>
      <defs>
        <linearGradient id={cardGrad} x1="38" y1="8" x2="76" y2="68" gradientUnits="userSpaceOnUse">
          <stop stopColor="#194468"/><stop offset=".6" stopColor="#0f2544"/><stop offset="1" stopColor="#0a1428"/>
        </linearGradient>
        <radialGradient id={haloGrad} cx="56" cy="38" r="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#38f2e6" stopOpacity=".35"/><stop offset="1" stopColor="#38f2e6" stopOpacity="0"/>
        </radialGradient>
      </defs>
      <circle cx="56" cy="38" r="32" fill={`url(#${haloGrad})`}/>
      <g transform="translate(9 24) rotate(-13 18 26)">
        <rect x="0" y="0" width="36" height="50" rx="5.5" fill="#0b1322" fillOpacity=".72" stroke="#859bb8" strokeOpacity=".75" strokeWidth="1.4" strokeDasharray="3.2 2.4"/>
        <line x1="9" y1="18" x2="27" y2="18" stroke="#859bb8" strokeOpacity=".45" strokeWidth="1.5" strokeLinecap="round"/>
        <line x1="9" y1="26" x2="22" y2="26" stroke="#859bb8" strokeOpacity=".32" strokeWidth="1.5" strokeLinecap="round"/>
      </g>
      <g className="mulligan-new-card">
        <g transform="translate(36 9) rotate(10 21 29)">
          <rect x="0" y="0" width="42" height="58" rx="6" fill={`url(#${cardGrad})`} stroke="#4ff5ea" strokeWidth="1.9"/>
          <rect x="4" y="4" width="34" height="50" rx="3.5" stroke="#f0cf8e" strokeOpacity=".62" strokeWidth="1"/>
          <path className="mulligan-q-mark" d="M15.5 22C15.5 18.6 18 16.5 21.2 16.5C24.4 16.5 26.8 18.5 26.8 21.4C26.8 24.1 24.8 25.4 22.8 26.8C21.6 27.6 21 28.6 21 30.8" stroke="#66fff6" strokeWidth="2.7" strokeLinecap="round"/>
          <path d="M21 35.8L23.5 38.4L21 41L18.5 38.4Z" fill="#f0cf8e"/>
        </g>
      </g>
      <path d="M35 12L36.5 15.8L40.3 17.3L36.5 18.8L35 22.6L33.5 18.8L29.7 17.3L33.5 15.8Z" fill="#f0cf8e"/>
    </svg>
  );
}
