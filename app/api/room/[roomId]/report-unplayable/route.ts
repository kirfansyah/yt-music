import { NextResponse } from "next/server";
import { loadItem, reportUnplayable } from "@/lib/room";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";
import { isAdminRequest } from "@/lib/auth";
import { logActivity } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };

type Body = { itemId?: string; nickname?: string };

/**
 * POST — melaporkan bahwa sebuah lagu tidak bisa diputar.
 *
 * Dipicu oleh onError IFrame API, terutama kode 101 dan 150 yang berarti
 * pemiliknya melarang pemutaran di luar YouTube. Lagu ditandai `unplayable`
 * agar tidak dipilih lagi sebagai lagu berikutnya, lalu dilewati bila ia yang
 * sedang aktif.
 */
export async function POST(request: Request, { params }: Params) {
  const { roomId } = await params;
  const body = await readJson<Body>(request);

  if (!body?.itemId) {
    return NextResponse.json(
      { error: "Field itemId wajib ada." },
      { status: 400 },
    );
  }

  try {
    /*
     * Judul dibaca SEBELUM ditandai. Lagu ini tidak dihapus — hanya ditandai
     * `unplayable` — tapi membacanya lebih dulu membuat urutannya sama dengan
     * jalur hapus lainnya, dan tetap benar seandainya nanti ikut dihapus.
     */
    const item = await loadItem(body.itemId);
    const state = await reportUnplayable(roomId, body.itemId);

    /*
     * Dicatat karena inilah satu-satunya sebab antrean bisa melompati sebuah
     * lagu tanpa ada yang menekan apa pun. Tanpa jejaknya, lagu yang hilang
     * dari antrean terlihat seperti ada yang menghapusnya diam-diam.
     *
     * isAdmin dibaca apa adanya: pelaporan ini dipicu browser siapa pun yang
     * kebetulan memutarnya, bukan aksi istimewa.
     */
    logActivity(roomId, {
      actor: sanitizeNickname(body.nickname),
      isAdmin: await isAdminRequest(roomId),
      action: "queue_unplayable",
      detail: item?.title ?? null,
    });

    return NextResponse.json({ state });
  } catch (error) {
    return errorResponse(error, "report-unplayable:POST");
  }
}
