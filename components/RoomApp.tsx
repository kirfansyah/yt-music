"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRoomState } from "@/hooks/useRoomState";
import { usePresence } from "@/hooks/usePresence";
import { useServerClock } from "@/hooks/useServerClock";
import { useSyncedPlayback } from "@/hooks/useSyncedPlayback";
import { usePlaylists } from "@/hooks/usePlaylists";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useRecommendations } from "@/hooks/useRecommendations";
import { useActivity } from "@/hooks/useActivity";
import {
  PANEL_WIDTH_DEFAULT,
  clampPanelWidth,
  getClientId,
  getStoredNickname,
  getStoredPanelWidth,
  getStoredStage,
  storeNickname,
  storePanelWidth,
  storeStage,
} from "@/lib/nickname";
import { mayDeleteOwnItem } from "@/lib/queue-permissions";
import { getPublicConfigError } from "@/lib/config";
import { JoinDialog } from "./JoinDialog";
import { AdminPinDialog } from "./AdminPinDialog";
import { RoomSettingsDialog } from "./RoomSettingsDialog";
import { CreateRoomDialog } from "./CreateRoomDialog";
import { RoomSwitcher } from "./RoomSwitcher";
import { OnlineList } from "./OnlineList";
import { SoundPanel } from "./SoundPanel";
import { DonateDialog } from "./DonateDialog";
import { TvMode } from "./TvMode";
import { VideoStage } from "./VideoStage";
import { LyricsPanel } from "./LyricsPanel";
import { MobileSheet } from "./MobileSheet";
import { SetupNotice } from "./SetupNotice";
import { HomeRecommendations } from "./HomeRecommendations";
import { SearchResults } from "./SearchResults";
import { Queue } from "./Queue";
import { PlaylistPanel } from "./PlaylistPanel";
import { ActivityPanel } from "./ActivityPanel";
import { ChatPanel } from "./ChatPanel";
import { PlayerBar } from "./player/PlayerBar";
import {
  ActivityIcon,
  ChatIcon,
  CloseIcon,
  HeartIcon,
  KeyIcon,
  PlaylistIcon,
  QueueIcon,
  SearchIcon,
  SettingsIcon,
  TvIcon,
  VolumeIcon,
} from "./Icons";
import { useRouter } from "next/navigation";
import type { PlaylistItem, QueueItem, Track } from "@/lib/types";
import type { StageMode } from "@/lib/nickname";

const SEARCH_DEBOUNCE_MS = 350;

type Tab = "queue" | "playlists" | "activity" | "chat";

type RoomProps = {
  roomId: string;
  roomName: string;
  /**
   * Dibaca DI SERVER dari cookie HttpOnly (lihat app/room/[roomId]/page.tsx).
   *
   * Hanya untuk menampilkan kontrol yang relevan. Penegakannya tetap ada di
   * setiap route handler — menyembunyikan tombol bukan kontrol akses.
   */
  isAdmin: boolean;
  /** false berarti PIN pengatur belum diset, jadi pembatasan tidak aktif. */
  adminEnabled: boolean;
  /** Room ini mengunci pintunya untuk pendengar. */
  entryRequired: boolean;
};

export function RoomApp(props: RoomProps) {
  // Dipisah ke komponen lain, bukan dicek di dalam RoomInner, supaya hook-hook
  // yang memanggil Supabase tidak pernah dijalankan tanpa konfigurasi.
  const configError = getPublicConfigError();
  if (configError) return <SetupNotice message={configError} />;

  return <RoomInner {...props} />;
}

