"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import { computeInsertOrder } from "@/lib/sort-order";
import type { QueueItem, RoomState } from "@/lib/types";

/**
 * Berlangganan state + antrean sebuah room.
 *
 * Pembagian lalu lintas yang disengaja:
 *
 *   BACA  : browser -> Supabase LANGSUNG (anon key, dibatasi RLS select).
 *   TULIS : browser -> route handler Vercel -> Supabase (service role).
 *   KABAR : browser <- WebSocket Supabase.
 *
 * Akibatnya Vercel tidak pernah menahan koneksi terbuka dan tidak dipanggil
 * untuk pembacaan. Dengan 30 PC yang menyala sepanjang hari, inilah yang
 * membuat pemakaiannya tetap di dalam free tier — bukan pilihan gaya.
 */
export function useRoomState(roomId: string) {
  const [state, setState] = useState<RoomState | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Versi terakhir yang diketahui, dipakai untuk menolak payload realtime
  // yang datang terlambat dan akan memutar balik state ke keadaan lama.
  const latestVersionRef = useRef(-1);

  const applyState = useCallback((next: RoomState) => {
    if (next.version < latestVersionRef.current) return;
    latestVersionRef.current = next.version;
    setState(next);
  }, []);

  const refetchQueue = useCallback(async () => {
    const { data, error: queryError } = await getSupabaseBrowser()
      .from("queue_items")
      .select("*")
      .eq("room_id", roomId)
      .order("sort_order", { ascending: true });

    if (queryError) {
      setError(queryError.message);
      return;
    }
    setQueue((data ?? []) as QueueItem[]);
  }, [roomId]);

  const refetchState = useCallback(async () => {
    const { data, error: queryError } = await getSupabaseBrowser()
      .from("room_state")
      .select("*")
      .eq("room_id", roomId)
      .maybeSingle();

    if (queryError) {
      setError(queryError.message);
      return;
    }
    if (data) applyState(data as RoomState);
  }, [roomId, applyState]);

  /**
   * Menerapkan perpindahan urutan ke state LOKAL lebih dulu, sebelum server
   * menjawab.
   *
   * Tanpa ini, lagu yang baru digeser akan melompat balik ke posisi lamanya
   * selama ±100-300 ms sampai kabar realtime datang — dan lompatan itu terasa
   * seperti drag-and-drop-nya gagal.
   *
   * Rumus posisinya diambil dari lib/sort-order.ts, yang DIPAKAI BERSAMA dengan
   * server. Kalau rumusnya ditulis dua kali, urutan sementara di sini bisa
   * berbeda dari hasil akhir server dan lagu terlihat berpindah dua kali.
   */
  const reorderOptimistic = useCallback(
    (itemId: string, prevItemId: string | null, nextItemId: string | null) => {
      setQueue((prev) => {
        const orderOf = (id: string | null) =>
          id ? (prev.find((item) => item.id === id)?.sort_order ?? null) : null;

        const target = computeInsertOrder(orderOf(prevItemId), orderOf(nextItemId));

        // "renumber" berarti server perlu merapikan nomornya lebih dulu.
        // Lewati tampilan sementara dan biarkan hasil server yang menata —
        // kejadiannya langka, jadi tidak perlu diduplikasi di klien.
        if (target === null || target === "renumber") return prev;

        return prev
          .map((item) =>
            item.id === itemId ? { ...item, sort_order: target } : item,
          )
          .sort((a, b) => a.sort_order - b.sort_order);
      });
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    latestVersionRef.current = -1;

    async function bootstrap() {
      setLoading(true);
      setError(null);

      // Pemuatan pertama lewat API, bukan langsung ke Supabase, karena
      // endpoint ini sekaligus membuat baris room bila room-nya baru.
      try {
        const res = await fetch(`/api/room/${roomId}/queue`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const payload = (await res.json()) as {
          state: RoomState;
          queue: QueueItem[];
        };
        if (cancelled) return;

        applyState(payload.state);
        setQueue(payload.queue ?? []);
      } catch (e) {
        if (!cancelled) {
          setError(
            e instanceof Error
              ? `Gagal memuat room: ${e.message}`
              : "Gagal memuat room.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void bootstrap();

    const channel = getSupabaseBrowser()
      .channel(`room-db:${roomId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "room_state",
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          const next = payload.new as RoomState | null;
          if (next?.room_id) applyState(next);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "queue_items",
          filter: `room_id=eq.${roomId}`,
        },
        () => {
          // Payload perubahan antrean tidak dipakai langsung — memuat ulang
          // daftarnya lebih sederhana dan selalu menghasilkan urutan yang
          // benar, termasuk setelah penghapusan dan penataan ulang.
          void refetchQueue();
        },
      )
      .subscribe((status) => {
        // Setelah koneksi pulih, state bisa saja sudah berubah tanpa kita
        // dengar. Ambil ulang supaya tidak tertinggal di keadaan lama.
        if (status === "SUBSCRIBED") {
          void refetchState();
          void refetchQueue();
        }
      });

    return () => {
      cancelled = true;
      void getSupabaseBrowser().removeChannel(channel);
    };
  }, [roomId, applyState, refetchQueue, refetchState]);

  const currentItem =
    queue.find((item) => item.id === state?.current_item_id) ?? null;

  const upNext = queue.filter(
    (item) =>
      item.played_at === null && item.id !== state?.current_item_id,
  );

  const history = queue
    .filter((item) => item.played_at !== null)
    .sort((a, b) => (a.played_at! < b.played_at! ? 1 : -1));

  return {
    state,
    queue,
    currentItem,
    upNext,
    history,
    loading,
    error,
    refetchState,
    refetchQueue,
    reorderOptimistic,
  };
}
