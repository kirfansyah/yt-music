"use client";

import { useCallback, useState } from "react";
import { formatDuration } from "@/lib/format";
import { resolveDropNeighbours, type DropPosition } from "@/lib/queue-order";
import { DownIcon, GripIcon, TrashIcon, UpIcon } from "./Icons";
import { AddToPlaylistButton } from "./AddToPlaylistButton";
import { trackFromQueueItem } from "@/lib/track";
import { TRACK_MIME, decodeTrack, isTrackDrag } from "@/lib/dnd";
import type { PlaylistWithCount } from "@/hooks/usePlaylists";
import type { Track } from "@/lib/types";
import type { QueueItem } from "@/lib/types";

type Props = {
  currentItem: QueueItem | null;
  upNext: QueueItem[];
  history: QueueItem[];
  /** Pengatur boleh menata urutan dan mengeluarkan lagu siapa pun. */
  isAdmin: boolean;
  /**
   * Boleh tidak lagu ini dikeluarkan oleh orang yang sedang memakai aplikasi.
   *
   * Aturannya datang dari RoomApp, yang memakai fungsi bersama di
   * lib/queue-permissions.ts — fungsi yang sama dipakai server untuk menegakkan,
   * supaya tampilan dan penegakan tidak pernah berbeda.
   */
  canRemove: (item: QueueItem) => boolean;
  onRemove: (itemId: string) => void;
  /** Memindahkan lagu ke antara dua tetangga. */
  onReorder: (
    itemId: string,
    prevItemId: string | null,
    nextItemId: string | null,
  ) => void;
  /**
   * Menyimpan lagu antrean ke playlist — terbuka untuk semua orang.
   *
   * Memakai AddToPlaylistButton yang sama dengan hasil pencarian dan player
   * bar, jadi menunya tidak mungkin berbeda perilaku di tiga tempat itu.
   */
  playlists: PlaylistWithCount[];
  onAddToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  onCreatePlaylist: (name: string) => Promise<string | null>;
  /** Lagu yang dijatuhkan dari beranda masuk ke akhir antrean. */
  onAddTrack: (track: Track) => void;
};

type DropTarget = { id: string; position: DropPosition };

