import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AD_DURATION_TOLERANCE_MS,
  HARD_SEEK_THRESHOLD_MS,
  NUDGE_THRESHOLD_MS,
  decideCorrection,
  hasOverrun,
  shouldAdvanceOnOverrun,
  isLikelyAd,
  targetPositionMs,
} from "../lib/sync/engine";
import { parseDurationToMs } from "../lib/ytmusic";

/**
 * Pengujian untuk logika sinkronisasi.
 *
 * Bagian inilah yang paling menentukan apakah aplikasi terasa benar, dan
 * paling sulit diperiksa dengan mata di browser: selisih ratusan milidetik
 * antar 30 PC tidak kelihatan sampai ada yang mengeluh. Karena seluruh
 * keputusannya berupa fungsi murni, semuanya bisa diuji tanpa browser.
 */

const T0 = 1_700_000_000_000;

function state(overrides: Partial<{
  is_playing: boolean;
  position_ms: number;
  updated_at: string;
}> = {}) {
  return {
    is_playing: true,
    position_ms: 0,
    updated_at: new Date(T0).toISOString(),
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/* targetPositionMs                                                    */
/* ------------------------------------------------------------------ */

test("posisi berjalan mengikuti waktu server saat sedang diputar", () => {
  const s = state({ position_ms: 10_000 });
  assert.equal(targetPositionMs(s, T0), 10_000);
  assert.equal(targetPositionMs(s, T0 + 5_000), 15_000);
});

test("posisi membeku saat dijeda, berapa lama pun waktu berlalu", () => {
  const s = state({ is_playing: false, position_ms: 42_000 });
  assert.equal(targetPositionMs(s, T0), 42_000);
  assert.equal(targetPositionMs(s, T0 + 600_000), 42_000);
});

test("posisi tidak melewati durasi lagu", () => {
  const s = state({ position_ms: 0 });
  assert.equal(targetPositionMs(s, T0 + 500_000, 240_000), 240_000);
});

test("posisi tidak pernah negatif meski jam klien mendahului server", () => {
  // Terjadi nyata ketika estimasi offset belum selesai dan jam PC terlalu maju.
  const s = state({ position_ms: 1_000 });
  assert.equal(targetPositionMs(s, T0 - 30_000), 0);
});

/**
 * Inti dari janji "semua PC dengar pada detik yang sama": dua klien dengan
 * jam lokal yang berbeda, setelah dikoreksi ke waktu server, HARUS menghitung
 * posisi target yang identik. Inilah yang membuat koreksi offset di
 * lib/sync/clock.ts bukan sekadar hiasan.
 */
test("dua PC dengan jam selisih 30 detik menghitung posisi yang sama", () => {
  const s = state({ position_ms: 5_000 });

  const realServerNow = T0 + 20_000;

  // PC A jamnya mundur 30s -> offset +30s. PC B maju 12s -> offset -12s.
  const pcaClock = () => realServerNow - 30_000 + 30_000;
  const pcbClock = () => realServerNow + 12_000 - 12_000;

  assert.equal(targetPositionMs(s, pcaClock()), 25_000);
  assert.equal(targetPositionMs(s, pcbClock()), 25_000);
});

/* ------------------------------------------------------------------ */
/* decideCorrection                                                    */
/* ------------------------------------------------------------------ */

test("selisih sangat kecil tidak memicu tindakan apa pun", () => {
  const result = decideCorrection({
    targetMs: 10_000,
    actualMs: 10_100,
    nudgeSupported: true,
    currentRate: 1,
  });
  assert.deepEqual(result, { kind: "none" });
});

test("selisih besar memicu seek tepat ke posisi target", () => {
  const result = decideCorrection({
    targetMs: 30_000,
    actualMs: 10_000,
    nudgeSupported: true,
    currentRate: 1,
  });
  assert.deepEqual(result, { kind: "seek", toMs: 30_000 });
});

test("klien yang tertinggal dipercepat, bukan diseek", () => {
  const result = decideCorrection({
    targetMs: 10_800,
    actualMs: 10_000, // tertinggal 800ms
    nudgeSupported: true,
    currentRate: 1,
  });
  assert.deepEqual(result, { kind: "rate", rate: 1.05 });
});

test("klien yang mendahului diperlambat", () => {
  const result = decideCorrection({
    targetMs: 10_000,
    actualMs: 10_800, // mendahului 800ms
    nudgeSupported: true,
    currentRate: 1,
  });
  assert.deepEqual(result, { kind: "rate", rate: 0.95 });
});

test("kecepatan yang sudah benar tidak disetel ulang setiap detik", () => {
  // Tanpa penjagaan ini, setPlaybackRate dipanggil terus-menerus dan sebagian
  // player menanggapinya dengan tersendat.
  const result = decideCorrection({
    targetMs: 10_800,
    actualMs: 10_000,
    nudgeSupported: true,
    currentRate: 1.05,
  });
  assert.deepEqual(result, { kind: "none" });
});

test("kecepatan dipulihkan ke 1.0 setelah kembali sinkron", () => {
  const result = decideCorrection({
    targetMs: 10_000,
    actualMs: 10_050,
    nudgeSupported: true,
    currentRate: 1.05,
  });
  assert.deepEqual(result, { kind: "rate", rate: 1 });
});

/**
 * Perilaku cadangan yang penting: bila player mengabaikan kecepatan pecahan,
 * selisih menengah DIBIARKAN. Memaksa seek di rentang ini akan menimbulkan
 * jeda audio yang terdengar setiap beberapa detik — lebih buruk daripada
 * selisih yang sebenarnya tidak terdengar.
 */
test("tanpa dukungan nudge, selisih menengah dibiarkan", () => {
  const result = decideCorrection({
    targetMs: 10_800,
    actualMs: 10_000,
    nudgeSupported: false,
    currentRate: 1,
  });
  assert.deepEqual(result, { kind: "none" });
});

test("tanpa dukungan nudge, selisih besar tetap diseek", () => {
  const result = decideCorrection({
    targetMs: 30_000,
    actualMs: 10_000,
    nudgeSupported: false,
    currentRate: 1,
  });
  assert.deepEqual(result, { kind: "seek", toMs: 30_000 });
});

test("batas ambang tepat di tepinya tidak memicu tindakan", () => {
  assert.deepEqual(
    decideCorrection({
      targetMs: NUDGE_THRESHOLD_MS,
      actualMs: 0,
      nudgeSupported: true,
      currentRate: 1,
    }),
    { kind: "none" },
    "tepat di NUDGE_THRESHOLD_MS belum dianggap melenceng",
  );

  assert.deepEqual(
    decideCorrection({
      targetMs: HARD_SEEK_THRESHOLD_MS,
      actualMs: 0,
      nudgeSupported: true,
      currentRate: 1,
    }),
    { kind: "rate", rate: 1.05 },
    "tepat di HARD_SEEK_THRESHOLD_MS masih ditangani dengan nudge",
  );
});

/* ------------------------------------------------------------------ */
/* Deteksi iklan                                                       */
/* ------------------------------------------------------------------ */

test("durasi yang cocok bukan iklan", () => {
  assert.equal(isLikelyAd(242_000, 242_000), false);
});

test("selisih durasi 1-2 detik masih dianggap lagu, bukan iklan", () => {
  // Durasi dari hasil pencarian memang sering selisih sedikit dari durasi
  // video sebenarnya; ini tidak boleh salah dikenali sebagai iklan.
  assert.equal(isLikelyAd(243_500, 242_000), false);
});

test("durasi jauh lebih pendek dikenali sebagai iklan", () => {
  assert.equal(isLikelyAd(15_000, 242_000), true);
});

test("durasi nol tidak dianggap iklan", () => {
  // getDuration() mengembalikan 0 sebelum metadata siap — bukan iklan.
  assert.equal(isLikelyAd(0, 242_000), false);
  assert.equal(isLikelyAd(242_000, 0), false);
});

test("batas toleransi iklan konsisten dengan konstantanya", () => {
  assert.equal(isLikelyAd(242_000 + AD_DURATION_TOLERANCE_MS, 242_000), false);
  assert.equal(
    isLikelyAd(242_000 + AD_DURATION_TOLERANCE_MS + 1, 242_000),
    true,
  );
});

/* ------------------------------------------------------------------ */
/* Jaring pengaman akhir lagu                                          */
/* ------------------------------------------------------------------ */

test("posisi di dalam durasi tidak dianggap habis", () => {
  assert.equal(hasOverrun(240_000, 242_000), false);
});

test("lewat durasi tapi masih dalam masa tenggang belum dianggap habis", () => {
  assert.equal(hasOverrun(244_000, 242_000), false);
});

test("lewat durasi melebihi masa tenggang dianggap habis", () => {
  assert.equal(hasOverrun(246_000, 242_000), true);
});

test("durasi tidak diketahui tidak memicu maju otomatis", () => {
  // Kalau tidak dijaga, lagu dengan duration_ms = 0 akan langsung dilewati.
  assert.equal(hasOverrun(999_999, 0), false);
});

/* ------------------------------------------------------------------ */
/* Parsing durasi dari YouTube Music                                   */
/* ------------------------------------------------------------------ */

test("durasi mm:ss diubah dengan benar", () => {
  assert.equal(parseDurationToMs("4:02"), 242_000);
  assert.equal(parseDurationToMs("0:30"), 30_000);
});

test("durasi h:mm:ss diubah dengan benar", () => {
  assert.equal(parseDurationToMs("1:02:03"), 3_723_000);
});

test("durasi tidak valid menghasilkan nol, bukan NaN", () => {
  // NaN akan menyebar ke perhitungan posisi dan membuat progress bar kosong.
  assert.equal(parseDurationToMs("333M plays"), 0);
  assert.equal(parseDurationToMs(""), 0);
  assert.equal(parseDurationToMs("4"), 0);
  assert.equal(parseDurationToMs("a:bc"), 0);
});

/* ------------------------------------------------------------------ */
/* shouldAdvanceOnOverrun — jalur yang BENAR-BENAR dipakai hook         */
/* ------------------------------------------------------------------ */

/**
 * Tes di atas memanggil `hasOverrun` langsung dengan nilai yang sudah disiapkan
 * tangan, dan semuanya lulus — padahal jaring pengamannya TIDAK PERNAH
 * BERJALAN di aplikasi.
 *
 * Penyebabnya ada di pemasangannya, bukan di fungsinya: hook menghitung
 * `targetPositionMs(state, now, durasi)`, yang MEMBATASI hasilnya ke `durasi`,
 * lalu memeriksa `targetMs > durasi + 3000` — syarat yang secara aritmetika
 * tidak mungkin benar.
 *
 * Jadi bagian ini menguji fungsi yang menghitung posisinya SENDIRI dari state
 * room, yaitu persis yang sekarang dipanggil hook. Seandainya pembatasan itu
 * kembali masuk, tes di bawah inilah yang gagal.
 */

const DURASI = 242_000;

test("lagu yang baru lewat sedikit belum memicu maju", () => {
  // Posisi 243 detik pada lagu 242 detik: masih di dalam masa tenggang 3 detik.
  const s = state({ position_ms: DURASI });
  assert.equal(shouldAdvanceOnOverrun(s, T0 + 1_000, DURASI), false);
});

test("lagu yang jauh melewati durasi memicu maju", () => {
  // Inilah kasusnya: event ENDED tidak pernah datang, posisi terus berjalan.
  const s = state({ position_ms: DURASI });
  assert.equal(
    shouldAdvanceOnOverrun(s, T0 + 10_000, DURASI),
    true,
    "10 detik melewati durasi harus memicu maju",
  );
});

/**
 * Asersi kunci: posisi yang DIBATASI tidak boleh dipakai.
 *
 * Kalau implementasinya memakai targetPositionMs dengan argumen durasi, nilai
 * yang diperiksa akan berhenti tepat di 242.000 dan tes ini gagal — persis
 * kegagalan yang dulu lolos.
 */
test("pembatasan ke durasi TIDAK boleh ikut dipakai di sini", () => {
  const s = state({ position_ms: 0 });
  // Satu jam setelah lagu mulai: jelas sudah lewat, berapa pun durasinya.
  assert.equal(shouldAdvanceOnOverrun(s, T0 + 3_600_000, DURASI), true);
});

test("lagu yang sedang dijeda tidak pernah dianggap habis", () => {
  // Posisi tidak berjalan saat dijeda, jadi lagu yang dijeda berjam-jam di
  // detik terakhir tidak boleh membuat antrean melompat sendiri.
  const s = state({ is_playing: false, position_ms: DURASI });
  assert.equal(shouldAdvanceOnOverrun(s, T0 + 3_600_000, DURASI), false);
});

test("durasi yang belum diketahui tidak memicu maju", () => {
  // duration_ms bernilai 0 untuk lagu yang metadatanya belum lengkap.
  // Memaksa maju di keadaan itu akan melewati lagu yang baru saja dimulai.
  const s = state({ position_ms: 0 });
  assert.equal(shouldAdvanceOnOverrun(s, T0 + 3_600_000, 0), false);
});

test("lagu yang baru dimulai tidak memicu maju", () => {
  const s = state({ position_ms: 0 });
  assert.equal(shouldAdvanceOnOverrun(s, T0 + 1_000, DURASI), false);
});

test("ambang masa tenggang persis di batasnya", () => {
  const s = state({ position_ms: DURASI });
  // Tepat 3000 ms lewat -> belum; satu milidetik lagi -> ya.
  assert.equal(shouldAdvanceOnOverrun(s, T0 + 3_000, DURASI), false);
  assert.equal(shouldAdvanceOnOverrun(s, T0 + 3_001, DURASI), true);
});
