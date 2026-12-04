/**
 * Pemeriksaan perilaku di browser sungguhan, lewat Chrome DevTools Protocol.
 *
 * KENAPA INI PERLU ADA
 *
 * Sebuah bug pernah lolos ke commit meski `tsc`, `eslint`, dan seluruh unit
 * test hijau: YouTube IFrame API MENGGANTI elemen host yang dioper ke
 * `new YT.Player(el)` dengan `<iframe>`. Kalau elemen itu dirender React, React
 * tetap memegangnya sebagai titik acuan penyisipan, lalu melempar
 *
 *   NotFoundError: Failed to execute 'insertBefore' on 'Node'
 *
 * begitu ada dialog dibuka. Akibatnya tombol "Pengatur?" dan tampilan lirik
 * sama-sama tidak bisa dibuka.
 *
 * Tidak ada pemeriksaan statis yang bisa menangkap itu: penyebabnya pustaka
 * pihak ketiga yang memutasi DOM saat runtime. Jadi pemeriksaannya harus
 * benar-benar menjalankan browser.
 *
 * Tanpa dependensi npm baru: memakai Chrome yang sudah terpasang dan
 * `WebSocket` bawaan Node 24. Pola yang sama dengan `npm run db:check` yang
 * memakai Docker.
 *
 * Pemakaian:  npm run check:browser        (dev server harus sudah jalan)
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

const PORT = 9412;

/**
 * `localhost`, BUKAN `127.0.0.1`.
 *
 * Lewat 127.0.0.1 handshake WebSocket HMR milik dev server gagal, dan halaman
 * berhenti di kerangka SSR tanpa pernah terhidrasi — sehingga pemeriksaan ini
 * akan mengukur halaman yang JavaScript-nya tidak jalan dan hasilnya menyesatkan.
 */
const BASE = process.env.CHECK_URL || "http://localhost:3000";
const URL = `${BASE}/room/kantor`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chromePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!chromePath) {
  console.error("Chrome/Edge tidak ditemukan. Lewati pemeriksaan ini.");
  process.exit(1);
}

let ws;
let nextId = 1;
const pending = new Map();
const consoleErrors = [];

function send(method, params = {}, sessionId) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}

const failures = [];
function check(ok, label, detail = "") {
  console.log(`  ${ok ? "ok  " : "GAGAL"} ${label}${detail ? " — " + detail : ""}`);
  if (!ok) failures.push(label);
}

