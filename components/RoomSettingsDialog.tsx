"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChangePinForm } from "./ChangePinForm";
import { ConfirmDialog } from "./ConfirmDialog";
import { CloseIcon } from "./Icons";

type Props = {
  roomId: string;
  roomName: string;
  nickname: string | null;
  /** Apakah room ini sudah punya PIN. Menentukan apakah PIN lama diminta. */
  hasPin: boolean;
  onClose: () => void;
};

type Tab = "nama" | "pin" | "hapus";

/**
 * Pengaturan room, untuk pengaturnya.
 *
 * Dikumpulkan di satu tempat, menggantikan tombol-tombol kecil yang tersebar di
 * header. Dengan wewenang yang kini per room, "pengaturan room" menjadi
 * kumpulan yang jelas: nama room, PIN-nya, keluar dari mode pengatur, dan
 * menghapus room.
 *
 * Penting: dialog ini hanya MENAMPILKAN. Setiap aksinya tetap diperiksa server
 * terhadap cookie pengatur room ini — menyembunyikan menu bukan kontrol akses.
 */
export function RoomSettingsDialog({
  roomId,
  roomName,
  nickname,
  hasPin,
  onClose,
}: Props) {
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("pin");
  const [name, setName] = useState(roomName);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !confirmDelete) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, confirmDelete]);

  async function saveName() {
    const trimmed = name.trim();
    if (!trimmed || trimmed === roomName) return;

    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/room/${roomId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, nickname }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error ?? "Gagal mengganti nama room.");
        return;
      }
      setNotice("Nama room diperbarui.");
      // Nama room dirender di server, jadi harus dibaca ulang dari sana.
      router.refresh();
    } catch {
      setError("Tidak bisa menghubungi server.");
    } finally {
      setBusy(false);
    }
  }

  async function leaveAdmin() {
    setBusy(true);
    try {
      await fetch(`/api/room/${roomId}/admin`, { method: "DELETE" });
      onClose();
      router.refresh();
    } catch {
      setError("Gagal keluar dari mode pengatur.");
    } finally {
      setBusy(false);
    }
  }

  async function removeRoom() {
    setBusy(true);
    setError(null);
    try {
      // Konfirmasi juga dikirim ke server. Itu penjaga kekeliruan, bukan
      // kontrol akses — yang menentukan tetap cookie pengatur.
      const res = await fetch(
        `/api/room/${roomId}?confirm=${encodeURIComponent(roomId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error ?? "Gagal menghapus room.");
        return;
      }
      router.push("/room");
    } catch {
      setError("Tidak bisa menghubungi server.");
    } finally {
      setBusy(false);
    }
  }

  const tabClass = (value: Tab) =>
    `flex-1 rounded-full px-3 py-1.5 text-xs font-medium transition ${
      tab === value
        ? "bg-[var(--color-surface-3)] text-[var(--color-text)]"
        : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
    }`;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-7 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          title="Tutup"
          className="absolute top-4 right-4 rounded-full p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
        >
          <CloseIcon className="h-4 w-4" />
        </button>

        <h2 className="mb-1 text-lg font-semibold">Pengaturan room</h2>
        <p className="mb-5 truncate text-xs text-[var(--color-muted)]">
          /room/{roomId}
        </p>

        <div className="mb-5 flex gap-1 rounded-full bg-[var(--color-surface-2)] p-1">
          <button
            type="button"
            className={tabClass("pin")}
            onClick={() => setTab("pin")}
          >
            PIN pengatur
          </button>
          <button
            type="button"
            className={tabClass("nama")}
            onClick={() => setTab("nama")}
          >
            Nama room
          </button>
          <button
            type="button"
            className={tabClass("hapus")}
            onClick={() => setTab("hapus")}
          >
            Hapus
          </button>
        </div>

        {notice && (
          <p className="mb-4 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--color-muted)]">
            {notice}
          </p>
        )}
        {error && (
          <p className="mb-4 rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--color-accent)]">
            {error}
          </p>
        )}

        {tab === "pin" && (
          <>
            <ChangePinForm
              roomId={roomId}
              nickname={nickname}
              hasPin={hasPin}
              onDone={(message) => {
                setNotice(message);
                setError(null);
                router.refresh();
              }}
            />

            <button
              type="button"
              disabled={busy}
              onClick={() => void leaveAdmin()}
              className="mt-4 w-full rounded-full border border-[var(--color-line)] py-2 text-xs font-medium text-[var(--color-muted)] transition hover:border-[var(--color-accent)]/50 hover:text-[var(--color-text)] disabled:opacity-40"
            >
              Keluar dari mode pengatur di room ini
            </button>
          </>
        )}

        {tab === "nama" && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void saveName();
            }}
          >
            <label className="mb-1 block text-xs font-medium text-[var(--color-muted)]">
              Nama yang tampil di header
            </label>
            <input
              value={name}
              maxLength={60}
              autoFocus
              onChange={(event) => setName(event.target.value)}
              className="mb-4 w-full min-w-0 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm outline-none transition focus:border-[var(--color-accent)]"
            />
            <p className="mb-4 text-[11px] leading-relaxed text-[var(--color-muted)]">
              Alamat room (/room/{roomId}) tidak ikut berubah, supaya tautan yang
              sudah dibagikan tetap bekerja.
            </p>
            <button
              type="submit"
              disabled={busy || !name.trim() || name.trim() === roomName}
              className="w-full rounded-full bg-[var(--color-accent)] py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
            >
              Simpan nama
            </button>
          </form>
        )}

        {tab === "hapus" && (
          <div>
            <p className="mb-4 text-xs leading-relaxed text-[var(--color-muted)]">
              Menghapus room ini akan menghapus{" "}
              <strong>
                antrean, seluruh playlist, riwayat pemutaran, dan riwayat aksi
              </strong>{" "}
              di dalamnya. Tidak bisa dibatalkan.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
              className="w-full rounded-full bg-[var(--color-accent)] py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
            >
              Hapus room ini
            </button>
          </div>
        )}
      </div>

      {confirmDelete && (
        <ConfirmDialog
          title={`Hapus room "${roomName}"?`}
          message="Antrean, playlist, riwayat pemutaran, dan riwayat aksi room ini akan ikut terhapus. Tidak ada jalan kembali."
          confirmLabel="Hapus room"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            void removeRoom();
          }}
        />
      )}
    </div>
  );
}
