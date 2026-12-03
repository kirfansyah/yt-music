import assert from "node:assert/strict";
import { test } from "node:test";
import { envPinFor, pinKey, resolvePin } from "../lib/admin-pin";

/**
 * Urutan sumber PIN pengatur.
 *
 * Diuji langsung karena fungsi inilah yang menentukan kapan pembatasan hidup
 * dan kapan mati. Salah di sini akibatnya ada dua arah dan dua-duanya buruk:
 * pembatasan terbuka padahal seharusnya terkunci, atau aplikasi terkunci
 * padahal PIN-nya belum pernah diset.
 */

test("nilai database dipakai", () => {
  assert.equal(resolvePin("4321", null), "4321");
});

test("database menang atas env", () => {
  // Env dipertahankan hanya sebagai cadangan; begitu kolomnya diisi, itulah
  // yang berlaku — kalau tidak, mengganti PIN dari dashboard tidak berefek.
  assert.equal(resolvePin("1111", "9999"), "1111");
});

test("env dipakai saat database kosong", () => {
  assert.equal(resolvePin(null, "9999"), "9999");
  assert.equal(resolvePin(undefined, "9999"), "9999");
  assert.equal(resolvePin("", "9999"), "9999");
});

test("dua-duanya kosong berarti belum diset", () => {
  // null diperlakukan pemanggil sebagai "pembatasan mati".
  assert.equal(resolvePin(null, null), null);
  assert.equal(resolvePin(undefined, undefined), null);
  assert.equal(resolvePin("", ""), null);
});

/**
 * Nilai berisi spasi saja harus dianggap belum diset.
 *
 * Kalau tidak, kolom yang tidak sengaja diisi spasi akan menghasilkan PIN yang
 * praktis tidak mungkin dimasukkan siapa pun — aplikasi terlihat terkunci total
 * tanpa sebab yang jelas.
 */
test("spasi saja dianggap belum diset, bukan PIN berisi spasi", () => {
  assert.equal(resolvePin("   ", null), null);
  assert.equal(resolvePin("\t\n ", null), null);
  assert.equal(resolvePin("   ", "9999"), "9999", "harus jatuh ke env");
  assert.equal(resolvePin(null, "   "), null);
});

test("spasi di tepi PIN dibuang", () => {
  // Nilai yang disalin-tempel ke dashboard sering terbawa spasi.
  assert.equal(resolvePin("  4321  ", null), "4321");
  assert.equal(resolvePin(null, " 9999\n"), "9999");
});

test("PIN berisi spasi di TENGAH tetap dipertahankan", () => {
  assert.equal(resolvePin("12 34", null), "12 34");
});

test("nilai bukan string diabaikan, bukan dipaksa jadi teks", () => {
  // Kolomnya bertipe text, tapi jangan sampai nilai tak terduga berubah
  // menjadi PIN seperti "null" atau "0".
  assert.equal(resolvePin(0 as unknown as string, null), null);
  assert.equal(resolvePin(null, 0 as unknown as string), null);
  assert.equal(resolvePin({} as unknown as string, null), null);
});

/* ------------------------------------------------------------------ */
/* envPinFor — cadangan env hanya untuk room bawaan                    */
/* ------------------------------------------------------------------ */

/**
 * Sejak setiap room punya pengaturnya sendiri, `ADMIN_PIN` dari env TIDAK boleh
 * menjadi cadangan untuk semua room.
 *
 * Kalau boleh, satu variabel env akan membuka setiap room yang belum punya PIN
 * sendiri — persis kebalikan dari "1 room 1 pengatur". Dan kegagalannya diam:
 * tidak ada error, hanya room orang lain yang ternyata bisa dimasuki dengan PIN
 * yang sama sekali tidak ada hubungannya.
 */

test("room bawaan mewarisi PIN dari env", () => {
  assert.equal(envPinFor("kantor", "kantor", "9999"), "9999");
});

test("room LAIN tidak mewarisi env sama sekali", () => {
  assert.equal(envPinFor("divisi-it", "kantor", "9999"), undefined);
  assert.equal(envPinFor("ruang-rapat", "kantor", "9999"), undefined);
});

test("env kosong tetap undefined, bukan string kosong", () => {
  // resolvePin memperlakukan string kosong sebagai belum diset, tapi
  // membedakan undefined di sini membuat niatnya terbaca jelas.
  assert.equal(envPinFor("kantor", "kantor", undefined), undefined);
  assert.equal(envPinFor("kantor", "kantor", null), undefined);
});

test("room bawaan yang diganti lewat konfigurasi ikut berpindah", () => {
  assert.equal(envPinFor("utama", "utama", "9999"), "9999");
  assert.equal(envPinFor("kantor", "utama", "9999"), undefined);
});

/* ------------------------------------------------------------------ */
/* pinKey                                                              */
/* ------------------------------------------------------------------ */

test("kunci PIN dipisahkan per room", () => {
  assert.equal(pinKey("kantor"), "admin_pin:kantor");
  assert.equal(pinKey("divisi-it"), "admin_pin:divisi-it");
  assert.notEqual(pinKey("a"), pinKey("b"));
});

/**
 * Kunci lama `admin_pin` (tanpa akhiran room) harus TETAP berbeda dari kunci
 * room mana pun. Migration memindahkan nilainya ke `admin_pin:kantor` dan
 * membiarkan baris lamanya; kalau keduanya bertabrakan, memindahkan PIN akan
 * menimpa sumbernya sendiri.
 */
test("kunci baru tidak pernah bertabrakan dengan kunci global lama", () => {
  for (const room of ["kantor", "a1b", "divisi-it"]) {
    assert.notEqual(pinKey(room), "admin_pin");
  }
});
