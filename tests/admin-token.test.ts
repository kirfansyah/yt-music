import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SESSION_TTL_MS,
  checkToken,
  createToken,
  safeEqual,
} from "../lib/admin-token";

/**
 * Token sesi pengatur.
 *
 * Inilah satu-satunya hal yang memisahkan pengatur dari orang lain, jadi
 * perilakunya diuji langsung — bukan disimpulkan dari tombol yang hilang di
 * tampilan.
 */

const PIN = "1234";
const NOW = 1_800_000_000_000;
const ROOM = "kantor";

test("token yang baru dibuat diterima", () => {
  const { value } = createToken(PIN, ROOM, "admin", NOW);
  assert.equal(checkToken(PIN, ROOM, value, "admin", NOW), true);
});

test("token ditolak oleh PIN yang berbeda", () => {
  const { value } = createToken(PIN, ROOM, "admin", NOW);
  assert.equal(
    checkToken("9999", ROOM, value, "admin", NOW),
    false,
    "mengganti ADMIN_PIN harus membatalkan token lama",
  );
});

test("satu karakter diubah membuat token ditolak", () => {
  const { value } = createToken(PIN, ROOM, "admin", NOW);

  // Ubah karakter terakhir tanda tangan.
  const last = value.slice(-1);
  const tampered = value.slice(0, -1) + (last === "a" ? "b" : "a");

  assert.notEqual(tampered, value);
  assert.equal(checkToken(PIN, ROOM, tampered, "admin", NOW), false);
});

test("memperpanjang masa berlaku sendiri ditolak", () => {
  // Percobaan yang paling wajar: pakai tanda tangan yang sah tapi tukar
  // waktu kedaluwarsanya. HMAC mencakup waktu itu, jadi harus gagal.
  const { value, expiresAt } = createToken(PIN, ROOM, "admin", NOW);
  const signature = value.slice(value.lastIndexOf(".") + 1);
  const forged = `${expiresAt + SESSION_TTL_MS}.${signature}`;

  assert.equal(checkToken(PIN, ROOM, forged, "admin", NOW), false);
});

test("token kedaluwarsa ditolak", () => {
  const { value } = createToken(PIN, ROOM, "admin", NOW);
  assert.equal(
    checkToken(PIN, ROOM, value, "admin", NOW + SESSION_TTL_MS + 1),
    false,
  );
});

test("token masih berlaku sesaat sebelum kedaluwarsa", () => {
  const { value } = createToken(PIN, ROOM, "admin", NOW);
  assert.equal(checkToken(PIN, ROOM, value, "admin", NOW + SESSION_TTL_MS - 1000), true);
});

test("PIN kosong tidak pernah memberi wewenang", () => {
  // Ini jalur "ADMIN_PIN belum diset". Pemeriksaan token harus tetap menolak;
  // keputusan "pembatasan mati" diambil terpisah di lib/auth.ts, bukan dengan
  // menganggap token palsu jadi sah.
  const { value } = createToken("", ROOM, "admin", NOW);
  assert.equal(checkToken("", ROOM, value, "admin", NOW), false);
});

test("bentuk token yang tidak masuk akal ditolak, bukan melempar", () => {
  for (const bad of ["", ".", "abc", "abc.def", "1.2.3", "...", "9999999999999"]) {
    assert.equal(checkToken(PIN, ROOM, bad, "admin", NOW), false, `nilai: ${bad}`);
  }
  assert.equal(checkToken(PIN, ROOM, null, "admin", NOW), false);
  assert.equal(checkToken(PIN, ROOM, undefined, "admin", NOW), false);
  assert.equal(checkToken(PIN, ROOM, 12345, "admin", NOW), false);
});

test("safeEqual membandingkan dengan benar, termasuk panjang berbeda", () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false);
  assert.equal(safeEqual("", ""), true);
});

/* ------------------------------------------------------------------ */
/* Pengikatan ke room — inti dari "1 room 1 pengatur"                   */
/* ------------------------------------------------------------------ */

/**
 * Asersi paling penting di berkas ini.
 *
 * Kuncinya adalah PIN room itu sendiri. Tanpa id room di dalam pesan yang
 * ditandatangani, dua room yang kebetulan memakai PIN yang SAMA menghasilkan
 * tanda tangan identik — sehingga pengatur room A otomatis menjadi pengatur
 * room B. Dan orang memang akan memakai `1234` di mana-mana.
 *
 * Kegagalannya diam total: tidak ada error, tidak ada yang terlihat berbeda di
 * tampilan, hanya room orang lain yang ternyata bisa diatur. Karena itu ini
 * diuji dengan PIN yang SENGAJA dibuat sama.
 */
test("token room A DITOLAK di room B walau PIN-nya persis sama", () => {
  const { value } = createToken(PIN, "kantor", "admin", NOW);

  assert.equal(
    checkToken(PIN, "kantor", value, "admin", NOW),
    true,
    "prasyarat: token ini memang sah di room asalnya",
  );
  assert.equal(
    checkToken(PIN, "divisi-it", value, "admin", NOW),
    false,
    "PIN sama TIDAK boleh membuat token room lain diterima",
  );
});

