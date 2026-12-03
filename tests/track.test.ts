import assert from "node:assert/strict";
import { test } from "node:test";
import { trackFromPlaylistItem, trackFromQueueItem } from "../lib/track";
import type { PlaylistItem, QueueItem } from "../lib/types";

/**
 * Pemetaan baris database menjadi Track.
 *
 * Diuji langsung karena salahnya tidak kelihatan di mana pun: tidak ada error,
 * tidak ada tampilan yang rusak — hanya lagu yang tersimpan ke playlist dengan
 * judul kosong atau durasi nol, dan itu baru ketahuan saat playlist-nya
 * diputar. Nama kolomnya pun berganti bentuk (snake_case -> camelCase), jadi
 * salah ketik satu huruf menghasilkan undefined yang diam.
 */

function queueItem(overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    id: "q1",
    room_id: "kantor",
    video_id: "abc123",
    title: "Hati-Hati di Jalan",
    artist: "Tulus",
    album: "Manusia",
    duration_ms: 242_000,
    thumbnail_url: "https://example.test/cover.jpg",
    added_by: "budi",
    added_by_client_id: "c-budi",
    sort_order: 1000,
    played_at: null,
    unplayable: false,
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as QueueItem;
}

test("setiap field dipetakan ke nama camelCase yang benar", () => {
  assert.deepEqual(trackFromQueueItem(queueItem()), {
    videoId: "abc123",
    title: "Hati-Hati di Jalan",
    artist: "Tulus",
    album: "Manusia",
    durationMs: 242_000,
    thumbnailUrl: "https://example.test/cover.jpg",
  });
});

test("album boleh null dan tetap null, bukan string kosong", () => {
  // Single tidak punya album. Mengubahnya jadi "" akan membuat UI menampilkan
  // pemisah "•" dengan ruang kosong di belakangnya.
  const track = trackFromQueueItem(queueItem({ album: null }));
  assert.equal(track.album, null);
});

test("thumbnail kosong tetap null", () => {
  assert.equal(trackFromQueueItem(queueItem({ thumbnail_url: null })).thumbnailUrl, null);
});

/**
 * Durasi adalah satu-satunya field yang ikut dipakai berhitung: posisi
 * pemutaran, pembatasan seek, dan jaring pengaman akhir lagu. Nilai undefined
 * di sana menghasilkan NaN yang menjalar ke mana-mana tanpa pesan error.
 */
test("durasi yang tidak masuk akal menjadi 0, bukan NaN atau undefined", () => {
  for (const bad of [null, undefined, Number.NaN, "" as unknown as number]) {
    const track = trackFromQueueItem(
      queueItem({ duration_ms: bad as unknown as number }),
    );
    assert.equal(track.durationMs, 0, `nilai: ${String(bad)}`);
    assert.ok(Number.isFinite(track.durationMs));
  }
});

test("durasi berupa teks angka tetap menjadi angka", () => {
  // JSON dari PostgREST bisa mengirim angka besar sebagai string.
  const track = trackFromQueueItem(
    queueItem({ duration_ms: "242000" as unknown as number }),
  );
  assert.equal(track.durationMs, 242_000);
});

test("artis kosong menjadi string kosong, bukan null", () => {
  // Track.artist bertipe string (tidak nullable), dan UI memanggil
  // .charAt/.trim padanya di beberapa tempat.
  const track = trackFromQueueItem(
    queueItem({ artist: null as unknown as string }),
  );
  assert.equal(track.artist, "");
});

test("playlist dipetakan dengan aturan yang sama", () => {
  const item: PlaylistItem = {
    id: "p1",
    playlist_id: "pl1",
    video_id: "xyz789",
    title: "Monokrom",
    artist: "Tulus",
    album: null,
    duration_ms: 0,
    thumbnail_url: null,
    sort_order: 1000,
    created_at: "2026-01-01T00:00:00.000Z",
  };

  assert.deepEqual(trackFromPlaylistItem(item), {
    videoId: "xyz789",
    title: "Monokrom",
    artist: "Tulus",
    album: null,
    durationMs: 0,
    thumbnailUrl: null,
  });
});
