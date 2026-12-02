import { RoomApp } from "@/components/RoomApp";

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

  return <RoomApp roomId={roomId} roomName={roomName} />;
}
