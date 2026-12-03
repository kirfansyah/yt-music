import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";
import { isAdminRequest, mayEnterRoom } from "@/lib/auth";
import { isValidRoomId } from "@/lib/room-id";
import { mayDeleteMessage } from "@/lib/chat-permissions";
import { isMessageKind, sanitizeBody } from "@/lib/stickers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };

const CLIENT_ID_HEADER = "x-client-id";

/** Berapa pesan terakhir yang disimpan per room. */
const SIMPAN_TERAKHIR = 200;

/**
 * Memangkas riwayat chat.
 *
 * Best-effort dan TIDAK di-await oleh pemanggilnya: kalau pemangkasan gagal,
 * pesannya harus tetap terkirim. Pola yang sama dengan logActivity — riwayat
 * yang sedikit lebih panjang dari seharusnya jauh lebih ringan akibatnya
 * daripada pesan yang gagal terkirim.
 */
function pangkas(roomId: string): void {
  void (async () => {
    try {
      const admin = getSupabaseAdmin();
      const { data, error } = await admin
        .from("messages")
        .select("id")
        .eq("room_id", roomId)
        .order("created_at", { ascending: false })
        .range(SIMPAN_TERAKHIR, SIMPAN_TERAKHIR + 500);

      if (error || !data || data.length === 0) return;

      await admin
        .from("messages")
        .delete()
        .in("id", data.map((r) => r.id as number));
    } catch {
      // Didiamkan: ini pembersihan, bukan bagian dari pengiriman pesan.
    }
  })();
}

type PostBody = { kind?: string; body?: string; nickname?: string };

/**
 * POST — mengirim satu pesan.
 *
 * Terbuka untuk semua yang BOLEH MASUK room. Room yang terkunci PIN masuk
 * tetap dijaga di sini juga, bukan hanya di halamannya: endpoint bisa dipanggil
 * langsung, dan gerbang di halaman hanya mengatur apa yang dirender.
 */
export async function POST(request: Request, { params }: Params) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) {
    return NextResponse.json({ error: "Id room tidak sah." }, { status: 400 });
  }

  if (!(await mayEnterRoom(roomId))) {
    return NextResponse.json(
      { error: "Room ini terkunci. Masukkan PIN masuk lebih dulu." },
      { status: 403 },
    );
  }

  const payload = await readJson<PostBody>(request);

  const kind = payload?.kind ?? "text";
  if (!isMessageKind(kind)) {
    return NextResponse.json(
      { error: "Jenis pesan tidak dikenal." },
      { status: 400 },
    );
  }

  // Isi dibersihkan SESUAI JENISNYA. Untuk gif, di sinilah host-nya diperiksa
  // daftar-putih — lihat lib/stickers.ts untuk alasannya.
  const body = sanitizeBody(kind, payload?.body);
  if (!body) {
    return NextResponse.json(
      { error: "Isi pesan tidak bisa diterima." },
      { status: 400 },
    );
  }

  const clientId =
    request.headers.get(CLIENT_ID_HEADER)?.trim().slice(0, 64) || null;

  try {
    const { error } = await getSupabaseAdmin().from("messages").insert({
      room_id: roomId,
      client_id: clientId,
      nickname: sanitizeNickname(payload?.nickname),
      kind,
      body,
    });
    if (error) throw error;

    pangkas(roomId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "messages:POST");
  }
}

/**
 * DELETE — menghapus satu pesan.
 *
 * Pengirimnya sendiri atau pengatur. Aturannya dibaca dari fungsi bersama
 * `mayDeleteMessage`, yang DIPAKAI JUGA oleh klien — jadi tombol yang tampil
 * selalu sama dengan yang diizinkan di sini.
 */
export async function DELETE(request: Request, { params }: Params) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) {
    return NextResponse.json({ error: "Id room tidak sah." }, { status: 400 });
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json(
      { error: "Parameter id wajib ada." },
      { status: 400 },
    );
  }

  const clientId =
    request.headers.get(CLIENT_ID_HEADER)?.trim().slice(0, 64) || null;

  try {
    const admin = getSupabaseAdmin();

    const { data, error } = await admin
      .from("messages")
      .select("id, client_id")
      .eq("room_id", roomId)
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return NextResponse.json(
        { error: "Pesan tidak ditemukan." },
        { status: 404 },
      );
    }

    const boleh = mayDeleteMessage({
      messageClientId: data.client_id as string | null,
      requestClientId: clientId,
      isAdmin: await isAdminRequest(roomId),
    });

    if (!boleh) {
      return NextResponse.json(
        {
          error: "Hanya pengirimnya atau pengatur yang bisa menghapus pesan ini.",
          forbidden: true,
        },
        { status: 403 },
      );
    }

    const { error: delError } = await admin
      .from("messages")
      .delete()
      .eq("room_id", roomId)
      .eq("id", id);
    if (delError) throw delError;

    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "messages:DELETE");
  }
}
