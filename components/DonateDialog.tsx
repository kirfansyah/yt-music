"use client";

import { useEffect, useState } from "react";
import { CloseIcon } from "./Icons";

type Props = { onClose: () => void };

/** Keterangan merchant, sesuai QRIS yang disediakan pemilik aplikasi. */
const MERCHANT = "SOFTWARE";
const NMID = "ID1026474243288";

/**
 * Popup dukungan: menampilkan QRIS supaya bisa dipindai langsung dari layar.
 *
 * Tidak mengumpulkan data apa pun dan tidak mengirim apa pun ke mana pun —
 * hanya menampilkan gambar statis dari `public/qris.jpg` milik pemilik aplikasi
 * sendiri. Tidak ada pelacakan, tidak ada pihak ketiga.
 */
export function DonateDialog({ onClose }: Props) {
  /**
   * Gambar QRIS disediakan terpisah sebagai berkas, jadi bisa saja belum ada.
   *
   * Keadaan itu ditangani dengan SENGAJA: gambar rusak dengan ikon pecah
   * membuat popup terlihat seperti kesalahan aplikasi. Yang ditampilkan
   * sebagai gantinya tetap berguna — NMID-nya bisa dimasukkan manual di
   * aplikasi pembayaran.
   */
  const [imageFailed, setImageFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function copyNmid() {
    try {
      await navigator.clipboard.writeText(NMID);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API butuh konteks aman dan izin; kalau ditolak, NMID-nya
      // tetap terlihat di layar untuk disalin manual.
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="relative max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          title="Tutup"
          className="absolute top-4 right-4 rounded-full p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
        >
          <CloseIcon className="h-4 w-4" />
        </button>

        <h2 className="mb-1 text-lg font-semibold">Dukung aplikasi ini</h2>
        <p className="mb-5 text-xs leading-relaxed text-[var(--color-muted)]">
          Pindai QRIS di bawah dengan aplikasi apa pun yang berlogo QRIS. Jumlah
          berapa pun tidak masalah — dan tidak memberi fitur tambahan apa pun.
        </p>

        {/*
          Latar PUTIH dipasang di belakang QR, bukan mengikuti tema gelap.
          Kode QR butuh kontras terang-gelap yang benar; QR gelap di atas latar
          gelap gagal dipindai, dan kegagalannya tidak jelas sebabnya bagi yang
          memindai.
        */}
        {imageFailed ? (
          <div className="mb-4 rounded-xl border border-dashed border-[var(--color-line)] bg-[var(--color-surface-2)] px-4 py-8 text-center">
            <p className="mb-1 text-sm font-medium">Gambar QRIS belum ada</p>
            <p className="text-xs leading-relaxed text-[var(--color-muted)]">
              Berkasnya belum dipasang di{" "}
              <code className="rounded bg-[var(--color-surface-3)] px-1 py-0.5">
                public/qris.jpg
              </code>
              . Untuk sementara, masukkan NMID di bawah secara manual lewat
              aplikasi pembayaran.
            </p>
          </div>
        ) : (
          <div className="mb-4 overflow-hidden rounded-xl bg-white p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/qris.jpg"
              alt={`Kode QRIS ${MERCHANT}`}
              onError={() => setImageFailed(true)}
              className="mx-auto block h-auto w-full max-w-[320px]"
            />
          </div>
        )}

        <dl className="mb-4 space-y-1.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2.5 text-xs">
          <div className="flex gap-2">
            <dt className="flex-none text-[var(--color-muted)]">Merchant</dt>
            <dd className="min-w-0 flex-1 truncate text-right font-medium">
              {MERCHANT}
            </dd>
          </div>
          <div className="flex items-center gap-2">
            <dt className="flex-none text-[var(--color-muted)]">NMID</dt>
            <dd className="min-w-0 flex-1 truncate text-right font-mono">
              {NMID}
            </dd>
          </div>
        </dl>

        <button
          type="button"
          onClick={() => void copyNmid()}
          className="w-full rounded-full border border-[var(--color-line)] py-2 text-xs font-medium text-[var(--color-muted)] transition hover:border-[var(--color-accent)]/50 hover:text-[var(--color-text)]"
        >
          {copied ? "NMID disalin" : "Salin NMID"}
        </button>
      </div>
    </div>
  );
}
