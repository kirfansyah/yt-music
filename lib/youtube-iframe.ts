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

/*
 * Satu pemuatan per JENDELA, bukan satu untuk seluruh aplikasi.
 *
 * Mode jendela mengapung membangun playernya di dalam jendela lain, dan iframe
 * YouTube mengirim event ke `window.parent` — yaitu jendela tempat ia berada.
 * API yang dimuat di jendela utama tidak akan pernah menerima onReady dari
 * player di jendela lain, dan playernya diam tanpa satu pun error.
 *
 * WeakMap supaya jendela yang sudah ditutup tidak ditahan di memori.
 */
const loaders = new WeakMap<Window, Promise<YTNamespace>>();

/**
 * Memuat skrip IFrame API satu kali untuk setiap jendela.
 *
 * Skrip itu memberi kabar siap dengan memanggil onYouTubeIframeAPIReady pada
 * jendelanya sendiri. Promise per jendela ini membuat beberapa pemanggil (dan
 * juga hot reload saat pengembangan) berbagi satu pemuatan yang sama, bukan
 * saling menimpa callback itu.
 */
export function loadYouTubeApi(
  target: Window | null = typeof window === "undefined" ? null : window,
): Promise<YTNamespace> {
  if (!target) {
    return Promise.reject(new Error("IFrame API hanya tersedia di browser."));
  }

  const host = target as Window & {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  };

  if (host.YT?.Player) return Promise.resolve(host.YT);

  const sudah = loaders.get(target);
  if (sudah) return sudah;

  const promise = new Promise<YTNamespace>((resolve, reject) => {
    const previous = host.onYouTubeIframeAPIReady;

    host.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (host.YT?.Player) resolve(host.YT);
      else reject(new Error("IFrame API dimuat tetapi window.YT kosong."));
    };

    const doc = target.document;
    const existing = doc.querySelector<HTMLScriptElement>(
      "script[data-yt-iframe-api]",
    );
    if (existing) return;

    const script = doc.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.dataset.ytIframeApi = "true";
    script.onerror = () =>
      reject(new Error("Gagal memuat IFrame API YouTube."));
    doc.head.appendChild(script);
  });

  loaders.set(target, promise);
  return promise;
}
