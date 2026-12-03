import type { LyricLine, Lyrics, Track } from "./types";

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

/** Versi client InnerTube, bisa diperbarui lewat env tanpa ubah kode. */
function ytmusicClientVersion(): string {
  return process.env.YTMUSIC_CLIENT_VERSION || DEFAULT_CLIENT_VERSION;
}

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
        clientVersion: ytmusicClientVersion(),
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

/* ------------------------------------------------------------------ */
/* Lirik                                                              */
/* ------------------------------------------------------------------ */

const INNERTUBE_NEXT_URL =
  "https://music.youtube.com/youtubei/v1/next?prettyPrint=false";
const INNERTUBE_BROWSE_URL =
  "https://music.youtube.com/youtubei/v1/browse?prettyPrint=false";

/**
 * Client yang memberi lirik BERSINKRON WAKTU.
 *
 * Terverifikasi langsung: `WEB_REMIX` hanya mengembalikan teks utuh
 * (`timedLyricsData` kosong), sementara `IOS_MUSIC` mengembalikan 40 baris
 * ber-`cueRange` lengkap dengan startTimeMilliseconds/endTimeMilliseconds.
 * Karena posisi pemutaran di aplikasi ini sudah disinkronkan ke clock server,
 * baris yang menyala otomatis sama di semua PC.
 */
const IOS_MUSIC_CLIENT = { clientName: "IOS_MUSIC", clientVersion: "7.14.2" };

function innertubeBody(
  client: { clientName: string; clientVersion: string },
  extra: Json,
): Json {
  return {
    context: { client: { ...client, hl: "en", gl: "ID" } },
    ...extra,
  };
}

async function innertubePost(url: string, body: Json): Promise<Json | null> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": UA,
      Origin: "https://music.youtube.com",
      Referer: "https://music.youtube.com/",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  if (!res.ok) return null;
  return (await res.json()) as Json;
}

/**
 * Mencari browseId tab "Lyrics" untuk sebuah lagu.
 *
 * browseId-nya TIDAK bisa diturunkan dari videoId (bentuknya `MPLYt_...` dengan
 * akhiran yang tidak berhubungan), jadi langkah ini memang perlu satu panggilan
 * tersendiri. Hasil akhirnya di-cache di edge, sehingga satu lagu cukup sekali
 * untuk semua PC.
 */
async function findLyricsBrowseId(videoId: string): Promise<string | null> {
  const json = await innertubePost(
    INNERTUBE_NEXT_URL,
    innertubeBody(
      { clientName: "WEB_REMIX", clientVersion: ytmusicClientVersion() },
      { videoId, playlistId: `RDAMVM${videoId}`, isAudioOnly: true },
    ),
  );
  if (!json) return null;

  for (const tab of collectByKey(json, "tabRenderer")) {
    const browseId = (
      (tab["endpoint"] as Json | undefined)?.["browseEndpoint"] as
        | Json
        | undefined
    )?.["browseId"];

    if (typeof browseId === "string" && browseId.startsWith("MPLY")) {
      return browseId;
    }
  }
  return null;
}

function extractSource(json: Json): string | null {
  for (const key of ["sourceMessage", "footer"]) {
    for (const node of collectByKey(json, key)) {
      const runs = (node as Json)["runs"] as { text?: string }[] | undefined;
      if (runs) {
        const text = runs.map((r) => r.text ?? "").join("").trim();
        if (text) return text;
      }
    }
  }

  // IOS_MUSIC menaruh atribusi sebagai string biasa, bukan objek runs.
  const walk = (node: unknown): string | null => {
    if (typeof node === "string") return null;
    if (Array.isArray(node)) {
      for (const child of node) {
        const hit = walk(child);
        if (hit) return hit;
      }
      return null;
    }
    if (node && typeof node === "object") {
      const obj = node as Json;
      const direct = obj["sourceMessage"];
      if (typeof direct === "string" && direct.trim()) return direct.trim();
      for (const value of Object.values(obj)) {
        const hit = walk(value);
        if (hit) return hit;
      }
    }
    return null;
  };

  return walk(json);
}

