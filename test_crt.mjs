// Uji: node --test test_crt.mjs   (tanpa internet)
import test from "node:test";
import assert from "node:assert/strict";
import { runCrt } from "./crt_engine.js";
import { collect, buildMessage, describeLast, nextWake, pageLink, sendNtfy } from "./crt_notify.mjs";

const H = 3600000, M5 = 300000, T0 = Date.UTC(2026, 10, 24, 0, 0, 0);
const h1 = [{ t: T0, o: 100, h: 110, l: 100, c: 105 }];           // range H1 pertama: low 100, high 110
const bar = (n, o, h, l, c) => ({ t: T0 + H + n * M5, o, h, l, c }); // bar di jam ke-2 (range = H1 pertama)

test("LONG: sweep low + reclaim, konfirmasi, lalu TP1 -> TP2 -> TP3", () => {
  const k = [
    bar(0, 103, 104, 102, 103),
    bar(1, 102, 103, 98, 101),     // sweep: low 98 < 100, close 101 > 100
    bar(2, 101, 102.5, 100.5, 102),// konfirmasi: close 102 > high[1]=103? belum
    bar(3, 102, 104, 101.5, 103.5),// close 103.5 > high[1]=102.5 dan > open => sinyal, entry 103.5, SL 98, risiko 5.5
    bar(4, 103.5, 109.1, 103, 109), // TP1 = 109 -> hit
    bar(5, 109, 114.6, 108, 114),   // TP2 = 114.5 -> hit
    bar(6, 114, 120.1, 113, 120),   // TP3 = 120 -> hit
  ];
  const { events } = runCrt(k, h1, { mode: "pine" });
  const sig = events.filter((e) => e.type === "signal");
  assert.equal(sig.length, 1);
  assert.equal(sig[0].dir, 1); assert.equal(sig[0].ent, 103.5); assert.equal(sig[0].sl, 98);
  assert.deepEqual(sig[0].tp, [109, 114.5, 120]);
  assert.deepEqual(events.filter((e) => e.type === "hit").map((e) => e.name), ["TP1", "TP2", "TP3"]);
});

test("SHORT: sweep high + reclaim, lalu SL; stop dan target di bar sama dihitung SL", () => {
  const k = [
    bar(0, 107, 108, 106, 107),
    bar(1, 108, 112, 107, 109),    // sweep high: 112 > 110, close 109 < 110
    bar(2, 109, 109.5, 106, 106.5),// close < low[1]=107 dan < open => SHORT entry 106.5 SL 112 risiko 5.5
    bar(3, 106.5, 112.2, 100, 101),// kena SL 112 dan TP1 101 di bar sama -> SL
  ];
  const { events } = runCrt(k, h1);
  assert.equal(events[0].type, "signal"); assert.equal(events[0].dir, -1); assert.equal(events[0].sl, 112);
  assert.equal(events[1].name, "SL"); assert.equal(events.length, 2);
});

test("setup dibatalkan bila sisi lawan range tersentuh sebelum konfirmasi", () => {
  const k = [bar(0, 103, 104, 102, 103), bar(1, 102, 103, 98, 101), bar(2, 101, 111, 100.5, 101.5), bar(3, 101.5, 105, 101, 104)];
  assert.equal(runCrt(k, h1).events.length, 0);
});

test("setup kedaluwarsa setelah maxWait bar", () => {
  const k = [bar(0, 103, 104, 102, 103), bar(1, 102, 103, 98, 101)];
  for (let n = 2; n < 14; n++) k.push(bar(n, 101, 102, 100.5, 101.2 - (n % 2) * 0.2)); // tidak pernah konfirmasi
  k.push(bar(14, 101, 106, 100.8, 105));                                                 // konfirmasi terlambat (>8 bar)
  assert.equal(runCrt(k, h1).events.length, 0);
});

test("selama posisi aktif tidak ada sinyal baru", () => {
  const k = [
    bar(0, 103, 104, 102, 103), bar(1, 102, 103, 98, 101), bar(2, 101, 102.5, 100.5, 102), bar(3, 102, 104, 101.5, 103.5),
    bar(4, 103.5, 105, 99, 100.2),                  // sweep baru? low 99 < 100, close 100.2 > 100 (posisi masih aktif)
    bar(5, 100.2, 106, 100.1, 105.5),               // konfirmasi, tapi posisi aktif -> tidak ada sinyal kedua
  ];
  assert.equal(runCrt(k, h1).events.filter((e) => e.type === "signal").length, 1);
});

test("collect: segar dikirim sekali; TP hanya bila sinyal sudah dikirim; data lama tidak membanjiri", () => {
  const T = 5, now = Date.now(), t0 = now - 2 * M5;
  const sig = { type: "signal", t: t0, key: String(t0), dir: 1, ent: 1, sl: 0, risk: 1, tp: [2, 3, 4], R: [1, 2, 3], rangeLow: 0, rangeHigh: 5 };
  const hit = { type: "hit", t: now - M5, key: String(t0), dir: 1, name: "TP1", price: 2, ent: 1, sl: 0 };
  const st = { seen: {} };
  let ev = collect([sig, hit], "XAUUSD", T, st, now);
  assert.deepEqual(ev.map((x) => x.id.split("|")[1]), ["sig", "TP1"]);
  for (const x of ev) st.seen[x.id] = 1;
  assert.equal(collect([sig, hit], "XAUUSD", T, st, now).length, 0);
  assert.equal(collect([{ ...sig, t: now - 600 * M5, key: "old" }], "XAUUSD", T, { seen: {} }, now).length, 0);
  assert.equal(collect([hit], "XAUUSD", T, { seen: {} }, now).length, 0);   // TP tanpa sinyal terkirim: dilewati
});

test("isi pesan", () => {
  const sig = { type: "signal", dir: 1, ent: 103.5, sl: 98, risk: 5.5, tp: [109, 114.5, 120], R: [1, 2, 3], rangeLow: 100, rangeHigh: 110 };
  const m = buildMessage("XAUUSD", 5, sig);
  assert.match(m.title, /CRT XAUUSD M5 · LONG SNIPER @ 103.50/); assert.match(m.body, /TP3 120.00 \(3R\)/);
  const s = buildMessage("XAUUSD", 15, { type: "hit", dir: -1, name: "SL", price: 112, lastTp: { name: "TP1", price: 101 }, ent: 106.5 });
  assert.match(s.title, /SHORT SL HIT 112.00/); assert.match(s.body, /TP1 101.00/);
});

// ---- mode perbaikan (lihat README: "cancel" = bawaan app; "pine" = persis indikator Pine)
const failedReclaim = () => [
  bar(0, 103, 104, 102, 103),
  bar(1, 102, 103, 98, 101),        // sweep: low 98, close 101 (reclaim)
  bar(2, 101, 101.2, 97, 99),       // harga turun lagi menembus ekstrem sweep (97 < 98) dan close 99 < 100: reclaim gagal
  bar(3, 100.2, 102, 100.1, 101.5), // bounce: close 101.5 > high[1]=101.2 dan bullish
];
test("mode pine: tetap memberi sinyal walau ekstrem sweep sudah ditembus lagi (perilaku Pine)", () => {
  const sig = runCrt(failedReclaim(), h1, { mode: "pine" }).events.filter((e) => e.type === "signal");
  assert.equal(sig.length, 1); assert.equal(sig[0].sl, 98);
});
test("mode cancel (ketat, bukan lagi bawaan): setup batal bila ekstrem sweep ditembus lagi", () => {
  assert.equal(runCrt(failedReclaim(), h1, { mode: "cancel" }).events.length, 0);
});
test("mode extreme: SL di ekstrem terendah sejak sweep", () => {
  const sig = runCrt(failedReclaim(), h1, { mode: "extreme" }).events.filter((e) => e.type === "signal");
  assert.equal(sig.length, 1); assert.equal(sig[0].sl, 97);
});
test("SL di sisi salah hanya terjadi di mode pine; cancel membatalkan, extreme menggeser SL", () => {
  // entry 96 < SL 98 untuk LONG: hanya mungkin di mode pine
  const k = [bar(0, 103, 104, 102, 103), bar(1, 102, 103, 98, 101), bar(2, 95, 95.5, 94, 94.5), bar(3, 94.6, 96.2, 94.5, 96)];
  const pine = runCrt(k, h1, { mode: "pine" }).events.find((e) => e.type === "signal");
  assert.ok(pine && pine.sl >= pine.ent);
  assert.equal(runCrt(k, h1, { mode: "cancel" }).events.filter((e) => e.type === "signal").length, 0);
  const ext = runCrt(k, h1, { mode: "extreme" }).events.find((e) => e.type === "signal");   // SL pindah ke 94, sisi benar
  assert.ok(ext && ext.sl < ext.ent && ext.sl === 94);
});

