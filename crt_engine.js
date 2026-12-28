// Mesin CRT bersama: dipakai index.html (browser) dan crt_notify.mjs (Node). Satu logika, dua tempat.
// Terjemahan lurus dari indikator Pine "CRT Sniper Entry" (v6).
export const VERSION = "v40";   // samakan dengan nomor zip; ditampilkan di halaman web dan log notifier
export const RANGE_TF = 60; // "CRT Range Timeframe" bawaan Pine (H1). Candle H1 yang sudah tutup dipakai sebagai range.
// mode: "pine" (BAWAAN sejak v25) = indikator Pine "CRT Sniper Entry" apa adanya, sama dengan yang dijalankan Vela/TradingView. Sinyal yang SL-nya sudah di sisi salah (harga sudah melewati ekstrem sweep)
//       tetap dikeluarkan seperti di indikator, tetapi diberi tanda e.bad = true (notifikasi dan halaman memberi peringatan; di indikator trade itu langsung kena SL di candle berikutnya).
//       "tv" = sama, tetapi sinyal bertanda bad tidak dikeluarkan;  "cancel" = lebih ketat (setup batal bila ekstrem sweep ditembus lagi, ~16% sinyal lebih sedikit);  "extreme" = SL di ekstrem terjauh sejak sweep.
const DEF = { maxWait: 8, tp1: 1, tp2: 2, tp3: 3, mode: "pine" }; // maxWait/tp sama dengan input bawaan Pine

// ---------------------------------------------------------------- mesin CRT (mengikuti urutan logika Pine bar demi bar)
// k  : candle timeframe chart (tertutup), urut naik {t,o,h,l,c}
// h1 : candle H1 tertutup, urut naik
// Kembalikan { events } ; events: {type:"signal"|"hit", ...}
export function runCrt(k, h1, cfg = {}) {
  const c = { ...DEF, ...cfg }, R = [c.tp1, c.tp2, c.tp3], W = RANGE_TF * 60000;
  const events = [];
  let p = -1, lastRng = null;
  let pDir = 0, pBar = null, pExt = null, pTgt = null, pRng = [null, null]; // setup sweep yang menunggu konfirmasi
  let act = false, dir = 0, sigBar = null, ent = 0, sl = 0, tp = [0, 0, 0], tp1Hit = false, tp2Hit = false, lastTp = null, sigKey = "";
  const reset = () => { pDir = 0; pBar = null; pExt = null; pTgt = null; };

  for (let i = 0; i < k.length; i++) {
    const b = k[i];
    // range = H1 sebelum H1 yang memuat bar ini (setara high[1]/low[1] dengan lookahead_on)
    const cs = Math.floor(b.t / W) * W;
    while (p + 1 < h1.length && h1[p + 1].t <= cs) p++;
    const prev = p < 0 ? -1 : (h1[p].t === cs ? p - 1 : p);
    const rng = prev >= 0 ? h1[prev] : null;
    const rH = rng ? rng.h : null, rL = rng ? rng.l : null;
    lastRng = rng ? { h: rH, l: rL } : null;

    const bullSweep = rL != null && b.l < rL && b.c > rL;
    const bearSweep = rH != null && b.h > rH && b.c < rH;

    if (pDir !== 0 && i - pBar > c.maxWait) reset();
    if (bullSweep && !bearSweep) { pDir = 1; pBar = i; pExt = b.l; pTgt = rH; pRng = [rL, rH]; }
    else if (bearSweep && !bullSweep) { pDir = -1; pBar = i; pExt = b.h; pTgt = rL; pRng = [rL, rH]; }

    if (pDir === 1 && b.h >= pTgt) reset();
    else if (pDir === -1 && b.l <= pTgt) reset();

    // Mode perbaikan (bukan Pine persis): "cancel" = batal bila harga menembus ekstrem sweep tanpa reclaim; "extreme" = SL di ekstrem terendah/tertinggi sejak sweep.
    if (c.mode === "cancel") { if (pDir === 1 && i > pBar && b.l < pExt) reset(); else if (pDir === -1 && i > pBar && b.h > pExt) reset(); }
    else if (c.mode === "extreme") { if (pDir === 1 && i > pBar) pExt = Math.min(pExt, b.l); else if (pDir === -1 && i > pBar) pExt = Math.max(pExt, b.h); }

    const pv = i > 0 ? k[i - 1] : null;
    const okSide = (d) => c.mode === "pine" || (d === 1 ? b.c > pExt : b.c < pExt);   // SL harus di sisi yang benar
    const longSig = pDir === 1 && i > pBar && pv && b.c > pv.h && b.c > b.o && !act && okSide(1);
    const shortSig = pDir === -1 && i > pBar && pv && b.c < pv.l && b.c < b.o && !act && okSide(-1);

    if (longSig || shortSig) {
      act = true; dir = longSig ? 1 : -1; sigBar = i; ent = b.c; sl = pExt;
      const risk = Math.abs(ent - sl);
      tp = R.map((r) => ent + dir * risk * r);
      tp1Hit = false; tp2Hit = false; lastTp = null; sigKey = String(b.t);
      events.push({ type: "signal", i, t: b.t, closeT: b.t, dir, ent, sl, risk, tp, R, rangeLow: pRng[0], rangeHigh: pRng[1], key: sigKey, bad: dir === 1 ? sl >= ent : sl <= ent });
    }

    if (act && i > sigBar) {
      const stopNow = dir === 1 ? b.l <= sl : b.h >= sl;
      const t1 = !tp1Hit && (dir === 1 ? b.h >= tp[0] : b.l <= tp[0]);
      const t2 = !tp2Hit && (dir === 1 ? b.h >= tp[1] : b.l <= tp[1]);
      const t3 = dir === 1 ? b.h >= tp[2] : b.l <= tp[2];
      if (stopNow || t1 || t2 || t3) {
        const name = stopNow ? "SL" : t3 ? "TP3" : t2 ? "TP2" : "TP1";
        const price = stopNow ? sl : t3 ? tp[2] : t2 ? tp[1] : tp[0];
        const lastBefore = lastTp ? { ...lastTp } : null;
        if (!stopNow) {
          lastTp = { name, price };
          tp1Hit = tp1Hit || t1 || t2 || t3;
          tp2Hit = tp2Hit || t2 || t3;
        }
        events.push({ type: "hit", i, t: b.t, closeT: b.t, dir, name, price, lastTp: stopNow ? lastBefore : null, key: sigKey, ent, sl });
        if (stopNow || t3) { act = false; dir = 0; sigBar = null; tp1Hit = false; tp2Hit = false; }
      }
    }
    if (longSig || shortSig) reset();
  }
  return { events, range: lastRng, pending: pDir !== 0 ? { dir: pDir, ext: pExt, waitLeft: c.maxWait - (k.length - 1 - pBar) } : null };
}

