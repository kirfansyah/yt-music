"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AddIcon, PlaylistIcon } from "./Icons";
import type { PlaylistWithCount } from "@/hooks/usePlaylists";
import type { Track } from "@/lib/types";

type Props = {
  track: Track;
  playlists: PlaylistWithCount[];
  /** Menyimpan lagu ke playlist yang dipilih. */
  onAdd: (playlistId: string, track: Track) => void | Promise<void>;
  /** Membuat playlist baru lalu mengembalikan id-nya (null bila gagal). */
  onCreate: (name: string) => Promise<string | null>;
  className?: string;
  /** Tampilkan label teks di samping ikon, bukan ikon saja. */
  withLabel?: boolean;
};

type Anchor = { top: number; left: number; openUpward: boolean };

const MENU_WIDTH = 224;
const MENU_MAX_HEIGHT = 288;

/**
 * Tombol "simpan ke playlist" beserta menu pemilihnya.
 *
 * Menggantikan window.prompt yang dipakai sebelumnya. Prompt bawaan browser
 * rapuh untuk ini: pengguna bisa mencentang "cegah halaman ini membuat dialog
 * lagi", dan setelah itu prompt mengembalikan null sehingga penyimpanan gagal
 * tanpa pesan apa pun.
 *
 * Menu diposisikan `fixed` memakai koordinat dari getBoundingClientRect().
 * Kalau memakai `absolute`, menu akan terpotong oleh container daftar yang
 * punya overflow-y-auto.
 */
export function AddToPlaylistButton({
  track,
  playlists,
  onAdd,
  onCreate,
  className,
  withLabel = false,
}: Props) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const open = anchor !== null;
  const close = useCallback(() => {
    setAnchor(null);
    setNewName("");
  }, []);

  const toggle = useCallback(() => {
    if (open) {
      close();
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;

    // Buka ke atas bila ruang di bawah tidak cukup — penting karena tombol ini
    // juga dipakai di player bar yang menempel di dasar layar.
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < MENU_MAX_HEIGHT && rect.top > spaceBelow;

    setAnchor({
      top: openUpward ? rect.top - 8 : rect.bottom + 8,
      left: Math.min(
        Math.max(8, rect.right - MENU_WIDTH),
        window.innerWidth - MENU_WIDTH - 8,
      ),
      openUpward,
    });
  }, [open, close]);

  /* Tutup saat Escape, dan saat jendela digeser/diubah ukurannya (koordinat
     fixed menjadi tidak valid begitu halaman bergulir). */
  useEffect(() => {
    if (!open) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);

    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open, close]);

  const pick = useCallback(
    async (playlistId: string) => {
      setBusy(true);
      try {
        await onAdd(playlistId, track);
        close();
      } finally {
        setBusy(false);
      }
    },
    [onAdd, track, close],
  );

  const createThenPick = useCallback(async () => {
    const name = newName.trim();
    if (!name) return;

    setBusy(true);
    try {
      const id = await onCreate(name);
      if (id) await onAdd(id, track);
      close();
    } finally {
      setBusy(false);
    }
  }, [newName, onCreate, onAdd, track, close]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Simpan ke playlist"
        onClick={toggle}
        className={
          className ??
          "flex items-center gap-1 rounded-full px-2 py-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-text)]"
        }
      >
        <PlaylistIcon className="h-4 w-4" />
        {withLabel && <span className="text-xs font-medium">Playlist</span>}
      </button>

      {open && (
        <>
          {/*
            Lapisan transparan penuh layar untuk menutup menu saat klik di luar.
            Lebih sederhana dan lebih dapat diandalkan daripada memasang
            listener mousedown lalu memeriksa containment pada setiap klik.
          */}
          <div
            className="fixed inset-0 z-40"
            onClick={close}
            aria-hidden
          />

          <div
            ref={menuRef}
            role="menu"
            style={{
              position: "fixed",
              top: anchor.openUpward ? undefined : anchor.top,
              bottom: anchor.openUpward
                ? window.innerHeight - anchor.top
                : undefined,
              left: anchor.left,
              width: MENU_WIDTH,
              maxHeight: MENU_MAX_HEIGHT,
            }}
            className="z-50 flex flex-col overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)] shadow-2xl"
          >
            <p className="flex-none border-b border-[var(--color-line)] px-3 py-2 text-[11px] font-semibold tracking-wide text-[var(--color-muted)] uppercase">
              Simpan ke playlist
            </p>

            <div className="min-h-0 flex-1 overflow-y-auto py-1">
              {playlists.length === 0 ? (
                <p className="px-3 py-2 text-xs leading-relaxed text-[var(--color-muted)]">
                  Belum ada playlist. Buat satu di bawah.
                </p>
              ) : (
                playlists.map((playlist) => (
                  <button
                    key={playlist.id}
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => void pick(playlist.id)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition hover:bg-[var(--color-surface-3)] disabled:opacity-50"
                  >
                    <span className="truncate">{playlist.name}</span>
                    <span className="flex-none text-xs text-[var(--color-muted)]">
                      {playlist.itemCount}
                    </span>
                  </button>
                ))
              )}
            </div>

            <form
              className="flex flex-none items-center gap-1 border-t border-[var(--color-line)] p-2"
              onSubmit={(event) => {
                event.preventDefault();
                void createThenPick();
              }}
            >
              <input
                value={newName}
                maxLength={80}
                placeholder="Playlist baru"
                onChange={(event) => setNewName(event.target.value)}
                className="min-w-0 flex-1 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-1.5 text-xs outline-none transition focus:border-[var(--color-accent)]"
              />
              <button
                type="submit"
                disabled={!newName.trim() || busy}
                title="Buat lalu simpan"
                className="flex-none rounded-md bg-[var(--color-surface-3)] p-1.5 transition hover:bg-[var(--color-accent)] hover:text-white disabled:opacity-40"
              >
                <AddIcon className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </>
      )}
    </>
  );
}
