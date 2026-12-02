"use client";

import { formatDuration } from "@/lib/format";
import { AddIcon } from "./Icons";
import { AddToPlaylistButton } from "./AddToPlaylistButton";
import type { PlaylistWithCount } from "@/hooks/usePlaylists";
import type { Track } from "@/lib/types";

type Props = {
  tracks: Track[];
  loading: boolean;
  error: string | null;
  query: string;
  pendingVideoIds: Set<string>;
  playlists: PlaylistWithCount[];
  /** Menyimpan lagu ke playlist bersama hanya untuk pengatur. */
  isAdmin: boolean;
  onAdd: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  onCreatePlaylist: (name: string) => Promise<string | null>;
};

export function SearchResults({
  tracks,
  loading,
  error,
  query,
  pendingVideoIds,
  playlists,
  isAdmin,
  onAdd,
  onAddToPlaylist,
  onCreatePlaylist,
}: Props) {
  if (loading) {
    return (
      <ul className="space-y-1">
        {Array.from({ length: 8 }).map((_, index) => (
          <li
            key={index}
            className="flex items-center gap-3 rounded-lg px-2 py-2"
          >
            <div className="h-12 w-12 animate-pulse rounded bg-[var(--color-surface-2)]" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-1/3 animate-pulse rounded bg-[var(--color-surface-2)]" />
              <div className="h-3 w-1/4 animate-pulse rounded bg-[var(--color-surface-2)]" />
            </div>
          </li>
        ))}
      </ul>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] p-5 text-sm">
        <p className="mb-1 font-medium text-[var(--color-accent)]">
          Pencarian gagal
        </p>
        <p className="text-[var(--color-muted)]">{error}</p>
      </div>
    );
  }

  if (!query.trim()) {
    return (
      <div className="py-16 text-center">
        <p className="mb-1 text-base font-medium">Cari lagu untuk dimulai</p>
        <p className="text-sm text-[var(--color-muted)]">
          Ketik judul atau nama penyanyi di kotak pencarian di atas.
        </p>
      </div>
    );
  }

  if (tracks.length === 0) {
    return (
      <div className="py-16 text-center text-sm text-[var(--color-muted)]">
        Tidak ada lagu yang cocok dengan &ldquo;{query}&rdquo;.
      </div>
    );
  }

  return (
    <ul className="space-y-0.5">
      {tracks.map((track) => {
        const pending = pendingVideoIds.has(track.videoId);

        return (
          <li
            key={track.videoId}
            className="group flex items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-[var(--color-surface-2)]"
          >
            {track.thumbnailUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={track.thumbnailUrl}
                alt=""
                width={48}
                height={48}
                loading="lazy"
                className="h-12 w-12 flex-none rounded object-cover"
              />
            ) : (
              <div className="h-12 w-12 flex-none rounded bg-[var(--color-surface-2)]" />
            )}

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{track.title}</p>
              <p className="truncate text-xs text-[var(--color-muted)]">
                {[track.artist, track.album].filter(Boolean).join(" • ")}
              </p>
            </div>

            <span className="flex-none text-xs tabular-nums text-[var(--color-muted)]">
              {formatDuration(track.durationMs)}
            </span>

            <div className="flex flex-none items-center gap-1">
              {/*
                Tombol ini SELALU terlihat, hanya redup saat tidak di-hover.
                Sebelumnya ia opacity-0 sampai baris di-hover, dan itu membuat
                satu-satunya jalan menyimpan lagu ke playlist praktis tidak
                bisa ditemukan.
              */}
              {isAdmin && (
              <AddToPlaylistButton
                track={track}
                playlists={playlists}
                onAdd={onAddToPlaylist}
                onCreate={onCreatePlaylist}
                className="rounded-full p-2 text-[var(--color-muted)]/60 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-text)] group-hover:text-[var(--color-muted)]"
              />
              )}

              <button
                type="button"
                disabled={pending}
                onClick={() => onAdd(track)}
                className="flex items-center gap-1 rounded-full bg-[var(--color-surface-3)] px-3 py-1.5 text-xs font-medium transition hover:bg-[var(--color-accent)] hover:text-white disabled:opacity-50"
              >
                <AddIcon className="h-3.5 w-3.5" />
                {pending ? "..." : "Antre"}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
