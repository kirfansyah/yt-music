"use client";

import { useCallback, useEffect, useState } from "react";
import { EMOJI } from "@/lib/stickers";
import type { MessageKind } from "@/lib/stickers";

type Props = {
  onPick: (kind: MessageKind, body: string) => void;
  onClose: () => void;
};

type Tab = "emoji" | "sticker" | "gif";

/**
 * Pemilih emoji, stiker, dan GIF.
 *
 * Tiga sumber, masing-masing dengan konsekuensi berbeda — dan perbedaannya
 * dinyatakan di UI, bukan disembunyikan:
 *
 *   Emoji  — daftar tetap di kode. Nol berkas, nol permintaan keluar.
 *   Stiker — berkas dari public/stickers/, disediakan pemilik aplikasi.
 *   GIF    — Tenor/Giphy. SATU-SATUNYA bagian aplikasi ini yang menghubungi
 *            pihak luar selain YouTube: kata kunci pencarian dikirim ke sana,
 *            dan GIF-nya diunduh setiap PC langsung dari server mereka.
 *
 * Dua tab terakhir punya keadaan "belum diatur" yang jelas, bukan gambar pecah
 * atau error — pola yang sama dengan popup QRIS.
 */
export function StickerPicker({ onPick, onClose }: Props) {
  const [tab, setTab] = useState<Tab>("emoji");

  /* --- stiker sendiri --- */
  const [stickers, setStickers] = useState<string[] | null>(null);

  useEffect(() => {
    if (tab !== "sticker" || stickers !== null) return;

    void (async () => {
      try {
        const res = await fetch("/stickers/manifest.json", { cache: "no-store" });
        if (!res.ok) {
          setStickers([]);
          return;
        }
        const json = (await res.json()) as unknown;
        setStickers(
          Array.isArray(json)
            ? json.filter((n): n is string => typeof n === "string")
            : [],
        );
      } catch {
        // Manifest belum ada itu keadaan NORMAL, bukan kegagalan.
        setStickers([]);
      }
    })();
  }, [tab, stickers]);

  /* --- GIF --- */
  const [q, setQ] = useState("");
  const [gifs, setGifs] = useState<string[]>([]);
  const [gifState, setGifState] = useState<
    "idle" | "loading" | "unconfigured" | "error"
  >("idle");

  const searchGif = useCallback(async (kata: string) => {
    if (!kata.trim()) return;
    setGifState("loading");
    try {
      const res = await fetch(`/api/stickers?q=${encodeURIComponent(kata)}`);
      const json = (await res.json()) as {
        configured?: boolean;
        results?: string[];
      };
      if (json.configured === false) {
        setGifState("unconfigured");
        return;
      }
      if (!res.ok) {
        setGifState("error");
        return;
      }
      setGifs(json.results ?? []);
      setGifState("idle");
    } catch {
      setGifState("error");
    }
  }, []);

  const tabButton = (value: Tab, label: string) => (
    <button
      type="button"
      onClick={() => setTab(value)}
      aria-pressed={tab === value}
      className={`flex-1 rounded-full py-1.5 text-[11px] font-medium transition ${
        tab === value
          ? "bg-[var(--color-surface-hover)] text-[var(--color-text)]"
          : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="absolute bottom-full left-0 z-30 mb-2 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-2 shadow-2xl">
      <div className="mb-2 flex gap-1 rounded-full bg-[var(--color-surface-2)] p-1">
        {tabButton("emoji", "Emoji")}
        {tabButton("sticker", "Stiker")}
        {tabButton("gif", "GIF")}
      </div>

      {tab === "emoji" && (
        <ul className="grid max-h-48 grid-cols-8 gap-0.5 overflow-y-auto">
          {EMOJI.map((e) => (
            <li key={e}>
              <button
                type="button"
                onClick={() => {
                  onPick("emoji", e);
                  onClose();
                }}
                className="w-full rounded-lg py-1.5 text-xl transition hover:bg-[var(--color-surface-2)]"
              >
                {e}
              </button>
            </li>
          ))}
        </ul>
      )}

      {tab === "sticker" &&
        (stickers === null ? (
          <p className="px-2 py-6 text-center text-xs text-[var(--color-muted)]">
            Memuat...
          </p>
        ) : stickers.length === 0 ? (
          <p className="px-2 py-5 text-center text-[11px] leading-relaxed text-[var(--color-muted)]">
            Belum ada stiker. Taruh gambarnya di{" "}
            <code className="rounded bg-[var(--color-surface-2)] px-1">
              public/stickers/
            </code>{" "}
            lalu daftarkan namanya di{" "}
            <code className="rounded bg-[var(--color-surface-2)] px-1">
              manifest.json
            </code>
            .
          </p>
        ) : (
          <ul className="grid max-h-48 grid-cols-4 gap-1 overflow-y-auto">
            {stickers.map((nama) => (
              <li key={nama}>
                <button
                  type="button"
                  onClick={() => {
                    onPick("sticker", nama);
                    onClose();
                  }}
                  className="w-full rounded-lg p-1 transition hover:bg-[var(--color-surface-2)]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/stickers/${nama}`}
                    alt={nama}
                    loading="lazy"
                    className="aspect-square w-full object-contain"
                  />
                </button>
              </li>
            ))}
          </ul>
        ))}

      {tab === "gif" && (
        <div>
          <form
            className="mb-2 flex gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              void searchGif(q);
            }}
          >
            <input
              value={q}
              maxLength={60}
              placeholder="Cari GIF..."
              onChange={(event) => setQ(event.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--color-accent)]"
            />
            <button
              type="submit"
              className="flex-none rounded-lg bg-[var(--color-surface-3)] px-3 text-xs font-medium transition hover:bg-[var(--color-accent)] hover:text-white"
            >
              Cari
            </button>
          </form>

          {gifState === "unconfigured" ? (
            <p className="px-2 py-4 text-center text-[11px] leading-relaxed text-[var(--color-muted)]">
              Pencarian GIF belum diatur. Isi{" "}
              <code className="rounded bg-[var(--color-surface-2)] px-1">
                GIF_API_KEY
              </code>{" "}
              di <code className="rounded bg-[var(--color-surface-2)] px-1">.env</code>.
              Emoji dan stiker tetap bisa dipakai.
            </p>
          ) : gifState === "error" ? (
            <p className="px-2 py-4 text-center text-[11px] text-[var(--color-accent)]">
              Pencarian GIF gagal. Coba lagi nanti.
            </p>
          ) : gifState === "loading" ? (
            <p className="px-2 py-4 text-center text-xs text-[var(--color-muted)]">
              Mencari...
            </p>
          ) : gifs.length === 0 ? (
            <p className="px-2 py-4 text-center text-[11px] leading-relaxed text-[var(--color-muted)]">
              Ketik kata kunci lalu tekan Cari. Perlu diketahui: kata kuncinya
              dikirim ke penyedia GIF di luar aplikasi ini.
            </p>
          ) : (
            <ul className="grid max-h-48 grid-cols-3 gap-1 overflow-y-auto">
              {gifs.map((url) => (
                <li key={url}>
                  <button
                    type="button"
                    onClick={() => {
                      onPick("gif", url);
                      onClose();
                    }}
                    className="w-full overflow-hidden rounded-lg transition hover:opacity-80"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt=""
                      loading="lazy"
                      className="aspect-square w-full object-cover"
                    />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
