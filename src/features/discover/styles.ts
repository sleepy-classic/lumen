/**
 * Prism styles for the discover feature (search, browse, mixes, radio, prompt).
 * Injected once by mountDiscover(). Every colour maps onto the shell --lu-*
 * tokens so all five themes and dark/light modes work; no hard-coded palette.
 * All selectors live under .ld-root so the shell is never touched.
 */
export const DISCOVER_STYLES = `
.ld-root {
  --ld-bg: transparent;
  --ld-surface: color-mix(in srgb, var(--lu-surface-strong) 58%, transparent);
  --ld-surface-2: color-mix(in srgb, var(--lu-surface-strong) 82%, transparent);
  --ld-text: var(--lu-text);
  --ld-muted: var(--lu-text-muted);
  --ld-accent: var(--lu-accent-text);
  --ld-accent-fill: var(--lu-accent);
  --ld-accent-ink: var(--lu-on-accent);
  --ld-border: var(--lu-border);
  --ld-danger: var(--lu-danger);
  --ld-radius: 24px;
  background: transparent;
  color: var(--ld-text);
  font-family: var(--font-body);
  font-size: 15px;
  line-height: 1.45;
  min-height: 0;
  -webkit-text-size-adjust: 100%;
}
.ld-root *,
.ld-root *::before,
.ld-root *::after { box-sizing: border-box; }
.ld-root :focus-visible { outline: 2.5px solid var(--lu-focus); outline-offset: 2px; border-radius: 10px; }
.ld-root h2:focus { outline: none; }
.ld-root a { color: var(--ld-accent); }
.ld-root p { margin: 0; }
.ld-main { max-width: none; margin: 0; padding: 0 0 8px; }
.ld-view { display: flex; flex-direction: column; gap: 14px; min-width: 0; }

.ld-root h2 {
  font-family: var(--font-display);
  font-size: clamp(34px, 9.8vw, 52px);
  font-weight: 600;
  line-height: 0.98;
  letter-spacing: -0.046em;
  margin: 4px 4px 2px;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.ld-root h3 {
  font-family: var(--font-display);
  font-size: clamp(22px, 6vw, 30px);
  font-weight: 600;
  line-height: 1.06;
  letter-spacing: -0.035em;
  margin: 18px 4px 2px;
  overflow-wrap: anywhere;
}
.ld-root h4 { font-size: 14px; font-weight: 750; letter-spacing: -0.012em; line-height: 1.3; margin: 0; overflow-wrap: anywhere; }
.ld-lead { color: var(--ld-muted); max-width: 60ch; font-size: 13.5px; line-height: 1.5; overflow-wrap: anywhere; }
.ld-note { color: var(--ld-muted); font-size: 11.5px; line-height: 1.45; margin: 2px 2px 0; max-width: 68ch; }
.ld-disclaimer {
  border-radius: 20px 20px 20px 7px;
  padding: 12px 14px;
  background: color-mix(in srgb, var(--lu-surface-strong) 50%, transparent);
  box-shadow: inset 0 1px 0 var(--lu-edge-hi), inset 0 0 0 1px var(--lu-border);
  color: var(--ld-text);
  font-size: 12.5px;
  line-height: 1.45;
  max-width: 68ch;
}

.ld-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 16px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--lu-surface-strong) 62%, transparent);
  color: var(--ld-text);
  box-shadow: inset 0 1px 0 var(--lu-glass-inset-strong), inset 0 0 0 1px var(--ld-border);
  font: inherit;
  font-size: 12.5px;
  font-weight: 750;
  letter-spacing: -0.01em;
  line-height: 1.15;
  cursor: pointer;
  text-align: center;
  text-decoration: none;
  white-space: nowrap;
  transition: transform 180ms cubic-bezier(0.16, 1.22, 0.3, 1), filter 180ms ease, background-color 180ms ease;
}
.ld-btn:hover { background: color-mix(in srgb, var(--lu-surface-strong) 82%, transparent); }
.ld-btn:active { transform: scale(0.95); }
.ld-btn--primary {
  background: linear-gradient(170deg, color-mix(in srgb, var(--lu-accent) 88%, #fff), var(--lu-accent) 58%, color-mix(in srgb, var(--lu-accent) 84%, #000));
  color: var(--ld-accent-ink);
  box-shadow: inset 0 1.5px 0 rgba(255, 255, 255, 0.4), 0 12px 26px -12px var(--lu-accent);
}
.ld-btn--primary:hover { filter: brightness(1.06); background: linear-gradient(170deg, color-mix(in srgb, var(--lu-accent) 88%, #fff), var(--lu-accent) 58%, color-mix(in srgb, var(--lu-accent) 84%, #000)); }
.ld-btn--ghost { background: transparent; box-shadow: inset 0 0 0 1px var(--ld-border); }
.ld-btn[disabled] { opacity: 0.42; cursor: not-allowed; }

.ld-chip {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 15px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--lu-surface-strong) 56%, transparent);
  color: var(--ld-text);
  box-shadow: inset 0 1px 0 var(--lu-glass-inset-strong), inset 0 0 0 1px var(--ld-border);
  font: inherit;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  line-height: 1.15;
  white-space: nowrap;
  transition: transform 180ms cubic-bezier(0.16, 1.22, 0.3, 1), background-color 180ms ease, color 180ms ease;
}
.ld-chip:active { transform: scale(0.95); }
.ld-chip[aria-pressed="true"] {
  background: linear-gradient(170deg, color-mix(in srgb, var(--lu-accent) 88%, #fff), var(--lu-accent));
  color: var(--ld-accent-ink);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 8px 18px -10px var(--lu-accent);
}
.ld-tab {
  appearance: none;
  flex: 0 0 auto;
  min-height: 44px;
  padding: 0 14px;
  border: 0;
  border-radius: 15px 15px 15px 5px;
  background: color-mix(in srgb, var(--lu-surface-strong) 56%, transparent);
  color: var(--ld-text);
  box-shadow: inset 0 0 0 1px var(--ld-border);
  font: inherit;
  font-size: 12.5px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}
.ld-tab[aria-current="page"] { background: var(--lu-accent); color: var(--ld-accent-ink); box-shadow: none; }

.ld-section { margin-top: 18px; }
.ld-state {
  display: grid;
  gap: 8px;
  justify-items: start;
  border-radius: 24px 24px 24px 8px;
  background: color-mix(in srgb, var(--lu-surface-strong) 50%, transparent);
  box-shadow: inset 0 0 0 1px var(--ld-border);
  padding: 16px;
  color: var(--ld-muted);
  font-size: 13px;
  line-height: 1.45;
}
.ld-loading { color: var(--ld-muted); font-size: 12.5px; padding: 8px 2px; }
.ld-count { color: var(--ld-muted); font-size: 11.5px; margin-top: 6px; }
.ld-source { color: var(--ld-muted); font-size: 11px; margin-top: 4px; overflow-wrap: anywhere; }
.ld-list { display: grid; gap: 9px; margin-top: 10px; }
.ld-card {
  position: relative;
  isolation: isolate;
  background:
    linear-gradient(152deg, rgba(255, 255, 255, 0.08) 0%, transparent 38%),
    color-mix(in srgb, var(--lu-surface-strong) 56%, transparent);
  box-shadow:
    inset 0 1px 0 var(--lu-edge-hi),
    inset 0 0 0 1px var(--ld-border),
    0 16px 34px -24px var(--lu-shadow);
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  backdrop-filter: blur(18px) saturate(165%);
  border-radius: 24px 24px 24px 8px;
  padding: 14px 14px 13px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.ld-card-artist { color: var(--ld-text); font-weight: 700; font-size: 12.5px; overflow-wrap: anywhere; opacity: 0.9; }
.ld-meta { display: flex; flex-wrap: wrap; gap: 2px 12px; align-items: baseline; font-size: 11px; color: var(--ld-muted); }
.ld-licence { font-weight: 750; color: var(--ld-accent); text-underline-offset: 2px; overflow-wrap: anywhere; }
.ld-tags { font-size: 10.5px; color: var(--ld-muted); overflow-wrap: anywhere; }
.ld-actions { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 6px; }
.ld-actions .ld-btn { min-height: 40px; padding: 0 13px; font-size: 12px; }
.ld-snippet {
  margin-top: 4px;
  padding: 9px 11px;
  border-left: 3px solid var(--lu-accent);
  background: color-mix(in srgb, var(--lu-bg) 34%, transparent);
  border-radius: 0 14px 14px 0;
  font-size: 12.5px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.ld-chips { display: flex; flex-wrap: wrap; gap: 7px; margin: 6px 0 2px; }
.ld-form { display: flex; flex-direction: column; gap: 8px; margin-top: 2px; }
.ld-field-label {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}
.ld-input {
  width: 100%;
  min-height: 54px;
  padding: 12px 16px;
  border: 0;
  border-radius: 21px 21px 21px 8px;
  background:
    linear-gradient(152deg, rgba(255, 255, 255, 0.09) 0%, transparent 38%),
    color-mix(in srgb, var(--lu-surface-strong) 56%, transparent);
  box-shadow: inset 0 1px 0 var(--lu-edge-hi), inset 0 0 0 1px var(--ld-border), 0 16px 34px -24px var(--lu-shadow);
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  backdrop-filter: blur(18px) saturate(165%);
  color: var(--ld-text);
  font: inherit;
  font-size: 16px;
  font-weight: 600;
  outline: none;
}
.ld-input:focus-visible { box-shadow: inset 0 0 0 2px var(--lu-accent-text), 0 16px 34px -24px var(--lu-shadow); }
textarea.ld-input { min-height: 86px; resize: vertical; font-weight: 500; }
.ld-input::placeholder { color: var(--ld-muted); opacity: 0.85; font-weight: 500; }
.ld-row { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; }
.ld-row .ld-input { flex: 1 1 100%; }
.ld-row .ld-btn { flex: 1 1 auto; }
.ld-hidden-label {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}
.ld-swipe { margin-top: 22px; padding-top: 14px; border-top: 1px solid var(--ld-border); }
.ld-swipe-card {
  background: color-mix(in srgb, var(--lu-surface-strong) 64%, transparent);
  box-shadow: inset 0 1px 0 var(--lu-edge-hi), inset 0 0 0 1px var(--ld-border), 0 18px 36px -26px var(--lu-shadow);
  border-radius: 26px 26px 26px 9px;
  padding: 18px 16px;
  display: grid;
  gap: 8px;
  touch-action: pan-y;
  transition: transform 160ms ease;
  will-change: transform;
  cursor: grab;
}
.ld-swipe-card:active { cursor: grabbing; }
.ld-swipe-card.ld-dragging { transition: none; }
.ld-swipe-actions { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 10px; }
.ld-preview-box {
  display: grid; gap: 6px; justify-items: start; margin-top: 4px;
  padding: 12px; border-radius: 18px 18px 18px 6px;
  background: color-mix(in srgb, var(--lu-surface-strong) 62%, transparent);
  box-shadow: inset 0 0 0 1px var(--ld-border);
}
.ld-search-results { display: flex; flex-direction: column; gap: 4px; }
.ld-search-results .ld-card { margin-top: 8px; }
.ld-player {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 40;
  background: color-mix(in srgb, var(--lu-surface-strong) 88%, transparent);
  border-top: 1px solid var(--ld-border);
  box-shadow: 0 -10px 28px rgba(0, 0, 0, 0.3);
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom, 0px));
}
.ld-player-inner { max-width: 1040px; margin: 0 auto; display: grid; gap: 6px; }
.ld-player-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.ld-player-info { display: grid; gap: 1px; min-width: 0; flex: 1 1 180px; }
.ld-player-title { font-weight: 700; overflow-wrap: anywhere; }
.ld-player-meta { display: flex; flex-wrap: wrap; gap: 2px 10px; align-items: baseline; font-size: 11px; color: var(--ld-muted); }
.ld-player-controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.ld-player-time { font-variant-numeric: tabular-nums; color: var(--ld-muted); font-size: 11px; white-space: nowrap; }
.ld-player-note { color: var(--ld-muted); font-size: 11px; }
.ld-player-error { color: var(--ld-danger); font-size: 11px; }
.ld-sr {
  position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}
.ld-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.ld-list--cols { display: grid; gap: 9px; }
@media (min-width: 720px) {
  .ld-list--cols { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ld-row { flex-wrap: nowrap; }
  .ld-row .ld-input { flex: 1 1 auto; }
  .ld-row .ld-btn { flex: 0 0 auto; }
  .ld-root h2 { font-size: 52px; }
}
@media (min-width: 1040px) {
  .ld-list--cols { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (prefers-reduced-motion: reduce) {
  .ld-root *, .ld-root *::before, .ld-root *::after {
    transition: none !important; animation: none !important; scroll-behavior: auto !important;
  }
}
`;

/** Inject the stylesheet once per document. */
export function ensureDiscoverStyles(doc: Document = document): void {
  if (doc.head.querySelector('style[data-lumen-discover]')) return;
  const style = doc.createElement('style');
  style.setAttribute('data-lumen-discover', '');
  style.textContent = DISCOVER_STYLES;
  doc.head.appendChild(style);
}
