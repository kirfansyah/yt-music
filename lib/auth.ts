import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { checkToken, createToken, safeEqual } from "./admin-token";
import { getRoomPin } from "./admin-pin";
import { isValidRoomId } from "./room-id";

/**
 * Wewenang "pengatur" (admin) — SATU PENGATUR PER ROOM.
 *
 * Kenapa berbasis PIN, bukan nama:
 *
 * `nickname` sepenuhnya dideklarasikan klien — dikirim di body request lalu
 * hanya dibersihkan panjangnya. Memeriksa `nickname === "rafif"` tidak memberi
 * perlindungan apa pun: siapa pun bisa mengetik nama itu saat masuk, atau
 * memanggil API langsung dengan nama tersebut. Yang menentukan wewenang di sini
 * adalah PIN, dan buktinya disimpan sebagai cookie HttpOnly yang diperiksa di
 * server pada setiap endpoint istimewa.
 *
 * Kenapa SEMUA fungsi di sini menerima `roomId`:
 *
 * Wewenang pengatur berlaku untuk satu room saja. Fungsi tanpa parameter room
 * akan membuat "pengatur" menjadi status global lagi, dan satu kelalaian di
 * satu endpoint sudah cukup untuk membuat pengatur room mana pun bisa mengatur
 * room orang lain. Karena itu room-nya wajib disebut, bukan diambil dari
 * konteks.
 *
 * PIN-nya sendiri tersimpan per room di `app_settings` (lihat lib/admin-pin.ts).
 *
 * Token sesinya terverifikasi sendiri (HMAC + waktu kedaluwarsa + id room), jadi
 * tidak perlu tabel sesi: tidak ada tambahan beban database dan tidak ada yang
 * perlu dibersihkan berkala.
 */

/** Awalan nama cookie sesi pengatur. */
export const ADMIN_COOKIE_PREFIX = "mk_admin_";

/**
 * Nama cookie sesi pengatur untuk sebuah room.
 *
 * Satu cookie per room, supaya seseorang bisa menjadi pengatur di beberapa room
 * sekaligus tanpa saling menimpa.
 *
 * Melempar untuk id yang tidak sah, dan itu disengaja. Nama cookie tidak boleh
 * mengandung spasi, `;`, `,`, atau `=`; id mentah dari URL yang masuk ke sini
 * akan menghasilkan header Set-Cookie yang rusak. Gagal keras di sini jauh
 * lebih baik daripada cookie yang diam-diam tidak pernah tersimpan.
 */
export function adminCookieName(roomId: string): string {
  if (!isValidRoomId(roomId)) {
    throw new Error(`Id room tidak sah untuk nama cookie: ${roomId}`);
  }
  return `${ADMIN_COOKIE_PREFIX}${roomId}`;
}

/**
 * Apakah pembatasan sedang aktif untuk sebuah room.
 *
 * Bila room itu belum punya PIN, pembatasan MATI untuk room tersebut dan semua
 * orang di dalamnya dianggap pengatur. Ini pilihan yang sengaja diambil: kalau
 * gagal ke arah terkunci, room yang baru dibuat tidak akan bisa memutar apa pun
 * sama sekali. Gagal ke arah terbuka jauh lebih mudah disadari dan diperbaiki.
 *
 * Sejak pembuatan room meminta PIN di formnya, room baru praktis selalu punya
 * PIN; yang terbuka hanya room lama dari sebelum perubahan ini.
 */
export async function adminEnabled(roomId: string): Promise<boolean> {
  return (await getRoomPin(roomId)) !== null;
}

export async function verifyPin(
  roomId: string,
  pin: unknown,
): Promise<boolean> {
  const secret = await getRoomPin(roomId);
  if (!secret) return false;
  if (typeof pin !== "string" || pin.length === 0) return false;
  return safeEqual(pin, secret);
}

/**
 * Membuat nilai cookie sesi pengatur untuk sebuah room.
 *
 * Ditandatangani dengan PIN room itu sebagai kunci, dan id room ikut masuk ke
 * dalam pesannya — lihat lib/admin-token.ts untuk alasan lengkapnya. Begitu PIN
 * diganti, semua sesi pengatur lama room itu otomatis tidak sah lagi, tanpa
 * perlu tabel sesi. Jadi kalau PIN bocor, menggantinya sekaligus mengeluarkan
 * semua orang dari room tersebut.
 */
export async function issueToken(roomId: string): Promise<{
  value: string;
  maxAgeSeconds: number;
} | null> {
  const secret = await getRoomPin(roomId);
  if (!secret) return null;
  return createToken(secret, roomId);
}

export async function verifyToken(
  roomId: string,
  value: unknown,
): Promise<boolean> {
  const secret = await getRoomPin(roomId);
  if (!secret) return false;
  return checkToken(secret, roomId, value);
}

