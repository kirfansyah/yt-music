import { NextResponse } from "next/server";
import { fetchLyrics } from "@/lib/ytmusic";

export const runtime = "nodejs";

/**
 * GET /api/lyrics?videoId=...
 *
 * Terbuka untuk semua: melihat lirik bukan aksi istimewa.
 *
 * Di-cache lama di edge karena lirik sebuah lagu tidak pernah berubah. Ini
 * penting di sini: satu lagu butuh DUA panggilan ke InnerTube (`/next` untuk
 * menemukan browseId lirik, lalu `/browse` untuk isinya), dan tanpa cache
 * 30 PC yang membuka lagu sama akan memicu 60 panggilan.
 */
export async function GET(request: Request) {
  const videoId = new URL(request.url).searchParams.get("videoId")?.trim();

  if (!videoId) {
    return NextResponse.json(
      { error: "Parameter videoId wajib ada." },
      { status: 400 },
    );
  }

  const cacheHeaders = {
    "Cache-Control": "public, s-maxage=604800, stale-while-revalidate=86400",
  };

  try {
    const lyrics = await fetchLyrics(videoId);

    // Lagu tanpa lirik itu hal biasa, bukan kegagalan. Dibalas 200 dengan
    // lyrics: null supaya hasil ini ikut tersimpan di cache — kalau dibalas
    // error, setiap PC akan mencoba lagi untuk lagu yang memang tidak berlirik.
    return NextResponse.json({ lyrics }, { headers: cacheHeaders });
  } catch (error) {
    console.error("[lyrics]", error);
    return NextResponse.json(
      { error: "Gagal mengambil lirik.", lyrics: null },
      { status: 502 },
    );
  }
}
