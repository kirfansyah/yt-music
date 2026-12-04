"use client";

import { formatDuration } from "@/lib/format";
import {
  LyricsIcon,
  MutedIcon,
  QueueIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  RepeatIcon,
  RepeatOneIcon,
  VolumeIcon,
} from "../Icons";
import { AddToPlaylistButton } from "../AddToPlaylistButton";
import { trackFromQueueItem } from "@/lib/track";
import type { PlaylistWithCount } from "@/hooks/usePlaylists";
import type { QueueItem, RepeatMode, Track } from "@/lib/types";

type Props = {
  currentItem: QueueItem | null;
  isPlaying: boolean;
  positionMs: number;
  inAd: boolean;
  volume: number;
  muted: boolean;
  isConductor: boolean;
  listenerCount: number;
  /** Hanya pengatur yang boleh mengubah pemutaran untuk seluruh room. */
  isAdmin: boolean;
  /** Mode ulangi. SE-ROOM: semua PC melihat dan mendengar yang sama. */
  repeatMode: RepeatMode;
  onRepeatChange: (mode: RepeatMode) => void;
  playlists: PlaylistWithCount[];
  /** Membuka lirik layar penuh. Terbuka untuk semua, bukan aksi istimewa. */
  /** Lirik sedang terbuka — tombolnya menjadi saklar, bukan sekadar buka. */
  lyricsOpen: boolean;
  onOpenLyrics: () => void;
  /**
   * Membuka panel Antrean/Playlist/Aktivitas di ponsel.
   *
   * Di bawah breakpoint md panel sampingnya disembunyikan, jadi tanpa tombol
   * ini ketiga daftar itu tidak bisa dibuka sama sekali dari ponsel.
   */
  onOpenPanel: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (positionMs: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMuted: () => void;
  onAddToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  onCreatePlaylist: (name: string) => Promise<string | null>;
};

export function PlayerBar({
  currentItem,
  isPlaying,
  positionMs,
  inAd,
  volume,
  muted,
  isConductor,
  listenerCount,
  isAdmin,
  repeatMode,
  onRepeatChange,
  playlists,
  lyricsOpen,
  onOpenLyrics,
  onOpenPanel,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleMuted,
  onAddToPlaylist,
  onCreatePlaylist,
}: Props) {
  const durationMs = currentItem?.duration_ms ?? 0;
  const progress =
    durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;

  /*
   * Saklar tiga keadaan: mati -> ulangi antrean -> ulangi satu lagu -> mati.
   *
   * Ikonnya memakai lintasan panah yang sama di dua keadaan menyala, hanya
   * ditambah angka 1 — supaya berpindah mode tidak terlihat seperti menekan
   * tombol yang berbeda.
   */
  const REPEAT_BERIKUT: Record<RepeatMode, RepeatMode> = {
    off: "all",
    all: "one",
    one: "off",
  };
  const REPEAT_JUDUL: Record<RepeatMode, string> = {
    off: "Ulangi: mati — klik untuk mengulang antrean",
    all: "Ulangi antrean — klik untuk mengulang satu lagu",
    one: "Ulangi satu lagu — klik untuk mematikan",
  };

  const repeatIcon =
    repeatMode === "one" ? (
      <RepeatOneIcon className="h-4 w-4" />
    ) : (
      <RepeatIcon className="h-4 w-4" />
    );

  return (
    <footer className="flex-none border-t border-[var(--color-line)] bg-[var(--color-surface)]">
      {/* Progress: mencerminkan posisi room, dan menggesernya menggeser untuk semua. */}
      <div className="group/progress relative h-1.5 w-full bg-[var(--color-surface-3)] transition-[height] hover:h-2.5">
        <div
          className="h-full bg-[var(--color-accent)] transition-[width] duration-200 ease-linear"
          style={{ width: `${progress}%` }}
        />
        <input
          type="range"
          min={0}
          max={Math.max(1, durationMs)}
          value={Math.min(positionMs, durationMs)}
          disabled={!currentItem || !isAdmin}
          aria-label="Posisi lagu"
          onChange={(event) => onSeek(Number(event.target.value))}
          className="absolute inset-0 h-full w-full opacity-0 disabled:cursor-default"
        />
      </div>

      <div className="flex items-center gap-2 px-3 py-2.5 sm:gap-4 sm:px-4 sm:py-3">
        {/* Lagu aktif */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {currentItem?.thumbnail_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={currentItem.thumbnail_url}
              alt=""
              width={56}
              height={56}
              className="h-11 w-11 flex-none rounded-lg object-cover sm:h-14 sm:w-14"
            />
          ) : (
            <div className="h-11 w-11 flex-none rounded-lg bg-[var(--color-surface-2)] sm:h-14 sm:w-14" />
          )}

          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">
              {currentItem?.title ?? "Tidak ada lagu"}
            </p>
            <p className="truncate text-xs text-[var(--color-muted)]">
              {inAd ? (
                <span className="text-[var(--color-accent)]">
                  Iklan sedang diputar — otomatis menyusul setelah selesai
                </span>
              ) : currentItem ? (
                `${currentItem.artist} • oleh ${currentItem.added_by}`
              ) : (
                "Cari lagu lalu tambahkan ke antrean"
              )}
            </p>
          </div>

          {/*
            Menyimpan lagu yang SEDANG diputar — kebutuhan paling wajar
            ("lagu ini bagus, simpan") yang sebelumnya tidak mungkin dilakukan
            karena tombol playlist hanya ada di hasil pencarian.
          */}
          {isAdmin && currentItem && (
            <AddToPlaylistButton
              track={trackFromQueueItem(currentItem)}
              playlists={playlists}
              onAdd={onAddToPlaylist}
              onCreate={onCreatePlaylist}
              className="hidden flex-none rounded-full p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)] sm:block"
            />
          )}
        </div>

        {/*
          Kontrol — berlaku untuk seluruh room, jadi hanya pengatur.
          Non-pengatur tetap melihat lagu dan posisinya; yang hilang hanya
          kemampuan mengubahnya.
        */}
        {!isAdmin && (
          <div className="flex-none text-center text-xs leading-tight text-[var(--color-muted)]">
            <p className="tabular-nums">
              {formatDuration(positionMs)} / {formatDuration(durationMs)}
            </p>
            <p className="hidden text-[10px] sm:block">
              kontrol dipegang pengatur
            </p>
          </div>
        )}

        {/*
          Bukan pengatur tetap MELIHAT modenya, hanya tidak bisa mengubahnya.
          Mereka ikut mendengar akibatnya; menyembunyikannya hanya membuat
          antrean terlihat berperilaku aneh tanpa sebab yang kelihatan.
        */}
        {!isAdmin && repeatMode !== "off" && (
          <span
            title={
              repeatMode === "one"
                ? "Pengatur menyalakan ulangi satu lagu"
                : "Pengatur menyalakan ulangi antrean"
            }
            className="flex-none text-[var(--color-accent)]"
          >
            {repeatIcon}
          </span>
        )}

        <div
          className={`flex flex-none items-center gap-2 ${isAdmin ? "" : "hidden"}`}
        >
          <button
            type="button"
            title={REPEAT_JUDUL[repeatMode]}
            aria-pressed={repeatMode !== "off"}
            onClick={() => onRepeatChange(REPEAT_BERIKUT[repeatMode])}
            className={`rounded-full p-2 transition hover:bg-[var(--color-surface-2)] ${
              repeatMode === "off"
                ? "text-[var(--color-muted)] hover:text-[var(--color-text)]"
                : "text-[var(--color-accent)]"
            }`}
          >
            {repeatIcon}
          </button>

          <button
            type="button"
            title="Sebelumnya"
            onClick={onPrev}
            disabled={!currentItem}
            className="rounded-full p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)] disabled:opacity-30"
          >
            <PrevIcon />
          </button>

          <button
            type="button"
            title={isPlaying ? "Jeda untuk semua" : "Putar untuk semua"}
            onClick={onTogglePlay}
            disabled={!currentItem}
            className="grid h-11 w-11 place-items-center rounded-full bg-[var(--color-text)] text-[var(--color-bg)] transition hover:scale-105 disabled:opacity-30 disabled:hover:scale-100"
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
          </button>

          <button
            type="button"
            title="Lagu berikutnya"
            onClick={onNext}
            disabled={!currentItem}
            className="rounded-full p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)] disabled:opacity-30"
          >
            <NextIcon />
          </button>

          {/* Disembunyikan di bawah sm: jalur progres di atas bar sudah
              menunjukkan hal yang sama, dan di 360px teks ini justru yang
              mendorong tombol-tombol sampai bertindihan. */}
          <span className="ml-1 hidden text-xs tabular-nums text-[var(--color-muted)] sm:inline">
            {formatDuration(positionMs)} / {formatDuration(durationMs)}
          </span>
        </div>

        {/*
          Volume — LOKAL di komputer ini saja.

          `min-w-0` supaya bagian ini bisa menyusut dan tidak mendorong isi lain
          keluar layar, kesalahan yang sebelumnya terjadi di header.
        */}
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:gap-3">
          {/*
            Pembuka panel Antrean/Playlist/Aktivitas. Hanya di bawah md, karena
            dari md ke atas panel sampingnya sudah selalu terlihat.
          */}
          {/*
            Tombol lirik. Tersedia untuk SEMUA ORANG — melihat lirik tidak
            mengubah apa pun untuk orang lain.

            Ditaruh di kelompok KANAN, bukan di kelompok info lagu.
            Sebelumnya ia berada di dalam kelompok `flex-1 min-w-0` bersama
            sampul dan judul; di layar sempit kelompok itu menyusut sampai
            tombolnya menindih tombol pemutaran di sebelahnya.
          */}
          {currentItem && (
            <button
              type="button"
              onClick={onOpenLyrics}
              aria-pressed={lyricsOpen}
              title={lyricsOpen ? "Tutup lirik" : "Lihat lirik"}
              className={`flex-none rounded-full p-2 transition ${
                lyricsOpen
                  ? "bg-[var(--color-surface-3)] text-[var(--color-text)]"
                  : "text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
              }`}
            >
              <LyricsIcon className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenPanel}
            title="Antrean, playlist, aktivitas, chat"
            className="flex-none rounded-full p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)] md:hidden"
          >
            <QueueIcon className="h-5 w-5" />
          </button>

          <div className="hidden items-center gap-2 md:flex">
            <button
              type="button"
              title={muted ? "Suarakan" : "Bisukan (hanya di PC ini)"}
              onClick={onToggleMuted}
              className="rounded-full p-1.5 text-[var(--color-muted)] transition hover:text-[var(--color-text)]"
            >
              {muted ? <MutedIcon /> : <VolumeIcon />}
            </button>

            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              aria-label="Volume komputer ini"
              onChange={(event) => onVolumeChange(Number(event.target.value))}
              className="h-1 w-24 appearance-none rounded-full bg-[var(--color-surface-3)] accent-[var(--color-text)]"
            />
          </div>

          <div className="hidden text-right text-xs leading-tight text-[var(--color-muted)] lg:block">
            <p>{listenerCount} pendengar</p>
            {isConductor && (
              <p
                className="text-[10px]"
                title="Komputer ini yang memajukan antrean saat lagu habis"
              >
                pengatur antrean
              </p>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
