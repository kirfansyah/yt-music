"use client";

import { useState } from "react";

type Props = {
  roomId: string;
  nickname: string | null;
  /** False bila room ini belum punya PIN — maka PIN lama tidak diminta. */
  hasPin: boolean;
  onDone: (message: string) => void;
};

const PIN_MIN = 4;

/**
 * Mengganti PIN pengatur room ini.
 *
 * PIN LAMA tetap diminta walaupun yang membuka form ini sudah terbukti
 * pengatur, dan itu bukan formalitas: cookie sesi bertahan 30 hari, jadi PC
 * yang ditinggal dalam keadaan login di meja terbuka tidak boleh bisa
 * mengganti PIN room hanya dengan membuka menunya. Server memeriksa hal yang
 * sama lagi — pemeriksaan di browser bukan kontrol akses.
 *
 * Room yang belum punya PIN tidak punya PIN lama untuk diverifikasi, jadi
 * kolomnya tidak ditampilkan. Itu jalan untuk mengklaim room lama yang dibuat
 * sebelum PIN per room ada.
 */
export function ChangePinForm({ roomId, nickname, hasPin, onDone }: Props) {
  const [oldPin, setOldPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const matches = newPin === confirm;
  const longEnough = newPin.trim().length >= PIN_MIN;
  const differs = !hasPin || newPin.trim() !== oldPin.trim();
  const canSubmit =
    longEnough &&
    matches &&
    differs &&
    (!hasPin || oldPin.length > 0) &&
    !busy;

  async function submit() {
    if (!canSubmit) return;

    setBusy(true);
    setError(null);

    try {
      const res = await fetch(`/api/room/${roomId}/admin`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          oldPin: oldPin.trim(),
          newPin: newPin.trim(),
          nickname,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!res.ok) {
        setError(payload.error ?? "Gagal mengganti PIN.");
        // Hanya PIN lama yang dikosongkan: yang baru biasanya sudah benar, dan
        // mengosongkan semuanya memaksa mengetik ulang tanpa alasan.
        setOldPin("");
        return;
      }

      setOldPin("");
      setNewPin("");
      setConfirm("");
      onDone(
        "PIN diganti. Pengatur lain yang masih login di room ini ikut keluar.",
      );
    } catch {
      setError("Tidak bisa menghubungi server.");
    } finally {
      setBusy(false);
    }
  }

  const field =
    "w-full min-w-0 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm tracking-widest outline-none transition focus:border-[var(--color-accent)]";

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {hasPin ? (
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
            PIN lama
          </label>
          <input
            type="password"
            value={oldPin}
            maxLength={64}
            autoComplete="current-password"
            onChange={(event) => setOldPin(event.target.value)}
            className={field}
          />
        </div>
      ) : (
        <p className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--color-muted)]">
          Room ini belum punya PIN, jadi semua orang di dalamnya punya wewenang
          penuh. Pasang PIN untuk menjadi pengaturnya.
        </p>
      )}

      <div>
        <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
          PIN baru
        </label>
        <input
          type="password"
          value={newPin}
          maxLength={64}
          autoComplete="new-password"
          placeholder={`Minimal ${PIN_MIN} karakter`}
          onChange={(event) => setNewPin(event.target.value)}
          className={field}
        />
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
          Konfirmasi PIN baru
        </label>
        <input
          type="password"
          value={confirm}
          maxLength={64}
          autoComplete="new-password"
          onChange={(event) => setConfirm(event.target.value)}
          className={field}
        />
      </div>

      {confirm && !matches && (
        <p className="text-xs text-[var(--color-accent)]">
          Konfirmasi PIN belum sama.
        </p>
      )}
      {newPin && !differs && (
        <p className="text-xs text-[var(--color-accent)]">
          PIN baru sama dengan yang lama.
        </p>
      )}
      {error && (
        <p className="rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--color-accent)]">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={!canSubmit}
        className="w-full rounded-full bg-[var(--color-accent)] py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
      >
        {busy ? "Menyimpan..." : hasPin ? "Ganti PIN" : "Pasang PIN"}
      </button>
    </form>
  );
}
