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
  const { value } = createToken(PIN, ROOM, NOW);
  assert.equal(checkToken(PIN, ROOM, value, NOW), true);
});

test("token ditolak oleh PIN yang berbeda", () => {
  const { value } = createToken(PIN, ROOM, NOW);
  assert.equal(
    checkToken("9999", ROOM, value, NOW),
    false,
    "mengganti ADMIN_PIN harus membatalkan token lama",
  );
});

test("satu karakter diubah membuat token ditolak", () => {
  const { value } = createToken(PIN, ROOM, NOW);

  // Ubah karakter terakhir tanda tangan.
  const last = value.slice(-1);
  const tampered = value.slice(0, -1) + (last === "a" ? "b" : "a");

  assert.notEqual(tampered, value);
  assert.equal(checkToken(PIN, ROOM, tampered, NOW), false);
});

test("memperpanjang masa berlaku sendiri ditolak", () => {
  // Percobaan yang paling wajar: pakai tanda tangan yang sah tapi tukar
  // waktu kedaluwarsanya. HMAC mencakup waktu itu, jadi harus gagal.
  const { value, expiresAt } = createToken(PIN, ROOM, NOW);
  const signature = value.slice(value.lastIndexOf(".") + 1);
  const forged = `${expiresAt + SESSION_TTL_MS}.${signature}`;

  assert.equal(checkToken(PIN, ROOM, forged, NOW), false);
});

test("token kedaluwarsa ditolak", () => {
  const { value } = createToken(PIN, ROOM, NOW);
  assert.equal(
    checkToken(PIN, ROOM, value, NOW + SESSION_TTL_MS + 1),
    false,
  );
});

test("token masih berlaku sesaat sebelum kedaluwarsa", () => {
  const { value } = createToken(PIN, ROOM, NOW);
  assert.equal(checkToken(PIN, ROOM, value, NOW + SESSION_TTL_MS - 1000), true);
});

test("PIN kosong tidak pernah memberi wewenang", () => {
  // Ini jalur "ADMIN_PIN belum diset". Pemeriksaan token harus tetap menolak;
  // keputusan "pembatasan mati" diambil terpisah di lib/auth.ts, bukan dengan
  // menganggap token palsu jadi sah.
  const { value } = createToken("", ROOM, NOW);
  assert.equal(checkToken("", ROOM, value, NOW), false);
});

test("bentuk token yang tidak masuk akal ditolak, bukan melempar", () => {
  for (const bad of ["", ".", "abc", "abc.def", "1.2.3", "...", "9999999999999"]) {
    assert.equal(checkToken(PIN, ROOM, bad, NOW), false, `nilai: ${bad}`);
  }
  assert.equal(checkToken(PIN, ROOM, null, NOW), false);
  assert.equal(checkToken(PIN, ROOM, undefined, NOW), false);
  assert.equal(checkToken(PIN, ROOM, 12345, NOW), false);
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
  const { value } = createToken(PIN, "kantor", NOW);

  assert.equal(
    checkToken(PIN, "kantor", value, NOW),
    true,
    "prasyarat: token ini memang sah di room asalnya",
  );
  assert.equal(
    checkToken(PIN, "divisi-it", value, NOW),
    false,
    "PIN sama TIDAK boleh membuat token room lain diterima",
  );
});

test("token tidak bisa dipindah ke room mana pun", () => {
  const { value } = createToken(PIN, "kantor", NOW);
  for (const other of ["a1b", "divisi-it", "kantor-2", "ruang-rapat"]) {
    assert.equal(checkToken(PIN, other, value, NOW), false, `room ${other}`);
  }
});

test("dua room dengan PIN sama menghasilkan token yang BERBEDA", () => {
  // Kalau nilainya sama, tidak ada yang memisahkan keduanya sejak awal.
  const a = createToken(PIN, "kantor", NOW).value;
  const b = createToken(PIN, "divisi-it", NOW).value;
  assert.notEqual(a, b);
});

test("satu orang bisa jadi pengatur beberapa room sekaligus", () => {
  // Setiap room punya cookie sendiri, jadi masuk ke room kedua tidak boleh
  // membatalkan wewenang di room pertama.
  const a = createToken("1111", "kantor", NOW);
  const b = createToken("2222", "divisi-it", NOW);

  assert.equal(checkToken("1111", "kantor", a.value, NOW), true);
  assert.equal(checkToken("2222", "divisi-it", b.value, NOW), true);
});

test("id room kosong tidak pernah memberi wewenang", () => {
  const { value } = createToken(PIN, "", NOW);
  assert.equal(checkToken(PIN, "", value, NOW), false);
});

/**
 * Tanda tangan dibuat atas `admin|${roomId}|${expiresAt}`. Tanpa pemisah yang
 * tegas, `room|12` dan `room1|2` bisa menghasilkan pesan yang sama — celah
 * klasik pada penggabungan string untuk ditandatangani.
 */
test("batas antar bagian tidak bisa digeser", () => {
  const a = createToken(PIN, "ab", 1000).value;
  const b = createToken(PIN, "a", 1000).value;
  assert.notEqual(
    a.slice(a.lastIndexOf(".") + 1),
    b.slice(b.lastIndexOf(".") + 1),
  );
});
