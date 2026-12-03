"use client";

import { useEffect, useRef } from "react";
import { useLyrics } from "@/hooks/useLyrics";
import { findActiveLineIndex, isInstrumentalLine, isSynced } from "@/lib/lyrics";
import { formatDuration } from "@/lib/format";
import { CloseIcon } from "./Icons";
import type { QueueItem } from "@/lib/types";

type Props = {
  roomName: string;
  currentItem: QueueItem | null;
  upNext: QueueItem[];
  positionMs: number;
  listeners: number;
  onClose: () => void;
};

/**
 * Tampilan layar penuh untuk monitor bersama di kantor.
 *
 * Dibaca dari jauh, jadi semuanya besar: cover, judul, dan baris lirik yang
 * sedang dinyanyikan. Karena posisi pemutaran sudah disinkronkan ke clock
 * server, baris yang menyala di sini sama persis dengan yang terdengar.
 *
 * Tidak ada satu pun kontrol pemutaran di sini, dan itu disengaja: monitor
 * bersama biasanya tidak dijaga siapa pun, dan tombol jeda yang bisa ditekan
 * siapa saja yang lewat adalah yang terakhir dibutuhkan.
 */
export function TvMode({
  roomName,
  currentItem,
  upNext,
  positionMs,
  listeners,
  onClose,
}: Props) {
  const { lyrics } = useLyrics(currentItem?.video_id ?? null, true);
  const activeRef = useRef<HTMLParagraphElement>(null);

  const synced = lyrics ? isSynced(lyrics) : false;
  const activeIndex =
    synced && lyrics ? findActiveLineIndex(lyrics.lines, positionMs) : -1;

  /* Escape menutup; itu satu-satunya jalan keluar yang pasti ada di keyboard. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /*
   * Layar penuh diminta dari dalam efek yang dipicu klik pembukaan dialog ini.
   *
   * Browser hanya mengizinkan requestFullscreen() sebagai akibat gestur
   * pengguna, dan penolakannya dibiarkan diam: mode TV tetap berguna sebagai
   * tampilan satu halaman penuh walau tanpa layar penuh sungguhan.
   */
  useEffect(() => {
    void document.documentElement.requestFullscreen?.().catch(() => {});
    return () => {
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    };
  }, []);

  /* Baris aktif digulirkan ke tengah, sama seperti di LyricsOverlay. */
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeIndex]);

  const duration = currentItem?.duration_ms ?? 0;
  const progress =
    duration > 0 ? Math.min(100, (positionMs / duration) * 100) : 0;

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-[var(--color-bg)]">
      <header className="flex flex-none items-center gap-3 px-6 py-4">
        <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[var(--color-accent)] text-sm font-bold text-white">
          ♪
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{roomName}</p>
          <p className="text-xs text-[var(--color-muted)]">
            {listeners} pendengar
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Keluar dari mode TV (Esc)"
          className="flex-none rounded-full p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
        >
          <CloseIcon className="h-5 w-5" />
        </button>
      </header>

      {!currentItem ? (
        <div className="flex flex-1 items-center justify-center px-6">
          <p className="text-center text-xl text-[var(--color-muted)]">
            Belum ada lagu yang diputar.
          </p>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 gap-8 px-6 pb-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* Kiri: cover besar + judul */}
          <div className="flex min-h-0 flex-col items-center justify-center gap-6">
            {currentItem.thumbnail_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={currentItem.thumbnail_url}
                alt=""
                className="aspect-square w-full max-w-[min(42vh,420px)] rounded-2xl object-cover shadow-2xl"
              />
            ) : (
              <div className="aspect-square w-full max-w-[min(42vh,420px)] rounded-2xl bg-[var(--color-surface-2)]" />
            )}

            <div className="w-full max-w-xl text-center">
              <p className="truncate text-2xl font-bold sm:text-3xl">
                {currentItem.title}
              </p>
              <p className="mt-1 truncate text-base text-[var(--color-muted)]">
                {currentItem.artist}
              </p>

              <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-3)]">
                <div
                  className="h-full rounded-full bg-[var(--color-accent)] transition-[width] duration-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-xs tabular-nums text-[var(--color-muted)]">
                <span>{formatDuration(positionMs)}</span>
                <span>{formatDuration(duration)}</span>
              </div>
            </div>
          </div>

          {/* Kanan: lirik bersinkron, lalu antrean berikutnya */}
          <div className="flex min-h-0 flex-col gap-6">
            <div className="min-h-0 flex-1 overflow-y-auto">
              {synced && lyrics ? (
                <div className="space-y-3 py-6">
                  {lyrics.lines.map((line, index) => (
                    <p
                      key={`${line.startMs}-${index}`}
                      ref={index === activeIndex ? activeRef : undefined}
                      className={`text-xl leading-snug transition-colors duration-200 sm:text-2xl ${
                        index === activeIndex
                          ? "font-bold text-[var(--color-text)]"
                          : "text-[var(--color-muted)]/45"
                      }`}
                    >
                      {isInstrumentalLine(line.text) ? "♪" : line.text}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="py-6 text-base text-[var(--color-muted)]">
                  Lirik bersinkron tidak tersedia untuk lagu ini.
                </p>
              )}
            </div>

            {upNext.length > 0 && (
              <div className="flex-none border-t border-[var(--color-line)] pt-4">
                <p className="mb-2 text-xs font-semibold tracking-wide text-[var(--color-muted)] uppercase">
                  Berikutnya
                </p>
                <ul className="space-y-1.5">
                  {upNext.slice(0, 4).map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center gap-3 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {item.title}
                      </span>
                      <span className="flex-none truncate text-xs text-[var(--color-muted)]">
                        {item.added_by}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
