/**
 * Menerjemahkan hasil drag-and-drop menjadi pasangan tetangga tujuan.
 *
 * Server memindahkan lagu berdasarkan TETANGGA (sebelum/sesudah apa), bukan
 * indeks, supaya dua orang yang menata urutan hampir bersamaan tidak saling
 * menimpa. Fungsi ini menjembatani keduanya.
 *
 * Fungsi murni, agar bagian yang paling mudah salah di seluruh fitur ini bisa
 * diuji tanpa browser.
 */

export type DropPosition = "before" | "after";

export type DropNeighbours = {
  prevId: string | null;
  nextId: string | null;
};

/**
 * @param ids       urutan id daftar "Berikutnya" saat ini
 * @param draggedId id lagu yang ditarik
 * @param targetId  id baris tempat lagu dilepas
 * @param position  dilepas di atas atau di bawah baris itu
 *
 * @returns tetangga tujuan, atau `null` bila perpindahannya tidak mengubah
 *          apa pun (termasuk saat dilepas di tempatnya sendiri) sehingga tidak
 *          perlu ada permintaan ke server sama sekali.
 */
export function resolveDropNeighbours(
  ids: string[],
  draggedId: string,
  targetId: string,
  position: DropPosition,
): DropNeighbours | null {
  if (draggedId === targetId) return null;

  const fromIndex = ids.indexOf(draggedId);
  const targetIndex = ids.indexOf(targetId);
  if (fromIndex === -1 || targetIndex === -1) return null;

  /*
   * Item yang ditarik dikeluarkan DULU dari daftar sebelum tetangga dihitung.
   *
   * Ini inti kebenaran fungsi ini: bila item masih ada di daftar, setiap posisi
   * tujuan yang berada di bawah posisi asalnya akan bergeser satu, dan lagu
   * mendarat satu slot dari tempat yang dimaksud pengguna.
   */
  const without = ids.filter((id) => id !== draggedId);

  const targetInWithout = without.indexOf(targetId);
  const insertIndex =
    position === "after" ? targetInWithout + 1 : targetInWithout;

  // Dilepas tepat di slot asalnya: tidak ada yang berubah.
  if (insertIndex === fromIndex) return null;

  return {
    prevId: without[insertIndex - 1] ?? null,
    nextId: without[insertIndex] ?? null,
  };
}
