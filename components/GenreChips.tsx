"use client";

type Props = {
  onSelect: (query: string) => void;
};

/**
 * Chip jenis musik, mengikuti bagian "Jenis musik & suasana" di referensi:
 * kotak gelap membulat dengan garis warna tebal di tepi kiri, disusun sebagai
 * GRID, bukan satu baris.
 *
 * Warnanya ditulis tetap per chip, bukan diacak. Dua alasan: nilai acak akan
 * berubah setiap render sehingga chip yang sama berganti warna tanpa sebab,
 * dan Math.random() juga membuat hasil server dan klien berbeda sehingga
 * hidrasi React tidak cocok.
 *
 * Dipakai di beranda room yang belum punya riwayat, supaya halamannya tidak
 * pernah tampil kosong melongo.
 */
const GENRES: { label: string; color: string }[] = [
  { label: "Pop Indonesia", color: "#e91429" },
  { label: "Akustik", color: "#8d67ab" },
  { label: "Lagu kerja", color: "#1e3264" },
  { label: "Dangdut koplo", color: "#e8115b" },
  { label: "Lo-fi", color: "#148a08" },
  { label: "Rock Indonesia", color: "#d84000" },
  { label: "Jazz", color: "#0d73ec" },
  { label: "Religi", color: "#056952" },
  { label: "Nostalgia 90an", color: "#b02897" },
  { label: "K-pop", color: "#ba5d07" },
  { label: "Instrumental", color: "#477d95" },
  { label: "Semangat pagi", color: "#eb9800" },
];

export function GenreChips({ onSelect }: Props) {
  return (
    <section className="min-w-0">
      <h2 className="mb-3 text-xl font-bold tracking-tight sm:text-2xl">
        Jenis musik &amp; suasana
      </h2>

      {/*
        Grid, bukan rak mendatar. Di referensi bagian ini memang disusun
        beberapa baris, dan sebagai titik awal pencarian semua pilihannya
        sebaiknya terlihat sekaligus tanpa perlu digulir.
      */}
      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        {GENRES.map((genre) => (
          <li key={genre.label} className="min-w-0">
            <button
              type="button"
              onClick={() => onSelect(genre.label)}
              style={{ borderLeftColor: genre.color }}
              className="genre-chip w-full truncate rounded-lg bg-[var(--color-surface-2)] px-3 py-3 text-left text-sm font-medium transition hover:bg-[var(--color-surface-3)]"
            >
              {genre.label}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
