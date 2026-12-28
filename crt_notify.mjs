// CRT Sniper Notifier — terjemahan lurus dari indikator Pine "CRT Sniper Entry" (v6) ke Node.js.
// Berdiri sendiri: tidak memakai mesin ICT, tidak memakai index.html, dan mengirim ke topic ntfy TERSENDIRI.
// Data candle: MT5 Anda (XAUUSD) lewat /api/candles milik aplikasi sinyal (hanya dibaca, aplikasi itu tidak diubah).
// Cadangan bila MT5 gagal: Twelve Data (spot, bila ada kunci) lalu Yahoo. Bila semua gagal, target itu dilewati, tidak ada data karangan.
//
// Env:
//   CRT_NTFY_TOPIC (wajib)  topic ntfy KHUSUS CRT (jangan sama dengan topic aplikasi sinyal XAUUSD)
//   NTFY_SERVER    bawaan https://ntfy.sh     NTFY_TOKEN  opsional bila topic dilindungi
//   MT5_URL        bawaan https://sinyal-xauusd.onrender.com (isi dengan alamat Render Anda yang sebenarnya)
//   MT5_OFF        selisih jam server MT5 terhadap UTC (bawaan 0, sama seperti aplikasi sebelumnya)
//   TARGETS        bawaan XAUUSD, NAS100, dan BTCUSD masing-masing 5,15,30,60   (format SIMBOL:menit)
//   MT5_MAP        (jarang perlu) menimpa nama instrumen di aplikasi sinyal, JSON; bawaan: NAS100 -> NASDAQ (kunci yang dikirim EA)
//   CRT_CFG        JSON, mis. {"maxWait":8,"tp1":1,"tp2":2,"tp3":3}
//   PAGE_URL       (opsional) alamat halaman yang dibuka saat notifikasi diketuk. Bawaan: otomatis dari repo (https://<akun>.github.io/<repo>/).
//   CRT_MODE       aturan sinyal: pine (bawaan, sama persis dengan indikator TradingView/Vela) | tv (tanpa sinyal yang SL-nya sudah terlewati) | cancel (lebih ketat) | extreme. Menimpa "mode" di CRT_CFG.
//   BACKUP         bawaan on; isi off untuk mematikan SEMUA data cadangan (hanya MT5)
//   TWELVE_KEY     kunci API Twelve Data (gratis, simpan sebagai SECRET). Bila ada, dipakai sebagai cadangan pertama, sebelum Yahoo.
//   TD_BUDGET      batas permintaan Twelve Data per hari UTC (bawaan 700; batas gratis 800)    TD_SYMBOL  bawaan XAU/USD
//   FRESH_CANDLES  berapa candle terakhir yang dianggap "baru" (bawaan 4)
//   LOOP_MIN       v14: bila > 0, satu run GitHub tetap hidup sebanyak menit ini dan memeriksa tepat setelah tiap candle tutup
//                  (tidak bergantung pada ketepatan jadwal cron GitHub). 0 = satu kali periksa lalu selesai (perilaku v13).
//   LOOP_LAG_S     detik menunggu setelah candle tutup sebelum diperiksa (bawaan 40; memberi waktu data terbit, hemat jatah Twelve)
//   LOOP_RETRY_S   jeda ulang bila candle baru belum terbit (bawaan 40; maks 6 kali per candle)
//   STATE_FILE     bawaan ./state.json       DRY_RUN=1  cetak saja, tidak mengirim
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCrt, loadPair, tfName, VERSION, sessionLines } from "./crt_engine.js";
import { due as marketDue, nextThreshold, marketConfig } from "./market_hours.mjs";
// pengait uji: jam virtual untuk tidur (tidak dipakai di produksi)
const sleep = (ms) => (globalThis.__crtSleep ? globalThis.__crtSleep(ms) : new Promise((r) => setTimeout(r, ms)));
export { runCrt };