// ---------------------------------------------------------------- sesi pasar + keramaian (v27)
// Sesi dihitung dari jam buka/tutup London dan New York (otomatis ikut jam musim panas/dingin), lalu ditampilkan terpisah dalam WIB (UTC+7) dan UTC.
//   London = 08:00-16:00 Europe/London, New York = 08:00-17:00 America/New_York. Asia = di luar keduanya (sekitar 05:00-15:00 WIB di musim dingin).
// Keramaian dihitung dari data broker sendiri (H1 pair itu): rata-rata rentang candle jam itu dibanding rata-rata semua jam. Hanya informasi, BUKAN filter sinyal.
const SESS_DEF = { london: ["Europe/London", 8, 16], ny: ["America/New_York", 8, 17] };
const dtfs = {};
function tzOffset(tz, t) {     // selisih jam lokal terhadap UTC (ms) pada waktu t
  const f = (dtfs[tz] ||= new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }));
  const p = {}; for (const x of f.formatToParts(new Date(t))) p[x.type] = +x.value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}
function localToUtc(tz, y, mo, d, h) {   // jam dinding lokal -> epoch UTC
  const w = Date.UTC(y, mo, d, h), t1 = w - tzOffset(tz, w);
  return w - tzOffset(tz, t1);
}
function sessParts(t) {
  const d0 = new Date(t), y = d0.getUTCFullYear(), mo = d0.getUTCMonth(), d = d0.getUTCDate(), iv = { london: [], ny: [] }, b = [];
  for (let k = -1; k <= 1; k++) for (const n of Object.keys(SESS_DEF)) {
    const [tz, o, c] = SESS_DEF[n], a = localToUtc(tz, y, mo, d + k, o), z = localToUtc(tz, y, mo, d + k, c);
    iv[n].push([a, z]); b.push(a, z);
  }
  const inn = (n) => iv[n].some(([a, z]) => t >= a && t < z), L = inn("london"), N = inn("ny");
  return { name: L && N ? "London+NY" : L ? "London" : N ? "NY" : "Asia", b };
}
// Sesi pada waktu t (epoch ms): { name, start, end, next } ; start/end epoch ms, next = nama sesi berikutnya
export function sessionAt(t) {
  const { name, b } = sessParts(t), start = Math.max(...b.filter((x) => x <= t)), end = Math.min(...b.filter((x) => x > t));
  return { name, start, end, next: sessParts(end).name };
}
// Profil keramaian per jam UTC dari candle H1: ratio[j] = rata-rata (high-low)/close pada jam j dibanding rata-rata semua candle (null bila < 8 candle).
export function hourProfile(h1) {
  const s = new Array(24).fill(0), n = new Array(24).fill(0); let tot = 0, cnt = 0;
  for (const x of h1 || []) { const r = (x.h - x.l) / x.c; if (!isFinite(r) || !(x.c > 0)) continue; const j = new Date(x.t).getUTCHours(); s[j] += r; n[j]++; tot += r; cnt++; }
  const avg = cnt ? tot / cnt : 0;
  return { avg, n, ratio: s.map((v, j) => (n[j] >= 8 && avg > 0 ? v / n[j] / avg : null)) };
}
export const busyLabel = (r) => (r == null ? null : r >= 1.2 ? "RAMAI" : r <= 0.8 ? "SEPI" : "NORMAL");
const p2 = (n) => String(n).padStart(2, "0"), hm = (t, offH) => { const d = new Date(t + offH * 3600000); return p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes()); };
// Dua baris teks terpisah: wib (UTC+7) dan utc. Isi sama, hanya zona waktunya yang berbeda. h1 = candle H1 pair itu (untuk keramaian), t = waktu (epoch ms).
export function sessionLines(h1, t, prefix = "Sesi sekarang") {
  const s = sessionAt(t), prof = hourProfile(h1), r = prof.ratio[new Date(t).getUTCHours()], lb = busyLabel(r);
  // v28: keramaian sesi BERIKUTNYA = rata-rata rasio semua jam UTC di dalam sesi itu (jam tanpa data cukup dilewati)
  const nEnd = sessionAt(s.end).end, rs = [];
  for (let x = s.end; x < nEnd; x += 3600000) { const v = prof.ratio[new Date(x).getUTCHours()]; if (v != null) rs.push(v); }
  const nr = rs.length ? rs.reduce((a, c) => a + c, 0) / rs.length : null, nl = busyLabel(nr);
  const f1 = (v) => v.toFixed(1).replace(".", ",");
  const busy = lb ? `${lb} (±${f1(r)}× normal)` : "keramaian: data jam ini kurang";
  const nxt = nl ? ` ${nl} (±${f1(nr)}×)` : "";
  const mk = (off, z) => `${prefix}: ${s.name} · ${busy} · ${hm(s.start, off)}-${hm(s.end, off)} ${z} · berikutnya ${s.next}${nxt} ${hm(s.end, off)} ${z}`;
  const sh = (off, z) => `${z} ${hm(s.start, off)}-${hm(s.end, off)} · berikutnya ${s.next} ${hm(s.end, off)}`;   // v29: versi singkat untuk tampilan halaman
  return { wib: mk(7, "WIB"), utc: mk(0, "UTC"), wibShort: sh(7, "WIB"), utcShort: sh(0, "UTC"), name: s.name, label: lb, ratio: r, nextName: s.next, nextLabel: nl, nextRatio: nr };
}

