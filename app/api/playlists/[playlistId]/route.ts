import { NextResponse } from "next/server";
import {
  addTrackToPlaylist,
  deletePlaylist,
  enqueuePlaylist,
  removeTrackFromPlaylist,
  renamePlaylist,
} from "@/lib/playlists";
import { playPlaylistNow, playTrackNow } from "@/lib/room";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";
import { isAdminRequest, requireAdmin } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import type { Track } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ playlistId: string }> };

const CLIENT_ID_HEADER = "x-client-id";

type Body = {
  op?: "addTrack" | "removeTrack" | "enqueue" | "playTrackNow" | "playNow";
  track?: Track;
  itemId?: string;
  roomId?: string;
  nickname?: string;
};

/** Riwayat butuh roomId; operasi playlist tidak selalu mengirimkannya. */
const logIfRoom = (
  roomId: string | undefined,
  entry: Parameters<typeof logActivity>[1],
) => {
  if (roomId) logActivity(roomId, entry);
};

/**
 * POST — operasi pada satu playlist.
 *
 * Penjagaannya PER-OPERASI, bukan satu untuk seluruh route:
 *
 *   addTrack / removeTrack  -> SEMUA ORANG (menyusun koleksi lagu)
 *   enqueue                 -> SEMUA ORANG
 *   playTrackNow / playNow  -> pengatur ROOM ITU (menyela yang sedang diputar)
 *
 * Garis pemisahnya bukan "mengubah data bersama" melainkan "mengganggu orang
 * lain saat itu juga". Menyusun playlist tidak mengganggu siapa pun dan bisa
 * dibereskan kapan saja; memotong lagu yang sedang didengar satu ruangan tidak
 * bisa dibatalkan dan langsung terdengar semua orang.
 *
 * Perhatikan `requireAdmin` sekarang menerima roomId: wewenang pengatur berlaku
 * per room, jadi pengatur room lain tidak ikut berwenang di sini.
 */
export async function POST(request: Request, { params }: Params) {
  const { playlistId } = await params;
  const body = await readJson<Body>(request);

  try {
    switch (body?.op) {
      case "addTrack": {
        const track = body.track;
        if (!track?.videoId || !track.title) {
          return NextResponse.json(
            { error: "Data lagu tidak lengkap." },
            { status: 400 },
          );
        }
        await addTrackToPlaylist(playlistId, {
          videoId: track.videoId,
          title: track.title,
          artist: track.artist ?? "",
          album: track.album ?? null,
          durationMs: Number(track.durationMs) || 0,
          thumbnailUrl: track.thumbnailUrl ?? null,
        });

        logIfRoom(body.roomId, {
          actor: sanitizeNickname(body.nickname),
          isAdmin: body.roomId ? await isAdminRequest(body.roomId) : false,
          action: "playlist_add_track",
          detail: track.title,
        });

        return NextResponse.json({ ok: true });
      }

      case "removeTrack": {
        if (!body.itemId) {
          return NextResponse.json(
            { error: "Field itemId wajib ada." },
            { status: 400 },
          );
        }
        const removed = await removeTrackFromPlaylist(body.itemId);

        logIfRoom(body.roomId, {
          actor: sanitizeNickname(body.nickname),
          isAdmin: body.roomId ? await isAdminRequest(body.roomId) : false,
          action: "playlist_remove_track",
          // Judulnya ikut dicatat; tanpa itu riwayatnya hanya berbunyi
          // "mengeluarkan lagu dari playlist" tanpa menyebut lagu apa.
          detail: removed?.title ?? null,
        });

        return NextResponse.json({ ok: true });
      }

      case "enqueue": {
        if (!body.roomId) {
          return NextResponse.json(
            { error: "Field roomId wajib ada." },
            { status: 400 },
          );
        }

        // Lagu hasil "Antre semua" tetap dicatat kepemilikannya, supaya
        // penambahnya bisa mengeluarkannya sendiri kalau salah playlist.
        const clientId =
          request.headers.get(CLIENT_ID_HEADER)?.trim().slice(0, 64) || null;

        const added = await enqueuePlaylist(
          body.roomId,
          playlistId,
          sanitizeNickname(body.nickname),
          clientId,
        );
        logActivity(body.roomId, {
          actor: sanitizeNickname(body.nickname),
          isAdmin: await isAdminRequest(body.roomId),
          action: "playlist_enqueue",
          detail: `${added} lagu`,
        });

        return NextResponse.json({ added });
      }

      /*
       * Dua operasi di bawah MENYELA lagu yang sedang diputar untuk semua
       * orang di kantor, jadi wewenangnya sama dengan play/pause — bukan
       * sama dengan enqueue. Penjagaannya di server; menyembunyikan
       * tombolnya saja tidak menghalangi siapa pun memanggil endpoint ini
       * langsung.
       */
      case "playTrackNow": {
        if (!body.roomId || !body.itemId) {
          return NextResponse.json(
            { error: "Field roomId dan itemId wajib ada." },
            { status: 400 },
          );
        }

        // Penjagaan SETELAH roomId diketahui: wewenang pengatur berlaku per
        // room, jadi tidak ada cara memeriksanya tanpa tahu room mana.
        const denied = await requireAdmin(body.roomId);
        if (denied) return denied;

        const clientId =
          request.headers.get(CLIENT_ID_HEADER)?.trim().slice(0, 64) || null;

        const state = await playTrackNow(
          body.roomId,
          body.itemId,
          sanitizeNickname(body.nickname),
          clientId,
        );

        logActivity(body.roomId, {
          actor: sanitizeNickname(body.nickname),
          isAdmin: true,
          action: "play_now",
          detail: body.track?.title ?? null,
        });

        return NextResponse.json({ state });
      }

      case "playNow": {
        if (!body.roomId) {
          return NextResponse.json(
            { error: "Field roomId wajib ada." },
            { status: 400 },
          );
        }

        const denied = await requireAdmin(body.roomId);
        if (denied) return denied;

        const clientId =
          request.headers.get(CLIENT_ID_HEADER)?.trim().slice(0, 64) || null;

        const { state, added } = await playPlaylistNow(
          body.roomId,
          playlistId,
          sanitizeNickname(body.nickname),
          clientId,
        );

        logActivity(body.roomId, {
          actor: sanitizeNickname(body.nickname),
          isAdmin: true,
          action: "playlist_play_now",
          detail: `${added} lagu`,
        });

        return NextResponse.json({ state, added });
      }

      default:
        return NextResponse.json(
          { error: "Field op tidak dikenal." },
          { status: 400 },
        );
    }
  } catch (error) {
    return errorResponse(error, "playlists:[id]:POST");
  }
}

