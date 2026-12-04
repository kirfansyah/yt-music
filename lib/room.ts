import { getSupabaseAdmin } from "./supabase/server";
import {
  SORT_STEP,
  computeInsertOrder,
  frontInsertOrders,
  renumbered,
} from "./sort-order";
import { mayDeleteOwnItem } from "./queue-permissions";
import { rencanaAdvance } from "./sync/advance";
import type {
  PlaylistItem,
  QueueItem,
  RepeatMode,
  RoomState,
  Track,
} from "./types";

/**
 * Operasi tulis terhadap state room. HANYA untuk server (memakai service role).
 *
 * Dua aturan yang dipegang seluruh file ini:
 *
 * 1. `updated_at` selalu ditulis dari Date.now() milik Node, bukan now()
 *    milik Postgres. Dengan begitu ia berada pada clock yang sama dengan
 *    /api/time, yang dipakai klien untuk menghitung posisi lagu.
 *
 * 2. Setiap perubahan state menaikkan `version`, dan pembaruan selalu
 *    disertai syarat `.eq("version", ...)`. Jadi pemeriksaan versi terjadi
 *    di dalam satu pernyataan UPDATE di database — bukan baca-lalu-tulis
 *    yang masih menyisakan celah balapan. Inilah yang membuat 30 PC yang
 *    serentak melaporkan "lagu habis" hanya menghasilkan satu kali maju.
 */


/** Dilempar saat `version` yang dikirim klien sudah usang. */
export class StaleVersionError extends Error {
  constructor() {
    super("Versi state sudah usang — ada klien lain yang mendahului.");
    this.name = "StaleVersionError";
  }
}

export class RoomNotFoundError extends Error {
  constructor(roomId: string) {
    super(`Room "${roomId}" tidak ditemukan.`);
    this.name = "RoomNotFoundError";
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

/* ------------------------------------------------------------------ */
/* Pembacaan                                                           */
/* ------------------------------------------------------------------ */

export async function loadState(roomId: string): Promise<RoomState> {
  const { data, error } = await getSupabaseAdmin()
    .from("room_state")
    .select("*")
    .eq("room_id", roomId)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new RoomNotFoundError(roomId);
  return data as RoomState;
}

export async function loadItem(itemId: string): Promise<QueueItem | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("queue_items")
    .select("*")
    .eq("id", itemId)
    .maybeSingle();

  if (error) throw error;
  return (data as QueueItem) ?? null;
}

/**
 * Lagu berikutnya: item yang belum pernah diputar, bukan yang sedang diputar,
 * dan tidak ditandai tidak-bisa-diputar.
 */
async function loadNextUpNext(
  roomId: string,
  excludeItemId: string | null,
): Promise<QueueItem | null> {
  let query = getSupabaseAdmin()
    .from("queue_items")
    .select("*")
    .eq("room_id", roomId)
    .is("played_at", null)
    .eq("unplayable", false)
    .order("sort_order", { ascending: true })
    .limit(1);

  if (excludeItemId) query = query.neq("id", excludeItemId);

  const { data, error } = await query;
  if (error) throw error;
  return (data?.[0] as QueueItem) ?? null;
}

/** Dilempar saat membuat room dengan id yang sudah dipakai. */
export class RoomExistsError extends Error {
  constructor(roomId: string) {
    super(`Room "${roomId}" sudah ada. Pilih id lain.`);
    this.name = "RoomExistsError";
  }
}

export type RoomRow = {
  id: string;
  name: string;
  created_by: string;
  has_pin: boolean;
  created_at: string;
};

/** Satu room, atau null bila belum ada. */
export async function loadRoom(roomId: string): Promise<RoomRow | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("rooms")
    .select("*")
    .eq("id", roomId)
    .maybeSingle();

  if (error) throw error;
  return (data as RoomRow) ?? null;
}

