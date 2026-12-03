"use client";

import { LyricsIcon, TvIcon } from "./Icons";
import type { StageMode } from "@/lib/nickname";

type Props = {
  mode: StageMode;
  onModeChange: (mode: StageMode) => void;
  /** Lirik hanya bisa dipilih bila ada lagu aktif. */
  hasTrack: boolean;
  /** Judul lagu, ditampilkan di bawah video. */
  title: string | null;
  artist: string | null;
};

/**
 * Saklar Video | Lirik di atas area utama.
 *
 * Komponen ini SENGAJA tidak merender playernya sendiri. Node host milik
 * YouTube dirender terpisah di RoomApp dan TIDAK PERNAH berpindah di DOM —
 * memindahkan sebuah <iframe> membuat browser memuat ulang isinya, sehingga
 * lagunya mulai dari nol setiap kali mode diganti. Yang berubah hanya kelas
 * CSS host itu.
 *
 * Jadi di sini hanya ada saklarnya dan keterangan lagunya; slot videonya
 * adalah host itu sendiri.
 */
export function VideoStage({
  mode,
  onModeChange,
  hasTrack,
  title,
  artist,
}: Props) {
  const tab = (value: StageMode, label: string, icon: React.ReactNode) => {
    const active = mode === value;
    const disabled = value === "lyrics" && !hasTrack;

    return (
      <button
        type="button"
        disabled={disabled}
        aria-pressed={active}
        onClick={() => onModeChange(value)}
        title={
          disabled ? "Belum ada lagu yang diputar" : `Tampilkan ${label}`
        }
        className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition disabled:opacity-40 ${
          active
            ? "bg-[var(--color-surface-hover)] text-[var(--color-text)]"
            : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
        }`}
      >
        {icon}
        {label}
      </button>
    );
  };

  return (
    <div className="mb-3 flex items-center gap-1 rounded-full bg-[var(--color-surface-2)] p-1">
      {tab("video", "Video", <TvIcon className="h-3.5 w-3.5" />)}
      {tab("lyrics", "Lirik", <LyricsIcon className="h-3.5 w-3.5" />)}

      {mode === "video" && title && (
        <p className="ml-2 min-w-0 flex-1 truncate pr-3 text-xs text-[var(--color-muted)]">
          {title}
          {artist ? ` · ${artist}` : ""}
        </p>
      )}
    </div>
  );
}
