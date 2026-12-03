"use client";

import { useEffect, useRef } from "react";

type Props = {
  title: string;
  message: string;
  confirmLabel?: string;
  /** Tampilan merah untuk tindakan yang tidak bisa dibatalkan. */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Konfirmasi untuk tindakan yang TIDAK BISA DIBATALKAN.
 *
 * Perlu ditegaskan apa gunanya: ini mencegah KEKELIRUAN, bukan membatasi
 * wewenang. Siapa pun yang memanggil endpoint-nya langsung tetap diizinkan —
 * penegakan wewenang ada di server, dan dialog di browser tidak pernah menjadi
 * kontrol akses.
 *
 * Dipakai untuk hapus playlist dan hapus room, dua hal yang menghapus kerja
 * orang lain tanpa jalan kembali.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = "Hapus",
  danger = true,
  onConfirm,
  onCancel,
}: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  /*
   * Fokus awal jatuh ke BATAL, bukan ke tombol hapus.
   *
   * Dialog yang muncul dengan fokus di tombol merah berarti satu tekan Enter —
   * yang mungkin masih tersisa dari interaksi sebelumnya — langsung menghapus.
   * Itu persis kekeliruan yang ingin dicegah dialog ini.
   */
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-6 shadow-2xl">
        <h2 className="mb-2 text-base font-semibold">{title}</h2>
        <p className="mb-6 text-sm leading-relaxed text-[var(--color-muted)]">
          {message}
        </p>

        <div className="flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="rounded-full px-4 py-2 text-sm font-medium text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-full px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 ${
              danger
                ? "bg-[var(--color-accent)]"
                : "bg-[var(--color-surface-3)]"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
