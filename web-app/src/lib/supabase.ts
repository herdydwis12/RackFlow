import { createClient } from '@supabase/supabase-js';

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://nqralyrjclvcnszviwhj.supabase.co';
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'sb_publishable_8E14PHkfhQH2gUZU3hvGxw_rMp3_Xpk';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
