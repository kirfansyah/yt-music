import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveDropNeighbours } from "../lib/queue-order";
import {
  MIN_GAP,
  SORT_STEP,
  computeInsertOrder,
  renumbered,
} from "../lib/sort-order";

/**
 * Pengujian untuk penataan urutan antrean.
 *
 * Bagian ini diuji terpisah karena aritmetika indeksnya adalah tempat paling
 * mudah salah di seluruh fitur drag-and-drop, sementara kesalahannya hanya
 * terlihat sebagai "lagu mendarat satu baris dari tempat yang saya maksud" —
 * gejala yang mudah terlewat saat mencoba dengan tangan.
 */

const IDS = ["a", "b", "c", "d"];

/**
 * Menerapkan hasil resolveDropNeighbours untuk mendapatkan urutan akhir.
 *
 * Mengecek urutan akhir, bukan hanya pasangan tetangganya, karena itulah yang
 * sebenarnya dilihat pengguna.
 */
function applyMove(
  ids: string[],
  draggedId: string,
  targetId: string,
  position: "before" | "after",
): string[] | null {
  const result = resolveDropNeighbours(ids, draggedId, targetId, position);
  if (!result) return null;

  const without = ids.filter((id) => id !== draggedId);
  const insertAt = result.nextId
    ? without.indexOf(result.nextId)
    : without.length;

  return [
    ...without.slice(0, insertAt),
    draggedId,
    ...without.slice(insertAt),
  ];
}

/* ------------------------------------------------------------------ */
/* resolveDropNeighbours — perpindahan yang berhasil                   */
/* ------------------------------------------------------------------ */

test("menggeser lagu ke bawah mendarat di tempat yang dimaksud", () => {
  assert.deepEqual(applyMove(IDS, "a", "c", "after"), ["b", "c", "a", "d"]);
});

test("menggeser lagu ke atas mendarat di tempat yang dimaksud", () => {
  assert.deepEqual(applyMove(IDS, "d", "b", "before"), ["a", "d", "b", "c"]);
});

test("menggeser ke posisi paling atas", () => {
  const result = resolveDropNeighbours(IDS, "c", "a", "before");
  assert.deepEqual(result, { prevId: null, nextId: "a" });
  assert.deepEqual(applyMove(IDS, "c", "a", "before"), ["c", "a", "b", "d"]);
});

/**
 * Kasus paling sering salah: tanpa mengeluarkan item yang ditarik dari daftar
 * lebih dulu, lagu akan mendarat KEDUA DARI AKHIR, bukan di akhir.
 */
test("menggeser ke posisi paling bawah benar-benar mendarat di akhir", () => {
  const result = resolveDropNeighbours(IDS, "a", "d", "after");
  assert.deepEqual(result, { prevId: "d", nextId: null });
  assert.deepEqual(applyMove(IDS, "a", "d", "after"), ["b", "c", "d", "a"]);
});

test("memindahkan dari tengah ke tengah", () => {
  assert.deepEqual(applyMove(["a", "b", "c", "d", "e"], "b", "d", "after"), [
    "a",
    "c",
    "d",
    "b",
    "e",
  ]);
});

/* ------------------------------------------------------------------ */
/* resolveDropNeighbours — perpindahan yang tidak mengubah apa pun     */
/* ------------------------------------------------------------------ */

test("dilepas di atas dirinya sendiri tidak menghasilkan apa pun", () => {
  assert.equal(resolveDropNeighbours(IDS, "b", "b", "before"), null);
  assert.equal(resolveDropNeighbours(IDS, "b", "b", "after"), null);
});

/**
 * Keduanya di bawah ini sudah merupakan posisi item saat itu. Mengembalikan
 * null berarti tidak ada permintaan ke server untuk gerakan yang sia-sia.
 */
test("dilepas tepat di slot asalnya tidak menghasilkan apa pun", () => {
  assert.equal(
    resolveDropNeighbours(IDS, "b", "a", "after"),
    null,
    "b sudah berada tepat setelah a",
  );
  assert.equal(
    resolveDropNeighbours(IDS, "b", "c", "before"),
    null,
    "b sudah berada tepat sebelum c",
  );
});

test("daftar berisi satu item tidak bisa ditata", () => {
  assert.equal(resolveDropNeighbours(["a"], "a", "a", "before"), null);
});

test("id yang tidak ada di daftar ditolak, bukan menghasilkan urutan ngawur", () => {
  assert.equal(resolveDropNeighbours(IDS, "zz", "b", "before"), null);
  assert.equal(resolveDropNeighbours(IDS, "a", "zz", "before"), null);
  assert.equal(resolveDropNeighbours([], "a", "b", "before"), null);
});

/* ------------------------------------------------------------------ */
/* Tombol panah memakai jalur yang sama                                */
/* ------------------------------------------------------------------ */

test("tombol naik satu langkah menukar dengan tetangga atasnya", () => {
  // Queue.tsx memanggil move(item, upNext[index - 1].id, "before").
  assert.deepEqual(applyMove(IDS, "b", "a", "before"), ["b", "a", "c", "d"]);
});

test("tombol turun satu langkah menukar dengan tetangga bawahnya", () => {
  // Queue.tsx memanggil move(item, upNext[index + 1].id, "after").
  assert.deepEqual(applyMove(IDS, "a", "b", "after"), ["b", "a", "c", "d"]);
});

/* ------------------------------------------------------------------ */
/* computeInsertOrder                                                  */
/* ------------------------------------------------------------------ */

test("di antara dua tetangga mengambil nilai tengahnya", () => {
  assert.equal(computeInsertOrder(1000, 2000), 1500);
});

test("hanya ada tetangga atas berarti ditaruh sesudahnya", () => {
  assert.equal(computeInsertOrder(3000, null), 3000 + SORT_STEP);
});

test("hanya ada tetangga bawah berarti ditaruh sebelumnya", () => {
  assert.equal(computeInsertOrder(null, 1000), 1000 - SORT_STEP);
});

test("tanpa tetangga sama sekali berarti tidak perlu diubah", () => {
  assert.equal(computeInsertOrder(null, null), null);
});

/**
 * Menyisipkan berulang di antara dua tetangga yang SAMA terus membelah
 * jaraknya. Kalau tidak dijaga, presisi double akhirnya habis dan dua lagu bisa
 * berakhir dengan sort_order identik — urutannya lalu berubah-ubah antar
 * pemuatan halaman tanpa sebab yang jelas.
 */
test("jarak yang terlalu rapat meminta penomoran ulang", () => {
  assert.equal(computeInsertOrder(1000, 1000 + MIN_GAP / 2), "renumber");
  assert.equal(computeInsertOrder(1000, 1000), "renumber");
});

test("jarak yang masih cukup tidak meminta penomoran ulang", () => {
  assert.equal(typeof computeInsertOrder(1000, 1000 + MIN_GAP * 10), "number");
});

test("penyisipan berulang akhirnya meminta penomoran ulang, tidak hancur sendiri", () => {
  let low = 1000;
  const high = 2000;
  let asked = false;

  for (let i = 0; i < 200; i += 1) {
    const result = computeInsertOrder(low, high);
    if (result === "renumber") {
      asked = true;
      break;
    }
    assert.equal(typeof result, "number");
    low = result as number;
  }

  assert.ok(
    asked,
    "seharusnya meminta penomoran ulang sebelum presisi habis",
  );
});

test("penomoran ulang menghasilkan jarak yang lega dan berurutan", () => {
  assert.equal(renumbered(0), 1000);
  assert.equal(renumbered(1), 2000);
  assert.ok(renumbered(1) > renumbered(0));
});
