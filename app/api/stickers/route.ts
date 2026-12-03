import { NextResponse } from "next/server";
import { isAllowedGifUrl } from "@/lib/stickers";

export const runtime = "nodejs";

/**
 * GET /api/stickers?q=...
 *
 * Pencarian GIF, DIPERANTARAI SERVER — bukan dipanggil langsung dari browser.
 * Dua alasan, dan keduanya penting:
 *
 * 1. API key tetap di server. Kunci yang dikirim ke browser sama saja dengan
 *    kunci yang dipublikasikan; siapa pun bisa membacanya dari DevTools lalu
 *    menghabiskan kuota gratisnya.
 * 2. Hasilnya di-cache di edge. 30 PC yang mencari kata yang sama hanya memicu
 *    satu panggilan ke penyedia.
 *
 * YANG PERLU DIKETAHUI PEMAKAI, dan dinyatakan juga di README: memakai fitur
 * ini MENGIRIM kata kunci pencarian ke server pihak ketiga. Ini satu-satunya
 * bagian aplikasi yang menghubungi pihak luar selain YouTube.
 */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";

  const key = process.env.GIF_API_KEY?.trim();
  const provider = (process.env.GIF_PROVIDER || "tenor").trim().toLowerCase();

  /*
   * Tanpa API key: dibalas 200 dengan penanda, BUKAN error.
   *
   * Tab GIF akan menampilkan keterangan "belum diatur" yang jelas, dan dua
   * sumber stiker lainnya (emoji dan berkas sendiri) tetap berjalan. Membalas
   * 500 akan membuat fitur yang memang belum dikonfigurasi terlihat rusak.
   */
  if (!key) {
    return NextResponse.json(
      {
        configured: false,
        results: [],
        hint:
          "Pencarian GIF belum diatur. Isi GIF_API_KEY di .env " +
          "(Tenor; Giphy bisa dipakai lewat GIF_PROVIDER=giphy).",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!q) {
    return NextResponse.json(
      { configured: true, results: [] },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const url =
    provider === "giphy"
      ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(key)}&limit=24&rating=g&q=${encodeURIComponent(q)}`
      : `https://tenor.googleapis.com/v2/search?key=${encodeURIComponent(key)}&limit=24&contentfilter=high&media_filter=tinygif&q=${encodeURIComponent(q)}`;

  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      console.warn(`[stickers] ${provider} membalas ${res.status}`);
      return NextResponse.json(
        { configured: true, results: [], error: "Pencarian GIF gagal." },
        { status: 502 },
      );
    }

    const json = (await res.json()) as Record<string, unknown>;

    const mentah =
      provider === "giphy"
        ? ((json.data as Record<string, unknown>[]) ?? []).map((g) => {
            const images = g.images as Record<string, Record<string, string>>;
            return images?.fixed_width_small?.url ?? images?.downsized?.url;
          })
        : ((json.results as Record<string, unknown>[]) ?? []).map((r) => {
            const media = (r.media_formats ??
              {}) as Record<string, { url?: string }>;
            return media.tinygif?.url ?? media.gif?.url;
          });

    /*
     * Hasil dari penyedia pun DISARING daftar-putih yang sama.
     *
     * Penyedia bisa mengembalikan URL dari CDN yang berbeda, dan URL itu nanti
     * disimpan ke database lalu diunduh setiap PC di room. Menyaring di sini
     * membuat endpoint pengirim pesan dan endpoint ini sepakat tentang alamat
     * mana yang boleh — tanpa itu, pencarian bisa menyodorkan GIF yang justru
     * ditolak saat dikirim.
     */
    const results = mentah.filter((u): u is string => isAllowedGifUrl(u));

    return NextResponse.json(
      { configured: true, results },
      {
        headers: {
          "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=600",
        },
      },
    );
  } catch (error) {
    console.error("[stickers]", error);
    return NextResponse.json(
      { configured: true, results: [], error: "Pencarian GIF gagal." },
      { status: 502 },
    );
  }
}
