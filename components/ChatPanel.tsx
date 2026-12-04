"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { mayDeleteMessage } from "@/lib/chat-permissions";
import { MESSAGE_MAX } from "@/lib/stickers";
import { StickerPicker } from "./StickerPicker";
import { CloseIcon, AddIcon } from "./Icons";
import { mentionsMe, parseMentions } from "@/lib/mentions";
import type { ChatMessage } from "@/hooks/useChat";
import type { MessageKind } from "@/lib/stickers";

type Props = {
  roomId: string;
  nickname: string | null;
  clientId: string | null;
  isAdmin: boolean;
  /*
   * Pesan datang dari RoomApp, tidak diambil sendiri di sini.
   *
   * Panel ini hanya dirender saat tab Chat terbuka; kalau langganannya ada di
   * sini, pesan baru tidak pernah sampai selagi orang melihat tab lain — dan
   * badge belum-dibaca serta notifikasi sebutan tidak mungkin dibuat.
   */
  messages: ChatMessage[];
  loading: boolean;
  error: string | null;
  /** Semua nama yang dikenal, untuk mencocokkan sebutan `@Nama`. */
  knownNames: readonly string[];
  /** Nama peserta yang SEDANG online, ditawarkan lebih dulu di pemilih `@`. */
  onlineNames: readonly string[];
  /** Keadaan izin notifikasi; tombolnya hanya muncul saat masih "default". */
  notifPermission: "default" | "granted" | "denied" | "unsupported";
  onRequestNotif: () => void;
};

/**
 * Chat room.
 *
 * Isi pesan TIDAK PERNAH dirender sebagai HTML — React meloloskan teks apa
 * adanya, dan itu yang dipakai di sini. Tidak ada dangerouslySetInnerHTML di
 * mana pun, jadi pesan berisi markup tampil sebagai teks biasa.
 *
 * Wewenang hapus dibaca dari `mayDeleteMessage`, fungsi yang SAMA dengan yang
 * dipakai server. Dengan begitu tombol yang tampil tidak pernah berbeda dari
 * yang sebenarnya diizinkan.
 */
