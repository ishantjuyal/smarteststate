import { createClient } from '@supabase/supabase-js'

// The browser gets the publishable key only. Live matches and private standings
// data go through the game server. This module is loaded on demand for setup.
export function publicDatabase() {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key?.startsWith('sb_publishable_')) throw Error('Missing public Supabase configuration')
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}
