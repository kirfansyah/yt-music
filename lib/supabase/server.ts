import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ConfigurationError, SETUP_HINT } from "../config";

let cached: SupabaseClient | null = null;

/**
 * Klien Supabase untuk route handler (service role).
 *
 * Mem-bypass RLS, jadi hanya boleh dipakai di server. Semua mutasi state
 * room melewati jalur ini agar penaikan `version` dan pemilihan lagu
 * berikutnya tidak bisa dimanipulasi dari browser.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (cached) return cached;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    const missing = [
      !url && "NEXT_PUBLIC_SUPABASE_URL",
      !key && "SUPABASE_SERVICE_ROLE_KEY",
    ]
      .filter(Boolean)
      .join(" dan ");
    throw new ConfigurationError(`${missing} belum diset. ${SETUP_HINT}`);
  }

  cached = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return cached;
}
