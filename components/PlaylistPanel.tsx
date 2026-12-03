"use client";

import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { TRACK_MIME, decodeTrack, isTrackDrag } from "@/lib/dnd";
import type { Track } from "@/lib/types";
import { formatDuration } from "@/lib/format";
import {
  AddIcon,
  BackIcon,
  PlayIcon,
  PlaylistIcon,
  TrashIcon,
} from "./Icons";
import type { PlaylistWithCount } from "@/hooks/usePlaylists";
import type { PlaylistItem } from "@/lib/types";

type Props = {
  playlists: PlaylistWithCount[];
  loading: boolean;
  error: string | null;
  busy: boolean;
  /**
   * Wewenang pengatur room ini.
   *
   * Sekarang HANYA menentukan tombol "putar sekarang". Membuat playlist,
   * mengisinya, mengeluarkan lagu, dan menghapusnya terbuka untuk semua orang:
   * menyusun koleksi lagu tidak mengganggu siapa pun, sedangkan memotong lagu
   * yang sedang didengar satu ruangan iya.
   */
  isAdmin: boolean;
  onCreate: (name: string) => void;
  onEnqueue: (playlistId: string) => void;
  onDelete: (playlistId: string) => void;
  /** Memuat isi playlist — berasal dari usePlaylists().loadItems. */
  onLoadItems: (
    playlistId: string,
  ) => Promise<{ items: PlaylistItem[]; error: string | null }>;
  /** Mengeluarkan satu lagu dari playlist. */
  onRemoveItem: (itemId: string) => Promise<void>;
  /** Mengganti nama playlist. Terbuka untuk semua orang. */
  onRename: (playlistId: string, name: string) => Promise<void>;
  /** Lagu yang diseret dari beranda dan dijatuhkan ke sebuah playlist. */
  onDropTrack: (playlistId: string, track: Track) => Promise<void>;
  /** Menambahkan satu lagu dari playlist ke antrean room. */
  onEnqueueTrack: (item: PlaylistItem) => Promise<void>;
  /**
   * Memutar sekarang, menyela lagu yang sedang berjalan. Hanya pengatur.
   *
   * Tombolnya disembunyikan dari non-pengatur, tetapi yang menegakkan aturan
   * ini adalah server (`requireAdmin` pada op playNow/playTrackNow) — tombol
   * yang hilang tidak menghalangi siapa pun memanggil endpoint-nya langsung.
   */
  onPlayNow: (playlistId: string) => Promise<void>;
  onPlayTrackNow: (item: PlaylistItem) => Promise<void>;
  /**
   * Naik setiap kali ada kabar perubahan playlist dari realtime.
   *
   * Tampilan isi playlist memuat datanya sendiri lewat `onLoadItems`, bukan
   * dari daftar playlist. Jadi tanpa pemicu ini, isi playlist yang SEDANG
   * TERBUKA tidak akan ikut berubah saat orang lain menambah lagu ke dalamnya.
   */
  changeToken: number;
};

export function PlaylistPanel(props: Props) {
  const [openId, setOpenId] = useState<string | null>(null);

  const openPlaylist = props.playlists.find((p) => p.id === openId) ?? null;

  // Kalau playlist yang sedang dibuka terhapus, kembali ke daftar.
  useEffect(() => {
    if (openId && !openPlaylist) setOpenId(null);
  }, [openId, openPlaylist]);

  if (openPlaylist) {
    return (
      <PlaylistDetail
        playlist={openPlaylist}
        busy={props.busy}
        onBack={() => setOpenId(null)}
        onLoadItems={props.onLoadItems}
        onRemoveItem={props.onRemoveItem}
        onEnqueueTrack={props.onEnqueueTrack}
        onEnqueueAll={() => props.onEnqueue(openPlaylist.id)}
        onPlayTrackNow={props.onPlayTrackNow}
        onPlayAllNow={() => props.onPlayNow(openPlaylist.id)}
        onRename={props.onRename}
        isAdmin={props.isAdmin}
        changeToken={props.changeToken}
      />
    );
  }

  return <PlaylistList {...props} onOpen={setOpenId} />;
}

/* ------------------------------------------------------------------ */
/* Daftar playlist                                                     */
/* ------------------------------------------------------------------ */