// ---------------------------------------------------------------- data MT5
export const tfName = { 5: "M5", 15: "M15", 30: "M30", 60: "H1" };
const toJson = async (u, ms = 15000) => {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(u, { signal: c.signal }); const j = await r.json().catch(() => ({})); return { ok: r.ok, status: r.status, j }; }
  finally { clearTimeout(t); }
};
const agg = (k, min) => {
  const w = min * 60000, o = [];
  for (const x of k) {
    const b = Math.floor(x.t / w) * w, l = o[o.length - 1];
    if (l && l.t === b) { l.h = Math.max(l.h, x.h); l.l = Math.min(l.l, x.l); l.c = x.c; }
    else o.push({ t: b, o: x.o, h: x.h, l: x.l, c: x.c });
  }
  return o;
};
// v40: base "gh:pemilik/repo" = baca candles.json dari cabang data repo aplikasi sinyal (tanpa server)
const ghCache = {};
async function ghDoc(repo) {
  const c = ghCache[repo] ||= { at: 0, doc: null, job: null };
  const node = typeof process !== "undefined" && process.env ? process.env : null;
  if (c.doc && Date.now() - c.at < (node ? 15000 : 75000)) return c.doc;
  c.job ||= (async () => {
    const h = { Accept: "application/vnd.github.raw+json" };
    if (node && node.GITHUB_TOKEN) h.Authorization = "Bearer " + node.GITHUB_TOKEN;
    let r = await fetch(`https://api.github.com/repos/${repo}/contents/candles.json?ref=data`, { headers: h, cache: "no-cache" }).catch(() => null);
    if (!r || !r.ok) r = await fetch(`https://raw.githubusercontent.com/${repo}/data/candles.json`, { cache: "no-store" });
    if (!r.ok) throw new Error("data MT5 belum diterbitkan (HTTP " + r.status + ")");
    c.doc = await r.json(); c.at = Date.now(); return c.doc;
  })().finally(() => { c.job = null; });
  return c.job;
}
async function ghCandles(repo, sym, n) {
  const x = (await ghDoc(repo)).rows[`${sym}:${n}`];
  if (!x) return { ok: false, status: 404, j: { error: `belum ada data MT5 ${sym} ${n}` } };
  return { ok: true, status: 200, j: { rows: x.rows, broker: x.broker, age: Math.round(Date.now() / 1000 - x.t) } };
}

