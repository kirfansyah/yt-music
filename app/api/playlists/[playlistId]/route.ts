import { NextResponse } from "next/server";
import {
  addTrackToPlaylist,
  deletePlaylist,
  enqueuePlaylist,
  removeTrackFromPlaylist,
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
 *   addTrack / removeTrack  -> pengatur (mengubah isi koleksi bersama)
 *   playTrackNow / playNow  -> pengatur (menyela lagu yang sedang diputar)
 *   enqueue                 -> SEMUA ORANG
 *
 * `enqueue` dibiarkan terbuka karena hasilnya adalah menambah lagu ke antrean,
 * dan itu tepat satu-satunya hal yang memang boleh dilakukan semua orang.
 * Menguncinya akan membuat playlist tidak ada gunanya bagi non-pengatur.
 */
export async function POST(request: Request, { params }: Params) {
  const { playlistId } = await params;
  const body = await readJson<Body>(request);

  try {
    switch (body?.op) {
      case "addTrack": {
        const denied = await requireAdmin();
        if (denied) return denied;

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
          isAdmin: true,
          action: "playlist_add_track",
          detail: track.title,
        });

        return NextResponse.json({ ok: true });
      }

      case "removeTrack": {
        const denied = await requireAdmin();
        if (denied) return denied;

        if (!body.itemId) {
          return NextResponse.json(
            { error: "Field itemId wajib ada." },
            { status: 400 },
          );
        }
        await removeTrackFromPlaylist(body.itemId);

        logIfRoom(body.roomId, {
          actor: sanitizeNickname(body.nickname),
          isAdmin: true,
          action: "playlist_remove_track",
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
          isAdmin: await isAdminRequest(),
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
        const denied = await requireAdmin();
        if (denied) return denied;

        if (!body.roomId || !body.itemId) {
          return NextResponse.json(
            { error: "Field roomId dan itemId wajib ada." },
            { status: 400 },
          );
        }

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
        const denied = await requireAdmin();
        if (denied) return denied;

        if (!body.roomId) {
          return NextResponse.json(
            { error: "Field roomId wajib ada." },
            { status: 400 },
          );
        }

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

/** DELETE — menghapus playlist beserta isinya. Hanya pengatur. */
export async function DELETE(_request: Request, { params }: Params) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const { playlistId } = await params;

  try {
    await deletePlaylist(playlistId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "playlists:[id]:DELETE");
  }
}
