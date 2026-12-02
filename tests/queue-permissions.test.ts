import assert from "node:assert/strict";
import { test } from "node:test";
import { mayDeleteOwnItem } from "../lib/queue-permissions";

/**
 * Aturan "boleh menghapus lagu sendiri".
 *
 * Diuji terpisah karena fungsi inilah yang dipakai DUA KALI: oleh server untuk
 * menegakkan, dan oleh klien untuk memutuskan apakah tombolnya ditampilkan.
 * Kalau salah, akibatnya bukan sekadar tampilan — seseorang bisa mengeluarkan
 * lagu orang lain.
 */

const OWNER = "client-budi";
const OTHER = "client-sari";

function base(overrides: Partial<Parameters<typeof mayDeleteOwnItem>[0]> = {}) {
  return {
    itemClientId: OWNER,
    requestClientId: OWNER,
    playedAt: null,
    isCurrent: false,
    ...overrides,
  };
}

test("pemilik boleh mengeluarkan lagunya yang belum diputar", () => {
  assert.equal(mayDeleteOwnItem(base()), true);
});

test("orang lain tidak boleh mengeluarkan lagu milik orang", () => {
  assert.equal(
    mayDeleteOwnItem(base({ requestClientId: OTHER })),
    false,
  );
});

test("lagu yang sudah diputar tidak bisa dikeluarkan pemiliknya", () => {
  assert.equal(
    mayDeleteOwnItem(base({ playedAt: "2026-12-02T08:00:00Z" })),
    false,
  );
});

test("lagu yang sedang diputar tidak bisa dikeluarkan pemiliknya", () => {
  assert.equal(mayDeleteOwnItem(base({ isCurrent: true })), false);
});

/**
 * Dua penjagaan di bawah ini mencegah kesalahan yang paling berbahaya di sini:
 * `null === null` akan bernilai true, sehingga tanpa pemeriksaan eksplisit,
 * SEMUA ORANG akan bisa menghapus setiap lagu lama yang belum punya pemilik.
 */
test("lagu lama tanpa pemilik tidak bisa dihapus siapa pun", () => {
  assert.equal(mayDeleteOwnItem(base({ itemClientId: null })), false);
});

test("peminta tanpa clientId tidak dianggap cocok dengan lagu tanpa pemilik", () => {
  assert.equal(
    mayDeleteOwnItem({
      itemClientId: null,
      requestClientId: null,
      playedAt: null,
      isCurrent: false,
    }),
    false,
    "null === null tidak boleh memberi akses",
  );
});

test("clientId kosong bukan identitas", () => {
  assert.equal(mayDeleteOwnItem(base({ requestClientId: "" })), false);
  assert.equal(mayDeleteOwnItem(base({ itemClientId: "" })), false);
});

test("beberapa syarat gagal sekaligus tetap ditolak", () => {
  assert.equal(
    mayDeleteOwnItem(
      base({ requestClientId: OTHER, playedAt: "2026-12-02T08:00:00Z" }),
    ),
    false,
  );
});
