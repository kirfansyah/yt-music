import { NextResponse } from "next/server";
import { searchSongs, YtMusicError } from "@/lib/ytmusic";

export const runtime = "nodejs";

/**
 * GET /api/search?q=...
 *
 * Respons di-cache di edge Vercel (s-maxage). Pencarian yang sama dari 30 PC
 * karena itu hanya memicu satu invocation function, bukan tiga puluh.
 * stale-while-revalidate menjaga hasil tetap terasa instan setelah kedaluwarsa.
 */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q") ?? "";

  if (!query.trim()) {
    return NextResponse.json({ tracks: [] });
  }

  try {
    const tracks = await searchSongs(query);
    return NextResponse.json(
      { tracks },
      {
        headers: {
          "Cache-Control":
            "public, s-maxage=3600, stale-while-revalidate=86400",
        },
      },
    );
  } catch (error) {
    const message =
      error instanceof YtMusicError
        ? error.message
        : "Gagal menghubungi YouTube Music.";
    console.error("[search]", error);
    return NextResponse.json({ error: message, tracks: [] }, { status: 502 });
  }
}
