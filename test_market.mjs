// Uji: node --test test_market.mjs   (tanpa internet)
import test from "node:test";
import assert from "node:assert/strict";
import { marketConfig, marketEvents, due, nextThreshold, nyOffsetHours } from "./market_hours.mjs";
import { marketWarnings } from "./crt_notify.mjs";

const U = (...a) => Date.UTC(...a);
const cfg = (env = {}) => marketConfig(env);

test("aturan jam musim panas New York", () => {
  assert.equal(nyOffsetHours(U(2026, 11, 25, 12)), -5);
  assert.equal(nyOffsetHours(U(2026, 6, 10, 12)), -4);
  assert.equal(nyOffsetHours(U(2026, 2, 8, 6, 59)), -5);
  assert.equal(nyOffsetHours(U(2026, 2, 8, 7, 0)), -4);
  assert.equal(nyOffsetHours(U(2026, 10, 1, 5, 59)), -4);
  assert.equal(nyOffsetHours(U(2026, 10, 1, 6, 0)), -5);
});

test("tutup akhir pekan musim dingin: Sabtu 05.00 WIB", () => {
  const ev = marketEvents(U(2026, 11, 24, 12), cfg())[0];
  assert.equal(ev.kind, "weekly");
  assert.equal(ev.at, U(2026, 11, 25, 22, 0));
  assert.equal(ev.reopen, U(2026, 11, 27, 22, 0));
  const d = due(U(2026, 11, 25, 21, 10), cfg());
  assert.equal(d.length, 1);
  assert.equal(d[0].minutes, 60);
  assert.match(d[0].message, /Sabtu 26 Des 05\.00 WIB/);
  assert.match(d[0].message, /Jumat 17\.00 New York/);
  assert.match(d[0].message, /Senin 28 Des 05\.00 WIB/);
  assert.match(d[0].title, /60 MENIT/);
});

test("musim panas: Sabtu 04.00 WIB", () => {
  assert.match(due(U(2026, 6, 10, 20, 30), cfg())[0].message, /Sabtu 11 Jul 04\.00 WIB/);
});

test("hanya yang paling mendesak, yang lebih jauh ditandai", () => {
  const d = due(U(2026, 11, 25, 21, 46), cfg());
  assert.equal(d.length, 1);
  assert.equal(d[0].minutes, 15);
  assert.deepEqual(d[0].alsoMark, ["mkt:weekly:202612252200:60"]);
});

test("jauh sebelum, sesudah tutup, dan tengah pekan: tidak ada", () => {
  assert.deepEqual(due(U(2026, 11, 25, 12), cfg()), []);
  assert.deepEqual(due(U(2026, 11, 25, 22, 1), cfg()), []);
  assert.deepEqual(due(U(2026, 11, 23, 21, 30), cfg()), []);
});

test("jeda harian bila diaktifkan; Jumat tetap akhir pekan", () => {
  const c = cfg({ MARKET_DAILY_BREAK: "17:00-18:00" });
  const d = due(U(2026, 11, 22, 21, 30), c);
  assert.equal(d[0].kind, "daily");
  assert.match(d[0].message, /Rabu 23 Des 06\.00 WIB/);
  assert.equal(due(U(2026, 11, 25, 21, 10), c)[0].kind, "weekly");
});

test("matikan, geser jam, dan pengaturan ngawur", () => {
  assert.deepEqual(due(U(2026, 11, 25, 21, 10), cfg({ MARKET_WARN: "0" })), []);
  const c = cfg({ MARKET_CLOSE_SHIFT_MIN: "-5", MARKET_WARN_MIN: "30" });
  assert.equal(marketEvents(U(2026, 11, 24), c)[0].at, U(2026, 11, 25, 21, 55));
  assert.equal(due(U(2026, 11, 25, 21, 30), c)[0].minutes, 30);
  assert.deepEqual(due(U(2026, 11, 25, 21, 20), c), []);
  const bad = cfg({ MARKET_WEEKLY_CLOSE: "ngawur", MARKET_WARN_MIN: "x,60" });
  assert.equal(marketEvents(U(2026, 11, 24), bad)[0].at, U(2026, 11, 25, 22, 0));
  assert.deepEqual(bad.warn, [60]);
});

test("nextThreshold: batas berikutnya, tidak pernah di masa lalu", () => {
  assert.equal(nextThreshold(U(2026, 11, 25, 12), cfg()), U(2026, 11, 25, 21, 0));
  assert.equal(nextThreshold(U(2026, 11, 25, 21, 10), cfg()), U(2026, 11, 25, 21, 45));
  assert.equal(nextThreshold(U(2026, 11, 25, 21, 50), cfg()), U(2027, 0, 1, 21, 0));   // lewat batas 15 menit: berikutnya Jumat depan, 60 menit sebelum tutup
  assert.equal(nextThreshold(U(2026, 11, 25, 12), cfg({ MARKET_WARN: "0" })), Infinity);
});

test("marketWarnings: kirim sekali, gagal kirim dicoba lagi, ditandai di state", async () => {
  const sent = [], state = { seen: {} };
  const ok = async (m) => { sent.push(m); return { ok: true }; };
  const t = U(2026, 11, 25, 21, 10);
  assert.deepEqual(await marketWarnings(state, t, ok, cfg()), { sent: 1, failed: 0 });
  assert.deepEqual(await marketWarnings(state, t + 60000, ok, cfg()), { sent: 0, failed: 0 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].priority, 4);
  assert.deepEqual(sent[0].tags, ["alarm_clock"]);
  const s2 = { seen: {} };
  const bad = async () => ({ ok: false, error: "HTTP 500" });
  assert.deepEqual(await marketWarnings(s2, t, bad, cfg()), { sent: 0, failed: 1 });
  assert.deepEqual(await marketWarnings(s2, t + 60000, ok, cfg()), { sent: 1, failed: 0 });
  const s3 = { seen: {} };                                           // baru jalan 14 menit sebelum: hanya 15, bukan 60
  const log = [];
  await marketWarnings(s3, U(2026, 11, 25, 21, 46), async (m) => { log.push(m.title); return { ok: true }; }, cfg());
  await marketWarnings(s3, U(2026, 11, 25, 21, 47), async (m) => { log.push(m.title); return { ok: true }; }, cfg());
  assert.equal(log.length, 1);
  assert.match(log[0], /15 MENIT/);
});
