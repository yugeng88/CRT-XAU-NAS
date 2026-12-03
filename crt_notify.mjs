// CRT Sniper Notifier — terjemahan lurus dari indikator Pine "CRT Sniper Entry" (v6) ke Node.js.
// Berdiri sendiri: tidak memakai mesin ICT, tidak memakai index.html, dan mengirim ke topic ntfy TERSENDIRI.
// Data candle: MT5 Anda (XAUUSD) lewat /api/candles milik aplikasi sinyal (hanya dibaca, aplikasi itu tidak diubah).
// Cadangan bila MT5 gagal: Twelve Data (spot, bila ada kunci) lalu Yahoo. Bila semua gagal, target itu dilewati, tidak ada data karangan.
//
// Env:
//   CRT_NTFY_TOPIC (wajib)  topic ntfy KHUSUS CRT (jangan sama dengan topic aplikasi sinyal XAUUSD)
//   NTFY_SERVER    bawaan https://ntfy.sh     NTFY_TOKEN  opsional bila topic dilindungi
//   MT5_URL        bawaan https://sinyal-xauusd.vercel.app
//   MT5_OFF        selisih jam server MT5 terhadap UTC (bawaan 0, sama seperti aplikasi sebelumnya)
//   TARGETS        bawaan XAUUSD:5,XAUUSD:15,XAUUSD:30,XAUUSD:60   (format SIMBOL:menit)
//   CRT_CFG        JSON, mis. {"maxWait":8,"tp1":1,"tp2":2,"tp3":3}
//   BACKUP         bawaan on; isi off untuk mematikan SEMUA data cadangan (hanya MT5)
//   TWELVE_KEY     kunci API Twelve Data (gratis, simpan sebagai SECRET). Bila ada, dipakai sebagai cadangan pertama, sebelum Yahoo.
//   TD_BUDGET      batas permintaan Twelve Data per hari UTC (bawaan 700; batas gratis 800)    TD_SYMBOL  bawaan XAU/USD
//   FRESH_CANDLES  berapa candle terakhir yang dianggap "baru" (bawaan 4)
//   STATE_FILE     bawaan ./state.json       DRY_RUN=1  cetak saja, tidak mengirim
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCrt, loadPair, tfName, VERSION } from "./crt_engine.js";
export { runCrt };

// ---------------------------------------------------------------- pesan
const fmt = (v, d = 2) => (v == null || isNaN(v) ? "-" : Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const sideOf = (d) => (d === 1 ? "LONG" : "SHORT");

export function buildMessage(sym, T, e, src = "") {
  const tf = tfName[T] || "M" + T, side = sideOf(e.dir);
  const m = _build(sym, T, e, tf, side);
  if (src && /CADANGAN/.test(src)) m.body += "\nSumber: " + src;
  return m;
}
function _build(sym, T, e, tf, side) {
  if (e.type === "signal") {
    const tps = e.tp.map((q, i) => `TP${i + 1} ${fmt(q)} (${e.R[i]}R)`).join("\n");
    return { title: `CRT ${sym} ${tf} · ${side} SNIPER @ ${fmt(e.ent)}`, priority: 4, tags: [e.dir === 1 ? "green_circle" : "red_circle", "dart"],
      body: `Sweep + reclaim + konfirmasi sniper (range H1 ${fmt(e.rangeLow)} - ${fmt(e.rangeHigh)}).\nENTRY ${fmt(e.ent)} (close candle sinyal)\nSL ${fmt(e.sl)} (ekstrem sweep) | risiko ${fmt(e.risk)}\n${tps}\nBukan saran investasi.` };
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
      if (!state.seen[id] && now - closeT <= lim) { out.push({ id, e }); queued.add(e.key); }
    } else {
      const id = pre + e.key + "|" + e.name;
      const known = state.seen[pre + e.key + "|sig"] || queued.has(e.key);
      if (known && !state.seen[id] && now - closeT <= lim * 3) out.push({ id, e });
    }
  }
  return out;
}

