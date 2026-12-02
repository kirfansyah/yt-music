import { RoomApp } from "@/components/RoomApp";
import { adminEnabled, isAdminRequest } from "@/lib/auth";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ roomId: string }> };

export async function generateMetadata({ params }: Props) {
  const { roomId } = await params;
  return { title: `Musik Kantor — ${roomId}` };
}

export default async function RoomPage({ params }: Props) {
  const { roomId } = await params;

  // Room dibuat otomatis saat pemuatan pertama oleh GET /api/room/[roomId]/queue,
  // jadi URL room apa pun bisa langsung dipakai tanpa persiapan di database.
  const roomName =
    roomId === "kantor"
      ? "Musik Kantor"
      : `Room ${roomId.charAt(0).toUpperCase()}${roomId.slice(1)}`;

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
  const [isAdmin, restrictionsOn] = await Promise.all([
    isAdminRequest(),
    adminEnabled(),
  ]);

  return (
    <RoomApp
      roomId={roomId}
      roomName={roomName}
      isAdmin={isAdmin}
      adminEnabled={restrictionsOn}
    />
  );
}
