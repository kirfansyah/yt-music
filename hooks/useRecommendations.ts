"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import type { Track } from "@/lib/types";

/** Satu lagu yang sering diputar, beserta jumlah pemutarannya. */
export type TopTrack = Track & { playCount: number };

type RpcRow = {
  video_id: string;
  title: string;
  artist: string | null;
  album: string | null;
  duration_ms: number | null;
  thumbnail_url: string | null;
  play_count: number;
};

/**
 * Dua sumber rekomendasi beranda.
 *
 * "Sering diputar" dibaca LANGSUNG dari Supabase lewat RPC, sejalan dengan
 * jalur baca lainnya di aplikasi ini: browser -> Supabase, tanpa melewati
 * Vercel. Agregatnya dihitung di database (fungsi `top_played_tracks`), bukan
 * dengan menarik seluruh riwayat pemutaran ke setiap PC.
 *
 * "Radio" lewat /api/recommendations, karena itu memanggil InnerTube dan
 * jawabannya perlu di-cache di edge — 30 PC mendengar lagu yang sama.
 *
 * Kesalahan SELALU disimpan ke state, tidak pernah ditelan: rak yang kosong
 * karena gagal dimuat harus bisa dibedakan dari rak yang memang belum ada
 * datanya.
 */
export function useRecommendations(roomId: string, seedVideoId: string | null) {
  const [top, setTop] = useState<TopTrack[]>([]);
  const [topError, setTopError] = useState<string | null>(null);
  const [radio, setRadio] = useState<Track[]>([]);
  const [radioError, setRadioError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadTop = useCallback(async () => {
    const { data, error } = await getSupabaseBrowser().rpc(
      "top_played_tracks",
      { p_room_id: roomId, p_limit: 12 },
    );

    if (error) {
      // Pesannya menyebut migration, karena inilah penyebab yang jauh paling
      // mungkin: fungsinya baru, jadi database yang belum dijalankan ulang
      // akan menjawab "function does not exist".
      setTopError(
        `Gagal memuat lagu sering diputar: ${error.message}. ` +
          "Jalankan ulang supabase/migrations/0001_init.sql bila fungsinya belum ada.",
      );
      return;
    }

    setTopError(null);
    setTop(
      ((data ?? []) as RpcRow[]).map((row) => ({
        videoId: row.video_id,
        title: row.title,
        artist: row.artist ?? "",
        album: row.album,
        durationMs: row.duration_ms ?? 0,
        thumbnailUrl: row.thumbnail_url,
        playCount: Number(row.play_count) || 0,
      })),
    );
  }, [roomId]);

  useEffect(() => {
    let cancelled = false;

    setLoading(true);
    void (async () => {
      await loadTop();
      if (!cancelled) setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [loadTop]);

  useEffect(() => {
    if (!seedVideoId) {
      setRadio([]);
      setRadioError(null);
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const res = await fetch(
          `/api/recommendations?seed=${encodeURIComponent(seedVideoId)}`,
        );
        const json = (await res.json()) as {
          tracks?: Track[];
          error?: string;
        };
        if (cancelled) return;

        if (!res.ok) {
          setRadioError(json.error ?? "Gagal memuat rekomendasi.");
          setRadio([]);
          return;
        }
        setRadioError(null);
        setRadio(json.tracks ?? []);
      } catch {
        if (!cancelled) {
          setRadioError("Gagal memuat rekomendasi.");
          setRadio([]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [seedVideoId]);

  return { top, topError, radio, radioError, loading, refreshTop: loadTop };
}