function PlaylistList({
  playlists,
  loading,
  error,
  busy,
  isAdmin,
  onCreate,
  onEnqueue,
  onPlayNow,
  onDelete,
  onDropTrack,
  onOpen,
}: Props & { onOpen: (id: string) => void }) {
  const [name, setName] = useState("");
  const trimmed = name.trim();

  /*
   * Playlist yang menunggu konfirmasi hapus.
   *
   * Semua orang boleh menghapus playlist, dan itu permintaan yang disengaja.
   * Tapi penghapusannya tidak bisa dibatalkan dan bisa mengenai playlist yang
   * disusun orang lain berminggu-minggu — jadi satu klik saja terlalu mudah.
   * Dialog ini mencegah kekeliruan, bukan membatasi wewenang.
   */
  const [pendingDelete, setPendingDelete] = useState<PlaylistWithCount | null>(
    null,
  );

  /** Playlist yang sedang disorot karena ada lagu melayang di atasnya. */
  const [dropOnId, setDropOnId] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!trimmed) return;
          onCreate(trimmed);
          setName("");
        }}
      >
        <input
          value={name}
          maxLength={80}
          placeholder="Nama playlist baru"
          onChange={(event) => setName(event.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm outline-none transition focus:border-[var(--color-accent)]"
        />
        <button
          type="submit"
          disabled={!trimmed || busy}
          className="flex flex-none items-center gap-1 rounded-lg bg-[var(--color-surface-3)] px-3 py-2 text-xs font-medium transition hover:bg-[var(--color-accent)] hover:text-white disabled:opacity-40"
        >
          <AddIcon className="h-3.5 w-3.5" />
          Buat
        </button>
      </form>

      {error && (
        <p className="rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-surface)] px-3 py-2 text-xs leading-relaxed text-[var(--color-accent)]">
          {error}
        </p>
      )}

      {loading ? (
        <p className="px-1 text-sm text-[var(--color-muted)]">Memuat...</p>
      ) : playlists.length === 0 && !error ? (
        <div className="px-1 py-6 text-center">
          <p className="mb-1 text-sm font-medium">Belum ada playlist</p>
          <p className="text-xs leading-relaxed text-[var(--color-muted)]">
            Buat playlist di atas, lalu simpan lagu ke dalamnya lewat ikon
            playlist di hasil pencarian. Siapa pun boleh membuat dan
            mengisinya.
          </p>
        </div>
      ) : (
        <ul className="space-y-0.5">
          {playlists.map((playlist) => (
            <li
              key={playlist.id}
              /*
                Lagu yang diseret dari beranda bisa dijatuhkan langsung ke
                baris playlist. Sorotannya dinyalakan dari daftar jenis
                muatan — getData tidak bisa dibaca saat dragover.
              */
              onDragOver={(event) => {
                if (!isTrackDrag(event.dataTransfer)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
                setDropOnId(playlist.id);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                  setDropOnId((prev) => (prev === playlist.id ? null : prev));
                }
              }}
              onDrop={(event) => {
                const track = decodeTrack(
                  event.dataTransfer.getData(TRACK_MIME),
                );
                setDropOnId(null);
                if (!track) return;
                event.preventDefault();
                void onDropTrack(playlist.id, track);
              }}
              className={`group flex items-center gap-3 rounded-lg px-2 py-2 transition ${
                dropOnId === playlist.id
                  ? "bg-[var(--color-accent)]/15 ring-2 ring-[var(--color-accent)]"
                  : "hover:bg-[var(--color-surface-2)]"
              }`}
            >
              {/* Seluruh area kiri bisa diklik untuk membuka isi playlist. */}
              <button
                type="button"
                onClick={() => onOpen(playlist.id)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span className="grid h-10 w-10 flex-none place-items-center rounded bg-[var(--color-surface-3)] text-[var(--color-muted)]">
                  <PlaylistIcon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {playlist.name}
                  </span>
                  <span className="block truncate text-xs text-[var(--color-muted)]">
                    {playlist.itemCount} lagu • oleh {playlist.created_by}
                  </span>
                </span>
              </button>

              <button
                type="button"
                disabled={busy || playlist.itemCount === 0}
                onClick={() => onEnqueue(playlist.id)}
                title={
                  playlist.itemCount === 0
                    ? "Playlist masih kosong"
                    : "Masukkan semua lagu ke antrean"
                }
                className="flex-none rounded-full bg-[var(--color-surface-3)] px-3 py-1.5 text-xs font-medium transition hover:bg-[var(--color-accent)] hover:text-white disabled:opacity-40"
              >
                Antre semua
              </button>

              {isAdmin && (
              <button
                type="button"
                disabled={busy || playlist.itemCount === 0}
                onClick={() => void onPlayNow(playlist.id)}
                title={
                  playlist.itemCount === 0
                    ? "Playlist masih kosong"
                    : "Putar playlist ini sekarang"
                }
                className="flex-none rounded-full bg-[var(--color-accent)] p-1.5 text-white transition hover:brightness-110 disabled:opacity-40"
              >
                <PlayIcon className="h-3.5 w-3.5" />
              </button>
              )}

              <button
                type="button"
                title="Hapus playlist"
                onClick={() => setPendingDelete(playlist)}
                className="flex-none rounded-full p-1.5 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-accent)] group-hover:opacity-100"
              >
                <TrashIcon className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Hapus playlist ini?"
          message={`"${pendingDelete.name}" berisi ${pendingDelete.itemCount} lagu dan dibuat oleh ${pendingDelete.created_by}. Penghapusan tidak bisa dibatalkan.`}
          confirmLabel="Hapus playlist"
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            onDelete(pendingDelete.id);
            setPendingDelete(null);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Isi satu playlist                                                   */
/* ------------------------------------------------------------------ */

function PlaylistDetail({
  playlist,
  busy,
  onBack,
  onLoadItems,
  onRemoveItem,
  onEnqueueTrack,
  onEnqueueAll,
  onPlayTrackNow,
  onPlayAllNow,
  onRename,
  isAdmin,
  changeToken,
}: {
  playlist: PlaylistWithCount;
  busy: boolean;
  isAdmin: boolean;
  changeToken: number;
  onBack: () => void;
  onLoadItems: Props["onLoadItems"];
  onRemoveItem: Props["onRemoveItem"];
  onEnqueueTrack: Props["onEnqueueTrack"];
  onEnqueueAll: () => void;
  onPlayTrackNow: Props["onPlayTrackNow"];
  onPlayAllNow: () => void;
  onRename: Props["onRename"];
}) {
  const [items, setItems] = useState<PlaylistItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  /*
   * Penyuntingan nama di tempat.
   *
   * `draft` sengaja disetel ulang dari `playlist.name` setiap kali penyuntingan
   * dibuka, bukan disimpan terus-menerus: kalau orang lain mengganti nama
   * playlist ini lewat realtime selagi kolomnya tertutup, draft yang basi akan
   * menimpanya kembali begitu disimpan.
   */
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const beginEdit = useCallback(() => {
    setDraft(playlist.name);
    setEditing(true);
  }, [playlist.name]);

  const commitName = useCallback(async () => {
    const trimmed = draft.trim();
    setEditing(false);
    // Nama kosong atau tidak berubah tidak dikirim sama sekali. Server
    // memeriksa hal yang sama lagi — ini hanya menghindari permintaan sia-sia.
    if (!trimmed || trimmed === playlist.name) return;
    await onRename(playlist.id, trimmed);
  }, [draft, playlist.id, playlist.name, onRename]);

  const load = useCallback(async () => {
    const result = await onLoadItems(playlist.id);
    setItems(result.items);
    setError(result.error);
  }, [onLoadItems, playlist.id]);

  // `changeToken` ikut jadi dependensi supaya isi yang sedang terbuka dimuat
  // ulang ketika orang lain mengubah playlist ini.
  useEffect(() => {
    void load();
  }, [load, changeToken]);

  const remove = useCallback(
    async (itemId: string) => {
      // Dihilangkan dari tampilan lebih dulu supaya terasa langsung, lalu
      // dimuat ulang agar jumlahnya sinkron dengan server.
      setItems((prev) => prev?.filter((item) => item.id !== itemId) ?? null);
      await onRemoveItem(itemId);
      await load();
    },
    [onRemoveItem, load],
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          title="Kembali ke daftar playlist"
          className="flex-none rounded-full p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
        >
          <BackIcon className="h-4 w-4" />
        </button>

        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              value={draft}
              autoFocus
              maxLength={80}
              aria-label="Nama playlist"
              onChange={(event) => setDraft(event.target.value)}
              onBlur={() => void commitName()}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void commitName();
                }
                // Escape membatalkan TANPA menyimpan. Tanpa ini satu-satunya
                // jalan keluar adalah menyimpan, termasuk saat kolomnya dibuka
                // tidak sengaja.
                if (event.key === "Escape") {
                  event.preventDefault();
                  setEditing(false);
                }
              }}
              className="w-full min-w-0 rounded border border-[var(--color-accent)] bg-[var(--color-surface-2)] px-2 py-1 text-sm font-semibold outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={beginEdit}
              title="Klik untuk mengganti nama playlist"
              className="block w-full min-w-0 truncate rounded px-1 py-0.5 text-left text-sm font-semibold transition hover:bg-[var(--color-surface-2)]"
            >
              {playlist.name}
            </button>
          )}
          <p className="truncate px-1 text-xs text-[var(--color-muted)]">
            {items ? `${items.length} lagu` : "memuat..."} • oleh{" "}
            {playlist.created_by}
          </p>
        </div>

        <button
          type="button"
          disabled={busy || !items || items.length === 0}
          onClick={onEnqueueAll}
          className="flex-none rounded-full bg-[var(--color-surface-3)] px-3 py-1.5 text-xs font-medium transition hover:bg-[var(--color-accent)] hover:text-white disabled:opacity-40"
        >
          Antre semua
        </button>

        {isAdmin && (
          <button
            type="button"
            disabled={busy || !items || items.length === 0}
            onClick={onPlayAllNow}
            title="Putar playlist ini sekarang"
            className="flex-none rounded-full bg-[var(--color-accent)] p-1.5 text-white transition hover:brightness-110 disabled:opacity-40"
          >
            <PlayIcon className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {error && (
        <p className="rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-surface)] px-3 py-2 text-xs leading-relaxed text-[var(--color-accent)]">
          {error}
        </p>
      )}

      {!items ? (
        <p className="px-2 text-sm text-[var(--color-muted)]">Memuat...</p>
      ) : items.length === 0 ? (
        <div className="px-2 py-8 text-center">
          <p className="mb-1 text-sm font-medium">Playlist ini masih kosong</p>
          <p className="text-xs leading-relaxed text-[var(--color-muted)]">
            Cari lagu, lalu tekan ikon playlist di baris hasil pencarian untuk
            menyimpannya ke sini.
          </p>
        </div>
      ) : (
        <ul className="space-y-0.5">
          {items.map((item) => (
            <li
              key={item.id}
              className="group flex items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-[var(--color-surface-2)]"
            >
              {item.thumbnail_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.thumbnail_url}
                  alt=""
                  width={40}
                  height={40}
                  loading="lazy"
                  className="h-10 w-10 flex-none rounded object-cover"
                />
              ) : (
                <div className="h-10 w-10 flex-none rounded bg-[var(--color-surface-3)]" />
              )}

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.title}</p>
                <p className="truncate text-xs text-[var(--color-muted)]">
                  {item.artist}
                </p>
              </div>

              <span className="flex-none text-xs tabular-nums text-[var(--color-muted)]">
                {formatDuration(item.duration_ms)}
              </span>

              {isAdmin && (
              <button
                type="button"
                title="Putar lagu ini sekarang"
                disabled={busy}
                onClick={() => void onPlayTrackNow(item)}
                className="flex-none rounded-full p-1.5 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-accent)] group-hover:opacity-100 disabled:opacity-30"
              >
                <PlayIcon className="h-3.5 w-3.5" />
              </button>
              )}

              <button
                type="button"
                title="Masukkan ke antrean"
                disabled={busy}
                onClick={() => void onEnqueueTrack(item)}
                className="flex-none rounded-full p-1.5 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-text)] group-hover:opacity-100 disabled:opacity-30"
              >
                <AddIcon className="h-3.5 w-3.5" />
              </button>

              {/* Tanpa konfirmasi, berbeda dari hapus playlist: satu lagu
                  mudah dimasukkan kembali, seisi playlist tidak. */}
              <button
                type="button"
                title="Keluarkan dari playlist"
                onClick={() => void remove(item.id)}
                className="flex-none rounded-full p-1.5 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-accent)] group-hover:opacity-100"
              >
                <TrashIcon className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
