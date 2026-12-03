// Backtest CRT Sniper memakai mesin yang SAMA dengan aplikasi (crt_engine.js).
// Pakai:  node backtest.mjs [file.csv.gz] [spread]     contoh: node backtest.mjs mt5_seed_xauusd_m5.csv.gz 0.3
// Format CSV: time(ISO UTC),open,high,low,close  (M5). TF lain dibentuk dari M5.
import fs from "node:fs";
import zlib from "node:zlib";
import { runCrt } from "./crt_engine.js";

const file = process.argv[2] || "mt5_seed_xauusd_m5.csv.gz";
const spread = +(process.argv[3] ?? 0.3); // biaya per trade dalam harga (XAUUSD: 0.3 = 30 sen)
const mode = process.argv[4] || "pine";      // pine | cancel | extreme
const raw = file.endsWith(".gz") ? zlib.gunzipSync(fs.readFileSync(file)).toString() : fs.readFileSync(file, "utf8");
const m5 = raw.trim().split("\n").slice(1).map((l) => {
  const [t, o, h, lo, c] = l.split(",");
  return { t: Date.parse(t), o: +o, h: +h, l: +lo, c: +c };
});
const agg = (k, min) => {
  const w = min * 60000, out = [];
  for (const x of k) {
    const b = Math.floor(x.t / w) * w, l = out[out.length - 1];
    if (l && l.t === b) { l.h = Math.max(l.h, x.h); l.l = Math.min(l.l, x.l); l.c = x.c; }
    else out.push({ t: b, o: x.o, h: x.h, l: x.l, c: x.c });
  }
  return out;
};
const h1 = agg(m5, 60);

function stats(tf) {
  const k = tf === 5 ? m5 : agg(m5, tf);
  const { events } = runCrt(k, h1, { mode });
  const trades = new Map();
  for (const e of events) {
    if (e.type === "signal") trades.set(e.key, { dir: e.dir, risk: e.risk, hits: [], t: e.t });
    else trades.get(e.key)?.hits.push(e.name);
  }
  const done = [...trades.values()].filter((x) => (x.hits.includes("SL") || x.hits.includes("TP3")) && x.risk > 0.05);
  const n = done.length;
  let tp1 = 0, sl = 0, rA = 0, rB = 0, rC = 0;
  for (const x of done) {
    const cost = spread / x.risk; // spread dalam satuan R
    const h = x.hits;
    const slEnd = h.includes("SL");
    const g1 = h.some((s) => s === "TP1" || s === "TP2" || s === "TP3");
    const g2 = h.some((s) => s === "TP2" || s === "TP3");
    const g3 = h.includes("TP3");
    if (slEnd) sl++;
    if (g1) tp1++;
    rA += (slEnd ? -1 : 3) - cost;          // A: tahan sampai SL atau TP3
    rB += (g1 ? 1 : -1) - cost;             // B: keluar penuh di TP1
    // C: sepertiga posisi keluar di tiap TP; sisa kena SL tanpa geser SL
    const gains = (g1 ? 1 : 0) + (g2 ? 2 : 0) + (g3 ? 3 : 0);
    const losers = 3 - [g1, g2, g3].filter(Boolean).length;
    rC += (gains - losers) / 3 - cost;
  }
  const f = (v) => (n ? (v / n).toFixed(3) : "-");
  return {
    tf: tf === 60 ? "H1" : "M" + tf, sinyal: trades.size, selesai: n, kena_SL: sl, capai_TP1: tp1,
    winrate_TP1: n ? ((tp1 / n) * 100).toFixed(1) + "%" : "-",
    R_A_tahan_TP3: f(rA), R_B_TP1_saja: f(rB), R_C_sepertiga: f(rC),
  };
}
console.log(`Data: ${m5.length} candle M5, ${new Date(m5[0].t).toISOString().slice(0, 10)} s/d ${new Date(m5.at(-1).t).toISOString().slice(0, 10)} | spread ${spread} | mode ${mode}`);
console.table([5, 15, 30, 60].map(stats));