// ---------------------------------------------------------------- kirim
async function sendNtfy({ title, body, priority, tags }) {
  const topic = process.env.CRT_NTFY_TOPIC;
  const server = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/+$/, "");
  if (process.env.DRY_RUN === "1") { console.log(`[DRY] ${title}\n${body}\n`); return { ok: true }; }
  const headers = { "Content-Type": "application/json" };
  if (process.env.NTFY_TOKEN) headers.Authorization = "Bearer " + process.env.NTFY_TOKEN;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(server, { method: "POST", headers, body: JSON.stringify({ topic, title, message: body, priority, tags }) });
      if (r.ok) return { ok: true };
      const txt = (await r.text().catch(() => "")).slice(0, 120);
      if (r.status === 429 || r.status < 500) return { ok: false, error: `HTTP ${r.status} ${txt}` };
    } catch (e) { if (i === 1) return { ok: false, error: e.message }; }
    await new Promise((res) => setTimeout(res, 1500));
  }
  return { ok: false, error: "gagal setelah mencoba ulang" };
}

// ---------------------------------------------------------------- utama
async function main() {
  console.log("CRT Sniper " + VERSION);
  if (!process.env.CRT_NTFY_TOPIC && process.env.DRY_RUN !== "1") { console.error("CRT_NTFY_TOPIC belum diisi (GitHub > Settings > Secrets and variables > Actions > Secrets)."); process.exit(1); }
  let cfg = {};
  try { cfg = JSON.parse(process.env.CRT_CFG || "{}"); } catch { console.error("CRT_CFG bukan JSON yang valid, diabaikan"); }
  const base = (process.env.MT5_URL || "https://sinyal-xauusd.vercel.app").replace(/\/+$/, "");
  const offH = process.env.MT5_OFF || 0;
  const stateFile = process.env.STATE_FILE || path.join(process.cwd(), "state.json");
  let state = { seen: {} };
  try { state = JSON.parse(fs.readFileSync(stateFile, "utf8")); state.seen ||= {}; } catch { /* run pertama */ }
  const targets = (process.env.TARGETS || "XAUUSD:5,XAUUSD:15,XAUUSD:30,XAUUSD:60").split(",").map((x) => x.trim().split(":").map((y) => y.trim())).map((x) => [x[0] && x[0].toUpperCase(), x[1]]).filter((x) => x[0] && x[1]);
  const backup = (process.env.BACKUP || "on").toLowerCase() !== "off";
  const day = new Date().toISOString().slice(0, 10);
  if (!state.td || state.td.day !== day) state.td = { day, n: 0 };
  const budget = { max: +(process.env.TD_BUDGET || 700), get n() { return state.td.n; }, use() { if (state.td.n >= this.max) return false; state.td.n++; return true; } };
  const opts = { tdKey: process.env.TWELVE_KEY || "", tdSym: process.env.TD_SYMBOL || "", budget, cache: new Map(), tdState: (state.tdc ||= { last: {}, h1: null }) };
  const td0 = state.td.n;
  let failed = 0, sent = 0, loadErr = 0;
  for (const [sym, T] of targets) {
    try {
      const pr = await loadPair(base, sym, T, offH, backup, opts);
      if (pr.skip) { console.log(`${sym} ${tfName[T] || "M" + T}: ${pr.note}`); continue; }
      const { b, h, note } = pr;
      if (note) console.log(`${sym} ${tfName[T] || "M" + T}: ${note}`);
      const { events } = runCrt(b.k, h.k, cfg);
      const ev = collect(events, sym, +T, state, Date.now(), +(process.env.FRESH_CANDLES || 4));
      console.log(`${sym} ${tfName[T] || "M" + T}: ${b.name}, ${b.k.length} candle, H1 ${h.k.length}, ${events.filter((x) => x.type === "signal").length} sinyal di data, ${ev.length} notifikasi baru`);
      for (const x of ev) {
        const m = buildMessage(sym, +T, x.e, b.name);
        const r = await sendNtfy(m);
        if (r.ok) { state.seen[x.id] = Date.now(); sent++; } else { failed++; console.error("GAGAL kirim:", m.title, "->", r.error); }
      }
    } catch (e) { loadErr++; console.error(`${sym} ${tfName[T] || "M" + T}: ${e.name === "AbortError" ? "timeout" : e.message}`); }
  }
  const cut = Date.now() - 7 * 86400000;
  for (const x of Object.keys(state.seen)) if (state.seen[x] < cut) delete state.seen[x];
  fs.writeFileSync(stateFile, JSON.stringify(state));
  if (opts.tdKey) console.log(`Twelve Data: ${state.td.n - td0} permintaan run ini, ${state.td.n}/${budget.max} hari ini (UTC)`);
  console.log(`selesai: ${sent} terkirim, ${failed} gagal kirim, ${loadErr} target gagal dimuat`);
  if (failed) process.exit(1);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