/**
 * Membuat room BARU. Melempar RoomExistsError bila id-nya sudah dipakai.
 *
 * Ini SATU-SATUNYA jalan room bisa terbentuk. Dulu ada `ensureRoom` yang
 * membuat room diam-diam pada setiap pemuatan halaman; fungsi itu sudah
 * dihapus, karena orang yang membuat room akan menjadi pengaturnya — jadi
 * "room ini ternyata sudah ada" HARUS menjadi penolakan, bukan didiamkan.
 * Kalau tidak, seseorang bisa mengetik id room orang lain di form pembuatan,
 * lalu memasang PIN-nya sendiri di room yang bukan miliknya.
 */
export async function createRoom(
  roomId: string,
  name: string,
  createdBy: string,
): Promise<RoomRow> {
  const admin = getSupabaseAdmin();

  let { data, error } = await admin
    .from("rooms")
    .insert({ id: roomId, name, created_by: createdBy })
    .select()
    .maybeSingle();

  // Mundur dengan mulus bila kolom created_by belum ada, alasan yang sama
  // seperti fallback PGRST204 di addToQueue: urutan deploy tidak boleh
  // mematikan fiturnya. Tanpa ini, membuat room GAGAL TOTAL sampai migration
  // dijalankan ulang — padahal nama pembuat hanyalah label di daftar room.
  if (error?.code === "PGRST204") {
    console.warn(
      "[createRoom] Kolom created_by belum ada — jalankan ulang " +
        "supabase/migrations/0001_init.sql. Room tetap dibuat tanpa nama pembuat.",
    );
    ({ data, error } = await admin
      .from("rooms")
      .insert({ id: roomId, name })
      .select()
      .maybeSingle());
  }

  if (error) {
    // 23505 = pelanggaran unique. Dipakai sebagai penanda "sudah ada", bukan
    // dengan memeriksa lebih dulu lalu menyisipkan: dua orang yang membuat room
    // ber-id sama pada detik yang sama akan sama-sama lolos pemeriksaan itu.
    if (error.code === "23505") throw new RoomExistsError(roomId);
    throw error;
  }
  if (!data) throw new RoomExistsError(roomId);

  const { error: stateError } = await admin
    .from("room_state")
    .upsert({ room_id: roomId }, { onConflict: "room_id", ignoreDuplicates: true });
  if (stateError) throw stateError;

  return data as RoomRow;
}

/** Mengganti nama tampilan sebuah room. */
export async function renameRoom(roomId: string, name: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("rooms")
    .update({ name })
    .eq("id", roomId);
  if (error) throw error;
}

/**
 * Menghapus room beserta seluruh isinya.
 *
 * Antrean, playlist, state, dan riwayat ikut terhapus lewat `on delete cascade`
 * di migration. PIN-nya TIDAK ikut: `app_settings` tidak punya foreign key ke
 * `rooms`, jadi barisnya dihapus di sini. Kalau dilewatkan, membuat ulang room
 * dengan id yang sama akan mewarisi PIN pemilik lama — dan pemilik baru tidak
 * akan pernah tahu kenapa PIN-nya tidak berlaku.
 */
export async function deleteRoom(roomId: string): Promise<void> {
  const admin = getSupabaseAdmin();

  // State dihapus lebih dulu: room_state.current_item_id menunjuk queue_items,
  // dan urutan penghapusan yang salah bisa ditolak foreign key.
  const { error: stateError } = await admin
    .from("room_state")
    .delete()
    .eq("room_id", roomId);
  if (stateError) throw stateError;

  const { error } = await admin.from("rooms").delete().eq("id", roomId);
  if (error) throw error;
}

/**
 * Memastikan room-nya ADA. Melempar RoomNotFoundError bila tidak.
 *
 * Menggantikan `ensureRoom` yang dulu MEMBUAT room bila belum ada. Fungsi itu
 * dipanggil dari GET antrean, sehingga membuka `/room/apa-saja` di browser
 * cukup untuk melahirkan room baru — room terbentuk dari salah ketik, dari
 * crawler, dari siapa pun yang menebak URL.
 *
 * `ensureRoom` dihapus seluruhnya, bukan sekadar tidak dipanggil lagi: fungsi
 * yang tertinggal akan dipakai lagi suatu hari dan lubangnya terbuka kembali.
 * Pembuatan room sekarang HANYA lewat `createRoom`, yang menolak id yang sudah
 * dipakai dan sekaligus menetapkan pengaturnya.
 */
