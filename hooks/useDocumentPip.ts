"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Tipe minimal Document Picture-in-Picture.
 *
 * Ditulis sendiri, bukan lewat `declare global`, karena API ini belum ada di
 * lib.dom bawaan TypeScript. Alasannya sama dengan lib/youtube-iframe.ts: tidak
 * menambah dependensi tipe untuk bagian kecil API yang dipakai — dan tanpa
 * `declare global`, salah tulis di tempat lain tidak ikut lolos diam-diam.
 */
type DocumentPictureInPicture = {
  requestWindow(options?: {
    width?: number;
    height?: number;
  }): Promise<Window>;
  window: Window | null;
};

function getApi(): DocumentPictureInPicture | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    documentPictureInPicture?: DocumentPictureInPicture;
  };
  return w.documentPictureInPicture ?? null;
}

/**
 * Menyalin seluruh gaya dokumen utama ke jendela mengapung.
 *
 * Jendela itu dokumen kosong: tidak ada Tailwind, tidak ada variabel
 * `--color-*`. Tanpa penyalinan ini isinya tampil sebagai HTML telanjang.
 *
 * Dua jalur karena `cssRules` melempar SecurityError untuk stylesheet lintas
 * origin; untuk yang seperti itu dipasang <link> ke sumber aslinya.
 */
function salinGaya(target: Window): void {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const css = Array.from(sheet.cssRules)
        .map((rule) => rule.cssText)
        .join("");
      const style = target.document.createElement("style");
      style.textContent = css;
      target.document.head.append(style);
    } catch {
      if (!sheet.href) continue;
      const link = target.document.createElement("link");
      link.rel = "stylesheet";
      link.href = sheet.href;
      target.document.head.append(link);
    }
  }
}

/**
 * Jendela mengapung milik aplikasi ini.
 *
 * Dipakai sebagai pengganti picture-in-picture bawaan YouTube: videonya berada
 * di iframe lintas-origin, jadi halaman ini tidak bisa memanggil
 * requestPictureInPicture() sendiri, dan kontrol YouTube sengaja dimatikan
 * karena memunculkan indikator ganda.
 */
type Options = {
  /** Dipanggil saat browser menolak membuka jendela mengapung. */
  onRejected?: (message: string) => void;
};

export function useDocumentPip({ onRejected }: Options = {}) {
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [supported, setSupported] = useState(false);

  // Dibaca di effect, bukan saat render: `window` tidak ada di server, dan
  // membacanya saat render membuat HTML server berbeda dari hasil hidrasi.
  useEffect(() => {
    setSupported(getApi() !== null);
  }, []);

  const open = useCallback(async () => {
    const api = getApi();
    if (!api) return;

    try {
      const w = await api.requestWindow({ width: 420, height: 300 });
      w.document.title = "Musik kantor";
      w.document.body.style.cssText =
        "margin:0;background:#000;overflow:hidden";
      salinGaya(w);

      /*
       * `pagehide` dipakai, bukan `unload`: jendela PiP ditutup lewat tombol
       * silangnya sendiri, dan `unload` tidak dijamin menyala pada penutupan
       * seperti itu. Tanpa ini, state `pipWindow` tetap menunjuk jendela yang
       * sudah tidak ada dan playernya tidak pernah kembali ke halaman.
       */
      w.addEventListener("pagehide", () => setPipWindow(null), { once: true });

      setPipWindow(w);
    } catch {
      /*
       * Ditolak browser — mis. karena kliknya tidak terhitung sebagai gerakan
       * pengguna.
       *
       * DIBERITAHUKAN, tidak ditelan. Sebelumnya penolakan ini diam sama
       * sekali: tombolnya ditekan, tidak terjadi apa-apa, dan tidak ada satu
       * pun petunjuk kenapa. Terukur saat menelusuri bug ini — dan sempat
       * saya sangka aplikasinya yang rusak.
       */
      setPipWindow(null);
      onRejected?.("Browser menolak membuka jendela mengapung. Coba tekan lagi.");
    }
  }, [onRejected]);

  const close = useCallback(() => {
    const w = pipWindow ?? getApi()?.window ?? null;
    try {
      w?.close();
    } catch {
      // Sudah tertutup lebih dulu.
    }
    setPipWindow(null);
  }, [pipWindow]);

  // Tab utama ditutup/berpindah halaman -> jendela mengapungnya ikut ditutup,
  // supaya tidak tertinggal sebagai jendela yatim tanpa pengendali.
  useEffect(() => {
    if (!pipWindow) return;
    const tutup = () => {
      try {
        pipWindow.close();
      } catch {
        /* sudah tertutup */
      }
    };
    window.addEventListener("pagehide", tutup);
    return () => window.removeEventListener("pagehide", tutup);
  }, [pipWindow]);

  return { supported, pipWindow, open, close };
}
