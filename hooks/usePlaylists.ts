"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import type { Playlist, PlaylistItem } from "@/lib/types";

export type PlaylistWithCount = Playlist & { itemCount: number };

/**
 * Playlist tersimpan milik room.
 *
 * Kesalahan query SELALU disimpan ke state `error`, tidak pernah ditelan.
 * Versi sebelumnya hanya `return` saat gagal, sehingga daftar tetap kosong dan
 * panel menampilkan "Belum ada playlist" — tidak bisa dibedakan dari benar-benar
 * kosong, dan masalah apa pun di sini jadi tidak meninggalkan jejak.
 */
export function usePlaylists(roomId: string) {
  const [playlists, setPlaylists] = useState<PlaylistWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /**
   * Naik satu setiap kali ada kabar perubahan playlist.
   *
   * Dibutuhkan karena tampilan isi playlist (PlaylistDetail) memuat datanya
   * sendiri lewat `loadItems`, bukan dari daftar di hook ini. Tanpa pemicu ini,
   * memperbaiki daftar playlist saja tidak akan membuat isi playlist yang
   * SEDANG TERBUKA ikut berubah — bug yang sama, satu lapis lebih dalam.
   */
  const [changeToken, setChangeToken] = useState(0);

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

  /**
   * Berlangganan perubahan playlist.
   *
   * Sebelumnya hook ini TIDAK berlangganan apa pun, dengan alasan "playlist
   * jarang berubah". Alasan itu salah: yang menentukan bukan seberapa sering
   * playlist berubah, melainkan SIAPA yang mengubahnya. `refresh()` hanya
   * dipanggil setelah perubahan yang dilakukan klien ini sendiri, sehingga
   * perubahan dari PC lain tidak pernah terlihat sampai halaman dimuat ulang.
   *
   * Catatan: `playlist_items` tidak punya kolom `room_id` — hanya `playlist_id`
   * — jadi langganannya tanpa filter room. Untuk satu kantor dengan satu room
   * ini tidak berdampak; kalau nanti room-nya banyak, setiap perubahan playlist
   * akan memicu pemuatan ulang di semua room.
   */
  useEffect(() => {
    const supabase = getSupabaseBrowser();

    const onChange = () => {
      setChangeToken((n) => n + 1);
      void refresh();
    };

    const channel = supabase
      .channel(`playlists-db:${roomId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "playlists",
          filter: `room_id=eq.${roomId}`,
        },
        onChange,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "playlist_items" },
        onChange,
      )
      .subscribe((status) => {
        // Setelah koneksi pulih, bisa ada perubahan yang terlewat.
        if (status === "SUBSCRIBED") onChange();
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, refresh]);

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
        return {
          items: [],
          error: `Gagal memuat isi playlist: ${queryError.message}`,
        };
      }
      return { items: (data ?? []) as PlaylistItem[], error: null };
    },
    [],
  );

  return { playlists, loading, error, refresh, loadItems, changeToken };
}