export async function requireRoom(roomId: string): Promise<void> {
  const { data, error } = await getSupabaseAdmin()
    .from("rooms")
    .select("id")
    .eq("id", roomId)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new RoomNotFoundError(roomId);
}

/* ------------------------------------------------------------------ */
/* Inti: pembaruan state dengan pemeriksaan versi                      */
/* ------------------------------------------------------------------ */

type StatePatch = Partial<
  Pick<
    RoomState,
    "current_item_id" | "is_playing" | "position_ms" | "repeat_mode"
  >
>;

/**
 * Menulis state baru, HANYA bila `version` di database masih sama dengan
 * `fromVersion`. Syarat versi menempel pada pernyataan UPDATE itu sendiri,
 * sehingga dua permintaan bersamaan tidak mungkin dua-duanya berhasil.
 */
async function commitState(
  roomId: string,
  fromVersion: number,
  patch: StatePatch,
): Promise<RoomState> {
  const { data, error } = await getSupabaseAdmin()
    .from("room_state")
    .update({
      ...patch,
      updated_at: nowIso(),
      version: fromVersion + 1,
    })
    .eq("room_id", roomId)
    .eq("version", fromVersion)
    .select()
    .maybeSingle();

  if (error) throw error;

  // Tidak ada baris terpengaruh = versi sudah berubah sebelum kita sampai.
  if (!data) throw new StaleVersionError();

  return data as RoomState;
}

/**
 * Posisi lagu menurut state, dihitung di sisi server.
 *
 * Dipakai saat pause supaya posisi yang tersimpan adalah posisi sebenarnya
 * ketika tombol ditekan, bukan posisi lama saat state terakhir ditulis.
 */
function derivePositionMs(state: RoomState, durationMs?: number): number {
  const elapsed = state.is_playing
    ? Date.now() - new Date(state.updated_at).getTime()
    : 0;

  const position = Math.max(0, state.position_ms + elapsed);
  return durationMs && durationMs > 0
    ? Math.min(position, durationMs)
    : position;
}

/* ------------------------------------------------------------------ */
/* Antrean                                                             */
/* ------------------------------------------------------------------ */

/**
 * Menambahkan lagu ke antrean.
 *
 * Bila room sedang tidak memutar apa pun, lagu ini langsung dijadikan lagu
 * aktif dan pemutaran dimulai — supaya orang pertama yang menambah lagu tidak
 * perlu menekan play lagi.
 */