export async function loadMt5(base, sym, T, offH = 0) {
  const get = (n) => base.startsWith("gh:") ? ghCandles(base.slice(3), sym, n) : toJson(`${base}/api/candles?symbol=${sym}&tf=${n}`);
  const old = (x, n) => x.age != null && x.age > (+n) * 60 + 900;
  let { ok, status, j } = await get(tfName[T]);
  let fromM5 = false;
  if ((ok && old(j, T)) || (!ok && T !== "5")) {
    if (T !== "5") { const m = await get("M5"); if (m.ok && !old(m.j, 5)) { ({ ok, status, j } = m); fromM5 = true; } }
  }
  if (!ok) throw new Error(j.error || "HTTP " + status);
  if (!fromM5 && old(j, T)) throw new Error(`data MT5 sudah lama (${Math.round(j.age / 60)} menit): EA mati atau pasar tutup`);
  const off = (+offH || 0) * 3600000;
  let k = j.rows.map((x) => ({ t: x[0] * 1000 - off, o: x[1], h: x[2], l: x[3], c: x[4] }));
  if (fromM5) k = agg(k, +T).slice(1);
  const snap = Date.now() - (j.age || 0) * 1000;
  while (k.length && k[k.length - 1].t + (+T) * 60000 > snap) k.pop();   // buang candle yang masih berjalan
  if (k.length < 30) throw new Error("data MT5 kurang (" + k.length + " candle)");
  return { k, name: "MT5 " + (j.broker || sym) };
}


