import { NextResponse } from "next/server";
import {
  addToQueue,
  canDeleteOwnItem,
  loadState,
  removeFromQueue,
  reorderQueue,
  requireRoom,
} from "@/lib/room";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";
import { isAdminRequest, requireAdmin } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { Track } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };

/** Header tempat klien mengirim identitas tabnya. */
const CLIENT_ID_HEADER = "x-client-id";

/**
 * GET — mengembalikan state + antrean sekaligus.
 *
 * Browser biasanya TIDAK memakai endpoint ini: ia membaca langsung dari
 * Supabase memakai anon key (lihat lib/supabase/client.ts), supaya pembacaan
 * tidak menghabiskan kuota function Vercel. Endpoint ini disediakan untuk
 * pemuatan awal di server dan untuk memeriksa keadaan saat menelusuri masalah.
 */
export async function GET(_request: Request, { params }: Params) {
  const { roomId } = await params;

  try {
    // Room yang tidak ada -> 404, BUKAN dibuatkan. Endpoint inilah yang dulu
    // melahirkan room dari setiap URL yang dibuka orang.
    await requireRoom(roomId);

    const [state, queue] = await Promise.all([
      loadState(roomId),
      getSupabaseAdmin()
        .from("queue_items")
        .select("*")
        .eq("room_id", roomId)
        .order("sort_order", { ascending: true }),
    ]);

    if (queue.error) throw queue.error;

    return NextResponse.json({ state, queue: queue.data });
  } catch (error) {
    return errorResponse(error, "queue:GET");
  }
}

type PostBody = { track?: Track; nickname?: string; clientId?: string };

/**
 * POST — menambahkan satu lagu ke akhir antrean.
 *
 * SENGAJA TERBUKA untuk semua orang. Inilah satu-satunya aksi yang boleh
 * dilakukan non-pengatur, dan seluruh gunanya aplikasi ini bergantung padanya.
 */
export async function POST(request: Request, { params }: Params) {
  const { roomId } = await params;
  const body = await readJson<PostBody>(request);

  const track = body?.track;
  if (!track?.videoId || !track.title) {
    return NextResponse.json(
      { error: "Data lagu tidak lengkap (videoId dan title wajib ada)." },
      { status: 400 },
    );
  }

  // clientId dipakai nanti untuk menentukan siapa yang boleh mengeluarkan lagu
  // ini kembali. Diambil dari header, bukan body, supaya satu sumber saja.
  const clientId =
    request.headers.get(CLIENT_ID_HEADER)?.trim().slice(0, 64) || null;

  try {
    await requireRoom(roomId);
    const item = await addToQueue(
      roomId,
      {
        videoId: track.videoId,
        title: track.title,
        artist: track.artist ?? "",
        album: track.album ?? null,
        durationMs: Number(track.durationMs) || 0,
        thumbnailUrl: track.thumbnailUrl ?? null,
      },
      sanitizeNickname(body?.nickname),
      clientId,
    );

    logActivity(roomId, {
      actor: sanitizeNickname(body?.nickname),
      isAdmin: await isAdminRequest(roomId),
      action: "queue_add",
      detail: track.title,
    });

    return NextResponse.json({ item });
  } catch (error) {
    return errorResponse(error, "queue:POST");
  }
}

/**
 * DELETE — mengeluarkan satu lagu dari antrean.
 *
 * Dua jalur yang diizinkan:
 *   1. Pengatur — boleh mengeluarkan lagu apa pun
 *   2. Penambahnya sendiri — hanya lagunya, dan hanya selama belum diputar
 *
 * Selain itu 403. Perhatikan pemeriksaannya ada DI SINI, di server: tombol yang
 * disembunyikan di tampilan bukan kontrol akses.
 */
export async function DELETE(request: Request, { params }: Params) {
  const { roomId } = await params;
  const itemId = new URL(request.url).searchParams.get("itemId");

  if (!itemId) {
    return NextResponse.json(
      { error: "Parameter itemId wajib ada." },
      { status: 400 },
    );
  }

  const admin = await isAdminRequest(roomId);

  try {
    if (!admin) {
      const clientId =
        request.headers.get(CLIENT_ID_HEADER)?.trim().slice(0, 64) || null;

      const allowed = await canDeleteOwnItem(roomId, itemId, clientId);
      if (!allowed) {
        return NextResponse.json(
          {
            error:
              "Hanya pengatur yang bisa mengeluarkan lagu ini. Lagu yang kamu " +
              "tambahkan sendiri hanya bisa dikeluarkan sebelum mulai diputar.",
            forbidden: true,
          },
          { status: 403 },
        );
      }
    }

    const removed = await removeFromQueue(roomId, itemId);

    logActivity(roomId, {
      actor: request.headers.get("x-actor")?.trim() || "anon",
      isAdmin: admin,
      action: "queue_remove",
      // Judul lagu ikut dicatat. Sebelumnya tidak, sehingga riwayatnya hanya
      // berbunyi "mengeluarkan lagu dari antrean" tanpa menyebut lagu apa —
      // tercatat, tapi tidak bisa dipakai menelusuri apa pun.
      detail: removed?.title ?? null,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "queue:DELETE");
  }
}

type PatchBody = {
  itemId?: string;
  prevItemId?: string | null;
  nextItemId?: string | null;
};

/**
 * PATCH — memindahkan posisi lagu dalam antrean. Hanya pengatur.
 *
 * Klien mengirim tetangga tujuan (sebelum/sesudah), bukan indeks. Dengan
 * begitu dua orang yang menata urutan bersamaan tidak saling menimpa, dan
 * server hanya perlu menulis satu baris.
 */
export async function PATCH(request: Request, { params }: Params) {
  const { roomId } = await params;

  const denied = await requireAdmin(roomId);
  if (denied) return denied;
  const body = await readJson<PatchBody>(request);

  if (!body?.itemId) {
    return NextResponse.json(
      { error: "Parameter itemId wajib ada." },
      { status: 400 },
    );
  }

  try {
    await reorderQueue(
      roomId,
      body.itemId,
      body.prevItemId ?? null,
      body.nextItemId ?? null,
    );

    logActivity(roomId, {
      actor: request.headers.get("x-actor")?.trim() || "anon",
      isAdmin: true,
      action: "queue_reorder",
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "queue:PATCH");
  }
}
