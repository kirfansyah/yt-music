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
  /** Apakah room ini mengunci pintunya untuk pendengar. */
  entryRequired: boolean;
  onClose: () => void;
};

type Tab = "nama" | "pin" | "masuk" | "hapus";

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
  entryRequired,
  onClose,
}: Props) {
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("pin");
  const [name, setName] = useState(roomName);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  /** PIN masuk baru. Dikosongkan berarti mencabut kuncinya. */
  const [entryPin, setEntryPin] = useState("");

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

  /**
   * Memasang atau mencabut PIN masuk.
   *
   * Tidak meminta PIN masuk yang lama, berbeda dari penggantian PIN pengatur.
   * Alasannya: PIN masuk memang dibagikan ke banyak orang, jadi memintanya
   * sebagai bukti identitas tidak membuktikan apa pun. Yang dijaga ketat
   * adalah PIN pengatur, yang hanya dipegang satu orang — dan server tetap
   * memeriksa cookie pengatur untuk aksi ini.
   */
  async function saveEntryPin(cabut: boolean) {
    const nilai = cabut ? "" : entryPin.trim();
    if (!cabut && nilai.length < 4) {
      setError("PIN masuk minimal 4 karakter.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/room/${roomId}/admin`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "entry", newPin: nilai, nickname }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error ?? "Gagal mengubah PIN masuk.");
        return;
      }
      setEntryPin("");
      setNotice(
        cabut
          ? "PIN masuk dicabut — room ini kembali terbuka."
          : "PIN masuk dipasang. Bagikan ke yang boleh ikut mendengarkan.",
      );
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
            className={tabClass("masuk")}
            onClick={() => setTab("masuk")}
          >
            PIN masuk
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

        {tab === "masuk" && (
          <div>
            <p className="mb-3 text-xs leading-relaxed text-[var(--color-muted)]">
              PIN masuk menentukan <strong>siapa yang boleh membuka room ini
              dan ikut mendengarkan</strong> — berbeda dari PIN pengatur, yang
              menentukan siapa yang boleh mengendalikan pemutaran.
              {entryRequired
                ? " Room ini sedang terkunci."
                : " Room ini sedang terbuka untuk siapa pun yang tahu alamatnya."}
            </p>

            <input
              type="password"
              value={entryPin}
              maxLength={64}
              autoComplete="new-password"
              placeholder={entryRequired ? "PIN masuk baru" : "PIN masuk"}
              onChange={(event) => setEntryPin(event.target.value)}
              className="mb-3 w-full min-w-0 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm tracking-widest outline-none transition focus:border-[var(--color-accent)]"
            />

            <button
              type="button"
              disabled={busy || entryPin.trim().length < 4}
              onClick={() => void saveEntryPin(false)}
              className="mb-2 w-full rounded-full bg-[var(--color-accent)] py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
            >
              {entryRequired ? "Ganti PIN masuk" : "Kunci room ini"}
            </button>

            {entryRequired && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void saveEntryPin(true)}
                className="w-full rounded-full border border-[var(--color-line)] py-2 text-xs font-medium text-[var(--color-muted)] transition hover:border-[var(--color-accent)]/50 hover:text-[var(--color-text)] disabled:opacity-40"
              >
                Cabut PIN masuk (buka room untuk semua)
              </button>
            )}

            <p className="mt-3 border-t border-[var(--color-line)] pt-2.5 text-[11px] leading-relaxed text-[var(--color-muted)]">
              Perlu diketahui: kunci ini menutup <strong>aplikasinya</strong>,
              bukan datanya. Browser membaca database secara langsung agar
              realtime bekerja, jadi orang yang memegang kunci publik aplikasi
              masih bisa membaca antrean room mana pun. Cukup untuk menghentikan
              orang berpindah-pindah room; bukan untuk menyimpan rahasia.
            </p>
          </div>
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
