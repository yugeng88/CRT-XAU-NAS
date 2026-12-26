// Peringatan pasar akan tutup (sama dengan market_hours.py di aplikasi sinyal).
// Jadwal umum emas dan indeks CFD: tutup Jumat 17.00 waktu New York, buka lagi Minggu 17.00 waktu New York.
// Jam New York dihitung dari aturan jam musim panas AS, jadi jam WIB menyesuaikan otomatis.
// Variabel (semua opsional): MARKET_WARN=0 (matikan), MARKET_WARN_MIN=60,15, MARKET_WEEKLY_CLOSE="FRI 17:00",
//   MARKET_WEEKLY_OPEN="SUN 17:00", MARKET_DAILY_BREAK="17:00-18:00" (bawaan mati), MARKET_CLOSE_SHIFT_MIN=0,
//   MARKET_LABEL="XAUUSD dan NAS100"
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const DAYMAP = { MON: 0, TUE: 1, WED: 2, THU: 3, FRI: 4, SAT: 5, SUN: 6 };
const wdOf = (ms) => (new Date(ms).getUTCDay() + 6) % 7;                 // Senin = 0
const p2 = (n) => String(n).padStart(2, "0");

const nthSunday = (y, m, n) => Date.UTC(y, m, 1 + ((6 - wdOf(Date.UTC(y, m, 1))) % 7) + 7 * (n - 1));
const isDst = (ms) => {
  const y = new Date(ms).getUTCFullYear();
  return ms >= nthSunday(y, 2, 2) + 7 * HOUR && ms < nthSunday(y, 10, 1) + 6 * HOUR;   // 02.00 EST / 02.00 EDT
};
export const nyOffsetHours = (ms) => (isDst(ms) ? -4 : -5);
const nyToUtc = (local) => { const c = local + 4 * HOUR; return isDst(c) ? c : local + 5 * HOUR; };   // local = jam dinding NY sebagai ms
const utcToNy = (ms) => ms + nyOffsetHours(ms) * HOUR;

const hm = (s, d) => { const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(s || ""); return m ? [+m[1], +m[2]] : hm(d, d); };
const dayHm = (s, d) => {
  const m = /^\s*([A-Za-z]{3})\w*\s+(\d{1,2}:\d{2})\s*$/.exec(s || "");
  if (m && DAYMAP[m[1].toUpperCase()] != null) return [DAYMAP[m[1].toUpperCase()], ...hm(m[2], "17:00")];
  return dayHm(d, d);
};
export function marketConfig(env = process.env) {
  const warn = [...new Set(String(env.MARKET_WARN_MIN ?? "60,15").split(",").map((x) => parseInt(x, 10)).filter((x) => x > 0))].sort((a, b) => a - b);
  const brk = String(env.MARKET_DAILY_BREAK || "").trim();
  return {
    on: String(env.MARKET_WARN ?? "1").trim() !== "0" && warn.length > 0,
    warn,
    close: dayHm(env.MARKET_WEEKLY_CLOSE, "FRI 17:00"),
    open: dayHm(env.MARKET_WEEKLY_OPEN, "SUN 17:00"),
    brk: brk.includes("-") ? brk.split("-").slice(0, 2).map((x) => hm(x, "17:00")) : null,
    shift: Math.trunc(+env.MARKET_CLOSE_SHIFT_MIN || 0),
    label: String(env.MARKET_LABEL || "XAUUSD dan NAS100").trim(),
  };
}

export function marketEvents(now, cfg = marketConfig(), days = 9) {
  const base = Math.floor(utcToNy(now) / DAY) * DAY - DAY;
  const [cd, ch, cm] = cfg.close, [od, oh, om] = cfg.open, out = [];
  for (let i = 0; i < days + 2; i++) {
    const day = base + i * DAY, wd = wdOf(day);
    if (wd === cd) {
      const ahead = ((od - cd + 7) % 7) || 7;
      out.push({ kind: "weekly", at: nyToUtc(day + (ch * 60 + cm) * MIN) + cfg.shift * MIN, reopen: nyToUtc(day + ahead * DAY + (oh * 60 + om) * MIN) });
    } else if (cfg.brk && wd < 5) {
      const [[bh, bm], [eh, em]] = cfg.brk;
      let end = day + (eh * 60 + em) * MIN;
      if (eh * 60 + em <= bh * 60 + bm) end += DAY;
      out.push({ kind: "daily", at: nyToUtc(day + (bh * 60 + bm) * MIN) + cfg.shift * MIN, reopen: nyToUtc(end) });
    }
  }
  return out.filter((e) => e.at > now).sort((a, b) => a.at - b.at);
}

const wib = (ms) => { const d = new Date(ms + 7 * HOUR); return `${HARI[wdOf(d.getTime())]} ${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${p2(d.getUTCHours())}.${p2(d.getUTCMinutes())} WIB`; };
const nyText = (ms) => { const d = new Date(utcToNy(ms)); return `${HARI[wdOf(d.getTime())]} ${p2(d.getUTCHours())}.${p2(d.getUTCMinutes())} New York`; };

export function buildMarket(ev, minutes, label) {
  const weekly = ev.kind === "weekly";
  const title = weekly ? `⏰ PASAR TUTUP AKHIR PEKAN ${minutes} MENIT LAGI` : `⏰ JEDA HARIAN PASAR ${minutes} MENIT LAGI`;
  const extra = weekly ? "Tutup posisi atau perketat SL sebelum celah akhir pekan. BTCUSD tidak terpengaruh (pasar kripto buka terus)."
    : "Spread bisa melebar dan harga bisa meloncat saat jeda.";
  return { title, message: `${label} tutup ${wib(ev.at)} (${nyText(ev.at)}).\nBuka lagi ${wib(ev.reopen)}.\n${extra}\nJam ini perkiraan umum; cek jadwal broker Anda. Bukan saran investasi.` };
}

// Peringatan yang perlu dikirim sekarang: satu per kejadian (yang paling mendesak).
// alsoMark = kunci peringatan yang lebih jauh, agar tidak ikut terkirim belakangan.
export function due(now, cfg = marketConfig()) {
  if (!cfg.on) return [];
  const out = [];
  for (const ev of marketEvents(now, cfg, 2)) {
    const left = (ev.at - now) / MIN, hit = cfg.warn.filter((m) => left <= m);
    if (!hit.length) continue;
    const m = Math.min(...hit), stamp = new Date(ev.at).toISOString().slice(0, 16).replace(/[-:T]/g, "");
    const { title, message } = buildMarket(ev, m, cfg.label);
    out.push({ kind: ev.kind, minutes: m, key: `mkt:${ev.kind}:${stamp}:${m}`, alsoMark: cfg.warn.filter((x) => x > m).map((x) => `mkt:${ev.kind}:${stamp}:${x}`), title, message, at: ev.at });
  }
  return out;
}

// Kapan batas peringatan berikutnya tercapai (ms), supaya loop bangun tepat waktu. Infinity bila tidak ada.
export function nextThreshold(now, cfg = marketConfig()) {
  if (!cfg.on) return Infinity;
  let w = Infinity;
  for (const ev of marketEvents(now, cfg, 9)) for (const m of cfg.warn) { const t = ev.at - m * MIN; if (t > now && t < w) w = t; }
  return w;
}
