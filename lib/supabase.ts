import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getConfig } from "./config";
import { AppError } from "./errors";

let cached: { key: string; client: SupabaseClient } | null = null;

/**
 * Server-only Supabase client using the service-role (or sb_secret_) key, which
 * bypasses Row Level Security. It must never be imported by a client component.
 */
export function getSupabaseAdmin(): SupabaseClient {
  const { supabase } = getConfig();
  if (!supabase.url || !supabase.serviceRoleKey) {
    throw new AppError("Supabase is not configured.", 500);
  }
  const key = `${supabase.url}|${supabase.serviceRoleKey}`;
  if (cached?.key !== key) {
    cached = {
      key,
      client: createClient(supabase.url, supabase.serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    };
  }
  return cached.client;
}
