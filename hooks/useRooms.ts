"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseBrowser } from "@/lib/supabase/client";

export type RoomSummary = {
  id: string;
  name: string;
  createdBy: string;
  /** PENANDA, bukan PIN-nya. Hanya untuk ikon gembok. */
  hasPin: boolean;
  /** Lagu yang belum diputar di room itu. */
  upNextCount: number;
};

type Row = {
  id: string;
  name: string;
  created_by?: string | null;
  has_pin?: boolean | null;
};

/**
 * Daftar room yang ada.
 *
 * Dibaca LANGSUNG dari Supabase dengan anon key, sejalan dengan jalur baca
 * lainnya di aplikasi ini: browser -> Supabase, Vercel tidak dilewati.
 *
 * Yang dibaca di sini aman untuk anon: id, nama, pembuat, dan penanda has_pin.
 * PIN-nya sendiri ada di `app_settings` yang service_role-only, dan memang
 * tidak pernah ikut terbaca dari sini.
 *
 * Kesalahan query SELALU disimpan ke state. Daftar kosong karena gagal dimuat
 * harus bisa dibedakan dari benar-benar belum ada room.
 */
export function useRooms() {
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const supabase = getSupabaseBrowser();

    const { data, error: queryError } = await supabase
      .from("rooms")
      .select("id, name, created_by, has_pin")
      .order("created_at", { ascending: true });

    if (queryError) {
      /*
       * Kolom created_by dan has_pin baru ditambahkan migration terakhir.
       * Database yang belum dijalankan ulang akan menolak select-nya, dan
       * daftar room menjadi kosong total — padahal room-nya ada. Jadi di sini
       * dicoba ulang tanpa kolom baru, bukan langsung menyerah.
       */
      const { data: fallback, error: fallbackError } = await supabase
        .from("rooms")
        .select("id, name")
        .order("created_at", { ascending: true });

      if (fallbackError) {
        setError(`Gagal memuat daftar room: ${queryError.message}`);
        setLoading(false);
        return;
      }

      console.warn(
        "[useRooms] Kolom created_by/has_pin belum ada — jalankan ulang " +
          "supabase/migrations/0001_init.sql. Ikon gembok tidak akan tampil.",
      );
      setError(null);
      setRooms(
        ((fallback ?? []) as Row[]).map((row) => ({
          id: row.id,
          name: row.name,
          createdBy: "anon",
          hasPin: false,
          upNextCount: 0,
        })),
      );
      setLoading(false);
      return;
    }

    const rows = (data ?? []) as Row[];

    /*
     * Jumlah lagu menunggu diambil dalam SATU query untuk semua room, bukan
     * satu query per room. Dengan 30 PC yang membuka daftar ini, pola
     * per-room akan mengalikan jumlah permintaan tanpa alasan.
     */
    const counts = new Map<string, number>();
    const { data: queueRows } = await supabase
      .from("queue_items")
      .select("room_id")
      .is("played_at", null);

    for (const row of (queueRows ?? []) as { room_id: string }[]) {
      counts.set(row.room_id, (counts.get(row.room_id) ?? 0) + 1);
    }

    setError(null);
    setRooms(
      rows.map((row) => ({
        id: row.id,
        name: row.name,
        createdBy: row.created_by ?? "anon",
        hasPin: row.has_pin ?? false,
        upNextCount: counts.get(row.id) ?? 0,
      })),
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /**
   * Berlangganan perubahan daftar room.
   *
   * Sebelumnya hook ini TIDAK berlangganan apa pun — satu-satunya hook yang
   * terlewat, sementara usePlaylists, useRoomState, dan useActivity semuanya
   * punya. Akibatnya room yang dihapus atau diganti namanya tetap tampil di
   * pemindah room dan di /room pada PC lain sampai halamannya dimuat ulang.
   * Datanya sudah benar di database; yang basi hanya tampilannya.
   *
   * Tanpa filter room: daftar ini memang tentang semua room.
   */
  useEffect(() => {
    const supabase = getSupabaseBrowser();

    const channel = supabase
      .channel("rooms-db")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms" },
        () => void refresh(),
      )
      .subscribe((status) => {
        // Setelah koneksi pulih, bisa ada perubahan yang terlewat.
        if (status === "SUBSCRIBED") void refresh();
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  return { rooms, loading, error, refresh };
}
