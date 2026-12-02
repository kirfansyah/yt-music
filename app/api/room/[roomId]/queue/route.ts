import { NextResponse } from "next/server";
import {
  addToQueue,
  ensureRoom,
  loadState,
  removeFromQueue,
  reorderQueue,
} from "@/lib/room";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { Track } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };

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
    await ensureRoom(roomId);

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

type PostBody = { track?: Track; nickname?: string };

/** POST — menambahkan satu lagu ke akhir antrean. */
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

  try {
    await ensureRoom(roomId);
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
    );
    return NextResponse.json({ item });
  } catch (error) {
    return errorResponse(error, "queue:POST");
  }
}

/** DELETE — mengeluarkan satu lagu dari antrean. */
export async function DELETE(request: Request, { params }: Params) {
  const { roomId } = await params;
  const itemId = new URL(request.url).searchParams.get("itemId");

  if (!itemId) {
    return NextResponse.json(
      { error: "Parameter itemId wajib ada." },
      { status: 400 },
    );
  }

  try {
    await removeFromQueue(roomId, itemId);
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
 * PATCH — memindahkan posisi lagu dalam antrean.
 *
 * Klien mengirim tetangga tujuan (sebelum/sesudah), bukan indeks. Dengan
 * begitu dua orang yang menata urutan bersamaan tidak saling menimpa, dan
 * server hanya perlu menulis satu baris.
 */
export async function PATCH(request: Request, { params }: Params) {
  const { roomId } = await params;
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
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "queue:PATCH");
  }
}
