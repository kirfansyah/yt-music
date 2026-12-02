"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import { getClientId } from "@/lib/nickname";
import type { Participant } from "@/lib/types";

/**
 * Daftar pendengar di room, plus pemilihan "conductor".
 *
 * Kenapa perlu conductor: Vercel tidak punya proses yang hidup terus, jadi
 * tidak ada yang bisa memajukan antrean saat sebuah lagu habis. Pekerjaan itu
 * diserahkan ke salah satu browser. Yang dipilih adalah peserta dengan
 * joinedAt terkecil, dengan clientId sebagai pemutus seri.
 *
 * Catatan soal joinedAt: nilainya berasal dari Date.now() milik tiap PC, yang
 * bisa saling selisih. Itu tidak jadi masalah di sini — yang dibutuhkan bukan
 * urutan bergabung yang benar secara absolut, melainkan agar SEMUA klien
 * sampai pada kesimpulan yang sama tentang siapa conductornya. Karena angka
 * itu dibagikan lewat presence, semua klien menghitung pemenang yang sama.
 *
 * Kalaupun untuk sesaat ada dua klien yang merasa jadi conductor (misalnya
 * saat presence sedang menyatu), pemeriksaan versi di /advance tetap menjamin
 * antrean hanya maju satu langkah.
 */
export function usePresence(roomId: string, nickname: string | null) {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [connected, setConnected] = useState(false);

  const clientId = useMemo(
    () => (typeof window === "undefined" ? "" : getClientId()),
    [],
  );
  /**
   * Waktu bergabung, ditetapkan sekali saat effect pertama berjalan.
   *
   * Sebelumnya memakai `useRef(Date.now())`, tetapi argumen useRef dievaluasi
   * pada SETIAP render — jadi `Date.now()` dipanggil berulang di dalam fase
   * render, padahal nilainya hanya dipakai yang pertama. Memanggil fungsi tak-
   * murni selama render juga tidak aman saat React merender ulang secara
   * spekulatif. Menetapkannya di dalam effect menghilangkan keduanya.
   */
  const joinedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (!nickname || !clientId) return;

    joinedAtRef.current ??= Date.now();
    const joinedAt = joinedAtRef.current;

    const channel = getSupabaseBrowser().channel(`room-presence:${roomId}`, {
      config: { presence: { key: clientId } },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const flat = Object.values(channel.presenceState())
          .flat()
          .map((raw) => raw as unknown as Participant)
          .filter((p) => typeof p?.clientId === "string");

        // Hilangkan duplikat per clientId (bisa muncul sesaat saat reconnect).
        const unique = new Map<string, Participant>();
        for (const p of flat) {
          const existing = unique.get(p.clientId);
          if (!existing || p.joinedAt < existing.joinedAt) {
            unique.set(p.clientId, p);
          }
        }

        setParticipants(
          [...unique.values()].sort((a, b) =>
            a.joinedAt === b.joinedAt
              ? a.clientId.localeCompare(b.clientId)
              : a.joinedAt - b.joinedAt,
          ),
        );
      })
      .subscribe(async (status) => {
        if (status !== "SUBSCRIBED") {
          setConnected(false);
          return;
        }
        setConnected(true);
        await channel.track({
          clientId,
          nickname,
          joinedAt,
        } satisfies Participant);
      });

    return () => {
      void getSupabaseBrowser().removeChannel(channel);
    };
  }, [roomId, nickname, clientId]);

  const isConductor =
    participants.length > 0 && participants[0].clientId === clientId;

  return { participants, isConductor, connected, clientId };
}