// ---- data cadangan Yahoo (dengan fetch palsu, tanpa internet)
import { parseYahoo, loadPair, YAHOO_SYM, TD_SYM } from "./crt_engine.js";
const yahooJson = (n, T, now) => {
  const ts = [], o = [], h = [], l = [], c = [];
  for (let i = n; i >= 1; i--) { ts.push(Math.floor((now - i * T * 60000 - T * 60000) / 1000)); o.push(100); h.push(101); l.push(99); c.push(100.5); }
  ts.push(Math.floor((now - 60000) / 1000)); o.push(100); h.push(101); l.push(99); c.push(null); // candle berjalan, null
  return { chart: { result: [{ timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c }] } }] } };
};
test("parseYahoo: membuang candle null/berjalan dan menolak data kurang atau lama", () => {
  const now = Date.now();
  assert.equal(parseYahoo(yahooJson(40, 15, now), 15, now).length, 40);
  assert.throws(() => parseYahoo(yahooJson(10, 15, now), 15, now), /kurang/);
  assert.throws(() => parseYahoo(yahooJson(40, 15, now - 6 * 3600000), 15, now), /sudah lama/);
  assert.throws(() => parseYahoo({ chart: { result: null, error: { description: "No data" } } }, 15, now), /No data/);
});
test("loadPair: MT5 gagal -> pakai Yahoo; BACKUP off -> error; MT5 sehat -> tanpa cadangan", async () => {
  const realFetch = globalThis.fetch, now = Date.now();
  try {
    globalThis.fetch = async (u) => String(u).includes("yahoo")
      ? { ok: true, status: 200, json: async () => yahooJson(60, String(u).includes("interval=60m") ? 60 : 15, now) }
      : { ok: false, status: 404, json: async () => ({ error: "Belum ada data MT5" }) };
    const r = await loadPair("http://mt5.test", "XAUUSD", "15", 0, true);
    assert.match(r.b.name, /CADANGAN/); assert.match(r.note, /MT5 gagal/); assert.ok(r.b.k.length >= 30 && r.h.k.length >= 30);
    await assert.rejects(loadPair("http://mt5.test", "XAUUSD", "15", 0, false), /Belum ada data MT5/);
    await assert.rejects(loadPair("http://mt5.test", "EURUSD", "15", 0, true), /tidak didukung/);
  } finally { globalThis.fetch = realFetch; }
});
test("pesan memuat sumber hanya bila data cadangan", () => {
  const sig = { type: "signal", dir: 1, ent: 103.5, sl: 98, risk: 5.5, tp: [109, 114.5, 120], R: [1, 2, 3], rangeLow: 100, rangeHigh: 110 };
  assert.match(buildMessage("XAUUSD", 15, sig, "Yahoo XAUUSD=X (CADANGAN, harga bisa beda dari broker)").body, /Sumber: Yahoo/);
  assert.doesNotMatch(buildMessage("XAUUSD", 15, sig, "MT5 Broker").body, /Sumber/);
});

test("Yahoo: '=' dikirim apa adanya (bukan %3D) dan jatuh ke GC=F bila XAUUSD=X gagal, satu simbol untuk TF dan H1", async () => {
  const realFetch = globalThis.fetch, now = Date.now(), urls = [];
  try {
    globalThis.fetch = async (u) => {
      u = String(u); urls.push(u);
      if (!u.includes("yahoo")) return { ok: false, status: 404, json: async () => ({ error: "Belum ada data MT5" }) };
      if (u.includes("XAUUSD=X")) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => yahooJson(60, u.includes("interval=60m") ? 60 : 15, now) };
    };
    const r = await loadPair("http://mt5.test", "XAUUSD", "15", 0, true);
    assert.match(r.b.name, /GC=F/); assert.match(r.b.name, /futures/); assert.match(r.h.name, /GC=F/);
    assert.match(r.note, /simbol dilewati: Yahoo XAUUSD=X: HTTP 404/);
    const y = urls.filter((u) => u.includes("yahoo"));
    assert.ok(y.every((u) => !u.includes("%3D")));
    assert.ok(y.some((u) => u.includes("/chart/XAUUSD=X?")) && y.some((u) => u.includes("/chart/GC=F?")));
  } finally { globalThis.fetch = realFetch; }
});

// ---- v6: Twelve Data sebagai cadangan pertama (fetch palsu, tanpa internet)
import { parseTwelve, loadTwelve } from "./crt_engine.js";
const tdJson = (n, T, now) => ({ status: "ok", values: Array.from({ length: n }, (_, i) => {   // urutan DESC seperti default API; i=0 = candle yang sedang berjalan
  const tt = Math.floor(now / (T * 60000)) * T * 60000 - i * T * 60000;
  return { datetime: new Date(tt).toISOString().slice(0, 19).replace("T", " "), open: "100", high: "101", low: "99", close: "100.5" };
}) });
test("parseTwelve: urut naik, buang candle berjalan, tolak data kurang/lama/error", () => {
  const now = Date.now(), k = parseTwelve(tdJson(60, 15, now), 15, now);
  assert.equal(k.length, 59);                                   // candle berjalan (open = sekarang) dibuang
  assert.ok(k.every((x, i) => i === 0 || x.t > k[i - 1].t));
  assert.ok(k[k.length - 1].t + 15 * 60000 <= now);
  assert.throws(() => parseTwelve(tdJson(10, 15, now), 15, now), /kurang/);
  assert.throws(() => parseTwelve(tdJson(60, 15, now - 6 * 3600000), 15, now), /sudah lama/);
  assert.throws(() => parseTwelve({ status: "error", code: 429, message: "run out of API credits" }, 15, now), /run out of API credits/);
});
const tdFetch = (calls, now, { failTd = false } = {}) => async (u) => {
  u = String(u); calls.push(u);
  if (u.includes("twelvedata")) return failTd ? { ok: true, status: 200, json: async () => ({ status: "error", code: 401, message: "**apikey** parameter is incorrect" }) }
    : { ok: true, status: 200, json: async () => tdJson(80, u.includes("interval=1h") ? 60 : u.includes("interval=30min") ? 30 : 15, now) };
  if (u.includes("yahoo")) return { ok: true, status: 200, json: async () => yahooJson(60, u.includes("interval=60m") ? 60 : 15, now) };
  return { ok: false, status: 404, json: async () => ({ error: "Belum ada data MT5" }) };
};
test("loadPair: MT5 gagal -> Twelve Data dulu (Yahoo tidak disentuh), kunci tidak bocor, H1 di-cache antar target", async () => {
  const realFetch = globalThis.fetch, now = Date.now(), calls = [];
  try {
    globalThis.fetch = tdFetch(calls, now);
    const budget = { n: 0, max: 10, use() { if (this.n >= this.max) return false; this.n++; return true; } };
    const opts = { tdKey: "SECRETKEY123", budget, cache: new Map() };
    const r = await loadPair("http://mt5.test", "XAUUSD", "30", 0, true, opts);
    assert.match(r.b.name, /Twelve Data XAU\/USD.*CADANGAN/); assert.match(r.note, /Twelve Data/); assert.ok(!JSON.stringify(r.note).includes("SECRETKEY123"));
    assert.ok(r.b.k.length >= 30 && r.h.k.length >= 30);
    assert.equal(calls.filter((u) => u.includes("yahoo")).length, 0);
    const r2 = await loadPair("http://mt5.test", "XAUUSD", "60", 0, true, opts);   // H1 sudah di-cache, TF 60 = H1: tanpa permintaan baru
    assert.ok(r2.b.k.length >= 30);
    assert.equal(calls.filter((u) => u.includes("twelvedata")).length, 2);
    assert.equal(budget.n, 2);
  } finally { globalThis.fetch = realFetch; }
});
test("loadPair: Twelve Data error atau jatah habis -> jatuh ke Yahoo; kunci disamarkan di pesan error", async () => {
  let calls = [];
  const realFetch = globalThis.fetch, now = Date.now();
  try {
    globalThis.fetch = tdFetch(calls, now, { failTd: true });
    let r = await loadPair("http://mt5.test", "XAUUSD", "15", 0, true, { tdKey: "SECRETKEY123" });
    assert.match(r.b.name, /Yahoo/); assert.match(r.note, /simbol dilewati: Twelve Data: \*\*apikey\*\*/);
    calls = []; globalThis.fetch = tdFetch(calls, now);
    r = await loadPair("http://mt5.test", "XAUUSD", "15", 0, true, { tdKey: "K", budget: { n: 700, max: 700, use: () => false } });
    assert.match(r.b.name, /Yahoo/); assert.match(r.note, /jatah harian Twelve Data habis/);
    assert.equal(calls.filter((u) => u.includes("twelvedata")).length, 0);
    await assert.rejects(loadPair("http://mt5.test", "XAUUSD", "15", 0, false, { tdKey: "K" }), /Belum ada data MT5/);   // BACKUP off: tidak ada cadangan sama sekali
  } finally { globalThis.fetch = realFetch; }
});
test("loadTwelve: pesan error tidak memuat kunci API", async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("boom apikey=SECRETKEY123 gagal"); };
    await assert.rejects(loadTwelve("XAU/USD", "15", "SECRETKEY123"), (e) => !e.message.includes("SECRETKEY123") && /boom/.test(e.message));
  } finally { globalThis.fetch = realFetch; }
});
test("pesan memuat sumber Twelve Data sebagai cadangan", () => {
  const sig = { type: "signal", dir: 1, ent: 103.5, sl: 98, risk: 5.5, tp: [109, 114.5, 120], R: [1, 2, 3], rangeLow: 100, rangeHigh: 110 };
  assert.match(buildMessage("XAUUSD", 30, sig, "Twelve Data XAU/USD (CADANGAN spot, harga dekat broker tetapi bisa beda sedikit)").body, /Sumber: Twelve Data/);
});

