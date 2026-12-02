/**
 * Ditampilkan ketika konfigurasi Supabase belum lengkap.
 *
 * Tanpa ini, komponen room akan melempar error saat mount dan pengguna hanya
 * melihat halaman kosong — gejala yang tidak memberi petunjuk apa pun tentang
 * penyebabnya. Lebih baik menyatakan langsung apa yang kurang.
 */
export function SetupNotice({ message }: { message: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface)] p-7">
        <div className="mb-4 flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--color-accent)] text-sm font-bold text-white">
            ♪
          </span>
          <h1 className="text-lg font-semibold">Perlu disiapkan dulu</h1>
        </div>

        <p className="mb-5 text-sm leading-relaxed text-[var(--color-muted)]">
          {message}
        </p>

        <ol className="mb-5 space-y-2.5 text-sm leading-relaxed">
          <li className="flex gap-2.5">
            <span className="flex-none text-[var(--color-muted)]">1.</span>
            <span>
              Buat project di{" "}
              <a
                href="https://supabase.com"
                target="_blank"
                rel="noreferrer"
                className="text-[var(--color-accent)] underline"
              >
                supabase.com
              </a>{" "}
              (plan Free).
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="flex-none text-[var(--color-muted)]">2.</span>
            <span>
              Di <strong>SQL Editor</strong>, jalankan isi{" "}
              <code className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5 text-xs">
                supabase/migrations/0001_init.sql
              </code>
              .
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="flex-none text-[var(--color-muted)]">3.</span>
            <span>
              Dari <strong>Project Settings → API</strong>, salin URL, anon key,
              dan service_role key ke environment variable.
            </span>
          </li>
        </ol>

        <pre className="overflow-x-auto rounded-lg bg-[var(--color-surface-2)] p-3 text-xs leading-relaxed text-[var(--color-muted)]">
          {`NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi...`}
        </pre>

        <p className="mt-4 text-xs text-[var(--color-muted)]">
          Langkah lengkapnya ada di README. Setelah variabel diisi, jalankan
          ulang server (atau redeploy di Vercel).
        </p>
      </div>
    </div>
  );
}
