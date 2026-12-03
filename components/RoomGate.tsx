"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LockIcon } from "./Icons";

type Props = {
  roomId: string;
  roomName: string;
};

/**
 * Gerbang PIN masuk room.
 *
 * Room punya dua tingkat: PIN masuk (boleh ikut mendengarkan) dan PIN pengatur
 * (boleh mengendalikan). Halaman ini menjaga yang pertama.
 *
 * BATAS YANG DINYATAKAN TERBUKA, bukan disembunyikan: gerbang ini mengunci
 * aplikasinya, bukan datanya. Browser membaca Supabase langsung dengan anon
 * key — yang memang diperlukan supaya realtime bekerja — jadi orang yang
 * memegang anon key tetap bisa membaca antrean room mana pun. Untuk
 * menghentikan orang berpindah-pindah room, ini cukup; sebagai rahasia, tidak.
 */
export function RoomGate({ roomId, roomName }: Props) {
  const router = useRouter();

  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const trimmed = pin.trim();
    if (!trimmed) return;

    setBusy(true);
    setError(null);

    try {
      const res = await fetch(`/api/room/${roomId}/entry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: trimmed }),
      });

      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error ?? "PIN masuk salah.");
        setPin("");
        return;
      }

      // Cookie dipasang server dan dibaca ULANG di server; halaman ini adalah
      // server component, jadi refresh yang menentukan boleh masuk atau tidak.
      router.refresh();
    } catch {
      setError("Tidak bisa menghubungi server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10">
      <form
        className="rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] px-6 py-8 text-center"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <span className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-[var(--color-surface-2)] text-[var(--color-muted)]">
          <LockIcon className="h-6 w-6" />
        </span>

        <h1 className="mb-1 text-lg font-semibold">{roomName}</h1>
        <p className="mb-6 text-xs leading-relaxed text-[var(--color-muted)]">
          Room ini terkunci. Masukkan PIN masuk untuk ikut mendengarkan —
          mintalah ke pengatur room.
        </p>

        <input
          type="password"
          value={pin}
          autoFocus
          maxLength={64}
          autoComplete="off"
          placeholder="PIN masuk"
          onChange={(event) => setPin(event.target.value)}
          className="mb-3 w-full min-w-0 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2.5 text-center text-sm tracking-widest outline-none transition focus:border-[var(--color-accent)]"
        />

        {error && (
          <p className="mb-3 rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--color-accent)]">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || !pin.trim()}
          className="w-full rounded-full bg-[var(--color-accent)] py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
        >
          {busy ? "Memeriksa..." : "Masuk"}
        </button>

        <Link
          href="/room"
          className="mt-3 block text-xs text-[var(--color-muted)] transition hover:text-[var(--color-text)]"
        >
          Lihat room lain
        </Link>
      </form>
    </div>
  );
}
