"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useYouTubeEngine } from "./useYouTubeEngine";
import {
  decideCorrection,
  shouldAdvanceOnOverrun,
  isLikelyAd,
  targetPositionMs,
} from "@/lib/sync/engine";
import { PlayerState } from "@/lib/youtube-iframe";
import {
  getStoredMuted,
  getStoredVolume,
  storeMuted,
  storeVolume,
} from "@/lib/nickname";
import type { QueueItem, RoomState } from "@/lib/types";

/** Seberapa sering posisi dibandingkan dengan target server. */
const CORRECTION_INTERVAL_MS = 1000;

/** Seberapa sering angka posisi di UI diperbarui. */
const UI_TICK_MS = 250;

type Args = {
  roomId: string;
  state: RoomState | null;
  currentItem: QueueItem | null;
  serverNow: () => number;
  isConductor: boolean;
  /** Sudah menekan tombol Gabung — izin autoplay sudah didapat. */
  joined: boolean;
};

/**
 * Menjaga hidden YouTube player tetap selaras dengan state room.
 *
 * Seluruh pengambilan keputusan ada di lib/sync/engine.ts sebagai fungsi
 * murni; file ini hanya mengurus efek sampingnya (memuat video, seek, lapor
 * ke server) dan menyimpan hal-hal yang sifatnya lokal per PC.
 */
