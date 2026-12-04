import { NextResponse } from "next/server";
import {
  advanceRoom,
  pause,
  play,
  previousTrack,
  seek,
  setRepeatMode,
} from "@/lib/room";
import { errorResponse, readJson } from "@/lib/api-helpers";
import { requireAdmin } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { sanitizeNickname } from "@/lib/api-helpers";
import { REPEAT_MODES } from "@/lib/types";
import type { ControlAction, RepeatMode } from "@/lib/types";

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

  // Seluruh kontrol pemutaran hanya untuk pengatur ROOM INI: play, pause, seek,
  // skip, dan prev semuanya mengubah apa yang didengar satu ruangan sekaligus.
  // Wewenangnya per room, jadi pengatur room lain tidak ikut berwenang di sini.
  const denied = await requireAdmin(roomId);
  if (denied) return denied;
  const body = await readJson<ControlAction>(request);

  if (!body?.action) {
    return NextResponse.json(
      { error: "Field action wajib ada." },
      { status: 400 },
    );
  }

  // Pelaku untuk riwayat. Sampai di sini berarti cookie pengatur sudah lolos,
  // jadi is_admin pasti true — nama di bawah tetap sekadar label.
  const actor = sanitizeNickname(body.actor);
  const note = (action: Parameters<typeof logActivity>[1]["action"]) =>
    logActivity(roomId, { actor, isAdmin: true, action });

  try {
    switch (body.action) {
      case "play":
        note("play");
        return NextResponse.json({ state: await play(roomId) });

      case "pause":
        note("pause");
        return NextResponse.json({ state: await pause(roomId) });

      case "seek": {
        const positionMs = Number(body.positionMs);
        if (!Number.isFinite(positionMs)) {
          return NextResponse.json(
            { error: "positionMs harus berupa angka." },
            { status: 400 },
          );
        }
        note("seek");
        return NextResponse.json({ state: await seek(roomId, positionMs) });
      }

      case "skip":
        note("skip");
        return NextResponse.json({
          state: await advanceRoom(roomId, body.expectedVersion ?? null),
        });

      case "prev":
        note("prev");
        return NextResponse.json({ state: await previousTrack(roomId) });

      case "repeat": {
        /*
         * Divalidasi di sini DAN dibatasi check constraint di database.
         *
         * Dua lapis karena akibat nilai salah tidak terlihat: advanceRoom
         * hanya jatuh ke cabang "lainnya", mode ulanginya diam-diam mati, dan
         * tidak ada error di mana pun yang menunjukkan penyebabnya.
         */
        const mode = body.mode as RepeatMode;
        if (!REPEAT_MODES.includes(mode)) {
          return NextResponse.json(
            { error: "Mode ulangi tidak dikenal." },
            { status: 400 },
          );
        }
        logActivity(roomId, {
          actor,
          isAdmin: true,
          action: "repeat",
          detail: mode,
        });
        return NextResponse.json({
          state: await setRepeatMode(roomId, mode),
        });
      }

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
