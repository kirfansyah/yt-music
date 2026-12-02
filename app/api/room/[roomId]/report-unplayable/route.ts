import { NextResponse } from "next/server";
import { reportUnplayable } from "@/lib/room";
import { errorResponse, readJson } from "@/lib/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };

type Body = { itemId?: string };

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
    const state = await reportUnplayable(roomId, body.itemId);
    return NextResponse.json({ state });
  } catch (error) {
    return errorResponse(error, "report-unplayable:POST");
  }
}
