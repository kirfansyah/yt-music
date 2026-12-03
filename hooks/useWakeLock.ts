"use client";

import { useEffect, useRef } from "react";

/**
 * Menahan layar agar tidak tidur selagi musik diputar.
 *
 * KENAPA INI YANG DIKERJAKAN, bukan pemutaran latar sungguhan:
 *
 * Embed YouTube MENJEDA DIRINYA SENDIRI begitu halaman tersembunyi — ia
 * memantau Page Visibility API dan berhenti atas kemauannya sendiri. Itu
 * dipasang YouTube dengan sengaja supaya pemutaran latar di HP hanya untuk
 * pelanggan Premium, dan tidak ada cara andal melawannya dari luar iframe.
 *
 * Tetapi penyebab tersering musik berhenti di kantor BUKAN orang berpindah
 * aplikasi, melainkan HP yang ditaruh di meja lalu layarnya mati sendiri.
 * Wake lock menyelesaikan persis kasus itu: selama layar menyala, halaman tetap
 * terlihat, dan embed tidak punya alasan menjeda.
 *
 * Dua hal yang menentukan bentuk hook ini:
 *
 * 1. Browser MELEPAS wake lock sendiri begitu halaman tersembunyi, dan tidak
 *    mengembalikannya saat halaman terlihat lagi. Jadi ia harus diminta ULANG
 *    pada `visibilitychange`. Tanpa itu, wake lock hanya bekerja sampai pertama
 *    kali layar terkunci — persis kasus yang ingin diatasi.
 *
 * 2. Hanya diminta SELAGI MEMUTAR. Menahan layar saat lagu dijeda hanya
 *    menghabiskan baterai tanpa guna, dan di HP itu terasa.
 */

/** Bentuk minimal yang dipakai; tidak semua browser punya tipenya. */
type Sentinel = { released: boolean; release: () => Promise<void> };

type WakeLockNavigator = Navigator & {
  wakeLock?: { request: (type: "screen") => Promise<Sentinel> };
};

export function useWakeLock(active: boolean): void {
  const sentinelRef = useRef<Sentinel | null>(null);

  useEffect(() => {
    if (typeof navigator === "undefined") return;

    const api = (navigator as WakeLockNavigator).wakeLock;

    /*
     * Browser tanpa Wake Lock API (Safari lama, sebagian peramban bawaan HP)
     * dibiarkan DIAM, bukan dianggap error. Ini pelengkap: tanpanya aplikasi
     * tetap berjalan persis seperti sebelumnya, hanya layarnya bisa tidur.
     */
    if (!api) return;

    let cancelled = false;

    const release = async () => {
      const sentinel = sentinelRef.current;
      sentinelRef.current = null;
      if (!sentinel || sentinel.released) return;
      try {
        await sentinel.release();
      } catch {
        // Bisa sudah dilepas browser lebih dulu. Bukan kegagalan.
      }
    };

    const acquire = async () => {
      // Permintaan ditolak browser bila halaman tidak terlihat, jadi tidak ada
      // gunanya mencoba — dan percobaannya akan melempar.
      if (document.visibilityState !== "visible") return;
      if (sentinelRef.current && !sentinelRef.current.released) return;

      try {
        const sentinel = await api.request("screen");
        if (cancelled) {
          void sentinel.release().catch(() => {});
          return;
        }
        sentinelRef.current = sentinel;
      } catch {
        /*
         * Penolakan itu hal biasa: baterai lemah, mode hemat daya, atau
         * kebijakan perangkat. Didiamkan — memberi pesan kesalahan untuk
         * sesuatu yang hanya menahan layar justru membingungkan.
         */
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible" && active) void acquire();
    };

    if (active) void acquire();
    else void release();

    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void release();
    };
  }, [active]);
}
