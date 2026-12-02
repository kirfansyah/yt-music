import { NextResponse } from "next/server";
import { advanceRoom } from "@/lib/room";
import { errorResponse, readJson } from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };

type Body = { expectedVersion?: number };

/**
 * POST — maju ke lagu berikutnya karena lagu sekarang sudah habis.
 *
 * Dipanggil otomatis, bukan oleh manusia, sehingga `expectedVersion` WAJIB.
 * Inilah titik paling rawan di seluruh aplikasi: dengan 30 PC di satu room,
 * setiap PC melihat lagu berakhir pada saat yang hampir sama. Tanpa pengaman,
 * satu lagu berakhir bisa membuat antrean melompat 30 lagu.
 *
 * Dua lapis pengaman:
 *   1. Hanya klien "conductor" (peserta paling lama bergabung) yang memanggil
 *      ini pada kondisi normal — lihat hooks/usePresence.ts.
 *   2. advanceRoom() menyertakan syarat versi di dalam pernyataan UPDATE,
 *      jadi permintaan yang kalah balapan dibalas 409 dan tidak mengubah apa pun.
 *
 * 409 di sini adalah hasil yang SEHAT, bukan kegagalan. Klien cukup
 * mengabaikannya dan menunggu state baru datang lewat realtime.
 */
export async function POST(request: Request, { params }: Params) {
  const { roomId } = await params;
  const body = await readJson<Body>(request);

  const expectedVersion = Number(body?.expectedVersion);
  if (!Number.isInteger(expectedVersion)) {
    return NextResponse.json(
      { error: "expectedVersion wajib berupa bilangan bulat." },
      { status: 400 },
    );
  }

  try {
    const state = await advanceRoom(roomId, expectedVersion);
    return NextResponse.json({ state });
  } catch (error) {
    return errorResponse(error, "advance:POST");
  }
}