// ---- v8: cadangan hemat jatah (sekali per candle baru, H1 disimpan di state) + simbol huruf besar
test("cadangan Twelve Data: diambil sekali per candle, H1 dipakai ulang dari state, TF lain tetap jalan", async () => {
  const realFetch = globalThis.fetch, now = Date.now(), calls = [];
  try {
    globalThis.fetch = tdFetch(calls, now);
    const tdState = { last: {}, h1: null }, td = () => calls.filter((u) => u.includes("twelvedata")).length;
    const mk = () => ({ tdKey: "K", cache: new Map(), tdState, now });
    const r1 = await loadPair("http://mt5.test", "XAUUSD", "15", 0, true, mk());
    assert.ok(r1.b && !r1.skip); assert.equal(td(), 2);                       // M15 + H1
    const r2 = await loadPair("http://mt5.test", "XAUUSD", "15", 0, true, mk());
    assert.equal(r2.skip, true); assert.equal(td(), 2);                       // candle M15 yang sama: dilewati, 0 permintaan
    const r3 = await loadPair("http://mt5.test", "XAUUSD", "30", 0, true, mk());
    assert.ok(r3.b && r3.h.k.length >= 30); assert.equal(td(), 3);            // hanya M30, H1 dari state
    const r4 = await loadPair("http://mt5.test", "XAUUSD", "60", 0, true, mk());
    assert.ok(r4.b); assert.equal(td(), 3);                                   // H1 dari state: 0 permintaan
    assert.ok(JSON.stringify(tdState).length < 60000);
  } finally { globalThis.fetch = realFetch; }
});
test("TARGETS huruf kecil diubah jadi huruf besar", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("./crt_notify.mjs", import.meta.url), "utf8");
  assert.match(src, /toUpperCase\(\)/);
});

// ---- v11: nomor versi harus sama di mesin, halaman web, dan BACA_DULU
import fs from "node:fs";
import { VERSION } from "./crt_engine.js";
test("nomor versi sama di crt_engine.js, index.html, BACA_DULU.txt, HANDOFF_CRT.md", () => {
  const rd = (f) => fs.readFileSync(new URL("./" + f, import.meta.url), "utf8");
  assert.match(VERSION, /^v\d+$/);
  assert.equal(rd("index.html").match(/const PAGE_VERSION = "([^"]+)"/)[1], VERSION);
  assert.ok(rd("BACA_DULU.txt").startsWith("CRT SNIPER " + VERSION));
  assert.match(rd("HANDOFF_CRT.md"), new RegExp("\\(" + VERSION + ","));
});

test("index.html memuat mesin dengan alamat berversi (anti-cache)", () => {
  const src = fs.readFileSync(new URL("./index.html", import.meta.url), "utf8");
  assert.match(src, /await import\("\.\/crt_engine\.js\?v=" \+ PAGE_VERSION\)/);
});

// ---- v14: mode loop (tidak bergantung pada ketepatan cron GitHub) + diagnosis
test("nextWake: setelah candle diproses tunggu candle berikutnya tutup + jeda; belum diproses coba lagi", () => {
  const m = 60000, b15 = 1000;                               // bucket M15 ke-1000
  const now = b15 * 15 * m + 5 * m;                          // 5 menit setelah candle M15 tutup
  assert.equal(nextWake(now, [{ T: 15, done: b15 }], { lagMs: 40000, retryMs: 40000 }), (b15 + 1) * 15 * m + 40000);
  assert.equal(nextWake(now, [{ T: 15, done: b15 - 1 }], { lagMs: 40000, retryMs: 40000 }), now + 40000);   // belum diproses: ulangi
  // beberapa TF: ambil yang paling cepat (M5 tutup lebih dulu daripada M15)
  const w = nextWake(now, [{ T: 15, done: b15 }, { T: 5, done: Math.floor(now / (5 * m)) }], { lagMs: 40000 });
  assert.equal(w, (Math.floor(now / (5 * m)) + 1) * 5 * m + 40000);
});

test("describeLast menjelaskan status sinyal terakhir (kenapa ada / tidak ada notifikasi)", () => {
  const T = 15, ms = T * 60000, t = Date.UTC(2026, 11, 3, 12, 0), closeT = t + ms;
  const ev = [{ type: "signal", dir: -1, t, key: String(t) }];
  const id = `XAUUSD:${T}:${t}|sig`;
  assert.match(describeLast([], "XAUUSD", T, { seen: {} }, closeT), /belum ada/);
  assert.match(describeLast(ev, "XAUUSD", T, { seen: { [id]: 1 } }, closeT + 8 * 60000), /SELL.*8 mnt lalu.*sudah terkirim/);
  assert.match(describeLast(ev, "XAUUSD", T, { seen: {} }, closeT + 90 * 60000), /TIDAK dikirim.*90 mnt.*batas 60/);
  assert.match(describeLast(ev, "XAUUSD", T, { seen: {} }, closeT + 5 * 60000), /BELUM terkirim/);
});