export function useSyncedPlayback({
  roomId,
  state,
  currentItem,
  serverNow,
  isConductor,
  joined,
}: Args) {
  /* --- nilai terkini dalam ref, supaya interval tidak perlu dibuat ulang --- */
  const stateRef = useRef(state);
  stateRef.current = state;

  const itemRef = useRef(currentItem);
  itemRef.current = currentItem;

  const isConductorRef = useRef(isConductor);
  isConductorRef.current = isConductor;

  const joinedRef = useRef(joined);
  joinedRef.current = joined;

  /* --- status internal mesin koreksi --- */
  const rateRef = useRef(1);
  const inAdRef = useRef(false);
  const loadedItemIdRef = useRef<string | null>(null);
  const advanceInFlightRef = useRef<number | null>(null);

  const [positionMs, setPositionMs] = useState(0);
  const [inAd, setInAd] = useState(false);

  /* --- volume & mute: lokal, tidak disinkronkan antar PC --- */
  const [volume, setVolumeState] = useState(70);
  const [muted, setMutedState] = useState(false);

  /* ------------------------------------------------------------------ */
  /* Lapor ke server                                                     */
  /* ------------------------------------------------------------------ */

  /**
   * Meminta antrean maju.
   *
   * Dijaga agar satu versi hanya diminta sekali per klien, lalu server masih
   * memeriksa versi lagi. Balasan 409 berarti klien lain sudah mendahului —
   * itu hasil normal, cukup diabaikan.
   */
  const requestAdvance = useCallback(
    async (version: number) => {
      if (advanceInFlightRef.current === version) return;
      advanceInFlightRef.current = version;

      try {
        await fetch(`/api/room/${roomId}/advance`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedVersion: version }),
        });
      } catch {
        // Jaringan sedang bermasalah; percobaan berikutnya terjadi sendiri
        // pada versi berikutnya.
        advanceInFlightRef.current = null;
      }
    },
    [roomId],
  );

  const reportUnplayable = useCallback(
    async (itemId: string) => {
      try {
        await fetch(`/api/room/${roomId}/report-unplayable`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ itemId }),
        });
      } catch {
        /* diabaikan */
      }
    },
    [roomId],
  );

  /* ------------------------------------------------------------------ */
  /* Player                                                              */
  /* ------------------------------------------------------------------ */

  const handleEnded = useCallback(() => {
    const s = stateRef.current;
    if (!s) return;

    // Pada kondisi normal hanya conductor yang memajukan antrean. Jaring
    // pengaman berbasis posisi di loop koreksi menangani kasus conductor
    // yang tabnya dibekukan browser.
    if (!isConductorRef.current) return;
    void requestAdvance(s.version);
  }, [requestAdvance]);

  const handleUnplayable = useCallback(
    (code: number) => {
      const item = itemRef.current;
      if (!item) return;

      console.warn(
        `[player] "${item.title}" tidak bisa diputar (kode ${code}) — dilewati.`,
      );

      // Video yang dibatasi embed gagal di SEMUA klien, jadi conductor pasti
      // ikut mengalami error ini. Membatasi laporan ke conductor menghindari
      // 30 permintaan untuk satu kejadian yang sama.
      if (!isConductorRef.current) return;
      void reportUnplayable(item.id);
    },
    [reportUnplayable],
  );

  const {
    hostRef,
    engine,
    ready,
    error,
    nudgeSupported,
    autoplayBlocked,
    enableAudio,
  } = useYouTubeEngine({
    onEnded: handleEnded,
    onUnplayable: handleUnplayable,
  });

  /* --- muat preferensi volume yang tersimpan --- */
  useEffect(() => {
    setVolumeState(getStoredVolume());
    setMutedState(getStoredMuted());
  }, []);

  /**
   * Dua sebab bisu yang artinya berbeda, dan keduanya harus dihormati:
   *
   *   muted           -> pemakai PC ini sengaja membisukan (tersimpan lokal)
   *   autoplayBlocked -> browser belum memberi izin audio
   *
   * Keduanya harus digabung di sini. Kalau hanya `muted` yang dipakai, efek ini
   * akan memanggil setMuted(false) tepat setelah engine membisukan diri untuk
   * mengatasi pemblokiran — lalu pemutaran diblokir lagi, dan seterusnya.
   */
  const effectiveMuted = muted || autoplayBlocked;

  useEffect(() => {
    if (!ready) return;
    engine.setVolume(volume);
    engine.setMuted(effectiveMuted);
  }, [ready, engine, volume, effectiveMuted]);

  const setVolume = useCallback((next: number) => {
    setVolumeState(next);
    storeVolume(next);
  }, []);

  const toggleMuted = useCallback(() => {
    setMutedState((prev) => {
      storeMuted(!prev);
      return !prev;
    });
  }, []);

  /* ------------------------------------------------------------------ */
  /* Memuat lagu saat lagu aktif berubah                                 */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    if (!ready || !joined) return;

    if (!currentItem || !state) {
      loadedItemIdRef.current = null;
      engine.pause();
      return;
    }

    // Dibandingkan berdasarkan id BARIS, bukan video_id: lagu yang sama bisa
    // ada dua kali di antrean sebagai dua item berbeda, dan memutar ulang
    // lagu yang sama harus tetap memulai dari awal.
    if (loadedItemIdRef.current === currentItem.id) return;

    loadedItemIdRef.current = currentItem.id;
    inAdRef.current = false;
    setInAd(false);
    rateRef.current = 1;

    const target = targetPositionMs(
      state,
      serverNow(),
      currentItem.duration_ms,
    );
    engine.load(currentItem.video_id, target / 1000, state.is_playing);
  }, [ready, joined, currentItem, state, engine, serverNow]);

  /* ------------------------------------------------------------------ */
  /* Mengikuti perubahan play/pause                                      */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    if (!ready || !joined || !state || !currentItem) return;
    if (state.is_playing) engine.play();
    else engine.pause();
  }, [ready, joined, state?.is_playing, state, currentItem, engine]);

  /* ------------------------------------------------------------------ */
  /* Loop koreksi drift — jantung sinkronisasi                           */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    if (!ready || !joined) return;

    const timer = setInterval(() => {
      const s = stateRef.current;
      const item = itemRef.current;
      if (!s || !item) return;

      // Saat dijeda, posisi tidak berjalan — tidak ada yang perlu dikoreksi.
      if (!s.is_playing) return;

      const playerState = engine.getState();

      // Selama buffering, getCurrentTime() berhenti sehingga selisih tampak
      // membesar terus. Mengoreksinya di saat ini hanya memicu seek beruntun,
      // karena setiap seek membuat player kembali buffering.
      if (playerState === PlayerState.BUFFERING) return;

      const target = targetPositionMs(s, serverNow(), item.duration_ms);

      /* --- iklan --- */
      const adNow = isLikelyAd(engine.getDurationMs(), item.duration_ms);
      if (adNow) {
        if (!inAdRef.current) {
          inAdRef.current = true;
          setInAd(true);
        }
        return; // jangan sentuh posisi: itu posisi iklan, bukan posisi lagu
      }

      if (inAdRef.current) {
        // Iklan baru selesai: susul posisi room sekaligus.
        inAdRef.current = false;
        setInAd(false);
        engine.seek(target / 1000);
        return;
      }

      /*
       * --- jaring pengaman akhir lagu ---
       *
       * Memakai shouldAdvanceOnOverrun, BUKAN hasOverrun(target, durasi).
       * `target` di atas sudah dibatasi ke durasi lagu, sehingga syarat
       * "melewati durasi + 3 detik" tidak pernah bisa benar — seluruh jaring
       * pengaman ini dulu adalah kode mati. Lihat lib/sync/engine.ts.
       */
      if (shouldAdvanceOnOverrun(s, serverNow(), item.duration_ms)) {
        if (isConductorRef.current) void requestAdvance(s.version);
        return;
      }

      /* --- koreksi bertingkat --- */
      const correction = decideCorrection({
        targetMs: target,
        actualMs: engine.getCurrentTimeMs(),
        nudgeSupported,
        currentRate: rateRef.current,
      });

      if (correction.kind === "seek") {
        engine.seek(correction.toMs / 1000);
        if (rateRef.current !== 1) {
          engine.setPlaybackRate(1);
          rateRef.current = 1;
        }
      } else if (correction.kind === "rate") {
        engine.setPlaybackRate(correction.rate);
        rateRef.current = correction.rate;
      }
    }, CORRECTION_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [ready, joined, engine, nudgeSupported, serverNow, requestAdvance]);

  /* ------------------------------------------------------------------ */
  /* Angka posisi untuk UI                                               */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    const timer = setInterval(() => {
      const s = stateRef.current;
      const item = itemRef.current;
      if (!s || !item) {
        setPositionMs(0);
        return;
      }
      setPositionMs(targetPositionMs(s, serverNow(), item.duration_ms));
    }, UI_TICK_MS);

    return () => clearInterval(timer);
  }, [serverNow]);

  return {
    hostRef,
    ready,
    error,
    nudgeSupported,
    enableAudio,
    /**
     * Perlu mengajak pengguna mengklik supaya audio terdengar.
     *
     * Sengaja TIDAK menyala pada PC yang pemakainya memang sengaja membisukan —
     * mengajak mereka "klik untuk mendengarkan" hanya akan mengganggu.
     */
    audioBlocked: autoplayBlocked && !muted,
    positionMs,
    inAd,
    volume,
    setVolume,
    muted,
    toggleMuted,
  };
}
