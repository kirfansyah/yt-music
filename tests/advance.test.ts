import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FIRST_FALLBACK_MS,
  MAX_FALLBACK_MS,
  advanceDelayMs,
  participantRank,
  rencanaAdvance,
} from "../lib/sync/advance";

/**
 * Giliran memajukan antrean saat lagu habis.
 *
 * Diuji langsung karena dua kesalahan di sini sama-sama tidak menampilkan
 * error apa pun:
 *
 *  - jeda terlalu seragam -> banyak PC mengirim bersamaan, antrean bisa
 *    terlihat melompati beberapa lagu sekaligus
 *  - ada klien yang tidak pernah dapat giliran -> antrean berhenti diam-diam,
 *    persis bug yang sedang diperbaiki
 */

/* ------------------------------------------------------------------ */
/* advanceDelayMs                                                      */
/* ------------------------------------------------------------------ */

test("conductor mengirim seketika", () => {
  // Perilaku lama harus tetap sama persis pada keadaan normal.
  assert.equal(advanceDelayMs(0), 0);
});

test("klien berikutnya menunggu, dan makin belakang makin lama", () => {
  const satu = advanceDelayMs(1);
  const dua = advanceDelayMs(2);
  const tiga = advanceDelayMs(3);

  assert.equal(satu, FIRST_FALLBACK_MS);
  assert.ok(dua > satu, `${dua} harus lebih lama dari ${satu}`);
  assert.ok(tiga > dua, `${tiga} harus lebih lama dari ${dua}`);
});

test("jeda tidak pernah melewati batas atas", () => {
  // 30 PC di kantor: yang paling belakang tidak boleh menunggu semenit.
  for (const rank of [20, 30, 100, 10_000]) {
    assert.ok(
      advanceDelayMs(rank) <= MAX_FALLBACK_MS,
      `rank ${rank} -> ${advanceDelayMs(rank)}`,
    );
  }
});

