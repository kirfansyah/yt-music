import { NextResponse } from "next/server";
import {
  adminCookieName,
  adminEnabled,
  cookieOptions,
  isAdminRequest,
  issueToken,
  requireAdmin,
  verifyPin,
} from "@/lib/auth";
import { clearRoomPin, setRoomPin } from "@/lib/admin-pin";
import { errorResponse, readJson, sanitizeNickname } from "@/lib/api-helpers";
import { isValidRoomId } from "@/lib/room-id";
import { logActivity } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ roomId: string }> };

/** Jeda pada PIN salah, supaya menebak berulang tidak nyaman dilakukan. */
const WRONG_PIN_DELAY_MS = 600;

/** PIN terlalu pendek praktis tidak melindungi apa pun. */
const PIN_MIN = 4;
const PIN_MAX = 64;

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Sesi pengatur untuk SATU room.
 *
 * Room-nya ada di path, bukan di body, dan itu disengaja: dengan begitu tidak
 * ada cara memanggil endpoint ini tanpa menyebut room mana yang dimaksud.
 * Versi sebelumnya berada di /api/admin/session dan menerima roomId di body
 * hanya untuk pencatatan riwayat — bentuk yang cocok untuk satu PIN global,
 * dan menyesatkan begitu PIN menjadi per room.
 */

function badRoom(): NextResponse {
  return NextResponse.json({ error: "Id room tidak sah." }, { status: 400 });
}

/** GET — status wewenang di room ini. */
export async function GET(_request: Request, { params }: Params) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) return badRoom();

  return NextResponse.json(
    {
      isAdmin: await isAdminRequest(roomId),
      adminEnabled: await adminEnabled(roomId),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

type PostBody = { pin?: string; nickname?: string };

/** POST — menukar PIN dengan cookie sesi pengatur room ini. */
export async function POST(request: Request, { params }: Params) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) return badRoom();

  if (!(await adminEnabled(roomId))) {
    return NextResponse.json(
      {
        error:
          "Room ini belum punya PIN, jadi pembatasan sedang tidak aktif dan " +
          "semua orang sudah punya wewenang penuh di sini.",
        adminEnabled: false,
      },
      { status: 400 },
    );
  }

  const body = await readJson<PostBody>(request);

  if (!(await verifyPin(roomId, body?.pin))) {
    await delay(WRONG_PIN_DELAY_MS);
    return NextResponse.json({ error: "PIN salah." }, { status: 401 });
  }

  const token = await issueToken(roomId);
  if (!token) {
    // Hanya mungkin terjadi kalau PIN hilang di antara pemeriksaan di atas dan
    // baris ini — mis. dihapus dari dashboard tepat saat ini berjalan.
    return NextResponse.json(
      { error: "PIN room ini baru saja dihapus di server." },
      { status: 409 },
    );
  }

  // PIN-nya sendiri TIDAK pernah dicatat — hanya kejadian masuknya.
  logActivity(roomId, {
    actor: sanitizeNickname(body?.nickname),
    isAdmin: true,
    action: "admin_login",
  });

  const response = NextResponse.json({ isAdmin: true });
  response.cookies.set(
    adminCookieName(roomId),
    token.value,
    cookieOptions(token.maxAgeSeconds),
  );
  return response;
}

type PutBody = {
  oldPin?: string;
  newPin?: string;
  nickname?: string;
  /** "entry" mengganti PIN MASUK, bukan PIN pengatur. */
  kind?: "admin" | "entry";
};

/**
 * PUT — mengganti PIN room ini.
 *
 * PIN LAMA tetap diminta walaupun pemanggilnya sudah terbukti pengatur, dan ini
 * bukan formalitas: cookie sesi bertahan 30 hari, jadi PC yang ditinggal dalam
 * keadaan login di meja terbuka tidak boleh bisa mengganti PIN room hanya
 * dengan membuka menunya. Yang tahu PIN lama adalah pengatur sebenarnya; yang
 * hanya menemukan PC yang masih login, bukan.
 */
