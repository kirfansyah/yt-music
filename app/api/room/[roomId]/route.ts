import { NextResponse } from "next/server";
import { deleteRoom, loadRoom, renameRoom } from "@/lib/room";
import { clearRoomPin } from "@/lib/admin-pin";
import { requireAdmin } from "@/lib/auth";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";
import { isValidRoomId } from "@/lib/room-id";
import { logActivity } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };

const NAME_MAX = 60;

/** GET — keterangan satu room. Terbuka: tidak ada rahasia di sini. */
export async function GET(_request: Request, { params }: Params) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) {
    return NextResponse.json({ error: "Id room tidak sah." }, { status: 400 });
  }

  try {
    const room = await loadRoom(roomId);
    if (!room) {
      return NextResponse.json({ error: "Room tidak ditemukan." }, { status: 404 });
    }
    // has_pin ikut dikirim; itu penanda, bukan PIN-nya.
    return NextResponse.json({ room });
  } catch (error) {
    return errorResponse(error, "room:GET");
  }
}

type PatchBody = { name?: string; nickname?: string };

/** PATCH — mengganti nama tampilan room. Hanya pengatur room ini. */
export async function PATCH(request: Request, { params }: Params) {
  const { roomId } = await params;

  const denied = await requireAdmin(roomId);
  if (denied) return denied;

  const body = await readJson<PatchBody>(request);
  const name = body?.name?.trim().slice(0, NAME_MAX);

  if (!name) {
    return NextResponse.json(
      { error: "Nama room tidak boleh kosong." },
      { status: 400 },
    );
  }

  try {
    await renameRoom(roomId, name);
    logActivity(roomId, {
      actor: sanitizeNickname(body?.nickname),
      isAdmin: true,
      action: "room_rename",
      detail: name,
    });
    return NextResponse.json({ ok: true, name });
  } catch (error) {
    return errorResponse(error, "room:PATCH");
  }
}

/**
 * DELETE — menghapus room beserta seluruh isinya. Hanya pengatur room ini.
 *
 * Konfirmasi `?confirm=<roomId>` diwajibkan. Ini bukan kontrol akses — yang
 * menentukan tetap cookie pengatur — melainkan penjaga agar permintaan yang
 * terkirim tanpa sengaja tidak menghapus antrean, playlist, dan seluruh riwayat
 * satu ruangan sekaligus, tanpa bisa dibatalkan.
 */
export async function DELETE(request: Request, { params }: Params) {
  const { roomId } = await params;

  const denied = await requireAdmin(roomId);
  if (denied) return denied;

  const confirm = new URL(request.url).searchParams.get("confirm");
  if (confirm !== roomId) {
    return NextResponse.json(
      { error: "Konfirmasi tidak cocok dengan id room." },
      { status: 400 },
    );
  }

  try {
    /*
     * Baris PIN dihapus sepenuhnya, bukan sekadar dikosongkan nilainya.
     *
     * `app_settings` tidak punya foreign key ke `rooms`, jadi barisnya tidak
     * ikut terhapus lewat cascade. Dua alasan ini harus dibereskan sekaligus:
     * PIN yang tertinggal akan diwarisi siapa pun yang membuat ulang room
     * dengan id yang sama, dan baris yang hanya dikosongkan akan menumpuk satu
     * per room yang pernah dihapus tanpa pernah dibersihkan.
     */
    await clearRoomPin(roomId);

    /*
     * SENGAJA dicatat ke log server, bukan ke activity_log.
     *
     * `activity_log.room_id` punya `on delete cascade`, jadi baris "room
     * dihapus" akan ikut terhapus bersama room yang dicatatnya — tercatat
     * sesaat lalu lenyap bersama bukti yang dicari. Log server bertahan;
     * baris database yang pasti hilang hanya memberi rasa aman palsu.
     */
    console.warn(
      `[room:DELETE] room "${roomId}" dihapus oleh ` +
        `"${sanitizeNickname(new URL(request.url).searchParams.get("nickname"))}" ` +
        `pada ${new Date().toISOString()}`,
    );

    await deleteRoom(roomId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "room:DELETE");
  }
}
