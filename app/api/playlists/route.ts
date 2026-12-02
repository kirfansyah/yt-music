import { NextResponse } from "next/server";
import { createPlaylist } from "@/lib/playlists";
import { ensureRoom } from "@/lib/room";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = { roomId?: string; name?: string; nickname?: string };

/** POST — membuat playlist baru di sebuah room. */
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
    await ensureRoom(roomId);
    const playlist = await createPlaylist(
      roomId,
      name,
      sanitizeNickname(body?.nickname),
    );
    return NextResponse.json({ playlist });
  } catch (error) {
    return errorResponse(error, "playlists:POST");
  }
}