export async function PUT(request: Request, { params }: Params) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) return badRoom();

  const body = await readJson<PutBody>(request);
  const newPin = typeof body?.newPin === "string" ? body.newPin.trim() : "";
  const kind = body?.kind === "entry" ? "entry" : "admin";

  /*
   * Mengganti PIN MASUK hanya butuh wewenang pengatur, bukan PIN masuk lama.
   *
   * Alasannya: pengatur adalah pemilik room, dan PIN masuk memang dibagikan
   * ke banyak orang — meminta PIN yang sudah tersebar sebagai bukti identitas
   * tidak membuktikan apa pun. Yang tetap dijaga ketat adalah PIN PENGATUR,
   * yang hanya dipegang satu orang.
   */
  if (kind === "entry") {
    const denied = await requireAdmin(roomId);
    if (denied) return denied;

    if (newPin && (newPin.length < PIN_MIN || newPin.length > PIN_MAX)) {
      return NextResponse.json(
        { error: `PIN masuk harus ${PIN_MIN}–${PIN_MAX} karakter.` },
        { status: 400 },
      );
    }

    try {
      // newPin kosong = mencabut PIN masuk, room kembali terbuka.
      if (newPin) await setRoomPin(roomId, newPin, "entry");
      else await clearRoomPin(roomId, "entry");

      logActivity(roomId, {
        actor: sanitizeNickname(body?.nickname),
        isAdmin: true,
        action: "admin_pin_change",
        detail: newPin ? "PIN masuk dipasang" : "PIN masuk dicabut",
      });

      return NextResponse.json({ ok: true, entryRequired: Boolean(newPin) });
    } catch (error) {
      return errorResponse(error, "room:admin:PUT:entry");
    }
  }

  if (newPin.length < PIN_MIN || newPin.length > PIN_MAX) {
    return NextResponse.json(
      { error: `PIN baru harus ${PIN_MIN}–${PIN_MAX} karakter.` },
      { status: 400 },
    );
  }

  const restricted = await adminEnabled(roomId);

  if (restricted) {
    // Room yang sudah punya PIN: wajib tahu yang lama.
    if (!(await verifyPin(roomId, body?.oldPin))) {
      await delay(WRONG_PIN_DELAY_MS);
      return NextResponse.json({ error: "PIN lama salah." }, { status: 401 });
    }
  } else {
    /*
     * Room yang BELUM punya PIN: tidak ada PIN lama untuk diverifikasi, jadi
     * siapa pun di room itu boleh memasangnya — konsisten dengan "room tanpa
     * PIN = semua orang pengatur". Ini jalan untuk mengklaim room lama yang
     * dibuat sebelum PIN per room ada.
     *
     * requireAdmin tetap dipanggil, bukan dilewati, supaya kalau suatu saat
     * aturan "tanpa PIN = terbuka" berubah, tempat ini ikut berubah sendiri.
     */
    if (!(await isAdminRequest(roomId))) {
      return NextResponse.json(
        { error: "Aksi ini hanya untuk pengatur room ini.", forbidden: true },
        { status: 403 },
      );
    }
  }

  try {
    await setRoomPin(roomId, newPin);

    /*
     * Cookie HARUS diterbitkan ulang.
     *
     * Token ditandatangani dengan PIN sebagai kunci, jadi mengganti PIN
     * membatalkan setiap token lama — termasuk milik orang yang baru saja
     * menggantinya. Tanpa baris ini, pengatur mengeluarkan dirinya sendiri
     * tepat setelah berhasil, dan itu akan terbaca sebagai gagal.
     */
    const token = await issueToken(roomId);

    logActivity(roomId, {
      actor: sanitizeNickname(body?.nickname),
      isAdmin: true,
      action: "admin_pin_change",
    });

    const response = NextResponse.json({ ok: true, isAdmin: true });
    if (token) {
      response.cookies.set(
        adminCookieName(roomId),
        token.value,
        cookieOptions(token.maxAgeSeconds),
      );
    }
    return response;
  } catch (error) {
    return errorResponse(error, "room:admin:PUT");
  }
}

/** DELETE — keluar dari mode pengatur di room ini saja. */
export async function DELETE(request: Request, { params }: Params) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) return badRoom();

  /*
   * Dicatat SEBELUM cookienya dihapus.
   *
   * `isAdminRequest` membaca cookie yang sama, jadi mencatat sesudahnya akan
   * menghasilkan is_admin=false — baris riwayat yang berbunyi "bukan pengatur
   * keluar dari mode pengatur", yang jelas tidak masuk akal.
   */
  const wasAdmin = await isAdminRequest(roomId);
  if (wasAdmin) {
    logActivity(roomId, {
      actor: sanitizeNickname(
        new URL(request.url).searchParams.get("nickname"),
      ),
      isAdmin: true,
      action: "admin_logout",
    });
  }

  const response = NextResponse.json({ isAdmin: false });
  // maxAge 0 menghapus cookie-nya. Cookie room lain tidak disentuh, jadi orang
  // yang mengatur beberapa room tidak ikut keluar dari semuanya.
  response.cookies.set(adminCookieName(roomId), "", cookieOptions(0));
  return response;
}