export function Queue({
  currentItem,
  upNext,
  history,
  isAdmin,
  canRemove,
  onRemove,
  onReorder,
  playlists,
  onAddToPlaylist,
  onCreatePlaylist,
  onAddTrack,
}: Props) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  /** Sorotan saat lagu dari beranda melayang di atas panel ini. */
  const [trackOver, setTrackOver] = useState(false);
  /** Sorotan tempat sampah. */
  const [trashOver, setTrashOver] = useState(false);

  const ids = upNext.map((item) => item.id);

  /**
   * Satu jalur untuk SEMUA perpindahan — baik dari drag-and-drop maupun dari
   * tombol panah. Keduanya diterjemahkan menjadi "taruh sebelum/sesudah baris
   * ini", lalu `resolveDropNeighbours` yang menghitung tetangganya.
   *
   * Menyatukannya berarti aritmetika indeks yang rawan itu hanya ada di satu
   * tempat, dan tempat itu punya unit test.
   */
  const move = useCallback(
    (itemId: string, targetId: string, position: DropPosition) => {
      const neighbours = resolveDropNeighbours(
        ids,
        itemId,
        targetId,
        position,
      );
      // null = tidak mengubah apa pun, jadi tidak perlu permintaan ke server.
      if (!neighbours) return;
      onReorder(itemId, neighbours.prevId, neighbours.nextId);
    },
    [ids, onReorder],
  );

  const clearDrag = useCallback(() => {
    setDraggingId(null);
    setDropTarget(null);
    setTrackOver(false);
    setTrashOver(false);
  }, []);

  /**
   * Menerima lagu yang diseret dari beranda.
   *
   * Dipisah dari handleDrop untuk menata urutan: keduanya memakai jenis muatan
   * yang berbeda, dan mencampurnya akan membuat salah satu dibaca sebagai yang
   * lain.
   */
  const handleTrackDrop = useCallback(
    (event: React.DragEvent) => {
      const track = decodeTrack(event.dataTransfer.getData(TRACK_MIME));
      setTrackOver(false);
      if (!track) return;
      event.preventDefault();
      onAddTrack(track);
    },
    [onAddTrack],
  );

  const handleDragOver = useCallback(
    (event: React.DragEvent<HTMLLIElement>, itemId: string) => {
      // Tanpa preventDefault, browser tidak akan pernah mengizinkan drop.
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";

      const rect = event.currentTarget.getBoundingClientRect();
      const position: DropPosition =
        event.clientY < rect.top + rect.height / 2 ? "before" : "after";

      // dragover menyala sangat sering (beberapa kali per detik per baris).
      // Tanpa penjagaan ini, seluruh daftar dirender ulang terus-menerus
      // selama penarikan.
      setDropTarget((prev) =>
        prev?.id === itemId && prev.position === position
          ? prev
          : { id: itemId, position },
      );
    },
    [],
  );

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLLIElement>, targetId: string) => {
      event.preventDefault();

      // Lagu dari beranda yang dijatuhkan tepat di atas sebuah baris tetap
      // masuk ke antrean, bukan dibaca sebagai penataan urutan.
      if (isTrackDrag(event.dataTransfer)) {
        handleTrackDrop(event);
        clearDrag();
        return;
      }

      const itemId =
        draggingId || event.dataTransfer.getData("text/plain") || null;
      const position = dropTarget?.position ?? "before";
      clearDrag();
      if (itemId) move(itemId, targetId, position);
    },
    [draggingId, dropTarget, clearDrag, move, handleTrackDrop],
  );

  const isEmpty = !currentItem && upNext.length === 0 && history.length === 0;

  if (isEmpty) {
    return (
      <div
      /*
        Seluruh panel menerima lagu yang diseret dari beranda.

        Sorotannya dinyalakan dari `dragover` lewat isTrackDrag, yang membaca
        DAFTAR JENIS muatan — `getData` memang tidak bisa dibaca saat dragover
        demi keamanan, jadi jenisnya yang dipakai untuk tahu ini lagu atau
        bukan.
      */
      onDragOver={(event) => {
        if (!isTrackDrag(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setTrackOver(true);
      }}
      onDragLeave={(event) => {
        // Hanya saat benar-benar keluar dari panel, bukan saat berpindah
        // antar anaknya — kalau tidak, sorotannya berkedip-kedip.
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setTrackOver(false);
        }
      }}
      onDrop={handleTrackDrop}
        className={`rounded-xl px-2 py-10 text-center transition ${
          trackOver
            ? "bg-[var(--color-accent)]/10 ring-2 ring-[var(--color-accent)]"
            : ""
        }`}
      >
        <p className="mb-1 text-sm font-medium">Antrean masih kosong</p>
        <p className="text-xs leading-relaxed text-[var(--color-muted)]">
          Cari lagu lalu tekan Antre — atau seret kartu lagu dari beranda ke
          sini. Semua yang bergabung akan ikut mendengar.
        </p>
      </div>
    );
  }

  return (
    <div
      /*
        Seluruh panel menerima lagu yang diseret dari beranda.

        Sorotannya dinyalakan dari `dragover` lewat isTrackDrag, yang membaca
        DAFTAR JENIS muatan — `getData` memang tidak bisa dibaca saat dragover
        demi keamanan, jadi jenisnya yang dipakai untuk tahu ini lagu atau
        bukan.
      */
      onDragOver={(event) => {
        if (!isTrackDrag(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setTrackOver(true);
      }}
      onDragLeave={(event) => {
        // Hanya saat benar-benar keluar dari panel, bukan saat berpindah
        // antar anaknya — kalau tidak, sorotannya berkedip-kedip.
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setTrackOver(false);
        }
      }}
      onDrop={handleTrackDrop}
      /*
        `min-h-full` supaya zona lepas menutupi SELURUH tinggi panel, bukan
        hanya setinggi daftarnya.
        
        Tanpa itu, ruang kosong di bawah daftar bukan milik komponen ini —
        terukur langsung: lagu yang dijatuhkan di sana mengenai pembungkus
        panel dan tidak terjadi apa-apa. Padahal ruang kosong itulah tempat
        paling wajar untuk melepas sesuatu "ke antrean".
      */
      className={`min-h-full space-y-6 rounded-xl transition ${
        trackOver
          ? "bg-[var(--color-accent)]/10 ring-2 ring-[var(--color-accent)]"
          : ""
      }`}
    >
      {currentItem && (
        <section>
          <h3 className="mb-2 px-2 text-xs font-semibold tracking-wide text-[var(--color-muted)] uppercase">
            Sedang diputar
          </h3>
          <ul>
            <Row
              item={currentItem}
              accent
              subtitle={`${currentItem.artist} • ditambahkan oleh ${currentItem.added_by}`}
              trailing={
                <div className="flex flex-none items-center gap-0.5">
                  <span className="text-xs tabular-nums text-[var(--color-muted)]">
                    {formatDuration(currentItem.duration_ms)}
                  </span>
                  <AddToPlaylistButton
                    track={trackFromQueueItem(currentItem)}
                    playlists={playlists}
                    onAdd={onAddToPlaylist}
                    onCreate={onCreatePlaylist}
                    className="rounded-full p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-text)]"
                  />
                </div>
              }
            />
          </ul>
        </section>
      )}

      {upNext.length > 0 && (
        <section>
          <div className="mb-2 flex items-baseline justify-between px-2">
            <h3 className="text-xs font-semibold tracking-wide text-[var(--color-muted)] uppercase">
              Berikutnya · {upNext.length}
            </h3>
            {isAdmin && upNext.length > 1 && (
              <span className="text-[10px] text-[var(--color-muted)]">
                geser untuk menata
              </span>
            )}
          </div>

          <ul className="space-y-0.5">
            {upNext.map((item, index) => {
              const isDragging = draggingId === item.id;
              const marker =
                dropTarget?.id === item.id && draggingId !== item.id
                  ? dropTarget.position
                  : null;

              return (
                <Row
                  key={item.id}
                  item={item}
                  subtitle={`${item.artist} • oleh ${item.added_by}`}
                  draggable={isAdmin}
                  dragging={isDragging}
                  dropMarker={marker}
                  onDragStart={(event) => {
                    setDraggingId(item.id);
                    event.dataTransfer.effectAllowed = "move";
                    // Firefox menolak memulai drag tanpa data yang diset.
                    event.dataTransfer.setData("text/plain", item.id);
                  }}
                  onDragOver={(event) => handleDragOver(event, item.id)}
                  onDragLeave={() =>
                    setDropTarget((prev) =>
                      prev?.id === item.id ? null : prev,
                    )
                  }
                  onDrop={(event) => handleDrop(event, item.id)}
                  onDragEnd={clearDrag}
                  trailing={
                    <div className="flex flex-none items-center gap-0.5">
                      <span className="mr-1 text-xs tabular-nums text-[var(--color-muted)]">
                        {formatDuration(item.duration_ms)}
                      </span>

                      {/* Terbuka untuk semua: menyimpan ke playlist tidak
                          mengubah apa yang sedang didengar siapa pun. */}
                      <AddToPlaylistButton
                        track={trackFromQueueItem(item)}
                        playlists={playlists}
                        onAdd={onAddToPlaylist}
                        onCreate={onCreatePlaylist}
                        className="rounded-full p-1.5 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-text)] group-hover:opacity-100"
                      />

                      {/*
                        Tombol panah tetap ada untuk pengatur: drag-and-drop
                        HTML5 tidak bekerja di perangkat sentuh dan tidak bisa
                        diakses lewat keyboard, jadi ini jalur alternatifnya.
                      */}
                      {isAdmin && (
                        <>
                      <button
                        type="button"
                        title="Naikkan"
                        disabled={index === 0}
                        onClick={() =>
                          move(item.id, upNext[index - 1].id, "before")
                        }
                        className="rounded-full p-1.5 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-text)] disabled:invisible group-hover:opacity-100"
                      >
                        <UpIcon className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        title="Turunkan"
                        disabled={index === upNext.length - 1}
                        onClick={() =>
                          move(item.id, upNext[index + 1].id, "after")
                        }
                        className="rounded-full p-1.5 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-text)] disabled:invisible group-hover:opacity-100"
                      >
                        <DownIcon className="h-3.5 w-3.5" />
                      </button>
                        </>
                      )}

                      {/*
                        Non-pengatur hanya melihat tombol ini pada lagu yang ia
                        tambahkan sendiri dan belum mulai diputar.
                      */}
                      {canRemove(item) && (
                        <button
                          type="button"
                          title={
                            isAdmin
                              ? "Keluarkan dari antrean"
                              : "Keluarkan lagu yang kamu tambahkan"
                          }
                          onClick={() => onRemove(item.id)}
                          className="rounded-full p-1.5 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-accent)] group-hover:opacity-100"
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  }
                />
              );
            })}
          </ul>
        </section>
      )}

      {/*
        Area tempat sampah, muncul HANYA selagi baris antrean diseret.

        Sengaja bukan "dilepas di mana saja di luar daftar": batal-seret dan
        lepasan tidak sengaja terjadi terus-menerus, sementara pengeluaran lagu
        dari antrean tidak bisa dibatalkan. Dengan sasaran khusus, niatnya
        jelas.

        Penghapusannya tetap lewat onRemove yang sudah ada, jadi aturan
        mayDeleteOwnItem dan pencatatan riwayat berlaku apa adanya — menyeret
        tidak memberi wewenang yang tidak dimiliki lewat tombol.
      */}
      {draggingId && (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setTrashOver(true);
          }}
          onDragLeave={() => setTrashOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            const id = draggingId;
            clearDrag();
            if (id) onRemove(id);
          }}
          className={`flex items-center justify-center gap-2 rounded-xl border-2 border-dashed px-3 py-5 text-xs font-medium transition ${
            trashOver
              ? "border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
              : "border-[var(--color-line)] text-[var(--color-muted)]"
          }`}
        >
          <TrashIcon className="h-4 w-4" />
          Lepas di sini untuk mengeluarkan dari antrean
        </div>
      )}

      {history.length > 0 && (
        <section>
          <h3 className="mb-2 px-2 text-xs font-semibold tracking-wide text-[var(--color-muted)] uppercase">
            Sudah diputar
          </h3>
          <ul className="space-y-0.5">
            {history.slice(0, 20).map((item) => (
              <Row
                key={item.id}
                item={item}
                dimmed
                subtitle={`${item.artist} • oleh ${item.added_by}`}
                trailing={
                  isAdmin ? (
                    <button
                      type="button"
                      title="Hapus dari riwayat"
                      onClick={() => onRemove(item.id)}
                      className="flex-none rounded-full p-1.5 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-accent)] group-hover:opacity-100"
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                    </button>
                  ) : null
                }
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Satu baris                                                          */
/* ------------------------------------------------------------------ */

type RowProps = {
  item: QueueItem;
  subtitle: string;
  trailing?: React.ReactNode;
  dimmed?: boolean;
  accent?: boolean;
  draggable?: boolean;
  dragging?: boolean;
  dropMarker?: DropPosition | null;
  onDragStart?: (event: React.DragEvent<HTMLLIElement>) => void;
  onDragOver?: (event: React.DragEvent<HTMLLIElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (event: React.DragEvent<HTMLLIElement>) => void;
  onDragEnd?: () => void;
};

function Row({
  item,
  subtitle,
  trailing,
  dimmed,
  accent,
  draggable,
  dragging,
  dropMarker,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: RowProps) {
  // Garis penanda tempat lagu akan disisipkan.
  const markerClass =
    dropMarker === "before"
      ? "border-t-2 border-t-[var(--color-accent)]"
      : dropMarker === "after"
        ? "border-b-2 border-b-[var(--color-accent)]"
        : "border-t-2 border-b-2 border-transparent";

  return (
    <li
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`group flex items-center gap-2 rounded-lg px-2 py-2 transition hover:bg-[var(--color-surface-2)] ${markerClass} ${
        dimmed ? "opacity-50" : ""
      } ${dragging ? "opacity-40" : ""} ${
        accent ? "bg-[var(--color-surface-2)]" : ""
      }`}
    >
      {draggable && (
        <span
          aria-hidden
          title="Geser untuk menata urutan"
          className="flex-none text-[var(--color-muted)]/40 transition group-hover:text-[var(--color-muted)]"
        >
          <GripIcon className="h-4 w-4" />
        </span>
      )}

      {item.thumbnail_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.thumbnail_url}
          alt=""
          width={40}
          height={40}
          loading="lazy"
          draggable={false}
          className="h-10 w-10 flex-none rounded object-cover"
        />
      ) : (
        <div className="h-10 w-10 flex-none rounded bg-[var(--color-surface-3)]" />
      )}

      <div className="min-w-0 flex-1">
        <p
          className={`truncate text-sm ${
            accent ? "font-semibold text-[var(--color-accent)]" : "font-medium"
          }`}
        >
          {item.title}
        </p>
        <p className="truncate text-xs text-[var(--color-muted)]">{subtitle}</p>
      </div>

      {trailing}
    </li>
  );
}
