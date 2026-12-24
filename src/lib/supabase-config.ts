/* One public build-time config value for optional Supabase sync.
   It is empty (null) until the owner sets both VITE_SUPABASE_URL and
   VITE_SUPABASE_ANON_KEY. Never put a service key in the app. */

export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
}

function readSupabaseConfig(): SupabasePublicConfig | null {
  try {
    const url = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const anonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
    if (!url || !anonKey) return null;
    if (!/^https?:\/\//i.test(url)) return null;
    return { url, anonKey };
  } catch {
    return null;
  }
}

/** The single Supabase setting the client reads. Null means sync is off. */
export const SUPABASE_CONFIG: SupabasePublicConfig | null = readSupabaseConfig();

export function supabaseConfigured(): boolean {
  return SUPABASE_CONFIG !== null;
}