test("workflow: jadwal tidak di :00/:15/:30/:45, loop untuk run terjadwal, upload mengambil alih", () => {
  const y = fs.readFileSync(new URL("./crt-notify.yml", import.meta.url), "utf8");
  const cron = y.match(/cron:\s*"([^"]+)"/)[1].split(" ")[0];
  const mins = new Set();
  const m = cron.match(/^(\d+)-(\d+)\/(\d+)$/);
  assert.ok(m, "format cron menit a-b/n");
  for (let x = +m[1]; x <= +m[2]; x += +m[3]) mins.add(x);
  for (const x of mins) assert.notEqual(x % 15, 0, "menit " + x + " bentrok dengan jam sibuk GitHub");
  assert.match(y, /LOOP_MIN:.*schedule/);
  assert.match(y, /cancel-in-progress:\s*\$\{\{[^}]*github\.event_name == 'push'/);   // upload/Run manual mengambil alih; run yang menyambung diri (loop=true) dan jadwal tidak
  assert.match(y, /timeout-minutes:\s*58/);
  assert.match(y, /if: always\(\)/);
});

// ---- v16: pair NAS100
test("NAS100: MT5 memakai kunci NASDAQ (bisa ditimpa mt5Map); MT5 gagal -> Yahoo NQ=F (^NDX tidak dipakai), Twelve Data tidak disentuh", async () => {
  const realFetch = globalThis.fetch, now = Date.now(), urls = [];
  try {
    globalThis.fetch = async (u) => {
      u = String(u); urls.push(u);
      if (!u.includes("yahoo")) return { ok: false, status: 404, json: async () => ({ error: "Belum ada data MT5" }) };
      return { ok: true, status: 200, json: async () => yahooJson(60, u.includes("interval=60m") ? 60 : 15, now) };
    };
    const r = await loadPair("http://mt5.test", "NAS100", "15", 0, true, { tdKey: "K", tdSym: "XAU/USD", mt5Map: { NAS100: "USTEC" } });
    assert.match(r.b.name, /NQ=F/); assert.match(r.h.name, /NQ=F/);
    assert.ok(urls.some((u) => u.includes("symbol=USTEC&")), "mt5Map menimpa kunci bawaan");
    assert.ok(urls.every((u) => !u.includes("twelvedata")), "Twelve Data tidak dipakai untuk NAS100 (TD_SYMBOL hanya untuk emas)");
    assert.ok(urls.every((u) => !u.includes("%5ENDX") && !u.includes("^NDX")));
  } finally { globalThis.fetch = realFetch; }
});

test("NAS100: tanpa mt5Map kunci ke aplikasi = NASDAQ (sesuai EA SinyalMT5); XAUUSD tetap XAUUSD", async () => {
  const realFetch = globalThis.fetch, urls = [];
  try {
    globalThis.fetch = async (u) => { urls.push(String(u)); return { ok: false, status: 404, json: async () => ({ error: "Belum ada data MT5" }) }; };
    await assert.rejects(loadPair("http://mt5.test", "NAS100", "15", 0, false, { mt5Map: { XAUUSD: "GOLD" } }), /Belum ada data MT5/);
    assert.ok(urls.some((u) => u.includes("symbol=NASDAQ&")) && urls.every((u) => !u.includes("symbol=NAS100&")));
    urls.length = 0;
    await assert.rejects(loadPair("http://mt5.test", "XAUUSD", "15", 0, false, { mt5Map: { XAUUSD: "GOLD" } }), /Belum ada data MT5/);
    assert.ok(urls.some((u) => u.includes("symbol=GOLD&")));
  } finally { globalThis.fetch = realFetch; }
});

test("NAS100: target bawaan notifier, MT5_MAP di workflow, pilihan pair di halaman web", () => {
  const rd = (f) => fs.readFileSync(new URL("./" + f, import.meta.url), "utf8");
  assert.match(rd("crt_notify.mjs"), /NAS100:5,NAS100:15,NAS100:30,NAS100:60/);
  assert.match(rd("crt-notify.yml"), /MT5_MAP: \$\{\{ vars\.MT5_MAP \}\}/);
  assert.match(rd("index.html"), /id="syms"/);
  assert.match(rd("index.html"), /"NASDAQ"/);
});

// ---- v20: pair BTCUSD
test("BTCUSD: MT5 memakai kunci BTCUSD apa adanya; MT5 gagal -> Yahoo BTC-USD, Twelve Data tidak disentuh", async () => {
  const realFetch = globalThis.fetch, now = Date.now(), urls = [];
  try {
    globalThis.fetch = async (u) => {
      u = String(u); urls.push(u);
      if (!u.includes("yahoo")) return { ok: false, status: 404, json: async () => ({ error: "Belum ada data MT5" }) };
      return { ok: true, status: 200, json: async () => yahooJson(60, u.includes("interval=60m") ? 60 : 15, now) };
    };
    const r = await loadPair("http://mt5.test", "BTCUSD", "15", 0, true, { tdKey: "K", tdSym: "XAU/USD" });
    assert.match(r.b.name, /BTC-USD/); assert.match(r.h.name, /BTC-USD/);
    assert.ok(urls.some((u) => u.includes("symbol=BTCUSD&")), "kunci ke aplikasi sinyal = BTCUSD");
    assert.ok(urls.every((u) => !u.includes("twelvedata")), "Twelve Data tidak dipakai untuk BTCUSD (TD_SYMBOL hanya untuk emas)");
    assert.ok(YAHOO_SYM.BTCUSD.length === 1 && !("BTCUSD" in TD_SYM));
  } finally { globalThis.fetch = realFetch; }
});

test("BTCUSD: target bawaan notifier, pilihan pair di halaman web, versi sinkron v35", () => {
  const rd = (f) => fs.readFileSync(new URL("./" + f, import.meta.url), "utf8");
  assert.match(rd("crt_notify.mjs"), /BTCUSD:5,BTCUSD:15,BTCUSD:30,BTCUSD:60/);
  assert.match(rd("index.html"), /\["BTCUSD", "BTCUSD", "BTCUSD"\]/);
  assert.equal(VERSION, "v35");
  assert.match(rd("index.html"), /const PAGE_VERSION = "v35"/);
});

// ---- v19: sinyal yang baru terlihat setelah selesai tidak dikirim; sinyal telat diberi tanda
test("collect: sinyal yang sudah kena SL/TP3 saat pertama terlihat tidak dikirim (entry+SL tidak datang bersamaan)", () => {
  const T = 30, ms = T * 60000, now = Date.now(), t0 = now - 3 * ms;
  const sig = { type: "signal", t: t0, key: "k1", dir: -1, ent: 10, sl: 12, risk: 2, tp: [8, 6, 4], R: [1, 2, 3], rangeLow: 0, rangeHigh: 5 };
  const sl = { type: "hit", t: t0 + ms, key: "k1", dir: -1, name: "SL", price: 12, ent: 10, sl: 12 };
  const ev = collect([sig, sl], "XAUUSD", T, { seen: {} }, now);
  assert.equal(ev.length, 0); assert.equal(ev.skipped, 1);
  const tp1 = { ...sl, name: "TP1", price: 8 };                       // belum selesai: tetap dikirim
  assert.equal(collect([sig, tp1], "XAUUSD", T, { seen: {} }, now).length, 2);
  const st = { seen: { "XAUUSD:30:k1|sig": 1 } };                      // sinyal sudah terkirim tepat waktu: SL tetap dikirim
  assert.deepEqual(collect([sig, sl], "XAUUSD", T, st, now).map((x) => x.id.split("|")[1]), ["SL"]);
});
test("collect: sinyal telat ditandai (late), sinyal tepat waktu tidak", () => {
  const T = 30, ms = T * 60000, now = Date.now();
  const mk = (age, key) => ({ type: "signal", t: now - age * 60000 - ms, key, dir: 1, ent: 1, sl: 0, risk: 1, tp: [2, 3, 4], R: [1, 2, 3], rangeLow: 0, rangeHigh: 5 });
  assert.equal(collect([mk(1, "a")], "XAUUSD", T, { seen: {} }, now)[0].late, 0);
  assert.equal(collect([mk(40, "b")], "XAUUSD", T, { seen: {} }, now)[0].late, 40);
});