export async function addToQueue(
  roomId: string,
  track: Track,
  addedBy: string,
  addedByClientId: string | null = null,
): Promise<QueueItem> {
  const admin = getSupabaseAdmin();

  const { data: last, error: lastError } = await admin
    .from("queue_items")
    .select("sort_order")
    .eq("room_id", roomId)
    .is("played_at", null)
    .order("sort_order", { ascending: false })
    .limit(1);
  if (lastError) throw lastError;

  const sortOrder = ((last?.[0]?.sort_order as number) ?? 0) + SORT_STEP;

  const row = {
    room_id: roomId,
    video_id: track.videoId,
    title: track.title,
    artist: track.artist,
    album: track.album,
    duration_ms: track.durationMs,
    thumbnail_url: track.thumbnailUrl,
    added_by: addedBy,
    sort_order: sortOrder,
  };

  let { data: inserted, error: insertError } = await admin
    .from("queue_items")
    .insert({ ...row, added_by_client_id: addedByClientId })
    .select()
    .single();

  /*
   * Mundur dengan mulus bila kolom kepemilikan belum ada.
   *
   * Kolom `added_by_client_id` ditambahkan lewat migration. Kalau kode sudah
   * ter-deploy tetapi SQL-nya belum dijalankan, PostgREST menjawab PGRST204.
   * Tanpa penanganan ini, MENAMBAH LAGU gagal total — padahal itu satu-satunya
   * aksi yang boleh dilakukan semua orang, jadi seluruh aplikasi jadi tidak
   * berguna hanya karena urutan deploy.
   *
   * Jadi lagunya tetap masuk, hanya tanpa catatan kepemilikan: konsekuensinya
   * cuma pemiliknya belum bisa mengeluarkannya sendiri. Begitu migration
   * dijalankan, perilakunya pulih sendiri tanpa perlu apa-apa lagi.
   */
  if (insertError?.code === "PGRST204") {
    console.warn(
      "[addToQueue] Kolom added_by_client_id belum ada — jalankan ulang " +
        "supabase/migrations/0001_init.sql. Lagu tetap diantre, tetapi " +
        "penambahnya belum bisa mengeluarkannya sendiri.",
    );

    ({ data: inserted, error: insertError } = await admin
      .from("queue_items")
      .insert(row)
      .select()
      .single());
  }

  if (insertError) throw insertError;

  const item = inserted as QueueItem;

  const state = await loadState(roomId);
  if (!state.current_item_id) {
    try {
      await commitState(roomId, state.version, {
        current_item_id: item.id,
        is_playing: true,
        position_ms: 0,
      });
    } catch (error) {
      // Klien lain sudah memulai pemutaran lebih dulu. Lagu kita tetap masuk
      // antrean, jadi ini bukan kegagalan — cukup diabaikan.
      if (!(error instanceof StaleVersionError)) throw error;
    }
  }

  return item;
}

/** Versi yang mengambil datanya dari database lalu memakai aturan di atas. */
export async function canDeleteOwnItem(
  roomId: string,
  itemId: string,
  requestClientId: string | null,
): Promise<boolean> {
  if (!requestClientId) return false;

  const [item, state] = await Promise.all([
    loadItem(itemId),
    loadState(roomId),
  ]);

  if (!item || item.room_id !== roomId) return false;

  return mayDeleteOwnItem({
    itemClientId: item.added_by_client_id ?? null,
    requestClientId,
    playedAt: item.played_at,
    isCurrent: state.current_item_id === itemId,
  });
}

/**
 * Mengeluarkan satu lagu dari antrean, dan mengembalikan judulnya.
 *
 * Judulnya dibutuhkan riwayat aksi. Sebelumnya `queue_remove` dicatat TANPA
 * detail, jadi riwayatnya berbunyi "mengeluarkan lagu dari antrean" tanpa
 * menyebut lagu apa — tercatat, tapi tidak bisa dipakai menelusuri apa pun.
 */
export async function removeFromQueue(
  roomId: string,
  itemId: string,
): Promise<{ title: string } | null> {
  const state = await loadState(roomId);

  // Menghapus lagu yang sedang diputar artinya maju ke lagu berikutnya dulu,
  // supaya tidak ada foreign key yang menggantung ke baris yang dihapus.
  if (state.current_item_id === itemId) {
    await advanceRoom(roomId, null);
  }

  const { data, error } = await getSupabaseAdmin()
    .from("queue_items")
    .delete()
    .eq("room_id", roomId)
    .eq("id", itemId)
    .select("title")
    .maybeSingle();
  if (error) throw error;
  return data ? { title: data.title as string } : null;
}

/**
 * Memindahkan satu item ke antara dua tetangga.
 *
 * Karena sort_order bertipe double precision, memindahkan item hanya perlu
 * menulis SATU baris: nilai tengah di antara tetangganya. Tidak perlu menomori
 * ulang seluruh antrean, sehingga dua orang bisa menata urutan bersamaan tanpa
 * saling menimpa.
 */
