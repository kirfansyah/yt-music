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
  /** Menentukan pintasan mana yang ditandai "butuh pengatur". */
  isAdmin: boolean;
  /** Bunyi saat seseorang menyebut nama kita di chat. LOKAL per PC. */
  mentionSound: boolean;
  onMentionSoundChange: (on: boolean) => void;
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

/**
 * Pintasan keyboard, disalin dari hooks/useKeyboardShortcuts.ts.
 *
 * Disimpan sebagai data di sini, bukan diimpor dari hook-nya: hook itu memetakan
 * tombol ke FUNGSI, sedangkan yang dibutuhkan di sini adalah keterangan untuk
 * dibaca manusia. Memaksa satu struktur melayani keduanya hanya membuat hook-nya
 * memikirkan tampilan.
 */
const PINTASAN: { tombol: string; aksi: string; pengatur?: boolean }[] = [
  { tombol: "Spasi / K", aksi: "Putar atau jeda", pengatur: true },
  { tombol: "N / P", aksi: "Lagu berikutnya / sebelumnya", pengatur: true },
  { tombol: "← →", aksi: "Geser 5 detik", pengatur: true },
  { tombol: "M", aksi: "Bisukan (hanya PC ini)" },
  { tombol: "L", aksi: "Buka / tutup lirik" },
  { tombol: "/", aksi: "Lompat ke kotak pencarian" },
];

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
  isAdmin,
  mentionSound,
  onMentionSoundChange,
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
            Daftar pintasan.

            Ditaruh di sini, bukan di dialog tersendiri: panel ini sudah berisi
            kontrol lokal per-PC, jadi tempatnya masuk akal dan tidak menambah
            satu ikon lagi di header.

            Penanda "pengatur" penting: tanpa itu, peserta biasa akan menekan
            Spasi, tidak terjadi apa-apa, lalu mengira pintasannya rusak —
            padahal memang hanya pengatur yang boleh mengubah pemutaran room.
          */}
          <div className="mb-3 border-t border-[var(--color-line)] pt-2.5">
            <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-[var(--color-muted)] uppercase">
              Pintasan keyboard
            </p>
            <ul className="space-y-1 text-[11px] text-[var(--color-muted)]">
              {PINTASAN.map((p) => (
                <li key={p.tombol} className="flex items-baseline gap-2">
                  <kbd className="flex-none rounded border border-[var(--color-line)] bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--color-text)]">
                    {p.tombol}
                  </kbd>
                  <span className="min-w-0 flex-1">{p.aksi}</span>
                  {p.pengatur && (
                    <span
                      className={`flex-none text-[10px] ${
                        isAdmin
                          ? "text-[var(--color-muted)]/60"
                          : "text-[var(--color-accent)]"
                      }`}
                      title={
                        isAdmin
                          ? "Kamu pengatur room ini, jadi pintasan ini aktif"
                          : "Hanya pengatur yang bisa mengubah pemutaran room"
                      }
                    >
                      pengatur
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--color-muted)]/80">
              Tidak berlaku selagi mengetik atau selagi ada dialog terbuka.
            </p>
          </div>

          {/*
            Bunyi saat disebut di chat.

            Harus bisa dimatikan: di kantor, bunyi yang tidak bisa dimatikan
            cepat jadi gangguan, dan orang akan menutup aplikasinya alih-alih
            mencari saklarnya. Lokal per PC, seperti volume.
          */}
          <label className="flex cursor-pointer items-start gap-2.5 border-t border-[var(--color-line)] pt-2.5">
            <input
              type="checkbox"
              checked={mentionSound}
              onChange={(event) => onMentionSoundChange(event.target.checked)}
              className="mt-0.5 h-4 w-4 flex-none accent-[var(--color-accent)]"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-medium">
                Bunyi saat disebut di chat
              </span>
              <span className="block text-[11px] leading-relaxed text-[var(--color-muted)]">
                Dua nada pendek saat ada yang menulis <code>@nama</code> kamu.
                Browser hanya mengizinkan bunyi setelah ada klik di halaman —
                aturan yang sama dengan musiknya.
              </span>
            </span>
          </label>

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
