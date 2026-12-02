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
