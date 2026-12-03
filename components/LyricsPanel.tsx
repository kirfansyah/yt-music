"use client";

import { useEffect, useRef, useState } from "react";
import { useLyrics } from "@/hooks/useLyrics";
import { findActiveLineIndex, isInstrumentalLine, isSynced } from "@/lib/lyrics";
import { CloseIcon } from "./Icons";
import type { QueueItem } from "@/lib/types";

type Props = {
  item: QueueItem;
  /** Posisi pemutaran menurut state room — sudah dikoreksi ke clock server. */
  positionMs: number;
  onClose: () => void;
};

/** Berapa lama gulir otomatis berhenti setelah pengguna menggulir sendiri. */
const MANUAL_SCROLL_PAUSE_MS = 6000;

/**
 * Lirik, dirender DI DALAM area utama — bukan sebagai lapisan layar penuh.
 *
 * Sebelumnya `fixed inset-0`, dan itu menutupi player bar sehingga kontrol
 * pemutaran hilang selama lirik terbuka. Sekarang ia menggantikan isi `<main>`,
 * jadi header, panel kanan, dan player bar tetap bisa dipakai.
 *
 * Konsekuensi yang menentukan bentuk komponen ini: `<main>` SUDAH punya
 * `overflow-y-auto`. Jadi panel ini sengaja TIDAK membuat area gulir sendiri —
 * dua lapis area gulir bersarang membuat gulir di ponsel terasa tersangkut,
 * karena sentuhan bisa menggulirkan lapisan yang salah. `scrollIntoView`
 * menggulirkan `<main>`, dan itu memang yang diinginkan.
 *
 * Baris yang menyala ditentukan dari `positionMs`, yang berasal dari state room
 * dan sudah dikoreksi ke clock server. Akibatnya baris yang sama menyala di
 * semua PC pada saat yang sama — tanpa mekanisme sinkronisasi tambahan.
 */
