"use client";

import { useState } from "react";
import Link from "next/link";
import { useRooms } from "@/hooks/useRooms";
import { getStoredNickname } from "@/lib/nickname";
import { CreateRoomDialog } from "./CreateRoomDialog";
import { AddIcon, LockIcon, RoomIcon } from "./Icons";
import { useEffect } from "react";

/**
 * Halaman daftar room.
 *
 * Alasan halaman ini ada: sebelum ini satu-satunya cara masuk ke room adalah
 * mengetik URL-nya. Begitu siapa saja boleh membuat room, "pindah-pindah room"
 * menjadi tidak mungkin tanpa hafal alamatnya satu per satu.
 */
export function RoomDirectory() {
  const { rooms, loading, error, refresh } = useRooms();
  const [createOpen, setCreateOpen] = useState(false);
  const [nickname, setNickname] = useState<string | null>(null);

  // localStorage hanya ada di browser, jadi dibaca setelah terpasang.
  useEffect(() => {
    setNickname(getStoredNickname());
  }, []);

  return (
    <div className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-10 sm:px-6">
      <header className="mb-8 flex flex-wrap items-center gap-3">
        <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-[var(--color-accent)] text-base font-bold text-white">
          ♪
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold sm:text-2xl">Semua room</h1>
          <p className="text-xs text-[var(--color-muted)]">
            Setiap room punya antrean, playlist, dan pengaturnya sendiri.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="flex flex-none items-center gap-1.5 rounded-full bg-[var(--color-accent)] px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110"
        >
          <AddIcon className="h-4 w-4" />
          Buat room
        </button>
      </header>

      {error && (
        <p className="mb-4 rounded-xl border border-[var(--color-accent)]/40 bg-[var(--color-surface)] px-4 py-3 text-sm leading-relaxed text-[var(--color-accent)]">
          {error}
        </p>
      )}

      {loading ? (
        <ul className="space-y-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <li
              key={index}
              className="h-[72px] animate-pulse rounded-xl bg-[var(--color-surface)]"
            />
          ))}
        </ul>
      ) : rooms.length === 0 && !error ? (
        <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-6 py-12 text-center">
          <p className="mb-1 text-sm font-medium">Belum ada room</p>
          <p className="text-xs leading-relaxed text-[var(--color-muted)]">
            Buat yang pertama — kamu akan menjadi pengaturnya.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {rooms.map((room) => (
            <li key={room.id}>
              <Link
                href={`/room/${room.id}`}
                className="group flex items-center gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-3 transition hover:border-[var(--color-accent)]/50 hover:bg-[var(--color-surface-2)]"
              >
                <span className="grid h-10 w-10 flex-none place-items-center rounded-lg bg-[var(--color-surface-2)] text-[var(--color-muted)] transition group-hover:text-[var(--color-text)]">
                  <RoomIcon className="h-5 w-5" />
                </span>

                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold">
                      {room.name}
                    </span>
                    {/* Penanda bahwa room ini PUNYA pengatur. Bukan PIN-nya —
                        PIN tidak pernah ikut terbaca di browser. */}
                    {room.hasPin && (
                      <LockIcon
                        className="h-3.5 w-3.5 flex-none text-[var(--color-muted)]"
                        aria-label="Punya pengatur"
                      />
                    )}
                  </span>
                  <span className="block truncate text-xs text-[var(--color-muted)]">
                    /room/{room.id} • oleh {room.createdBy}
                  </span>
                </span>

                <span className="flex-none text-right text-xs text-[var(--color-muted)]">
                  {room.upNextCount > 0 ? (
                    <>
                      {room.upNextCount}
                      <span className="block text-[11px]">menunggu</span>
                    </>
                  ) : (
                    "kosong"
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {createOpen && (
        <CreateRoomDialog
          nickname={nickname}
          onClose={() => {
            setCreateOpen(false);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
