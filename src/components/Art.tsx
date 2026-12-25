import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';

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

/* Generative Prism cover art: glass forms drawn on an iridescent field.
   It sits under real Archive cover art (when one exists) and is also the
   identity for mixes, empty covers and offline states. Every svg gets its
   own gradient ids so different palettes never bleed into each other. */
export function Art({ seed, palette, size, variant = 'orb', cover, eager, radius, className, label }: ArtProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [inView, setInView] = useState(Boolean(eager));
  const rootRef = useRef<HTMLSpanElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');

  /* Real Archive covers paint as CSS backgrounds (never LCP image candidates),
     load only when near the viewport, and fall back to the generative art. */
  useEffect(() => {
    if (!cover) return;
    if (eager) {
      setInView(true);
      return;
    }
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((x) => x.isIntersecting)) {
          setInView(true);
          io.disconnect();
        }
      },
      { rootMargin: '320px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [cover, eager]);

  useEffect(() => {
    if (!cover) return;
    setImgFailed(false);
    if (!inView) return;
    let alive = true;
    const pre = new Image();
    pre.decoding = 'async';
    pre.onload = () => {
      if (alive) setImgLoaded(true);
    };
    pre.onerror = () => {
      if (alive) setImgFailed(true);
    };
    pre.src = cover;
    return () => {
      alive = false;
      pre.onload = null;
      pre.onerror = null;
    };
  }, [cover, inView]);
  const [a1, a2, a3] = palette || autoPalette(seed);
  const h = hashSeed(seed);
  const rot = (h % 50) - 25;
  const g = `g${uid}`;
  const gl = `l${uid}`;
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
    <span ref={rootRef} className={`art art-${variant} ${className || ''}`} style={style} aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}>
      <span className="art-field" />
      <svg className="art-drawing" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={g} gradientUnits="userSpaceOnUse" x1="8" y1="6" x2="92" y2="94">
            <stop offset="0" stopColor="var(--a1)" />
            <stop offset="0.5" stopColor="var(--a2)" />
            <stop offset="1" stopColor="var(--a3)" />
          </linearGradient>
          <radialGradient id={gl} cx="0.32" cy="0.24" r="0.7">
            <stop offset="0" stopColor="#fff" stopOpacity="0.85" />
            <stop offset="0.45" stopColor="#fff" stopOpacity="0.18" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
        </defs>

        {variant === 'prism' && (
          <>
            <ellipse cx="54" cy="52" rx="38" ry="15" fill="none" stroke="rgba(255,255,255,.38)" strokeWidth="0.7" transform={`rotate(${rot} 54 52)`} />
            <ellipse cx="54" cy="52" rx="46" ry="19" fill="none" stroke="rgba(255,255,255,.16)" strokeWidth="0.6" transform={`rotate(${rot + 38} 54 52)`} />
            <g transform="rotate(-36 50 50)">
              <rect x="35" y="7" width="30" height="86" rx="15" fill={`url(#${g})`} opacity="0.94" />
              <rect x="35" y="7" width="30" height="86" rx="15" fill={`url(#${gl})`} />
              <rect x="35" y="7" width="30" height="86" rx="15" fill="none" stroke="rgba(255,255,255,.6)" strokeWidth="0.9" />
              <rect x="41" y="15" width="5" height="26" rx="2.5" fill="rgba(255,255,255,.5)" />
            </g>
            <circle cx="53" cy="49" r="19" fill="#0a0c15" fillOpacity="0.9" stroke="rgba(255,255,255,.75)" strokeWidth="1.1" />
            <path d="M42 43 A13 13 0 0 1 56 36" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="53" cy="49" r="7.5" fill={`url(#${g})`} />
            <circle cx="53" cy="49" r="7.5" fill={`url(#${gl})`} />
          </>
        )}

        {variant === 'orb' && (
          <>
            <circle cx="50" cy="50" r="43" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="0.7" />
            <ellipse cx="50" cy="52" rx="46" ry="14" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="0.9" transform={`rotate(${rot} 50 52)`} />
            <circle cx="50" cy="50" r="32" fill={`url(#${g})`} opacity="0.9" />
            <circle cx="50" cy="50" r="32" fill={`url(#${gl})`} />
            <circle cx="50" cy="50" r="32" fill="none" stroke="rgba(255,255,255,.65)" strokeWidth="1" />
            <path d="M29 42 A23 23 0 0 1 46 28" fill="none" stroke="rgba(255,255,255,.8)" strokeWidth="2.2" strokeLinecap="round" />
            <ellipse cx="62" cy="63" rx="10" ry="4" fill="rgba(255,255,255,.22)" transform="rotate(-32 62 63)" />
            <circle cx="74" cy="22" r="4" fill="rgba(255,255,255,.8)" />
          </>
        )}

        {variant === 'rings' && (
          <>
            <g transform="translate(50 50)">
              {[16, 27, 38].map((r, i) => (
                <circle key={r} r={r} fill="none" stroke={`rgba(255,255,255,${0.72 - i * 0.2})`} strokeWidth={i === 0 ? 1.6 : 0.9} strokeDasharray={i === 1 ? '5 3' : undefined} />
              ))}
              <ellipse rx="44" ry="44" fill="none" stroke={`url(#${g})`} strokeWidth="2" strokeDasharray="42 150" strokeLinecap="round" transform={`rotate(${rot + 20})`} />
              <circle r="10" fill={`url(#${g})`} />
              <circle r="10" fill={`url(#${gl})`} />
              <circle r="3.4" cx="-2.6" cy="-2.8" fill="rgba(255,255,255,.9)" />
            </g>
          </>
        )}

        {variant === 'waves' && (
          <>
            <circle cx="70" cy="28" r="13" fill={`url(#${g})`} opacity="0.9" />
            <circle cx="70" cy="28" r="13" fill={`url(#${gl})`} />
            <path d="M0 58 C18 42 32 72 50 56 S80 44 100 58 L100 100 L0 100 Z" fill={`url(#${g})`} opacity="0.55" />
            <path d="M0 68 C20 54 34 82 52 68 S82 55 100 68 L100 100 L0 100 Z" fill={`url(#${g})`} opacity="0.45" />
            <path d="M0 64 C20 50 34 78 52 64 S82 50 100 64" fill="none" stroke="rgba(255,255,255,.72)" strokeWidth="1.1" />
            <path d="M0 50 C20 38 34 62 52 50 S82 38 100 50" fill="none" stroke="rgba(255,255,255,.36)" strokeWidth="0.8" />
          </>
        )}

        {variant === 'sun' && (
          <>
            <circle cx="50" cy="46" r="27" fill="#0b0d16" fillOpacity="0.78" stroke={`url(#${g})`} strokeWidth="2.2" />
            <circle cx="50" cy="46" r="33" fill="none" stroke="rgba(255,255,255,.28)" strokeWidth="0.7" strokeDasharray="2 4" />
            <circle cx="44" cy="39" r="3.5" fill="rgba(255,255,255,.75)" />
            <g opacity="0.7">
              <path d="M0 66 C25 58 42 72 62 66 S86 58 100 64 L100 100 L0 100 Z" fill={`url(#${g})`} opacity="0.55" />
              <path d="M0 76 C25 68 42 82 62 76 S86 68 100 74" fill="none" stroke="rgba(255,255,255,.6)" strokeWidth="1" />
              <path d="M0 86 C25 78 42 92 62 86 S86 78 100 84" fill="none" stroke="rgba(255,255,255,.32)" strokeWidth="0.8" />
            </g>
          </>
        )}

        {variant === 'grid' && (
          <>
            {[0, 1, 2].map((r) =>
              [0, 1, 2].map((c) => (
                <rect
                  key={`${r}-${c}`}
                  x={12 + c * 27}
                  y={12 + r * 27}
                  width="21"
                  height="21"
                  rx="8"
                  fill={`url(#${g})`}
                  opacity={0.22 + ((r * 5 + c * 3 + h) % 6) * 0.13}
                />
              )),
            )}
            <rect x="12" y="12" width="21" height="21" rx="8" fill="none" stroke="rgba(255,255,255,.5)" strokeWidth="0.8" />
            <circle cx="78" cy="78" r="5" fill="rgba(255,255,255,.8)" />
            <path d="M39 39 L66 66" stroke="rgba(255,255,255,.28)" strokeWidth="0.8" />
          </>
        )}
      </svg>
      {showImg && (
        <span
          className={`art-img ${imgLoaded ? 'is-loaded' : ''}`}
          aria-hidden="true"
          style={inView ? { backgroundImage: `url("${String(cover).replace(/"/g, '%22')}")` } : undefined}
        />
      )}
    </span>
  );
}
