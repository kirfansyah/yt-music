import { NextResponse } from "next/server";
import { RoomNotFoundError, StaleVersionError } from "./room";
import { ConfigurationError } from "./config";

/**
 * Menerjemahkan error dari lapisan room menjadi respons HTTP.
 *
 * StaleVersionError dibalas 409 dan BUKAN dicatat sebagai error: ia terjadi
 * setiap kali dua klien melaporkan hal yang sama bersamaan, yang justru
 * tanda bahwa pengamanan versi sedang bekerja.
 */
export function errorResponse(error: unknown, context: string): NextResponse {
  if (error instanceof StaleVersionError) {
    return NextResponse.json({ error: error.message, stale: true }, { status: 409 });
  }

  if (error instanceof RoomNotFoundError) {
    return NextResponse.json({ error: error.message }, { status: 404 });
  }

  // Kesalahan konfigurasi diteruskan apa adanya: inilah yang dilihat orang
  // saat baru men-deploy, dan menyembunyikannya hanya memperpanjang pencarian.
  if (error instanceof ConfigurationError) {
    console.error(`[${context}] konfigurasi:`, error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  console.error(`[${context}]`, error);
  return NextResponse.json(
    { error: "Terjadi kesalahan di server." },
    { status: 500 },
  );
}

/** Membaca JSON body dengan aman; mengembalikan null bila tidak valid. */
export async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

/** Membersihkan nickname yang dikirim klien. */
export function sanitizeNickname(value: unknown): string {
  if (typeof value !== "string") return "anon";
  const trimmed = value.trim().slice(0, 32);
  return trimmed || "anon";
}
