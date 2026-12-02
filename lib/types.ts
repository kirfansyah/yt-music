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
export type RoomState = {
  room_id: string;
  current_item_id: string | null;
  is_playing: boolean;
  position_ms: number;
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

export type ControlAction =
  | { action: "play" }
  | { action: "pause" }
  | { action: "seek"; positionMs: number }
  | { action: "skip"; expectedVersion?: number }
  | { action: "prev" };
