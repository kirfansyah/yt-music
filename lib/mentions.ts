/**
 * Menyebut nama orang di chat (`@Nama`).
 *
 * TIDAK ada penyimpanan tersendiri untuk ini: sebutan hidup di dalam badan
 * pesan, dan pencocokannya dilakukan di klien terhadap daftar nama yang
 * diketahui. Konsekuensinya dinyatakan apa adanya:
 *
 *   - nickname BUKAN identitas terverifikasi — siapa pun bisa memakai nama apa
 *     pun, jadi sebutan ini kesepakatan teks, bukan penandaan akun
 *   - mengganti nama membuat sebutan lama berhenti cocok
 *
 * Dipisah sebagai modul murni karena nama BERSPASI adalah sumber kesalahan
 * yang paling halus di sini: tanpa aturan "nama terpanjang menang", `@Pak Budi`
 * akan tercocok sebagai `@Pak` dan sisanya jadi teks biasa.
 */

/** Satu potongan pesan: teks biasa, atau sebutan nama. */
export type MentionPart =
  | { kind: "text"; text: string }
  | { kind: "mention"; name: string };

/**
 * Apakah karakter sebelum `@` membolehkannya menjadi awal sebutan.
 *
 * Hanya awal teks atau sesudah spasi. Tanpa syarat ini, `email@debora.com`
 * ikut tersorot sebagai sebutan — dan orang yang namanya kebetulan ada di
 * sebuah alamat email akan diberi notifikasi tanpa ada yang menyebutnya.
 */
function bolehMulai(body: string, index: number): boolean {
  if (index === 0) return true;
  return /\s/.test(body[index - 1]);
}

/**
 * Nama-nama diurutkan dari yang TERPANJANG.
 *
 * Inilah yang membuat "Pak Budi" menang atas "Pak". Urutan masukan tidak
 * boleh menentukan hasil — kalau iya, hasilnya berubah hanya karena urutan
 * peserta online berganti.
 */
function urutTerpanjang(names: readonly string[]): string[] {
  return names
    .map((n) => n.trim())
    .filter((n) => n.length > 0)
    .sort((a, b) => b.length - a.length);
}

/**
 * Memecah badan pesan menjadi potongan teks dan potongan sebutan.
 *
 * Hasilnya sengaja berupa data, bukan HTML: pemanggilnya merendernya sebagai
 * node React. Aturan "isi pesan tidak pernah dirender sebagai HTML" di
 * components/ChatPanel.tsx tetap utuh.
 */
export function parseMentions(
  body: string,
  knownNames: readonly string[],
): MentionPart[] {
  const nama = urutTerpanjang(knownNames);
  if (nama.length === 0) return body ? [{ kind: "text", text: body }] : [];

  const hasil: MentionPart[] = [];
  let mulaiTeks = 0;
  let i = 0;

  while (i < body.length) {
    if (body[i] !== "@" || !bolehMulai(body, i)) {
      i += 1;
      continue;
    }

    const sisa = body.slice(i + 1).toLowerCase();
    const cocok = nama.find((n) => sisa.startsWith(n.toLowerCase()));

    if (!cocok) {
      i += 1;
      continue;
    }

    if (i > mulaiTeks) {
      hasil.push({ kind: "text", text: body.slice(mulaiTeks, i) });
    }
    // Nama aslinya dari daftar, bukan dari pesan: huruf besar-kecilnya
    // mengikuti nama orangnya, bukan cara penulis pesan mengetiknya.
    hasil.push({ kind: "mention", name: cocok });

    i += 1 + cocok.length;
    mulaiTeks = i;
  }

  if (mulaiTeks < body.length) {
    hasil.push({ kind: "text", text: body.slice(mulaiTeks) });
  }
  return hasil;
}

/**
 * Apakah pesan ini menyebut `myNickname`.
 *
 * `knownNames` tetap diperlukan walau hanya satu nama yang dicari: tanpa
 * daftar lengkapnya, `@Pak Budi` akan dianggap menyebut "Pak".
 */
export function mentionsMe(
  body: string,
  myNickname: string | null,
  knownNames: readonly string[],
): boolean {
  const aku = myNickname?.trim().toLowerCase();
  if (!aku) return false;

  const semua = knownNames.some((n) => n.trim().toLowerCase() === aku)
    ? knownNames
    : [...knownNames, myNickname as string];

  return parseMentions(body, semua).some(
    (p) => p.kind === "mention" && p.name.trim().toLowerCase() === aku,
  );
}
