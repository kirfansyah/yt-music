import { NextResponse } from "next/server";
import { RoomExistsError, createRoom } from "@/lib/room";
import { setRoomPin } from "@/lib/admin-pin";
import { adminCookieName, cookieOptions, issueToken } from "@/lib/auth";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";
import { normalizeRoomId } from "@/lib/room-id";
import { logActivity } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PIN_MIN = 4;
const PIN_MAX = 64;
const NAME_MAX = 60;

type Body = {
  roomId?: string;
  name?: string;
  pin?: string;
  /** PIN masuk. Opsional — room tanpa itu terbuka untuk semua. */
  entryPin?: string;
  nickname?: string;
};

/**
 * POST — membuat room baru.
 *
 * TERBUKA UNTUK SEMUA ORANG: siapa saja boleh punya room sendiri.
 *
 * Yang membuat langsung menjadi pengaturnya — PIN disimpan lalu cookie sesi
 * diterbitkan di respons yang sama. Alternatifnya (room dibuat terbuka lalu
 * diklaim belakangan) menyisakan jeda di mana siapa pun bisa memasang PIN di
 * room orang lain, dan jeda itu tidak ada gunanya.
 */
export async function POST(request: Request) {
  const body = await readJson<Body>(request);

  const roomId = normalizeRoomId(body?.roomId);
  if (!roomId) {
    return NextResponse.json(
      {
        error:
          "Id room hanya boleh huruf kecil, angka, dan tanda hubung, " +
          "panjang 3–32 karakter, serta tidak diawali atau diakhiri tanda hubung.",
      },
      { status: 400 },
    );
  }

  const name = body?.name?.trim().slice(0, NAME_MAX) || roomId;
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";

  if (pin.length < PIN_MIN || pin.length > PIN_MAX) {
    return NextResponse.json(
      { error: `PIN harus ${PIN_MIN}–${PIN_MAX} karakter.` },
      { status: 400 },
    );
  }

  const createdBy = sanitizeNickname(body?.nickname);

  try {
    await createRoom(roomId, name, createdBy);
  } catch (error) {
    if (error instanceof RoomExistsError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return errorResponse(error, "rooms:POST");
  }

  const entryPin =
    typeof body?.entryPin === "string" ? body.entryPin.trim() : "";

  if (entryPin && (entryPin.length < PIN_MIN || entryPin.length > PIN_MAX)) {
    return NextResponse.json(
      { error: `PIN masuk harus ${PIN_MIN}–${PIN_MAX} karakter.` },
      { status: 400 },
    );
  }

  try {
    await setRoomPin(roomId, pin);
    // PIN masuk dipasang hanya bila diisi: room tanpa itu memang terbuka.
    if (entryPin) await setRoomPin(roomId, entryPin, "entry");
  } catch (error) {
    /*
     * Room sudah terlanjur dibuat tapi PIN gagal tersimpan.
     *
     * Room TIDAK dibatalkan: menghapusnya di sini bisa gagal juga, dan
     * meninggalkan keadaan yang lebih membingungkan. Room tanpa PIN tetap bisa
     * dipakai — hanya terbuka untuk semua orang — dan pembuatnya bisa
     * memasang PIN lewat menu pengaturan room. Pesannya menyebut itu, supaya
     * tidak terbaca sebagai "room gagal dibuat".
     */
    console.error("[rooms:POST] PIN gagal tersimpan", error);
    return NextResponse.json(
      {
        roomId,
        warning:
          "Room dibuat, tapi PIN gagal tersimpan — untuk sementara room ini " +
          "terbuka untuk semua orang. Pasang PIN lewat menu Pengaturan room.",
      },
      { status: 201 },
    );
  }

  logActivity(roomId, {
    actor: createdBy,
    isAdmin: true,
    action: "room_create",
    detail: name,
  });

  const token = await issueToken(roomId);

  const response = NextResponse.json({ roomId, name }, { status: 201 });
  if (token) {
    response.cookies.set(
      adminCookieName(roomId),
      token.value,
      cookieOptions(token.maxAgeSeconds),
    );
  }
  return response;
}
