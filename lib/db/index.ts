import "server-only";
import { getConfig, isSupabaseConfigured } from "../config";
import { getSupabaseAdmin } from "../supabase";
import { LocalRepository } from "./local-repository";
import type { Repository } from "./repository";
import { SupabaseRepository } from "./supabase-repository";

export function getRepository(): Repository {
  const config = getConfig();
  return isSupabaseConfigured(config)
    ? new SupabaseRepository(getSupabaseAdmin())
    : new LocalRepository(config.dataDir);
}
