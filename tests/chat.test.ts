import assert from "node:assert/strict";
import { test } from "node:test";
import { mayDeleteMessage } from "../lib/chat-permissions";
import {
  MESSAGE_MAX,
  isAllowedGifUrl,
  isMessageKind,
  sanitizeBody,
} from "../lib/stickers";

/* ------------------------------------------------------------------ */
/* Wewenang menghapus pesan                                            */
/* ------------------------------------------------------------------ */

test("pengatur boleh menghapus pesan siapa pun", () => {
  assert.equal(
    mayDeleteMessage({
      messageClientId: "c-orang-lain",
      requestClientId: "c-aku",
      isAdmin: true,
    }),
    true,
  );
});

test("pengirim boleh menarik kembali pesannya sendiri", () => {
  assert.equal(
    mayDeleteMessage({
      messageClientId: "c-aku",
      requestClientId: "c-aku",
      isAdmin: false,
    }),
    true,
  );
});

test("pesan orang lain tidak boleh dihapus non-pengatur", () => {
  assert.equal(
    mayDeleteMessage({
      messageClientId: "c-orang-lain",
      requestClientId: "c-aku",
      isAdmin: false,
    }),
    false,
  );
});

/**
 * Asersi paling penting di bagian ini.
 *
 * Tanpa penolakan null di KEDUA sisi, `null === null` bernilai true — sehingga
 * setiap orang yang clientId-nya belum terbaca bisa menghapus setiap pesan
 * lama yang juga tidak punya clientId. Kesalahan yang sama sudah pernah dijaga
 * di queue-permissions.ts.
 */
test("null di kedua sisi TIDAK saling cocok", () => {
  assert.equal(
    mayDeleteMessage({
      messageClientId: null,
      requestClientId: null,
      isAdmin: false,
    }),
    false,
  );
  assert.equal(
    mayDeleteMessage({
      messageClientId: undefined,
      requestClientId: undefined,
      isAdmin: false,
    }),
    false,
  );
  assert.equal(
    mayDeleteMessage({
      messageClientId: "",
      requestClientId: "",
      isAdmin: false,
    }),
    false,
  );
});

/* ------------------------------------------------------------------ */
/* Jenis pesan                                                         */
/* ------------------------------------------------------------------ */

test("hanya jenis di daftar tertutup yang diterima", () => {
  for (const ok of ["text", "emoji", "sticker", "gif"]) {
    assert.equal(isMessageKind(ok), true, ok);
  }
  for (const bad of ["html", "script", "", null, 1, {}, "TEXT"]) {
    assert.equal(isMessageKind(bad), false, String(bad));
  }
});

/* ------------------------------------------------------------------ */
/* Daftar-putih host GIF — pengaman, bukan kerapian                     */
/* ------------------------------------------------------------------ */

/**
 * Tanpa pemeriksaan ini, satu pesan `kind: "gif"` berisi URL apa pun akan
 * membuat SETIAP PC di room mengunduh dari alamat pilihan pengirim — jalan
 * mudah untuk melacak alamat IP kantor atau membebani jaringannya.
 */
test("host penyedia yang sah diterima", () => {
  assert.equal(isAllowedGifUrl("https://media.tenor.com/abc/x.gif"), true);
  assert.equal(isAllowedGifUrl("https://media.giphy.com/media/x/y.gif"), true);
});

test("host lain ditolak", () => {
  for (const bad of [
    "https://jahat.test/x.gif",
    "https://pelacak.example/pixel.gif",
    "https://localhost/x.gif",
    "https://127.0.0.1/x.gif",
  ]) {
    assert.equal(isAllowedGifUrl(bad), false, bad);
  }
});

/**
 * Dicocokkan pada HOST-nya, bukan dengan includes() pada seluruh URL.
 * Pemeriksaan semacam itu akan meloloskan alamat di bawah ini.
 */
test("host penyedia yang hanya menumpang di URL ditolak", () => {
  for (const bad of [
    "https://jahat.test/?x=media.tenor.com",
    "https://jahat.test/media.tenor.com/x.gif",
    "https://media.tenor.com.jahat.test/x.gif",
    "https://jahat.test#media.tenor.com",
  ]) {
    assert.equal(isAllowedGifUrl(bad), false, bad);
  }
});

test("http biasa ditolak, hanya https", () => {
  // Gambar tidak aman diblokir browser di halaman https, dan isinya bisa
  // diubah di jalan.
  assert.equal(isAllowedGifUrl("http://media.tenor.com/x.gif"), false);
});

test("URL rusak dan bukan string ditolak tanpa melempar", () => {
  for (const bad of ["", "bukan url", "//media.tenor.com/x", null, 42, {}]) {
    assert.equal(isAllowedGifUrl(bad), false, String(bad));
  }
});

/* ------------------------------------------------------------------ */
/* sanitizeBody                                                        */
/* ------------------------------------------------------------------ */

test("teks dipotong di batas panjangnya", () => {
  const panjang = "a".repeat(10_000);
  const hasil = sanitizeBody("text", panjang);
  assert.equal(hasil?.length, MESSAGE_MAX);
});

test("teks kosong atau hanya spasi ditolak", () => {
  assert.equal(sanitizeBody("text", "   "), null);
  assert.equal(sanitizeBody("text", ""), null);
  assert.equal(sanitizeBody("text", "\n\t"), null);
});

test("nama stiker tidak boleh keluar dari foldernya", () => {
  // Nilainya ditempel ke /stickers/<body>, jadi path traversal di sini akan
  // menunjuk berkas di luar folder itu.
  for (const bad of [
    "../../.env",
    "..%2f.env",
    "a/b.png",
    "/etc/passwd",
    "x..y",
  ]) {
    assert.equal(sanitizeBody("sticker", bad), null, bad);
  }
  assert.equal(sanitizeBody("sticker", "kopi.png"), "kopi.png");
});

test("emoji dibatasi panjangnya, bukan jumlah karakternya", () => {
  // Satu emoji bisa terdiri dari beberapa titik kode (varian warna kulit, ZWJ).
  assert.equal(sanitizeBody("emoji", "👍"), "👍");
  assert.equal(sanitizeBody("emoji", "👨‍👩‍👧‍👦"), "👨‍👩‍👧‍👦");
  assert.equal(sanitizeBody("emoji", "😀".repeat(20)), null);
});

test("gif hanya diterima bila host-nya sah", () => {
  assert.equal(
    sanitizeBody("gif", "https://media.tenor.com/a/b.gif"),
    "https://media.tenor.com/a/b.gif",
  );
  assert.equal(sanitizeBody("gif", "https://jahat.test/a.gif"), null);
});
