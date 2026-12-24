import { createRoot } from 'react-dom/client';
import './features/design/styles/base.css';
import './features/design/styles/widgets.css';
import './features/design/styles/screens.css';
import './features/player/player.css';
import './styles/app.css';
import { App } from './App';
import * as store from './lib/store';
import * as catalog from './lib/catalog';
import { getDesignState, initDesign } from './lib/design';
import { player } from './lib/player';
import { getLibraryState, initLibrary } from './lib/library';

/* Create the design area before React renders: tokens and data-* are on <html> at once. */
const design = initDesign();
document.documentElement.lang = design.language;

/* Open the on-device library in the background; pages subscribe for updates. */
void initLibrary().catch(() => {
  /* pages show an error state if IndexedDB is unavailable */
});

/* Debug hook used by the automated checks (read-only usage). */
window.__lumen = { player, store, catalog, library: { getState: getLibraryState }, design: { getState: getDesignState } };

createRoot(document.getElementById('root')!).render(<App />);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    /* Install the offline cache after the first interactions can respond. */
    window.setTimeout(() => {
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {
        /* offline shell is optional; playback still works */
      });
    }, 2500);
  });
}