// ---------------------------------------------------------------- pesan
const fmt = (v, d = 2) => (v == null || isNaN(v) ? "-" : Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const sideOf = (d) => (d === 1 ? "LONG" : "SHORT");

// Tautan yang dibuka saat notifikasi diketuk: halaman CRT (GitHub Pages repo ini), langsung ke pair dan timeframe sinyal. PAGE_URL (opsional) menimpa tautan otomatis.
export function pageLink(sym, T) {
  let base = (process.env.PAGE_URL || "").trim();
  if (!base) { const [o, r] = (process.env.GITHUB_REPOSITORY || "").split("/"); if (o && r) base = `https://${o.toLowerCase()}.github.io/${r}/`; }
  if (!base) return "";
  return base + (base.includes("?") ? "&" : "?") + `s=${encodeURIComponent(sym)}&tf=${+T}`;
}
// h1 (opsional, v27): candle H1 pair itu; bila ada, notifikasi SINYAL diberi dua baris sesi pasar + keramaian saat candle sinyal tutup (satu WIB, satu UTC).
export function buildMessage(sym, T, e, src = "", h1 = null) {
  const tf = tfName[T] || "M" + T, side = sideOf(e.dir);
  let ses = "";
  if (h1 && h1.length && e.type === "signal") { try { const s = sessionLines(h1, e.t + T * 60000, "Sesi saat sinyal"); ses = s.wib + "\n" + s.utc + "\n"; } catch { /* sesi hanya tambahan; jangan menggagalkan notifikasi */ } }
  const m = _build(sym, T, e, tf, side, ses);
  const click = pageLink(sym, T); if (click) m.click = click;
  if (src && /CADANGAN/.test(src)) m.body += "\nSumber: " + src;
  return m;
}
function _build(sym, T, e, tf, side, ses = "") {
  if (e.type === "signal") {
    const tps = e.tp.map((q, i) => `TP${i + 1} ${fmt(q)} (${e.R[i]}R)`).join("\n");
    const warn = e.bad ? "⚠ SL SUDAH TERLEWATI: harga sudah melewati ekstrem sweep, JANGAN entry. Indikator tetap menandai sinyal ini dan trade-nya langsung kena SL di candle berikutnya.\n" : "";
    return { title: `${e.bad ? "⚠ " : ""}CRT ${sym} ${tf} · ${side} SNIPER @ ${fmt(e.ent)}`, priority: e.bad ? 3 : 4, tags: e.bad ? ["warning"] : [e.dir === 1 ? "green_circle" : "red_circle", "dart"],
      body: `${warn}Sweep + reclaim + konfirmasi sniper (range H1 ${fmt(e.rangeLow)} - ${fmt(e.rangeHigh)}).\nENTRY ${fmt(e.ent)} (close candle sinyal)\nSL ${fmt(e.sl)} (ekstrem sweep) | risiko ${fmt(e.risk)}\n${tps}\n${ses}Bukan saran investasi.` };
  }
  if (e.name === "SL") {
    const last = e.lastTp ? `${e.lastTp.name} ${fmt(e.lastTp.price)}` : "tidak ada";
    return { title: `CRT ${sym} ${tf} · ${side} SL HIT ${fmt(e.price)}`, priority: 4, tags: ["x"],
      body: `SL HIT ${fmt(e.price)} | TP terakhir sebelum SL: ${last}\nEntry ${fmt(e.ent)}. Trade ditutup. Bukan saran investasi.` };
  }
  return { title: `CRT ${sym} ${tf} · ${side} ${e.name} HIT ${fmt(e.price)}`, priority: e.name === "TP3" ? 4 : 3, tags: ["money_with_wings"],
    body: `${e.name} HIT ${fmt(e.price)} | Entry ${fmt(e.ent)} | SL ${fmt(e.sl)}${e.name === "TP3" ? "\nTrade selesai." : ""}\nBukan saran investasi.` };
}

// Daftar notifikasi yang perlu dikirim: hanya kejadian segar dan belum ada di state.
// TP/SL hanya dikirim bila sinyal pembukanya sudah/sedang dikirim (tidak ada "TP dari trade yang tak pernah diberi tahu").
export function collect(events, sym, T, state, now = Date.now(), fresh = 4) {
  const out = [], ms = T * 60000, lim = fresh * ms, queued = new Set();
  const pre = `${sym}:${T}:`;
  for (const e of events) {
    const closeT = e.t + ms;
    if (e.type === "signal") {
      const id = pre + e.key + "|sig";
      if (!state.seen[id] && now - closeT <= lim) {
        // v19: sinyal yang baru terlihat tetapi trade-nya SUDAH selesai (SL/TP3) tidak dikirim: entry + SL yang datang bersamaan tidak berguna.
        if (events.some((x) => x.type === "hit" && x.key === e.key && (x.name === "SL" || x.name === "TP3"))) { out.skipped = (out.skipped || 0) + 1; continue; }
        const age = Math.round((now - closeT) / 60000);
        out.push({ id, e, late: age > T / 2 ? age : 0 }); queued.add(e.key);
      }
    } else {
      const id = pre + e.key + "|" + e.name;
      const known = state.seen[pre + e.key + "|sig"] || queued.has(e.key);
      if (known && !state.seen[id] && now - closeT <= lim * 3) out.push({ id, e });
    }
  }
  return out;
}

// ---------------------------------------------------------------- diagnosis + jadwal (v14)
const hhmm = (t) => new Date(t).toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit" }).replace(/\./g, ":") + " WIB";
// Satu baris yang menjawab "kenapa tidak ada notifikasi": sinyal terakhir di data, umurnya, dan statusnya.
export function describeLast(events, sym, T, state, now = Date.now(), fresh = 4) {
  const l = events.filter((e) => e.type === "signal").pop();
  if (!l) return "sinyal terakhir: belum ada pada data";
  const closeT = l.t + T * 60000, age = Math.round((now - closeT) / 60000), lim = fresh * T;
  const st = state.seen[`${sym}:${T}:${l.key}|sig`] ? "sudah terkirim ke ntfy"
    : age > lim ? `TIDAK dikirim: umurnya ${age} mnt, batas ${lim} mnt (run GitHub terlambat)` : "BELUM terkirim (cek error kirim di bawah)";
  return `sinyal terakhir: ${l.dir === 1 ? "BUY" : "SELL"} tutup ${hhmm(closeT)}, ${age} mnt lalu -> ${st}`;
}
// Kapan harus bangun lagi (epoch ms). tgts: [{T, done}] ; done = nomor bucket candle yang sudah diproses.
// Sudah diproses -> tunggu candle berikutnya tutup (+lagMs untuk memberi waktu data terbit); belum -> coba lagi tiap retryMs.
export function nextWake(now, tgts, o = {}) {
  const lag = o.lagMs ?? 40000, retry = o.retryMs ?? 40000;
  let w = Infinity;
  for (const x of tgts) { const ms = x.T * 60000, b = Math.floor(now / ms); w = Math.min(w, x.done === b ? (b + 1) * ms + lag : now + retry); }
  return w;
}

// ---------------------------------------------------------------- kirim
export async function sendNtfy({ title, body, priority, tags, click }) {
  const topic = process.env.CRT_NTFY_TOPIC;
  const server = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/+$/, "");
  if (process.env.DRY_RUN === "1") { console.log(`[DRY] ${title}\n${body}\n`); return { ok: true }; }
  const headers = { "Content-Type": "application/json" };
  if (process.env.NTFY_TOKEN) headers.Authorization = "Bearer " + process.env.NTFY_TOKEN;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(server, { method: "POST", headers, body: JSON.stringify({ topic, title, message: body, priority, tags, ...(click ? { click } : {}) }) });
      if (r.ok) return { ok: true };
      const txt = (await r.text().catch(() => "")).slice(0, 120);
      if (r.status === 429 || r.status < 500) return { ok: false, error: `HTTP ${r.status} ${txt}` };
    } catch (e) { if (i === 1) return { ok: false, error: e.message }; }
    await new Promise((res) => setTimeout(res, 1500));
  }
  return { ok: false, error: "gagal setelah mencoba ulang" };
}