/** Apakah permintaan ini datang dari pengatur room tersebut. */
export async function isAdminRequest(roomId: string): Promise<boolean> {
  // Id yang tidak sah tidak pernah memberi wewenang. Diperiksa sebelum
  // adminCookieName supaya fungsi ini tidak melempar ke pemanggilnya.
  if (!isValidRoomId(roomId)) return false;

  // Room tanpa PIN = semua orang di room itu pengatur.
  if (!(await adminEnabled(roomId))) return true;

  const store = await cookies();
  return verifyToken(roomId, store.get(adminCookieName(roomId))?.value);
}

/**
 * Penjagaan untuk route handler.
 *
 * Mengembalikan respons 403 bila bukan pengatur room ini, atau `null` bila
 * boleh lanjut — sehingga handler cukup dua baris di awal:
 *
 *   const denied = await requireAdmin(roomId);
 *   if (denied) return denied;
 */
export async function requireAdmin(
  roomId: string,
): Promise<NextResponse | null> {
  if (!isValidRoomId(roomId)) {
    return NextResponse.json(
      { error: "Id room tidak sah." },
      { status: 400 },
    );
  }

  if (await isAdminRequest(roomId)) return null;

  return NextResponse.json(
    {
      error:
        "Aksi ini hanya untuk pengatur room ini. Masuk sebagai pengatur " +
        "lebih dulu.",
      forbidden: true,
    },
    { status: 403 },
  );
}

/** Atribut cookie sesi. */
export function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    // `Secure` hanya di produksi: kalau dipasang saat diakses lewat
    // http://localhost, browser menolak menyimpan cookie-nya sama sekali.
    secure: process.env.NODE_ENV === "production",
    maxAge: maxAgeSeconds,
  };
}

/* ------------------------------------------------------------------ */
/* Izin MASUK room — tingkat di bawah wewenang pengatur                 */
/* ------------------------------------------------------------------ */

/**
 * Dua tingkat yang sengaja dipisah:
 *
 *   PIN masuk    -> boleh membuka room dan ikut mendengarkan
 *   PIN pengatur -> boleh memutar, menjeda, menata, mengatur room
 *
 * Token keduanya memakai mesin yang sama tapi DITANDATANGANI dengan awalan
 * jenis yang berbeda (lihat lib/admin-token.ts). Tanpa itu, token masuk akan
 * lolos sebagai token pengatur bila kedua PIN room itu kebetulan sama — dan
 * orang memang akan memakai PIN yang sama untuk keduanya.
 *
 * BATAS YANG HARUS DINYATAKAN: gerbang ini mengunci APLIKASINYA, bukan datanya.
 * Browser membaca Supabase langsung dengan anon key, dan queue_items/playlists
 * memang diberi `select` ke anon supaya realtime bekerja. Jadi orang yang
 * memegang anon key tetap bisa membaca isi room mana pun lewat curl.
 * Menghentikan orang berpindah-pindah room: cukup. Sebagai rahasia: tidak.
 */

export const ENTRY_COOKIE_PREFIX = "mk_entry_";

export function entryCookieName(roomId: string): string {
  if (!isValidRoomId(roomId)) {
    throw new Error(`Id room tidak sah untuk nama cookie: ${roomId}`);
  }
  return `${ENTRY_COOKIE_PREFIX}${roomId}`;
}

/** Apakah room ini mengunci pintunya. */
export async function entryRequired(roomId: string): Promise<boolean> {
  return (await getRoomPin(roomId, "entry")) !== null;
}

export async function verifyEntryPin(
  roomId: string,
  pin: unknown,
): Promise<boolean> {
  const secret = await getRoomPin(roomId, "entry");
  if (!secret) return false;
  if (typeof pin !== "string" || pin.length === 0) return false;
  return safeEqual(pin, secret);
}

export async function issueEntryToken(roomId: string): Promise<{
  value: string;
  maxAgeSeconds: number;
} | null> {
  const secret = await getRoomPin(roomId, "entry");
  if (!secret) return null;
  return createToken(secret, roomId, "entry");
}

/**
 * Apakah permintaan ini boleh MEMBUKA room.
 *
 * Room tanpa PIN masuk terbuka untuk semua — itu keadaan room lama yang dibuat
 * sebelum fitur ini ada, dan membuatnya tertutup diam-diam akan mengunci orang
 * keluar dari room yang selama ini mereka pakai.
 *
 * Pengatur room SELALU boleh masuk walau belum punya cookie masuk. Tanpa itu,
 * pengatur yang baru memasang PIN masuk akan langsung terkunci keluar dari
 * room-nya sendiri.
 */
export async function mayEnterRoom(roomId: string): Promise<boolean> {
  if (!isValidRoomId(roomId)) return false;
  if (!(await entryRequired(roomId))) return true;

  const store = await cookies();
  const secret = await getRoomPin(roomId, "entry");
  if (secret && checkToken(secret, roomId, store.get(entryCookieName(roomId))?.value, "entry")) {
    return true;
  }

  return isAdminRequest(roomId);
}
