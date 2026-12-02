"use client";

import { useEffect } from "react";
import { CloseIcon } from "./Icons";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Baris tab — komponen yang SAMA dengan yang dipakai panel samping. */
  tabs: React.ReactNode;
  children: React.ReactNode;
  /** Ditampilkan di kepala panel, mis. jumlah pendengar. */
  subtitle?: string;
};

/**
 * Panel Antrean/Playlist/Aktivitas untuk ponsel.
 *
 * Di bawah breakpoint `md`, panel samping disembunyikan sepenuhnya — jadi
 * sebelum ini tidak ada jalan sama sekali untuk membuka ketiga daftar itu dari
 * ponsel.
 *
 * KENAPA IN-FLOW, BUKAN OVERLAY `fixed`
 *
 * Versi pertama memakai `fixed inset-x-0 bottom-0` beserta latar gelap
 * `fixed inset-0`. Diuji lewat DevTools Protocol, hasilnya: elemen teratas di
 * posisi tombol player bar adalah latar gelap itu — jadi player bar TIDAK bisa
 * ditekan selama panel terbuka. Padahal itulah satu-satunya alasan bentuk panel
 * ini dipilih dan bukan layar penuh.
 *
 * Menggeser panel ke atas sejauh tinggi player bar butuh angka tetap yang akan
 * salah begitu isi player bar berubah. Jadi panelnya dijadikan bagian dari
 * susunan kolom utama: ia duduk DI ATAS player bar, bukan menimpanya, sehingga
 * tidak ada tumpang tindih yang perlu dikompensasi sama sekali.
 *
 * Konsekuensi yang diterima: tanpa lapisan latar, tidak ada "tap di luar untuk
 * menutup". Penutupnya tombol tutup dan `Escape`. Pada panel yang menyatu
 * dengan susunan halaman, "di luar" itu area pencarian — menutup panel saat
 * orang menyentuh hasil pencarian justru akan mengagetkan.
 */
export function MobileSheet({
  open,
  onClose,
  tabs,
  children,
  subtitle,
}: Props) {
  /* Escape menutup. */
  useEffect(() => {
    if (!open) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <section
      aria-label="Antrean, playlist, dan aktivitas"
      className="flex max-h-[70dvh] flex-none flex-col border-t border-[var(--color-line)] bg-[var(--color-surface)] md:hidden"
    >
      {/* Pegangan visual: isyarat bahwa ini panel yang bisa ditutup. */}
      <div className="flex flex-none justify-center pt-2 pb-1">
        <span
          aria-hidden
          className="h-1 w-10 rounded-full bg-[var(--color-surface-3)]"
        />
      </div>

      <div className="flex flex-none items-center gap-2 px-3 pb-2">
        <div className="min-w-0 flex-1">{tabs}</div>

        <button
          type="button"
          onClick={onClose}
          title="Tutup"
          className="flex-none rounded-full p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      {subtitle && (
        <p className="flex-none px-4 pb-1 text-[11px] text-[var(--color-muted)]">
          {subtitle}
        </p>
      )}

      {/* overscroll-contain supaya gulir yang mencapai ujung daftar tidak
          diteruskan ke area di belakangnya. */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
        {children}
      </div>
    </section>
  );
}
