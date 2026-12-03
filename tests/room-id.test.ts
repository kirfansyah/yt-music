import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ROOM_ID_MAX,
  isValidRoomId,
  normalizeRoomId,
  slugifyRoomName,
} from "../lib/room-id";

/**
 * Pengujian bentuk id room.
 *
 * Ini bukan sekadar kerapian masukan. Nama cookie sesi pengatur diturunkan dari
 * id room (`mk_admin_<roomId>`), jadi id yang lolos padahal mengandung spasi,
 * titik koma, atau sama dengan akan menghasilkan header Set-Cookie yang rusak —
 * dan cookie yang rusak berarti wewenang yang tidak bisa diandalkan.
 */

/* ------------------------------------------------------------------ */
/* isValidRoomId — yang diterima                                       */
/* ------------------------------------------------------------------ */

test("id yang wajar diterima", () => {
  for (const id of ["kantor", "divisi-it", "room2", "a1b", "lantai-3-barat"]) {
    assert.ok(isValidRoomId(id), `${id} seharusnya diterima`);
  }
});

test("panjang tepat di batas diterima", () => {
  assert.ok(isValidRoomId("abc"), "3 karakter adalah batas bawah");
  assert.ok(isValidRoomId("a".repeat(ROOM_ID_MAX)), "batas atas");
});

/* ------------------------------------------------------------------ */
/* isValidRoomId — yang HARUS ditolak                                  */
/* ------------------------------------------------------------------ */

/**
 * Lima di bawah ini adalah karakter yang merusak header Set-Cookie atau
 * menyelinap ke path URL. Kalau salah satunya lolos, akibatnya bukan tampilan
 * yang jelek melainkan wewenang yang bocor atau hilang.
 */
test("karakter yang merusak nama cookie ditolak", () => {
  for (const id of [
    "room satu",
    "room;x",
    "room=x",
    "room,x",
    "room\tx",
    "room\nx",
  ]) {
    assert.equal(isValidRoomId(id), false, `${JSON.stringify(id)} harus ditolak`);
  }
});

test("karakter yang menyelinap ke path ditolak", () => {
  for (const id of ["../etc", "room/sub", "..", ".", "room%2fx", "room?x=1"]) {
    assert.equal(isValidRoomId(id), false, `${id} harus ditolak`);
  }
});

test("huruf besar ditolak apa adanya", () => {
  // Kalau huruf besar diterima, `Kantor` dan `kantor` akan menjadi dua room
  // berbeda dengan dua cookie berbeda — membingungkan tanpa alasan.
  assert.equal(isValidRoomId("Kantor"), false);
  assert.equal(isValidRoomId("KANTOR"), false);
});

test("terlalu pendek, terlalu panjang, dan kosong ditolak", () => {
  assert.equal(isValidRoomId(""), false);
  assert.equal(isValidRoomId("ab"), false);
  assert.equal(isValidRoomId("a".repeat(ROOM_ID_MAX + 1)), false);
  assert.equal(isValidRoomId("a".repeat(200)), false);
});

test("tanda hubung di ujung dan beruntun ditolak", () => {
  assert.equal(isValidRoomId("-kantor"), false);
  assert.equal(isValidRoomId("kantor-"), false);
  assert.equal(isValidRoomId("---"), false);
});

test("bukan string ditolak tanpa melempar", () => {
  for (const value of [null, undefined, 42, {}, [], true]) {
    assert.equal(isValidRoomId(value), false);
  }
});

/* ------------------------------------------------------------------ */
/* normalizeRoomId                                                     */
/* ------------------------------------------------------------------ */

test("spasi di ujung dan huruf besar dirapikan", () => {
  assert.equal(normalizeRoomId("  Kantor  "), "kantor");
  assert.equal(normalizeRoomId("DIVISI-IT"), "divisi-it");
});

/**
 * Perbedaan yang disengaja dari slugify: karakter tidak sah TIDAK dibuang
 * diam-diam. `room/../etc` yang berubah menjadi `roometc` akan membuat orang
 * mengira id-nya diterima apa adanya, dan baru sadar belakangan saat room yang
 * dibuka bukan yang dimaksud.
 */
test("id yang tidak sah dikembalikan null, bukan dibersihkan diam-diam", () => {
  assert.equal(normalizeRoomId("room/../etc"), null);
  assert.equal(normalizeRoomId("room satu"), null);
  assert.equal(normalizeRoomId("  "), null);
  assert.equal(normalizeRoomId(null), null);
});

/* ------------------------------------------------------------------ */
/* slugifyRoomName — hanya untuk MENYARANKAN id dari nama              */
/* ------------------------------------------------------------------ */

test("nama manusia berubah jadi usulan id yang sah", () => {
  assert.equal(slugifyRoomName("Divisi Keuangan"), "divisi-keuangan");
  assert.equal(slugifyRoomName("Lantai 3 — Barat"), "lantai-3-barat");
  assert.equal(slugifyRoomName("  Musik   Kantor  "), "musik-kantor");
});

test("hasil slugify selalu lolos isValidRoomId atau kosong", () => {
  for (const name of [
    "Divisi Keuangan",
    "Lantai 3",
    "Ruang #1 (baru)",
    "A".repeat(80),
    "Café Música",
  ]) {
    const slug = slugifyRoomName(name);
    if (slug.length >= 3) {
      assert.ok(
        isValidRoomId(slug),
        `slug "${slug}" dari "${name}" harus sah`,
      );
    }
  }
});

test("nama yang tidak menyisakan apa pun menghasilkan string kosong", () => {
  // Form harus menampilkan pesan, bukan membuat room ber-id aneh.
  assert.equal(slugifyRoomName("!!!"), "");
  assert.equal(slugifyRoomName("   "), "");
});

test("pemotongan panjang tidak meninggalkan tanda hubung di ujung", () => {
  // Memotong tepat di posisi tanda hubung akan menghasilkan id yang ditolak
  // isValidRoomId — persis kasus yang paling mudah terlewat.
  const slug = slugifyRoomName("a".repeat(ROOM_ID_MAX - 1) + " b");
  assert.ok(!slug.endsWith("-"), `"${slug}" tidak boleh diakhiri tanda hubung`);
  assert.ok(isValidRoomId(slug));
});