export async function reorderQueue(
  roomId: string,
  itemId: string,
  prevItemId: string | null,
  nextItemId: string | null,
): Promise<void> {
  const admin = getSupabaseAdmin();

  async function readOrders(
    ids: string[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (ids.length === 0) return map;

    const { data, error } = await admin
      .from("queue_items")
      .select("id, sort_order")
      .eq("room_id", roomId)
      .in("id", ids);
    if (error) throw error;

    for (const row of data ?? []) {
      map.set(row.id as string, row.sort_order as number);
    }
    return map;
  }

  const neighbourIds = [prevItemId, nextItemId].filter(
    (id): id is string => typeof id === "string",
  );

  let orders = await readOrders(neighbourIds);

  let target = computeInsertOrder(
    prevItemId ? (orders.get(prevItemId) ?? null) : null,
    nextItemId ? (orders.get(nextItemId) ?? null) : null,
  );

  // Jarak kedua tetangga sudah terlalu rapat untuk disisipi dengan aman.
  // Nomori ulang daftar lebih dulu, lalu baca ulang dan hitung kembali.
  if (target === "renumber") {
    await renumberUpNext(roomId);
    orders = await readOrders(neighbourIds);
    target = computeInsertOrder(
      prevItemId ? (orders.get(prevItemId) ?? null) : null,
      nextItemId ? (orders.get(nextItemId) ?? null) : null,
    );
  }

  // Tidak ada tetangga yang dikenal: urutan tidak perlu diubah.
  if (target === null || target === "renumber") return;

  const { error } = await admin
    .from("queue_items")
    .update({ sort_order: target })
    .eq("room_id", roomId)
    .eq("id", itemId);
  if (error) throw error;
}

/**
 * Menomori ulang seluruh daftar "Berikutnya" menjadi 1000, 2000, 3000, ...
 *
 * Diperlukan karena menyisipkan berulang di antara dua tetangga yang sama terus
 * membelah jaraknya, dan pada akhirnya presisi double habis sehingga dua lagu
 * bisa berakhir dengan sort_order identik. Urutannya lalu menjadi tidak menentu
 * dan bisa berubah antar pemuatan halaman.
 *
 * Urutan yang terlihat pengguna TIDAK berubah — hanya nomornya yang dirapikan.
 */
async function renumberUpNext(roomId: string): Promise<void> {
  const admin = getSupabaseAdmin();

  const { data, error } = await admin
    .from("queue_items")
    .select("id")
    .eq("room_id", roomId)
    .is("played_at", null)
    .order("sort_order", { ascending: true });
  if (error) throw error;

  const rows = data ?? [];

  for (let index = 0; index < rows.length; index += 1) {
    const { error: updateError } = await admin
      .from("queue_items")
      .update({ sort_order: renumbered(index) })
      .eq("id", rows[index].id as string);
    if (updateError) throw updateError;
  }
}

/* ------------------------------------------------------------------ */
/* Putar sekarang                                                      */
/* ------------------------------------------------------------------ */

/** Nomor urut terkecil di antara lagu yang belum diputar, atau null. */
async function minUnplayedOrder(roomId: string): Promise<number | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("queue_items")
    .select("sort_order")
    .eq("room_id", roomId)
    .is("played_at", null)
    .order("sort_order", { ascending: true })
    .limit(1);
  if (error) throw error;

  const value = data?.[0]?.sort_order as number | undefined;
  return typeof value === "number" ? value : null;
}

/**
 * Menyisipkan beberapa lagu di DEPAN antrean lalu langsung memutar yang pertama.
 *
 * Inti dari "putar sekarang". Dua hal yang disengaja:
 *
 * 1. Lagu yang sudah diantre orang lain TIDAK dihapus — hanya bergeser ke
 *    belakang. Di kantor, antrean itu milik bersama; menghapusnya tanpa bisa
 *    dibatalkan terlalu merugikan.
 *
 * 2. Lagu yang sedang diputar ditandai SUDAH DIPUTAR, bukan dikembalikan ke
 *    antrean. Mengembalikannya akan membuatnya mulai dari detik 0 lagi, dan
 *    mendengar ulang lagu dari awal lebih mengganggu daripada melewatinya.
 *    Perilakunya sama dengan menekan skip.
 */
