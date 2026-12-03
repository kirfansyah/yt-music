import { NextResponse } from "next/server";
import { fetchRadio } from "@/lib/ytmusic";

export const runtime = "nodejs";

/**
 * GET /api/recommendations?seed=<videoId>
 *
 * Terbuka untuk semua: melihat rekomendasi bukan aksi istimewa, dan satu-satunya
 * hal yang bisa dilakukan dari kartunya — menambah ke antrean — juga terbuka.
 *
 * Di-cache lama di edge. Radio sebuah lagu praktis tidak berubah dari jam ke
 * jam, sementara 30 PC di kantor selalu mendengar lagu yang SAMA, jadi tanpa
 * cache satu pergantian lagu akan memicu 30 panggilan ke InnerTube sekaligus.
 */
export async function GET(request: Request) {
  const seed = new URL(request.url).searchParams.get("seed")?.trim();

  if (!seed) {
    return NextResponse.json(
      { error: "Parameter seed wajib ada." },
      { status: 400 },
    );
  }

  const cacheHeaders = {
    "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=3600",
  };

  try {
    const tracks = await fetchRadio(seed, 20);

    // Daftar kosong tetap 200 supaya ikut tersimpan di cache: lagu yang tidak
    // punya radio tidak perlu dicoba ulang oleh setiap PC.
    return NextResponse.json({ tracks }, { headers: cacheHeaders });
  } catch (error) {
    console.error("[recommendations]", error);
    return NextResponse.json(
      { error: "Gagal mengambil rekomendasi.", tracks: [] },
      { status: 502 },
    );
  }
}