/**
 * Membaca baris bertimestamp dari respons client IOS_MUSIC.
 *
 * Tidak memakai collectByKey karena helper itu hanya mengumpulkan nilai
 * bertipe objek, sedangkan `timedLyricsData` adalah ARRAY — jadi pohonnya
 * ditelusuri sendiri di sini.
 */
export function parseTimedLyrics(json: Json): LyricLine[] {
  const lines: LyricLine[] = [];

  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    if (!node || typeof node !== "object") return;

    const obj = node as Json;
    const timed = obj["timedLyricsData"];

    if (Array.isArray(timed)) {
      for (const entry of timed as Json[]) {
        const cue = entry["cueRange"] as Json | undefined;
        const text = entry["lyricLine"];
        const startMs = Number(cue?.["startTimeMilliseconds"]);
        const endMs = Number(cue?.["endTimeMilliseconds"]);

        if (
          typeof text === "string" &&
          Number.isFinite(startMs) &&
          Number.isFinite(endMs)
        ) {
          lines.push({ startMs, endMs, text });
        }
      }
    }

    for (const value of Object.values(obj)) walk(value);
  };

  walk(json);

  // Urutkan demi aman: pencarian biner di lib/lyrics.ts mengandalkan urutan.
  lines.sort((a, b) => a.startMs - b.startMs);
  return lines;
}

/** Membaca lirik teks utuh dari respons client WEB_REMIX. */
export function parsePlainLyrics(json: Json): string | null {
  for (const shelf of collectByKey(json, "musicDescriptionShelfRenderer")) {
    const description = shelf["description"] as Json | undefined;
    const runs = description?.["runs"] as { text?: string }[] | undefined;
    if (!runs) continue;

    const text = runs.map((r) => r.text ?? "").join("").trim();
    if (text) return text;
  }
  return null;
}

/**
 * Mengambil lirik sebuah lagu.
 *
 * Mencoba lirik bersinkron lebih dulu, lalu jatuh ke teks utuh. Mengembalikan
 * null bila lagunya memang tidak punya lirik — itu hal yang biasa, bukan error.
 */
export async function fetchLyrics(videoId: string): Promise<Lyrics | null> {
  const browseId = await findLyricsBrowseId(videoId);
  if (!browseId) return null;

  // 1) Lirik bersinkron.
  const timedJson = await innertubePost(
    INNERTUBE_BROWSE_URL,
    innertubeBody(IOS_MUSIC_CLIENT, { browseId }),
  );

  if (timedJson) {
    const lines = parseTimedLyrics(timedJson);
    if (lines.length > 0) {
      return {
        videoId,
        lines,
        plainText: null,
        source: extractSource(timedJson),
      };
    }
  }

  // 2) Teks utuh tanpa penanda waktu.
  const plainJson = await innertubePost(
    INNERTUBE_BROWSE_URL,
    innertubeBody(
      { clientName: "WEB_REMIX", clientVersion: ytmusicClientVersion() },
      { browseId },
    ),
  );
  if (!plainJson) return null;

  const plainText = parsePlainLyrics(plainJson);
  if (!plainText) return null;

  return {
    videoId,
    lines: [],
    plainText,
    source: extractSource(plainJson),
  };
}

/* ------------------------------------------------------------------ */
/* Radio — lagu yang mirip dengan sebuah lagu                          */
/* ------------------------------------------------------------------ */

/**
 * Membaca satu playlistPanelVideoRenderer menjadi Track.
 *
 * Bentuknya BERBEDA dari hasil pencarian: tidak ada flexColumns, melainkan
 * `title`, `longBylineText`, dan `lengthText` sebagai field terpisah. Jadi
 * `parseItem` tidak bisa dipakai di sini meski keluarannya sama.
 *
 * Bentuk yang terverifikasi langsung dari respons /next:
 *   title         -> { runs: [{ text: "Jatuh Suka" }] }
 *   longBylineText-> [artis(pageType ARTIST), " • ", album(ALBUM), " • ", "2022"]
 *   lengthText    -> { runs: [{ text: "3:55" }] }
 *   thumbnail     -> thumbnails terbesar 544x544
 */
