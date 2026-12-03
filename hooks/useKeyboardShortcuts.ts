"use client";

import { useEffect } from "react";

type Handlers = {
  /** Hanya dipanggil bila pemakainya pengatur — lihat `canControl`. */
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekBy: (deltaMs: number) => void;
  onToggleMute: () => void;
  onToggleLyrics: () => void;
  onFocusSearch: () => void;
  /**
   * Wewenang pengatur room ini.
   *
   * Pintasan yang mengubah pemutaran bersama tidak dikirim sama sekali bila
   * false. Server tetap menolaknya juga — ini hanya menghindari permintaan yang
   * sudah pasti 403, bukan kontrol akses.
   */
  canControl: boolean;
  /** Dimatikan selama ada dialog terbuka. */
  enabled: boolean;
};

const SEEK_STEP_MS = 5000;

/**
 * Apakah fokus sedang berada di tempat orang mengetik.
 *
 * Ini syarat, bukan kehalusan: tanpa pemeriksaan ini, menekan spasi saat
 * mengetik di kotak pencarian akan MENJEDA MUSIK SATU KANTOR alih-alih
 * menyisipkan spasi — dan yang mengetik tidak akan mengerti kenapa.
 *
 * `isContentEditable` ikut diperiksa karena elemen seperti itu juga menerima
 * ketikan walau bukan input maupun textarea.
 */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;

  return false;
}

/**
 * Pintasan keyboard untuk pemutaran.
 *
 * Dipasang di window, bukan pada elemen tertentu: pintasan harus bekerja tanpa
 * perlu mengklik area tertentu lebih dulu.
 */
export function useKeyboardShortcuts(handlers: Handlers): void {
  useEffect(() => {
    if (!handlers.enabled) return;

    const onKey = (event: KeyboardEvent) => {
      // Jangan pernah membajak kombinasi milik sistem atau browser
      // (Ctrl+F, Cmd+R, dan sejenisnya).
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      // "/" memfokuskan pencarian, jadi ia justru harus bekerja saat TIDAK
      // sedang mengetik — dan tidak boleh bekerja saat sedang mengetik, karena
      // garis miring adalah karakter yang sah dalam judul lagu.
      if (isTyping(event.target)) return;

      switch (event.key) {
        case " ":
        case "k":
        case "K":
          if (!handlers.canControl) return;
          // Spasi menggulirkan halaman secara bawaan; itu harus dicegah, kalau
          // tidak setiap jeda ikut melompatkan tampilan.
          event.preventDefault();
          handlers.onTogglePlay();
          return;

        case "ArrowRight":
          if (!handlers.canControl) return;
          event.preventDefault();
          handlers.onSeekBy(SEEK_STEP_MS);
          return;

        case "ArrowLeft":
          if (!handlers.canControl) return;
          event.preventDefault();
          handlers.onSeekBy(-SEEK_STEP_MS);
          return;

        case "n":
        case "N":
          if (!handlers.canControl) return;
          handlers.onNext();
          return;

        case "p":
        case "P":
          if (!handlers.canControl) return;
          handlers.onPrev();
          return;

        // Mute bersifat LOKAL per PC, jadi terbuka untuk semua orang — tidak
        // mengubah apa pun yang didengar orang lain.
        case "m":
        case "M":
          handlers.onToggleMute();
          return;

        case "l":
        case "L":
          handlers.onToggleLyrics();
          return;

        case "/":
          event.preventDefault();
          handlers.onFocusSearch();
          return;

        default:
          return;
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handlers]);
}