// ---------------------------------------------------------------- data cadangan: Yahoo Finance (tanpa kunci API)
// Dipakai HANYA bila data MT5 gagal. Harga Yahoo bisa beda beberapa dolar dari broker MT5, jadi sinyal bisa sedikit beda.
export const YAHOO_SYM = { XAUUSD: ["XAUUSD=X", "GC=F"], NAS100: ["NQ=F"], BTCUSD: ["BTC-USD"] };   // BTCUSD (v20): spot Bitcoin gabungan bursa, 24/7, tanpa tanda "="    // NAS100: futures Nasdaq-100 (^NDX tidak dipakai: bar jamnya mulai :30 dan hanya jam bursa, range H1 jadi meleset)   // spot dulu, lalu futures emas (harga futures bisa beda dari spot)
const YAHOO_IV = { 5: ["5m", "60d"], 15: ["15m", "60d"], 30: ["30m", "60d"], 60: ["60m", "60d"] };
export function parseYahoo(j, T, now = Date.now()) {
  const r = j && j.chart && j.chart.result && j.chart.result[0];
  if (!r || !r.timestamp || !r.indicators || !r.indicators.quote) throw new Error("Yahoo: " + ((j && j.chart && j.chart.error && j.chart.error.description) || "tidak ada hasil"));
  const q = r.indicators.quote[0], k = [];
  r.timestamp.forEach((s, i) => { const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i]; if ([o, h, l, c].every((x) => x != null && isFinite(x))) k.push({ t: s * 1000, o, h, l, c }); });
  while (k.length && k[k.length - 1].t + (+T) * 60000 > now) k.pop();                 // buang candle yang masih berjalan
  if (k.length < 30) throw new Error("Yahoo: data kurang (" + k.length + " candle)");
  const ageMin = (now - (k[k.length - 1].t + (+T) * 60000)) / 60000;
  if (ageMin > (+T) * 3 + 20) throw new Error(`Yahoo: data sudah lama (${Math.round(ageMin)} menit): pasar tutup`);
  return k;
}
// ys = simbol Yahoo persis (mis. "XAUUSD=X"). Tanda "=" HARUS dikirim apa adanya; bila di-encode (%3D) Yahoo menjawab 404.
export async function loadYahoo(ys, T) {
  const iv = YAHOO_IV[+T];
  if (!iv) throw new Error(`Yahoo: TF ${T} tidak didukung`);
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${ys}?interval=${iv[0]}&range=${iv[1]}`;
  const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(u, { signal: c.signal, headers: { "User-Agent": "Mozilla/5.0 (compatible; crt-notifier)" } });
    if (!r.ok) throw new Error(`Yahoo ${ys}: HTTP ${r.status}`);
    const fut = ys.endsWith("=F") ? ", futures: harga bisa beda dari CFD broker dan tertunda" : "";
    return { k: parseYahoo(await r.json(), T), name: `Yahoo ${ys} (CADANGAN, harga bisa beda dari broker${fut})` };
  } finally { clearTimeout(t); }
}
// ---------------------------------------------------------------- data cadangan utama: Twelve Data (spot XAU/USD, butuh kunci API gratis)
// Urutan cadangan: MT5 -> Twelve Data (bila TWELVE_KEY ada) -> Yahoo. Batas gratis 800 kredit/hari, jadi ada penghitung jatah harian + cache H1 per run.
export const TD_SYM = { XAUUSD: "XAU/USD" };   // BTCUSD (v20) sengaja tidak ada: Yahoo BTC-USD sudah cukup dekat dan jatah Twelve tidak bertambah. NAS100 sengaja tidak ada: indeks tidak termasuk paket gratis Twelve Data. Isi opts.tdSyms = {NAS100:"..."} bila punya paket yang mendukung.
// Nama instrumen di aplikasi sinyal (kunci yang dikirim EA SinyalMT5): emas = "XAUUSD", Nasdaq = "NASDAQ" (bukan NAS100). Nama simbol broker (NAS100/USTEC/...) diatur di input EA, bukan di sini.
export const MT5_KEY = { NAS100: "NASDAQ" };   // BTCUSD tidak perlu dipetakan: EA SinyalMT5 v1.10 mengirim kunci "BTCUSD"
// opts.mt5Map = {NAS100:"..."} menimpa kunci di atas (jarang perlu).
const TD_IV = { 5: ["5min", 1500], 15: ["15min", 1000], 30: ["30min", 800], 60: ["1h", 500] };   // [interval, jumlah candle]
export function parseTwelve(j, T, now = Date.now()) {
  if (!j || j.status === "error" || !Array.isArray(j.values)) throw new Error("Twelve Data: " + ((j && j.message) || "tidak ada hasil"));
  const k = [];
  for (const v of j.values) {
    const t = Date.parse(String(v.datetime).replace(" ", "T") + "Z"), o = +v.open, h = +v.high, l = +v.low, c = +v.close;
    if ([t, o, h, l, c].every(isFinite)) k.push({ t, o, h, l, c });
  }
  k.sort((a, b) => a.t - b.t);
  while (k.length && k[k.length - 1].t + (+T) * 60000 > now) k.pop();                 // buang candle yang masih berjalan
  if (k.length < 30) throw new Error("Twelve Data: data kurang (" + k.length + " candle)");
  const ageMin = (now - (k[k.length - 1].t + (+T) * 60000)) / 60000;
  if (ageMin > (+T) * 3 + 20) throw new Error(`Twelve Data: data sudah lama (${Math.round(ageMin)} menit): pasar tutup`);
  return k;
}
export async function loadTwelve(tdSym, T, key) {
  const iv = TD_IV[+T];
  if (!iv) throw new Error(`Twelve Data: TF ${T} tidak didukung`);
  const u = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(tdSym)}&interval=${iv[0]}&outputsize=${iv[1]}&order=ASC&timezone=UTC&apikey=${encodeURIComponent(key)}`;
  const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(u, { signal: c.signal });
    const j = await r.json().catch(() => null);
    if (!j && !r.ok) throw new Error(`Twelve Data ${tdSym}: HTTP ${r.status}`);
    return { k: parseTwelve(j, T), name: `Twelve Data ${tdSym} (CADANGAN spot, harga dekat broker tetapi bisa beda sedikit)` };
  } catch (e) { throw new Error((e.name === "AbortError" ? "Twelve Data: timeout" : String(e.message)).split(key).join("***")); }   // kunci API tidak boleh bocor ke log
  finally { clearTimeout(t); }
}

