import { createClient } from '@supabase/supabase-js'

// Chave publicável: é pública por desenho. Quem protege os dados é o login + RLS no banco (supabase/schema.sql).
export const supabase = createClient(
  'https://rzuipiglebpkjjheveiw.supabase.co',
  'sb_publishable_wfftTZ9NBKSUt4z6PEuIvw_P-RTaMY6',
)
