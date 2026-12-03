"use client";

import { useState } from "react";
import { AddIcon } from "./Icons";
import { TRACK_MIME, encodeTrack } from "@/lib/dnd";
import type { Track } from "@/lib/types";

type Props = {
  track: Track;
  /** Keterangan kecil di bawah artis, mis. "7x diputar". */
  note?: string | null;
  pending: boolean;
  onAdd: (track: Track) => void;
};

/**
 * Kartu lagu gaya YouTube Music: cover persegi besar, judul tebal satu baris,
 * artis di bawahnya dengan warna redup.
 *
 * Aksinya HANYA "antre", dan itu disengaja. Memutar langsung dari kartu akan
 * menuntut metadata lagu dikirim dari browser, sementara putar-sekarang di
 * playlist justru dibangun dengan membaca metadata dari database. Satu-satunya
 * hal yang boleh dilakukan semua orang adalah menambah ke antrean, jadi itulah
 * yang ada di kartu — dan tombolnya tidak perlu dibatasi siapa pun.
 */
export function TrackCard({ track, note, pending, onAdd }: Props) {
  const [dragging, setDragging] = useState(false);

  return (
    <li
      /*
       * Bisa diseret ke antrean atau ke playlist.
       *
       * Muatannya memakai jenis MIME tersendiri (lihat lib/dnd.ts), BUKAN
       * text/plain — jenis itu sudah dipakai antrean untuk id baris saat
       * menata urutan, dan memakainya di sini akan membuat lagu yang
       * dijatuhkan dibaca sebagai perintah memindahkan baris.
       */
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "copy";
        event.dataTransfer.setData(TRACK_MIME, encodeTrack(track));
        setDragging(true);
      }}
      onDragEnd={() => setDragging(false)}
      className={`group w-[160px] flex-none cursor-grab snap-start active:cursor-grabbing sm:w-[180px] ${
        dragging ? "opacity-40" : ""
      }`}
    >
      <button
        type="button"
        disabled={pending}
        onClick={() => onAdd(track)}
        title={`Masukkan "${track.title}" ke antrean`}
        className="relative block w-full overflow-hidden rounded-[var(--radius-card)] bg-[var(--color-surface-2)] transition disabled:opacity-50"
      >
        {track.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={track.thumbnailUrl}
            alt=""
            width={180}
            height={180}
            loading="lazy"
            className="aspect-square w-full object-cover transition duration-200 group-hover:brightness-[0.55]"
          />
        ) : (
          <div className="aspect-square w-full bg-[var(--color-surface-3)]" />
        )}

        {/*
         * Lapisan aksi muncul saat hover ATAU saat tombolnya mendapat fokus
         * keyboard. Tanpa focus-visible, pengguna keyboard tidak akan pernah
         * melihat bahwa kartunya bisa ditekan.
         */}
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-accent)] text-white shadow-lg">
            <AddIcon className="h-5 w-5" />
          </span>
        </span>
      </button>

      <p
        className="mt-2.5 truncate text-sm font-semibold leading-snug"
        title={track.title}
      >
        {track.title}
      </p>
      <p
        className="truncate text-[13px] text-[var(--color-muted)]"
        title={track.artist}
      >
        {track.artist || "—"}
      </p>
      {note && (
        <p className="truncate text-[11px] text-[var(--color-muted)]/70">
          {note}
        </p>
      )}
    </li>
  );
}
