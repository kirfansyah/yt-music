"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDownIcon } from "./Icons";
import type { Participant } from "@/lib/types";

type Props = {
  participants: Participant[];
  /** clientId PC ini, untuk menandai mana "kamu". */
  clientId: string | null;
  children: React.ReactNode;
  className?: string;
};

/**
 * Daftar siapa saja yang sedang online di room.
 *
 * Datanya SUDAH ada sejak lama: `usePresence` mengembalikan daftar lengkap
 * beserta nickname dan urutan bergabung, tapi selama ini hanya jumlahnya yang
 * ditampilkan. Jadi ini murni pekerjaan menampilkan, bukan mengambil data baru.
 *
 * Nama di sini DIDEKLARASIKAN KLIEN dan tidak diverifikasi — sama seperti
 * `added_by` pada lagu. Siapa pun bisa mengetik nama orang lain saat masuk.
 * Jadi daftar ini berguna untuk tahu berapa orang dan kira-kira siapa, bukan
 * sebagai daftar identitas yang bisa dipercaya.
 *
 * Penanda conductor ikut ditampilkan karena ia menjelaskan satu hal yang
 * sering membingungkan: kenapa antrean maju sendiri saat lagu habis, dan
 * kenapa itu berhenti kalau satu PC tertentu ditutup.
 */
export function OnlineList({
  participants,
  clientId,
  children,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Pola buka/tutup mengikuti RoomSwitcher: klik di luar menutup, Escape juga.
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

  // Conductor adalah peserta pertama menurut urutan yang sudah ditetapkan
  // usePresence — perhitungan yang sama dipakai semua klien.
  const conductorId = participants[0]?.clientId ?? null;

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Lihat siapa saja yang online"
        className={className}
      >
        {children}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-50 mt-1 max-h-[60vh] w-60 overflow-y-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-1.5 shadow-2xl"
        >
          <p className="px-2.5 py-1.5 text-[11px] font-semibold tracking-wide text-[var(--color-muted)] uppercase">
            {participants.length} sedang online
          </p>

          {participants.length === 0 ? (
            <p className="px-2.5 py-2 text-xs leading-relaxed text-[var(--color-muted)]">
              Belum ada yang terhubung. Daftar ini memerlukan koneksi realtime
              ke Supabase.
            </p>
          ) : (
            <ul>
              {participants.map((person) => {
                const isYou = person.clientId === clientId;
                const isConductor = person.clientId === conductorId;

                return (
                  <li
                    key={person.clientId}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2"
                  >
                    <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-[var(--color-surface-3)] text-[11px] font-bold uppercase">
                      {person.nickname?.trim().charAt(0) || "?"}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">
                        {person.nickname || "tanpa nama"}
                        {isYou && (
                          <span className="ml-1 text-[var(--color-muted)]">
                            (kamu)
                          </span>
                        )}
                      </span>
                      {isConductor && (
                        <span className="block truncate text-[11px] text-[var(--color-muted)]">
                          memajukan antrean untuk semua
                        </span>
                      )}
                    </span>

                    {isConductor && (
                      <span
                        aria-hidden
                        className="h-1.5 w-1.5 flex-none rounded-full bg-[var(--color-accent)]"
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <p className="border-t border-[var(--color-line)] px-2.5 pt-2 pb-1 text-[11px] leading-relaxed text-[var(--color-muted)]">
            Nama diisi sendiri oleh masing-masing orang dan tidak diverifikasi.
          </p>
        </div>
      )}
    </div>
  );
}