const chrome = spawn(
  chromePath,
  [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    // Supaya player benar-benar mulai memuat dan menggantikan node host.
    "--autoplay-policy=no-user-gesture-required",
    `--user-data-dir=${(process.env.TEMP || "/tmp")}/yt-music-check-${Date.now()}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

try {
  // Pastikan dev server hidup sebelum menyalakan browser.
  try {
    const ping = await fetch(`${BASE}/api/time`);
    if (!ping.ok) throw new Error(`HTTP ${ping.status}`);
  } catch (error) {
    console.error(
      `Dev server tidak merespons di ${BASE} (${error.message}). ` +
        "Jalankan `npm run dev` lebih dulu.",
    );
    process.exit(1);
  }

  let wsUrl;
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      wsUrl = (await res.json()).webSocketDebuggerUrl;
      break;
    } catch {
      await sleep(250);
    }
  }
  if (!wsUrl) throw new Error("Chrome tidak merespons di port debug");

  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);

    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(JSON.stringify(msg.error)));
      else res(msg.result);
      return;
    }

    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails;
      consoleErrors.push(d.exception?.description ?? d.text ?? "");
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      consoleErrors.push(
        (msg.params.args || [])
          .map((a) => a.value ?? a.description ?? a.type)
          .join(" "),
      );
    }
  };

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send(
    "Emulation.setDeviceMetricsOverride",
    { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false },
    sessionId,
  );

  async function run(expression) {
    const out = await send(
      "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true },
      sessionId,
    );
    if (out.exceptionDetails) {
      throw new Error(out.exceptionDetails.text + " :: " + expression);
    }
    return out.result.value;
  }

  console.log("==> Memuat room dan melewati dialog Gabung");
  await send("Page.navigate", { url: URL }, sessionId);
  await sleep(2500);
  await run(`localStorage.setItem('musik-kantor:nickname','PemeriksaOtomatis')`);
  await send("Page.reload", {}, sessionId);

  // Beri waktu IFrame API dimuat dan player dipasang.
  await sleep(9000);

  console.log("\n==> [1/6] Host player tidak boleh menggantikan node React");
  const dom = await run(`(() => {
    const wrapper = document.querySelector('div.yt-engine-host');
    const frame = [...document.querySelectorAll('iframe')]
      .find(f => (f.src || '').includes('youtube.com'));
    return {
      wrapperAda: Boolean(wrapper),
      frameAda: Boolean(frame),
      frameDiDalamWrapper: Boolean(wrapper && frame && wrapper.contains(frame)),
      frameClass: frame ? (frame.className || '(tanpa class)') : null,
    };
  })()`);

  check(
    dom.wrapperAda,
    "div.yt-engine-host masih ada setelah player memuat",
    dom.wrapperAda ? "" : "node-nya diganti YouTube — ini akar bug insertBefore",
  );
  check(dom.frameAda, "iframe YouTube terpasang");
  check(
    dom.frameDiDalamWrapper,
    "iframe berada DI DALAM pembungkus, bukan menggantikannya",
    dom.frameAda && !dom.frameDiDalamWrapper
      ? `iframe class="${dom.frameClass}"`
      : "",
  );

  console.log("\n==> [2/6] Dialog pengatur harus bisa dibuka");
  consoleErrors.length = 0;
  const adminClicked = await run(
    `(() => {
      const b = document.querySelector('[title^="Masuk sebagai pengatur"], [title^="Keluar dari mode"]');
      if (!b) return 'absen';
      b.click();
      return 'diklik';
    })()`,
  );

  if (adminClicked === "absen") {
    console.log(
      "  lewati  tombol pengatur tidak dirender (PIN belum diset di server)",
    );
  } else {
    await sleep(1200);
    const open = await run(`Boolean(document.querySelector('#admin-pin'))`);
    check(open, "klik tombol pengatur membuka dialog PIN");
    await run(
      `(() => { const b = document.querySelector('[title="Tutup"]'); if (b) b.click(); })()`,
    );
    await sleep(600);
  }

  console.log("\n==> [3/6] Lirik harus bisa dibuka");
  const lyricsClicked = await run(
    `(() => {
      const b = document.querySelector('[title="Lihat lirik"]');
      if (!b) return 'absen';
      b.click();
      return 'diklik';
    })()`,
  );

  if (lyricsClicked === "absen") {
    console.log("  lewati  tombol lirik tidak dirender (tidak ada lagu aktif)");
  } else {
    await sleep(1500);
    const open = await run(
      `Boolean(document.querySelector('[title="Tutup lirik (Esc)"]'))`,
    );
    check(open, "klik tombol lirik membuka tampilan lirik");

    /*
     * Lirik TIDAK BOLEH menutupi player bar.
     *
     * Dulu ia `fixed inset-0`, dan itu menghilangkan seluruh kontrol pemutaran
     * selama lirik terbuka — justru hal yang paling dibutuhkan saat
     * mendengarkan. Sekarang ia dirender di dalam <main>, dan penjaga ini
     * memastikannya tidak kembali menjadi lapisan layar penuh.
     *
     * Jumlah <footer> ikut dijaga tetap satu: sempat ada dua (player bar dan
     * atribusi lirik), dan `querySelector('footer')` lalu mengembalikan yang
     * salah sehingga pengukuran menyimpulkan player bar hilang.
     */
    const tataLetak = await run(`(() => {
      const footer = document.querySelector('footer');
      const fr = footer ? footer.getBoundingClientRect() : null;
      // Dicuplik di TENGAH: pojok kiri bawah ditempati indikator mode
      // pengembangan Next.js, yang tidak pernah ada di produksi.
      const titik = fr
        ? document.elementFromPoint(fr.left + fr.width / 2, fr.top + fr.height / 2)
        : null;
      const penutup = [...document.querySelectorAll('body *')].filter((el) => {
        const cs = getComputedStyle(el);
        if (cs.position !== 'fixed') return false;
        const r = el.getBoundingClientRect();
        return r.width >= window.innerWidth * 0.9 && r.height >= window.innerHeight * 0.9;
      }).length;
      return {
        jumlahFooter: document.querySelectorAll('footer').length,
        penutup,
        terjangkau: Boolean(footer && titik && footer.contains(titik)),
      };
    })()`);

    check(
      tataLetak.jumlahFooter === 1,
      "halaman hanya punya satu footer",
      `${tataLetak.jumlahFooter} footer`,
    );
    check(
      tataLetak.penutup === 0,
      "lirik tidak menjadi lapisan layar penuh",
      `${tataLetak.penutup} elemen fixed menutupi layar`,
    );
    check(
      tataLetak.terjangkau,
      "player bar tetap bisa ditekan saat lirik terbuka",
    );
  }

  console.log("\n==> [4/6] Pintasan keyboard tidak boleh menyala saat mengetik");

  /*
   * Menekan spasi SUNGGUHAN lewat protokol, bukan event buatan JavaScript.
   *
   * Event buatan tidak melewati jalur yang sama dengan ketikan nyata, jadi
   * memakainya akan membuat pemeriksaan ini terlihat lulus tanpa benar-benar
   * membuktikan apa pun.
   *
   * Yang dijaga: mengetik spasi di kotak pencarian harus MENYISIPKAN SPASI,
   * bukan menjeda musik satu kantor. Pemeriksa ini tidak login sebagai
   * pengatur, jadi yang dibuktikan di sini adalah sisi ketikannya; perilaku
   * jeda/putarnya diuji terpisah dengan cookie pengatur.
   */
  const sebelumKetik = await run(
    `(() => { const i = document.querySelector('header input'); if (!i) return null;
       i.focus(); return i.value; })()`,
  );

  if (sebelumKetik === null) {
    console.log("  lewati  kotak pencarian tidak ditemukan");
  } else {
    await send(
      "Input.dispatchKeyEvent",
      {
        type: "keyDown",
        key: " ",
        code: "Space",
        text: " ",
        windowsVirtualKeyCode: 32,
      },
      sessionId,
    );
    await send(
      "Input.dispatchKeyEvent",
      { type: "keyUp", key: " ", code: "Space" },
      sessionId,
    );
    await sleep(800);

    const sesudahKetik = await run(
      `document.querySelector('header input').value`,
    );
    check(
      sesudahKetik === sebelumKetik + " ",
      "spasi masuk ke kotak pencarian, bukan membajak pemutaran",
      `"${sebelumKetik}" -> "${sesudahKetik}"`,
    );

    await run(`document.querySelector('header input').blur()`);
  }

  console.log("\n==> [5/6] HTML tidak boleh punya <form> bersarang");

  /*
   * <form> di dalam <form> itu HTML tidak sah.
   *
   * Browser merapikan pohonnya sendiri, hasilnya berbeda dari yang dirender
   * server, dan React melaporkannya sebagai error hidrasi — jauh dari tempat
   * penyebabnya. Itu baru saja terjadi: picker stiker punya form pencarian GIF
   * sendiri dan dirender di dalam form pengirim pesan chat.
   *
   * Panel chat dibuka dan picker-nya dinyalakan lebih dulu, karena form yang
   * bermasalah hanya ada saat picker terbuka — memeriksa halaman apa adanya
   * tidak akan menemukan apa pun.
   */
  await run(`(() => {
    const tab = [...document.querySelectorAll('button')]
      .find((b) => (b.getAttribute('title') || '') === 'Chat');
    if (tab) tab.click();
  })()`);
  await sleep(1200);

  await run(`(() => {
    const b = document.querySelector('[title="Emoji, stiker, GIF"]');
    if (b) b.click();
  })()`);
  await sleep(600);

  await run(`(() => {
    const gif = [...document.querySelectorAll('button')]
      .find((b) => b.textContent.trim() === 'GIF');
    if (gif) gif.click();
  })()`);
  await sleep(600);

  const formBersarang = await run(`(() => ({
    bersarang: document.querySelectorAll('form form').length,
    pickerTerbuka: Boolean(document.querySelector('[placeholder="Cari GIF..."]')),
  }))()`);

  check(
    formBersarang.pickerTerbuka,
    "picker GIF terbuka (tanpa ini pemeriksaannya hampa)",
    formBersarang.pickerTerbuka ? "" : "picker tidak terbuka",
  );
  check(
    formBersarang.bersarang === 0,
    "tidak ada <form> di dalam <form>",
    `${formBersarang.bersarang} form bersarang`,
  );

  console.log("\n==> [6/6] Tidak ada NotFoundError / insertBefore di konsol");
  const relevant = consoleErrors.filter((e) =>
    /insertBefore|NotFoundError|removeChild/i.test(String(e)),
  );
  check(
    relevant.length === 0,
    "konsol bersih dari error manipulasi DOM",
    relevant.length ? String(relevant[0]).split("\n")[0].slice(0, 140) : "",
  );
} catch (error) {
  console.error("\nGAGAL menjalankan pemeriksaan:", error.message);
  process.exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {}
  chrome.kill();
}

console.log("");
if (failures.length > 0) {
  console.error(`PEMERIKSAAN BROWSER GAGAL (${failures.length}):`);
  for (const f of failures) console.error("  - " + f);
  process.exitCode = 1;
} else if (process.exitCode !== 1) {
  console.log("SEMUA PEMERIKSAAN BROWSER LULUS");
}
