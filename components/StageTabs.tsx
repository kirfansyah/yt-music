"use client";

import { HomeIcon, LyricsIcon, PipIcon, TvIcon } from "./Icons";
import type { StageMode } from "@/lib/nickname";

type Props = {
  mode: StageMode;
  onModeChange: (mode: StageMode) => void;
  /** Video dan Lirik hanya bisa dipilih bila ada lagu aktif. */
  hasTrack: boolean;
  /** Judul lagu, ditampilkan di samping saklar saat mode video. */
  title: string | null;
  artist: string | null;
  /** Document Picture-in-Picture tersedia di browser ini. */
  pipSupported: boolean;
  /** Jendela mengapung sedang terbuka. */
  pipOpen: boolean;
  onPipToggle: () => void;
};

/**
 * Saklar Beranda | Video | Lirik di atas area utama.
 *
 * Komponen ini SENGAJA tidak merender playernya sendiri. Node host milik
 * YouTube dirender terpisah di RoomApp dan TIDAK PERNAH berpindah di DOM —
 * memindahkan sebuah <iframe> membuat browser memuat ulang isinya, sehingga
 * lagunya mulai dari nol setiap kali mode diganti. Yang berubah hanya kelas
 * CSS host itu.
 *
 * Jadi di sini hanya ada saklarnya dan dua kendali di sampingnya; slot
 * videonya adalah host itu sendiri.
 */
export function StageTabs({
  mode,
  onModeChange,
  hasTrack,
  title,
  artist,
  pipSupported,
  pipOpen,
  onPipToggle,
}: Props) {
  const tab = (value: StageMode, label: string, icon: React.ReactNode) => {
    const active = mode === value;

    /*
     * Beranda selalu bisa dipilih; Video dan Lirik tidak punya isi sebelum ada
     * lagu aktif. Dinonaktifkan, bukan disembunyikan, supaya saklarnya tidak
     * berubah lebar setiap kali lagu mulai dan berhenti.
     */
    const disabled = value !== "home" && !hasTrack;

    return (
      <button
        type="button"
        disabled={disabled}
        aria-pressed={active}
        onClick={() => onModeChange(value)}
        title={disabled ? "Belum ada lagu yang diputar" : `Tampilkan ${label}`}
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
    <div className="mb-3 flex flex-wrap items-center gap-x-1 gap-y-1.5">
      <div className="flex flex-none items-center gap-1 rounded-full bg-[var(--color-surface-2)] p-1">
        {tab("home", "Beranda", <HomeIcon className="h-3.5 w-3.5" />)}
        {tab("video", "Video", <TvIcon className="h-3.5 w-3.5" />)}
        {tab("lyrics", "Lirik", <LyricsIcon className="h-3.5 w-3.5" />)}
      </div>

      {mode === "video" && title && (
        <p className="order-last ml-1 w-full min-w-0 truncate text-xs text-[var(--color-muted)] sm:order-none sm:ml-2 sm:w-auto sm:flex-1">
          {title}
          {artist ? ` · ${artist}` : ""}
        </p>
      )}

      {/*
        Jendela mengapung — picture-in-picture buatan sendiri.

        Tampil di SEMUA mode, bukan hanya Video: membaca lirik di layar sambil
        videonya mengapung adalah kombinasi yang wajar, dan menyembunyikan
        tombolnya di mode lain hanya memaksa orang bolak-balik ke tab Video.

        Disembunyikan sepenuhnya kalau browsernya tidak punya Document
        Picture-in-Picture (Firefox, Safari). Tombol yang pasti gagal lebih
        buruk daripada tidak ada tombol.
      */}
      {pipSupported && hasTrack && (
        <button
          type="button"
          onClick={onPipToggle}
          aria-pressed={pipOpen}
          title={
            pipOpen
              ? "Kembalikan video ke halaman ini"
              : "Buka video di jendela mengapung"
          }
          className={`flex flex-none items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium transition ${
            pipOpen
              ? "bg-[var(--color-accent)] text-white hover:brightness-110"
              : "bg-[var(--color-surface-2)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
          }`}
        >
          <PipIcon className="h-3.5 w-3.5" />
          {pipOpen ? "Kembalikan video" : "Jendela mengapung"}
        </button>
      )}
    </div>
  );
}