test("rank yang tidak masuk akal tetap menghasilkan angka yang sah", () => {
  // Nilainya berasal dari presence, yang bisa kosong atau belum menyatu.
  for (const bad of [-1, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
    const delay = advanceDelayMs(bad);
    assert.ok(
      Number.isFinite(delay) && delay >= 0,
      `rank ${bad} -> ${delay}`,
    );
  }
});

test("rank pecahan tidak menghasilkan jeda pecahan yang aneh", () => {
  const delay = advanceDelayMs(2.7);
  assert.ok(Number.isInteger(delay), `dapat ${delay}`);
});

/* ------------------------------------------------------------------ */
/* participantRank                                                     */
/* ------------------------------------------------------------------ */

const PESERTA = ["c-anna", "c-budi", "c-cici"];

test("urutannya mengikuti daftar peserta", () => {
  assert.equal(participantRank(PESERTA, "c-anna"), 0);
  assert.equal(participantRank(PESERTA, "c-budi"), 1);
  assert.equal(participantRank(PESERTA, "c-cici"), 2);
});

/**
 * Semua klien menghitung daftar peserta yang sama (usePresence mengurutkannya
 * secara deterministik), jadi tidak boleh ada dua klien yang mendapat giliran
 * sama — kalau sama, keduanya mengirim bersamaan dan gunanya jeda hilang.
 */
test("tidak ada dua peserta yang mendapat giliran sama", () => {
  const ranks = PESERTA.map((id) => participantRank(PESERTA, id));
  assert.equal(new Set(ranks).size, PESERTA.length);
});

/**
 * Asersi paling penting di bagian ini.
 *
 * Klien yang belum muncul di presence TIDAK boleh mendapat rank 0: rank 0
 * berarti "kirim seketika", dan itu hanya milik conductor. Kalau setiap klien
 * yang presence-nya belum menyatu ikut mengirim seketika, satu lagu habis bisa
 * memicu puluhan permintaan bersamaan.
 */
test("klien di luar daftar tidak pernah dianggap conductor", () => {
  assert.notEqual(participantRank(PESERTA, "c-asing"), 0);
  assert.notEqual(participantRank([], "c-asing"), 0);
  assert.notEqual(participantRank([], null), 0);
});

test("klien di luar daftar tetap mendapat giliran yang sama setiap kali", () => {
  // Kalau nilainya berubah-ubah, jeda bisa bergeser di tengah hitungan dan
  // permintaan terkirim lebih cepat dari yang dimaksud.
  const a = participantRank([], "c-asing");
  const b = participantRank([], "c-asing");
  const c = participantRank(PESERTA, "c-asing");
  assert.equal(a, b);
  assert.equal(a, c);
});

test("clientId berbeda umumnya mendapat giliran berbeda", () => {
  // Tidak dijamin unik (hash kecil), tapi harus menyebar — bukan semuanya
  // jatuh ke angka yang sama.
  const ranks = new Set(
    ["c-1", "c-2", "c-3", "c-4", "c-5", "c-6"].map((id) =>
      participantRank([], id),
    ),
  );
  assert.ok(ranks.size >= 3, `hanya ${ranks.size} giliran berbeda`);
});

test("giliran dari hash tetap di dalam batas yang wajar", () => {
  for (const id of ["a", "bb", "c-panjang-sekali-sekali", "x".repeat(200)]) {
    const rank = participantRank([], id);
    assert.ok(rank >= 1 && rank <= 8, `${id} -> ${rank}`);
    assert.ok(advanceDelayMs(rank) <= MAX_FALLBACK_MS);
  }
});

/**
 * Ke mana antrean maju saat lagu habis, menurut mode ulangi.
 *
 * Diuji sebagai fungsi murni karena dua dari tiga cabangnya hanya terjadi di
 * UJUNG antrean — keadaan yang mahal dihasilkan lewat database sungguhan, dan
 * karena itu paling mudah dibiarkan tidak teruji. Kesalahan di sini juga tidak
 * memunculkan error: antrean hanya berhenti padahal seharusnya berputar, atau
 * berputar tanpa henti padahal seharusnya berhenti.
 */
test("mode off: maju seperti biasa, dan berhenti saat antrean habis", () => {
  assert.deepEqual(rencanaAdvance("off", "lagu-1", "lagu-2"), {
    kind: "maju",
    nextId: "lagu-2",
  });
  assert.deepEqual(rencanaAdvance("off", "lagu-3", null), { kind: "berhenti" });
});

test("mode one: lagu yang sama diulang, antrean tidak disentuh", () => {
  // Ada lagu berikutnya pun TIDAK dipakai — itu inti mode ini.
  assert.deepEqual(rencanaAdvance("one", "lagu-1", "lagu-2"), {
    kind: "ulangi-lagu",
  });
  assert.deepEqual(rencanaAdvance("one", "lagu-3", null), {
    kind: "ulangi-lagu",
  });
});

test("mode one tanpa lagu aktif tidak mengunci room", () => {
  // Tanpa syarat outgoingId, room kosong akan terkunci mengulang ketiadaan:
  // /advance dibalas "ulangi" terus tanpa pernah ada yang diputar.
  assert.deepEqual(rencanaAdvance("one", null, null), { kind: "berhenti" });
  assert.deepEqual(rencanaAdvance("one", null, "lagu-2"), {
    kind: "maju",
    nextId: "lagu-2",
  });
});

test("mode all: putaran baru hanya di ujung antrean", () => {
  // Di tengah antrean ia harus berperilaku persis seperti mode off.
  assert.deepEqual(rencanaAdvance("all", "lagu-1", "lagu-2"), {
    kind: "maju",
    nextId: "lagu-2",
  });
  assert.deepEqual(rencanaAdvance("all", "lagu-3", null), {
    kind: "putaran-baru",
  });
});

test("nilai repeat_mode yang tidak dikenal diperlakukan sebagai off", () => {
  // Database yang belum dimigrasi mengirim undefined, dan nilai rusak bisa
  // masuk lewat jalur lain. Keduanya harus berhenti, BUKAN berputar tanpa
  // henti — mode gagal yang paling mahal di sini.
  for (const liar of [undefined, null, "", "ngawur", "ALL", "One"]) {
    assert.deepEqual(
      rencanaAdvance(liar, "lagu-3", null),
      { kind: "berhenti" },
      `nilai ${JSON.stringify(liar)} seharusnya berhenti`,
    );
  }
});
