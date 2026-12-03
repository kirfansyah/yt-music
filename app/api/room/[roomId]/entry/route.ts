import { NextResponse } from "next/server";
import {
  cookieOptions,
  entryCookieName,
  entryRequired,
  issueEntryToken,
  mayEnterRoom,
  verifyEntryPin,
} from "@/lib/auth";
import { readJson } from "@/lib/api-helpers";
import { isValidRoomId } from "@/lib/room-id";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };

/** Jeda pada PIN salah, sama seperti PIN pengatur. */
const WRONG_PIN_DELAY_MS = 600;

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Izin MASUK room — tingkat di bawah wewenang pengatur.
 *
 * Sengaja TIDAK mencatat ke riwayat aksi: orang masuk room adalah hal paling
 * sering terjadi, dan mencatatnya akan menenggelamkan riwayat yang berguna
 * (siapa menambah lagu apa, siapa menghapus apa) di bawah baris "masuk room".
 */
export async function GET(_request: Request, { params }: Params) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) {
    return NextResponse.json({ error: "Id room tidak sah." }, { status: 400 });
  }

  return NextResponse.json(
    {
      entryRequired: await entryRequired(roomId),
      mayEnter: await mayEnterRoom(roomId),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

type Body = { pin?: string };

/** POST — menukar PIN masuk dengan cookie izin masuk. */
export async function POST(request: Request, { params }: Params) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) {
    return NextResponse.json({ error: "Id room tidak sah." }, { status: 400 });
  }

  if (!(await entryRequired(roomId))) {
    // Room terbuka: tidak ada yang perlu ditukar. Dibalas 200, bukan error —
    // klien yang kebetulan memanggil ini tetap boleh masuk.
    return NextResponse.json({ mayEnter: true, entryRequired: false });
  }

  const body = await readJson<Body>(request);

  if (!(await verifyEntryPin(roomId, body?.pin))) {
    await delay(WRONG_PIN_DELAY_MS);
    return NextResponse.json({ error: "PIN masuk salah." }, { status: 401 });
  }

  const token = await issueEntryToken(roomId);
  if (!token) {
    return NextResponse.json(
      { error: "PIN masuk room ini baru saja dihapus di server." },
      { status: 409 },
    );
  }

  const response = NextResponse.json({ mayEnter: true });
  response.cookies.set(
    entryCookieName(roomId),
    token.value,
    cookieOptions(token.maxAgeSeconds),
  );
  return response;
}
