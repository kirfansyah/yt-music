"use client";

import { useState } from "react";
import { CloseIcon } from "./Icons";

type Props = {
  roomName: string;
  defaultNickname: string;
  /**
   * Dipanggil DI DALAM penanganan klik, bukan lewat efek.
   *
   * Browser hanya mengizinkan audio dimulai sebagai akibat langsung dari
   * gerakan pengguna. Kalau pemutaran dibuka dari useEffect, panggilannya
   * sudah terlepas dari klik dan akan diblokir.
   */
  onJoin: (nickname: string) => void;
  /**
   * Bila ada, dialog bisa ditutup — dipakai saat dialog dibuka untuk MENGGANTI
   * nama, bukan untuk masuk pertama kali. Pada kunjungan pertama dialog ini
   * memang tidak boleh ditutup, karena satu klik itulah yang memberi izin audio.
   */
  onCancel?: () => void;
};

export function JoinDialog({
  roomName,
  defaultNickname,
  onJoin,
  onCancel,
}: Props) {
  const [nickname, setNickname] = useState(defaultNickname);

  const trimmed = nickname.trim();
  const canJoin = trimmed.length > 0;
  const isRename = Boolean(onCancel);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <form
        className="relative w-full max-w-sm rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-7 shadow-2xl"
        onSubmit={(event) => {
          event.preventDefault();
          if (canJoin) onJoin(trimmed);
        }}
      >
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            title="Tutup"
            className="absolute top-3 right-3 rounded-full p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        )}

        <div className="mb-1 flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--color-accent)] text-sm font-bold text-white">
            ♪
          </span>
          <h1 className="text-lg font-semibold">
            {isRename ? "Ganti nama" : roomName}
          </h1>
        </div>

        <p className="mb-6 text-sm leading-relaxed text-[var(--color-muted)]">
          {isRename
            ? "Nama ini yang muncul di antrean pada lagu yang kamu tambahkan."
            : "Satu antrean untuk semua. Lagu yang kamu tambahkan akan terdengar di semua komputer yang bergabung, pada detik yang sama."}
        </p>

        <label
          htmlFor="nickname"
          className="mb-2 block text-xs font-medium tracking-wide text-[var(--color-muted)] uppercase"
        >
          Nama kamu
        </label>
        <input
          id="nickname"
          autoFocus
          value={nickname}
          maxLength={32}
          placeholder="mis. Budi"
          onChange={(event) => setNickname(event.target.value)}
          className="mb-5 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2.5 text-sm outline-none transition focus:border-[var(--color-accent)]"
        />

        <button
          type="submit"
          disabled={!canJoin}
          className="w-full rounded-full bg-[var(--color-accent)] py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isRename ? "Simpan nama" : "Gabung & mulai dengar"}
        </button>

        {!isRename && (
          <p className="mt-4 text-center text-xs leading-relaxed text-[var(--color-muted)]">
            Volume diatur sendiri di tiap komputer — tidak mengganggu yang lain.
          </p>
        )}
      </form>
    </div>
  );
}
