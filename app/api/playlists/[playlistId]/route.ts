import { NextResponse } from "next/server";
import {
  addTrackToPlaylist,
  deletePlaylist,
  enqueuePlaylist,
  removeTrackFromPlaylist,
} from "@/lib/playlists";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";
import type { Track } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ playlistId: string }> };

type Body = {
  op?: "addTrack" | "removeTrack" | "enqueue";
  track?: Track;
  itemId?: string;
  roomId?: string;
  nickname?: string;
};

/** POST — operasi pada satu playlist: tambah lagu, hapus lagu, muat ke antrean. */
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
        return NextResponse.json({ ok: true });
      }

      case "removeTrack": {
        if (!body.itemId) {
          return NextResponse.json(
            { error: "Field itemId wajib ada." },
            { status: 400 },
          );
        }
        await removeTrackFromPlaylist(body.itemId);
        return NextResponse.json({ ok: true });
      }

      case "enqueue": {
        if (!body.roomId) {
          return NextResponse.json(
            { error: "Field roomId wajib ada." },
            { status: 400 },
          );
        }
        const added = await enqueuePlaylist(
          body.roomId,
          playlistId,
          sanitizeNickname(body.nickname),
        );
        return NextResponse.json({ added });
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

/** DELETE — menghapus playlist beserta isinya. */
export async function DELETE(_request: Request, { params }: Params) {
  const { playlistId } = await params;

  try {
    await deletePlaylist(playlistId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "playlists:[id]:DELETE");
  }
}
