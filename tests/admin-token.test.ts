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

test("token yang baru dibuat diterima", () => {
  const { value } = createToken(PIN, NOW);
  assert.equal(checkToken(PIN, value, NOW), true);
});

test("token ditolak oleh PIN yang berbeda", () => {
  const { value } = createToken(PIN, NOW);
  assert.equal(
    checkToken("9999", value, NOW),
    false,
    "mengganti ADMIN_PIN harus membatalkan token lama",
  );
});

test("satu karakter diubah membuat token ditolak", () => {
  const { value } = createToken(PIN, NOW);

  // Ubah karakter terakhir tanda tangan.
  const last = value.slice(-1);
  const tampered = value.slice(0, -1) + (last === "a" ? "b" : "a");

  assert.notEqual(tampered, value);
  assert.equal(checkToken(PIN, tampered, NOW), false);
});

test("memperpanjang masa berlaku sendiri ditolak", () => {
  // Percobaan yang paling wajar: pakai tanda tangan yang sah tapi tukar
  // waktu kedaluwarsanya. HMAC mencakup waktu itu, jadi harus gagal.
  const { value, expiresAt } = createToken(PIN, NOW);
  const signature = value.slice(value.lastIndexOf(".") + 1);
  const forged = `${expiresAt + SESSION_TTL_MS}.${signature}`;

  assert.equal(checkToken(PIN, forged, NOW), false);
});

test("token kedaluwarsa ditolak", () => {
  const { value } = createToken(PIN, NOW);
  assert.equal(
    checkToken(PIN, value, NOW + SESSION_TTL_MS + 1),
    false,
  );
});

test("token masih berlaku sesaat sebelum kedaluwarsa", () => {
  const { value } = createToken(PIN, NOW);
  assert.equal(checkToken(PIN, value, NOW + SESSION_TTL_MS - 1000), true);
});

test("PIN kosong tidak pernah memberi wewenang", () => {
  // Ini jalur "ADMIN_PIN belum diset". Pemeriksaan token harus tetap menolak;
  // keputusan "pembatasan mati" diambil terpisah di lib/auth.ts, bukan dengan
  // menganggap token palsu jadi sah.
  const { value } = createToken("", NOW);
  assert.equal(checkToken("", value, NOW), false);
});

test("bentuk token yang tidak masuk akal ditolak, bukan melempar", () => {
  for (const bad of ["", ".", "abc", "abc.def", "1.2.3", "...", "9999999999999"]) {
    assert.equal(checkToken(PIN, bad, NOW), false, `nilai: ${bad}`);
  }
  assert.equal(checkToken(PIN, null, NOW), false);
  assert.equal(checkToken(PIN, undefined, NOW), false);
  assert.equal(checkToken(PIN, 12345, NOW), false);
});

test("safeEqual membandingkan dengan benar, termasuk panjang berbeda", () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false);
  assert.equal(safeEqual("", ""), true);
});