function parsePanelItem(item: Json): Track | null {
  const videoId = item["videoId"];
  if (typeof videoId !== "string" || !videoId) return null;

  const titleRuns =
    ((item["title"] as Json | undefined)?.["runs"] as Run[] | undefined) ?? [];
  const title = joinRuns(titleRuns).trim();
  if (!title) return null;

  const bylineRuns =
    ((item["longBylineText"] as Json | undefined)?.["runs"] as
      | Run[]
      | undefined) ?? [];

  const artists: string[] = [];
  let album: string | null = null;
  const plain: string[] = [];

  for (const run of bylineRuns) {
    const text = (run.text ?? "").trim();
    if (!text || text === "•") continue;

    const pageType = pageTypeOf(run);
    if (pageType === "MUSIC_PAGE_TYPE_ARTIST") artists.push(text);
    else if (pageType === "MUSIC_PAGE_TYPE_ALBUM") album = text;
    else plain.push(text);
  }

  // Hanya artis yang punya cadangan posisional. Album TIDAK: run tanpa
  // pageType di sini biasanya tahun rilis ("2022"), dan menampilkan "2022"
  // sebagai nama album lebih buruk daripada tidak menampilkan album.
  if (artists.length === 0 && plain.length > 0) artists.push(plain[0]);

  const lengthRuns =
    ((item["lengthText"] as Json | undefined)?.["runs"] as Run[] | undefined) ??
    [];
  const lengthText = joinRuns(lengthRuns).trim();

  const thumbs = (
    ((item["thumbnail"] as Json | undefined)?.["thumbnails"] as
      | Json[]
      | undefined) ?? []
  ).filter((t) => typeof t["url"] === "string");

  const best =
    thumbs.length > 0
      ? thumbs.reduce((a, b) =>
          ((b["width"] as number) ?? 0) > ((a["width"] as number) ?? 0) ? b : a,
        )
      : null;

  return {
    videoId,
    title,
    artist: artists.join(", "),
    album,
    durationMs: DURATION_RE.test(lengthText)
      ? parseDurationToMs(lengthText)
      : 0,
    thumbnailUrl: best ? upscaleThumbnail(best["url"] as string) : null,
  };
}

/**
 * Lagu-lagu yang mirip dengan `videoId`, dari radio YT Music.
 *
 * `RDAMVM` + videoId adalah id playlist radio untuk sebuah lagu; endpoint
 * /next mengembalikan panel antreannya. Lagu bibitnya sendiri selalu berada di
 * posisi pertama dan dibuang dari hasil — menampilkan lagu yang sedang diputar
 * sebagai "mirip dengan lagu ini" tidak ada gunanya.
 *
 * Mengembalikan daftar kosong (bukan melempar) bila YouTube tidak menjawab:
 * rekomendasi adalah pelengkap, dan beranda tidak boleh rusak karena rak
 * tambahan gagal dimuat.
 */
export async function fetchRadio(
  videoId: string,
  limit = 20,
): Promise<Track[]> {
  if (!videoId) return [];

  const json = await innertubePost(
    INNERTUBE_NEXT_URL,
    innertubeBody(
      { clientName: "WEB_REMIX", clientVersion: ytmusicClientVersion() },
      { videoId, playlistId: `RDAMVM${videoId}`, isAudioOnly: true },
    ),
  );
  if (!json) return [];

  const seen = new Set<string>([videoId]);
  const tracks: Track[] = [];

  for (const item of collectByKey(json, "playlistPanelVideoRenderer")) {
    const track = parsePanelItem(item);
    if (!track || seen.has(track.videoId)) continue;
    seen.add(track.videoId);
    tracks.push(track);
    if (tracks.length >= limit) break;
  }

  return tracks;
}