// MT5 dulu; bila gagal dan cadangan tidak dimatikan: Twelve Data (bila ada kunci), lalu tiap simbol Yahoo. TF dan H1 selalu dari SATU sumber yang sama.
// opts: { tdKey, tdSym, budget:{use():bool, n, max}, cache:Map, tdState:{last:{},h1:null} (disimpan di state.json), now }  (semuanya opsional)
export async function loadPair(base, sym, T, offH, backup = true, opts = {}) {
  const ms = (opts.mt5Map && opts.mt5Map[sym]) || MT5_KEY[sym] || sym;
  try { return { b: await loadMt5(base, ms, T, offH), h: await loadMt5(base, ms, "60", offH), note: null }; }
  catch (e) {
    if (!backup) throw e;
    const errs = [], tdSym = opts.tdKey ? ((opts.tdSyms && opts.tdSyms[sym]) || (sym === "XAUUSD" ? opts.tdSym : "") || TD_SYM[sym] || null) : null;   // TD_SYMBOL (opts.tdSym) hanya untuk emas
    if (tdSym) {
      const now = opts.now || Date.now(), st = opts.tdState, bk = (tf) => Math.floor(now / (+tf * 60000));
      // Hemat jatah: cadangan hanya diambil sekali per candle baru yang tertutup (M5 tiap 5 menit, M30 tiap 30 menit, dst); H1 disimpan di state antar run.
      if (st && st.last[sym + ":" + T] === bk(T)) return { skip: true, note: "data cadangan sudah diambil untuk candle ini, dilewati" };
      const done = (r, tf) => r.k.length && r.k[r.k.length - 1].t + (+tf) * 60000 >= bk(tf) * (+tf) * 60000;   // candle yang baru tutup sudah ada di data
      const tdGet = (tf) => {
        const ck = tdSym + ":" + tf;
        if (opts.cache && opts.cache.has(ck)) return opts.cache.get(ck);
        const p = (async () => {
          if (opts.budget && !opts.budget.use()) throw new Error(`jatah harian Twelve Data habis (${opts.budget.n}/${opts.budget.max})`);
          return loadTwelve(tdSym, tf, opts.tdKey);
        })();
        if (opts.cache) opts.cache.set(ck, p);
        return p;
      };
      const getH1 = async () => {
        if (st && st.h1 && st.h1.sym === tdSym && st.h1.bucket === bk(60)) return { k: st.h1.k, name: st.h1.name };
        const r = await tdGet("60");
        if (st && done(r, 60)) st.h1 = { sym: tdSym, bucket: bk(60), k: r.k.slice(-300), name: r.name };
        return r;
      };
      try {
        const b = +T === 60 ? await getH1() : await tdGet(String(T)), h = +T === 60 ? b : await getH1();
        if (st && done(b, T)) st.last[sym + ":" + T] = bk(T);
        return { b, h, note: "MT5 gagal (" + e.message + "), memakai data cadangan Twelve Data" };
      } catch (e2) {
        if (st && /sudah lama/.test(e2.message)) st.last[sym + ":" + T] = bk(T);   // pasar tutup: jangan ulangi sampai candle berikutnya
        errs.push(e2.message);
      }
    }
    const cands = YAHOO_SYM[sym];
    if (!cands) throw new Error(e.message + " | cadangan: " + [...errs, sym + " tidak didukung"].join("; "));
    for (const ys of cands) {
      try { return { b: await loadYahoo(ys, T), h: await loadYahoo(ys, "60"), note: "MT5 gagal (" + e.message + "), memakai data cadangan" + (errs.length ? " | simbol dilewati: " + errs.join("; ") : "") }; }
      catch (e2) { errs.push(e2.message); }
    }
    throw new Error(e.message + " | cadangan: " + errs.join("; "));
  }
}