export function LyricsPanel({ item, positionMs, onClose }: Props) {
  const { lyrics, loading, error } = useLyrics(item.video_id, true);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLParagraphElement | null>(null);

  /**
   * Gulir otomatis dihentikan sementara saat pengguna menggulir sendiri.
   *
   * Tanpa ini, setiap baris baru akan menarik tampilan kembali ke posisi aktif,
   * sehingga mustahil membaca lirik ke depan — terasa seperti halaman yang
   * melawan penggunanya.
   */
  const [autoScroll, setAutoScroll] = useState(true);
  const pauseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const synced = isSynced(lyrics);
  const activeIndex = synced
    ? findActiveLineIndex(lyrics!.lines, positionMs)
    : -1;

  /* Escape menutup. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /* Jaga baris aktif tetap di tengah. */
  useEffect(() => {
    if (!autoScroll || activeIndex < 0) return;
    activeRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeIndex, autoScroll]);

  useEffect(() => {
    return () => {
      if (pauseTimer.current) clearTimeout(pauseTimer.current);
    };
  }, []);

  function pauseAutoScroll() {
    setAutoScroll(false);
    if (pauseTimer.current) clearTimeout(pauseTimer.current);
    pauseTimer.current = setTimeout(
      () => setAutoScroll(true),
      MANUAL_SCROLL_PAUSE_MS,
    );
  }

  return (
    <div className="min-w-0">
      {/*
        Kepala dibuat sticky.

        Tanpa itu ia tergulir hilang bersama liriknya, dan satu-satunya jalan
        menutup lirik tinggal tombol Escape — yang tidak ada di ponsel.

        `-mx-3 px-3 lg:-mx-6 lg:px-6` membatalkan padding <main> lalu
        memasangnya kembali di dalam, supaya latar sticky-nya menutup penuh
        selebar area dan teks lirik tidak terlihat lewat di celah tepinya.
      */}
      <header className="sticky top-0 z-10 -mx-3 mb-2 flex items-center gap-4 border-b border-[var(--color-line)] bg-[var(--color-bg)]/95 px-3 py-3 backdrop-blur lg:-mx-6 lg:px-6">
        {item.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.thumbnail_url}
            alt=""
            width={56}
            height={56}
            className="h-14 w-14 flex-none rounded object-cover"
          />
        ) : (
          <div className="h-14 w-14 flex-none rounded bg-[var(--color-surface-2)]" />
        )}

        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold">{item.title}</p>
          <p className="truncate text-sm text-[var(--color-muted)]">
            {item.artist}
          </p>
        </div>

        {!autoScroll && synced && (
          <button
            type="button"
            onClick={() => setAutoScroll(true)}
            className="flex-none rounded-full bg-[var(--color-surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--color-muted)] transition hover:text-[var(--color-text)]"
          >
            Ikuti lagu lagi
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          title="Tutup lirik (Esc)"
          className="flex-none rounded-full p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
        >
          <CloseIcon className="h-5 w-5" />
        </button>
      </header>

      {/*
        Isi.

        Tidak ada `overflow-y-auto` di sini — penggulirannya milik <main>.
        Penanganan wheel/touch tetap dipasang di sini karena event-nya
        menggelembung dari anak-anaknya, jadi jeda gulir-otomatis tetap bekerja.
      */}
      <div
        ref={scrollRef}
        onWheel={pauseAutoScroll}
        onTouchMove={pauseAutoScroll}
        className="py-8"
      >
        {loading ? (
          <p className="text-center text-sm text-[var(--color-muted)]">
            Memuat lirik...
          </p>
        ) : error ? (
          <p className="text-center text-sm text-[var(--color-accent)]">
            {error}
          </p>
        ) : !lyrics ? (
          <div className="text-center">
            <p className="mb-1 text-base font-medium">
              Lagu ini tidak punya lirik
            </p>
            <p className="text-sm text-[var(--color-muted)]">
              Tidak semua lagu menyediakannya di YouTube Music.
            </p>
          </div>
        ) : synced ? (
          <div className="mx-auto max-w-2xl space-y-5">
            {lyrics.lines.map((line, index) => {
              const isActive = index === activeIndex;
              const instrumental = isInstrumentalLine(line.text);

              return (
                <p
                  key={`${line.startMs}-${index}`}
                  ref={isActive ? activeRef : undefined}
                  className={`transition-all duration-300 ${
                    instrumental
                      ? "text-xl text-[var(--color-muted)]/40"
                      : isActive
                        ? "text-2xl font-semibold text-[var(--color-text)] sm:text-3xl"
                        : "text-xl text-[var(--color-muted)]/50 sm:text-2xl"
                  }`}
                >
                  {line.text}
                </p>
              );
            })}
          </div>
        ) : (
          /*
            Lirik tanpa penanda waktu ditampilkan utuh TANPA sorotan.
            Memaksa sorotan dari perkiraan waktu akan selalu terasa salah —
            lebih baik jujur bahwa sinkronisasinya tidak tersedia.
          */
          <div className="mx-auto max-w-2xl">
            <p className="mb-6 text-center text-xs text-[var(--color-muted)]">
              Lirik lagu ini tidak bersinkron waktu, jadi tidak ada baris yang
              disorot.
            </p>
            <p className="text-lg leading-relaxed whitespace-pre-wrap text-[var(--color-text)]/90 sm:text-xl">
              {lyrics.plainText}
            </p>
          </div>
        )}
      </div>

      {/*
        Atribusi penyedia lirik.

        Memakai <p>, BUKAN <footer>. Sejak panel ini pindah ke dalam <main>,
        sebuah <footer> di sini membuat halaman punya DUA footer — dan
        `document.querySelector('footer')` lalu mengembalikan yang ini, bukan
        player bar. Itu sudah sempat membuat pengukuran tata letak salah
        menyimpulkan player bar tidak terlihat. Player bar adalah satu-satunya
        footer halaman ini, dan sebaiknya tetap begitu.
      */}
      {lyrics?.source && (
        <p className="border-t border-[var(--color-line)] px-5 py-2 text-center text-[11px] text-[var(--color-muted)]">
          {lyrics.source}
        </p>
      )}
    </div>
  );
}
