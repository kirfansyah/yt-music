import { NextResponse } from "next/server";
import { createPlaylist } from "@/lib/playlists";
import { requireRoom } from "@/lib/room";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";
import { isAdminRequest } from "@/lib/auth";
import { logActivity } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = { roomId?: string; name?: string; nickname?: string };

/**
 * POST — membuat playlist baru di sebuah room.
 *
 * TERBUKA UNTUK SEMUA ORANG. Dulu hanya pengatur, dan itu membuat playlist
 * praktis tidak berguna bagi orang lain: mereka bisa melihatnya tapi tidak bisa
 * menyusun apa pun sendiri.
 *
 * Yang tetap dikunci hanyalah hal yang menyela pemutaran bersama — op playNow
 * dan playTrackNow di route [playlistId]. Menyusun koleksi lagu tidak mengganggu
 * siapa pun; memotong lagu yang sedang didengar satu ruangan iya.
 */
export async function POST(request: Request) {
  const body = await readJson<Body>(request);

  const roomId = body?.roomId?.trim();
  const name = body?.name?.trim().slice(0, 80);

  if (!roomId || !name) {
    return NextResponse.json(
      { error: "Field roomId dan name wajib ada." },
      { status: 400 },
    );
  }

  try {
    // Playlist hanya bisa dibuat di room yang memang ada.
    await requireRoom(roomId);
    const playlist = await createPlaylist(
      roomId,
      name,
      sanitizeNickname(body?.nickname),
    );
    logActivity(roomId, {
      actor: sanitizeNickname(body?.nickname),
      isAdmin: await isAdminRequest(roomId),
      action: "playlist_create",
      detail: name,
    });

    return NextResponse.json({ playlist });
  } catch (error) {
    return errorResponse(error, "playlists:POST");
  }
}
