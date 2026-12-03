import { notFound } from "next/navigation";
import { RoomApp } from "@/components/RoomApp";
import { adminEnabled, isAdminRequest } from "@/lib/auth";
import { isValidRoomId } from "@/lib/room-id";
import { loadRoom } from "@/lib/room";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ roomId: string }> };

export async function generateMetadata({ params }: Props) {
  const { roomId } = await params;
  if (!isValidRoomId(roomId)) return { title: "Room tidak ditemukan" };

  const room = await loadRoom(roomId).catch(() => null);
  return { title: `Musik Kantor — ${room?.name ?? roomId}` };
}

export default async function RoomPage({ params }: Props) {
  const { roomId } = await params;

  /*
   * Id room divalidasi SEBELUM apa pun yang lain.
   *
   * Dulu string apa pun dari URL langsung dipakai, dan itu masih bisa
   * dimaklumi ketika id room hanya menjadi kunci baris database. Sekarang nama
   * cookie sesi pengatur diturunkan darinya (`mk_admin_<roomId>`), sehingga id
   * yang mengandung spasi atau titik koma akan merusak header Set-Cookie.
   *
   * 404 dipilih, bukan membersihkan id diam-diam: id yang dibersihkan akan
   * membuka room LAIN dari yang diketik, dan itu lebih membingungkan daripada
   * halaman tidak ditemukan.
   */
  if (!isValidRoomId(roomId)) notFound();

  /*
   * Nama room dibaca dari database, bukan diterka dari id-nya.
   *
   * Sebelumnya namanya dibentuk dengan mengkapitalkan id (`Room Kantor`), jadi
   * nama yang diatur pengatur lewat menu pengaturan tidak pernah terlihat.
   *
   * Room dibuat otomatis saat pemuatan pertama oleh GET /api/room/[roomId]/queue,
   * jadi barisnya bisa belum ada di sini — itu keadaan normal, bukan kesalahan.
   */
  const [room, isAdmin, restrictionsOn] = await Promise.all([
    loadRoom(roomId).catch(() => null),
    isAdminRequest(roomId),
    adminEnabled(roomId),
  ]);

  /*
   * Status wewenang dibaca DI SERVER, dari cookie HttpOnly.
   *
   * Cookie itu tidak bisa dibaca JavaScript, jadi klien tidak mungkin
   * menentukannya sendiri. Dan karena halaman ini sudah server component yang
   * `force-dynamic`, status itu didapat tanpa satu pun permintaan tambahan dari
   * browser.
   *
   * Ini hanya untuk MENAMPILKAN kontrol yang relevan. Penegakannya tetap ada di
   * setiap route handler — menyembunyikan tombol bukan kontrol akses.
   */
  return (
    <RoomApp
      roomId={roomId}
      roomName={room?.name ?? roomId}
      isAdmin={isAdmin}
      adminEnabled={restrictionsOn}
    />
  );
}
