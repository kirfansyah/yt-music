"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getStoredNickname } from "@/lib/nickname";
import { CreateRoomDialog } from "./CreateRoomDialog";
import { AddIcon, RoomIcon } from "./Icons";

type Props = { roomId: string };

/**
 * Halaman untuk alamat room yang belum ada.
 *
 * Dibutuhkan sejak room tidak lagi terbentuk sendiri dari URL. Dulu membuka
 * `/room/apa-saja` langsung melahirkan room baru — jadi salah ketik satu huruf
 * menghasilkan room kosong yang tidak pernah dipakai siapa pun, dan daftar room
 * perlahan terisi sampah.
 *
 * 404 polos ditolak dengan sengaja: orang yang salah ketik akan mengira
 * aplikasinya rusak. Di sini sebabnya dinyatakan, dan yang memang bermaksud
 * membuat room tetap punya jalan — lewat form, bukan terbentuk diam-diam.
 */
export function RoomNotFound({ roomId }: Props) {
  const [createOpen, setCreateOpen] = useState(false);
  const [nickname, setNickname] = useState<string | null>(null);

  // localStorage hanya ada di browser, jadi dibaca setelah terpasang.
  useEffect(() => {
    setNickname(getStoredNickname());
  }, []);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <div className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] px-6 py-8 text-center">
        <span className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-[var(--color-surface-2)] text-[var(--color-muted)]">
          <RoomIcon className="h-6 w-6" />
        </span>

        <h1 className="mb-1 text-lg font-semibold">Room ini belum ada</h1>
        <p className="mb-1 text-sm break-all text-[var(--color-muted)]">
          /room/{roomId}
        </p>
        <p className="mb-6 text-xs leading-relaxed text-[var(--color-muted)]">
          Room tidak lagi dibuat otomatis dari alamat. Periksa lagi ejaannya —
          atau buat room ini sekarang, dan kamu menjadi pengaturnya.
        </p>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--color-accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110"
        >
          <AddIcon className="h-4 w-4" />
          Buat room &quot;{roomId}&quot;
        </button>

        <Link
          href="/room"
          className="block w-full rounded-full border border-[var(--color-line)] px-4 py-2 text-xs font-medium text-[var(--color-muted)] transition hover:border-[var(--color-accent)]/50 hover:text-[var(--color-text)]"
        >
          Lihat room yang sudah ada
        </Link>
      </div>

      {createOpen && (
        <CreateRoomDialog
          nickname={nickname}
          // Id yang diketik tadi langsung terisi: itu yang dimaksud orangnya,
          // dan mengetiknya ulang hanya membuka peluang salah ketik kedua.
          initialRoomId={roomId}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </div>
  );
}
