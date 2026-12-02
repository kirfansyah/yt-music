/**
 * Pemuat IFrame Player API YouTube dan tipe minimal untuk player-nya.
 *
 * Dibuat sendiri alih-alih memasang @types/youtube supaya tidak ada dependensi
 * tambahan — yang dipakai aplikasi ini hanya sebagian kecil dari API-nya.
 */

export const PlayerState = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

/**
 * Kode error onError yang berarti pemilik video melarang pemutaran tersemat.
 * Lagu semacam ini harus dilewati, bukan dicoba ulang.
 */
export const EMBED_BLOCKED_ERRORS = new Set([101, 150]);

export type YTPlayer = {
  loadVideoById(opts: { videoId: string; startSeconds?: number }): void;
  cueVideoById(opts: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  setVolume(volume: number): void;
  getVolume(): number;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  setPlaybackRate(rate: number): void;
  getPlaybackRate(): number;
  getPlayerState(): number;
  getVideoData?(): { video_id?: string };
  destroy(): void;
};

type YTNamespace = {
  Player: new (
    element: HTMLElement,
    options: {
      host?: string;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: (event: { data: number }) => void;
        /**
         * Menyala saat browser memblokir autoplay atau pemutaran yang dipicu
         * skrip. Tersedia sejak November 2023 dan hanya membawa `target` —
         * tidak ada `data`. Ini cara RESMI mengetahui pemblokiran, jauh lebih
         * andal daripada menebak dari getPlayerState() setelah jeda.
         */
        onAutoplayBlocked?: (event: { target: YTPlayer }) => void;
      };
    },
  ) => YTPlayer;
};

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let loaderPromise: Promise<YTNamespace> | null = null;

/**
 * Memuat skrip IFrame API satu kali saja.
 *
 * Skrip itu memberi kabar siap dengan memanggil window.onYouTubeIframeAPIReady,
 * sebuah callback global. Promise di tingkat modul ini membuat beberapa
 * pemanggil (dan juga hot reload saat pengembangan) tetap berbagi satu
 * pemuatan yang sama, bukan menimpa callback global milik satu sama lain.
 */
export function loadYouTubeApi(): Promise<YTNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("IFrame API hanya tersedia di browser."));
  }

  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (loaderPromise) return loaderPromise;

  loaderPromise = new Promise<YTNamespace>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;

    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error("IFrame API dimuat tetapi window.YT kosong."));
    };

    const existing = document.querySelector<HTMLScriptElement>(
      "script[data-yt-iframe-api]",
    );
    if (existing) return;

    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.dataset.ytIframeApi = "true";
    script.onerror = () =>
      reject(new Error("Gagal memuat IFrame API YouTube."));
    document.head.appendChild(script);
  });

  return loaderPromise;
}
