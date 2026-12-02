import type { Track } from "./types";

/**
 * Klien pencarian YouTube Music lewat API internal InnerTube (WEB_REMIX).
 *
 * Kenapa jalur ini dipakai:
 *  - Tidak butuh API key sama sekali (terverifikasi: HTTP 200 tanpa key).
 *  - Ini request /search, BUKAN request player/GVS, sehingga tidak terkena
 *    kewajiban PO Token. Itu sebabnya search tetap jalan dari IP datacenter
 *    seperti Vercel, padahal pengambilan stream audio tidak.
 *
 * Catatan pemeliharaan: clientVersion sewaktu-waktu bisa perlu diperbarui.
 * Nilainya diambil dari env YTMUSIC_CLIENT_VERSION supaya bisa diganti dari
 * dashboard Vercel tanpa mengubah kode.
 */

const INNERTUBE_URL =
  "https://music.youtube.com/youtubei/v1/search?prettyPrint=false";

const DEFAULT_CLIENT_VERSION = "1.20241127.01";

/**
 * Filter hasil "songs only". Nilai base64 ini adalah payload protobuf yang
 * dipakai web YouTube Music sendiri saat tab Songs dipilih.
 */
const PARAMS_SONGS_ONLY = "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36";

/* ------------------------------------------------------------------ */
/* Utilitas parsing                                                    */
/* ------------------------------------------------------------------ */

type Json = Record<string, unknown>;

/**
 * Menelusuri seluruh pohon respons untuk mengumpulkan setiap node dengan
 * key tertentu. Respons InnerTube punya kedalaman yang tidak stabil antar
 * versi, jadi menelusuri jauh lebih tahan perubahan daripada menuliskan
 * jalur literal seperti contents.tabbedSearchResultsRenderer.tabs[0] dst.
 */
function collectByKey(node: unknown, key: string, out: Json[] = []): Json[] {
  if (Array.isArray(node)) {
    for (const child of node) collectByKey(child, key, out);
    return out;
  }
  if (node && typeof node === "object") {
    const obj = node as Json;
    const hit = obj[key];
    if (hit && typeof hit === "object") out.push(hit as Json);
    for (const value of Object.values(obj)) collectByKey(value, key, out);
  }
  return out;
}

/** Mengubah "4:02" atau "1:02:03" menjadi milidetik. */
export function parseDurationToMs(text: string): number {
  const parts = text.trim().split(":");
  if (parts.length < 2 || parts.length > 3) return 0;
  const nums = parts.map((p) => Number.parseInt(p, 10));
  if (nums.some((n) => Number.isNaN(n))) return 0;
  const seconds =
    nums.length === 3
      ? nums[0] * 3600 + nums[1] * 60 + nums[2]
      : nums[0] * 60 + nums[1];
  return seconds * 1000;
}

const DURATION_RE = /^\d{1,3}:\d{2}(:\d{2})?$/;

/**
 * Thumbnail yang dikirim InnerTube hanya sampai 120x120 — terlalu kecil untuk
 * cover art. Ukurannya ada di query string (=w120-h120-l90-rj) dan bisa
 * dinaikkan langsung.
 */
function upscaleThumbnail(url: string, size = 544): string {
  return url.replace(/=w\d+-h\d+/, `=w${size}-h${size}`);
}

type Run = { text?: string; navigationEndpoint?: Json };

function runsOf(column: Json | undefined): Run[] {
  if (!column) return [];
  const renderer = column["musicResponsiveListItemFlexColumnRenderer"] as
    | Json
    | undefined;
  const text = renderer?.["text"] as Json | undefined;
  return (text?.["runs"] as Run[] | undefined) ?? [];
}

function joinRuns(runs: Run[]): string {
  return runs.map((r) => r.text ?? "").join("");
}

/** Mengambil pageType dari navigationEndpoint sebuah run, bila ada. */
function pageTypeOf(run: Run): string | null {
  const browse = run.navigationEndpoint?.["browseEndpoint"] as Json | undefined;
  const configs = browse?.["browseEndpointContextSupportedConfigs"] as
    | Json
    | undefined;
  const music = configs?.["browseEndpointContextMusicConfig"] as
    | Json
    | undefined;
  return (music?.["pageType"] as string | undefined) ?? null;
}