test("token tidak bisa dipindah ke room mana pun", () => {
  const { value } = createToken(PIN, "kantor", "admin", NOW);
  for (const other of ["a1b", "divisi-it", "kantor-2", "ruang-rapat"]) {
    assert.equal(checkToken(PIN, other, value, "admin", NOW), false, `room ${other}`);
  }
});

test("dua room dengan PIN sama menghasilkan token yang BERBEDA", () => {
  // Kalau nilainya sama, tidak ada yang memisahkan keduanya sejak awal.
  const a = createToken(PIN, "kantor", "admin", NOW).value;
  const b = createToken(PIN, "divisi-it", "admin", NOW).value;
  assert.notEqual(a, b);
});

test("satu orang bisa jadi pengatur beberapa room sekaligus", () => {
  // Setiap room punya cookie sendiri, jadi masuk ke room kedua tidak boleh
  // membatalkan wewenang di room pertama.
  const a = createToken("1111", "kantor", "admin", NOW);
  const b = createToken("2222", "divisi-it", "admin", NOW);

  assert.equal(checkToken("1111", "kantor", a.value, "admin", NOW), true);
  assert.equal(checkToken("2222", "divisi-it", b.value, "admin", NOW), true);
});

test("id room kosong tidak pernah memberi wewenang", () => {
  const { value } = createToken(PIN, "", "admin", NOW);
  assert.equal(checkToken(PIN, "", value, "admin", NOW), false);
});

/**
 * Tanda tangan dibuat atas `admin|${roomId}|${expiresAt}`. Tanpa pemisah yang
 * tegas, `room|12` dan `room1|2` bisa menghasilkan pesan yang sama — celah
 * klasik pada penggabungan string untuk ditandatangani.
 */
test("batas antar bagian tidak bisa digeser", () => {
  const a = createToken(PIN, "ab", "admin", 1000).value;
  const b = createToken(PIN, "a", "admin", 1000).value;
  assert.notEqual(
    a.slice(a.lastIndexOf(".") + 1),
    b.slice(b.lastIndexOf(".") + 1),
  );
});

/* ------------------------------------------------------------------ */
/* Pemisahan jenis: izin MASUK vs wewenang MENGATUR                     */
/* ------------------------------------------------------------------ */

/**
 * Room punya dua tingkat: PIN masuk (boleh ikut mendengarkan) dan PIN pengatur
 * (boleh mengendalikan). Keduanya memakai mesin token yang sama, dibedakan oleh
 * awalan pesan yang ditandatangani.
 *
 * Pembedanya HARUS ada di dalam pesan, bukan hanya di nama cookie: nama cookie
 * ditentukan klien, jadi ia bisa mengirim nilai token masuk dengan nama cookie
 * pengatur. Dan orang MEMANG akan memakai PIN yang sama untuk keduanya.
 */

test("token MASUK ditolak sebagai token PENGATUR, walau PIN-nya sama persis", () => {
  const masuk = createToken(PIN, ROOM, "entry", NOW);

  assert.equal(
    checkToken(PIN, ROOM, masuk.value, "entry", NOW),
    true,
    "prasyarat: token ini memang sah sebagai izin masuk",
  );
  assert.equal(
    checkToken(PIN, ROOM, masuk.value, "admin", NOW),
    false,
    "izin masuk TIDAK boleh memberi wewenang mengatur",
  );
});

test("token PENGATUR juga tidak bisa dipakai sebagai izin masuk", () => {
  // Arah sebaliknya ikut dijaga, supaya tidak ada jenis yang longgar sebelah.
  const pengatur = createToken(PIN, ROOM, "admin", NOW);
  assert.equal(checkToken(PIN, ROOM, pengatur.value, "entry", NOW), false);
});

test("dua jenis menghasilkan nilai token yang BERBEDA", () => {
  const a = createToken(PIN, ROOM, "admin", NOW).value;
  const b = createToken(PIN, ROOM, "entry", NOW).value;
  assert.notEqual(a, b);
});

test("izin masuk tetap terikat room-nya sendiri", () => {
  const masuk = createToken(PIN, "kantor", "entry", NOW);
  assert.equal(checkToken(PIN, "divisi-it", masuk.value, "entry", NOW), false);
});

/**
 * Batas antar bagian pesan harus tegas. Tanpa pemisah yang jelas,
 * `entry|room` dan `entr|y-room` bisa menghasilkan pesan yang sama — celah
 * klasik pada penggabungan string untuk ditandatangani.
 */
test("batas antara jenis dan id room tidak bisa digeser", () => {
  const a = createToken(PIN, "y-kantor", "entry", 1000).value;
  const b = createToken(PIN, "kantor", "entry", 1000).value;
  assert.notEqual(
    a.slice(a.lastIndexOf(".") + 1),
    b.slice(b.lastIndexOf(".") + 1),
  );
});
