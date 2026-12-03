"use client";

import { useEffect, useRef } from "react";

type Engine = {
  play: () => void;
  getState: () => number;
};

type Args = {
  engine: Engine;
  /** Siap dan sudah bergabung — di luar itu tidak ada yang perlu dilanjutkan. */
  active: boolean;
  /** Menurut state room, lagu ini seharusnya berjalan. */
  shouldPlay: boolean;
};

/**
 * Mencoba melanjutkan pemutaran setelah halaman tersembunyi — upaya terbaik.
 *
 * YANG PERLU JELAS SEJAK AWAL: hasilnya TIDAK BISA DIJAMIN, dan sebabnya di
 * luar kode ini.
 *
 * Embed YouTube MENJEDA DIRINYA SENDIRI begitu halaman tersembunyi. Itu
 * perilaku YouTube, dipasang dengan sengaja supaya pemutaran latar di ponsel
 * hanya untuk pelanggan Premium. Satu-satunya lever yang tersisa dari luar
 * iframe adalah menyuruhnya jalan lagi sesudahnya.
 *
 * Tiga hal yang menentukan bentuk hook ini:
 *
 * 1. JANGAN panggil seketika. Panggilan yang dikirim bersamaan dengan
 *    visibilitychange bisa mendarat selagi embed masih MENYELESAIKAN jeda-nya
 *    sendiri, lalu tertimpa — ini sebab kegagalan yang paling sering
 *    dilaporkan. Jadi percobaan pertama ditunda.
 *
 * 2. Diulang beberapa kali dengan jeda menaik, lalu BERHENTI. Perulangan tanpa
 *    batas pada halaman yang memang tidak bisa dibangunkan hanya menahan
 *    baterai.
 *
 * 3. Begitu percobaan pertama berhasil, sisanya aman: Chrome memperlambat
 *    timer halaman yang SENYAP, tapi halaman yang sedang mengeluarkan suara
 *    dikecualikan.
 *
 * APA YANG AKAN DAN TIDAK AKAN TERJADI:
 *   - Android (Chrome/Edge): sering berhasil. Inilah yang disasar.
 *   - iPhone (semua browser di iOS): tidak akan berhasil. iOS menghentikan
 *     audio iframe lintas-origin di latar, dan tidak ada jalan memintanya
 *     kembali.
 *   - Browser DITUTUP (bukan minimize): tidak mungkin di perangkat mana pun —
 *     halamannya sudah tidak ada. Tidak ada teknologi web yang bisa.
 */

/** Jeda tiap percobaan, dalam milidetik. */
const PERCOBAAN_MS = [300, 700, 1500, 3000, 5000];

/** Nilai PlayerState.PLAYING dari IFrame API. */
const PLAYING = 1;

export function useBackgroundResume({ engine, active, shouldPlay }: Args): void {
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Dibaca di dalam timer, bukan ditangkap saat efek dibuat: state room bisa
  // berubah menjadi "jeda" selagi percobaan masih berjalan.
  const shouldPlayRef = useRef(shouldPlay);
  shouldPlayRef.current = shouldPlay;

  useEffect(() => {
    if (!active) return;

    const batalkan = () => {
      for (const t of timersRef.current) clearTimeout(t);
      timersRef.current = [];
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        // Sudah terlihat lagi: percobaan latar tidak relevan, dan
        // useSyncedPlayback sudah menangani penyusulan posisinya.
        batalkan();
        return;
      }

      if (!shouldPlayRef.current) return;
      batalkan();

      for (const jeda of PERCOBAAN_MS) {
        const timer = setTimeout(() => {
          // Keadaan diperiksa ulang SAAT timer menyala, bukan saat dijadwalkan.
          if (document.visibilityState === "visible") return;
          if (!shouldPlayRef.current) return;

          try {
            if (engine.getState() !== PLAYING) engine.play();
          } catch {
            // Player bisa sudah dibongkar; percobaan berikutnya akan berhenti
            // sendiri lewat pemeriksaan di atas.
          }
        }, jeda);

        timersRef.current.push(timer);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      batalkan();
    };
  }, [active, engine]);
}