// ---- v21: rantai run menyambung dirinya sendiri (tidak lagi bergantung pada jadwal cron GitHub)
test("workflow v21: run menyambung run berikutnya lewat workflow_dispatch loop=true", () => {
  const y = fs.readFileSync(new URL("./crt-notify.yml", import.meta.url), "utf8");
  assert.match(y, /workflow_dispatch:[^\n]*\n\s+inputs:\s*\n\s+loop:/);                    // input loop
  assert.match(y, /actions:\s*write/);                                                      // izin memicu workflow
  assert.match(y, /gh workflow run crt-notify\.yml[^\n]*-f loop=true/);
  assert.match(y, /if: always\(\) && !cancelled\(\)[^\n]*\(vars\.LOOP_MIN \|\| '50'\) != '0'/);   // LOOP_MIN=0 mematikan rantai; variabel kosong/terhapus = tetap menyambung (GitHub menganggap kosong = 0, jadi tanpa '|| 50' rantai putus)
  assert.match(y, /LOOP_MIN:[^\n]*schedule[^\n]*inputs\.loop == 'true'|LOOP_MIN:[^\n]*inputs\.loop == 'true'[^\n]*schedule/);
  // run yang menyambung diri tidak boleh membatalkan run yang sedang jalan; upload dan Run manual boleh
  const m = y.match(/cancel-in-progress:\s*\$\{\{([^}]*)\}\}/)[1];
  const ev = (event, loop) => new Function("github", "inputs", "return " + m)({ event_name: event }, { loop });
  assert.equal(ev("push"), true); assert.equal(ev("schedule"), false);
  assert.equal(ev("workflow_dispatch", "false"), true); assert.equal(ev("workflow_dispatch", "true"), false);
  // langkah menyambung berada SETELAH langkah simpan penanda
  assert.ok(y.indexOf("Simpan penanda") < y.indexOf("Sambung run berikutnya"));
});

// ---- v21 rev2: file workflow tidak boleh rusak saat ditempel/diunggah (kasus nyata: baris LOOP_MIN terpotong, "expression is not closed")
test("workflow rev2: setiap ${{ ditutup }} di baris yang sama, tanpa CRLF, tanpa karakter non-ASCII", () => {
  const y = fs.readFileSync(new URL("./crt-notify.yml", import.meta.url), "utf8");
  assert.ok(!y.includes("\r"), "tidak boleh ada CRLF");
  assert.ok(!/[^\x00-\x7F]/.test(y), "tidak boleh ada karakter non-ASCII");
  y.split("\n").forEach((l, i) => assert.equal(l.split("${{").length, l.split("}}").length, `baris ${i + 1}: \${{ dan }} tidak berpasangan`));
  const loop = y.split("\n").find((l) => /^\s+LOOP_MIN:/.test(l));
  assert.ok(loop.trimEnd().endsWith("}}"), "baris LOOP_MIN harus berakhir dengan }}");
});
test("workflow rev2: LOOP_LAG_S dan LOOP_RETRY_S diteruskan ke notifier; variabel kosong = bawaan kode", () => {
  const y = fs.readFileSync(new URL("./crt-notify.yml", import.meta.url), "utf8");
  assert.match(y, /LOOP_LAG_S: \$\{\{ vars\.LOOP_LAG_S \}\}/);
  assert.match(y, /LOOP_RETRY_S: \$\{\{ vars\.LOOP_RETRY_S \}\}/);
  const n = fs.readFileSync(new URL("./crt_notify.mjs", import.meta.url), "utf8");
  assert.match(n, /process\.env\.LOOP_LAG_S \|\| 40/);     // string kosong -> 40 detik
  assert.match(n, /process\.env\.LOOP_RETRY_S \|\| 40/);
});


// ---- v23: aturan "tv" (bawaan) = indikator TradingView/Vela; sumber Coinbase untuk BTCUSD
test("v25: mode bawaan = pine: sinyal tetap keluar setelah breakout lalu reversal (seperti TradingView); mode cancel membatalkannya", () => {
  // range H1 sebelumnya: high 104, low 98.
  // bar1 = sweep high (high 105 > 104, tutup 103.5 < 104)  -> ekstrem 105
  // bar2 = breakout: high 105.5 (> ekstrem 105) dan TUTUP 104.5 di atas range, jadi BUKAN sweep baru
  // bar3 = bearish, tutup 102.2 di bawah low bar2 (103) dan high 103.9 tidak menembus range -> konfirmasi SELL
  const h1x = [{ t: 0, o: 100, h: 104, l: 98, c: 101 }];
  const bars = [
    { t: 3600000, o: 100, h: 100.5, l: 99.5, c: 100 },
    { t: 3600000 + 900000, o: 103, h: 105, l: 102.5, c: 103.5 },
    { t: 3600000 + 1800000, o: 103.5, h: 105.5, l: 103, c: 104.5 },
    { t: 3600000 + 2700000, o: 103.6, h: 103.9, l: 102, c: 102.2 },
  ];
  const sg = (mode) => runCrt(bars, h1x, mode ? { mode } : {}).events.filter((e) => e.type === "signal");
  const tv = sg();                                                       // bawaan = pine
  assert.equal(tv.length, 1); assert.equal(tv[0].dir, -1); assert.equal(tv[0].sl, 105); assert.ok(tv[0].sl > tv[0].ent);
  assert.equal(sg("cancel").length, 0);
  assert.equal(sg("pine").length, 1);
});
test("v25: tv memberi lebih banyak sinyal daripada cancel, dan tidak pernah SL di sisi salah", () => {
  const rows = []; let px = 100, seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) { const o = px, c = o + (rnd() - 0.5) * 2, h = Math.max(o, c) + rnd(), l = Math.min(o, c) - rnd(); rows.push({ t: i * 900000, o, h, l, c }); px = c; }
  const h1 = []; for (let i = 0; i < rows.length; i += 4) { const g = rows.slice(i, i + 4); h1.push({ t: g[0].t, o: g[0].o, h: Math.max(...g.map((x) => x.h)), l: Math.min(...g.map((x) => x.l)), c: g[g.length - 1].c }); }
  const n = (mode) => runCrt(rows, h1, mode ? { mode } : {}).events.filter((e) => e.type === "signal");
  const tv = n("tv"), cancel = n("cancel"), pine = n();
  assert.ok(tv.length >= cancel.length && tv.length > 0, `tv ${tv.length} cancel ${cancel.length}`);
  assert.ok(tv.every((e) => (e.dir === 1 ? e.sl < e.ent : e.sl > e.ent)));
  assert.ok(pine.length >= tv.length);
});

test("v25: tanpa tombol aturan/sumber data tambahan; data hanya dari MT5; workflow meneruskan CRT_MODE", () => {
  const rd = (f) => fs.readFileSync(new URL("./" + f, import.meta.url), "utf8");
  const html = rd("index.html"), yml = rd("crt-notify.yml");
  assert.doesNotMatch(html, /id="modes"/); assert.doesNotMatch(html, /id="srcs"/); assert.doesNotMatch(html, /Coinbase/);
  assert.equal((html.match(/id="syms"/g) || []).length, 1); assert.equal((html.match(/id="tabs"/g) || []).length, 1);   // v31: tetap hanya satu baris pair dan satu baris timeframe
  assert.doesNotMatch(rd("crt_engine.js"), /api\.exchange\.coinbase/);
  assert.match(yml, /CRT_MODE: \$\{\{ vars\.CRT_MODE \}\}/); assert.match(rd("crt_notify.mjs"), /process\.env\.CRT_MODE/);
});

