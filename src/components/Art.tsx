import { useState, type CSSProperties } from 'react';

export type ArtVariant = 'orb' | 'rings' | 'waves' | 'sun' | 'prism' | 'grid';

interface ArtProps {
  seed: string;
  palette?: [string, string, string];
  size?: number | string;
  variant?: ArtVariant;
  cover?: string;
  eager?: boolean;
  radius?: number;
  className?: string;
  label?: string;
}

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function autoPalette(seed: string): [string, string, string] {
  const h = hashSeed(seed);
  const h1 = h % 360;
  const h2 = (h1 + 42 + (h % 46)) % 360;
  const h3 = (h1 + 296 + (h % 24)) % 360;
  return [`hsl(${h1} 76% 56%)`, `hsl(${h2} 80% 46%)`, `hsl(${h3} 72% 62%)`];
}

/* Generative album art: an SVG drawing on a gradient field. Used everywhere,
   also as the base layer under real Archive cover art so nothing looks broken
   while an image loads or if it is missing. */
export function Art({ seed, palette, size, variant = 'orb', cover, eager, radius, className, label }: ArtProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [a1, a2, a3] = palette || autoPalette(seed);
  const h = hashSeed(seed);
  const rot = (h % 60) - 30;
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius: radius,
    ['--a1' as string]: a1,
    ['--a2' as string]: a2,
    ['--a3' as string]: a3,
  };
  const showImg = Boolean(cover) && !imgFailed;
  return (
    <span className={`art art-${variant} ${className || ''}`} style={style} aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}>
      <span className="art-field" />
      <svg className="art-drawing" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        {variant === 'orb' && (
          <>
            <circle cx="50" cy="50" r="30" fill="none" stroke="rgba(255,255,255,.65)" strokeWidth="0.8" />
            <ellipse cx="50" cy="50" rx="40" ry="13" fill="none" stroke="rgba(255,255,255,.5)" strokeWidth="0.8" transform={`rotate(${rot} 50 50)`} />
            <circle cx="50" cy="50" r="18" fill="rgba(255,255,255,.28)" />
            <circle cx="43" cy="42" r="5" fill="rgba(255,255,255,.7)" />
          </>
        )}
        {variant === 'rings' && (
          <>
            <circle cx="50" cy="50" r="14" fill="none" stroke="rgba(255,255,255,.7)" strokeWidth="1.4" />
            <circle cx="50" cy="50" r="25" fill="none" stroke="rgba(255,255,255,.45)" strokeWidth="1" />
            <circle cx="50" cy="50" r="36" fill="none" stroke="rgba(255,255,255,.3)" strokeWidth="0.8" />
            <circle cx="50" cy="50" r="5" fill="rgba(255,255,255,.8)" />
          </>
        )}
        {variant === 'waves' && (
          <>
            <path d="M0 62 C18 48 30 76 48 62 S78 48 100 62 L100 100 L0 100 Z" fill="rgba(255,255,255,.16)" />
            <path d="M0 72 C20 58 34 86 52 72 S82 58 100 72" fill="none" stroke="rgba(255,255,255,.7)" strokeWidth="1.2" />
            <path d="M0 56 C20 44 34 68 52 56 S82 44 100 56" fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="0.9" />
            <circle cx="70" cy="30" r="11" fill="rgba(255,255,255,.55)" />
          </>
        )}
        {variant === 'sun' && (
          <>
            <circle cx="50" cy="56" r="22" fill="rgba(255,255,255,.5)" />
            <path d="M0 66 H100 M0 74 H100 M0 82 H100 M0 90 H100" stroke="rgba(255,255,255,.32)" strokeWidth="1" />
            <path d="M22 48 H78 M30 40 H70" stroke="rgba(255,255,255,.5)" strokeWidth="1.2" strokeLinecap="round" />
          </>
        )}
        {variant === 'prism' && (
          <>
            <path d="M50 14 L86 82 H14 Z" fill="rgba(255,255,255,.2)" stroke="rgba(255,255,255,.7)" strokeWidth="1.1" strokeLinejoin="round" />
            <path d="M50 14 V82 M50 48 L86 82 M50 48 L14 82" stroke="rgba(255,255,255,.4)" strokeWidth="0.8" />
          </>
        )}
        {variant === 'grid' && (
          <>
            {[0, 1, 2, 3].map((r) =>
              [0, 1, 2, 3].map((c) => (
                <rect
                  key={`${r}-${c}`}
                  x={16 + c * 18}
                  y={16 + r * 18}
                  width="12"
                  height="12"
                  rx="3"
                  fill={`rgba(255,255,255,${0.12 + ((r * 5 + c * 3 + h) % 7) * 0.09})`}
                />
              )),
            )}
          </>
        )}
      </svg>
      {showImg && (
        <img
          className={`art-img ${imgLoaded ? 'is-loaded' : ''}`}
          src={cover}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          onLoad={() => setImgLoaded(true)}
          onError={() => setImgFailed(true)}
        />
      )}
    </span>
  );
}
