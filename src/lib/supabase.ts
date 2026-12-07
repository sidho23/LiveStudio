import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Configuration Supabase manquante.');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  realtime: { params: { eventsPerSecond: 20 } },
});

// Stable per-browser-client identifier used as the addressing key for realtime signaling
export function getClientId(): string {
  const KEY = 'studiolive_client_id';
  let id = window.localStorage.getItem(KEY);
  if (!id) {
    id = `cli_${crypto.randomUUID().slice(0, 12)}`;
    window.localStorage.setItem(KEY, id);
  }
  return id;
}
