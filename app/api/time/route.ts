import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/time
 *
 * Endpoint referensi waktu untuk estimasi offset clock gaya NTP.
 *
 * Kenapa ini wajib ada: jam Windows antar PC kantor bisa selisih beberapa
 * detik. Kalau klien memakai Date.now() mentah untuk menghitung posisi lagu,
 * setiap PC akan meleset sebesar selisih jamnya sendiri dan room tidak akan
 * pernah benar-benar sinkron. Klien memanggil endpoint ini beberapa kali,
 * lalu memakai sampel dengan round-trip tercepat untuk menghitung offset.
 *
 * Nilai yang dikembalikan HARUS berasal dari clock yang sama dengan yang
 * menulis room_state.updated_at — yaitu Date.now() di Node runtime.
 * Jangan ganti dengan waktu dari Postgres.
 */
export async function GET() {
  return NextResponse.json(
    { t1: Date.now() },
    {
      headers: {
        // Jawaban waktu tidak boleh di-cache sedetik pun.
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    },
  );
}
