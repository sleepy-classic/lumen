/* Drawn icons for the lyrics area. No emoji, no icon font. */
export type LyricsGlyphName =
  | 'expand'
  | 'collapse'
  | 'close'
  | 'mic'
  | 'translate'
  | 'play'
  | 'pause'
  | 'retry'
  | 'note'
  | 'off';

interface GlyphProps {
  name: LyricsGlyphName;
  size?: number;
}

export function Glyph({ name, size = 22 }: GlyphProps) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false as const,
  };
  switch (name) {
    case 'expand':
      return (
        <svg {...common}>
          <path d="M9.2 4.4H4.4v4.8M14.8 4.4h4.8v4.8M9.2 19.6H4.4v-4.8M14.8 19.6h4.8v-4.8" />
        </svg>
      );
    case 'collapse':
      return (
        <svg {...common}>
          <path d="M4.4 9.2h4.8V4.4M19.6 9.2h-4.8V4.4M4.4 14.8h4.8v4.8M19.6 14.8h-4.8v4.8" />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      );
    case 'mic':
      return (
        <svg {...common}>
          <rect x="9" y="3.4" width="6" height="10.4" rx="3" />
          <path d="M5.8 11.2a6.2 6.2 0 0 0 12.4 0M12 17.4v3.2M8.8 20.6h6.4" />
        </svg>
      );
    case 'translate':
      return (
        <svg {...common}>
          <path d="M4 6.2h8.4M8.2 4v2.2M6 6.2c.4 3.2 2.4 6 5.4 7.6M10.6 6.2c-.5 3.4-2.6 6.6-6.2 8.6" />
          <path d="m12.6 19.6 3.7-8.8 3.7 8.8M13.9 16.8h4.8" />
        </svg>
      );
    case 'play':
      return (
        <svg {...common}>
          <path d="M8.2 5.2v13.6a.7.7 0 0 0 1.1.6l10.6-6.8a.7.7 0 0 0 0-1.2L9.3 4.6a.7.7 0 0 0-1.1.6Z" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'pause':
      return (
        <svg {...common}>
          <rect x="6.6" y="4.8" width="3.8" height="14.4" rx="1.1" fill="currentColor" stroke="none" />
          <rect x="13.6" y="4.8" width="3.8" height="14.4" rx="1.1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'retry':
      return (
        <svg {...common}>
          <path d="M19.4 12a7.4 7.4 0 1 1-2.2-5.3M19.6 4.4v4.4h-4.4" />
        </svg>
      );
    case 'note':
      return (
        <svg {...common}>
          <path d="M9.4 17.6V5.8l8.6-1.6v11.6" />
          <circle cx="6.8" cy="17.8" r="2.6" />
          <circle cx="15.4" cy="16" r="2.6" />
        </svg>
      );
    case 'off':
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M6.6 6.6l10.8 10.8" />
        </svg>
      );
  }
}
