"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import type { MessageKind } from "@/lib/stickers";

export type ChatMessage = {
  id: number;
  client_id: string | null;
  nickname: string;
  kind: MessageKind;
  body: string;
  created_at: string;
};

/** Berapa pesan yang ditampilkan. Server menyimpan 200 terakhir. */
const TAMPIL = 100;

/**
 * Pesan chat sebuah room.
 *
 * Dibaca LANGSUNG dari Supabase dengan anon key dan diperbarui lewat realtime,
 * mengikuti pola usePlaylists dan useActivity. Pengiriman tetap lewat route
 * handler (service role), sejalan dengan pembagian tugas di seluruh aplikasi:
 * baca langsung, tulis lewat server.
 *
 * Kesalahan query SELALU disimpan ke state. Chat kosong karena gagal dimuat
 * harus bisa dibedakan dari chat yang memang belum ada isinya.
 */
export function useChat(roomId: string) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { data, error: queryError } = await getSupabaseBrowser()
      .from("messages")
      .select("id, client_id, nickname, kind, body, created_at")
      .eq("room_id", roomId)
      .order("created_at", { ascending: false })
      .limit(TAMPIL);

    if (queryError) {
      setError(
        `Gagal memuat chat: ${queryError.message}. ` +
          "Jalankan ulang supabase/migrations/0001_init.sql bila tabel " +
          "messages belum ada.",
      );
      setLoading(false);
      return;
    }

    setError(null);
    // Dibalik: query mengambil yang terbaru dulu, tampilannya dari yang lama.
    setMessages(((data ?? []) as ChatMessage[]).slice().reverse());
    setLoading(false);
  }, [roomId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const supabase = getSupabaseBrowser();

    const channel = supabase
      .channel(`messages-db:${roomId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter: `room_id=eq.${roomId}`,
        },
        () => void refresh(),
      )
      .subscribe((status) => {
        // Setelah koneksi pulih, bisa ada pesan yang terlewat.
        if (status === "SUBSCRIBED") void refresh();
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, refresh]);

  return { messages, loading, error, refresh };
}
