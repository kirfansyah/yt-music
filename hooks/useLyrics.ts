"use client";

import { useEffect, useState } from "react";
import type { Lyrics } from "@/lib/types";

type State = {
  lyrics: Lyrics | null;
  loading: boolean;
  /** null berarti "lagu ini memang tidak punya lirik", bukan kegagalan. */
  error: string | null;
};

/**
 * Mengambil lirik untuk sebuah lagu.
 *
 * Hasilnya di-cache di edge (lihat app/api/lyrics/route.ts), jadi memanggil ini
 * dari 30 PC untuk lagu yang sama tetap satu kali kerja di server.
 */
export function useLyrics(videoId: string | null, enabled: boolean) {
  const [state, setState] = useState<State>({
    lyrics: null,
    loading: false,
    error: null,
  });

  useEffect(() => {
    if (!enabled || !videoId) {
      setState({ lyrics: null, loading: false, error: null });
      return;
    }

    const controller = new AbortController();
    setState({ lyrics: null, loading: true, error: null });

    void (async () => {
      try {
        const res = await fetch(
          `/api/lyrics?videoId=${encodeURIComponent(videoId)}`,
          { signal: controller.signal },
        );
        const payload = (await res.json()) as {
          lyrics?: Lyrics | null;
          error?: string;
        };

        if (!res.ok) throw new Error(payload.error ?? `HTTP ${res.status}`);

        setState({
          lyrics: payload.lyrics ?? null,
          loading: false,
          error: null,
        });
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") return;
        setState({
          lyrics: null,
          loading: false,
          error:
            e instanceof Error ? e.message : "Gagal mengambil lirik.",
        });
      }
    })();

    return () => controller.abort();
  }, [videoId, enabled]);

  return state;
}