test("v25: mode bawaan = pine persis indikator; sinyal dengan SL terlewati tetap keluar tetapi bertanda bad; notifikasi memberi peringatan", () => {
  // LONG: sweep low (ekstrem 98) lalu harga TURUN lagi ke 94 (tanpa reclaim), bounce menutup 96 di atas high bar sebelumnya: entry 96 < SL 98
  const h1x = [{ t: 0, o: 103, h: 104, l: 100, c: 102 }];
  const T1 = 3600000, m15 = 900000;
  const bars = [
    { t: T1, o: 101, h: 102, l: 100.5, c: 101.5 },
    { t: T1 + m15, o: 101, h: 101.5, l: 98, c: 100.8 },          // sweep low: low 98 < 100, tutup 100.8 > 100 (ekstrem 98)
    { t: T1 + 2 * m15, o: 95, h: 95.5, l: 94, c: 94.5 },         // turun lagi jauh di bawah ekstrem
    { t: T1 + 3 * m15, o: 94.6, h: 96.2, l: 94.5, c: 96 },       // bullish, tutup 96 > high bar sebelumnya 95.5
  ];
  const sg = (mode) => runCrt(bars, h1x, mode ? { mode } : {}).events.filter((e) => e.type === "signal");
  const d = sg();
  assert.equal(d.length, 1); assert.equal(d[0].bad, true); assert.ok(d[0].sl > d[0].ent);
  assert.equal(sg("pine").length, 1);
  assert.equal(sg("tv").length, 0); assert.equal(sg("cancel").length, 0);
  const m = buildMessage("BTCUSD", 15, d[0]);
  assert.match(m.title, /^⚠ /); assert.match(m.body, /SL SUDAH TERLEWATI/); assert.equal(m.priority, 3);
  const ok = runCrt([
    { t: T1, o: 101, h: 102, l: 100.5, c: 101.5 },
    { t: T1 + m15, o: 101, h: 101.5, l: 98, c: 100.8 },
    { t: T1 + 2 * m15, o: 100.8, h: 102.5, l: 100.6, c: 102.2 },
  ], h1x, {}).events.find((e) => e.type === "signal");
  assert.ok(ok && ok.bad === false); assert.doesNotMatch(buildMessage("BTCUSD", 15, ok).body, /TERLEWATI/);
});

