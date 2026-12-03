"use client";

import { GenreChips } from "./GenreChips";
import { Shelf, ShelfSkeleton } from "./Shelf";
import { TrackCard } from "./TrackCard";
import type { TopTrack } from "@/hooks/useRecommendations";
import type { Track } from "@/lib/types";

type Props = {
  top: TopTrack[];
  topError: string | null;
  radio: Track[];
  radioError: string | null;
  loading: boolean;
  /** Judul lagu yang menjadi bibit radio, untuk judul raknya. */
  seedTitle: string | null;
  pendingVideoIds: Set<string>;
  onAdd: (track: Track) => void;
  /** Mengisi kotak pencarian — dipakai oleh chip genre. */
  onSearch: (query: string) => void;
};

/**
 * Beranda saat kotak pencarian kosong.
 *
 * Rak mendatar bergaya YouTube Music. Rak yang tidak punya data tidak dirender
 * sama sekali — rak kosong berjudul lebih buruk daripada tidak ada raknya.
 */
export function HomeRecommendations({
  top,
  topError,
  radio,
  radioError,
  loading,
  seedTitle,
  pendingVideoIds,
  onAdd,
  onSearch,
}: Props) {
  return (
    <div className="space-y-10 pb-4">
      {loading && top.length === 0 && radio.length === 0 && <ShelfSkeleton />}

      {topError && (
        <p className="rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-surface)] px-3 py-2 text-xs leading-relaxed text-[var(--color-accent)]">
          {topError}
        </p>
      )}

      {top.length > 0 && (
        <Shelf title="Sering diputar di kantor">
          {top.map((track) => (
            <TrackCard
              key={track.videoId}
              track={track}
              note={`${track.playCount}x diputar`}
              pending={pendingVideoIds.has(track.videoId)}
              onAdd={onAdd}
            />
          ))}
        </Shelf>
      )}

      {radio.length > 0 && (
        <Shelf
          title={seedTitle ? `Mirip dengan "${seedTitle}"` : "Mungkin kamu suka"}
        >
          {radio.map((track) => (
            <TrackCard
              key={track.videoId}
              track={track}
              pending={pendingVideoIds.has(track.videoId)}
              onAdd={onAdd}
            />
          ))}
        </Shelf>
      )}

      {/*
       * Kegagalan radio TIDAK ditampilkan sebagai peringatan merah. Radio
       * hanyalah pelengkap, dan di room yang belum ada lagu aktif memang tidak
       * ada bibitnya — menuliskan itu sebagai error akan membuat keadaan normal
       * terlihat seperti kerusakan.
       */}
      {radioError && radio.length === 0 && (
        <p className="text-xs text-[var(--color-muted)]">
          Rekomendasi belum bisa dimuat sekarang.
        </p>
      )}

      {/*
       * Chip genre SELALU ditampilkan, bukan hanya saat rak lain kosong.
       *
       * Di referensi, "Jenis musik & suasana" memang ada di beranda bersama rak
       * lainnya. Dan sebagai titik awal pencarian ia tetap berguna walau riwayat
       * sudah terisi — room yang bosan dengan lagunya sendiri justru yang paling
       * butuh.
       */}
      <GenreChips onSelect={onSearch} />
    </div>
  );
}
