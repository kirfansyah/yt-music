"use client";

const NICKNAME_KEY = "musik-kantor:nickname";
const CLIENT_ID_KEY = "musik-kantor:clientId";
const VOLUME_KEY = "musik-kantor:volume";
const MUTED_KEY = "musik-kantor:muted";

export function getStoredNickname(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(NICKNAME_KEY);
}

export function storeNickname(nickname: string): void {
  window.localStorage.setItem(NICKNAME_KEY, nickname.trim().slice(0, 32));
}

/** Identitas tab yang bertahan antar reload, dipakai untuk memilih conductor. */
export function getClientId(): string {
  const existing = window.localStorage.getItem(CLIENT_ID_KEY);
  if (existing) return existing;

  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `c_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;

  window.localStorage.setItem(CLIENT_ID_KEY, id);
  return id;
}

/**
 * Volume dan mute disimpan LOKAL per PC dan sengaja tidak disinkronkan.
 *
 * Ini penting untuk 30 PC di satu kantor: setiap orang mengatur kerasnya
 * sendiri tanpa mengubah volume orang lain. Yang disinkronkan hanya lagu apa
 * dan posisi detiknya.
 */
export function getStoredVolume(): number {
  if (typeof window === "undefined") return 70;
  const raw = window.localStorage.getItem(VOLUME_KEY);
  const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : 70;
}

export function storeVolume(volume: number): void {
  window.localStorage.setItem(VOLUME_KEY, String(Math.round(volume)));
}

export function getStoredMuted(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(MUTED_KEY) === "1";
}

export function storeMuted(muted: boolean): void {
  window.localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
}

/* ------------------------------------------------------------------ */
/* Lebar panel kanan                                                   */
/* ------------------------------------------------------------------ */

const PANEL_WIDTH_KEY = "musik-kantor:panelWidth";

/** Lebar bawaan panel antrean/playlist, dalam piksel (setara 22rem). */
export const PANEL_WIDTH_DEFAULT = 352;

/**
 * Batas lebar panel.
 *
 * Batas bawah mencegah panel digeser sampai hilang (dan jadi tidak bisa
 * ditarik kembali); batas atas mencegahnya menelan area pencarian.
 */
export const PANEL_WIDTH_MIN = 280;
export const PANEL_WIDTH_MAX = 640;

export function clampPanelWidth(width: number): number {
  if (!Number.isFinite(width)) return PANEL_WIDTH_DEFAULT;
  return Math.max(PANEL_WIDTH_MIN, Math.min(PANEL_WIDTH_MAX, Math.round(width)));
}

/** Lebar panel tersimpan — LOKAL per PC, tidak disinkronkan antar pengguna. */
export function getStoredPanelWidth(): number {
  if (typeof window === "undefined") return PANEL_WIDTH_DEFAULT;
  const raw = window.localStorage.getItem(PANEL_WIDTH_KEY);
  if (raw === null) return PANEL_WIDTH_DEFAULT;
  return clampPanelWidth(Number.parseInt(raw, 10));
}

export function storePanelWidth(width: number): void {
  window.localStorage.setItem(PANEL_WIDTH_KEY, String(clampPanelWidth(width)));
}

/* ------------------------------------------------------------------ */
/* Kecepatan putar                                                     */
/* ------------------------------------------------------------------ */

const RATE_KEY = "musik-kantor:playbackRate";

/** Pilihan kecepatan yang ditawarkan panel suara. */
export const PLAYBACK_RATES = [0.75, 1, 1.25] as const;

/**
 * Kecepatan putar tersimpan — LOKAL per PC, sama seperti volume.
 *
 * Nilainya dibatasi ke daftar yang ditawarkan. localStorage bisa berisi apa
 * saja (termasuk hasil suntingan manual), dan kecepatan di luar 0.25–2 ditolak
 * player YouTube secara DIAM: kecepatannya tidak berubah dan tidak ada
 * petunjuk apa pun kenapa.
 */
export function getStoredPlaybackRate(): number {
  if (typeof window === "undefined") return 1;
  const parsed = Number.parseFloat(
    window.localStorage.getItem(RATE_KEY) ?? "1",
  );
  return (PLAYBACK_RATES as readonly number[]).includes(parsed) ? parsed : 1;
}

export function storePlaybackRate(rate: number): void {
  window.localStorage.setItem(RATE_KEY, String(rate));
}

/* ------------------------------------------------------------------ */
/* Mode tampilan area utama: beranda, video, atau lirik                */
/* ------------------------------------------------------------------ */

const STAGE_KEY = "musik-kantor:stage";

export type StageMode = "home" | "video" | "lyrics";

const STAGE_VALUES: readonly StageMode[] = ["home", "video", "lyrics"];

/**
 * Pilihan Beranda/Video/Lirik — LOKAL per PC, sama seperti volume.
 *
 * Satu orang menonton video tidak memaksa 29 PC lain ikut menontonnya.
 *
 * Nilai yang tidak dikenal jatuh ke "video", sama seperti sebelumnya. Itu yang
 * membuat nilai lama di localStorage tetap sah saat "home" ditambahkan, dan
 * yang menjaga agar nilai rusak tidak pernah menghasilkan panggung kosong.
 */
export function getStoredStage(): StageMode {
  if (typeof window === "undefined") return "video";
  const stored = window.localStorage.getItem(STAGE_KEY);
  return STAGE_VALUES.includes(stored as StageMode)
    ? (stored as StageMode)
    : "video";
}

export function storeStage(mode: StageMode): void {
  window.localStorage.setItem(STAGE_KEY, mode);
}


/* ------------------------------------------------------------------ */
/* Bunyi saat disebut di chat                                          */
/* ------------------------------------------------------------------ */

const MENTION_SOUND_KEY = "musik-kantor:mentionSound";

/**
 * Apakah bunyi dibunyikan saat seseorang menyebut nama kita. LOKAL per PC.
 *
 * Bawaannya MENYALA — gunanya notifikasi memang supaya terdengar. Tapi harus
 * bisa dimatikan: di kantor, bunyi yang tidak bisa dimatikan cepat jadi
 * gangguan, dan orang akan menutup aplikasinya alih-alih mencari saklarnya.
 *
 * Nilai yang belum pernah disetel dibaca sebagai menyala, bukan mati — itu
 * sebabnya yang dibandingkan adalah "0", bukan "1".
 */
export function getStoredMentionSound(): boolean {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(MENTION_SOUND_KEY) !== "0";
}

export function storeMentionSound(on: boolean): void {
  window.localStorage.setItem(MENTION_SOUND_KEY, on ? "1" : "0");
}

/* ------------------------------------------------------------------ */
/* Pesan chat terakhir yang sudah dibaca                               */
/* ------------------------------------------------------------------ */

const LAST_READ_PREFIX = "musik-kantor:chatRead:";

/**
 * Id pesan terakhir yang sudah dibaca, PER ROOM dan LOKAL per PC.
 *
 * Per room karena badge satu room tidak boleh terhapus karena orangnya
 * membuka chat room lain. Lokal karena "sudah saya baca" itu urusan PC ini,
 * bukan keadaan bersama yang perlu disimpan di database.
 */
export function getStoredLastRead(roomId: string): number {
  if (typeof window === "undefined") return 0;
  const raw = window.localStorage.getItem(LAST_READ_PREFIX + roomId);
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function storeLastRead(roomId: string, messageId: number): void {
  window.localStorage.setItem(LAST_READ_PREFIX + roomId, String(messageId));
}
