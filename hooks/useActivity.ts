"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import type { ActivityEntry } from "@/lib/types";

/** Hanya 50 terbaru: tabelnya tumbuh terus, tampilannya tidak perlu. */
const LIMIT = 50;

/**
 * Riwayat aksi di room.
 *
 * Dibaca langsung dari Supabase dan berlangganan INSERT, sejalan dengan
 * useRoomState: baca langsung dari browser, tulis lewat route handler.
 *
 * Kesalahan query disimpan ke state, tidak ditelan.
 */
export function useActivity(roomId: string) {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { data, error: queryError } = await getSupabaseBrowser()
      .from("activity_log")
      .select("*")
      .eq("room_id", roomId)
      .order("created_at", { ascending: false })
      .limit(LIMIT);

    if (queryError) {
      // Tabelnya mungkin belum ada karena migration belum dijalankan. Pesannya
      // disampaikan apa adanya, bukan ditelan — menyembunyikannya akan membuat
      // panel ini terlihat "memang kosong".
      setError(`Gagal memuat riwayat: ${queryError.message}`);
      setLoading(false);
      return;
    }

    setError(null);
    setEntries((data ?? []) as ActivityEntry[]);
    setLoading(false);
  }, [roomId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const supabase = getSupabaseBrowser();

    const channel = supabase
      .channel(`activity-db:${roomId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "activity_log",
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          const entry = payload.new as ActivityEntry | null;
          if (!entry?.id) return;
          // Disisipkan langsung, tanpa memuat ulang seluruh daftar: entri baru
          // selalu yang terbaru, jadi cukup ditaruh di depan.
          setEntries((prev) => [entry, ...prev].slice(0, LIMIT));
        },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void refresh();
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, refresh]);

  return { entries, loading, error };
}
