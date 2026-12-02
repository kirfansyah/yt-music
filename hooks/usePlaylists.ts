"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import type { Playlist, PlaylistItem } from "@/lib/types";

export type PlaylistWithCount = Playlist & { itemCount: number };

/**
 * Playlist tersimpan milik room.
 *
 * Dibaca langsung dari Supabase (sejalan dengan useRoomState). Playlist jarang
 * berubah, jadi tidak perlu berlangganan realtime — daftar dimuat ulang setelah
 * setiap perubahan yang dilakukan dari sini.
 *
 * Kesalahan query SELALU disimpan ke state `error`, tidak pernah ditelan.
 * Versi sebelumnya hanya `return` saat gagal, sehingga daftar tetap kosong dan
 * panel menampilkan "Belum ada playlist" — tidak bisa dibedakan dari benar-benar
 * kosong. Itu membuat masalah apa pun di sini tidak meninggalkan jejak sama
 * sekali, dan justru itulah yang menyulitkan saat fitur ini dilaporkan rusak.
 */
export function usePlaylists(roomId: string) {
  const [playlists, setPlaylists] = useState<PlaylistWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { data: rows, error: queryError } = await getSupabaseBrowser()
      .from("playlists")
      .select("*, playlist_items(count)")
      .eq("room_id", roomId)
      .order("created_at", { ascending: true });

    if (queryError) {
      setError(`Gagal memuat playlist: ${queryError.message}`);
      setLoading(false);
      return;
    }

    type Row = Playlist & { playlist_items?: { count: number }[] };

    setError(null);
    setPlaylists(
      ((rows ?? []) as Row[]).map((row) => ({
        ...row,
        itemCount: row.playlist_items?.[0]?.count ?? 0,
      })),
    );
    setLoading(false);
  }, [roomId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Isi sebuah playlist. Dipakai oleh tampilan detail di PlaylistPanel. */
  const loadItems = useCallback(
    async (
      playlistId: string,
    ): Promise<{ items: PlaylistItem[]; error: string | null }> => {
      const { data, error: queryError } = await getSupabaseBrowser()
        .from("playlist_items")
        .select("*")
        .eq("playlist_id", playlistId)
        .order("sort_order", { ascending: true });

      if (queryError) {
        return { items: [], error: `Gagal memuat isi playlist: ${queryError.message}` };
      }
      return { items: (data ?? []) as PlaylistItem[], error: null };
    },
    [],
  );

  return { playlists, loading, error, refresh, loadItems };
}
