"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  EMBED_BLOCKED_ERRORS,
  PlayerState,
  loadYouTubeApi,
  type YTPlayer,
} from "@/lib/youtube-iframe";

/** Antarmuka imperatif ke hidden YouTube player. */
export type YtEngine = {
  /**
   * Memuat lagu. Mengembalikan false bila playernya SEDANG TIDAK ADA.
   *
   * Nilai baliknya bukan hiasan: player dibongkar dan dibangun ulang setiap
   * kali video pindah ke/dari jendela mengapung, dan pembangunannya asinkron.
   * Pemanggil yang menganggap pemuatan selalu berhasil akan menandai lagunya
   * "sudah dimuat" padahal tidak ada apa pun yang dimuat, lalu melewatkan
   * pemuatan berikutnya — playernya diam selamanya. Itu cacat yang sudah
   * pernah terjadi, bukan kemungkinan teoretis.
   */
  load(videoId: string, startSeconds: number, autoplay: boolean): boolean;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  getCurrentTimeMs(): number;
  getDurationMs(): number;
  getLoadedVideoId(): string | null;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setPlaybackRate(rate: number): void;
  getPlaybackRate(): number;
  getState(): number;
};

type Options = {
  /** Dipanggil saat player melaporkan lagu selesai. */
  onEnded?: () => void;
  /** Dipanggil saat lagu tidak bisa diputar (mis. dibatasi embed). */
  onUnplayable?: (code: number) => void;
};

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useYouTubeEngine(options: Options = {}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const loadedVideoRef = useRef<string | null>(null);

  /*
   * Wadah pengganti, dipakai saat playernya pindah ke jendela mengapung.
   *
   * Disimpan di ref, bukan state, karena yang memicu pembangunan ulang adalah
   * `generation` — dengan begitu "pindah ke wadah ini" dan "bangun ulang"
   * selalu terjadi dalam satu langkah, bukan dua render yang bisa berselisih.
   */
  const altHostRef = useRef<HTMLElement | null>(null);

  /**
   * Nomor urut player. Naik setiap kali playernya dibangun ulang.
   *
   * Dipakai useSyncedPlayback untuk tahu bahwa lagunya harus dimuat lagi:
   * player baru tidak memuat apa pun, sementara ref "lagu yang sudah dimuat"
   * di sana masih menyimpan lagu milik player lama.
   */
  const [generation, setGeneration] = useState(0);

  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Browser menolak memulai audio tanpa gerakan pengguna.
   *
   * Saat ini terjadi, player TIDAK dibiarkan berhenti: ia dibisukan lalu
   * diputar (autoplay bisu memang diizinkan), sehingga PC ini tetap mengikuti
   * posisi room. Begitu pengguna mengklik, audio langsung terdengar pada detik
   * yang tepat — tanpa seek dan tanpa jeda menyusul.
   */
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  /**
   * Apakah player menghormati kecepatan pecahan seperti 1.05.
   *
   * Perlu diuji saat runtime: getAvailablePlaybackRates() hanya memuat pilihan
   * yang tampil di UI YouTube, sementara setPlaybackRate() kadang tetap menerima
   * nilai di luar daftar itu dan kadang mengabaikannya. Hasil uji ini menentukan
   * apakah koreksi halus bisa dipakai atau harus mengandalkan seek saja.
   */
  const [nudgeSupported, setNudgeSupported] = useState(false);

  // Callback disimpan di ref supaya efek pembuatan player tidak perlu
  // bergantung padanya — player cukup dibuat sekali seumur komponen.
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  useEffect(() => {
    let cancelled = false;

    const wrapper = altHostRef.current ?? hostRef.current;

    async function boot() {
      if (!wrapper) return;

      let YT;
      try {
        // Jendela PEMILIK wadah, bukan jendela utama: iframe YouTube mengirim
        // event ke window.parent, jadi API-nya harus ada di jendela itu juga.
        YT = await loadYouTubeApi(wrapper.ownerDocument.defaultView);
      } catch (e) {
        if (!cancelled) {
          setError(
            e instanceof Error ? e.message : "Gagal memuat player YouTube.",
          );
        }
        return;
      }
      if (cancelled) return;

      /*
       * Node yang dioper ke YT.Player dibuat secara IMPERATIF, bukan dirender
       * React.
       *
       * YouTube IFrame API MENGGANTI elemen yang diberikan dengan <iframe>,
       * bukan mengisinya — terbukti dengan pengukuran: div-nya hilang dan
       * iframe-nya mewarisi class div tersebut.
       *
       * Sebelumnya div yang dirender React dioper langsung ke sini. Akibatnya
       * React tetap memegang node yang sudah lenyap sebagai titik acuan
       * penyisipan, dan setiap dialog yang dibuka sesudahnya melempar
       *
       *   NotFoundError: Failed to execute 'insertBefore' on 'Node'
       *
       * sehingga tombol "Pengatur?" dan tampilan lirik sama-sama tidak bisa
       * dibuka.
       *
       * Membungkusnya dengan div yang dirender React pun tidak cukup: React
       * tetap menyimpan fiber untuk anak itu dan akan memanggil
       * removeChild() pada node yang sudah tidak ada saat unmount atau hot
       * reload — error yang sama, hanya berpindah tempat. Karena dibuat dengan
       * createElement, React tidak punya fiber untuknya sama sekali, jadi
       * YouTube bebas menggantinya.
       *
       * `wrapper` sendiri tetap milik React dan tidak pernah diganti, jadi ia
       * menjadi titik acuan yang sah bagi sibling mana pun.
       */
      const mount = wrapper.ownerDocument.createElement("div");
      wrapper.replaceChildren(mount);

      const player = new YT.Player(mount, {
        playerVars: {
          autoplay: 0,
          /*
           * Kontrol bawaan YouTube DIMATIKAN permanen.
           *
           * Dengan controls: 1, YouTube tetap memunculkan bar kontrolnya
           * sendiri saat memuat dan saat status berubah — pointer-events: none
           * menahan mouse, tapi tidak menahan itu. Hasilnya progress bar dan
           * tombol putar terlihat DUA KALI: di dalam video dan di player bar.
           *
           * Dulu ia dinyalakan sebagai satu-satunya jalan ke picture-in-picture.
           * Alasan itu sudah tidak berlaku: PiP sekarang dibuat sendiri lewat
           * Document Picture-in-Picture (lihat hooks/useDocumentPip.ts), jadi
           * tidak ada lagi yang perlu dipinjam dari kontrol YouTube.
           *
           * Akibat sampingannya justru bagus: tanpa kontrol, fokus tidak bisa
           * masuk ke dalam iframe lintas-origin, sehingga pintasan keyboard
           * tidak mungkin lagi mati karena tertelan iframe.
           */
          controls: 0,
          disablekb: 1,
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          enablejsapi: 1,
          // origin wajib diset, kalau tidak postMessage dari iframe ditolak
          // browser dan event onStateChange tidak akan pernah sampai.
          origin: window.location.origin,
        },
        events: {
          onReady: async () => {
            if (cancelled) return;
            setReady(true);

            // Uji dukungan kecepatan pecahan sekali, sebelum ada lagu diputar.
            try {
              const original = player.getPlaybackRate();
              player.setPlaybackRate(1.05);
              await delay(150);
              const applied = player.getPlaybackRate();
              player.setPlaybackRate(original);
              if (!cancelled) {
                setNudgeSupported(Math.abs(applied - 1.05) < 0.01);
              }
            } catch {
              if (!cancelled) setNudgeSupported(false);
            }
          },
          onStateChange: (event) => {
            /*
             * `cancelled` diperiksa DULU, dan itu bukan kehati-hatian kosong.
             *
             * Membongkar player membuat YouTube melaporkan ENDED. Tanpa penjaga
             * ini, setiap pembangunan ulang — yaitu setiap kali video masuk
             * atau keluar jendela mengapung — terbaca sebagai "lagu habis" dan
             * antrean MELOMPAT satu lagu. Terukur: membuka PiP membawa room
             * dari UJI-1 ke UJI-2 tanpa ada yang meminta.
             */
            if (cancelled) return;

            if (event.data === PlayerState.ENDED) {
              callbacksRef.current.onEnded?.();
            }
          },
          onAutoplayBlocked: () => {
            if (cancelled) return;
            // Bisukan lalu putar: inilah yang membuat PC ini tetap sinkron
            // meski belum mendapat izin audio.
            try {
              player.mute();
              player.playVideo();
            } catch {
              // Player bisa belum sepenuhnya siap; loop koreksi akan menyusul.
            }
            setAutoplayBlocked(true);
          },
          onError: (event) => {
            /*
             * Penjaga yang sama, dan di sini akibatnya lebih parah.
             *
             * Player yang sedang dibongkar melaporkan error — kode 2 dan 5
             * terukur muncul persis saat itu. Tanpa penjaga ini, setiap
             * pembangunan ulang membuat lagu yang BAIK-BAIK SAJA ditandai
             * `unplayable: true` di database lalu dilewati, dan tandanya
             * menetap: lagu itu tidak akan pernah diputar lagi di room mana
             * pun sampai ada yang membersihkannya dengan tangan.
             *
             * Terukur di harness: tiga lagu sehat habis ditandai unplayable
             * hanya karena playernya dibangun ulang.
             */
            if (cancelled) return;

            /*
             * Error dari player yang BELUM memuat lagu apa pun diabaikan.
             *
             * `onUnplayable` menyalahkan lagu yang sedang aktif di room — dan
             * itu benar hanya kalau player ini memang sedang memutarnya.
             * Player yang baru dibangun belum memuat apa-apa, jadi errornya
             * tidak mungkin tentang lagu itu.
             *
             * Terukur: setiap kali video pindah ke jendela mengapung, player
             * barunya melaporkan error 2 sebelum sempat memuat apa pun, dan
             * lagu yang sehat ditandai `unplayable: true` di database. Tanda
             * itu MENETAP — lagunya tidak akan pernah diputar lagi di room
             * mana pun sampai ada yang membersihkannya dengan tangan. Tiga
             * lagu sehat habis dilewati begitu sebelum penjaga ini dipasang.
             */
            if (!loadedVideoRef.current) return;

            // 101/150 = dilarang disematkan. 2/5/100 = id salah, masalah player,
            // atau video hilang. Semuanya sama-sama tidak bisa diputar di sini.
            if (
              EMBED_BLOCKED_ERRORS.has(event.data) ||
              [2, 5, 100].includes(event.data)
            ) {
              callbacksRef.current.onUnplayable?.(event.data);
            }
          },
        },
      });

      playerRef.current = player;
    }

    void boot();

    return () => {
      cancelled = true;

      // Wajib: tanpa ini, efek sinkronisasi di useSyncedPlayback akan terus
      // memanggil player yang sudah dibongkar selama jeda pembangunan ulang.
      setReady(false);

      try {
        playerRef.current?.destroy();
      } catch {
        // Player bisa sudah dibongkar lebih dulu saat hot reload.
      }

      /*
       * Yang dikosongkan adalah pembungkus yang BENAR-BENAR dipakai, bukan
       * selalu hostRef. Saat playernya tadi dibangun di jendela mengapung,
       * mengosongkan host utama akan meninggalkan iframe yatim di jendela itu.
       */
      try {
        wrapper?.replaceChildren();
      } catch {
        // Pembungkusnya bisa sudah lenyap bersama jendelanya.
      }

      playerRef.current = null;
      loadedVideoRef.current = null;
    };
  }, [generation]);

  const engine = useRef<YtEngine>({
    load(videoId, startSeconds, autoplay) {
      const player = playerRef.current;
      if (!player) return false;
      loadedVideoRef.current = videoId;
      if (autoplay) player.loadVideoById({ videoId, startSeconds });
      else player.cueVideoById({ videoId, startSeconds });
      return true;
    },
    play() {
      playerRef.current?.playVideo();
    },
    pause() {
      playerRef.current?.pauseVideo();
    },
    seek(seconds) {
      playerRef.current?.seekTo(seconds, true);
    },
    getCurrentTimeMs() {
      const t = playerRef.current?.getCurrentTime();
      return typeof t === "number" && Number.isFinite(t) ? t * 1000 : 0;
    },
    getDurationMs() {
      const d = playerRef.current?.getDuration();
      return typeof d === "number" && Number.isFinite(d) ? d * 1000 : 0;
    },
    getLoadedVideoId() {
      return loadedVideoRef.current;
    },
    setVolume(volume) {
      playerRef.current?.setVolume(Math.max(0, Math.min(100, volume)));
    },
    setMuted(muted) {
      const player = playerRef.current;
      if (!player) return;
      if (muted) player.mute();
      else player.unMute();
    },
    setPlaybackRate(rate) {
      playerRef.current?.setPlaybackRate(rate);
    },
    getPlaybackRate() {
      return playerRef.current?.getPlaybackRate() ?? 1;
    },
    getState() {
      return playerRef.current?.getPlayerState() ?? PlayerState.UNSTARTED;
    },
  }).current;

  /**
   * Membuka izin audio. HARUS dipanggil dari dalam penanganan klik asli,
   * karena browser hanya mengizinkan audio dimulai sebagai akibat langsung
   * dari gerakan pengguna.
   *
   * Dipakai oleh dua jalan masuk yang keduanya berupa klik: tombol "Gabung"
   * pada kunjungan pertama, dan bilah "klik untuk mendengarkan" saat autoplay
   * diblokir.
   */
  const enableAudio = useCallback(() => {
    const player = playerRef.current;
    if (!player) return;
    player.unMute();
    player.playVideo();
    setAutoplayBlocked(false);
  }, []);

  /**
   * Memindahkan player ke wadah lain, atau mengembalikannya ke host utama
   * dengan `null`.
   *
   * Playernya memang DIBANGUN ULANG, bukan dipindahkan: memindahkan sebuah
   * <iframe> di DOM membuat browser memuat ulang isinya, jadi "dipindahkan"
   * dan "dibangun ulang" menghasilkan hal yang sama — dan membangun ulang
   * setidaknya jujur tentang itu. Posisi lagunya menyusul sendiri dari room,
   * jalur yang sama dengan setiap kali halaman dimuat.
   */
  const remount = useCallback((el: HTMLElement | null) => {
    if (altHostRef.current === el) return;
    altHostRef.current = el;
    setGeneration((g) => g + 1);
  }, []);

  return {
    hostRef,
    engine,
    ready,
    error,
    nudgeSupported,
    autoplayBlocked,
    enableAudio,
    remount,
    generation,
  };
}
