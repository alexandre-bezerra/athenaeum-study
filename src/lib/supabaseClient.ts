import { createClient } from '@supabase/supabase-js';

// Public project URL & Supabase Publishable Key (safe for browser clients; protected by Postgres RLS)
const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://bqopaduyltlnywivmvxe.supabase.co';
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_FKF6rNS-YisVT3oXuMSj4A_2OrujL5Q';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'athenaeum-supabase-auth',
  },
});