// ---------------------------------------------------------------- info tambahan untuk TAMPILAN (v31)
// Hanya dibaca halaman web (EMA di grafik, ringkasan teknikal, statistik riwayat). TIDAK dipakai mesin sinyal runCrt dan tidak mengubah sinyal/notifikasi.
export function emaSeries(c, n) {                 // EMA awal = rata-rata n harga pertama (sama seperti TradingView); null sebelum cukup data
  const out = new Array(c.length).fill(null);
  if (c.length < n) return out;
  let e = 0; for (let i = 0; i < n; i++) e += c[i]; e /= n; out[n - 1] = e;
  const a = 2 / (n + 1);
  for (let i = n; i < c.length; i++) { e = c[i] * a + e * (1 - a); out[i] = e; }
  return out;
}
export function rsiLast(c, n = 14) {              // RSI Wilder (RMA), nilai candle terakhir
  if (c.length < n + 1) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d >= 0) g += d; else l -= d; }
  g /= n; l /= n;
  for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + (d > 0 ? d : 0)) / n; l = (l * (n - 1) + (d < 0 ? -d : 0)) / n; }
  return l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
}
export function atrLast(k, n = 14) {              // ATR Wilder (RMA) dari true range, nilai candle terakhir
  if (k.length < n + 1) return null;
  const tr = (i) => Math.max(k[i].h - k[i].l, Math.abs(k[i].h - k[i - 1].c), Math.abs(k[i].l - k[i - 1].c));
  let a = 0; for (let i = 1; i <= n; i++) a += tr(i); a /= n;
  for (let i = n + 1; i < k.length; i++) a = (a * (n - 1) + tr(i)) / n;
  return a;
}
// Perubahan harga close terakhir terhadap close candle sekitar 24 jam sebelumnya. null bila data kurang atau ada celah (pasar tutup) agar tidak menyesatkan.
export function change24h(k, T) {
  if (!k || !k.length) return null;
  const W = +T * 60000, last = k[k.length - 1], want = last.t + W - 86400000;
  let j = -1; for (let i = k.length - 1; i >= 0; i--) if (k[i].t + W <= want) { j = i; break; }
  if (j < 0 || want - (k[j].t + W) > Math.max(3 * W, 3600000)) return null;
  const d = last.c - k[j].c; return { abs: d, pct: (d / k[j].c) * 100 };
}
export function calcInfo(k, T) {
  const c = k.map((x) => x.c), e = [20, 50, 100].map((n) => emaSeries(c, n)), at = (a) => (a.length ? a[a.length - 1] : null);
  return { ema: e, e20: at(e[0]), e50: at(e[1]), e100: at(e[2]), rsi: rsiLast(c, 14), atr: atrLast(k, 14), chg24: change24h(k, T), close: c.length ? c[c.length - 1] : null };
}
// Statistik dari events runCrt pada data yang dimuat. Aturan hitung SAMA dengan backtest.mjs (tahan sampai SL atau TP3: SL = -1R, TP3 = +R3), tanpa spread. Trade yang masih jalan tidak dihitung.
export function tradeStats(events) {
  const tr = new Map();
  for (const e of events) {
    if (e.type === "signal") tr.set(e.key, { sig: e, hits: [], res: null });
    else { const x = tr.get(e.key); if (!x) continue; x.hits.push(e.name); if (!x.res && (e.name === "SL" || e.name === "TP3")) x.res = e.name; }
  }
  let n = 0, wins = 0, tp1 = 0, tp2 = 0, gw = 0, gl = 0, cum = 0, peak = 0, dd = 0, open = 0;
  for (const x of tr.values()) {
    if (!x.res) { open++; continue; }
    n++;
    const r = x.res === "SL" ? -1 : x.sig.R[2];
    if (r > 0) { wins++; gw += r; } else gl += -r;
    if (x.hits.some((h) => h.startsWith("TP"))) tp1++;
    if (x.hits.some((h) => h === "TP2" || h === "TP3")) tp2++;               // win rate dihitung bila minimal TP2 tercapai (walau akhirnya SL)
    cum += r; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum);
  }
  return { n, open, wins, losses: n - wins, tp1, tp2, winRate: n ? (tp2 / n) * 100 : null, winRateTP3: n ? (wins / n) * 100 : null, tp1Rate: n ? (tp1 / n) * 100 : null, pf: gl > 0 ? gw / gl : null, totalR: cum, maxDD: dd };
}
