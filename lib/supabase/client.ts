"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ConfigurationError, getPublicConfigError } from "../config";

let cached: SupabaseClient | null = null;

/**
 * Klien Supabase untuk browser (anon key).
 *
 * Dipakai HANYA untuk baca + berlangganan realtime. Semua penulisan lewat
 * route handler di /api supaya logika versi dan validasi terpusat di server.
 * Pembagian ini juga yang membuat pemakaian Vercel tetap kecil: perubahan
 * state sampai ke 30 browser lewat WebSocket Supabase, bukan lewat Vercel.
 */
export function getSupabaseBrowser(): SupabaseClient {
  if (cached) return cached;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const configError = getPublicConfigError();
  if (configError || !url || !key) {
    throw new ConfigurationError(configError ?? "Konfigurasi Supabase tidak lengkap.");
  }

  cached = createClient(url, key, {
    auth: { persistSession: false },
    realtime: { params: { eventsPerSecond: 5 } },
  });

  return cached;
}
