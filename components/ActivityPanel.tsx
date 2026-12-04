"use client";

import type { ActivityEntry } from "@/lib/types";

type Props = {
  entries: ActivityEntry[];
  loading: boolean;
  error: string | null;
};

/** Teks manusiawi untuk setiap jenis aksi. */
const LABELS: Record<string, string> = {
  play: "memutar",
  pause: "menjeda",
  skip: "melewati lagu",
  prev: "kembali ke lagu sebelumnya",
  seek: "menggeser posisi lagu",
  repeat: "mengubah mode ulangi",
  queue_add: "menambahkan",
  queue_remove: "mengeluarkan lagu dari antrean",
  queue_reorder: "menata urutan antrean",
  playlist_create: "membuat playlist",
  playlist_delete: "menghapus playlist",
  playlist_add_track: "menyimpan ke playlist",
  playlist_remove_track: "mengeluarkan lagu dari playlist",
  playlist_enqueue: "memasukkan playlist ke antrean",
  play_now: "memutar langsung",
  playlist_play_now: "memutar playlist langsung",
  admin_login: "masuk sebagai pengatur",
  admin_pin_change: "mengganti PIN pengatur",
  admin_logout: "keluar dari mode pengatur",
  playlist_rename: "mengganti nama playlist",
  queue_unplayable: "menandai lagu tidak bisa diputar",
  rename: "berganti nama",
  room_create: "membuat room",
  room_rename: "mengganti nama room",
  room_delete: "menghapus room",
};

function formatTime(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ActivityPanel({ entries, loading, error }: Props) {
  if (loading) {
    return (
      <p className="px-2 text-sm text-[var(--color-muted)]">Memuat riwayat...</p>
    );
  }

  if (error) {
    return (
      <p className="rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-surface)] px-3 py-2 text-xs leading-relaxed text-[var(--color-accent)]">
        {error}
      </p>
    );
  }

  if (entries.length === 0) {
    return (
      <div className="px-2 py-10 text-center">
        <p className="mb-1 text-sm font-medium">Belum ada aktivitas</p>
        <p className="text-xs leading-relaxed text-[var(--color-muted)]">
          Setiap lagu yang ditambahkan dan setiap perubahan pemutaran akan
          tercatat di sini.
        </p>
      </div>
    );
  }

  return (
    <ul className="space-y-0.5">
      {entries.map((entry) => (
        <li
          key={entry.id}
          className="flex items-start gap-2 rounded-lg px-2 py-2 text-xs transition hover:bg-[var(--color-surface-2)]"
        >
          <span className="flex-none pt-0.5 tabular-nums text-[var(--color-muted)]">
            {formatTime(entry.created_at)}
          </span>

          <div className="min-w-0 flex-1">
            <p className="leading-snug">
              <span className="font-medium">{entry.actor}</span>
              {/*
                Lencana ini DIVERIFIKASI server lewat cookie ber-HMAC, jadi
                boleh dipercaya. Nama di sebelahnya tidak — itu dikirim klien,
                sama seperti "ditambahkan oleh" di antrean.
              */}
              {entry.is_admin && (
                <span className="ml-1 rounded-full bg-[var(--color-accent)]/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-accent)]">
                  pengatur
                </span>
              )}{" "}
              <span className="text-[var(--color-muted)]">
                {LABELS[entry.action] ?? entry.action}
              </span>
            </p>

            {entry.detail && (
              <p className="truncate text-[var(--color-muted)]">
                {entry.detail}
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
