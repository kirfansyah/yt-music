import { NextResponse } from "next/server";
import { advanceRoom, pause, play, previousTrack, seek } from "@/lib/room";
import { errorResponse, readJson } from "@/lib/api-helpers";
import type { ControlAction } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };

/**
 * POST — kontrol pemutaran yang dipicu manusia: play, pause, seek, skip, prev.
 *
 * Aksi manusia dengan sengaja TIDAK memeriksa versi (kecuali bila klien
 * mengirimkannya): kalau seseorang menekan skip, tombol itu harus bekerja
 * terhadap keadaan apa pun yang berlaku saat itu. Pemeriksaan versi justru
 * diperlukan pada /advance, yang dipicu otomatis oleh banyak klien sekaligus.
 */
export async function POST(request: Request, { params }: Params) {
  const { roomId } = await params;
  const body = await readJson<ControlAction>(request);

  if (!body?.action) {
    return NextResponse.json(
      { error: "Field action wajib ada." },
      { status: 400 },
    );
  }

  try {
    switch (body.action) {
      case "play":
        return NextResponse.json({ state: await play(roomId) });

      case "pause":
        return NextResponse.json({ state: await pause(roomId) });

      case "seek": {
        const positionMs = Number(body.positionMs);
        if (!Number.isFinite(positionMs)) {
          return NextResponse.json(
            { error: "positionMs harus berupa angka." },
            { status: 400 },
          );
        }
        return NextResponse.json({ state: await seek(roomId, positionMs) });
      }

      case "skip":
        return NextResponse.json({
          state: await advanceRoom(roomId, body.expectedVersion ?? null),
        });

      case "prev":
        return NextResponse.json({ state: await previousTrack(roomId) });

      default:
        return NextResponse.json(
          { error: "Action tidak dikenal." },
          { status: 400 },
        );
    }
  } catch (error) {
    return errorResponse(error, "control:POST");
  }
}
