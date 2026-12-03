"use client";

import { useEffect, useRef, useState } from "react";
import { MutedIcon, VolumeIcon } from "./Icons";
import { PLAYBACK_RATES } from "@/lib/nickname";

type Props = {
  volume: number;
  muted: boolean;
  playbackRate: number;
  onVolumeChange: (volume: number) => void;
  onToggleMuted: () => void;
  onPlaybackRateChange: (rate: number) => void;
  className?: string;
};

/**
 * Pengaturan suara untuk PC ini saja.
 *
 * KENAPA BUKAN EQUALIZER, dan ini perlu dinyatakan:
 *
 * Equalizer menuntut Web Audio API memegang audionya. Di sini audionya diputar
 * di dalam iframe YouTube yang BEDA ORIGIN, jadi halaman ini tidak pernah
 * memegangnya: `createMediaElementSource` pada media lintas-origin menghasilkan
 * senyap karena CORS, dan elemen audionya sendiri berada di dalam dokumen
 * YouTube yang tidak bisa dijangkau skrip kita. IFrame API hanya menyediakan
 * `setVolume` dan `setPlaybackRate` — tidak ada satu pun kontrol nada.
 *
 * Jadi panel ini sengaja hanya memuat yang BENAR-BENAR bekerja. Memasang slider
 * bass/treble yang tidak mengubah apa pun akan terlihat seperti fitur, padahal
 * hanya hiasan yang menipu.
 *
 * Semuanya lokal per PC: mengubah apa pun di sini tidak mengganggu orang lain.
 */

/** Preset volume. Angka tetap, bukan pengali. */
const PRESETS: { label: string; volume: number }[] = [
  { label: "Senyap", volume: 15 },
  { label: "Kerja", volume: 40 },
  { label: "Kencang", volume: 85 },
];

export function SoundPanel({
  volume,
  muted,
  playbackRate,
  onVolumeChange,
  onToggleMuted,
  onPlaybackRateChange,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Pengaturan suara (hanya di PC ini)"
        className={className}
      >
        {muted ? (
          <MutedIcon className="h-[18px] w-[18px]" />
        ) : (
          <VolumeIcon className="h-[18px] w-[18px]" />
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-50 mt-1 w-64 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3 shadow-2xl"
        >
          <p className="mb-3 text-[11px] font-semibold tracking-wide text-[var(--color-muted)] uppercase">
            Suara · hanya di PC ini
          </p>

          {/* --- volume --- */}
          <div className="mb-3 flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleMuted}
              title={muted ? "Suarakan" : "Bisukan"}
              className="flex-none rounded-full p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
            >
              {muted ? (
                <MutedIcon className="h-4 w-4" />
              ) : (
                <VolumeIcon className="h-4 w-4" />
              )}
            </button>

            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              aria-label="Volume PC ini"
              onChange={(event) => onVolumeChange(Number(event.target.value))}
              className="h-1 min-w-0 flex-1 appearance-none rounded-full bg-[var(--color-surface-3)] accent-[var(--color-text)]"
            />

            <span className="w-8 flex-none text-right text-xs tabular-nums text-[var(--color-muted)]">
              {muted ? "0" : volume}
            </span>
          </div>

          {/* --- preset --- */}
          <div className="mb-4 flex gap-1.5">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onVolumeChange(preset.volume)}
                aria-pressed={!muted && volume === preset.volume}
                className={`flex-1 rounded-full py-1.5 text-[11px] font-medium transition ${
                  !muted && volume === preset.volume
                    ? "bg-[var(--color-surface-hover)] text-[var(--color-text)]"
                    : "bg-[var(--color-surface-2)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* --- kecepatan --- */}
          <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-[var(--color-muted)] uppercase">
            Kecepatan
          </p>
          <div className="mb-3 flex gap-1.5">
            {PLAYBACK_RATES.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => onPlaybackRateChange(rate)}
                aria-pressed={playbackRate === rate}
                className={`flex-1 rounded-full py-1.5 text-[11px] font-medium tabular-nums transition ${
                  playbackRate === rate
                    ? "bg-[var(--color-surface-hover)] text-[var(--color-text)]"
                    : "bg-[var(--color-surface-2)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
                }`}
              >
                {rate}&times;
              </button>
            ))}
          </div>

          {/*
            Keterangan jujur, menyebut SEBABNYA — bukan sekadar "tidak
            tersedia". Tanpa sebabnya, orang akan mengira fiturnya belum dibuat
            dan menunggu, atau mengira aplikasinya kurang lengkap.
          */}
          <p className="border-t border-[var(--color-line)] pt-2.5 text-[11px] leading-relaxed text-[var(--color-muted)]">
            Bass dan treble tidak bisa diatur: audionya diputar YouTube di dalam
            iframe terpisah, jadi aplikasi ini tidak pernah memegang suaranya.
          </p>
        </div>
      )}
    </div>
  );
}
