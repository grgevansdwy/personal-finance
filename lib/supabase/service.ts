import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

// Service role bypasses RLS. Only sync, webhook, cron, token storage and the bank-login counter may import this file.
// Every query here must filter by user_id or item id explicitly.
let client: SupabaseClient | null = null;

export function serviceClient(): SupabaseClient {
  if (!client) {
    client = createClient(env.supabaseUrl(), env.supabaseServiceKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
