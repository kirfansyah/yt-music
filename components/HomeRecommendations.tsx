"use client";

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
  /** Mengisi kotak pencarian — dipakai oleh chip genre di room baru. */
  onSearch: (query: string) => void;
};

/**
 * Saran genre untuk room yang belum punya riwayat apa pun.
 *
 * Tanpa ini, beranda room baru akan benar-benar kosong: belum ada lagu yang
 * pernah diputar, dan tanpa lagu aktif tidak ada bibit untuk radio.
 */
const GENRE_CHIPS = [
  "Pop Indonesia",
  "Akustik",
  "Lagu kerja",
  "Dangdut koplo",
  "Lo-fi",
  "Rock Indonesia",
];

/**
 * Beranda saat kotak pencarian kosong.
 *
 * Dua rak mendatar bergaya YouTube Music. Rak yang tidak punya data tidak
 * dirender sama sekali — rak kosong berjudul lebih buruk daripada tidak ada
 * raknya.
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
  const nothingToShow =
    !loading && top.length === 0 && radio.length === 0 && !topError;

  return (
    <div className="space-y-8 pb-4">
      {loading && top.length === 0 && <ShelfSkeleton />}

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

      {(nothingToShow || top.length === 0) && (
        <section>
          <h2 className="mb-3 text-sm font-semibold">Mulai dari sini</h2>
          <p className="mb-3 text-xs leading-relaxed text-[var(--color-muted)]">
            Belum ada lagu yang pernah diputar di room ini. Pilih salah satu
            untuk mulai mencari.
          </p>
          <div className="flex flex-wrap gap-2">
            {GENRE_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => onSearch(chip)}
                className="rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-1.5 text-xs font-medium transition hover:border-[var(--color-accent)] hover:text-[var(--color-accent)]"
              >
                {chip}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * Satu rak mendatar.
 *
 * `min-w-0` pada pembungkus itu WAJIB, bukan hiasan. Rak yang bisa digulir
 * mendatar adalah penyebab klasik seluruh halaman meluber ke samping: tanpa
 * ini, lebar isi rak akan mendorong lebar induknya dan di layar 360px seluruh
 * halaman jadi bisa digulir ke kanan. Pelajaran yang sama sudah muncul di
 * header.
 */
function Shelf({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0">
      <h2 className="mb-3 truncate text-sm font-semibold">{title}</h2>
      <ul className="flex snap-x gap-4 overflow-x-auto pb-2 [scrollbar-width:thin]">
        {children}
      </ul>
    </section>
  );
}

function ShelfSkeleton() {
  return (
    <section className="min-w-0">
      <div className="mb-3 h-4 w-40 animate-pulse rounded bg-[var(--color-surface-2)]" />
      <ul className="flex gap-4 overflow-hidden pb-2">
        {Array.from({ length: 6 }).map((_, index) => (
          <li key={index} className="w-[150px] flex-none">
            <div className="aspect-square w-full animate-pulse rounded-xl bg-[var(--color-surface-2)]" />
            <div className="mt-2 h-3 w-4/5 animate-pulse rounded bg-[var(--color-surface-2)]" />
            <div className="mt-1.5 h-2.5 w-3/5 animate-pulse rounded bg-[var(--color-surface-2)]" />
          </li>
        ))}
      </ul>
    </section>
  );
}