// ---------------------------------------------------------------- peringatan pasar tutup
export async function marketWarnings(state, now = Date.now(), send = sendNtfy, cfg = marketConfig()) {
  let sent = 0, failed = 0;
  for (const w of marketDue(now, cfg)) {
    for (const k of w.alsoMark) state.seen[k] ||= now;
    if (state.seen[w.key]) continue;
    const r = await send({ title: w.title, body: w.message, priority: 4, tags: ["alarm_clock"] });
    if (r.ok) { state.seen[w.key] = now; sent++; } else { failed++; console.error("GAGAL kirim:", w.title, "->", r.error); }
  }
  return { sent, failed };
}

// ---------------------------------------------------------------- utama
const MAX_TRY = 6;          // maks percobaan per candle bila data belum terbit (mode loop)
async function main() {
  console.log("CRT Sniper " + VERSION);
  if (!process.env.CRT_NTFY_TOPIC && process.env.DRY_RUN !== "1") { console.error("CRT_NTFY_TOPIC belum diisi (GitHub > Settings > Secrets and variables > Actions > Secrets)."); process.exit(1); }
  let cfg = {};
  try { cfg = JSON.parse(process.env.CRT_CFG || "{}"); } catch { console.error("CRT_CFG bukan JSON yang valid, diabaikan"); }
  if (process.env.CRT_MODE) cfg.mode = process.env.CRT_MODE.trim().toLowerCase();
  const [owner, repoName] = (process.env.GITHUB_REPOSITORY || "yugeng88/CRT-XAU-NAS").split("/");
  // v40: bawaan membaca data dari repo aplikasi sinyal (tanpa server). Server sendiri: isi Variable MT5_DATA.
  const base = (process.env.MT5_DATA || `gh:${owner}/sinyal-xauusd`).replace(/\/+$/, "");
  // v37: bila MT5_URL menunjuk server sendiri (Render/VPS), notifikasi membuka halaman CRT di server itu
  if (!process.env.PAGE_URL) process.env.PAGE_URL = base.startsWith("gh:") ? `https://${owner.toLowerCase()}.github.io/${repoName}/` : base + "/crt/";
  const offH = process.env.MT5_OFF || 0;
  let mt5Map = {};
  try { mt5Map = JSON.parse(process.env.MT5_MAP || "{}"); } catch { console.error("MT5_MAP bukan JSON yang valid, diabaikan"); }
  const stateFile = process.env.STATE_FILE || path.join(process.cwd(), "state.json");
  let state = { seen: {} };
  try { state = JSON.parse(fs.readFileSync(stateFile, "utf8")); state.seen ||= {}; } catch { /* run pertama */ }
  const targets = (process.env.TARGETS || "XAUUSD:5,XAUUSD:15,XAUUSD:30,XAUUSD:60,NAS100:5,NAS100:15,NAS100:30,NAS100:60,BTCUSD:5,BTCUSD:15,BTCUSD:30,BTCUSD:60").split(",").map((x) => x.trim().split(":").map((y) => y.trim())).map((x) => [x[0] && x[0].toUpperCase(), x[1]]).filter((x) => x[0] && x[1]);
  const backup = (process.env.BACKUP || "on").toLowerCase() !== "off";
  const fresh = +(process.env.FRESH_CANDLES || 4);
  const loopMs = Math.max(0, +(process.env.LOOP_MIN || 0)) * 60000, t0 = Date.now(), endAt = t0 + loopMs;
  const day = () => new Date().toISOString().slice(0, 10);
  const budget = { max: +(process.env.TD_BUDGET || 700), get n() { return state.td.n; }, use() { if (state.td.n >= this.max) return false; state.td.n++; return true; } };
  const done = {}, tries = {};          // done[kunci] = nomor bucket candle yang sudah diproses
  let lagMs = Math.min(150000, Math.max(+(process.env.LOOP_LAG_S || 40) * 1000, state.lagMs || 0));   // jeda setelah candle tutup; belajar sendiri bila data terbit lebih lambat
  let failed = 0, sent = 0, loadErr = 0, passes = 0;
  console.log(`Mulai ${hhmm(t0)} · pemicu: ${process.env.GITHUB_EVENT_NAME || "lokal"} · ${loopMs ? "mode loop " + Math.round(loopMs / 60000) + " menit" : "satu kali periksa"} · target: ${targets.map((x) => (tfName[x[1]] || "M" + x[1])).join(", ")}`);

  const mcfg = marketConfig();
  const pass = async (onlyDue) => {
    passes++;
    if (mcfg.on) { const mw = await marketWarnings(state, Date.now(), sendNtfy, mcfg); sent += mw.sent; failed += mw.failed; }
    if (!state.td || state.td.day !== day()) state.td = { day: day(), n: 0 };
    const opts = { tdKey: process.env.TWELVE_KEY || "", tdSym: process.env.TD_SYMBOL || "", mt5Map, budget, cache: new Map(), tdState: (state.tdc ||= { last: {}, h1: null }) };
    const td0 = state.td.n;
    if (onlyDue) console.log(`--- periksa ${hhmm(Date.now())}`);
    for (const [sym, T] of targets) {
      const key = sym + ":" + T, ms = +T * 60000, bkt = Math.floor(Date.now() / ms), name = tfName[T] || "M" + T;
      if (onlyDue && done[key] === bkt) continue;
      try {
        const pr = await loadPair(base, sym, T, offH, backup, opts);
        if (pr.skip) { console.log(`${sym} ${name}: ${pr.note}`); done[key] = bkt; continue; }
        const { b, h, note } = pr;
        if (note) console.log(`${sym} ${name}: ${note}`);
        const { events } = runCrt(b.k, h.k, cfg), now = Date.now();
        const ev = collect(events, sym, +T, state, now, fresh);
        const lastClose = b.k[b.k.length - 1].t + ms, have = lastClose >= bkt * ms;
        console.log(`${sym} ${name}: ${b.name}, ${b.k.length} candle (terakhir tutup ${hhmm(lastClose)}${have ? "" : ", BELUM ada candle yang baru tutup"}), H1 ${h.k.length}, ${events.filter((x) => x.type === "signal").length} sinyal di data, ${ev.length} notifikasi baru`);
        if (ev.skipped) console.log(`  ${ev.skipped} sinyal tidak dikirim karena baru terlihat setelah trade-nya selesai (SL/TP3) -> terlambat terdeteksi`);
        for (const x of ev) {
          const m = buildMessage(sym, +T, x.e, b.name, h.k);
          if (x.late) m.body += `\nTERLAMBAT ${x.late} mnt sejak candle tutup: cek harga sekarang di MT5, entry mungkin sudah jauh.`;
          const r = await sendNtfy(m);
          if (r.ok) { state.seen[x.id] = Date.now(); sent++; } else { failed++; console.error("GAGAL kirim:", m.title, "->", r.error); }
        }
        console.log(`  ${describeLast(events, sym, +T, state, Date.now(), fresh)}`);
        const t = tries[key] && tries[key].b === bkt ? tries[key] : (tries[key] = { b: bkt, n: 0 });
        t.n++;
        if (onlyDue && have && t.n > 1) { const d = Date.now() - bkt * ms; if (d > lagMs) { lagMs = Math.min(150000, d + 3000); state.lagMs = lagMs; console.log(`  data terbit ${Math.round(d / 1000)} dtk setelah candle tutup -> jeda awal dinaikkan ke ${Math.round(lagMs / 1000)} dtk (hemat jatah)`); } }
        if (have || t.n >= MAX_TRY) done[key] = bkt;
      } catch (e) {
        loadErr++;
        const msg = e.name === "AbortError" ? "timeout" : e.message;
        console.error(`${sym} ${name}: ${msg}`);
        const t = tries[key] && tries[key].b === bkt ? tries[key] : (tries[key] = { b: bkt, n: 0 });
        t.n++;
        if (/sudah lama/.test(msg) || t.n >= MAX_TRY) done[key] = bkt;        // pasar tutup / data tak kunjung terbit: jangan ulangi terus
      }
    }
    const cut = Date.now() - 7 * 86400000;
    for (const x of Object.keys(state.seen)) if (state.seen[x] < cut) delete state.seen[x];
    fs.writeFileSync(stateFile, JSON.stringify(state));            // ditulis tiap pemeriksaan: aman bila run dibatalkan
    if (opts.tdKey) console.log(`Twelve Data: ${state.td.n - td0} permintaan, ${state.td.n}/${budget.max} hari ini (UTC)`);
  };

  await pass(false);
  while (loopMs) {
    const w = Math.min(nextWake(Date.now(), targets.map(([sym, T]) => ({ T: +T, done: done[sym + ":" + T] })), { lagMs, retryMs: +(process.env.LOOP_RETRY_S || 40) * 1000 }), nextThreshold(Date.now(), mcfg) + 3000);
    if (w > endAt) break;
    await sleep(Math.max(1000, w - Date.now()));
    await pass(true);
  }
  console.log(`selesai: ${passes} pemeriksaan, ${sent} terkirim, ${failed} gagal kirim, ${loadErr} gagal muat`);
  if (failed) process.exit(1);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