export function ChatPanel({
  roomId,
  nickname,
  clientId,
  isAdmin,
  messages,
  loading,
  error,
  knownNames,
  onlineNames,
  notifPermission,
  onRequestNotif,
}: Props) {

  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  /*
   * Pemilih `@`: terbuka saat kata yang sedang diketik dimulai dengan `@`.
   *
   * Dihitung dari isi kotak pesan, bukan disimpan sebagai state tersendiri —
   * dengan begitu ia tidak mungkin "nyangkut terbuka" setelah teksnya diubah
   * lewat jalan lain (tempel, hapus, pilih dari daftar).
   */
  const [pilihan, setPilihan] = useState(0);

  const kataTerakhir = useMemo(() => {
    const m = /(?:^|\s)@([^\s@]*)$/.exec(draft);
    return m ? m[1] : null;
  }, [draft]);

  const kandidat = useMemo(() => {
    if (kataTerakhir === null) return [];
    const q = kataTerakhir.toLowerCase();
    // Yang online lebih dulu: orang biasanya menyebut yang sedang ada.
    const urut = [
      ...onlineNames,
      ...knownNames.filter((n) => !onlineNames.includes(n)),
    ];
    return urut
      .filter((n) => n !== nickname && n.toLowerCase().includes(q))
      .slice(0, 6);
  }, [kataTerakhir, onlineNames, knownNames, nickname]);

  const pickerSebutanTerbuka = kandidat.length > 0;

  useEffect(() => {
    setPilihan(0);
  }, [kataTerakhir]);

  /** Menukar `@ketikan` yang sedang diketik dengan `@Nama ` utuh. */
  function sisipkanSebutan(nama: string) {
    setDraft((lama) => lama.replace(/(^|\s)@([^\s@]*)$/, `$1@${nama} `));
    inputRef.current?.focus();
  }
  const [sending, setSending] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);

  /*
   * Gulir ke pesan terbaru.
   *
   * Hanya saat jumlah pesannya bertambah, bukan pada setiap render — kalau
   * tidak, tampilan akan menarik diri ke bawah setiap kali ada yang menghapus
   * pesan atau koneksi menyatu ulang.
   */
  const jumlahRef = useRef(0);
  useEffect(() => {
    if (messages.length > jumlahRef.current) {
      bottomRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
    }
    jumlahRef.current = messages.length;
  }, [messages.length]);

  async function kirim(kind: MessageKind, body: string) {
    if (!body.trim()) return;

    setSending(true);
    setSendError(null);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (clientId) headers["X-Client-Id"] = clientId;

      const res = await fetch(`/api/room/${roomId}/messages`, {
        method: "POST",
        headers,
        body: JSON.stringify({ kind, body, nickname }),
      });

      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setSendError(payload.error ?? "Pesan gagal terkirim.");
        return;
      }
      if (kind === "text") setDraft("");
    } catch {
      setSendError("Tidak bisa menghubungi server.");
    } finally {
      setSending(false);
    }
  }

  async function hapus(id: number) {
    try {
      const headers: Record<string, string> = {};
      if (clientId) headers["X-Client-Id"] = clientId;
      await fetch(`/api/room/${roomId}/messages?id=${id}`, {
        method: "DELETE",
        headers,
      });
    } catch {
      setSendError("Gagal menghapus pesan.");
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <p className="px-2 py-6 text-sm text-[var(--color-muted)]">
            Memuat chat...
          </p>
        ) : error ? (
          <p className="px-2 py-4 text-xs leading-relaxed text-[var(--color-accent)]">
            {error}
          </p>
        ) : messages.length === 0 ? (
          <div className="px-2 py-8 text-center">
            <p className="mb-1 text-sm font-medium">Belum ada obrolan</p>
            <p className="text-xs leading-relaxed text-[var(--color-muted)]">
              Sapa yang lain, atau kirim emoji sambil mendengarkan.
            </p>
          </div>
        ) : (
          <ul className="space-y-2 px-1 py-2">
            {messages.map((m) => {
              const milikSendiri = Boolean(
                clientId && m.client_id && m.client_id === clientId,
              );
              const menyebutku =
                !milikSendiri && mentionsMe(m.body, nickname, knownNames);
              const bolehHapus = mayDeleteMessage({
                messageClientId: m.client_id,
                requestClientId: clientId,
                isAdmin,
              });

              return (
                <li key={m.id} className="group flex gap-2">
                  <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-[var(--color-surface-3)] text-[10px] font-bold uppercase">
                    {m.nickname?.trim().charAt(0) || "?"}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] text-[var(--color-muted)]">
                      {m.nickname}
                      {milikSendiri && " (kamu)"}
                    </p>

                    {m.kind === "text" && (
                      <p
                        className={`text-sm leading-snug break-words whitespace-pre-wrap ${
                          menyebutku
                            ? "rounded-md border-l-2 border-[var(--color-accent)] bg-[var(--color-accent)]/10 px-2 py-1"
                            : ""
                        }`}
                      >
                        {/*
                          Dirender sebagai node React, BUKAN HTML.
                          parseMentions mengembalikan data; tidak ada
                          dangerouslySetInnerHTML di mana pun, jadi pesan
                          berisi markup tetap tampil sebagai teks biasa.
                        */}
                        {parseMentions(m.body, knownNames).map((bagian, i) =>
                          bagian.kind === "mention" ? (
                            <span
                              key={i}
                              className="rounded bg-[var(--color-accent)]/20 px-1 font-medium text-[var(--color-accent)]"
                            >
                              @{bagian.name}
                            </span>
                          ) : (
                            <span key={i}>{bagian.text}</span>
                          ),
                        )}
                      </p>
                    )}

                    {m.kind === "emoji" && (
                      <p className="text-4xl leading-tight">{m.body}</p>
                    )}

                    {(m.kind === "sticker" || m.kind === "gif") && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={
                          m.kind === "sticker" ? `/stickers/${m.body}` : m.body
                        }
                        alt=""
                        loading="lazy"
                        className="mt-0.5 max-h-32 max-w-[70%] rounded-lg object-contain"
                      />
                    )}
                  </div>

                  {bolehHapus && (
                    <button
                      type="button"
                      title={
                        isAdmin && !milikSendiri
                          ? "Hapus pesan ini (pengatur)"
                          : "Tarik kembali pesan ini"
                      }
                      onClick={() => void hapus(m.id)}
                      className="flex-none self-start rounded-full p-1 text-[var(--color-muted)] opacity-0 transition hover:bg-[var(--color-surface-3)] hover:text-[var(--color-accent)] group-hover:opacity-100"
                    >
                      <CloseIcon className="h-3 w-3" />
                    </button>
                  )}
                </li>
              );
            })}
            <div ref={bottomRef} />
          </ul>
        )}
      </div>

      {sendError && (
        <p className="mb-1.5 rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-surface)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--color-accent)]">
          {sendError}
        </p>
      )}

      {/*
        Picker berada DI LUAR <form>, sebagai saudara sejajar.

        HTML tidak mengizinkan <form> bersarang, dan picker punya form sendiri
        untuk pencarian GIF. Saat ia dirender di dalam form pengirim pesan,
        browser merapikan pohonnya sendiri — hasilnya berbeda dari yang dirender
        server, dan itulah error hidrasinya.

        Form pencarian di picker TIDAK dibuang begitu saja sebagai gantinya:
        tombol "Cari" di dalamnya type="submit", jadi tanpa form sendiri ia akan
        mengirim form chat — yaitu mengirim pesan kosong setiap kali orang
        mencari GIF.

        Pembungkus `relative` ini yang kini menjadi acuan posisi picker
        (`absolute bottom-full`), menggantikan `relative` yang dulu ada di form.
      */}
      {/*
        Tombol izin notifikasi — HANYA saat izinnya masih "default".
        
        Tidak pernah memanggil requestPermission() sendiri saat halaman dibuka:
        prompt yang menyodok tanpa diminta adalah hal pertama yang orang blokir
        permanen, dan sekali diblokir tidak ada cara memintanya lagi dari web.
      */}
      {notifPermission === "default" && (
        <button
          type="button"
          onClick={onRequestNotif}
          className="mb-1.5 flex-none rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-2.5 py-1.5 text-left text-[11px] leading-relaxed text-[var(--color-muted)] transition hover:text-[var(--color-text)]"
        >
          <strong className="text-[var(--color-text)]">
            Izinkan notifikasi
          </strong>{" "}
          — supaya kamu tetap tahu saat ada yang menyebut namamu walau tab ini
          tidak sedang dilihat.
        </button>
      )}

      <div className="relative flex-none border-t border-[var(--color-line)] pt-2">
        {/*
          Daftar nama untuk `@`.

          Diturunkan dari isi kotak pesan, jadi ia tidak mungkin nyangkut
          terbuka setelah teksnya diubah lewat jalan lain.
        */}
        {pickerSebutanTerbuka && (
          <ul className="absolute bottom-full left-0 z-30 mb-2 max-h-48 w-full overflow-y-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-1 shadow-2xl">
            {kandidat.map((nama, i) => (
              <li key={nama}>
                <button
                  type="button"
                  onMouseEnter={() => setPilihan(i)}
                  onClick={() => sisipkanSebutan(nama)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                    i === pilihan
                      ? "bg-[var(--color-surface-hover)] text-[var(--color-text)]"
                      : "text-[var(--color-muted)] hover:text-[var(--color-text)]"
                  }`}
                >
                  <span className="grid h-5 w-5 flex-none place-items-center rounded-full bg-[var(--color-surface-3)] text-[9px] font-bold uppercase">
                    {nama.trim().charAt(0) || "?"}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{nama}</span>
                  {onlineNames.includes(nama) && (
                    <span className="flex-none text-[9px] text-[var(--color-accent)]">
                      online
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}

        {pickerOpen && (
          <StickerPicker
            onPick={(kind, body) => void kirim(kind, body)}
            onClose={() => setPickerOpen(false)}
          />
        )}

        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void kirim("text", draft);
          }}
        >
        <button
          type="button"
          title="Emoji, stiker, GIF"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((v) => !v)}
          className={`flex-none rounded-full p-2 transition ${
            pickerOpen
              ? "bg-[var(--color-surface-3)] text-[var(--color-text)]"
              : "text-[var(--color-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]"
          }`}
        >
          <span className="block text-base leading-none">☺</span>
        </button>

        <input
          ref={inputRef}
          value={draft}
          maxLength={MESSAGE_MAX}
          placeholder="Tulis pesan... (@ untuk menyebut nama)"
          onChange={(event) => setDraft(event.target.value)}
          /*
            Tombol panah/Enter/Esc dibajak HANYA selagi daftar namanya
            terbuka. Di luar itu Enter harus tetap mengirim pesan seperti
            biasa — membajaknya terus-menerus akan membuat chat terasa rusak.
          */
          onKeyDown={(event) => {
            if (!pickerSebutanTerbuka) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setPilihan((p) => (p + 1) % kandidat.length);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setPilihan((p) => (p - 1 + kandidat.length) % kandidat.length);
            } else if (event.key === "Enter" || event.key === "Tab") {
              event.preventDefault();
              sisipkanSebutan(kandidat[pilihan]);
            } else if (event.key === "Escape") {
              event.preventDefault();
              // Spasi menutup daftarnya tanpa mengubah apa yang sudah
              // diketik — Escape di sini tidak boleh ikut menutup panelnya.
              setDraft((lama) => lama + " ");
            }
          }}
          className="min-w-0 flex-1 rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm outline-none transition focus:border-[var(--color-accent)]"
        />

        <button
          type="submit"
          disabled={sending || !draft.trim()}
          title="Kirim"
          className="flex-none rounded-full bg-[var(--color-accent)] p-2 text-white transition hover:brightness-110 disabled:opacity-40"
        >
          <AddIcon className="h-4 w-4" />
        </button>
        </form>
      </div>
    </div>
  );
}
