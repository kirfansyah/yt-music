/**
 * Dilempar saat environment variable yang wajib belum diisi.
 *
 * Dibedakan dari error lain supaya pesannya bisa diteruskan apa adanya ke
 * respons API. Saat seseorang baru men-deploy, "SUPABASE_SERVICE_ROLE_KEY
 * belum diset" jauh lebih berguna daripada "Terjadi kesalahan di server",
 * dan nama variabel bukan rahasia.
 */
export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigurationError";
  }
}

const SETUP_HINT =
  "Salin .env.example menjadi .env.local lalu isi nilainya " +
  "(atau isi Environment Variables di dashboard Vercel). " +
  "Langkahnya ada di README.";

/**
 * Memeriksa konfigurasi yang dibutuhkan browser.
 *
 * Nilai NEXT_PUBLIC_* ditanam saat build, jadi pemeriksaan ini bisa dilakukan
 * di klien tanpa memanggil server. Mengembalikan null bila sudah lengkap.
 */
export function getPublicConfigError(): string | null {
  const missing: string[] = [];

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    missing.push("NEXT_PUBLIC_SUPABASE_URL");
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  }

  if (missing.length === 0) return null;
  return `${missing.join(" dan ")} belum diset. ${SETUP_HINT}`;
}

export { SETUP_HINT };
