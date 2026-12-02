import coreWebVitals from "eslint-config-next/core-web-vitals";

/**
 * Konfigurasi ESLint (flat config).
 *
 * Sejak Next.js 16, `@next/eslint-plugin-next` memakai flat config sebagai
 * format bawaan, dan `eslint-config-next` mengekspor array flat config secara
 * langsung. Karena itu TIDAK boleh lagi dibungkus `FlatCompat` — membungkus
 * config yang sudah flat dengan pembungkus format lama menghasilkan
 * "Converting circular structure to JSON" dan lint gagal sama sekali.
 *
 * Perintah `next lint` juga sudah dihapus di Next 16, jadi lint dijalankan
 * lewat ESLint CLI (`npm run lint` -> `eslint .`) dan `next build` tidak lagi
 * ikut menjalankannya.
 */
const config = [
  // Berisi: next, next/typescript, dan next/core-web-vitals
  ...coreWebVitals,

  {
    /*
     * Dua aturan diturunkan dari error menjadi peringatan.
     *
     * Keduanya baru ikut terpasang bersama aturan react-hooks yang lebih ketat
     * di Next 16, dan menyoroti pola yang memang dipakai sengaja di sini.
     * Diturunkan agar `npm run lint` tetap berguna sebagai penjaga untuk kode
     * BARU, tanpa menyembunyikan temuannya — keduanya tetap tampil sebagai
     * peringatan, bukan dimatikan.
     *
     * react-hooks/refs
     *   Mesin sinkronisasi menyimpan nilai terkini di ref (`stateRef.current =
     *   state`) supaya callback interval melihat nilai terbaru tanpa interval
     *   itu dibuat ulang setiap render. Penggantinya yang resmi adalah
     *   `useEffectEvent` (React 19.2), dan memindahkan loop koreksi drift ke
     *   sana adalah pekerjaan tersendiri — bagian itu yang paling menentukan
     *   rasa sinkron aplikasi ini, jadi tidak pantas diubah sebagai efek
     *   samping pekerjaan lain. Sebagian besar temuan di components/RoomApp.tsx
     *   hanyalah rembesan dari pola ini, karena useSyncedPlayback mengembalikan
     *   `hostRef` bersama nilai biasa.
     *
     * react-hooks/set-state-in-effect
     *   Semua temuannya adalah pembacaan `localStorage` setelah mount (nickname,
     *   volume, mute). Pemicu lazy `useState` tidak bisa dipakai karena server
     *   tidak punya `localStorage` dan hasilnya jadi hydration mismatch. Untuk
     *   nilai yang memang hanya ada di klien, effect justru pola yang benar.
     */
    rules: {
      "react-hooks/refs": "warn",
      "react-hooks/set-state-in-effect": "warn",
    },
  },

  {
    ignores: [
      ".next/**",
      ".test-build/**",
      "node_modules/**",
      "next-env.d.ts",
    ],
  },
];

export default config;
