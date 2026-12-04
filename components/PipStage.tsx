"use client";

import { useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { NextIcon, PauseIcon, PlayIcon, PrevIcon } from "./Icons";

type Props = {
  /** Jendela mengapung tempat isi ini dirender lewat portal. */
  pipWindow: Window;
  title: string | null;
  artist: string | null;
  isPlaying: boolean;
  /** Hanya pengatur yang boleh mengubah pemutaran untuk seluruh room. */
  isAdmin: boolean;
  /** Browser belum memberi izin audio di jendela ini. */
  audioBlocked: boolean;
  onEnableAudio: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  /**
   * Dipanggil saat wadah player di dalam jendela ini siap dipakai, dan dengan
   * `null` saat wadahnya hilang. RoomApp yang memindahkan playernya ke sana.
   */
  onHostReady: (host: HTMLElement | null) => void;
};

/**
 * Isi jendela mengapung: video, judul, dan kendali pemutaran.
 *
 * Videonya TIDAK dirender langsung di dokumen jendela ini, melainkan di dalam
 * iframe ke /pip.html. Itu syarat, bukan lapisan tambahan: dokumen jendela PiP
 * ber-URL about:blank, dan YouTube menolak embed dari sana dengan error 153
 * ("embedder tidak dikenali") — terukur di harness, bukan dugaan. /pip.html
 * punya URL sungguhan dan satu origin dengan aplikasi, jadi YouTube menerimanya.
 *
 * Karena satu origin, halaman ini tetap bisa menjangkau isinya lewat
 * contentWindow, dan engine membangun playernya di situ.
 */
export function PipStage({
  pipWindow,
  title,
  artist,
  isPlaying,
  isAdmin,
  audioBlocked,
  onEnableAudio,
  onTogglePlay,
  onNext,
  onPrev,
  onHostReady,
}: Props) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  // Disimpan di ref supaya efek di bawah tidak perlu bergantung padanya:
  // wadahnya cukup diserahkan sekali, saat iframe-nya selesai dimuat.
  const onHostReadyRef = useRef(onHostReady);
  onHostReadyRef.current = onHostReady;

  const pasangHost = useCallback(() => {
    const doc = frameRef.current?.contentWindow?.document ?? null;
    onHostReadyRef.current(doc?.getElementById("mount") ?? null);
  }, []);

  useEffect(() => {
    return () => {
      // Wadahnya ikut lenyap bersama jendela ini, jadi playernya harus
      // dipulangkan sebelum React melepas iframe-nya.
      onHostReadyRef.current(null);
    };
  }, []);

  const kendali = (
    <div className="flex items-center justify-center gap-3">
      <button
        type="button"
        title="Sebelumnya"
        onClick={onPrev}
        className="rounded-full p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
      >
        <PrevIcon className="h-4 w-4" />
      </button>

      <button
        type="button"
        title={isPlaying ? "Jeda untuk semua" : "Putar untuk semua"}
        onClick={onTogglePlay}
        className="grid h-9 w-9 place-items-center rounded-full bg-[var(--color-text)] text-[var(--color-bg)] transition hover:scale-105"
      >
        {isPlaying ? (
          <PauseIcon className="h-4 w-4" />
        ) : (
          <PlayIcon className="h-4 w-4" />
        )}
      </button>

      <button
        type="button"
        title="Lagu berikutnya"
        onClick={onNext}
        className="rounded-full p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
      >
        <NextIcon className="h-4 w-4" />
      </button>
    </div>
  );

  return createPortal(
    <div className="flex h-dvh w-full flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
      <div className="relative w-full flex-1 bg-black">
        <iframe
          ref={frameRef}
          src="/pip.html"
          title="Pemutar mengapung"
          onLoad={pasangHost}
          className="h-full w-full border-0"
        />

        {/*
          Izin audio di jendela BARU.

          Kalau browser memblokir autoplay di sini, engine membisukan diri agar
          PC ini tetap mengikuti posisi room. Tanpa lapisan ini, video
          mengapungnya bisu dan tidak ada satu pun cara memperbaikinya dari
          jendela ini — bilah "klik untuk mendengarkan" yang biasa ada di
          halaman utama tidak terlihat dari sini.
        */}
        {audioBlocked && (
          <button
            type="button"
            onClick={onEnableAudio}
            className="absolute inset-0 grid place-items-center bg-black/70 text-sm font-medium text-white"
          >
            Klik untuk mendengarkan
          </button>
        )}
      </div>

      <div className="flex-none px-3 py-2">
        <p className="mb-1.5 truncate text-center text-xs">
          {title ?? "Tidak ada lagu"}
          {artist ? (
            <span className="text-[var(--color-muted)]"> · {artist}</span>
          ) : null}
        </p>

        {/*
          Aturan wewenangnya SAMA dengan player bar: kendali pemutaran mengubah
          apa yang didengar satu ruangan, jadi hanya pengatur yang melihatnya.
          Ditulis ulang di sini, bukan aturan baru.
        */}
        {isAdmin ? (
          kendali
        ) : (
          <p className="text-center text-[10px] text-[var(--color-muted)]">
            kontrol dipegang pengatur
          </p>
        )}
      </div>
    </div>,
    pipWindow.document.body,
  );
}