function RoomInner({
  roomId,
  roomName,
  isAdmin,
  adminEnabled,
  entryRequired,
}: RoomProps) {
  const router = useRouter();
  /* --- identitas --- */
  const [nickname, setNickname] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [tvOpen, setTvOpen] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  /** Dipakai pintasan "/" untuk melompat ke kotak pencarian. */
  const searchRef = useRef<HTMLInputElement>(null);

  /** Video atau lirik di area utama. Lokal per PC. */
  const [stage, setStageState] = useState<StageMode>("video");

  useEffect(() => {
    setStageState(getStoredStage());
  }, []);

  const setStage = useCallback((mode: StageMode) => {
    setStageState(mode);
    storeStage(mode);
    // Lirik dan video berbagi area yang sama, jadi memilih salah satunya
    // otomatis menutup yang lain.
    setLyricsOpen(mode === "lyrics");
  }, []);

  /**
   * Lebar panel kanan, bisa digeser dan tersimpan LOKAL per PC.
   *
   * Dibaca di effect, bukan sebagai nilai awal useState, karena localStorage
   * tidak ada di server dan membacanya saat render akan menimbulkan hydration
   * mismatch.
   */
  const [panelWidth, setPanelWidth] = useState(PANEL_WIDTH_DEFAULT);
  const [tab, setTab] = useState<Tab>("queue");

  /**
   * Identitas tab ini, dipakai server untuk menentukan kepemilikan lagu.
   *
   * Dibaca di effect, bukan saat render, karena localStorage tidak ada di
   * server dan membacanya saat render akan menimbulkan hydration mismatch.
   */
  const [clientId, setClientId] = useState<string | null>(null);

  /**
   * Memisahkan identitas dari izin audio.
   *
   * Nickname bertahan di localStorage, jadi pengunjung yang kembali TIDAK perlu
   * ditanya lagi — sebelumnya `joined` selalu dimulai false sehingga dialog
   * menggerbangi seluruh aplikasi pada setiap refresh.
   *
   * Izin audio tetap butuh klik setiap pemuatan halaman (aturan autoplay
   * browser), tapi itu ditangani terpisah lewat bilah di bawah, tanpa
   * memblokir antrean dan pencarian.
   */
  useEffect(() => {
    setClientId(getClientId());
    setPanelWidth(getStoredPanelWidth());

    const stored = getStoredNickname();
    if (stored) {
      setNickname(stored);
      setJoined(true);
    } else {
      setDialogOpen(true);
    }
  }, []);

  /* --- state room --- */
  const {
    state,
    currentItem,
    upNext,
    history,
    loading,
    error,
    reorderOptimistic,
  } = useRoomState(roomId);
  const { participants, isConductor } = usePresence(roomId, nickname);
  const { serverNow, calibrated, offsetMs } = useServerClock();

  /* --- pemutaran --- */
  const playback = useSyncedPlayback({
    roomId,
    state,
    currentItem,
    serverNow,
    isConductor,
    // Urutan peserta menentukan giliran memajukan antrean saat lagu habis.
    // Semua klien menghitung urutan yang sama, jadi gilirannya tidak bentrok.
    participantIds: participants.map((p) => p.clientId),
    clientId,
    joined,
    nickname,
  });

  /* --- pencarian --- */
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [submittedQuery, setSubmittedQuery] = useState("");

  /*
   * Mengetik di kotak pencarian menutup lirik.
   *
   * Lirik dan hasil pencarian kini berbagi area yang sama (<main>), dan lirik
   * didahulukan. Tanpa efek ini, mengetik pencarian tidak akan menampilkan
   * apa-apa — hasilnya tertutup lirik, dan tidak jelas kenapa.
   */
  useEffect(() => {
    if (query.trim()) setLyricsOpen(false);
  }, [query]);

  useEffect(() => {
    const trimmed = query.trim();

    if (!trimmed) {
      setTracks([]);
      setSubmittedQuery("");
      setSearchError(null);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);

      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        const payload = (await res.json()) as {
          tracks?: Track[];
          error?: string;
        };

        if (!res.ok) throw new Error(payload.error ?? `HTTP ${res.status}`);

        setTracks(payload.tracks ?? []);
        setSubmittedQuery(trimmed);
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") return;
        setSearchError(
          e instanceof Error ? e.message : "Pencarian gagal dijalankan.",
        );
        setTracks([]);
        setSubmittedQuery(trimmed);
      } finally {
        setSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query]);

  /*
   * --- rekomendasi beranda ---
   *
   * Bibit radio diambil dari lagu yang sedang diputar, dan kalau belum ada,
   * dari lagu terakhir yang pernah diputar. Tanpa cadangan dari riwayat, room
   * yang sedang dijeda di awal hari tidak akan punya rak "mirip dengan" sama
   * sekali.
   */
  const seedTrack = currentItem ?? history[0] ?? null;
  const {
    top: topTracks,
    topError,
    radio: radioTracks,
    radioError,
    loading: recommendationsLoading,
  } = useRecommendations(roomId, seedTrack?.video_id ?? null);

  /* --- playlist --- */
  const {
    playlists,
    loading: playlistsLoading,
    error: playlistsError,
    refresh: refreshPlaylists,
    loadItems,
    changeToken: playlistChangeToken,
  } = usePlaylists(roomId);
  const [playlistBusy, setPlaylistBusy] = useState(false);

  /* --- riwayat aksi --- */
  const {
    entries: activityEntries,
    loading: activityLoading,
    error: activityError,
  } = useActivity(roomId);

  /* --- status aksi --- */
  const [pendingVideoIds, setPendingVideoIds] = useState<Set<string>>(
    new Set(),
  );
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Header identitas tab untuk permintaan tulis.
   *
   * Dikirim sebagai header, bukan query string, supaya tidak tercatat di log
   * akses server.
   */
  const clientHeaders = useCallback(
    (extra: Record<string, string> = {}) => {
      const headers = { ...extra };
      if (clientId) headers["X-Client-Id"] = clientId;
      // Dipakai HANYA untuk label di riwayat aksi. Wewenangnya tetap
      // ditentukan cookie pengatur, bukan header ini.
      if (nickname) headers["X-Actor"] = nickname;
      return headers;
    },
    [clientId, nickname],
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  }, []);

  /* ------------------------------------------------------------------ */
  /* Identitas                                                           */
  /* ------------------------------------------------------------------ */

  const enableAudio = playback.enableAudio;

  const handleJoin = useCallback(
    (name: string) => {
      const previous = nickname;

      storeNickname(name);
      setNickname(name);
      setJoined(true);
      setDialogOpen(false);
      // Dipanggil dari dalam klik ini juga, selagi izin autoplay dari browser
      // masih berlaku.
      enableAudio();

      /*
       * Penggantian nama dicatat ke riwayat aksi.
       *
       * Nama tersimpan di localStorage dan tidak pernah dikirim ke server
       * kecuali sebagai label pada aksi lain, jadi tanpa ini orang di room
       * melihat nama baru muncul entah dari mana.
       *
       * Hanya dikirim bila namanya BENAR-BENAR berubah — pengisian nama
       * pertama kali bukan penggantian, dan membuka lalu menutup dialog tanpa
       * mengubah apa pun tidak boleh mengisi riwayat dengan baris kosong.
       * Server memeriksa hal yang sama lagi, karena pemeriksaan di klien bukan
       * jaminan.
       *
       * Tidak di-await: ini catatan tambahan, dan kegagalannya tidak boleh
       * menunda masuknya seseorang ke room.
       */
      if (previous && previous !== name) {
        void fetch(`/api/room/${roomId}/rename`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ from: previous, to: name }),
        }).catch(() => {
          // Riwayat gagal dicatat bukan alasan mengganggu pengguna.
        });
      }
    },
    [enableAudio, nickname, roomId],
  );

  /* ------------------------------------------------------------------ */
  /* Antrean                                                             */
  /* ------------------------------------------------------------------ */

  const addToQueue = useCallback(
    async (track: Track) => {
      setPendingVideoIds((prev) => new Set(prev).add(track.videoId));

      try {
        const res = await fetch(`/api/room/${roomId}/queue`, {
          method: "POST",
          headers: clientHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ track, nickname }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        showToast(`"${track.title}" masuk antrean`);
      } catch {
        showToast("Gagal menambahkan lagu ke antrean");
      } finally {
        setPendingVideoIds((prev) => {
          const next = new Set(prev);
          next.delete(track.videoId);
          return next;
        });
      }
    },
    [roomId, nickname, showToast, clientHeaders],
  );

  const control = useCallback(
    async (body: Record<string, unknown>) => {
      try {
        const res = await fetch(`/api/room/${roomId}/control`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, actor: nickname }),
        });
        // 409 berarti ada yang menekan tombol pada saat yang sama. State baru
        // akan datang lewat realtime, jadi tidak perlu dikeluhkan ke pengguna.
        if (res.status === 403) {
          showToast("Hanya pengatur yang bisa mengubah pemutaran");
        } else if (!res.ok && res.status !== 409) {
          showToast("Perintah tidak berhasil dijalankan");
        }
      } catch {
        showToast("Koneksi ke server terputus");
      }
    },
    [roomId, showToast, nickname],
  );

  const removeItem = useCallback(
    async (itemId: string) => {
      try {
        const res = await fetch(
          `/api/room/${roomId}/queue?itemId=${encodeURIComponent(itemId)}`,
          { method: "DELETE", headers: clientHeaders() },
        );
        if (res.status === 403) {
          showToast(
            "Hanya lagu yang kamu tambahkan sendiri, sebelum diputar, yang bisa dikeluarkan",
          );
          return;
        }
        if (!res.ok) throw new Error();
      } catch {
        showToast("Gagal mengeluarkan lagu dari antrean");
      }
    },
    [roomId, showToast, clientHeaders],
  );

  /**
   * Boleh tidak lagu ini dikeluarkan dari sini.
   *
   * Memakai fungsi yang SAMA dengan yang dipakai server (lib/queue-permissions.ts),
   * jadi tombol yang tampil tidak pernah berbeda dari yang sebenarnya diizinkan.
   */
  const canRemoveItem = useCallback(
    (item: QueueItem) => {
      if (isAdmin) return true;
      return mayDeleteOwnItem({
        itemClientId: item.added_by_client_id,
        requestClientId: clientId,
        playedAt: item.played_at,
        isCurrent: state?.current_item_id === item.id,
      });
    },
    [isAdmin, clientId, state?.current_item_id],
  );

  /**
   * Memindahkan lagu ke antara dua tetangga.
   *
   * Urutan lokal diubah LEBIH DULU supaya perpindahannya terasa langsung;
   * tanpa itu lagu akan melompat balik selama menunggu kabar realtime.
   */
  const reorderQueue = useCallback(
    async (
      itemId: string,
      prevItemId: string | null,
      nextItemId: string | null,
    ) => {
      reorderOptimistic(itemId, prevItemId, nextItemId);

      try {
        const res = await fetch(`/api/room/${roomId}/queue`, {
          method: "PATCH",
          headers: clientHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ itemId, prevItemId, nextItemId }),
        });
        if (res.status === 403) {
          showToast("Hanya pengatur yang bisa menata urutan antrean");
          return;
        }
        if (!res.ok) throw new Error();
      } catch {
        showToast("Gagal mengubah urutan antrean");
      }
    },
    [roomId, reorderOptimistic, showToast, clientHeaders],
  );

  /* ------------------------------------------------------------------ */
  /* Playlist                                                            */
  /* ------------------------------------------------------------------ */

  /** Membuat playlist lalu mengembalikan id-nya, supaya bisa langsung diisi. */
  const createPlaylist = useCallback(
    async (name: string): Promise<string | null> => {
      setPlaylistBusy(true);
      try {
        const res = await fetch("/api/playlists", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomId, name, nickname }),
        });
        if (!res.ok) throw new Error();

        const { playlist } = (await res.json()) as {
          playlist: { id: string };
        };
        await refreshPlaylists();
        return playlist.id;
      } catch {
        showToast("Gagal membuat playlist");
        return null;
      } finally {
        setPlaylistBusy(false);
      }
    },
    [roomId, nickname, refreshPlaylists, showToast],
  );

  const createPlaylistOnly = useCallback(
    (name: string) => {
      void createPlaylist(name).then((id) => {
        if (id) showToast(`Playlist "${name}" dibuat`);
      });
    },
    [createPlaylist, showToast],
  );

  /**
   * Menyimpan lagu ke playlist tertentu.
   *
   * Playlist tujuannya sekarang dikirim eksplisit, dipilih lewat menu di
   * AddToPlaylistButton. Sebelumnya dipilih memakai window.prompt, yang gagal
   * tanpa pesan apa pun setelah pengguna mematikan dialog berulang di browser.
   */
  const addTrackToPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      try {
        const res = await fetch(`/api/playlists/${playlistId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ op: "addTrack", track, roomId, nickname }),
        });
        if (!res.ok) throw new Error();
        await refreshPlaylists();
        showToast(`"${track.title}" disimpan ke playlist`);
      } catch {
        showToast("Gagal menyimpan lagu ke playlist");
      }
    },
    [refreshPlaylists, showToast, roomId, nickname],
  );

  const removeTrackFromPlaylist = useCallback(
    async (itemId: string) => {
      // Playlist mana pun boleh dikirim di URL: server mencari lagu yang
      // dihapus berdasarkan id barisnya sendiri, bukan berdasarkan playlist.
      const playlistId = playlists[0]?.id;
      if (!playlistId) return;

      try {
        const res = await fetch(`/api/playlists/${playlistId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ op: "removeTrack", itemId, roomId, nickname }),
        });
        if (!res.ok) throw new Error();
        await refreshPlaylists();
      } catch {
        showToast("Gagal mengeluarkan lagu dari playlist");
      }
    },
    [playlists, refreshPlaylists, showToast, roomId, nickname],
  );

  const enqueuePlaylist = useCallback(
    async (playlistId: string) => {
      setPlaylistBusy(true);
      try {
        const res = await fetch(`/api/playlists/${playlistId}`, {
          method: "POST",
          headers: clientHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ op: "enqueue", roomId, nickname }),
        });
        if (!res.ok) throw new Error();
        const { added } = (await res.json()) as { added: number };
        showToast(`${added} lagu ditambahkan ke antrean`);
      } catch {
        showToast("Gagal memuat playlist ke antrean");
      } finally {
        setPlaylistBusy(false);
      }
    },
    [roomId, nickname, showToast, clientHeaders],
  );

  const deletePlaylist = useCallback(
    async (playlistId: string) => {
      setPlaylistBusy(true);
      try {
        // roomId dan nickname lewat query string, bukan body: `fetch`
        // mengirim body pada DELETE dengan tidak konsisten antar browser.
        // Keduanya hanya untuk pencatatan riwayat.
        const params = new URLSearchParams({ roomId });
        if (nickname) params.set("nickname", nickname);

        const res = await fetch(
          `/api/playlists/${playlistId}?${params.toString()}`,
          { method: "DELETE" },
        );
        if (!res.ok) throw new Error();
        await refreshPlaylists();
      } catch {
        showToast("Gagal menghapus playlist");
      } finally {
        setPlaylistBusy(false);
      }
    },
    [refreshPlaylists, showToast, roomId, nickname],
  );

  /** Mengganti nama playlist. Terbuka untuk semua orang. */
  const renamePlaylist = useCallback(
    async (playlistId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;

      setPlaylistBusy(true);
      try {
        const res = await fetch(`/api/playlists/${playlistId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: trimmed, roomId, nickname }),
        });
        if (!res.ok) throw new Error();
        await refreshPlaylists();
      } catch {
        showToast("Gagal mengganti nama playlist");
      } finally {
        setPlaylistBusy(false);
      }
    },
    [refreshPlaylists, showToast, roomId, nickname],
  );

  /**
   * Memutar seisi playlist SEKARANG, tanpa menunggu antrean.
   *
   * Lagu yang sudah diantre orang lain tidak dihapus — hanya bergeser ke
   * belakang. Pesan toast-nya menyebut itu secara eksplisit, supaya pengatur
   * tahu antrean kantor tetap utuh dan tidak perlu menebak.
   */
  const playPlaylistNow = useCallback(
    async (playlistId: string) => {
      setPlaylistBusy(true);
      try {
        const res = await fetch(`/api/playlists/${playlistId}`, {
          method: "POST",
          headers: clientHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ op: "playNow", roomId, nickname }),
        });
        if (!res.ok) throw new Error();
        const { added } = (await res.json()) as { added: number };
        showToast(`Memutar ${added} lagu — antrean lama digeser ke belakang`);
      } catch {
        showToast("Gagal memutar playlist");
      } finally {
        setPlaylistBusy(false);
      }
    },
    [roomId, nickname, showToast, clientHeaders],
  );

  /** Memutar satu lagu playlist sekarang. */
  const playPlaylistTrackNow = useCallback(
    async (item: PlaylistItem) => {
      setPlaylistBusy(true);
      try {
        const res = await fetch(`/api/playlists/${item.playlist_id}`, {
          method: "POST",
          headers: clientHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            op: "playTrackNow",
            roomId,
            nickname,
            itemId: item.id,
            // Hanya untuk riwayat aksi. Metadata lagu yang dipakai server
            // dibaca dari database lewat itemId, bukan dari sini.
            track: { title: item.title },
          }),
        });
        if (!res.ok) throw new Error();
        showToast(`Memutar "${item.title}"`);
      } catch {
        showToast("Gagal memutar lagu");
      } finally {
        setPlaylistBusy(false);
      }
    },
    [roomId, nickname, showToast, clientHeaders],
  );

  /** Memasukkan satu lagu dari playlist ke antrean room. */
  const enqueuePlaylistTrack = useCallback(
    async (item: PlaylistItem) => {
      await addToQueue({
        videoId: item.video_id,
        title: item.title,
        artist: item.artist,
        album: item.album,
        durationMs: item.duration_ms,
        thumbnailUrl: item.thumbnail_url,
      });
    },
    [addToQueue],
  );

  /**
   * Penarikan pembatas panel.
   *
   * Memakai POINTER events dengan setPointerCapture, bukan mouse events. Itu
   * penting di sini: halaman ini memuat iframe YouTube, dan dengan mouse events
   * penarikan akan terputus begitu kursor melintasinya karena event-nya
   * tertelan iframe.
   */
  const startResize = useCallback((event: React.PointerEvent) => {
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);

    const move = (e: PointerEvent) => {
      // Panel menempel di kanan, jadi lebarnya = jarak kursor ke tepi kanan.
      setPanelWidth(clampPanelWidth(window.innerWidth - e.clientX));
    };

    const finish = (e: PointerEvent) => {
      handle.releasePointerCapture(e.pointerId);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", finish);
      handle.removeEventListener("pointercancel", finish);
      setPanelWidth((width) => {
        storePanelWidth(width);
        return width;
      });
    };

    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", finish);
    handle.addEventListener("pointercancel", finish);
  }, []);

  const resetPanelWidth = useCallback(() => {
    setPanelWidth(PANEL_WIDTH_DEFAULT);
    storePanelWidth(PANEL_WIDTH_DEFAULT);
  }, []);

  const leaveAdmin = useCallback(async () => {
    try {
      // Hanya cookie room INI yang dihapus; wewenang di room lain tidak ikut
      // dilepas, karena masing-masing punya cookienya sendiri.
      const params = nickname
        ? `?nickname=${encodeURIComponent(nickname)}`
        : "";
      await fetch(`/api/room/${roomId}/admin${params}`, { method: "DELETE" });
      showToast("Keluar dari mode pengatur");
      router.refresh();
    } catch {
      showToast("Gagal keluar dari mode pengatur");
    }
  }, [roomId, nickname, router, showToast]);

  /* ------------------------------------------------------------------ */
  /* Pintasan keyboard                                                   */
  /* ------------------------------------------------------------------ */

  const isPlaying = state?.is_playing ?? false;

  /*
   * Video ditampilkan hanya saat benar-benar dilihat: mode video dipilih, ada
   * lagu aktif, dan area utama tidak sedang dipakai hasil pencarian.
   *
   * Di luar itu host tetap terpasang — hanya digeser ke luar layar — supaya
   * pemutarannya tidak pernah terputus.
   */
  const tampilVideo = stage === "video" && Boolean(currentItem) && !query.trim();

  /*
   * Dimatikan selama ada dialog terbuka.
   *
   * Tanpa ini, menekan spasi di dialog PIN akan menjeda musik satu kantor, dan
   * Escape di dialog akan berebut dengan pintasan. Dialog punya penanganan
   * tombolnya sendiri, jadi pintasan global harus mengalah.
   */
  const shortcutsEnabled =
    !dialogOpen &&
    !pinDialogOpen &&
    !settingsOpen &&
    !createRoomOpen &&
    !lyricsOpen &&
    !tvOpen &&
    !donateOpen &&
    joined;

  useKeyboardShortcuts({
    enabled: shortcutsEnabled,
    canControl: isAdmin,
    onTogglePlay: () =>
      void control({ action: isPlaying ? "pause" : "play" }),
    onNext: () => void control({ action: "skip" }),
    onPrev: () => void control({ action: "prev" }),
    onSeekBy: (deltaMs) => {
      const duration = currentItem?.duration_ms ?? 0;
      const target = playback.positionMs + deltaMs;
      // Dibatasi di klien supaya menekan panah kiri di awal lagu tidak
      // mengirim posisi negatif ke server.
      const clamped = Math.max(
        0,
        duration > 0 ? Math.min(target, duration) : target,
      );
      void control({ action: "seek", positionMs: clamped });
    },
    onToggleMute: playback.toggleMuted,
    onToggleLyrics: () => setLyricsOpen((v) => !v),
    onFocusSearch: () => searchRef.current?.focus(),
  });

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */

  /*
   * Baris tab dan isinya didefinisikan SEKALI lalu dipakai dua kali: oleh
   * panel samping (md ke atas) dan oleh panel geser di ponsel.
   *
   * Dibuat begini, bukan disalin, supaya tidak ada versi yang tertinggal saat
   * salah satunya diperbaiki. State `tab` pun satu, jadi tab yang dipilih di
   * ponsel tetap sama setelah layar diperbesar.
   */
  const panelTabs = (
    <div className="flex gap-1 rounded-full bg-[var(--color-surface-2)] p-1">
      <TabButton
        active={tab === "queue"}
        onClick={() => setTab("queue")}
        icon={<QueueIcon className="h-4 w-4" />}
        label="Antrean"
      />
      <TabButton
        active={tab === "playlists"}
        onClick={() => setTab("playlists")}
        icon={<PlaylistIcon className="h-4 w-4" />}
        label="Playlist"
      />
      <TabButton
        active={tab === "activity"}
        onClick={() => setTab("activity")}
        icon={<ActivityIcon className="h-4 w-4" />}
        label="Aktivitas"
      />
      <TabButton
        active={tab === "chat"}
        onClick={() => setTab("chat")}
        icon={<ChatIcon className="h-4 w-4" />}
        label="Chat"
      />
    </div>
  );

  /*
   * Keterangan jujur untuk HP, hanya di layar sempit.
   *
   * Pemutaran latar sungguhan TIDAK BISA dibuat: embed YouTube menjeda dirinya
   * sendiri begitu halaman tersembunyi, dan itu dipasang YouTube dengan sengaja
   * supaya hanya pelanggan Premium yang bisa. Menyatakannya sejak awal jauh
   * lebih baik daripada dikira aplikasinya rusak — dan sekalian menyebutkan apa
   * yang MEMANG terjadi: posisinya menyusul sendiri saat dibuka lagi.
   *
   * `md:hidden` karena ini hanya berlaku di HP; di PC kantor tidak ada yang
   * me-minimize browser lalu berharap musiknya lanjut.
   */
  const mobileBackgroundNote = (
    <div className="mb-3 space-y-1.5 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-[11px] leading-relaxed text-[var(--color-muted)] md:hidden">
      <p>
        Di HP, aplikasi ini <strong>mencoba</strong> melanjutkan lagu saat
        browser di-minimize — tapi YouTube membatasi pemutaran latar ke
        pelanggan Premium, jadi hasilnya tidak bisa dijanjikan:
      </p>
      <ul className="list-inside list-disc space-y-0.5 pl-0.5">
        <li>
          <strong>Android</strong>: sering berhasil
        </li>
        <li>
          <strong>iPhone</strong>: tidak bisa — iOS menghentikan audio iframe
          di latar, dan tidak ada jalan memintanya kembali
        </li>
        <li>
          Browser <strong>ditutup</strong> (bukan minimize): tidak mungkin di
          perangkat mana pun — halamannya sudah tidak ada
        </li>
      </ul>
      <p>
        Layar ditahan agar tidak tidur selama lagu berjalan, dan posisinya
        <strong> menyusul sendiri</strong> begitu halaman dibuka lagi. Supaya
        musik kantor tidak pernah putus, biarkan satu PC tetap terbuka — HP
        cukup jadi remote.
      </p>
    </div>
  );

  const panelContent =
    tab === "queue" ? (
      loading ? (
        <p className="px-2 text-sm text-[var(--color-muted)]">Memuat room...</p>
      ) : error ? (
        <p className="px-2 text-sm text-[var(--color-accent)]">{error}</p>
      ) : (
        <>
        {mobileBackgroundNote}
        <Queue
          currentItem={currentItem}
          upNext={upNext}
          history={history}
          isAdmin={isAdmin}
          canRemove={canRemoveItem}
          onRemove={removeItem}
          onReorder={reorderQueue}
          playlists={playlists}
          onAddToPlaylist={addTrackToPlaylist}
          onCreatePlaylist={createPlaylist}
          onAddTrack={addToQueue}
        />
        </>
      )
    ) : tab === "activity" ? (
      <ActivityPanel
        entries={activityEntries}
        loading={activityLoading}
        error={activityError}
      />
    ) : tab === "chat" ? (
      <ChatPanel
        roomId={roomId}
        nickname={nickname}
        clientId={clientId}
        isAdmin={isAdmin}
      />
    ) : (
      <PlaylistPanel
        playlists={playlists}
        loading={playlistsLoading}
        error={playlistsError}
        busy={playlistBusy}
        isAdmin={isAdmin}
        onCreate={createPlaylistOnly}
        onEnqueue={enqueuePlaylist}
        onDelete={deletePlaylist}
        onLoadItems={loadItems}
        onRemoveItem={removeTrackFromPlaylist}
        onRename={renamePlaylist}
        onDropTrack={addTrackToPlaylist}
        onEnqueueTrack={enqueuePlaylistTrack}
        onPlayNow={playPlaylistNow}
        onPlayTrackNow={playPlaylistTrackNow}
        changeToken={playlistChangeToken}
      />
    );

  const clockWarning = useMemo(() => {
    if (!calibrated) return null;
    // Offset besar bukan masalah — justru inilah yang dikoreksi. Ditampilkan
    // hanya sebagai informasi saat menelusuri masalah sinkronisasi.
    if (Math.abs(offsetMs) < 2000) return null;
    return `Jam komputer ini selisih ${(offsetMs / 1000).toFixed(1)}s dari server — sudah dikoreksi otomatis.`;
  }, [calibrated, offsetMs]);

  return (
    <div className="flex h-dvh flex-col">
      {dialogOpen && (
        <JoinDialog
          roomName={roomName}
          defaultNickname={nickname ?? ""}
          onJoin={handleJoin}
          // Bisa ditutup hanya kalau sudah bergabung, yaitu saat dialog ini
          // dipakai untuk mengganti nama.
          onCancel={joined ? () => setDialogOpen(false) : undefined}
        />
      )}

      {pinDialogOpen && (
        <AdminPinDialog
          roomId={roomId}
          nickname={nickname}
          onClose={() => setPinDialogOpen(false)}
        />
      )}

      {settingsOpen && (
        <RoomSettingsDialog
          roomId={roomId}
          roomName={roomName}
          nickname={nickname}
          // `adminEnabled` berarti room ini punya PIN. Dipakai untuk menentukan
          // apakah form meminta PIN lama atau menawarkan memasang PIN pertama.
          hasPin={adminEnabled}
          entryRequired={entryRequired}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {createRoomOpen && (
        <CreateRoomDialog
          nickname={nickname}
          onClose={() => setCreateRoomOpen(false)}
        />
      )}

      {donateOpen && <DonateDialog onClose={() => setDonateOpen(false)} />}

      {tvOpen && (
        <TvMode
          roomName={roomName}
          currentItem={currentItem}
          upNext={upNext}
          positionMs={playback.positionMs}
          listeners={participants.length}
          onClose={() => setTvOpen(false)}
        />
      )}


      {/* Header */}
      {/*
        Header dibuat flex-wrap, dan kotak pencarian turun ke barisnya sendiri
        di ponsel.

        Sebelumnya semuanya dipaksa satu baris dan pembungkus pencarian tidak
        punya `min-w-0`. Flex item punya `min-width: auto` secara bawaan, dan
        <input> punya lebar minimum intrinsik yang besar (atribut size bawaan 20
        karakter, ditambah padding) — sekitar 210 px yang TIDAK akan menyusut.
        Di ponsel 360 px isinya butuh ~429 px, jadi header meluber dan dua tombol
        paling kanan (ganti nama dan Pengatur) terdorong ke luar layar sehingga
        benar-benar tidak bisa ditekan.
      */}
      <header className="flex flex-none flex-wrap items-center gap-x-2 gap-y-2 border-b border-[var(--color-line)] px-3 py-2.5 sm:gap-x-3 sm:px-4">
        <div className="flex min-w-0 flex-none items-center gap-2">
          <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-[var(--color-accent)] text-sm font-bold text-white">
            ♪
          </span>
          {/* Nama room sekaligus jalan pindah room. Disembunyikan di ponsel
              karena baris pertama di sana sudah penuh oleh tombol yang harus
              tetap terjangkau — pemindah room tetap bisa dicapai lewat halaman
              /room. */}
          <div className="hidden min-w-0 sm:block">
            <RoomSwitcher
              roomId={roomId}
              roomName={roomName}
              onCreateRoom={() => setCreateRoomOpen(true)}
            />
          </div>
        </div>

        {/*
          order-last + w-full di ponsel = pencarian pindah ke baris kedua, jadi
          tombol-tombol di baris pertama selalu terjangkau. Dari sm ke atas
          kembali satu baris di tengah seperti sebelumnya.

          `min-w-0` tetap dipasang meski barisnya sudah terpisah: tanpa itu,
          header akan meluber lagi begitu ada elemen baru ditambahkan di sini.
        */}
        <div className="relative order-last w-full min-w-0 sm:order-none sm:mx-auto sm:w-auto sm:max-w-2xl sm:flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 h-[18px] w-[18px] -translate-y-1/2 text-[var(--color-muted)]" />
          <input
            ref={searchRef}
            value={query}
            placeholder="Telusuri lagu, album, artis"
            onChange={(event) => setQuery(event.target.value)}
            className="w-full rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] py-2.5 pr-10 pl-11 text-sm outline-none transition placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
          />

          {/* Muncul hanya saat ada isinya. Fokus dikembalikan ke kotak setelah
              dikosongkan — tanpa itu, mengosongkan lalu mengetik lagi butuh
              satu klik tambahan. */}
          {query && (
            <button
              type="button"
              title="Kosongkan pencarian"
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
              className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-text)]"
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Pengaturan suara, lokal per PC. */}
        <div className="ml-auto flex-none sm:ml-0">
          <SoundPanel
            volume={playback.volume}
            muted={playback.muted}
            playbackRate={playback.playbackRate}
            onVolumeChange={playback.setVolume}
            onToggleMuted={playback.toggleMuted}
            onPlaybackRateChange={playback.setPlaybackRate}
            className="flex-none rounded-full p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
          />
        </div>

        {/* Dukungan ke pembuat aplikasi. Tidak memberi fitur tambahan apa pun,
            jadi sengaja dibuat kecil dan tidak mengganggu. */}
        <button
          type="button"
          onClick={() => setDonateOpen(true)}
          title="Dukung aplikasi ini"
          className="flex-none rounded-full p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-accent)]"
        >
          <HeartIcon className="h-[18px] w-[18px]" />
        </button>

        {/* Mode TV: tampilan layar penuh untuk monitor bersama. */}
        <button
          type="button"
          onClick={() => setTvOpen(true)}
          title="Mode TV — tampilan layar penuh"
          className="hidden flex-none rounded-full p-2 text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)] sm:block"
        >
          <TvIcon className="h-[18px] w-[18px]" />
        </button>

        {/* Jalan masuk mode pengatur.
            - Belum pengatur -> dialog PIN
            - Sudah pengatur -> dialog pengaturan room (ganti nama, ubah PIN,
              keluar, hapus room)

            Tetap ditampilkan walau room belum punya PIN, karena di situlah
            jalan untuk MEMASANG PIN dan mengklaim room lama. */}
        <button
          type="button"
          onClick={() =>
            isAdmin ? setSettingsOpen(true) : setPinDialogOpen(true)
          }
          title={
            isAdmin
              ? "Pengaturan room"
              : "Masuk sebagai pengatur room ini (perlu PIN)"
          }
          className={`flex flex-none items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium transition sm:px-3 ${
            isAdmin
              ? "bg-[var(--color-accent)] text-white hover:brightness-110"
              : "bg-[var(--color-surface-2)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
          }`}
        >
          {isAdmin ? (
            <SettingsIcon className="h-4 w-4" />
          ) : (
            <KeyIcon className="h-4 w-4" />
          )}
          <span className="hidden sm:inline">
            {isAdmin ? "Pengatur" : "Pengatur?"}
          </span>
        </button>

        {/*
          Jumlah online, diklik untuk melihat daftarnya.

          Dipisah dari avatar: keduanya dulu satu tombol, dan menambahkan daftar
          online ke sana akan membuat satu tombol punya dua arti sekaligus.
          Sekarang jelas — angka untuk melihat siapa, avatar untuk ganti nama.
        */}
        <OnlineList
          participants={participants}
          clientId={clientId}
          // Tetap tampil di ponsel, hanya lebih ringkas: di HP justru orang
          // paling sering bertanya-tanya siapa saja yang sedang mendengarkan.
          className="flex flex-none items-center gap-1.5 rounded-full px-2 py-1.5 text-xs font-medium text-[var(--color-muted)] transition hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)] sm:px-2.5"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
          {participants.length}
          <span className="hidden sm:inline">online</span>
        </OnlineList>

        {/* Avatar bulat berisi huruf pertama nickname, seperti di referensi.
            Diklik untuk ganti nama — dialognya tidak lagi muncul sendiri setiap
            pemuatan halaman, jadi perlu jalan masuk di sini. */}
        <button
          type="button"
          onClick={() => setDialogOpen(true)}
          title={`${nickname ?? "Belum ada nama"} — klik untuk ganti nama`}
          className="flex flex-none items-center gap-2 rounded-full p-0.5 transition hover:bg-[var(--color-surface-2)]"
        >
          <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[var(--color-surface-3)] text-xs font-bold uppercase">
            {nickname?.trim().charAt(0) || "?"}
          </span>
          <span className="hidden max-w-[8rem] truncate pr-1.5 text-left text-xs font-medium lg:block">
            {nickname}
          </span>
        </button>
      </header>

      {/* Isi */}
      <div className="flex min-h-0 flex-1">
        {/* Kiri: hasil pencarian */}
        <main className="min-w-0 flex-1 overflow-y-auto px-3 py-4 lg:px-6">
          {clockWarning && (
            <p className="mb-3 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-muted)]">
              {clockWarning}
            </p>
          )}

          {!adminEnabled && (
            <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-3">
              <p className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--color-muted)]">
                Room ini <strong>belum punya pengatur</strong> — semua orang
                bisa memutar, menjeda, dan menghapus lagu. Pasang PIN untuk
                menjadi pengaturnya.
              </p>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="flex-none rounded-full bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110"
              >
                Pasang PIN
              </button>
            </div>
          )}

          {playback.error && (
            <p className="mb-3 rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-accent)]">
              {playback.error}
            </p>
          )}

          {/*
            Lirik dirender DI DALAM main, menggantikan pencarian/rekomendasi.

            Didahulukan sebelum keduanya: selama lirik terbuka, itulah yang
            ingin dilihat. Mengetik di kotak pencarian otomatis menutupnya
            (lihat efek di bawah), jadi tidak ada keadaan di mana hasil
            pencarian tertutup lirik tanpa jalan keluar.

            Memakai positionMs yang sama dengan pemutaran, sehingga baris yang
            menyala sama di semua PC.
          */}
          {/*
            Host player YouTube.

            SELALU dirender, dan SELALU anak pertama <main> — posisinya di
            antara saudara-saudaranya tidak pernah berubah. Itu syarat, bukan
            kerapian: memindahkan <iframe> di DOM membuat browser memuat ulang
            isinya, dan lagunya akan mulai dari nol setiap kali mode diganti.
            Yang berganti hanya kelasnya.

            Hanya PEMBUNGKUS ini yang dikelola React. Node yang dioper ke
            YT.Player dibuat imperatif di dalamnya (lihat useYouTubeEngine),
            karena YouTube MENGGANTI node itu dengan <iframe> — dan node React
            yang diganti membuat setiap penyisipan sibling melempar
            NotFoundError: insertBefore.
          */}
          <div
            ref={playback.hostRef}
            aria-hidden={!tampilVideo}
            className={`yt-engine-host${tampilVideo ? " yt-engine-visible" : ""}`}
          />

          {/* Saklar Video | Lirik. Muncul hanya saat ada lagu aktif dan tidak
              sedang mencari — hasil pencarian memakai area yang sama. */}
          {currentItem && !query.trim() && (
            <VideoStage
              mode={stage}
              onModeChange={setStage}
              hasTrack={Boolean(currentItem)}
              title={currentItem.title}
              artist={currentItem.artist}
            />
          )}

          {lyricsOpen && currentItem ? (
            <LyricsPanel
              item={currentItem}
              positionMs={playback.positionMs}
              onClose={() => setLyricsOpen(false)}
            />
          ) : !query.trim() ? (
            <HomeRecommendations
              top={topTracks}
              topError={topError}
              radio={radioTracks}
              radioError={radioError}
              loading={recommendationsLoading}
              seedTitle={seedTrack?.title ?? null}
              pendingVideoIds={pendingVideoIds}
              onAdd={addToQueue}
              onSearch={setQuery}
            />
          ) : (
          <SearchResults
            tracks={tracks}
            loading={searching}
            error={searchError}
            query={submittedQuery || query}
            pendingVideoIds={pendingVideoIds}
            playlists={playlists}
            onAdd={addToQueue}
            onAddToPlaylist={addTrackToPlaylist}
            onCreatePlaylist={createPlaylist}
          />
          )}
        </main>

        {/* Kanan: antrean & playlist */}
        {/* Pegangan geser. Hanya pada md ke atas, karena di bawah itu
            panelnya memang disembunyikan. */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Geser untuk mengubah lebar panel"
          onPointerDown={startResize}
          onDoubleClick={resetPanelWidth}
          title="Geser untuk mengubah lebar · klik ganda untuk mengembalikan"
          className="panel-resizer hidden w-1.5 flex-none bg-transparent transition-colors hover:bg-[var(--color-accent)]/40 md:block"
        />

        <aside
          style={{ width: panelWidth }}
          className="hidden flex-none flex-col border-l border-[var(--color-line)] md:flex"
        >
          <div className="flex-none border-b border-[var(--color-line)] px-3 py-2">
            {panelTabs}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
            {panelContent}
          </div>
        </aside>
      </div>

      {/*
        Panel geser untuk ponsel. Memakai `panelTabs` dan `panelContent` yang
        sama dengan panel samping, jadi isinya tidak mungkin berbeda.
      */}
      <MobileSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        tabs={panelTabs}
        subtitle={`${participants.length} pendengar`}
      >
        {panelContent}
      </MobileSheet>

      {/*
        Bilah ajakan membuka audio.
        Sengaja TIDAK memblokir: antrean, pencarian, dan sisa aplikasi tetap
        bisa dipakai. Lagunya pun sudah berjalan — hanya dibisukan — sehingga
        PC ini tetap sinkron dan sekali klik langsung bersuara pada detik yang
        tepat. Teksnya menyebut penyebabnya supaya tidak terbaca sebagai
        aplikasi rusak saat lagu terlihat jalan tapi senyap.
      */}
      {playback.audioBlocked && (
        <button
          type="button"
          onClick={enableAudio}
          className="flex flex-none items-center justify-center gap-2 bg-[var(--color-accent)] px-4 py-2.5 text-xs font-medium text-white transition hover:brightness-110"
        >
          <VolumeIcon className="h-4 w-4" />
          Audio dibisukan browser — klik untuk mendengarkan
        </button>
      )}

      <PlayerBar
        currentItem={currentItem}
        isPlaying={isPlaying}
        positionMs={playback.positionMs}
        inAd={playback.inAd}
        volume={playback.volume}
        muted={playback.muted}
        isConductor={isConductor}
        listenerCount={participants.length}
        isAdmin={isAdmin}
        playlists={playlists}
        lyricsOpen={lyricsOpen}
        // Memakai setStage, BUKAN setLyricsOpen langsung: lirik dan video
        // berbagi area yang sama, jadi keduanya harus melewati satu jalur.
        // Kalau tidak, saklar bisa menunjuk "Video" sementara yang tampil
        // justru lirik.
        onOpenLyrics={() => setStage(stage === "lyrics" ? "video" : "lyrics")}
        onOpenPanel={() => setSheetOpen(true)}
        onTogglePlay={() =>
          void control({ action: isPlaying ? "pause" : "play" })
        }
        onNext={() => void control({ action: "skip" })}
        onPrev={() => void control({ action: "prev" })}
        onSeek={(positionMs) => void control({ action: "seek", positionMs })}
        onVolumeChange={playback.setVolume}
        onToggleMuted={playback.toggleMuted}
        onAddToPlaylist={addTrackToPlaylist}
        onCreatePlaylist={createPlaylist}
      />

      {toast && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-full bg-[var(--color-surface-3)] px-4 py-2 text-xs shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={label}
      className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-medium transition ${
        active
          ? "bg-[var(--color-surface-hover)] text-[var(--color-text)]"
          : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
      }`}
    >
      {icon}
      {/* Label teks disembunyikan di bawah sm: dengan empat tab, empat label
          tidak muat di 360px dan barisnya meluber. Ikonnya tetap, dan
          judulnya ada di atribut title. */}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
