/** Satu lagu hasil pencarian YouTube Music. */
export type Track = {
  videoId: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number;
  thumbnailUrl: string | null;
};

/** Baris tabel queue_items. */
export type QueueItem = {
  id: string;
  room_id: string;
  video_id: string;
  title: string;
  artist: string;
  album: string | null;
  duration_ms: number;
  thumbnail_url: string | null;
  added_by: string;
  /** clientId penambah lagu — dipakai untuk aturan "hapus lagu sendiri". */
  added_by_client_id: string | null;
  sort_order: number;
  played_at: string | null;
  unplayable: boolean;
  created_at: string;
};

/**
 * Baris tabel room_state — sumber kebenaran tunggal untuk pemutaran.
 *
 * updated_at ditulis dari Node runtime (bukan now() Postgres) agar satu
 * domain clock dengan /api/time. Lihat komentar di migration 0001.
 */
/**
 * Mode ulangi, berlaku SE-ROOM.
 *
 *   off -> antrean habis ya berhenti
 *   all -> lagu terakhir habis, antrean mulai lagi dari atas
 *   one -> lagu yang sama diputar terus, antrean tidak tersentuh
 */
export type RepeatMode = "off" | "all" | "one";

export const REPEAT_MODES: readonly RepeatMode[] = ["off", "all", "one"];

export type RoomState = {
  room_id: string;
  current_item_id: string | null;
  is_playing: boolean;
  position_ms: number;
  repeat_mode: RepeatMode;
  updated_at: string;
  version: number;
};

export type Playlist = {
  id: string;
  room_id: string;
  name: string;
  created_by: string;
  created_at: string;
};

export type PlaylistItem = {
  id: string;
  playlist_id: string;
  video_id: string;
  title: string;
  artist: string;
  album: string | null;
  duration_ms: number;
  thumbnail_url: string | null;
  sort_order: number;
  created_at: string;
};

/** Peserta room, dibawa lewat Supabase Presence. */
export type Participant = {
  clientId: string;
  nickname: string;
  joinedAt: number;
};

/**
 * Aksi kontrol pemutaran.
 *
 * `actor` adalah nama yang dideklarasikan klien, dipakai HANYA untuk riwayat
 * aksi. Wewenangnya sendiri ditentukan cookie pengatur, bukan field ini.
 */
export type ControlAction = { actor?: string } & (
  | { action: "play" }
  | { action: "pause" }
  | { action: "seek"; positionMs: number }
  | { action: "skip"; expectedVersion?: number }
  | { action: "prev" }
  | { action: "repeat"; mode: RepeatMode }
);

/** Baris tabel activity_log. */
export type ActivityEntry = {
  id: number;
  room_id: string;
  /** Nama yang dideklarasikan klien — tidak diverifikasi. */
  actor: string;
  /** Diverifikasi server dari cookie. Ini yang boleh dipercaya. */
  is_admin: boolean;
  action: string;
  detail: string | null;
  created_at: string;
};

/** Satu baris lirik bersinkron waktu. */
export type LyricLine = {
  startMs: number;
  endMs: number;
  text: string;
};

/**
 * Lirik sebuah lagu.
 *
 * `lines` berisi baris bertimestamp bila tersedia. Kalau kosong tetapi
 * `plainText` terisi, berarti lagunya hanya punya lirik tanpa penanda waktu —
 * ditampilkan utuh tanpa sorotan.
 */
export type Lyrics = {
  videoId: string;
  lines: LyricLine[];
  plainText: string | null;
  /** Atribusi dari penyedia, mis. "Source: LyricFind". Wajib ditampilkan. */
  source: string | null;
};
