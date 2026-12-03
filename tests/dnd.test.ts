import assert from "node:assert/strict";
import { test } from "node:test";
import { TRACK_MIME, decodeTrack, encodeTrack } from "../lib/dnd";
import type { Track } from "../lib/types";

/**
 * Muatan seret-lepas.
 *
 * Diuji langsung karena isinya datang dari LUAR kendali aplikasi: seretan bisa
 * berasal dari halaman atau aplikasi lain yang kebetulan dibuka pengguna.
 * Muatan rusak yang lolos akan masuk ke antrean sebagai baris tanpa judul atau
 * tanpa videoId — baris yang tidak pernah bisa diputar, dan sebabnya tidak
 * kelihatan di mana pun.
 */

const LAGU: Track = {
  videoId: "E7kHvjvU6JY",
  title: "Hati-Hati di Jalan",
  artist: "Tulus",
  album: "Manusia",
  durationMs: 242_000,
  thumbnailUrl: "https://example.test/c.jpg",
};

test("jenis MIME-nya bukan text/plain", () => {
  // text/plain sudah dipakai Queue untuk id baris saat menata urutan. Kalau
  // sama, lagu yang dijatuhkan akan dibaca sebagai perintah memindahkan baris.
  assert.notEqual(TRACK_MIME, "text/plain");
  assert.ok(TRACK_MIME.includes("musik"));
});

test("lagu utuh bolak-balik tanpa berubah", () => {
  assert.deepEqual(decodeTrack(encodeTrack(LAGU)), LAGU);
});

test("JSON rusak ditolak, bukan melempar", () => {
  for (const bad of ["", "{", "bukan json", "[1,2,3]", "null", "123", '"teks"']) {
    assert.equal(decodeTrack(bad), null, `nilai: ${bad}`);
  }
});

test("bukan string ditolak", () => {
  for (const bad of [null, undefined, 42, {}, []]) {
    assert.equal(decodeTrack(bad), null);
  }
});

test("tanpa videoId ditolak", () => {
  // Baris tanpa videoId masuk ke antrean lalu gagal diputar tanpa sebab jelas.
  assert.equal(decodeTrack(JSON.stringify({ title: "X" })), null);
  assert.equal(decodeTrack(JSON.stringify({ videoId: "   ", title: "X" })), null);
});

test("tanpa judul ditolak", () => {
  assert.equal(decodeTrack(JSON.stringify({ videoId: "abc" })), null);
  assert.equal(decodeTrack(JSON.stringify({ videoId: "abc", title: "  " })), null);
});

test("field opsional yang hilang diisi nilai aman", () => {
  const t = decodeTrack(JSON.stringify({ videoId: "abc", title: "Judul" }));
  assert.deepEqual(t, {
    videoId: "abc",
    title: "Judul",
    artist: "",
    album: null,
    durationMs: 0,
    thumbnailUrl: null,
  });
});

test("durasi yang tidak masuk akal menjadi 0, bukan NaN", () => {
  for (const bad of ["abc", null, {}, Number.NaN]) {
    const t = decodeTrack(
      JSON.stringify({ videoId: "a", title: "b", durationMs: bad }),
    );
    assert.equal(t?.durationMs, 0, `nilai: ${String(bad)}`);
  }
});

test("spasi di ujung videoId dan judul dibuang", () => {
  const t = decodeTrack(JSON.stringify({ videoId: " abc ", title: " Judul " }));
  assert.equal(t?.videoId, "abc");
  assert.equal(t?.title, "Judul");
});
