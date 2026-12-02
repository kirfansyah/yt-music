import assert from "node:assert/strict";
import { test } from "node:test";
import {
  findActiveLineIndex,
  isInstrumentalLine,
  isSynced,
} from "../lib/lyrics";
import type { LyricLine } from "../lib/types";

/**
 * Pemilihan baris lirik aktif.
 *
 * Diuji langsung karena inilah satu-satunya hal yang menentukan apakah sorotan
 * terasa tepat — dan kesalahan satu baris tidak kelihatan sampai ada yang
 * menonton liriknya dan merasa "kok ketinggalan".
 *
 * Nilai di bawah diambil dari respons IOS_MUSIC yang sebenarnya untuk
 * "Hati-Hati di Jalan" (Tulus).
 */
const LINES: LyricLine[] = [
  { startMs: 0, endMs: 12110, text: "♪" },
  { startMs: 12110, endMs: 17190, text: "Perjalanan membawamu" },
  { startMs: 17190, endMs: 20340, text: "Bertemu denganku" },
  { startMs: 20340, endMs: 24680, text: "Ku bertemu kamu" },
  { startMs: 24680, endMs: 30040, text: "Sepertimu yang kucari" },
];

test("posisi di tengah sebuah baris memilih baris itu", () => {
  assert.equal(findActiveLineIndex(LINES, 18000), 2);
  assert.equal(LINES[2].text, "Bertemu denganku");
});

test("tepat di awal baris sudah memilih baris itu", () => {
  assert.equal(findActiveLineIndex(LINES, 17190), 2);
});

test("satu milidetik sebelum baris berikutnya masih baris sekarang", () => {
  assert.equal(findActiveLineIndex(LINES, 17189), 1);
});

test("posisi nol memilih baris pertama", () => {
  assert.equal(findActiveLineIndex(LINES, 0), 0);
});

/**
 * Baris terakhir sering punya endMs yang lebih pendek daripada lagunya. Membuat
 * sorotan hilang di akhir lagu akan terlihat seperti lirik rusak, jadi baris
 * terakhir dibiarkan tetap aktif.
 */
test("posisi setelah baris terakhir tetap menyorot baris terakhir", () => {
  assert.equal(findActiveLineIndex(LINES, 999999), LINES.length - 1);
});

test("daftar kosong tidak memilih apa pun", () => {
  assert.equal(findActiveLineIndex([], 5000), -1);
});

test("hasilnya konsisten di seluruh rentang, tidak melompat", () => {
  // Pencarian biner mudah salah di tepi rentang, jadi seluruh rentang dicek
  // dan dibandingkan dengan pencarian linear yang jelas benar.
  const linear = (pos: number) => {
    let found = -1;
    for (let i = 0; i < LINES.length; i += 1) {
      if (pos >= LINES[i].startMs) found = i;
    }
    return found;
  };

  for (let pos = 0; pos <= 31000; pos += 137) {
    assert.equal(
      findActiveLineIndex(LINES, pos),
      linear(pos),
      `posisi ${pos} ms`,
    );
  }
});

test("urutan baris tidak harus rapat, celah pun tertangani", () => {
  const gapped: LyricLine[] = [
    { startMs: 0, endMs: 1000, text: "a" },
    { startMs: 5000, endMs: 6000, text: "b" },
  ];
  // Di dalam celah: baris sebelumnya tetap yang terakhir dimulai.
  assert.equal(findActiveLineIndex(gapped, 3000), 0);
  assert.equal(findActiveLineIndex(gapped, 5500), 1);
});

/* ------------------------------------------------------------------ */

test("lirik bertimestamp dikenali bersinkron", () => {
  assert.equal(isSynced({ videoId: "x", lines: LINES, plainText: null, source: null }), true);
});

test("lirik teks utuh TIDAK dianggap bersinkron", () => {
  // Penting: memaksa sorotan pada lirik tanpa penanda waktu akan selalu terasa
  // salah, jadi UI harus bisa membedakannya.
  assert.equal(
    isSynced({ videoId: "x", lines: [], plainText: "baris\nbaris", source: null }),
    false,
  );
  assert.equal(isSynced(null), false);
});

test("penanda instrumental dikenali, bukan dibaca sebagai lirik", () => {
  assert.equal(isInstrumentalLine("♪"), true);
  assert.equal(isInstrumentalLine("♪♪♪"), true);
  assert.equal(isInstrumentalLine("  ♫ "), true);
  assert.equal(isInstrumentalLine("---"), true);
  assert.equal(isInstrumentalLine(""), true);
  assert.equal(isInstrumentalLine("Perjalanan membawamu"), false);
  assert.equal(isInstrumentalLine("Oh"), false);
});
