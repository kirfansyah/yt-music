import { getSupabaseAdmin } from "./supabase/server";

/**
 * Pencatatan riwayat aksi.
 *
 * Tentang dua field pelaku, dan bedanya penting:
 *
 *   actor    -> nama yang DIDEKLARASIKAN KLIEN, sama seperti queue_items.added_by.
 *               Tidak diverifikasi: siapa pun bisa mengirim nama orang lain.
 *   isAdmin  -> DIVERIFIKASI SERVER dari cookie ber-HMAC, jadi bisa dipercaya.
 *
 * Karena itu UI boleh mempercayai lencana "pengatur", tapi tidak boleh
 * memperlakukan namanya sebagai bukti. Ini cukup untuk jukebox kantor, bukan
 * jejak audit yang tahan sengketa.
 *
 * PIN tidak pernah dicatat di sini dalam bentuk apa pun.
 */

export type ActivityAction =
  | "play"
  | "pause"
  | "skip"
  | "prev"
  | "seek"
  | "repeat"
  | "queue_add"
  | "queue_remove"
  | "queue_reorder"
  | "playlist_create"
  | "playlist_delete"
  | "playlist_add_track"
  | "playlist_remove_track"
  | "playlist_enqueue"
  | "play_now"
  | "playlist_play_now"
  | "admin_login"
  | "admin_pin_change"
  | "admin_logout"
  | "playlist_rename"
  | "queue_unplayable"
  | "rename"
  | "room_create"
  | "room_rename"
  | "room_delete";

type Entry = {
  actor: string;
  isAdmin: boolean;
  action: ActivityAction;
  /** Keterangan singkat, mis. judul lagu. Dipotong agar baris tetap ringkas. */
  detail?: string | null;
};

const DETAIL_MAX = 160;

/**
 * Mencatat satu aksi. SELALU best-effort.
 *
 * Tidak pernah melempar dan tidak pernah dibuat `await` oleh pemanggil yang
 * mengubah state. Alasannya konkret: kalau pencatatan gagal — tabelnya belum
 * dibuat karena migration belum dijalankan, jaringan ke Supabase tersendat,
 * apa pun — menjeda lagu HARUS tetap berhasil. Riwayat adalah catatan
 * tambahan, bukan bagian dari aksinya.
 *
 * Ini pelajaran yang sama dengan fallback PGRST204 di addToQueue: urutan deploy
 * tidak boleh mematikan fitur yang dipakai orang.
 */
export function logActivity(roomId: string, entry: Entry): void {
  void (async () => {
    try {
      const { error } = await getSupabaseAdmin().from("activity_log").insert({
        room_id: roomId,
        actor: entry.actor.slice(0, 32) || "anon",
        is_admin: entry.isAdmin,
        action: entry.action,
        detail: entry.detail ? entry.detail.slice(0, DETAIL_MAX) : null,
      });

      if (error) {
        // 42P01 = tabel belum ada, PGRST205 = belum ada di schema cache.
        // Keduanya berarti migration belum dijalankan; beri pesan yang
        // menunjuk langsung ke penyebabnya, bukan error mentah.
        if (error.code === "42P01" || error.code === "PGRST205") {
          console.warn(
            "[activity] Tabel activity_log belum ada — jalankan ulang " +
              "supabase/migrations/0001_init.sql. Aksinya sendiri tetap berhasil.",
          );
        } else {
          console.warn("[activity] gagal mencatat:", error.message);
        }
      }
    } catch (error) {
      console.warn("[activity] gagal mencatat:", error);
    }
  })();
}
