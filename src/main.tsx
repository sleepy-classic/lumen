import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { App } from './App';
import * as store from './lib/store';
import * as catalog from './lib/catalog';
import { applyTheme } from './lib/theme';
import { player } from './lib/player';

/* Apply the saved theme before React renders to avoid a theme flash. */
const initial = store.getState().settings;
applyTheme(initial.theme, initial.customAccent);
document.documentElement.lang = initial.lang;

/* Debug hook used by the automated checks (read-only usage). */
window.__lumen = { player, store, catalog };

createRoot(document.getElementById('root')!).render(<App />);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {
      /* offline shell is optional; playback still works */
    });
  });
}
