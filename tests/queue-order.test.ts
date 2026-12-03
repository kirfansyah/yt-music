import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveDropNeighbours } from "../lib/queue-order";
import {
  MIN_GAP,
  SORT_STEP,
  computeInsertOrder,
  frontInsertOrders,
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

/* ------------------------------------------------------------------ */
/* frontInsertOrders — untuk "putar sekarang"                          */
/* ------------------------------------------------------------------ */

test("antrean kosong: menyisipkan di depan dimulai dari nilai positif", () => {
  const orders = frontInsertOrders(null, 1);
  assert.equal(orders.length, 1);
  assert.ok(orders[0] > 0, `harus positif, dapat ${orders[0]}`);
});

test("satu lagu disisipkan tepat di bawah nilai terkecil", () => {
  assert.deepEqual(frontInsertOrders(1000, 1), [1000 - SORT_STEP]);
});

test("beberapa lagu: hasilnya MENAIK, jadi urutan playlist terjaga", () => {
  // Kalau urutannya terbalik, seisi playlist akan terputar dari belakang.
  const orders = frontInsertOrders(1000, 3);
  assert.equal(orders.length, 3);
  assert.deepEqual([...orders].sort((a, b) => a - b), orders);
});

test("semua nilai berada di bawah lagu yang sudah menunggu", () => {
  const minOrder = 1000;
  for (const value of frontInsertOrders(minOrder, 5)) {
    assert.ok(value < minOrder, `${value} harus < ${minOrder}`);
  }
});

test("jaraknya tepat satu SORT_STEP antar lagu", () => {
  const orders = frontInsertOrders(5000, 4);
  for (let i = 1; i < orders.length; i += 1) {
    assert.equal(orders[i] - orders[i - 1], SORT_STEP);
  }
});

test("nilai terkecil negatif tetap ditangani", () => {
  // Berkali-kali putar-sekarang membuat nomor urut menuju negatif. Itu wajar
  // untuk double precision, dan urutannya harus tetap benar.
  const orders = frontInsertOrders(-2000, 2);
  assert.deepEqual([...orders].sort((a, b) => a - b), orders);
  for (const v of orders) assert.ok(v < -2000);
});

test("count nol atau negatif tidak menghasilkan apa pun", () => {
  assert.deepEqual(frontInsertOrders(1000, 0), []);
  assert.deepEqual(frontInsertOrders(1000, -3), []);
});

test("urutan playlist utuh setelah disisipkan ke daftar yang sudah ada", () => {
  // Simulasi: antrean punya satu lagu milik orang lain di 1000.
  // Playlist 3 lagu diputar sekarang; hasil akhir harus playlist dulu, baru
  // lagu orang itu — dan lagu orang itu TIDAK hilang.
  const existing = [{ id: "milik-arip", order: 1000 }];
  const playlist = ["lagu-1", "lagu-2", "lagu-3"];
  const orders = frontInsertOrders(1000, playlist.length);

  const merged = [
    ...playlist.map((id, i) => ({ id, order: orders[i] })),
    ...existing,
  ].sort((a, b) => a.order - b.order);

  assert.deepEqual(
    merged.map((m) => m.id),
    ["lagu-1", "lagu-2", "lagu-3", "milik-arip"],
  );
});
