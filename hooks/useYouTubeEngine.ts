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
  load(videoId: string, startSeconds: number, autoplay: boolean): void;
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

    async function boot() {
      const wrapper = hostRef.current;
      if (!wrapper) return;

      let YT;
      try {
        YT = await loadYouTubeApi();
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
      const mount = document.createElement("div");
      wrapper.replaceChildren(mount);

      const player = new YT.Player(mount, {
        playerVars: {
          autoplay: 0,
          /*
           * Kontrol bawaan YouTube dinyalakan PERMANEN, bukan per mode.
           *
           * Inilah satu-satunya jalan ke picture-in-picture: video berada di
           * iframe lintas-origin, jadi halaman ini tidak bisa memanggil
           * requestPictureInPicture() sendiri. Tombol PiP dan layar penuh
           * harus datang dari player YouTube-nya sendiri.
           *
           * Tidak diganti-ganti per mode karena playerVars hanya dibaca saat
           * player DIBUAT; mengubahnya menuntut player dibangun ulang, dan itu
           * menghentikan lagu yang sedang berjalan di PC ini.
           *
           * Saat mode audio, player berada di luar layar (lihat
           * .yt-engine-host di globals.css), jadi kontrol yang menyala tidak
           * terlihat dan tidak bisa disentuh siapa pun.
           */
          controls: 1,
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
      try {
        playerRef.current?.destroy();
      } catch {
        // Player bisa sudah dibongkar lebih dulu saat hot reload.
      }

      // Kosongkan pembungkus setelah destroy, supaya hot reload tidak
      // meninggalkan iframe yatim di dalamnya. Aman dilakukan React tidak
      // mengelola isi pembungkus ini.
      try {
        hostRef.current?.replaceChildren();
      } catch {
        // Pembungkusnya bisa sudah dilepas React lebih dulu.
      }

      playerRef.current = null;
      loadedVideoRef.current = null;
    };
  }, []);

  const engine = useRef<YtEngine>({
    load(videoId, startSeconds, autoplay) {
      const player = playerRef.current;
      if (!player) return;
      loadedVideoRef.current = videoId;
      if (autoplay) player.loadVideoById({ videoId, startSeconds });
      else player.cueVideoById({ videoId, startSeconds });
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

  return {
    hostRef,
    engine,
    ready,
    error,
    nudgeSupported,
    autoplayBlocked,
    enableAudio,
  };
}
