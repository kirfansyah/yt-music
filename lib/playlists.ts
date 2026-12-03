import { getSupabaseAdmin } from "./supabase/server";
import { addToQueue } from "./room";
import type { PlaylistItem, Track } from "./types";

/** Playlist tersimpan: dibuat satu orang, bisa dimuat siapa pun di room. */

const SORT_STEP = 1000;

export async function createPlaylist(
  roomId: string,
  name: string,
  createdBy: string,
): Promise<{ id: string }> {
  const { data, error } = await getSupabaseAdmin()
    .from("playlists")
    .insert({ room_id: roomId, name, created_by: createdBy })
    .select("id")
    .single();

  if (error) throw error;
  return { id: data.id as string };
}

/**
 * Mengganti nama playlist. Mengembalikan nama LAMA dan BARU.
 *
 * Nama lama dikembalikan supaya riwayat aksi bisa berbunyi "Lama → Baru",
 * bukan sekadar "mengganti nama playlist" — tanpa nama lamanya, baris riwayat
 * tidak bisa dipakai menelusuri apa pun.
 */
export async function renamePlaylist(
  playlistId: string,
  name: string,
): Promise<{ from: string; to: string } | null> {
  const admin = getSupabaseAdmin();

  const { data: before, error: readError } = await admin
    .from("playlists")
    .select("name")
    .eq("id", playlistId)
    .maybeSingle();
  if (readError) throw readError;
  if (!before) return null;

  const { error } = await admin
    .from("playlists")
    .update({ name })
    .eq("id", playlistId);
  if (error) throw error;

  return { from: before.name as string, to: name };
}

/**
 * Menghapus playlist, dan mengembalikan namanya.
 *
 * Memakai `.delete().select()`, bukan membaca dulu lalu menghapus: satu
 * perjalanan ke database, dan tidak ada celah di mana barisnya sudah dihapus
 * orang lain di antara pembacaan dan penghapusan. Namanya dibutuhkan riwayat
 * aksi — "menghapus playlist" tanpa menyebut playlist mana tidak ada gunanya,
 * apalagi sejak siapa pun boleh menghapus.
 */
export async function deletePlaylist(
  playlistId: string,
): Promise<{ name: string } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("playlists")
    .delete()
    .eq("id", playlistId)
    .select("name")
    .maybeSingle();
  if (error) throw error;
  return data ? { name: data.name as string } : null;
}

export async function addTrackToPlaylist(
  playlistId: string,
  track: Track,
): Promise<void> {
  const admin = getSupabaseAdmin();

  const { data: last, error: lastError } = await admin
    .from("playlist_items")
    .select("sort_order")
    .eq("playlist_id", playlistId)
    .order("sort_order", { ascending: false })
    .limit(1);
  if (lastError) throw lastError;

  const sortOrder = ((last?.[0]?.sort_order as number) ?? 0) + SORT_STEP;

  const { error } = await admin.from("playlist_items").insert({
    playlist_id: playlistId,
    video_id: track.videoId,
    title: track.title,
    artist: track.artist,
    album: track.album,
    duration_ms: track.durationMs,
    thumbnail_url: track.thumbnailUrl,
    sort_order: sortOrder,
  });
  if (error) throw error;
}

/**
 * Mengeluarkan satu lagu dari playlist, dan mengembalikan judulnya.
 *
 * Judulnya dibutuhkan riwayat aksi. `.delete().select()` dipakai supaya
 * penghapusan dan pembacaan judul terjadi dalam satu perjalanan — membaca dulu
 * lalu menghapus menyisakan celah di mana barisnya bisa sudah hilang.
 */
export async function removeTrackFromPlaylist(
  itemId: string,
): Promise<{ title: string } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("playlist_items")
    .delete()
    .eq("id", itemId)
    .select("title")
    .maybeSingle();
  if (error) throw error;
  return data ? { title: data.title as string } : null;
}

/**
 * Memuat seluruh isi playlist ke antrean room.
 *
 * Ditambahkan berurutan, bukan paralel, supaya nomor urut (sort_order) yang
 * dihitung dari item terakhir tidak saling bertabrakan.
 */
export async function enqueuePlaylist(
  roomId: string,
  playlistId: string,
  addedBy: string,
  addedByClientId: string | null = null,
): Promise<number> {
  const { data, error } = await getSupabaseAdmin()
    .from("playlist_items")
    .select("*")
    .eq("playlist_id", playlistId)
    .order("sort_order", { ascending: true });
  if (error) throw error;

  const items = (data ?? []) as PlaylistItem[];

  for (const item of items) {
    await addToQueue(
      roomId,
      {
        videoId: item.video_id,
        title: item.title,
        artist: item.artist,
        album: item.album,
        durationMs: item.duration_ms,
        thumbnailUrl: item.thumbnail_url,
      },
      addedBy,
      addedByClientId,
    );
  }

  return items.length;
}
