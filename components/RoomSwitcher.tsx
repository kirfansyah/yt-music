"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRooms } from "@/hooks/useRooms";
import { AddIcon, ChevronDownIcon, LockIcon, RoomIcon } from "./Icons";

type Props = {
  roomId: string;
  roomName: string;
  onCreateRoom: () => void;
};

/**
 * Nama room di header, sekaligus jalan pindah ke room lain.
 *
 * Pindah room memakai <Link>, bukan fetch: setiap room adalah halaman server
 * tersendiri, dan status pengatur dibaca di server dari cookie room itu.
 * Berpindah lewat navigasi membuat status itu ikut terbaca ulang dengan
 * sendirinya.
 *
 * Nickname, clientId, volume, dan mute tersimpan di localStorage tanpa terikat
 * room, jadi pindah room TIDAK menanyakan nama lagi.
 */
export function RoomSwitcher({ roomId, roomName, onCreateRoom }: Props) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Daftar room baru dimuat saat menunya dibuka, bukan pada setiap pemuatan
  // halaman: dengan 30 PC, memuatnya terus-menerus hanya menambah permintaan
  // untuk sesuatu yang jarang dilihat.
  const { rooms, loading, error } = useRooms();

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
    <div ref={wrapperRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Pindah room"
        className="flex min-w-0 items-center gap-1.5 rounded-full px-2 py-1.5 text-left transition hover:bg-[var(--color-surface-2)]"
      >
        <span className="truncate text-sm font-semibold">{roomName}</span>
        <ChevronDownIcon
          className={`h-3.5 w-3.5 flex-none text-[var(--color-muted)] transition ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute top-full left-0 z-50 mt-1 max-h-[70vh] w-64 overflow-y-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-1.5 shadow-2xl"
        >
          <p className="px-2.5 py-1.5 text-[11px] font-semibold tracking-wide text-[var(--color-muted)] uppercase">
            Pindah room
          </p>

          {loading && (
            <p className="px-2.5 py-2 text-xs text-[var(--color-muted)]">
              Memuat...
            </p>
          )}

          {error && (
            <p className="px-2.5 py-2 text-xs leading-relaxed text-[var(--color-accent)]">
              {error}
            </p>
          )}

          {!loading &&
            rooms.map((room) => {
              const current = room.id === roomId;
              return (
                <Link
                  key={room.id}
                  href={`/room/${room.id}`}
                  onClick={() => setOpen(false)}
                  aria-current={current ? "page" : undefined}
                  className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition ${
                    current
                      ? "bg-[var(--color-surface-2)] font-medium"
                      : "hover:bg-[var(--color-surface-2)]"
                  }`}
                >
                  <RoomIcon className="h-4 w-4 flex-none text-[var(--color-muted)]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{room.name}</span>
                    <span className="block truncate text-[11px] text-[var(--color-muted)]">
                      {room.upNextCount > 0
                        ? `${room.upNextCount} lagu menunggu`
                        : "antrean kosong"}
                    </span>
                  </span>
                  {/* Gembok hanya menandakan room itu PUNYA pengatur.
                      PIN-nya tidak pernah ikut terbaca di klien. */}
                  {room.hasPin && (
                    <LockIcon
                      className="h-3.5 w-3.5 flex-none text-[var(--color-muted)]"
                      aria-label="Room ini punya pengatur"
                    />
                  )}
                </Link>
              );
            })}

          <div className="my-1.5 border-t border-[var(--color-line)]" />

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onCreateRoom();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium transition hover:bg-[var(--color-surface-2)]"
          >
            <AddIcon className="h-4 w-4 flex-none text-[var(--color-muted)]" />
            Buat room baru
          </button>

          <Link
            href="/room"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
          >
            Lihat semua room
          </Link>
        </div>
      )}
    </div>
  );
}
