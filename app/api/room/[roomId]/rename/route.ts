import { NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/auth";
import { readJson, sanitizeNickname } from "@/lib/api-helpers";
import { isValidRoomId } from "@/lib/room-id";
import { logActivity } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };
type Body = { from?: string; to?: string };

/**
 * POST — mencatat penggantian nama pengguna ke riwayat aksi.
 *
 * Nama tersimpan di localStorage dan tidak pernah dikirim ke server kecuali
 * sebagai label pada aksi lain, jadi tanpa endpoint ini penggantian nama tidak
 * meninggalkan jejak sama sekali — dan orang di room melihat nama baru muncul
 * entah dari mana.
 *
 * Tugasnya HANYA mencatat. Tidak ada yang berubah di server, dan karena itu
 * tidak perlu dijaga wewenang: mengaku berganti nama tidak memberi akses apa
 * pun. Yang perlu diingat (sama seperti `added_by`): kedua nama di sini
 * dideklarasikan klien dan tidak diverifikasi, jadi baris riwayatnya berguna
 * untuk menelusuri kebingungan, bukan sebagai bukti identitas.
 */
export async function POST(request: Request, { params }: Params) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) {
    return NextResponse.json({ error: "Id room tidak sah." }, { status: 400 });
  }

  const body = await readJson<Body>(request);
  const to = sanitizeNickname(body?.to);
  const from = body?.from ? sanitizeNickname(body.from) : null;

  // Tidak ada yang berubah = tidak ada yang perlu dicatat. Mencegah riwayat
  // terisi baris kosong setiap kali dialog nama dibuka lalu ditutup lagi.
  if (!from || from === to) {
    return NextResponse.json({ logged: false });
  }

  logActivity(roomId, {
    actor: to,
    isAdmin: await isAdminRequest(roomId),
    action: "rename",
    detail: `${from} → ${to}`,
  });

  return NextResponse.json({ logged: true });
}
