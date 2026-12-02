/**
 * Estimasi offset antara jam browser dan jam server, gaya NTP.
 *
 * Masalah yang dipecahkan: 30 PC kantor punya jam yang tidak persis sama
 * (selisih beberapa detik itu biasa di Windows). Posisi lagu dihitung dari
 * selisih waktu, jadi memakai Date.now() mentah membuat setiap PC meleset
 * sebesar error jamnya masing-masing. Dengan offset ini, semua klien
 * berbicara dalam satu kerangka waktu yang sama: waktu server.
 */

const SAMPLE_COUNT = 5;
const SAMPLE_TIMEOUT_MS = 4000;

export type ClockEstimate = {
  /** Selisih yang harus ditambahkan ke Date.now() untuk memperoleh waktu server. */
  offsetMs: number;
  /** Round-trip terbaik yang teramati — indikator kualitas estimasi. */
  roundTripMs: number;
};

type Sample = ClockEstimate;

async function takeSample(): Promise<Sample | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SAMPLE_TIMEOUT_MS);

  try {
    const t0 = Date.now();
    const res = await fetch("/api/time", {
      cache: "no-store",
      signal: controller.signal,
    });
    const t2 = Date.now();

    if (!res.ok) return null;

    const { t1 } = (await res.json()) as { t1: number };
    if (typeof t1 !== "number") return null;

    // Asumsi NTP: latensi kirim dan terima kurang lebih simetris, sehingga
    // waktu server saat titik tengah perjalanan adalah (t0 + t2) / 2.
    return {
      offsetMs: t1 - (t0 + t2) / 2,
      roundTripMs: t2 - t0,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Mengukur offset clock terhadap server.
 *
 * Mengambil beberapa sampel lalu memilih yang round-trip-nya TERCEPAT, bukan
 * reratanya. Sampel tercepat adalah yang paling sedikit terkena antrean
 * jaringan, jadi asumsi simetri latensi paling mendekati benar di sana —
 * merata-ratakan justru menarik hasil ke arah sampel yang terlambat.
 */
export async function measureClockOffset(): Promise<ClockEstimate> {
  const samples: Sample[] = [];

  for (let i = 0; i < SAMPLE_COUNT; i += 1) {
    const sample = await takeSample();
    if (sample) samples.push(sample);
  }

  if (samples.length === 0) {
    // Gagal mengukur: lebih baik jalan dengan offset 0 daripada tidak jalan.
    // Dampaknya hanya PC ini yang mungkin bergeser, tidak merusak yang lain.
    return { offsetMs: 0, roundTripMs: Number.POSITIVE_INFINITY };
  }

  return samples.reduce((best, s) =>
    s.roundTripMs < best.roundTripMs ? s : best,
  );
}

/** Membuat fungsi pembaca waktu server dari hasil estimasi. */
export function createServerClock(estimate: ClockEstimate): () => number {
  return () => Date.now() + estimate.offsetMs;
}
