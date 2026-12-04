import assert from "node:assert/strict";
import { test } from "node:test";
import { mentionsMe, parseMentions } from "../lib/mentions";

/**
 * Sebutan nama di chat.
 *
 * Diuji sebagai fungsi murni karena kesalahannya tidak memunculkan error
 * apa pun — hanya notifikasi yang tidak datang, atau datang ke orang yang
 * salah. Dua kelas kesalahan yang paling halus ada di sini:
 *
 *   - nama BERSPASI: tanpa "terpanjang menang", `@Pak Budi` tercocok sebagai
 *     `@Pak` dan Budi tidak pernah diberi tahu
 *   - `@` di tengah kata: `email@debora.com` tidak boleh memberi notifikasi
 *     ke Debora
 */

const teks = (parts: ReturnType<typeof parseMentions>) =>
  parts.map((p) => (p.kind === "mention" ? `@${p.name}` : p.text)).join("");

const sebutan = (parts: ReturnType<typeof parseMentions>) =>
  parts.filter((p) => p.kind === "mention").map((p) => p.name);

test("sebutan sederhana dikenali dan teksnya utuh", () => {
  const p = parseMentions("@Debora halo", ["Debora"]);
  assert.deepEqual(sebutan(p), ["Debora"]);
  assert.equal(teks(p), "@Debora halo");
});

test("nama TERPANJANG menang, bukan yang terdaftar lebih dulu", () => {
  // Urutan masukan dibolak-balik: hasilnya tidak boleh bergantung padanya.
  for (const daftar of [
    ["Pak", "Pak Budi"],
    ["Pak Budi", "Pak"],
  ]) {
    const p = parseMentions("@Pak Budi tolong skip", daftar);
    assert.deepEqual(
      sebutan(p),
      ["Pak Budi"],
      `daftar ${JSON.stringify(daftar)} seharusnya mencocokkan "Pak Budi"`,
    );
  }
});

test("huruf besar-kecil diabaikan, dan nama aslinya yang dipakai", () => {
  const p = parseMentions("@debora halo", ["Debora"]);
  assert.deepEqual(sebutan(p), ["Debora"]);
});

test("@ di tengah kata BUKAN sebutan", () => {
  for (const body of ["email@debora.com", "kirim ke a@debora", "x@Debora"]) {
    const p = parseMentions(body, ["Debora"]);
    assert.deepEqual(sebutan(p), [], `"${body}" seharusnya tanpa sebutan`);
    assert.equal(teks(p), body, "teksnya harus utuh apa adanya");
  }
});

test("nama yang tidak dikenal dibiarkan sebagai teks", () => {
  const p = parseMentions("@Tidakada halo", ["Debora"]);
  assert.deepEqual(sebutan(p), []);
  assert.equal(teks(p), "@Tidakada halo");
});

test("beberapa sebutan dalam satu pesan, urutannya terjaga", () => {
  const p = parseMentions("@Debora @Rafif tolong", ["Debora", "Rafif"]);
  assert.deepEqual(sebutan(p), ["Debora", "Rafif"]);
  assert.equal(teks(p), "@Debora @Rafif tolong");
});

test("daftar nama kosong: pesannya utuh, bukan hilang", () => {
  const p = parseMentions("@Debora halo", []);
  assert.deepEqual(sebutan(p), []);
  assert.equal(teks(p), "@Debora halo");
});

test("mentionsMe hanya benar untuk nama sendiri", () => {
  const daftar = ["Debora", "Rafif"];
  assert.equal(mentionsMe("@Debora halo", "Debora", daftar), true);
  assert.equal(mentionsMe("@Rafif halo", "Debora", daftar), false);
  assert.equal(mentionsMe("halo semua", "Debora", daftar), false);
});

test("mentionsMe tidak tertipu nama yang lebih panjang", () => {
  // "Debora" adalah awalan dari "Deborah": menyebut Deborah TIDAK boleh
  // terbaca sebagai menyebut Debora.
  const daftar = ["Debora", "Deborah"];
  assert.equal(mentionsMe("@Deborah halo", "Debora", daftar), false);
  assert.equal(mentionsMe("@Debora halo", "Deborah", daftar), false);
});

test("mentionsMe tanpa nickname selalu false", () => {
  assert.equal(mentionsMe("@Debora halo", null, ["Debora"]), false);
  assert.equal(mentionsMe("@Debora halo", "   ", ["Debora"]), false);
});

test("mentionsMe tetap bekerja walau nama sendiri belum ada di daftar", () => {
  // Peserta yang baru bergabung belum tentu sudah muncul di daftar online.
  assert.equal(mentionsMe("@Debora halo", "Debora", []), true);
});