function extractVideoId(item: Json): string | null {
  const direct = (item["playlistItemData"] as Json | undefined)?.["videoId"];
  if (typeof direct === "string" && direct) return direct;

  // Sebagian hasil hanya menyimpan videoId di endpoint tombol play pada overlay.
  for (const endpoint of collectByKey(item["overlay"], "watchEndpoint")) {
    const vid = endpoint["videoId"];
    if (typeof vid === "string" && vid) return vid;
  }
  return null;
}

function extractThumbnail(item: Json): string | null {
  const thumbs = collectByKey(item["thumbnail"], "thumbnail")
    .flatMap((t) => (t["thumbnails"] as Json[] | undefined) ?? [])
    .filter((t) => typeof t["url"] === "string");

  if (thumbs.length === 0) return null;

  // Ambil yang resolusi aslinya terbesar, lalu naikkan lewat query string.
  const best = thumbs.reduce((a, b) =>
    ((b["width"] as number) ?? 0) > ((a["width"] as number) ?? 0) ? b : a,
  );
  return upscaleThumbnail(best["url"] as string);
}

/**
 * Membaca satu musicResponsiveListItemRenderer menjadi Track.
 *
 * Bentuk kolom yang diharapkan (terverifikasi dengan hl=en):
 *   col 0 -> judul
 *   col 1 -> [artis, " dot ", album, " dot ", "4:02"]
 *   col 2 -> "333M plays"  (diabaikan)
 *
 * Artis dan album dikenali dari pageType pada navigationEndpoint sehingga
 * urutan kolom boleh berubah; posisi hanya dipakai sebagai cadangan.
 */
function parseItem(item: Json): Track | null {
  const videoId = extractVideoId(item);
  if (!videoId) return null;

  const columns = (item["flexColumns"] as Json[] | undefined) ?? [];
  const title = joinRuns(runsOf(columns[0])).trim();
  if (!title) return null;

  const subtitleRuns = runsOf(columns[1]);

  const artists: string[] = [];
  let album: string | null = null;
  let durationMs = 0;
  const plain: string[] = [];

  for (const run of subtitleRuns) {
    const text = (run.text ?? "").trim();
    if (!text || text === "•") continue;

    if (DURATION_RE.test(text)) {
      durationMs = parseDurationToMs(text);
      continue;
    }

    const pageType = pageTypeOf(run);
    if (pageType === "MUSIC_PAGE_TYPE_ARTIST") {
      artists.push(text);
    } else if (pageType === "MUSIC_PAGE_TYPE_ALBUM") {
      album = text;
    } else {
      plain.push(text);
    }
  }

  // Cadangan untuk hasil tanpa metadata endpoint (mis. hasil tipe video):
  // posisi pertama dianggap artis, kedua dianggap album.
  if (artists.length === 0 && plain.length > 0) artists.push(plain[0]);
  if (!album && plain.length > 1) album = plain[1];

  return {
    videoId,
    title,
    artist: artists.join(", "),
    album,
    durationMs,
    thumbnailUrl: extractThumbnail(item),
  };
}

/* ------------------------------------------------------------------ */
/* API publik                                                          */
/* ------------------------------------------------------------------ */

export class YtMusicError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "YtMusicError";
  }
}

/** Mencari lagu di YouTube Music. Hasil sudah dibatasi tipe songs. */
export async function searchSongs(query: string, limit = 25): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const body = {
    context: {
      client: {
        clientName: "WEB_REMIX",
        clientVersion:
          process.env.YTMUSIC_CLIENT_VERSION || DEFAULT_CLIENT_VERSION,
        hl: "en", // hl=en memberi durasi "4:02"; locale lain memberi "4.02"
        gl: "ID",
      },
    },
    query: trimmed,
    params: PARAMS_SONGS_ONLY,
  };

  const res = await fetch(INNERTUBE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": UA,
      Origin: "https://music.youtube.com",
      Referer: "https://music.youtube.com/",
      "Accept-Language": "en-US,en;q=0.9",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new YtMusicError(
      `YouTube Music menolak permintaan pencarian (HTTP ${res.status}). ` +
        "Jika ini berulang, coba perbarui YTMUSIC_CLIENT_VERSION.",
      res.status,
    );
  }

  const json = (await res.json()) as Json;

  const seen = new Set<string>();
  const tracks: Track[] = [];

  for (const item of collectByKey(json, "musicResponsiveListItemRenderer")) {
    const track = parseItem(item);
    if (!track || seen.has(track.videoId)) continue;
    seen.add(track.videoId);
    tracks.push(track);
    if (tracks.length >= limit) break;
  }

  return tracks;
}
