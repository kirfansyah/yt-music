"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mentionsMe } from "@/lib/mentions";
import { getStoredMentionSound, storeMentionSound } from "@/lib/nickname";
import type { ChatMessage } from "@/hooks/useChat";

type Options = {
  messages: ChatMessage[];
  /** Riwayat chat masih dimuat. Garis dasarnya ditunggu sampai selesai. */
  loading: boolean;
  /** Nama kita sendiri; tanpa ini tidak ada yang bisa dicocokkan. */
  nickname: string | null;
  /** Identitas tab ini, dipakai mengenali pesan sendiri. */
  clientId: string | null;
  /** Semua nama yang dikenal — wajib, supaya nama berspasi tetap cocok. */
  knownNames: readonly string[];
  /** Dipanggil untuk memunculkan toast di halaman. */
  onToast: (message: string) => void;
};

/**
 * Memberi tahu saat seseorang menyebut nama kita di chat.
 *
 * Tiga jalur sekaligus, karena masing-masing menutup celah yang lain:
 *
 *   toast       — kalau tab-nya sedang dilihat
 *   notifikasi  — kalau tab-nya TIDAK sedang dilihat (sedang kerja di jendela
 *                 lain), dan izinnya sudah diberikan
 *   bunyi       — supaya tidak perlu melihat layar sama sekali
 */
export function useMentionAlert({
  messages,
  loading,
  nickname,
  clientId,
  knownNames,
  onToast,
}: Options) {
  const [soundOn, setSoundOn] = useState(true);
  const [permission, setPermission] = useState<
    "default" | "granted" | "denied" | "unsupported"
  >("unsupported");

  useEffect(() => {
    setSoundOn(getStoredMentionSound());
    setPermission(
      typeof Notification === "undefined" ? "unsupported" : Notification.permission,
    );
  }, []);

  const setSound = useCallback((on: boolean) => {
    setSoundOn(on);
    storeMentionSound(on);
  }, []);

  const requestPermission = useCallback(async () => {
    if (typeof Notification === "undefined") return;
    try {
      setPermission(await Notification.requestPermission());
    } catch {
      // Beberapa browser menolak di luar gerakan pengguna. Tombolnya tinggal
      // ditekan lagi; tidak ada yang perlu diteriakkan.
    }
  }, []);

  /*
   * AudioContext dibuat MALAS, bukan saat hook dipasang.
   *
   * Browser menolak audio sebelum ada gerakan pengguna — aturan yang sama
   * dengan musiknya. Membuatnya lebih awal hanya menghasilkan context
   * "suspended" yang diam tanpa sebab yang kelihatan.
   *
   * Context ini MILIK SENDIRI dan tidak menyentuh player YouTube: player itu
   * ada di iframe lintas-origin yang tidak bisa dijangkau Web Audio sama
   * sekali.
   */
  const audioRef = useRef<AudioContext | null>(null);

  const bunyikan = useCallback(() => {
    try {
      const Ctx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return;

      audioRef.current ??= new Ctx();
      const ctx = audioRef.current;
      void ctx.resume();

      // Dua nada pendek. Nol berkas, nol unduhan — sengaja, karena satu berkas
      // bunyi berarti satu permintaan lagi dari 30 PC.
      const mulai = ctx.currentTime;
      for (const [i, hz] of [880, 1175].entries()) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = hz;
        osc.type = "sine";
        // Naik-turun halus: gelombang kotak yang dipotong mendadak berbunyi
        // seperti "klik" dan terdengar seperti kerusakan, bukan notifikasi.
        gain.gain.setValueAtTime(0, mulai + i * 0.12);
        gain.gain.linearRampToValueAtTime(0.14, mulai + i * 0.12 + 0.02);
        gain.gain.linearRampToValueAtTime(0, mulai + i * 0.12 + 0.11);
        osc.connect(gain).connect(ctx.destination);
        osc.start(mulai + i * 0.12);
        osc.stop(mulai + i * 0.12 + 0.12);
      }
    } catch {
      // Audio diblokir. Toast dan notifikasinya tetap jalan.
    }
  }, []);

  /*
   * Batas bawah id pesan yang boleh memicu notifikasi.
   *
   * Disetel SEKALI, saat riwayat selesai dimuat, ke id tertinggi yang sudah
   * ada. Tanpa ini, memuat 100 pesan riwayat akan meledak jadi 100 notifikasi
   * dan satu rentetan bunyi pada SETIAP kali halaman dibuka.
   *
   * Yang menentukan adalah `loading`, BUKAN "daftarnya sudah tidak kosong".
   * Versi pertama memakai syarat kedua, dan akibatnya: di chat yang masih
   * kosong, pesan PERTAMA dipakai sebagai garis dasar dan tidak pernah
   * memberi notifikasi — jadi orang yang menyebut kamu sebagai pesan pertama
   * room tidak pernah sampai. Terukur: uji kontrol lulus padahal deteksinya
   * dilumpuhkan.
   *
   * null berarti "belum ada garis dasar" — bukan 0, karena 0 akan membuat
   * seluruh riwayat dianggap baru.
   */
  const batasRef = useRef<number | null>(null);

  // Nilai-nilai yang berubah sering disimpan di ref supaya effect di bawah
  // hanya bergantung pada daftar pesannya.
  const konteks = useRef({ nickname, clientId, knownNames, onToast, soundOn, permission });
  konteks.current = { nickname, clientId, knownNames, onToast, soundOn, permission };

  useEffect(() => {
    // Selagi riwayatnya masih dimuat, belum ada yang bisa disebut "baru".
    if (loading) return;

    const tertinggi =
      messages.length > 0 ? messages[messages.length - 1].id : 0;

    if (batasRef.current === null) {
      batasRef.current = tertinggi;
      return;
    }
    if (tertinggi <= batasRef.current) return;

    const batas = batasRef.current;
    batasRef.current = tertinggi;

    const k = konteks.current;
    const baru = messages.filter(
      (m) =>
        m.id > batas &&
        // Pesan sendiri tidak pernah memberi notifikasi. Dibandingkan dengan
        // clientId, bukan nickname: dua orang bisa memakai nama yang sama.
        !(k.clientId && m.client_id === k.clientId) &&
        mentionsMe(m.body, k.nickname, k.knownNames),
    );
    if (baru.length === 0) return;

    const terakhir = baru[baru.length - 1];
    k.onToast(`${terakhir.nickname} menyebut kamu`);
    if (k.soundOn) bunyikan();

    /*
     * Notifikasi sistem HANYA saat tab-nya tidak dilihat.
     *
     * Kalau tab-nya sedang di depan mata, toast di halaman sudah menyampaikan
     * hal yang sama; menambah notifikasi sistem di atasnya hanya menumpuk
     * gangguan untuk satu kejadian.
     */
    if (
      k.permission === "granted" &&
      typeof Notification !== "undefined" &&
      document.visibilityState === "hidden"
    ) {
      try {
        const n = new Notification("Musik Kantor", {
          body: `${terakhir.nickname}: ${terakhir.body}`.slice(0, 120),
          tag: "musik-kantor-sebutan",
        });
        n.onclick = () => {
          window.focus();
          n.close();
        };
      } catch {
        // Notifikasi bisa ditolak walau izinnya ada (mis. mode fokus OS).
      }
    }
  }, [messages, loading, bunyikan]);

  return { soundOn, setSound, permission, requestPermission };
}
