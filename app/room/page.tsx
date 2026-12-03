import { RoomDirectory } from "@/components/RoomDirectory";

export const dynamic = "force-dynamic";

export const metadata = { title: "Musik Kantor — Semua room" };

/**
 * Daftar semua room.
 *
 * Isinya dibaca di klien langsung dari Supabase (lihat useRooms), sejalan
 * dengan jalur baca lainnya: browser -> Supabase, Vercel tidak dilewati. Jadi
 * halaman ini sendiri tidak membaca apa pun.
 */
export default function RoomsPage() {
  return <RoomDirectory />;
}