/**
 * DELETE — menghapus playlist beserta isinya.
 *
 * TERBUKA UNTUK SEMUA ORANG, sesuai permintaan.
 *
 * Konsekuensinya nyata dan tidak bisa dibatalkan: satu klik menghapus playlist
 * yang mungkin disusun orang lain berminggu-minggu. Karena itu klien memasang
 * dialog konfirmasi sebelum memanggil endpoint ini (lihat ConfirmDialog di
 * PlaylistPanel). Dialog itu mencegah kekeliruan, BUKAN pembatasan wewenang —
 * siapa pun yang memanggil endpoint ini langsung tetap diizinkan.
 */
export async function DELETE(request: Request, { params }: Params) {
  const { playlistId } = await params;

  /*
   * roomId dan nickname datang dari query string, bukan body.
   *
   * Permintaan DELETE boleh punya body menurut spesifikasi, tapi `fetch`
   * mengirimnya dengan tidak konsisten antar browser dan sebagian proxy
   * membuangnya. Query string selalu sampai.
   *
   * Keduanya HANYA untuk pencatatan riwayat. Penghapusannya sendiri tidak
   * bergantung pada keduanya, jadi permintaan tanpa query tetap berhasil —
   * hanya tidak tercatat ke room mana pun.
   */
  const url = new URL(request.url);
  const roomId = url.searchParams.get("roomId") ?? undefined;
  const nickname = url.searchParams.get("nickname");

  try {
    const deleted = await deletePlaylist(playlistId);

    // Dicatat SETELAH penghapusan berhasil, dan memakai nama yang dikembalikan
    // penghapusan itu sendiri — bukan nama yang dikirim klien, yang bisa saja
    // sudah tidak sesuai.
    logIfRoom(roomId, {
      actor: sanitizeNickname(nickname),
      isAdmin: roomId ? await isAdminRequest(roomId) : false,
      action: "playlist_delete",
      detail: deleted?.name ?? null,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "playlists:[id]:DELETE");
  }
}

type PatchBody = { name?: string; roomId?: string; nickname?: string };

/**
 * PATCH — mengganti nama playlist.
 *
 * TERBUKA UNTUK SEMUA ORANG, sejalan dengan buat/isi/hapus playlist yang sudah
 * terbuka. Yang tetap dikunci hanyalah yang menyela pemutaran bersama
 * (playNow/playTrackNow).
 */
export async function PATCH(request: Request, { params }: Params) {
  const { playlistId } = await params;
  const body = await readJson<PatchBody>(request);

  const name = body?.name?.trim().slice(0, 80);
  if (!name) {
    return NextResponse.json(
      { error: "Nama playlist tidak boleh kosong." },
      { status: 400 },
    );
  }

  try {
    const result = await renamePlaylist(playlistId, name);
    if (!result) {
      return NextResponse.json(
        { error: "Playlist tidak ditemukan." },
        { status: 404 },
      );
    }

    // Tidak dicatat bila namanya tidak benar-benar berubah, supaya riwayat
    // tidak terisi baris kosong setiap kali kolom nama dibuka lalu ditutup.
    if (result.from !== result.to) {
      logIfRoom(body?.roomId, {
        actor: sanitizeNickname(body?.nickname),
        isAdmin: body?.roomId ? await isAdminRequest(body.roomId) : false,
        action: "playlist_rename",
        detail: `${result.from} → ${result.to}`,
      });
    }

    return NextResponse.json({ ok: true, name: result.to });
  } catch (error) {
    return errorResponse(error, "playlists:[id]:PATCH");
  }
}
