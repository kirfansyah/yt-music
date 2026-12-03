"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CloseIcon } from "./Icons";

type Props = {
  /** Dikirim ke server supaya kejadian masuk ikut tercatat di riwayat aksi. */
  roomId: string;
  nickname: string | null;
  onClose: () => void;
};

/**
 * Dialog PIN untuk masuk sebagai pengatur.
 *
 * Setelah PIN benar, server memasang cookie HttpOnly. Cookie itu tidak bisa
 * dibaca JavaScript, jadi status wewenang tidak diambil dari sini melainkan
 * dibaca ulang di server: `router.refresh()` membuat server component
 * merender ulang dan meneruskan `isAdmin` yang baru.
 */
export function AdminPinDialog({ roomId, nickname, onClose }: Props) {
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
      // Room ada di PATH, bukan di body: wewenang pengatur berlaku per room,
      // jadi tidak ada cara memanggil ini tanpa menyebut room mana.
      const res = await fetch(`/api/room/${roomId}/admin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: trimmed, nickname }),
      });

      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error ?? "PIN salah.");
        setPin("");
        return;
      }

      onClose();
      router.refresh();
    } catch {
      setError("Tidak bisa menghubungi server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <form
        className="relative w-full max-w-sm rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-7 shadow-2xl"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <button
          type="button"
          onClick={onClose}
          title="Tutup"
          className="absolute top-3 right-3 rounded-full p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
        >
          <CloseIcon className="h-4 w-4" />
        </button>

        <h1 className="mb-1 text-lg font-semibold">Masuk sebagai pengatur</h1>
        <p className="mb-6 text-sm leading-relaxed text-[var(--color-muted)]">
          Pengatur bisa memutar, menjeda, melewati lagu, menata antrean, dan
          mengeluarkan lagu siapa pun.
        </p>

        <label
          htmlFor="admin-pin"
          className="mb-2 block text-xs font-medium tracking-wide text-[var(--color-muted)] uppercase"
        >
          PIN
        </label>
        <input
          id="admin-pin"
          autoFocus
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          maxLength={64}
          onChange={(event) => setPin(event.target.value)}
          className="mb-3 w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2.5 text-sm tracking-widest outline-none transition focus:border-[var(--color-accent)]"
        />

        {error && (
          <p className="mb-3 text-xs leading-relaxed text-[var(--color-accent)]">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={!pin.trim() || busy}
          className="w-full rounded-full bg-[var(--color-accent)] py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
        >
          {busy ? "Memeriksa..." : "Masuk"}
        </button>
      </form>
    </div>
  );
}
