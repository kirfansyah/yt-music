"use client";

import { AddIcon } from "./Icons";
import type { Track } from "@/lib/types";

type Props = {
  track: Track;
  /** Keterangan kecil di bawah artis, mis. "7x diputar". */
  note?: string | null;
  pending: boolean;
  onAdd: (track: Track) => void;
};

/**
 * Kartu lagu gaya YouTube Music: cover persegi, judul dan artis satu baris.
 *
 * Aksinya HANYA "antre", dan itu disengaja. Memutar langsung dari kartu akan
 * menuntut metadata lagu dikirim dari browser, sementara putar-sekarang di
 * playlist justru dibangun dengan membaca metadata dari database. Satu-satunya
 * hal yang boleh dilakukan semua orang adalah menambah ke antrean, jadi itulah
 * yang ada di kartu — dan tombolnya tidak perlu dibatasi siapa pun.
 */
export function TrackCard({ track, note, pending, onAdd }: Props) {
  return (
    <li className="group w-[150px] flex-none snap-start">
      <button
        type="button"
        disabled={pending}
        onClick={() => onAdd(track)}
        title={`Masukkan "${track.title}" ke antrean`}
        className="relative block w-full overflow-hidden rounded-xl bg-[var(--color-surface-2)] transition disabled:opacity-50"
      >
        {track.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={track.thumbnailUrl}
            alt=""
            width={150}
            height={150}
            loading="lazy"
            className="aspect-square w-full object-cover transition group-hover:brightness-75"
          />
        ) : (
          <div className="aspect-square w-full bg-[var(--color-surface-3)]" />
        )}

        {/*
         * Lapisan aksi muncul saat hover ATAU saat tombolnya mendapat fokus
         * keyboard. Tanpa focus-visible, pengguna keyboard tidak akan pernah
         * melihat bahwa kartunya bisa ditekan.
         */}
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-accent)] text-white shadow-lg">
            <AddIcon className="h-5 w-5" />
          </span>
        </span>
      </button>

      <p className="mt-2 truncate text-sm font-medium" title={track.title}>
        {track.title}
      </p>
      <p
        className="truncate text-xs text-[var(--color-muted)]"
        title={track.artist}
      >
        {track.artist || "—"}
      </p>
      {note && (
        <p className="truncate text-[11px] text-[var(--color-muted)]">{note}</p>
      )}
    </li>
  );
}
