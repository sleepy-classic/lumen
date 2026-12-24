/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_JAMENDO_CLIENT_ID?: string;
  readonly VITE_PIXABAY_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  __lumen?: {
    player: typeof import('./lib/player').player;
    store: typeof import('./lib/store');
    catalog: typeof import('./lib/catalog');
    library: { getState: typeof import('./lib/library').getLibraryState };
    design: { getState: typeof import('./lib/design').getDesignState };
  };
}