test("v26: ketuk notifikasi membuka halaman CRT di pair dan timeframe sinyal (tautan klik ntfy)", async () => {
  const keep = { PAGE_URL: process.env.PAGE_URL, GR: process.env.GITHUB_REPOSITORY, T: process.env.CRT_NTFY_TOPIC, D: process.env.DRY_RUN }, realFetch = globalThis.fetch;
  try {
    delete process.env.PAGE_URL; process.env.GITHUB_REPOSITORY = "yugeng88/CRT-XAU-NAS";
    assert.equal(pageLink("BTCUSD", 15), "https://yugeng88.github.io/CRT-XAU-NAS/?s=BTCUSD&tf=15");
    assert.equal(pageLink("XAUUSD", "60"), "https://yugeng88.github.io/CRT-XAU-NAS/?s=XAUUSD&tf=60");
    const sig = { type: "signal", dir: -1, ent: 100, sl: 105, risk: 5, tp: [95, 90, 85], R: [1, 2, 3], rangeLow: 98, rangeHigh: 104, bad: false };
    assert.equal(buildMessage("BTCUSD", 15, sig).click, "https://yugeng88.github.io/CRT-XAU-NAS/?s=BTCUSD&tf=15");
    assert.equal(buildMessage("NAS100", 5, { type: "hit", name: "SL", dir: -1, price: 105, ent: 100, sl: 105, lastTp: null }).click, "https://yugeng88.github.io/CRT-XAU-NAS/?s=NAS100&tf=5");
    process.env.PAGE_URL = "https://contoh.test/app/";
    assert.equal(pageLink("BTCUSD", 30), "https://contoh.test/app/?s=BTCUSD&tf=30");
    delete process.env.PAGE_URL; delete process.env.GITHUB_REPOSITORY;
    assert.equal(pageLink("BTCUSD", 15), ""); assert.equal("click" in buildMessage("BTCUSD", 15, sig), false);
    // isi permintaan ke ntfy memuat "click"
    process.env.GITHUB_REPOSITORY = "yugeng88/CRT-XAU-NAS"; process.env.CRT_NTFY_TOPIC = "t"; delete process.env.DRY_RUN;
    let body; globalThis.fetch = async (_u, o) => { body = JSON.parse(o.body); return { ok: true, status: 200, text: async () => "" }; };
    const r = await sendNtfy(buildMessage("BTCUSD", 15, sig));
    assert.equal(r.ok, true); assert.equal(body.click, "https://yugeng88.github.io/CRT-XAU-NAS/?s=BTCUSD&tf=15"); assert.equal(body.topic, "t");
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of [["PAGE_URL", keep.PAGE_URL], ["GITHUB_REPOSITORY", keep.GR], ["CRT_NTFY_TOPIC", keep.T], ["DRY_RUN", keep.D]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  const html = fs.readFileSync(new URL("./index.html", import.meta.url), "utf8");
  assert.match(html, /QS\.get\("s"\)/); assert.match(html, /QS\.get\("tf"\)/); assert.doesNotMatch(html, /id="modes"/);   // hanya membaca tautan, tidak menambah tombol
});

// ---- v27: sesi pasar + keramaian (WIB dan UTC terpisah) untuk XAUUSD, NAS100, BTCUSD
import { sessionAt, hourProfile, busyLabel, sessionLines } from "./crt_engine.js";
const utc = (iso) => Date.parse(iso), hh = (t) => new Date(t).toISOString().slice(11, 16);
const mkH1 = (pairBase, hotHour, days = 20) => {   // H1 sintetis: jam hotHour (UTC) rentangnya 2x, jam 03 UTC 0,3x, jam lain 1x
  const out = [], t0 = Date.UTC(2026, 10, 1);
  for (let d = 0; d < days; d++) for (let j = 0; j < 24; j++) { const r = j === hotHour ? 2 : j === 3 ? 0.3 : 1; out.push({ t: t0 + (d * 24 + j) * H, o: pairBase, h: pairBase + r, l: pairBase - r, c: pairBase }); }
  return out;
};
test("v27: sesi musim dingin (Des): London+NY 13:00-16:00 UTC = 20:00-23:00 WIB; urutan Asia > London > London+NY > NY", () => {
  const at = (z) => sessionAt(utc(z));
  assert.deepEqual([at("2026-12-14T02:00:00Z").name, at("2026-12-14T09:00:00Z").name, at("2026-12-14T13:30:00Z").name, at("2026-12-14T18:00:00Z").name], ["Asia", "London", "London+NY", "NY"]);
  const s = at("2026-12-14T13:30:00Z"); assert.equal(hh(s.start), "13:00"); assert.equal(hh(s.end), "16:00"); assert.equal(s.next, "NY");
  const a = at("2026-12-14T02:00:00Z"); assert.equal(hh(a.start), "22:00"); assert.equal(hh(a.end), "08:00"); assert.equal(a.next, "London");   // Asia melintasi tengah malam UTC
});
test("v27: sesi musim panas (Jul): geser 1 jam di London dan NY (London+NY 12:00-15:00 UTC)", () => {
  const s = sessionAt(utc("2026-07-14T13:30:00Z")); assert.equal(s.name, "London+NY"); assert.equal(hh(s.start), "12:00"); assert.equal(hh(s.end), "15:00");
  assert.equal(sessionAt(utc("2026-07-14T07:30:00Z")).name, "London");    // London buka 07:00 UTC saat BST
  assert.equal(sessionAt(utc("2026-07-14T06:59:00Z")).name, "Asia");
});
test("v27: tiap menit dalam setahun punya satu sesi, dan end > start > t-24 jam (tidak ada celah)", () => {
  for (let t = utc("2026-01-01T00:00:00Z"); t < utc("2027-01-01T00:00:00Z"); t += 37 * 60000) {
    const s = sessionAt(t); assert.ok(["Asia", "London", "London+NY", "NY"].includes(s.name)); assert.ok(s.start <= t && t < s.end && s.end - s.start <= 12 * H, new Date(t).toISOString());
  }
});
test("v27: hourProfile + busyLabel: jam ramai >= 1,2x, sepi <= 0,8x, jam dengan data < 8 candle = null", () => {
  const p = hourProfile(mkH1(100, 14));
  assert.ok(p.ratio[14] > 1.2 && p.ratio[3] < 1); assert.equal(busyLabel(p.ratio[14]), "RAMAI"); assert.equal(busyLabel(0.7), "SEPI"); assert.equal(busyLabel(1), "NORMAL"); assert.equal(busyLabel(null), null);
  assert.equal(hourProfile(mkH1(100, 14, 5)).ratio[14], null);                 // 5 hari = 5 candle per jam < 8
  assert.equal(hourProfile([]).ratio[0], null);
});
test("v27: dua baris terpisah WIB dan UTC, isi sama, hanya zona waktu beda; berlaku untuk XAUUSD, NAS100, BTCUSD", () => {
  const t = utc("2026-12-14T14:10:00Z");     // 21:10 WIB
  for (const [sym, base] of [["XAUUSD", 3700], ["NAS100", 25000], ["BTCUSD", 90000]]) {
    const s = sessionLines(mkH1(base, 14), t);
    assert.match(s.wib, /^Sesi sekarang: London\+NY · RAMAI \(±\d,\d× normal\) · 20:00-23:00 WIB · berikutnya NY(?: \w+ \(±\d,\d×\))? 23:00 WIB$/, sym);
    assert.match(s.utc, /^Sesi sekarang: London\+NY · RAMAI \(±\d,\d× normal\) · 13:00-16:00 UTC · berikutnya NY(?: \w+ \(±\d,\d×\))? 16:00 UTC$/, sym);
    assert.doesNotMatch(s.wib, /UTC/); assert.doesNotMatch(s.utc, /WIB/);
  }
  assert.match(sessionLines([], t).wib, /keramaian: data jam ini kurang/);
  const asia = sessionLines(mkH1(100, 14), utc("2026-12-14T03:00:00Z"));          // 10:00 WIB, jam sepi
  assert.match(asia.wib, /^Sesi sekarang: Asia · SEPI \(±0,\d× normal\) · 05:00-15:00 WIB · berikutnya London(?: \w+ \(±\d,\d×\))? 15:00 WIB$/);
  assert.match(asia.utc, /Asia · SEPI .* · 22:00-08:00 UTC · berikutnya London(?: \w+ \(±\d,\d×\))? 08:00 UTC$/);
});
test("v27: notifikasi SINYAL memuat dua baris sesi (waktu candle sinyal tutup); TP/SL dan panggilan lama tanpa h1 tidak berubah", () => {
  const sig = { type: "signal", t: utc("2026-12-14T13:55:00Z") - 5 * 60000 + 0, dir: 1, ent: 100, sl: 95, risk: 5, tp: [105, 110, 115], R: [1, 2, 3], rangeLow: 98, rangeHigh: 104, bad: false };
  sig.t = utc("2026-12-14T13:55:00Z");        // candle M5 mulai 13:55, tutup 14:00 UTC = 21:00 WIB
  const m = buildMessage("BTCUSD", 5, sig, "", mkH1(90000, 14));
  const lines = m.body.split("\n"), i = lines.findIndex((x) => x.startsWith("Sesi saat sinyal"));
  assert.ok(i > 0 && /berikutnya NY \w+ \(±\d,\d×\) 23:00 WIB$/.test(lines[i]) && /berikutnya NY \w+ \(±\d,\d×\) 16:00 UTC$/.test(lines[i + 1]) && lines[i + 2] === "Bukan saran investasi.");
  assert.match(lines[i], /London\+NY · RAMAI/);
  assert.doesNotMatch(buildMessage("BTCUSD", 5, sig).body, /Sesi saat sinyal/);                       // tanpa h1 = seperti v26
  assert.doesNotMatch(buildMessage("BTCUSD", 5, { type: "hit", name: "TP1", dir: 1, price: 105, ent: 100, sl: 95 }, "", mkH1(90000, 14)).body, /Sesi/);
});
test("v27 (tampilan v31): halaman memuat chip sesi + dua baris WIB/UTC; notifier meneruskan H1; workflow tidak berubah", () => {
  const rd = (f) => fs.readFileSync(new URL("./" + f, import.meta.url), "utf8"), html = rd("index.html");
  assert.match(html, /id="chips"/); assert.match(html, /id="sesw"/); assert.match(html, /id="sesu"/); assert.match(html, /id="legend"/);
  assert.match(html, /sessionLines\(h1, Date\.now\(\)\)/); assert.doesNotMatch(html, /<button[^>]*sesi/i);
  assert.match(rd("crt_notify.mjs"), /buildMessage\(sym, \+T, x\.e, b\.name, h\.k\)/);
  assert.doesNotMatch(rd("crt-notify.yml"), /SESI|SESSION/);
});

test("v28: sesi berikutnya diberi perkiraan RAMAI/NORMAL/SEPI dari rata-rata jam yang dicakupnya (WIB dan UTC sama)", () => {
  const h = mkH1(100, 14);     // jam 14 UTC ramai, jam 03 UTC sepi
  const a = sessionLines(h, utc("2026-12-14T09:00:00Z"));      // London -> berikutnya London+NY (13-16 UTC, mencakup jam 14)
  assert.equal(a.nextName, "London+NY"); assert.ok(a.nextRatio > 1 && a.nextLabel !== "SEPI");
  assert.match(a.wib, /berikutnya London\+NY \w+ \(±\d,\d×\) 20:00 WIB$/); assert.match(a.utc, /berikutnya London\+NY \w+ \(±\d,\d×\) 13:00 UTC$/);
  const b = sessionLines(h, utc("2026-12-14T19:00:00Z"));      // NY -> berikutnya Asia (22-08 UTC, mencakup jam 03 yang sepi)
  assert.equal(b.nextName, "Asia"); assert.ok(b.nextRatio < a.nextRatio);
  assert.equal(sessionLines([], utc("2026-12-14T09:00:00Z")).nextLabel, null);
  assert.match(sessionLines([], utc("2026-12-14T09:00:00Z")).wib, /berikutnya London\+NY 20:00 WIB$/);   // tanpa data: tanpa label
});

// ---- v29: tampilan lebih hidup (hanya index.html + field jam singkat); mesin sinyal tidak berubah
test("v29: sessionLines memberi jam singkat WIB dan UTC terpisah untuk tampilan chip", () => {
  const s = sessionLines(mkH1(100, 14), utc("2026-12-14T14:10:00Z"));
  assert.equal(s.wibShort, "WIB 20:00-23:00 · berikutnya NY 23:00"); assert.equal(s.utcShort, "UTC 13:00-16:00 · berikutnya NY 16:00");
  assert.equal(s.nextName, "NY"); assert.ok(s.wib.includes("WIB") && s.utc.includes("UTC"));       // baris penuh untuk notifikasi tetap ada
});
test("v29 (tampilan v31): panah sinyal, area range H1, ikon riwayat, chip sesi tetap ada", () => {
  const html = fs.readFileSync(new URL("./index.html", import.meta.url), "utf8");
  for (const re of [/function renderSes\(/, /chart\(k, A\.range, trade, D\.sigs, info && info\.ema\)/, /border-radius:999px/, /"✕"/, /"▼"/, /fill="#5b9cf6" fill-opacity/]) assert.match(html, re);
  assert.doesNotMatch(html, /id="modes"/);
});

// ---- v30: logo aplikasi (ikon layar utama iPhone)
test("v30/v31: ikon aplikasi ada, ukuran benar, PNG tanpa transparansi, dan ditautkan di index.html", () => {
  const rd = (f) => fs.readFileSync(new URL("./" + f, import.meta.url));
  for (const [f, n] of [["apple-touch-icon.png", 180], ["favicon-32.png", 32], ["icon-512.png", 512]]) {
    const b = rd(f); assert.equal(b.subarray(1, 4).toString(), "PNG", f);
    assert.equal(b.readUInt32BE(16), n, f); assert.equal(b.readUInt32BE(20), n, f);       // lebar dan tinggi dari header IHDR
    assert.notEqual(b[25], 6, f + " tidak boleh RGBA (iOS memberi latar hitam pada transparansi)");   // color type 2 = RGB
  }
  const html = rd("index.html").toString("utf8");
  assert.match(html, /<link rel="apple-touch-icon" sizes="180x180" href="apple-touch-icon\.png\?v=v35">/);
  assert.match(html, /<link rel="icon" type="image\/png" sizes="32x32" href="favicon-32\.png\?v=v35">/);
});

// ---- v31: tampilan baru (gaya Trading Signal). Mesin sinyal, notifier, workflow TIDAK berubah; yang baru hanya fungsi info untuk tampilan.
import { emaSeries, rsiLast, atrLast, change24h, calcInfo, tradeStats } from "./crt_engine.js";
test("v31: EMA/RSI/ATR benar pada contoh hitung tangan", () => {
  const e = emaSeries([1, 2, 3, 4, 5, 6], 3);                       // seed SMA(1,2,3)=2; a=0.5 -> 3, 4, 5
  assert.deepEqual(e, [null, null, 2, 3, 4, 5]);
  assert.equal(emaSeries([1, 2], 3).every((x) => x === null), true);
  assert.equal(rsiLast(Array.from({ length: 20 }, (_, i) => i + 1), 14), 100);   // naik terus
  assert.equal(rsiLast(Array.from({ length: 20 }, (_, i) => 20 - i), 14), 0);    // turun terus
  assert.equal(rsiLast([1, 2, 3], 14), null);
  // contoh RSI Wilder klasik (Welles Wilder, n=14): 14 perubahan pertama -> RS = rata naik / rata turun
  const c = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
  assert.ok(Math.abs(rsiLast(c, 14) - 70.53) < 0.1, "RSI " + rsiLast(c, 14));    // nilai acuan pertama buku Wilder/StockCharts ~70,53
  const k = Array.from({ length: 16 }, (_, i) => ({ t: i, o: 10, h: 12, l: 10, c: 11 }));
  assert.equal(atrLast(k, 14), 2);                                                // TR selalu 2 -> ATR 2
  assert.equal(atrLast(k.slice(0, 5), 14), null);
});
test("v31: perubahan 24 jam hanya bila ada candle ~24 jam sebelumnya (tanpa celah)", () => {
  const W = 900000, mk = (n, t0) => Array.from({ length: n }, (_, i) => ({ t: t0 + i * W, o: 100 + i, h: 101 + i, l: 99 + i, c: 100 + i }));
  const k = mk(200, 0), r = change24h(k, 15);                                     // 200 candle M15 = 50 jam
  assert.ok(r && Math.abs(r.abs - 96) < 1e-9 && Math.abs(r.pct - (96 / 203) * 100) < 1e-9, JSON.stringify(r));   // 96 candle = 24 jam: close candle ke-199 (299) vs candle ke-103 (203)
  assert.equal(change24h(mk(50, 0), 15), null);                                   // data kurang dari 24 jam
  const gap = [...mk(20, 0), ...mk(20, 100 * 3600000)];                           // celah ~100 jam (pasar tutup)
  assert.equal(change24h(gap, 15), null);
  assert.equal(change24h([], 15), null);
});
test("v31: tradeStats memakai aturan backtest (SL = -1R, TP3 = +R3; trade jalan tidak dihitung)", () => {
  const sig = (key) => ({ type: "signal", key, R: [1, 2, 3] }), hit = (key, name) => ({ type: "hit", key, name });
  const ev = [sig("a"), hit("a", "TP1"), hit("a", "TP3"), sig("b"), hit("b", "SL"), sig("c"), hit("c", "TP1"), hit("c", "SL"), sig("d"), hit("d", "TP2")];
  const s = tradeStats(ev);
  assert.equal(s.n, 3); assert.equal(s.open, 1); assert.equal(s.wins, 1); assert.equal(s.losses, 2);
  assert.equal(s.tp1, 2);                                                         // a dan c menyentuh TP sebelum selesai
  assert.ok(Math.abs(s.winRate - 100 / 3) < 1e-9); assert.equal(s.tp2, 1); assert.equal(s.pf, 3 / 2); assert.equal(s.totalR, 1);
  assert.equal(s.maxDD, 2);                                                       // +3, 2, 1 -> puncak 3 turun ke 1
  const ev2 = [sig("a"), hit("a", "TP1"), hit("a", "TP2"), hit("a", "SL"), sig("b"), hit("b", "TP1"), hit("b", "SL")];
  const s2 = tradeStats(ev2); assert.equal(s2.n, 2); assert.equal(s2.tp2, 1); assert.equal(s2.winRate, 50); assert.equal(s2.winRateTP3, 0);   // win rate = minimal TP2
  const e = tradeStats([]); assert.equal(e.n, 0); assert.equal(e.winRate, null); assert.equal(e.pf, null);
});
test("v31: mesin sinyal TIDAK berubah dibanding v30 (hasil sama persis pada data MT5 seed, semua TF dan mode)", async () => {
  const zlib = (await import("node:zlib")).default;
  const raw = zlib.gunzipSync(fs.readFileSync(new URL("./mt5_seed_xauusd_m5.csv.gz", import.meta.url))).toString();
  const m5 = raw.trim().split("\n").slice(1).map((l) => { const [t, o, h, lo, c] = l.split(","); return { t: Date.parse(t), o: +o, h: +h, l: +lo, c: +c }; });
  const aggr = (k, min) => { const w = min * 60000, out = []; for (const x of k) { const b = Math.floor(x.t / w) * w, l = out[out.length - 1]; if (l && l.t === b) { l.h = Math.max(l.h, x.h); l.l = Math.min(l.l, x.l); l.c = x.c; } else out.push({ t: b, o: x.o, h: x.h, l: x.l, c: x.c }); } return out; };
  const h1 = aggr(m5, 60), crypto = (await import("node:crypto")).default, hs = crypto.createHash("sha256");
  let n = 0; for (const tf of [5, 15, 30, 60]) for (const mode of ["pine", "tv", "cancel", "extreme"]) { const r = runCrt(tf === 5 ? m5 : aggr(m5, tf), h1, { mode }); n += r.events.length; hs.update(JSON.stringify(r)); }
  assert.ok(n > 1000, "jumlah event " + n);
  assert.equal(hs.digest("hex"), "8df58aa066b41caf951c70a5c6a2accfe80055a92220befb8681a127384af3ed", "hasil runCrt berubah dibanding v30");
});
test("v31: halaman memuat layar Beranda/Sinyal/Riwayat/Menu, fungsi lama (kunci Twelve, tautan notifikasi, cek versi, mode) tetap ada, tanpa data karangan", () => {
  const html = fs.readFileSync(new URL("./index.html", import.meta.url), "utf8");
  for (const id of ["v-home", "v-sig", "v-hist", "v-menu", "px", "status", "quick", "lastsig", "dh", "ch", "sig", "dp", "stats", "hist", "tdkey", "ver", "conn", "src"]) assert.match(html, new RegExp(`id="${id}"`), id);
  for (const re of [/QS\.get\("s"\)/, /QS\.get\("tf"\)/, /loadTwelve/, /crtTdKey/, /get\("mode"\)/, /function checkVer/, /loadMt5\(BASE, mt5Sym\(\), T, 0\)/, /runCrt\(b\.k, h\.k/]) assert.match(html, re);
  assert.match(html, /apple-touch-icon\.png\?v=v35/); assert.match(html, /viewport-fit=cover/);
  assert.doesNotMatch(html, /id="modes"/); assert.doesNotMatch(html, /Coinbase/); assert.doesNotMatch(html, /Win ?Rate[^<]{0,12}70/i); assert.doesNotMatch(html, /Keyakinan/i);   // angka contoh dari mockup tidak boleh ikut
});