async function insertFrontAndPlay(
  roomId: string,
  tracks: Track[],
  addedBy: string,
  addedByClientId: string | null,
): Promise<RoomState> {
  if (tracks.length === 0) {
    throw new Error("Tidak ada lagu untuk diputar.");
  }

  const admin = getSupabaseAdmin();
  const state = await loadState(roomId);

  const orders = frontInsertOrders(
    await minUnplayedOrder(roomId),
    tracks.length,
  );

  const rows = tracks.map((track, index) => ({
    room_id: roomId,
    video_id: track.videoId,
    title: track.title,
    artist: track.artist,
    album: track.album,
    duration_ms: track.durationMs,
    thumbnail_url: track.thumbnailUrl,
    added_by: addedBy,
    added_by_client_id: addedByClientId,
    sort_order: orders[index],
  }));

  // Mundur dengan mulus bila kolom kepemilikan belum ada, alasan yang sama
  // seperti di addToQueue: urutan deploy tidak boleh mematikan fiturnya.
  let { data: inserted, error: insertError } = await admin
    .from("queue_items")
    .insert(rows)
    .select();

  if (insertError?.code === "PGRST204") {
    console.warn(
      "[insertFrontAndPlay] Kolom added_by_client_id belum ada — jalankan " +
        "ulang supabase/migrations/0001_init.sql.",
    );
    ({ data: inserted, error: insertError } = await admin
      .from("queue_items")
      .insert(rows.map(({ added_by_client_id: _ignored, ...rest }) => rest))
      .select());
  }

  if (insertError) throw insertError;

  const items = (inserted ?? []) as QueueItem[];
  if (items.length === 0) throw new Error("Lagu gagal dimasukkan ke antrean.");

  // Urutkan hasil insert menurut sort_order: urutan baris yang dikembalikan
  // Postgres tidak dijamin sama dengan urutan yang dikirim.
  items.sort((a, b) => a.sort_order - b.sort_order);

  const outgoingId = state.current_item_id;

  const newState = await commitState(roomId, state.version, {
    current_item_id: items[0].id,
    is_playing: true,
    position_ms: 0,
  });

  // Ditandai SETELAH state berhasil ditulis, supaya permintaan yang kalah
  // balapan tidak ikut mengubah riwayat.
  if (outgoingId) {
    const { error } = await admin
      .from("queue_items")
      .update({ played_at: nowIso() })
      .eq("id", outgoingId);
    if (error) throw error;
  }

  return newState;
}

