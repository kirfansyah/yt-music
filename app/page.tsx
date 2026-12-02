import { redirect } from "next/navigation";

export default function Home() {
  const room = process.env.NEXT_PUBLIC_DEFAULT_ROOM || "kantor";
  redirect(`/room/${room}`);
}
