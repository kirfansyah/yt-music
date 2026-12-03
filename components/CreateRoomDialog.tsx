"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CloseIcon } from "./Icons";
import { isValidRoomId, slugifyRoomName } from "@/lib/room-id";

type Props = {
  nickname: string | null;
  /**
   * Id yang sudah diketik orangnya di alamat, dipakai halaman "room belum ada".
   *
   * Ketika diisi, kolom id dianggap SUDAH disunting manual — jadi ia tidak lagi
   * mengikuti nama room yang diketik belakangan. Kalau tidak, id yang sengaja
   * dituju orangnya akan tertimpa oleh slug dari nama room.
   */
  initialRoomId?: string;
  onClose: () => void;
};

const PIN_MIN = 4;

/**
 * Membuat room baru. Terbuka untuk semua orang.
 *
 * Yang membuat langsung menjadi pengaturnya: PIN diisi di sini, dan server
 * menerbitkan cookie sesi pengatur pada respons yang sama. Tidak ada jeda di
 * mana room berdiri tanpa pemilik — jeda itu hanya akan menjadi kesempatan bagi
 * orang lain untuk memasang PIN di room yang bukan miliknya.
 *
 * Id room disarankan otomatis dari namanya, tapi tetap bisa disunting. Yang
 * ditampilkan di sini hanyalah pemeriksaan awal; server memeriksanya lagi,
 * karena validasi di browser bukan kontrol akses.
 */
export function CreateRoomDialog({
  nickname,
  initialRoomId,
  onClose,
}: Props) {
  const router = useRouter();

  const [name, setName] = useState("");
  const [roomId, setRoomId] = useState(initialRoomId ?? "");
  /** Selama belum disunting manual, id mengikuti nama. */
  const [idTouched, setIdTouched] = useState(Boolean(initialRoomId));
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  /** PIN masuk — opsional. Kosong berarti room terbuka untuk semua. */
  const [entryPin, setEntryPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const effectiveId = idTouched ? roomId.trim() : slugifyRoomName(name);

  const idOk = isValidRoomId(effectiveId);
  const pinOk = pin.trim().length >= PIN_MIN;
  const pinMatches = pin === pinConfirm;
  // PIN masuk opsional, tapi kalau diisi harus cukup panjang.
  const entryOk = !entryPin.trim() || entryPin.trim().length >= PIN_MIN;
  const canSubmit =
    Boolean(name.trim()) && idOk && pinOk && pinMatches && entryOk && !busy;

  async function submit() {
    if (!canSubmit) return;

    setBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId: effectiveId,
          name: name.trim(),
          pin: pin.trim(),
          entryPin: entryPin.trim() || undefined,
          nickname,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        warning?: string;
      };

      if (!res.ok) {
        setError(payload.error ?? "Gagal membuat room.");
        return;
      }

      // Peringatan "PIN gagal tersimpan" tetap diteruskan apa adanya: room-nya
      // ada, tapi terbuka, dan itu harus diketahui pembuatnya.
      if (payload.warning) window.alert(payload.warning);

      onClose();
      router.push(`/room/${effectiveId}`);
    } catch {
      setError("Tidak bisa menghubungi server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <form
        className="relative w-full max-w-md rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-7 shadow-2xl"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <button
          type="button"
          onClick={onClose}
          title="Tutup"
          className="absolute top-4 right-4 rounded-full p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
        >
          <CloseIcon className="h-4 w-4" />
        </button>

        <h2 className="mb-1 text-lg font-semibold">Buat room baru</h2>
        <p className="mb-6 text-xs leading-relaxed text-[var(--color-muted)]">
          Kamu akan menjadi pengatur room ini. PIN-nya hanya berlaku di sini,
          terpisah dari room lain.
        </p>

        <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
          Nama room
        </label>
        <input
          value={name}
          autoFocus
          maxLength={60}
          placeholder="mis. Divisi Keuangan"
          onChange={(event) => setName(event.target.value)}
          className="mb-4 w-full min-w-0 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm outline-none transition focus:border-[var(--color-accent)]"
        />

        <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
          Alamat room
        </label>
        <div className="mb-1 flex min-w-0 items-center gap-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 focus-within:border-[var(--color-accent)]">
          <span className="flex-none text-sm text-[var(--color-muted)]">
            /room/
          </span>
          <input
            value={effectiveId}
            maxLength={32}
            placeholder="divisi-keuangan"
            onChange={(event) => {
              setIdTouched(true);
              setRoomId(event.target.value.toLowerCase());
            }}
            className="w-full min-w-0 bg-transparent text-sm outline-none"
          />
        </div>
        <p className="mb-4 text-[11px] leading-relaxed text-[var(--color-muted)]">
          {effectiveId && !idOk
            ? "Huruf kecil, angka, dan tanda hubung saja. Panjang 3–32 karakter, dan tidak diawali atau diakhiri tanda hubung."
            : "Inilah alamat yang dibagikan ke teman sekantor."}
        </p>

        <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
          PIN pengatur
        </label>
        <input
          type="password"
          value={pin}
          maxLength={64}
          autoComplete="new-password"
          placeholder={`Minimal ${PIN_MIN} karakter`}
          onChange={(event) => setPin(event.target.value)}
          className="mb-3 w-full min-w-0 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm tracking-widest outline-none transition focus:border-[var(--color-accent)]"
        />

        <input
          type="password"
          value={pinConfirm}
          maxLength={64}
          autoComplete="new-password"
          placeholder="Ulangi PIN"
          onChange={(event) => setPinConfirm(event.target.value)}
          className="w-full min-w-0 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm tracking-widest outline-none transition focus:border-[var(--color-accent)]"
        />

        {pinConfirm && !pinMatches && (
          <p className="mt-2 text-xs text-[var(--color-accent)]">
            Ulangan PIN belum sama.
          </p>
        )}

        <div className="mt-5 border-t border-[var(--color-line)] pt-4">
          <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
            PIN masuk{" "}
            <span className="font-normal">(opsional)</span>
          </label>
          <input
            type="password"
            value={entryPin}
            maxLength={64}
            autoComplete="new-password"
            placeholder="Kosongkan agar room terbuka"
            onChange={(event) => setEntryPin(event.target.value)}
            className="w-full min-w-0 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm tracking-widest outline-none transition focus:border-[var(--color-accent)]"
          />
          <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--color-muted)]">
            Dibagikan ke semua yang boleh ikut mendengarkan. Beda dari PIN
            pengatur di atas, yang hanya kamu pegang. Dikosongkan = siapa pun
            yang tahu alamatnya bisa masuk.
          </p>
          {entryPin.trim() && !entryOk && (
            <p className="mt-1.5 text-xs text-[var(--color-accent)]">
              PIN masuk minimal {PIN_MIN} karakter.
            </p>
          )}
        </div>

        {error && (
          <p className="mt-4 rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--color-accent)]">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={!canSubmit}
          className="mt-6 w-full rounded-full bg-[var(--color-accent)] py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
        >
          {busy ? "Membuat..." : "Buat room"}
        </button>
      </form>
    </div>
  );
}