/** Memutar satu lagu dari playlist sekarang. */
export async function playTrackNow(
  roomId: string,
  playlistItemId: string,
  addedBy: string,
  addedByClientId: string | null,
): Promise<RoomState> {
  // Metadata dibaca dari DATABASE, bukan dari payload klien: tidak ada data
  // lagu yang perlu dipercaya dari browser.
  const { data, error } = await getSupabaseAdmin()
    .from("playlist_items")
    .select("*")
    .eq("id", playlistItemId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Lagu playlist tidak ditemukan.");

  const item = data as PlaylistItem;

  return insertFrontAndPlay(
    roomId,
    [
      {
        videoId: item.video_id,
        title: item.title,
        artist: item.artist,
        album: item.album,
        durationMs: item.duration_ms,
        thumbnailUrl: item.thumbnail_url,
      },
    ],
    addedBy,
    addedByClientId,
  );
}

/** Memutar seisi playlist sekarang, dalam urutannya. */
export async function playPlaylistNow(
  roomId: string,
  playlistId: string,
  addedBy: string,
  addedByClientId: string | null,
): Promise<{ state: RoomState; added: number }> {
  const { data, error } = await getSupabaseAdmin()
    .from("playlist_items")
    .select("*")
    .eq("playlist_id", playlistId)
    .order("sort_order", { ascending: true });
  if (error) throw error;

  const items = (data ?? []) as PlaylistItem[];
  if (items.length === 0) throw new Error("Playlist ini masih kosong.");

  const state = await insertFrontAndPlay(
    roomId,
    items.map((item) => ({
      videoId: item.video_id,
      title: item.title,
      artist: item.artist,
      album: item.album,
      durationMs: item.duration_ms,
      thumbnailUrl: item.thumbnail_url,
    })),
    addedBy,
    addedByClientId,
  );

  return { state, added: items.length };
}

/* ------------------------------------------------------------------ */
/* Maju ke lagu berikutnya                                             */
/* ------------------------------------------------------------------ */

/**
 * Memajukan room ke lagu berikutnya.
 *
 * `expectedVersion` dikirim oleh klien conductor saat mendeteksi lagu habis.
 * Bila sudah usang, StaleVersionError dilempar dan pemanggil membalas 409 —
 * itu kejadian normal, bukan kesalahan: artinya ada yang sudah memajukan.
 *
 * Kirim null untuk aksi yang dipicu manusia (tombol skip), yang memang harus
 * berlaku terhadap state apa pun yang berlaku saat itu.
 */
export async function advanceRoom(
  roomId: string,
  expectedVersion: number | null,
): Promise<RoomState> {
  const state = await loadState(roomId);

  if (expectedVersion !== null && expectedVersion !== state.version) {
    throw new StaleVersionError();
  }

  const outgoingId = state.current_item_id;
  const next = await loadNextUpNext(roomId, outgoingId);

  const rencana = rencanaAdvance(state.repeat_mode, outgoingId, next?.id ?? null);

  /*
   * Ulangi satu lagu.
   *
   * Lagunya TIDAK ditandai played_at: ia tidak selesai, ia berulang. Menandai
   * played_at akan membuangnya dari "berikutnya" dan menumpuk riwayat palsu
   * setiap putaran — dan begitu modenya dimatikan, antrean sudah terlanjur
   * menganggap lagu itu sudah lewat.
   */
  if (rencana.kind === "ulangi-lagu") {
    return commitState(roomId, state.version, {
      position_ms: 0,
      is_playing: true,
    });
  }

  /*
   * Ulangi antrean: lagu terakhir habis, satu putaran baru dimulai.
   *
   * Seluruh played_at room ini dikosongkan, termasuk lagu yang barusan habis.
   * Riwayatnya memang ikut kosong — itu arti sebenarnya dari "mulai lagi dari
   * atas", bukan efek samping. Kalau outgoing tetap ditandai, ia akan jadi
   * satu-satunya baris riwayat dan langsung terlewat di putaran berikutnya.
   */
  const putaranBaru = rencana.kind === "putaran-baru";
  let masuk = next;

  if (putaranBaru) {
    const { error } = await getSupabaseAdmin()
      .from("queue_items")
      .update({ played_at: null })
      .eq("room_id", roomId);
    if (error) throw error;

    // Tanpa excludeItemId: lagu yang barusan habis boleh terpilih lagi kalau
    // ia satu-satunya isi antrean.
    //
    // Hasilnya masih bisa kosong kalau semua lagunya `unplayable`. Dibiarkan
    // berhenti bersih — tanpa itu conductor akan memanggil /advance tanpa
    // henti karena selalu ada "lagu berikutnya" yang tidak pernah bisa jalan.
    masuk = await loadNextUpNext(roomId, null);
  }

  const newState = await commitState(roomId, state.version, {
    current_item_id: masuk?.id ?? null,
    is_playing: Boolean(masuk),
    position_ms: 0,
  });

  // Tandai lagu yang baru selesai SETELAH state berhasil ditulis, supaya
  // permintaan yang kalah balapan tidak ikut mengubah riwayat.
  if (outgoingId && !putaranBaru) {
    const { error } = await getSupabaseAdmin()
      .from("queue_items")
      .update({ played_at: nowIso() })
      .eq("id", outgoingId);
    if (error) throw error;
  }

  return newState;
}

/** Mengubah mode ulangi room. Hanya pengatur yang boleh — lihat route-nya. */
export async function setRepeatMode(
  roomId: string,
  mode: RepeatMode,
): Promise<RoomState> {
  const state = await loadState(roomId);
  return commitState(roomId, state.version, { repeat_mode: mode });
}

/** Kembali ke lagu sebelumnya, atau ulang dari awal bila baru mulai. */
export async function previousTrack(roomId: string): Promise<RoomState> {
  const admin = getSupabaseAdmin();
  const state = await loadState(roomId);

  const current = state.current_item_id
    ? await loadItem(state.current_item_id)
    : null;
  const position = derivePositionMs(state, current?.duration_ms);

  // Perilaku yang sudah jadi kebiasaan di pemutar musik: kalau lagu sudah
  // jalan lebih dari 3 detik, tombol "sebelumnya" mengulang lagu ini dulu.
  const RESTART_WINDOW_MS = 3000;
  if (current && position > RESTART_WINDOW_MS) {
    return commitState(roomId, state.version, { position_ms: 0 });
  }

  const { data, error } = await admin
    .from("queue_items")
    .select("*")
    .eq("room_id", roomId)
    .not("played_at", "is", null)
    .order("played_at", { ascending: false })
    .limit(1);
  if (error) throw error;

  const previous = (data?.[0] as QueueItem) ?? null;
  if (!previous) {
    return commitState(roomId, state.version, { position_ms: 0 });
  }

  const newState = await commitState(roomId, state.version, {
    current_item_id: previous.id,
    is_playing: true,
    position_ms: 0,
  });

  // Jadikan lagu itu "belum diputar" lagi agar tidak muncul ganda di riwayat.
  // Lagu yang tadinya aktif played_at-nya masih null, jadi ia otomatis kembali
  // ke daftar berikutnya sesuai sort_order-nya.
  const { error: clearError } = await admin
    .from("queue_items")
    .update({ played_at: null })
    .eq("id", previous.id);
  if (clearError) throw clearError;

  return newState;
}

/* ------------------------------------------------------------------ */
/* Kontrol pemutaran                                                   */
/* ------------------------------------------------------------------ */

export async function play(roomId: string): Promise<RoomState> {
  const state = await loadState(roomId);
  if (state.is_playing) return state;
  // position_ms sudah menyimpan posisi saat dijeda, jadi cukup setel ulang
  // updated_at lewat commitState dan hitungan waktu berjalan lagi dari sana.
  return commitState(roomId, state.version, { is_playing: true });
}

export async function pause(roomId: string): Promise<RoomState> {
  const state = await loadState(roomId);
  if (!state.is_playing) return state;

  const current = state.current_item_id
    ? await loadItem(state.current_item_id)
    : null;

  return commitState(roomId, state.version, {
    is_playing: false,
    position_ms: derivePositionMs(state, current?.duration_ms),
  });
}

export async function seek(
  roomId: string,
  positionMs: number,
): Promise<RoomState> {
  const state = await loadState(roomId);

  const current = state.current_item_id
    ? await loadItem(state.current_item_id)
    : null;

  const clamped = Math.max(
    0,
    current?.duration_ms
      ? Math.min(positionMs, current.duration_ms)
      : positionMs,
  );

  return commitState(roomId, state.version, { position_ms: clamped });
}

/**
 * Menandai sebuah lagu tidak bisa diputar (mis. dibatasi embed), lalu
 * melewatinya bila itu yang sedang aktif.
 *
 * Dipicu dari onError IFrame API kode 101/150.
 */
export async function reportUnplayable(
  roomId: string,
  itemId: string,
): Promise<RoomState> {
  const { error } = await getSupabaseAdmin()
    .from("queue_items")
    .update({ unplayable: true })
    .eq("room_id", roomId)
    .eq("id", itemId);
  if (error) throw error;

  const state = await loadState(roomId);
  if (state.current_item_id !== itemId) return state;

  return advanceRoom(roomId, state.version);
}
