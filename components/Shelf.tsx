"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "./Icons";

type Props = {
  title: string;
  children: React.ReactNode;
};

/**
 * Rak kartu mendatar bergaya YouTube Music.
 *
 * `min-w-0` pada <section> itu WAJIB, bukan hiasan. Flex item punya
 * `min-width: auto` secara bawaan, sehingga lebar isi rak akan mendorong lebar
 * induknya dan membuat SELURUH HALAMAN bisa digulir ke samping di layar sempit.
 * Itu sudah terukur sebelumnya di header, dan rak mendatar adalah penyebab yang
 * paling klasik.
 *
 * Tombol panah hanya muncul bila isinya memang tidak muat. Tombol panah yang
 * tidak melakukan apa-apa lebih buruk daripada tidak ada tombol sama sekali.
 */
export function Shelf({ title, children }: Props) {
  const trackRef = useRef<HTMLUListElement>(null);

  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const [scrollable, setScrollable] = useState(false);

  const sync = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;

    // Satu piksel toleransi: scrollLeft bisa pecahan setelah penggulung mulus,
    // dan tanpa toleransi tombol di ujung akan terlihat masih aktif.
    const max = track.scrollWidth - track.clientWidth;
    setScrollable(max > 1);
    setCanLeft(track.scrollLeft > 1);
    setCanRight(track.scrollLeft < max - 1);
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    sync();

    /*
     * ResizeObserver, bukan hanya event resize jendela.
     *
     * Lebar rak juga berubah saat pembatas panel kanan digeser — jendela tidak
     * berubah ukuran sama sekali saat itu. Tanpa ini, tombol panah akan
     * menunjukkan keadaan yang sudah basi setelah panel digeser.
     */
    const observer = new ResizeObserver(sync);
    observer.observe(track);

    track.addEventListener("scroll", sync, { passive: true });
    return () => {
      observer.disconnect();
      track.removeEventListener("scroll", sync);
    };
  }, [sync, children]);

  const scrollBy = (direction: -1 | 1) => {
    const track = trackRef.current;
    if (!track) return;
    // Satu "halaman" dikurangi sedikit, supaya kartu di tepi tetap terlihat
    // sebagian dan jelas bahwa masih ada lanjutannya.
    track.scrollBy({ left: direction * (track.clientWidth * 0.85), behavior: "smooth" });
  };

  const arrow =
    "grid h-8 w-8 place-items-center rounded-full bg-[var(--color-surface-2)] text-[var(--color-text)] transition hover:bg-[var(--color-surface-hover)] disabled:opacity-30 disabled:hover:bg-[var(--color-surface-2)]";

  return (
    <section className="min-w-0">
      <div className="mb-3 flex items-end gap-3">
        <h2 className="min-w-0 flex-1 truncate text-xl font-bold tracking-tight sm:text-2xl">
          {title}
        </h2>

        {scrollable && (
          <div className="hidden flex-none gap-1.5 sm:flex">
            <button
              type="button"
              aria-label="Geser ke kiri"
              disabled={!canLeft}
              onClick={() => scrollBy(-1)}
              className={arrow}
            >
              <ChevronLeftIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Geser ke kanan"
              disabled={!canRight}
              onClick={() => scrollBy(1)}
              className={arrow}
            >
              <ChevronRightIcon className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <ul
        ref={trackRef}
        className="shelf-scroll flex snap-x gap-4 overflow-x-auto pb-1"
      >
        {children}
      </ul>
    </section>
  );
}

/** Kerangka rak selagi datanya dimuat. */
export function ShelfSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <section className="min-w-0">
      <div className="mb-3 h-6 w-52 animate-pulse rounded bg-[var(--color-surface-2)]" />
      <ul className="flex gap-4 overflow-hidden pb-1">
        {Array.from({ length: cards }).map((_, index) => (
          <li key={index} className="w-[160px] flex-none sm:w-[180px]">
            <div className="aspect-square w-full animate-pulse rounded-[var(--radius-card)] bg-[var(--color-surface-2)]" />
            <div className="mt-2.5 h-3.5 w-4/5 animate-pulse rounded bg-[var(--color-surface-2)]" />
            <div className="mt-2 h-3 w-3/5 animate-pulse rounded bg-[var(--color-surface-2)]" />
          </li>
        ))}
      </ul>
    </section>
  );
}
