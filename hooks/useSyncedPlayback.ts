"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useWakeLock } from "./useWakeLock";
import { useBackgroundResume } from "./useBackgroundResume";
import { useYouTubeEngine } from "./useYouTubeEngine";
import {
  decideCorrection,
  shouldAdvanceOnOverrun,
  isLikelyAd,
  targetPositionMs,
} from "@/lib/sync/engine";
import { advanceDelayMs, participantRank } from "@/lib/sync/advance";
import { PlayerState } from "@/lib/youtube-iframe";
import {
  getStoredMuted,
  getStoredPlaybackRate,
  getStoredVolume,
  storeMuted,
  storePlaybackRate,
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
  /**
   * Urutan peserta menurut presence, dipakai menentukan giliran memajukan
   * antrean. Lihat lib/sync/advance.ts.
   */
  participantIds: string[];
  clientId: string | null;
  /** Sudah menekan tombol Gabung — izin autoplay sudah didapat. */
  joined: boolean;
  /** Hanya untuk label pada laporan lagu tidak bisa diputar. */
  nickname: string | null;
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
  participantIds,
  clientId,
  joined,
  nickname,
}: Args) {
  /* --- nilai terkini dalam ref, supaya interval tidak perlu dibuat ulang --- */
  const stateRef = useRef(state);
  stateRef.current = state;

  const itemRef = useRef(currentItem);
  itemRef.current = currentItem;

  const isConductorRef = useRef(isConductor);
  isConductorRef.current = isConductor;

  /**
   * Giliran klien ini memajukan antrean.
   *
   * Disimpan di ref supaya loop koreksi dan handler ENDED membacanya tanpa
   * perlu dibuat ulang setiap kali daftar peserta berubah.
   */
  const rankRef = useRef(0);
  rankRef.current = participantRank(participantIds, clientId);

  const joinedRef = useRef(joined);
  joinedRef.current = joined;

  /* --- status internal mesin koreksi --- */
  const rateRef = useRef(1);
  const inAdRef = useRef(false);
  const loadedItemIdRef = useRef<string | null>(null);
  const advanceInFlightRef = useRef<number | null>(null);

  /** Jadwal memajukan antrean yang sedang menunggu giliran. */
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const advanceForVersionRef = useRef<number | null>(null);

  const [positionMs, setPositionMs] = useState(0);
  const [inAd, setInAd] = useState(false);

  /* --- volume & mute: lokal, tidak disinkronkan antar PC --- */
  const [volume, setVolumeState] = useState(70);
  const [muted, setMutedState] = useState(false);

  /**
   * Kecepatan putar pilihan pengguna, LOKAL per PC.
   *
   * Dibedakan dari `rateRef`, yang menyimpan kecepatan yang SEDANG dipakai
   * player — nilainya bisa sedikit di atas atau di bawah basis ini karena
   * koreksi drift. Mencampur keduanya akan membuat setelan pengguna hilang
   * setiap kali koreksi berjalan.
   */
  const [playbackRate, setPlaybackRateState] = useState(1);
  const baseRateRef = useRef(1);
  baseRateRef.current = playbackRate;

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
  /**
   * Membatalkan jadwal yang belum menyala.
   *
   * `advanceForVersionRef` WAJIB ikut dikosongkan. Kalau tertinggal terkunci
   * pada versi lama, klien ini tidak akan pernah menjadwalkan apa pun lagi
   * untuk versi itu — dan karena tidak ada pesan kesalahan, matinya diam-diam.
   */
  const cancelScheduledAdvance = useCallback(() => {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    advanceForVersionRef.current = null;
  }, []);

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

  /**
   * Menjadwalkan antrean maju sesuai giliran klien ini.
   *
   * Conductor (rank 0) mengirim seketika — perilaku lama tidak berubah pada
   * keadaan normal. Klien lain menunggu, lalu MEMBATALKAN niatnya begitu versi
   * state berubah, yang artinya sudah ada yang mendahului.
   *
   * Inilah yang membuat antrean tidak lagi berhenti saat tab conductor
   * ditinggal: embed YouTube menjeda dirinya sendiri di halaman tersembunyi,
   * jadi `ENDED` tidak pernah terjadi di sana.
   */
  const scheduleAdvance = useCallback(
    (version: number) => {
      // Sudah dijadwalkan untuk versi yang sama: biarkan yang pertama.
      if (advanceForVersionRef.current === version) return;

      cancelScheduledAdvance();
      advanceForVersionRef.current = version;

      const delay = advanceDelayMs(rankRef.current);
      if (delay === 0) {
        void requestAdvance(version);
        return;
      }

      advanceTimerRef.current = setTimeout(() => {
        advanceTimerRef.current = null;

        // Diperiksa lagi SAAT timer menyala, bukan hanya saat dijadwalkan:
        // selama menunggu, klien lain bisa sudah memajukan antrean.
        const now = stateRef.current;
        if (!now || now.version !== version) return;

        void requestAdvance(version);
      }, delay);
    },
    [requestAdvance, cancelScheduledAdvance],
  );

  const reportUnplayable = useCallback(
    async (itemId: string) => {
      try {
        await fetch(`/api/room/${roomId}/report-unplayable`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // nickname ikut dikirim supaya riwayat menyebut PC mana yang
          // menemukan lagu ini tidak bisa diputar.
          body: JSON.stringify({ itemId, nickname }),
        });
      } catch {
        /* diabaikan */
      }
    },
    [roomId, nickname],
  );

  /* ------------------------------------------------------------------ */
  /* Player                                                              */
  /* ------------------------------------------------------------------ */

  const handleEnded = useCallback(() => {
    const s = stateRef.current;
    if (!s) return;

    /*
     * SEMUA klien menjadwalkan, bukan hanya conductor.
     *
     * Dulu baris ini berbunyi `if (!isConductorRef.current) return;`. Itu
     * membuat antrean berhenti total setiap kali tab conductor ditinggal —
     * embed YouTube menjeda dirinya sendiri di halaman tersembunyi, jadi
     * ENDED tidak pernah terjadi di sana, sementara PC lain yang mendengar
     * lagunya habis justru dilarang berbuat apa-apa.
     *
     * Giliran di scheduleAdvance yang menjaga agar tetap satu permintaan pada
     * keadaan normal.
     */
    scheduleAdvance(s.version);
  }, [scheduleAdvance]);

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
    remount,
    generation,
  } = useYouTubeEngine({
    onEnded: handleEnded,
    onUnplayable: handleUnplayable,
  });

  /* --- muat preferensi kecepatan & volume yang tersimpan --- */
  useEffect(() => {
    setVolumeState(getStoredVolume());
    setPlaybackRateState(getStoredPlaybackRate());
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

  /*
   * Kecepatan dipasang ulang setiap player siap DAN setiap ganti lagu.
   *
   * YouTube mengembalikan kecepatan ke 1 pada setiap video baru, jadi tanpa ini
   * setelan 1.25x hanya berlaku untuk lagu yang sedang diputar saat tombolnya
   * ditekan — dan hilang diam-diam pada lagu berikutnya.
   */
  useEffect(() => {
    if (!ready) return;
    engine.setPlaybackRate(playbackRate);
    rateRef.current = playbackRate;
  }, [ready, engine, playbackRate, currentItem?.video_id]);

  /**
   * Mengubah kecepatan putar.
   *
   * Langsung diterapkan ke player, BUKAN menunggu siklus koreksi berikutnya:
   * jeda satu detik antara menekan tombol dan suaranya berubah terasa seperti
   * tombolnya tidak berfungsi.
   */
  const setPlaybackRate = useCallback(
    (next: number) => {
      setPlaybackRateState(next);
      storePlaybackRate(next);
      rateRef.current = next;
      engine.setPlaybackRate(next);
    },
    [engine],
  );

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

  /*
   * Jadwal dibatalkan begitu versi state berubah.
   *
   * Artinya antrean SUDAH maju — entah oleh klien ini atau klien lain — jadi
   * tidak ada lagi yang perlu dikirim. Tanpa ini, timer yang sudah terlanjur
   * berjalan akan mengirim permintaan untuk versi lama, yang memang ditolak
   * server tapi tetap sia-sia.
   */
  useEffect(() => {
    cancelScheduledAdvance();
  }, [state?.version, cancelScheduledAdvance]);

  // Timer yang tertinggal setelah komponen dilepas akan menyentuh ref yang
  // sudah tidak dipakai, dan pada hot reload bisa mengirim permintaan ganda.
  useEffect(() => cancelScheduledAdvance, [cancelScheduledAdvance]);

  /* ------------------------------------------------------------------ */
  /* Memuat lagu saat lagu aktif berubah                                 */
  /* ------------------------------------------------------------------ */

  /*
   * Player yang baru dibangun belum memuat apa pun, sementara ref di bawah
   * masih menyimpan lagu milik player LAMA. Tanpa pengosongan ini, pindah ke
   * jendela mengapung menghasilkan player yang diam tanpa error.
   */
  const lastGenRef = useRef(generation);

  useEffect(() => {
    if (!ready || !joined) return;

    if (lastGenRef.current !== generation) {
      lastGenRef.current = generation;
      loadedItemIdRef.current = null;
    }

    if (!currentItem || !state) {
      loadedItemIdRef.current = null;
      engine.pause();
      return;
    }

    const target = targetPositionMs(
      state,
      serverNow(),
      currentItem.duration_ms,
    );

    /*
     * Mode "ulangi satu lagu": lagu yang SAMA harus dimuat lagi.
     *
     * Server mengembalikan state dengan current_item_id yang tidak berubah dan
     * position_ms kembali ke nol. Tanpa syarat ini, perbandingan id di bawah
     * akan menghentikan effect dan playernya diam di akhir lagu — mode
     * ulanginya terlihat tidak bekerja sama sekali.
     *
     * Dinyatakan di sini, bukan diserahkan ke loop koreksi drift. Loop itu
     * memang akan menyeret posisinya kembali, tapi secara kebetulan: kalau
     * ambang koreksinya diubah sewaktu-waktu, mode ulangi ikut mati tanpa ada
     * yang menyadarinya.
     */
    const mengulang =
      loadedItemIdRef.current === currentItem.id &&
      engine.getState() === PlayerState.ENDED &&
      target < 1500;

    // Dibandingkan berdasarkan id BARIS, bukan video_id: lagu yang sama bisa
    // ada dua kali di antrean sebagai dua item berbeda, dan memutar ulang
    // lagu yang sama harus tetap memulai dari awal.
    if (loadedItemIdRef.current === currentItem.id && !mengulang) return;

    /*
     * Ditandai "sudah dimuat" HANYA kalau pemuatannya benar-benar terjadi.
     *
     * Ini bukan kehati-hatian kosong — ini cacat yang terukur. Saat video
     * pindah ke/dari jendela mengapung, player dibongkar lalu dibangun ulang,
     * dan pembangunannya ASINKRON. Di celah itu `ready` masih bernilai basi
     * `true` (setReady(false) dari cleanup belum diproses React, sementara
     * `generation` sudah naik di commit yang sama), jadi effect ini lolos
     * penjaga `!ready`, memanggil engine.load() yang diam-diam gagal karena
     * playernya null — lalu menandai lagunya sudah dimuat.
     *
     * Akibatnya: jalan berikutnya `lastGenRef` sudah sama dan id-nya sudah
     * sama, effect ini berhenti lebih awal, dan playernya DIAM SELAMANYA —
     * readyState 0, tanpa satu pun error. Terukur: video tidak muncul dan
     * suara hilang di jendela mengapung, dan tetap hilang setelah ditutup.
     */
    const dimuat = engine.load(
      currentItem.video_id,
      target / 1000,
      state.is_playing,
    );

    if (!dimuat) {
      // Playernya sedang dibangun ulang. Dibiarkan kosong supaya jalan
      // berikutnya — begitu player barunya siap — benar-benar memuat.
      loadedItemIdRef.current = null;
      return;
    }

    loadedItemIdRef.current = currentItem.id;
    inAdRef.current = false;
    setInAd(false);
    rateRef.current = 1;
  }, [ready, joined, currentItem, state, engine, serverNow, generation]);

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
        // Penjaga conductor dicabut di sini juga: kalau hanya conductor yang
        // boleh, jaring pengaman ini ikut mati persis saat paling dibutuhkan.
        scheduleAdvance(s.version);
        return;
      }

      /* --- koreksi bertingkat --- */
      const correction = decideCorrection({
        targetMs: target,
        actualMs: engine.getCurrentTimeMs(),
        nudgeSupported,
        currentRate: rateRef.current,
        // Basis pilihan pengguna. Koreksi mengalikan di atasnya dan kembali ke
        // sini saat sudah sinkron — bukan ke 1.0, yang akan membuat setelan
        // pengguna melompat sendiri.
        baseRate: baseRateRef.current,
      });

      if (correction.kind === "seek") {
        engine.seek(correction.toMs / 1000);
        if (rateRef.current !== baseRateRef.current) {
          engine.setPlaybackRate(baseRateRef.current);
          rateRef.current = baseRateRef.current;
        }
      } else if (correction.kind === "rate") {
        engine.setPlaybackRate(correction.rate);
        rateRef.current = correction.rate;
      }
    }, CORRECTION_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [ready, joined, engine, nudgeSupported, serverNow, requestAdvance]);

  /*
   * Layar ditahan agar tidak tidur SELAGI memutar.
   *
   * Dipasang di sini, bukan di komponen, supaya keputusan "sedang memutar"
   * hanya ada di satu tempat. `effectiveMuted` tidak ikut dipertimbangkan: PC
   * yang membisukan tetap perlu layarnya menyala kalau ia yang jadi conductor,
   * karena conductor-lah yang memajukan antrean untuk semua orang.
   */
  useWakeLock(Boolean(ready && joined && state?.is_playing));

  /*
   * Upaya melanjutkan pemutaran setelah halaman tersembunyi.
   *
   * Hasilnya tidak bisa dijamin — embed YouTube menjeda dirinya sendiri, dan
   * itu perilaku YouTube. Lihat useBackgroundResume untuk apa yang bisa dan
   * tidak bisa diharapkan per platform.
   */
  useBackgroundResume({
    engine,
    active: Boolean(ready && joined),
    shouldPlay: Boolean(state?.is_playing),
  });

  /* ------------------------------------------------------------------ */
  /* Menyusul posisi saat tab kembali terlihat                           */
  /* ------------------------------------------------------------------ */

  /*
   * Begitu halaman tersembunyi, embed YouTube menjeda dirinya sendiri — itu
   * perilaku YouTube, bukan kode ini. Akibatnya posisi player bisa tertinggal
   * jauh di belakang posisi room: beberapa detik untuk perpindahan tab singkat,
   * atau belasan menit untuk HP yang ditinggal.
   *
   * Menunggu siklus koreksi berikutnya tidak cukup. Koreksi berjalan tiap
   * detik, dan untuk selisih besar ia memang melakukan seek — tapi detik-detik
   * pertama setelah kembali sudah terlanjur terdengar dari posisi yang salah,
   * dan itulah bagian yang paling terasa. Jadi di sini seek dilakukan SEKETIKA
   * saat tab kembali terlihat, sebelum siklus berikutnya sempat jalan.
   */
  useEffect(() => {
    if (!ready || !joined) return;

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;

      const s = stateRef.current;
      const item = itemRef.current;
      if (!s || !item || !s.is_playing) return;

      const target = targetPositionMs(s, serverNow(), item.duration_ms);
      engine.seek(target / 1000);

      // Embed menjeda dirinya sendiri saat tersembunyi, jadi ia perlu disuruh
      // jalan lagi — state room mengatakan lagu ini seharusnya berjalan.
      engine.play();
      setPositionMs(target);
    };

    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [ready, joined, engine, serverNow]);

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
    remount,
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
    /** Kecepatan PILIHAN pengguna, bukan kecepatan yang sedang dipakai player. */
    playbackRate,
    setPlaybackRate,
  };
}
