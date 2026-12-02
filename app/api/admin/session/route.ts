import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE,
  adminEnabled,
  cookieOptions,
  isAdminRequest,
  issueToken,
  verifyPin,
} from "@/lib/auth";
import { readJson, sanitizeNickname } from "@/lib/api-helpers";
import { logActivity } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Jeda pada PIN salah, supaya menebak berulang tidak nyaman dilakukan. */
const WRONG_PIN_DELAY_MS = 600;

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET — status wewenang saat ini. */
export async function GET() {
  return NextResponse.json(
    {
      isAdmin: await isAdminRequest(),
      adminEnabled: await adminEnabled(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

type Body = { pin?: string; roomId?: string; nickname?: string };

/** POST — menukar PIN dengan cookie sesi pengatur. */
export async function POST(request: Request) {
  if (!(await adminEnabled())) {
    return NextResponse.json(
      {
        error:
          "PIN pengatur belum diset, jadi pembatasan sedang tidak aktif dan " +
          "semua orang sudah punya wewenang penuh. Isi kolom value pada baris " +
          "admin_pin di tabel app_settings lewat dashboard Supabase.",
        adminEnabled: false,
      },
      { status: 400 },
    );
  }

  const body = await readJson<Body>(request);

  if (!(await verifyPin(body?.pin))) {
    await delay(WRONG_PIN_DELAY_MS);
    return NextResponse.json({ error: "PIN salah." }, { status: 401 });
  }

  const token = await issueToken();
  if (!token) {
    // Hanya mungkin terjadi kalau PIN hilang di antara pemeriksaan di atas dan
    // baris ini — mis. dihapus dari dashboard tepat saat ini berjalan.
    return NextResponse.json(
      { error: "PIN pengatur baru saja dihapus di server." },
      { status: 409 },
    );
  }

  // PIN-nya sendiri TIDAK pernah dicatat — hanya kejadian masuknya.
  if (body?.roomId) {
    logActivity(body.roomId, {
      actor: sanitizeNickname(body.nickname),
      isAdmin: true,
      action: "admin_login",
    });
  }

  const response = NextResponse.json({ isAdmin: true });
  response.cookies.set(
    ADMIN_COOKIE,
    token.value,
    cookieOptions(token.maxAgeSeconds),
  );
  return response;
}

/** DELETE — keluar dari mode pengatur. */
export async function DELETE() {
  const response = NextResponse.json({ isAdmin: false });
  // maxAge 0 menghapus cookie-nya.
  response.cookies.set(ADMIN_COOKIE, "", cookieOptions(0));
  return response;
}
