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

export async function deletePlaylist(playlistId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("playlists")
    .delete()
    .eq("id", playlistId);
  if (error) throw error;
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

export async function removeTrackFromPlaylist(itemId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("playlist_items")
    .delete()
    .eq("id", itemId);
  if (error) throw error;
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
