import { useId, type CSSProperties, type ReactNode } from 'react';

/* Every glyph in Lumen is drawn here as SVG paths. No icon font, no emoji. */

export type IconName =
  | 'home'
  | 'search'
  | 'library'
  | 'heart'
  | 'play'
  | 'pause'
  | 'next'
  | 'prev'
  | 'shuffle'
  | 'repeat'
  | 'repeatOne'
  | 'queue'
  | 'chevronDown'
  | 'chevronUp'
  | 'chevronRight'
  | 'plus'
  | 'more'
  | 'settings'
  | 'pin'
  | 'check'
  | 'close'
  | 'clock'
  | 'moon'
  | 'volume'
  | 'volumeX'
  | 'globe'
  | 'palette'
  | 'sparkles'
  | 'recap'
  | 'disc'
  | 'trash'
  | 'edit'
  | 'grip'
  | 'arrowUp'
  | 'arrowDown'
  | 'external'
  | 'user'
  | 'logout'
  | 'note'
  | 'info'
  | 'refresh'
  | 'motion'
  | 'download'
  | 'music';

const GLYPHS: Record<IconName, ReactNode> = {
  home: <path d="M3.6 10.9 12 3.9l8.4 7v7.9a1.7 1.7 0 0 1-1.7 1.7h-3.9v-6a1 1 0 0 0-1-1h-3.6a1 1 0 0 0-1 1v6H5.3a1.7 1.7 0 0 1-1.7-1.7z" />,
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.6" />
      <path d="m15.7 15.7 4.8 4.8" />
    </>
  ),
  library: (
    <>
      <rect x="4" y="5" width="3.4" height="14" rx="1.1" />
      <rect x="9.6" y="3.6" width="3.4" height="15.4" rx="1.1" />
      <path d="m15.7 6.4 2.9-.8a1 1 0 0 1 1.2.7l2.2 11.3a1 1 0 0 1-.7 1.2l-2 .5a1 1 0 0 1-1.2-.7L15.7 6.4Z" />
    </>
  ),
  heart: <path d="M12 20.1c-1.2-.8-7.6-4.9-7.6-10.1a4.4 4.4 0 0 1 7.6-2.8 4.4 4.4 0 0 1 7.6 2.8c0 5.2-6.4 9.3-7.6 10.1Z" />,
  play: <path d="M8.2 5.1v13.8a.8.8 0 0 0 1.2.7l11-6.9a.8.8 0 0 0 0-1.4l-11-6.9a.8.8 0 0 0-1.2.7Z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="6.4" y="4.8" width="3.9" height="14.4" rx="1.2" fill="currentColor" stroke="none" />
      <rect x="13.7" y="4.8" width="3.9" height="14.4" rx="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  next: (
    <>
      <path d="M5.6 5.7v12.6a.7.7 0 0 0 1.1.6l9.2-6.3a.7.7 0 0 0 0-1.2L6.7 5.1a.7.7 0 0 0-1.1.6Z" fill="currentColor" stroke="none" />
      <path d="M18.4 5.4v13.2" strokeWidth="2.1" />
    </>
  ),
  prev: (
    <>
      <path d="M18.4 5.7v12.6a.7.7 0 0 1-1.1.6l-9.2-6.3a.7.7 0 0 1 0-1.2l9.2-6.3a.7.7 0 0 1 1.1.6Z" fill="currentColor" stroke="none" />
      <path d="M5.6 5.4v13.2" strokeWidth="2.1" />
    </>
  ),
  shuffle: (
    <>
      <path d="M3.5 7h3c2.1 0 3.5.9 4.7 2.7l1.7 2.6c1.2 1.8 2.6 2.7 4.7 2.7h2.6" />
      <path d="m17.3 12.1 3 2.9-3 2.9" />
      <path d="M3.5 17h3c1.4 0 2.5-.4 3.4-1.2" />
      <path d="M14.2 8.2c.8-.8 1.9-1.2 3.1-1.2h2.6" />
      <path d="m17.3 4.1 3 2.9-3 2.9" />
    </>
  ),
  repeat: (
    <>
      <path d="M4.2 12.2V9.6a2.6 2.6 0 0 1 2.6-2.6h12.7" />
      <path d="m16.4 3.9 3.1 3.1-3.1 3.1" />
      <path d="M19.8 11.8v2.6a2.6 2.6 0 0 1-2.6 2.6H4.5" />
      <path d="m7.6 20.1-3.1-3.1 3.1-3.1" />
    </>
  ),
  repeatOne: (
    <>
      <path d="M4.2 12.2V9.6a2.6 2.6 0 0 1 2.6-2.6h12.7" />
      <path d="m16.4 3.9 3.1 3.1-3.1 3.1" />
      <path d="M19.8 11.8v2.6a2.6 2.6 0 0 1-2.6 2.6H4.5" />
      <path d="m7.6 20.1-3.1-3.1 3.1-3.1" />
      <path d="M11.4 10.5 13 9.4v5.2" strokeWidth="2" />
    </>
  ),
  queue: (
    <>
      <path d="M4 6.5h11M4 11h11M4 15.5h7" />
      <path d="M15.8 13.6v5.6l4.4-2.8z" fill="currentColor" />
    </>
  ),
  chevronDown: <path d="m5.5 9.2 6.5 6.4 6.5-6.4" />,
  chevronUp: <path d="m5.5 14.8 6.5-6.4 6.5 6.4" />,
  chevronRight: <path d="m9.3 5.6 6.4 6.4-6.4 6.4" />,
  plus: <path d="M12 5v14M5 12h14" />,
  more: (
    <>
      <circle cx="5.4" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="18.6" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7.2h8.4M17.6 7.2H20M4 16.8h2.4M11.6 16.8H20" />
      <circle cx="15" cy="7.2" r="2.4" />
      <circle cx="9" cy="16.8" r="2.4" />
    </>
  ),
  pin: <path d="M12 4.2v10.4M7.8 10.6 12 14.8l4.2-4.2M5 19.6h14" />,
  download: <path d="M12 4.2v10.4M7.8 10.6 12 14.8l4.2-4.2M5 19.6h14" />,
  check: <path d="m5 12.7 4.5 4.5L19 7.3" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.3" />
      <path d="M12 7.4V12l3.1 2" />
    </>
  ),
  moon: <path d="M19.6 14.4A8.1 8.1 0 0 1 9.6 4.4a8.3 8.3 0 1 0 10 10Z" />,
  volume: (
    <>
      <path d="M4 9.4v5.2h3.3l4.6 3.9V5.5L7.3 9.4z" />
      <path d="M15.3 9.1a4.1 4.1 0 0 1 0 5.8M17.8 6.6a7.6 7.6 0 0 1 0 10.8" />
    </>
  ),
  volumeX: (
    <>
      <path d="M4 9.4v5.2h3.3l4.6 3.9V5.5L7.3 9.4z" />
      <path d="m15.8 9.4 4.7 5.2M20.5 9.4l-4.7 5.2" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.3" />
      <path d="M3.7 12h16.6M12 3.7c2.6 2.3 4 5 4 8.3s-1.4 6-4 8.3c-2.6-2.3-4-5-4-8.3s1.4-6 4-8.3Z" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3.6a8.4 8.4 0 1 0 0 16.8c1.3 0 1.9-.9 1.9-1.8 0-1.4-1.2-2-1.2-3.1 0-1 .8-1.8 1.9-1.8h1.8a4.2 4.2 0 0 0 4.2-4.2c0-3.3-3.9-5.9-8.6-5.9Z" />
      <circle cx="7.7" cy="10.6" r="1" fill="currentColor" stroke="none" />
      <circle cx="10.3" cy="7.4" r="1" fill="currentColor" stroke="none" />
      <circle cx="14.3" cy="7.4" r="1" fill="currentColor" stroke="none" />
      <circle cx="16.7" cy="10.4" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  sparkles: (
    <>
      <path d="M10.6 3.8c.6 4 1.8 5.1 5.7 5.7-3.9.6-5.1 1.7-5.7 5.7-.6-4-1.8-5.1-5.7-5.7 3.9-.6 5.1-1.7 5.7-5.7Z" />
      <path d="M18 14.2c.3 1.9.9 2.5 2.8 2.8-1.9.3-2.5.9-2.8 2.8-.3-1.9-.9-2.5-2.8-2.8 1.9-.3 2.5-.9 2.8-2.8Z" />
    </>
  ),
  recap: (
    <>
      <rect x="4" y="6.2" width="16" height="13.6" rx="2.4" />
      <path d="M4 10.6h16M8.2 4v4.2M15.8 4v4.2" />
      <path d="M8.6 16.6v-2.4M12 16.6v-3.8M15.4 16.6v-1.4" strokeWidth="2.1" />
    </>
  ),
  disc: (
    <>
      <circle cx="12" cy="12" r="8.3" />
      <circle cx="12" cy="12" r="2.3" />
      <path d="M12 6.4a5.6 5.6 0 0 1 5.6 5.6" />
    </>
  ),
  trash: (
    <>
      <path d="M4.6 7h14.8M9.5 7V4.8h5V7M6.6 7l.8 12.2h9.2L17.4 7M10 10.6v5.4M14 10.6v5.4" />
    </>
  ),
  edit: (
    <>
      <path d="m4.2 19.8.9-4L16.9 4a2 2 0 0 1 2.8 0l.3.3a2 2 0 0 1 0 2.8L8.2 18.9z" />
      <path d="m14.6 6.3 3.2 3.2" />
    </>
  ),
  grip: (
    <>
      <circle cx="9" cy="7" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="15" cy="7" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="9" cy="17" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="15" cy="17" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  arrowUp: <path d="M12 19V5.4M6.6 10.8 12 5.4l5.4 5.4" />,
  arrowDown: <path d="M12 5v13.6M6.6 13.2 12 18.6l5.4-5.4" />,
  external: (
    <>
      <path d="M13.6 5H19v5.4M19 5l-8 8" />
      <path d="M16.8 13.6V18a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7.2a1 1 0 0 1 1-1h4.4" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.2" r="3.7" />
      <path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" />
    </>
  ),
  logout: <path d="M10 4.6H6.6A1.6 1.6 0 0 0 5 6.2v11.6a1.6 1.6 0 0 0 1.6 1.6H10M14.6 8l4 4-4 4M18.6 12H9.4" />,
  note: (
    <>
      <path d="M9.2 18V6.4l9.6-2.2v11.4" />
      <circle cx="6.8" cy="18" r="2.4" />
      <circle cx="16.4" cy="15.6" r="2.4" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.3" />
      <path d="M12 11v5.2" strokeWidth="2.1" />
      <circle cx="12" cy="7.8" r="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  refresh: (
    <>
      <path d="M19.2 12a7.2 7.2 0 0 1-12.5 4.9" />
      <path d="M4.8 12a7.2 7.2 0 0 1 12.5-4.9" />
      <path d="M17.6 3.4v4h-4M6.4 20.6v-4h4" />
    </>
  ),
  motion: (
    <>
      <path d="M3.6 8.2h9.2a2.9 2.9 0 1 0-2.8-3.6" />
      <path d="M3.6 12.6h14.2a2.9 2.9 0 1 1-2.8 3.6" />
      <path d="M3.6 17h6.2" />
    </>
  ),
  music: (
    <>
      <path d="M9.2 17.6V6.6l9.4-2.2v11" />
      <circle cx="6.8" cy="17.6" r="2.4" />
      <circle cx="16.2" cy="15.4" r="2.4" />
    </>
  ),
};

export function Icon({
  name,
  size = 24,
  filled = false,
  className,
  style,
  strokeWidth = 1.8,
}: {
  name: IconName;
  size?: number;
  filled?: boolean;
  className?: string;
  style?: CSSProperties;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      {GLYPHS[name]}
    </svg>
  );
}

/** The Lumen Prism mark: a tilted iridescent glass capsule with a dark lens
    aperture and a lit core. Matches the PWA icon and splash, drawn in SVG. */
export function Logo({ size = 30 }: { size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const prismId = `llp${uid}`;
  const coreId = `llc${uid}`;
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true" focusable="false" className="logo logo-prism">
      <defs>
        <linearGradient id={prismId} gradientUnits="userSpaceOnUse" x1="10" y1="4" x2="31" y2="36">
          <stop offset="0%" stopColor="#ffe6b0" />
          <stop offset="22%" stopColor="#ff6b3d" />
          <stop offset="48%" stopColor="#ff4f8f" />
          <stop offset="72%" stopColor="#8a6bff" />
          <stop offset="100%" stopColor="#68c8ff" />
        </linearGradient>
        <radialGradient id={coreId} cx="36%" cy="30%" r="76%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="42%" stopColor="#ffd166" />
          <stop offset="100%" stopColor="#ff6b3d" />
        </radialGradient>
      </defs>
      <ellipse cx="20" cy="20.5" rx="18.2" ry="7.4" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1" transform="rotate(-38 20 20.5)" />
      <g transform="rotate(-38 20 20)">
        <rect x="13.2" y="4.4" width="13.6" height="31.2" rx="6.8" fill={`url(#${prismId})`} stroke="rgba(255,255,255,.6)" strokeWidth="0.9" />
        <rect x="15.8" y="7.8" width="2.6" height="8.4" rx="1.3" fill="#fff" fillOpacity="0.55" />
      </g>
      <circle cx="20" cy="20" r="6.9" fill="#0a0c15" stroke="#fff" strokeOpacity="0.82" strokeWidth="1.25" />
      <path d="M16.6 17.7A4.7 4.7 0 0 1 21 15.5" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1" strokeLinecap="round" />
      <circle cx="20" cy="20" r="2.7" fill={`url(#${coreId})`} />
    </svg>
  );
}
