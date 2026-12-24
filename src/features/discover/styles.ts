/**
 * Scoped styles for the discover feature. Injected once by mountDiscover().
 * 390 px first: single column, 44 px touch targets, bottom player, no icon glyphs.
 * All selectors live under .ld-root so the shell's styles are never touched.
 */
export const DISCOVER_STYLES = `
.ld-root {
  --ld-bg: #12100e;
  --ld-surface: #1c1916;
  --ld-surface-2: #26221d;
  --ld-text: #f4efe6;
  --ld-muted: #bcb2a2;
  --ld-accent: #f2b35d;
  --ld-accent-ink: #201607;
  --ld-border: #3b342b;
  --ld-danger: #ff9c8c;
  --ld-radius: 14px;
  background: var(--ld-bg);
  color: var(--ld-text);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 16px;
  line-height: 1.45;
  min-height: 100vh;
  -webkit-text-size-adjust: 100%;
}
.ld-root *, .ld-root *::before, .ld-root *::after { box-sizing: border-box; }
@media (prefers-color-scheme: light) {
  .ld-root {
    --ld-bg: #faf6ef;
    --ld-surface: #ffffff;
    --ld-surface-2: #f1e9dc;
    --ld-text: #1e1a15;
    --ld-muted: #5d5448;
    --ld-accent: #8f5400;
    --ld-accent-ink: #fff8ec;
    --ld-border: #d9cfbf;
    --ld-danger: #a12a1a;
  }
}
.ld-root :focus-visible { outline: 2px solid var(--ld-accent); outline-offset: 2px; }
.ld-root h2:focus { outline: none; }
.ld-root a { color: var(--ld-accent); }
.ld-root p { margin: 0; }
.ld-top { padding: 0 16px; }
.ld-header {
  max-width: 1040px; margin: 0 auto; padding-top: 16px;
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px;
}
.ld-brand { display: flex; flex-direction: column; min-width: 0; }
.ld-brand-name {
  margin: 0; font-size: 0.76rem; font-weight: 800; letter-spacing: 0.16em;
  text-transform: uppercase; color: var(--ld-accent);
}
.ld-brand-area { margin: 0; font-size: 1.3rem; font-weight: 750; line-height: 1.15; }
.ld-lang { display: flex; gap: 6px; }
.ld-nav {
  max-width: 1040px; margin: 0 auto; padding: 12px 0 8px;
  display: flex; gap: 8px; overflow-x: auto; -webkit-overflow-scrolling: touch;
}
.ld-indexbar {
  max-width: 1040px; margin: 0 auto; padding: 0 0 10px;
  font-size: 0.8rem; color: var(--ld-muted);
}
.ld-main { max-width: 1040px; margin: 0 auto; padding: 0 16px 210px; }
.ld-root h2 { font-size: 1.55rem; line-height: 1.15; margin: 8px 0 6px; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.ld-root h3 { font-size: 1.12rem; line-height: 1.25; margin: 22px 0 6px; overflow-wrap: anywhere; }
.ld-root h4 { font-size: 1rem; line-height: 1.3; margin: 0; overflow-wrap: anywhere; }
.ld-lead { color: var(--ld-muted); max-width: 64ch; overflow-wrap: anywhere; }
.ld-note { color: var(--ld-muted); font-size: 0.86rem; margin: 2px 0 8px; max-width: 72ch; }
.ld-disclaimer {
  border: 1px solid var(--ld-accent); border-radius: 12px; padding: 10px 12px;
  background: var(--ld-surface); font-size: 0.9rem; margin: 8px 0 12px; max-width: 72ch;
}
.ld-btn {
  appearance: none; display: inline-flex; align-items: center; justify-content: center;
  min-height: 44px; padding: 6px 14px; border-radius: 10px;
  border: 1px solid var(--ld-border); background: var(--ld-surface-2); color: var(--ld-text);
  font: inherit; font-size: 0.9rem; font-weight: 650; line-height: 1.2; cursor: pointer;
  text-align: center; text-decoration: none;
}
.ld-btn:hover { border-color: var(--ld-accent); }
.ld-btn--primary { background: var(--ld-accent); border-color: transparent; color: var(--ld-accent-ink); }
.ld-btn--primary:hover { filter: brightness(1.06); }
.ld-btn--ghost { background: transparent; }
.ld-btn[disabled] { opacity: 0.45; cursor: not-allowed; }
.ld-chip {
  appearance: none; min-height: 44px; padding: 6px 14px; border-radius: 999px;
  border: 1px solid var(--ld-border); background: var(--ld-surface); color: var(--ld-text);
  font: inherit; font-size: 0.9rem; font-weight: 600; cursor: pointer; line-height: 1.2;
}
.ld-chip:hover { border-color: var(--ld-accent); }
.ld-chip[aria-pressed="true"] { background: var(--ld-accent); border-color: transparent; color: var(--ld-accent-ink); }
.ld-tab {
  appearance: none; flex: 0 0 auto; min-height: 44px; padding: 6px 14px; border-radius: 12px;
  border: 1px solid var(--ld-border); background: var(--ld-surface); color: var(--ld-text);
  font: inherit; font-size: 0.9rem; font-weight: 650; white-space: nowrap; cursor: pointer;
}
.ld-tab[aria-current="page"] { background: var(--ld-accent); border-color: transparent; color: var(--ld-accent-ink); }
.ld-section { margin-top: 20px; }
.ld-state {
  display: grid; gap: 8px; justify-items: start;
  border: 1px dashed var(--ld-border); border-radius: var(--ld-radius);
  background: var(--ld-surface); padding: 14px; color: var(--ld-muted); font-size: 0.92rem;
}
.ld-loading { color: var(--ld-muted); font-size: 0.9rem; padding: 8px 0; }
.ld-count { color: var(--ld-muted); font-size: 0.84rem; margin-top: 6px; }
.ld-source { color: var(--ld-muted); font-size: 0.8rem; margin-top: 4px; }
.ld-list { display: grid; gap: 10px; margin-top: 10px; }
.ld-card {
  background: var(--ld-surface); border: 1px solid var(--ld-border); border-radius: var(--ld-radius);
  padding: 14px; display: flex; flex-direction: column; gap: 5px; min-width: 0;
}
.ld-card-artist { color: var(--ld-text); font-weight: 600; font-size: 0.92rem; overflow-wrap: anywhere; opacity: 0.92; }
.ld-meta {
  display: flex; flex-wrap: wrap; gap: 2px 12px; align-items: baseline;
  font-size: 0.84rem; color: var(--ld-muted);
}
.ld-licence { font-weight: 650; text-underline-offset: 2px; overflow-wrap: anywhere; }
.ld-tags { font-size: 0.8rem; color: var(--ld-muted); overflow-wrap: anywhere; }
.ld-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.ld-snippet {
  margin-top: 4px; padding: 8px 10px; border-left: 3px solid var(--ld-accent);
  background: var(--ld-surface-2); border-radius: 0 8px 8px 0; font-size: 0.9rem; overflow-wrap: anywhere;
}
.ld-chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 4px; }
.ld-form { display: grid; gap: 8px; margin-top: 8px; }
.ld-field-label { font-size: 0.9rem; font-weight: 650; }
.ld-input {
  width: 100%; min-height: 46px; padding: 10px 12px; border-radius: 10px;
  border: 1px solid var(--ld-border); background: var(--ld-surface); color: var(--ld-text);
  font: inherit; font-size: 1rem;
}
textarea.ld-input { min-height: 78px; resize: vertical; }
.ld-input::placeholder { color: var(--ld-muted); opacity: 0.85; }
.ld-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.ld-row .ld-input { flex: 1 1 220px; }
.ld-hidden-label {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}
.ld-swipe { margin-top: 24px; padding-top: 14px; border-top: 1px solid var(--ld-border); }
.ld-swipe-card {
  background: var(--ld-surface-2); border: 1px solid var(--ld-border); border-radius: 18px;
  padding: 18px 16px; display: grid; gap: 8px; touch-action: pan-y;
  transition: transform 160ms ease; will-change: transform; cursor: grab;
}
.ld-swipe-card:active { cursor: grabbing; }
.ld-swipe-card.ld-dragging { transition: none; }
.ld-swipe-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.ld-preview-box {
  display: grid; gap: 6px; justify-items: start; margin-top: 4px;
  padding: 10px; border-radius: 12px; background: var(--ld-surface); border: 1px solid var(--ld-border);
}
.ld-player {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 40;
  background: var(--ld-surface-2); border-top: 1px solid var(--ld-border);
  box-shadow: 0 -10px 28px rgba(0, 0, 0, 0.3);
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom, 0px));
}
.ld-player-inner { max-width: 1040px; margin: 0 auto; display: grid; gap: 6px; }
.ld-player-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.ld-player-info { display: grid; gap: 1px; min-width: 0; flex: 1 1 180px; }
.ld-player-title { font-weight: 700; overflow-wrap: anywhere; }
.ld-player-meta { display: flex; flex-wrap: wrap; gap: 2px 10px; align-items: baseline; font-size: 0.84rem; color: var(--ld-muted); }
.ld-player-controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.ld-player-time { font-variant-numeric: tabular-nums; color: var(--ld-muted); font-size: 0.82rem; white-space: nowrap; }
.ld-player-note { color: var(--ld-muted); font-size: 0.86rem; }
.ld-player-error { color: var(--ld-danger); font-size: 0.86rem; }
.ld-sr {
  position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}
@media (min-width: 720px) {
  .ld-top { padding: 0 24px; }
  .ld-main { padding-left: 24px; padding-right: 24px; }
  .ld-header { padding-top: 22px; }
  .ld-brand-area { font-size: 1.5rem; }
  .ld-root h2 { font-size: 1.9rem; }
  .ld-list--cols { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ld-player { padding-left: 24px; padding-right: 24px; }
}
@media (min-width: 1040px) {
  .ld-list--cols { grid-template-columns: repeat(2, minmax(0, 1fr)); }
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
