CRT SNIPER v40 (v40, 28 Des 2026) - TANPA VERCEL/RENDER/VPS WEB
Halaman (GitHub Pages) dan notifikasi membaca candle MT5 dari cabang `data` repo sinyal-xauusd.
PASANG: unggah semua file (timpa), lalu ganti isi .github/workflows/crt-notify.yml dengan isi crt-notify.yml.
Halaman: https://yugeng88.github.io/CRT-XAU-NAS/   (pasang sinyal v19.66 lebih dulu)

# Catatan serah-terima: aplikasi sinyal CRT Sniper (v39, 24 Des 2026; riwayat lengkap di bawah)

Tempel file ini di awal sesi baru agar Claude langsung paham.

v39: market_hours.mjs + marketWarnings() di crt_notify.mjs (peringatan pasar tutup, MARKET_* lewat EXTRA_ENV).

v38: halaman mengingat alamat ?mt5= di localStorage (crtMt5).

v37: MT5_URL bawaan kini https://sinyal-xauusd.onrender.com (Render menggantikan Vercel); halaman /crt/ memakai alamat server sendiri; notifikasi membuka /crt/ bila MT5_URL bukan Vercel.

## Tujuan
Aplikasi baru khusus sinyal CRT (indikator Pine "CRT Sniper Entry" v6), terpisah dari aplikasi sinyal XAUUSD. Halaman web + notifikasi ntfy ke iPhone, candle dari MT5 via sinyal-xauusd.vercel.app (hanya dibaca).

## Yang sudah dilakukan
- Diperiksa: crt_engine.js sudah setara Pine (urutan logika, SL dulu bila satu bar, batal bila sisi lawan tersentuh). 7 tes lama lulus.
- Ditemukan celah di Pine DAN mesin JS: setup tetap hidup setelah harga menembus ekstrem sweep tanpa reclaim. Akibatnya sinyal bisa keluar dengan entry sudah melewati SL.
  Jumlah sinyal seperti itu (data MT5, mode Pine): M5 497 dari 2835, M15 153 dari 1150, M30 59 dari 615, H1 24 dari 261.
- Perbaikan: mode "cancel" (bawaan baru), "extreme" (opsional), "pine" (persis lama). 4 tes baru, total 11 lulus.
- Dibuat backtest.mjs (mesin yang sama dengan app).

## Hasil backtest (spread 0,3; R per trade; selesai = kena SL atau TP3)
| TF | Pine persis (tahan TP3) | cancel (tahan TP3) | cancel win-rate TP1 | trade cancel |
|---|---|---|---|---|
| M5 | -0,305 | -0,049 | 49,5% | 1990 |
| M15 | -0,176 | -0,005 | 48,9% | 859 |
| M30 | -0,092 | +0,141 | 51,9% | 445 |
| H1 | -0,073 | +0,156 | 52,6% | 190 |
Kesimpulan jujur: Pine persis merugi di semua TF. Mode cancel jauh lebih baik, tetapi M5/M15 hanya impas dan M30/H1 positif tipis dengan sampel kecil (galat baku sekitar 0,1 R), jadi BELUM terbukti untung. Satu data, satu periode, tiga mode diuji.

## Patch untuk Pine (letakkan tepat sebelum baris `longSignal = ...`)
```pine
if pendingDirection == 1 and bar_index > pendingBar and low < pendingExtreme
    pendingDirection := 0
    pendingBar := na
    pendingExtreme := na
    pendingTarget := na
else if pendingDirection == -1 and bar_index > pendingBar and high > pendingExtreme
    pendingDirection := 0
    pendingBar := na
    pendingExtreme := na
    pendingTarget := na
```

## Status pemasangan (3 Des 2026)
- Repo GitHub publik CRT-XAU-NAS (akun yugeng88) sudah berisi file v2. Workflow CRT Notifier jalan, secret CRT_NTFY_TOPIC terpasang, notifikasi uji masuk di app ntfy, GitHub Pages sudah diaktifkan.
- Run manual pertama: 4 target gagal dimuat karena "Belum ada data MT5": EA SinyalMT5 di VPS belum mengirim data. Pengecekan EA ditunda oleh pengguna.
- v3: ditambah data cadangan Yahoo. Run #2 di GitHub: Yahoo menjawab HTTP 404 untuk semua TF (Yahoo terjangkau dari GitHub, tetapi permintaan salah).
- v4: penyebab 404 diduga '=' pada simbol ter-encode jadi %3D; sudah diperbaiki (aplikasi lama mengirim '=' apa adanya) dan ditambah cadangan GC=F. Run #3 (17.40 WIB): Yahoo bekerja, tetapi lewat GC=F (futures) untuk semua TF (M5 13398, M15 4481, M30 2243, H1 1124 candle; 0 notifikasi baru karena tidak ada sinyal segar). XAUUSD=X gagal dengan alasan yang belum diketahui.
- v5: log mencatat alasan XAUUSD=X dilewati. Catatan: harga GC=F bisa beda puluhan dolar dari spot broker (basis futures); jarak risiko dan R tetap konsisten dalam satu seri, tetapi angka entry/SL/TP tidak bisa langsung dipakai di MT5.
- Aturan pengiriman: tiap perubahan dikirim sebagai zip lengkap dengan nomor versi naik (v3, v4, ...). Pengguna memakai iPhone; unggah file ke GitHub lewat Add file > Upload files setelah zip dibuka di app Files.

- v6: Twelve Data (XAU/USD spot) jadi cadangan pertama sebelum Yahoo; butuh secret TWELVE_KEY; penghitung jatah harian di state.json (TD_BUDGET bawaan 700 dari 800 gratis); cache H1 per run; kunci disamarkan di error. 20 tes lulus, belum diuji dengan kunci asli. Saran TARGETS=XAUUSD:30,XAUUSD:60 agar muat di jatah. Belum dipastikan apakah akun gratis boleh XAU/USD; bila ditolak, log akan menunjukkan pesan Twelve Data.
- v7: workflow punya pemicu push (file .js/.mjs/package.json/workflow). Log v5 di repo: XAUUSD=X HTTP 404 untuk semua TF (Yahoo tidak menyediakan), GC=F bekerja (M5 13406, M15 4482, M30 2243, H1 1124 candle), 0 target gagal.
- v8: log pengguna membuktikan Twelve Data XAU/USD jalan di akun gratis (H1 499 candle, 2 notifikasi terkirim). TARGETS pengguna terketik huruf kecil (xauusd) sehingga M30 gagal: sekarang di-uppercase. Cadangan dibatasi sekali per candle baru + H1 disimpan di state (tdc) agar 4 TF muat (~456 permintaan/hari). 22 tes lulus.
- v9: index.html memakai Twelve Data sebagai cadangan (kunci di localStorage perangkat, throttle per candle) bila MT5 gagal. Ide tertunda: jangan kirim notifikasi untuk sinyal lama yang sudah selesai (SL/TP3) sebelum sempat dikirim; pada run pertama Twelve aktif, SHORT H1 + SL HIT lama terkirim berbarengan.
- v10: kartu status index.html: BUY/SELL, deskripsi arah, hasil SL/TP3.
- v11: VERSION di crt_engine.js + PAGE_VERSION di index.html (harus sama dan sama dengan nomor zip; naikkan keduanya setiap rilis). Halaman menampilkan versi dan cek server; log notifier mencetak versi.
- v12: index.html memakai import namespace agar tidak blank bila crt_engine.js lama (kasus nyata: pengguna upload index v11 tanpa engine v11 -> halaman macet di Memuat...). Wajib naikkan VERSION dan PAGE_VERSION bersama.
- v13: index.html memakai dynamic import berversi ./crt_engine.js?v=PAGE_VERSION (cache Safari menahan mesin lama walau repo sudah baru). Wajib naikkan PAGE_VERSION dan VERSION bersama.

## Update 6 Des 2026 (v21)
- Pengguna melapor aplikasi tidak mengeluarkan sinyal/notifikasi. Halaman web (v20) menampilkan sinyal BTCUSD 20:30-21:00 WIB (Sabtu) dengan TP1 tercapai, tetapi ntfy terakhir menerima BTCUSD M5 LONG @44,082.40 (= sinyal 18:15 WIB).
- Log run Actions (mulai 17:36 WIB, 49m33s, sukses): notifier bekerja (sinyal 18:15 terkirim), tetapi run itu run terakhir; tidak ada run lanjutan setelah 18:26. Sinyal M5 16:05 dan M15 15:30 tidak terkirim karena run baru mulai 17:36. Akar masalah: rantai run bergantung pada cron GitHub.
- Emas dan NAS100 tutup di akhir pekan (data MT5 H1 berhenti 05:00 WIB Sabtu); BTCUSD buka 24/7. Selama trade aktif di satu TF, mesin tidak memberi sinyal baru di TF itu (aturan Pine).
- v21: run menyambung dirinya sendiri lewat workflow_dispatch (hanya workflow berubah, plus nomor versi; file ini kini bernama crt-notify.yml, dulu crt-notify.yml.txt). Belum diuji di GitHub.
- Topic ntfy terlihat di screenshot dan mirip contoh di percakapan: disarankan diganti dengan yang acak (ubah secret CRT_NTFY_TOPIC dan subscribe ulang).

## Update 6 Des 2026 malam (v21 rev2)
- Pertanyaan pengguna: kenapa sinyal BTCUSD M15/M30/H1 tidak keluar. Temuan dari log Actions: data BTC dari MT5 normal (BTCUSD.c, 999 candle, candle terakhir tutup tepat waktu); TIDAK ada bug khusus BTC di mesin. Sinyal terakhir: M15 BUY 5 Des 20:45, M30 BUY 5 Des 21:00, H1 SELL 4 Des 01:00; setelah itu mesin tidak menemukan sinyal baru di TF itu. M5 BUY 22:20 (6 Des) tidak terkirim karena umurnya 34-36 mnt (batas 20) saat loop belum hidup.
- Frekuensi sinyal (data emas MT5, mode cancel, 515 hari): M5 3,87/hari, M15 1,67, M30 0,87, H1 0,37; jeda antar sinyal median 3 / 7,5 / 15 / 37 jam (p90 10,5 / 36 / 69 / 134 jam); trade terbuka median 1 / 2,5 / 4,5 / 8 jam (p90 6,4 / 18,8 / 41 / 66 jam). Jadi sepi berhari-hari di H1 itu wajar. Angka ini dari emas, bukan BTC.
- Notifikasi hilang total karena rantai run putus: Actions hanya berjalan sekitar 50 menit per hari (run #26 07:46, #27 15:17, keduanya Scheduled). Langkah "Sambung run berikutnya" DILEWATI selama variabel repo LOOP_MIN tidak ada (run #28, #29). Setelah pengguna membuat LOOP_MIN=50, run #30 menyambung ke #31 (dibuat github-actions[bot]); log memuat "--- periksa 22:55:40". Dugaan penyebab skip: GitHub membandingkan variabel yang tidak ada dengan '0' sebagai angka; belum dibuktikan, tetapi perilakunya terbukti dari log.
- Insiden: workflow ditempel (copy-paste) dari chat; baris LOOP_MIN terpotong -> run #32 gagal "Invalid workflow file ... Line 58, Col 21: expression is not closed". Solusi: unggah file lewat https://github.com/yugeng88/CRT-XAU-NAS/upload/main/.github/workflows (bukan tempel). Dua tes baru mencegah kasus ini.
- Rev2 isi: crt-notify.yml (+LOOP_LAG_S, LOOP_RETRY_S) dan test_crt.mjs (37 tes). Status pemasangan rev2 BELUM dikonfirmasi pengguna; versi tanpa dua baris itu terbukti jalan.
- Jeda notifikasi: bawaan 40 dtk setelah candle tutup (data EA perlu terbit). LOOP_LAG_S=15 dan LOOP_RETRY_S=15 opsional, hemat sekitar 25 dtk, belum diuji; kode punya mekanisme belajar jeda otomatis bila data terbit lebih lambat.
- Akhir pekan: MT5 emas dan NAS100 belum mengirim data ("Belum ada data MT5"); emas memakai cadangan Twelve Data (candle emas tercatat sampai 22:55 pada Sabtu/Minggu: dicurigai, jangan dipercaya); NAS100 4 gagal muat. Cek ulang Senin; bila masih "Belum ada data MT5" saat pasar buka, periksa EA SinyalMT5 di VPS.
- Repo CRT-XAU-NAS bersifat publik (menit Actions gratis). Halaman web: yugeng88.github.io. Pengguna hanya memakai iPhone: kirim perubahan sebagai zip/file siap unggah, jangan meminta menempel kode panjang.

## Update 13 Des 2026 (v24)
- Keluhan: M15 BTCUSD tanpa sinyal di aplikasi, sedangkan Vela (TradingView, BTC-USD Coinbase, indikator Pine yang sama) memberi SELL (candle tutup ~23:45 WIB 12 Des). Pengguna: tampilan halaman TIDAK boleh ramai/berubah, data tetap dari broker MT5, hanya mesin sinyal yang disamakan dengan Vela.
- v23 (tombol aturan + tombol data Coinbase) DITOLAK pengguna karena terlalu ramai; v24 membuangnya sepenuhnya.
- v24: aturan bawaan "tv" (Pine apa adanya kecuali sinyal dengan SL terlewati), tampilan halaman seperti semula, data MT5. ?mode=cancel / CRT_MODE=cancel untuk aturan ketat.
- Penyebab belum terbukti (tidak ada data BTC MT5): aturan "cancel" buatan v2, atau selisih data CFD vs Coinbase.
- EA BE_Otomatis milik pengguna (geser SL ke BE, profil CRT 1/2/3R) tidak diubah dan tidak ada di zip ini; folder EA dari zip v22 sesi lain juga tidak ada.

## Update 13 Des 2026 (v25)
- Pengguna (setelah v23 ditolak karena ramai, dan v24 memakai aturan "tv"): minta mesin sniper entry SAMA dengan indikator di Vela, harga tetap broker MT5, langsung dibuat. Tampilan halaman tidak boleh berubah.
- v25: aturan bawaan "pine" (persis indikator). Sinyal dengan SL terlewati tetap keluar tetapi bertanda bad: notifikasi diberi peringatan, kartu halaman diberi satu kalimat peringatan. "tv" dan "cancel" tetap tersedia lewat ?mode= atau CRT_MODE.
- Belum diuji pada data BTC pengguna; cara cek: cocokkan 3 sinyal terakhir Vela dengan halaman.
- EA BE_Otomatis tidak diubah; folder EA zip v22 sesi lain tidak ada di zip ini.

## Update 14 Des 2026 (v26)
- Pengguna minta: ketuk notifikasi CRT langsung masuk ke aplikasinya seperti notifikasi aplikasi sinyal XAUUSD (yang memakai tautan klik ntfy). v26: tiap notifikasi membawa `click` = halaman GitHub Pages repo + ?s=<pair>&tf=<menit>; halaman membaca s dan tf. Mesin sinyal v25 tidak diubah. Tampilan tidak berubah.
- Tautan diturunkan otomatis dari GITHUB_REPOSITORY (workflow tidak perlu diubah); PAGE_URL opsional.

## Update 14 Des 2026 (v27)
- Pengguna minta: penanda sesi pasar dan apakah ramai/sepi (mis. XAUUSD jam NY), untuk XAUUSD, NAS100, BTCUSD; format WIB dan UTC dipisah. Syarat lama tetap: tampilan tidak boleh ramai.
- v27: crt_engine.js + sessionAt/hourProfile/busyLabel/sessionLines (sesi dari jam buka London 08-16 dan NY 08-17 waktu lokal, otomatis DST; ramai/sepi dari rasio rentang candle H1 per jam UTC terhadap rata-rata semua jam, data broker pair itu). index.html: dua baris teks (WIB, UTC) di bawah legenda grafik. crt_notify.mjs: dua baris yang sama di notifikasi SINYAL (buildMessage menerima h1 sebagai argumen ke-5). Mesin sinyal, workflow, tampilan lain TIDAK berubah. Hanya informasi, bukan filter (uji sesi di emas tidak konsisten).

## Update 14 Des 2026 (v28)
- Pengguna menegur: perubahan warna v27 dikirim tanpa naik versi. ATURAN: tiap perubahan file naikkan versi (engine VERSION, index PAGE_VERSION, BACA_DULU, HANDOFF, nama zip) dan kirim zip lengkap.
- v28: sessionLines menambah keramaian sesi berikutnya (rata-rata rasio jam di sesi itu; field nextLabel/nextRatio). index.html: warna nama sesi + RAMAI/SEPI (fungsi warna). Mesin sinyal, workflow tidak berubah.

## Update 14 Des 2026 (v29)
- Pengguna minta tampilan tidak membosankan; disetujui paket: kartu status beraksen warna, chip sesi, grafik dengan panah sinyal dan area range H1, tombol pil, riwayat berikon. Tanpa tombol/baris baru. ATURAN tetap: tiap perubahan file naikkan versi.
- v29: index.html (CSS pil, .ag/.ar, .chp, renderSes, chart(k,rng,trade,sigs), ikon riwayat); crt_engine.js hanya nomor versi + field wibShort/utcShort di sessionLines. Mesin sinyal, notifier, workflow tidak berubah.

## Update 14 Des 2026 (v30)
- Pengguna kirim logo "GEGER Trading Signal" (PNG 1254x1254 dan 180x180, persegi penuh tanpa transparansi, sudut hitam). v30: apple-touch-icon.png (180), favicon-32.png, icon-512.png dari file besar (LANCZOS) + tiga tag di <head> index.html. Nama ikon di layar utama masih "CRT Sniper" (belum diminta ganti). Tidak ada perubahan logika.

## Update 15 Des 2026 (v31)
- Pengguna kirim v30 + tiga gambar mockup (Signal Pro / NASDAQ 100 / Trading Signal Pro) dan minta tampilan diubah seperti itu, konsep final, semua fungsi/strategi/perhitungan/MT5/VPS/notifikasi dipertahankan; pemilihan desain diserahkan ke Claude. Dipilih gaya gambar ketiga ("Trading Signal": kartu kaca navy-ungu, nav bawah) karena datanya paling cocok dengan yang ada di aplikasi.
- v31: index.html ditulis ulang (4 layar: Beranda, Sinyal, Riwayat, Menu). crt_engine.js: VERSION + fungsi info BARU di akhir file (emaSeries, rsiLast, atrLast, change24h, calcInfo, tradeStats); runCrt dan semua loader TIDAK disentuh (tes sidik jari vs v30, 45.117 event). crt_notify.mjs dan crt-notify.yml isi tidak berubah.
- ATURAN pengguna tetap: tiap perubahan naikkan versi; kirim zip lengkap; jangan minta tempel kode.
- Unsur mockup yang SENGAJA tidak dibuat (tidak ada data nyata): News/kalender ekonomi, Keyakinan %, win rate 70% dst. (angka mockup), total profit USD, lot/risiko, lonceng. Pengguna melarang data karangan.
- Ketuk notifikasi (?s=&tf=) kini membuka layar Sinyal. Aturan bawaan mesin tetap "pine".
- Pengujian tampilan: Chromium (Playwright) dengan API MT5 palsu dibangun dari data seed emas digeser ke waktu sekarang (hanya untuk uji; NAS100/BTCUSD dibuat dengan skala harga, hanya untuk cek tampilan). Belum diuji dengan MT5/EA asli milik pengguna dan belum dilihat langsung di iPhone Safari.

## Update 16 Des 2026 (v32)
- Pengguna minta: tema CRT mengikuti sistem (gelap/terang) seperti aplikasi sinyal, dan pita atas (jam/baterai) diperbaiki di kedua aplikasi. v32: palet berbasis token + blok prefers-color-scheme:light; lapisan latar tetap (body::before) + pita status memudar (body::after, hanya terlihat di mode terang); meta status-bar black-translucent; backdrop-filter kartu dibuang. Mesin sinyal, notifier, workflow tidak berubah. Aplikasi sinyal ikut dinaikkan ke v19.49 dengan tampilan gaya CRT.

## Update 16 Des 2026 (v33)
- Koreksi pengguna: kedua aplikasi bertema seperti aplikasi sinyal (Emas Klasik/krem-emas, otomatis), nav bawah gaya CRT, tampilan seperti sinyal, cara kerja halaman seperti CRT (bukan mesin). v33: palet CRT diganti token tema sinyal; nav opak tanpa blur. Sinyal ikut ke v19.51 (tema asli dikembalikan, nav gaya CRT).

## Update 17 Des 2026 (v35)
- Win rate di kartu Statistik = trade selesai yang minimal menyentuh TP2 (tradeStats: tp2, winRate; winRateTP3 menyimpan hitungan lama). PF dan max DD tidak berubah.

## Update 16 Des 2026 (v34)
- Ikon diganti dengan ikon GEGER baru yang diunggah pengguna (emas-hitam, mahkota); sinyal ikut ke v19.54 (ikon yang sama, kalender news 1 bulan high+medium, kartu Statistik gaya CRT).

## Langkah berikutnya (urut)
0. (v21 rev2) Unggah crt-notify.yml lewat link upload di atas; cek Actions: run berjudul "CRT Notifier", ada run "in progress" terus-menerus, dan sinyal baru masuk ke ntfy sekitar 1 menit setelah candle tutup. Senin: cek data MT5 emas/NAS100.
1. (lama) Unggah crt_engine.js dan test_crt.mjs v4 ke repo (timpa), lalu Run workflow dan baca log: apakah Yahoo sekarang memberi data.
2. Hidupkan dan cek EA di VPS (MT5 terbuka, Algo Trading hijau, Allow WebRequest ke sinyal-xauusd.vercel.app).
3. Matikan notifikasi ICT lama bila masih ada.
4. Forward-test di demo minimal 4 minggu, fokus M30 dan H1; catat hasil.
5. Opsional: tambah panel statistik (win-rate, R) di index.html; tambah filter (sesi, tren H1) dan ukur dengan backtest.mjs sebelum dipakai.
6. Jangan taruh topic ntfy di repo publik; ganti bila sempat terbagikan.


## v14 (3 Des 2026): notifikasi sinyal 19:15 WIB tidak masuk ke ntfy
- Gejala: halaman web (Twelve Data, M15) menampilkan SELL 19:15 WIB entry 3,724.95, tetapi ntfy hanya punya notifikasi sampai 18:56 (M5 SL HIT). Notifier terbukti sehat sebelumnya (H1 + SL HIT pukul 18:12, M5 SL pukul 18:56).
- Diagnosis: logika benar. Simulasi (data MT5 seed digeser, Twelve + ntfy palsu, jam virtual) : sinyal terkirim bila run jalan tepat waktu, bila data Twelve telat (run ke-2), dan bila run telat 25 menit (M15). Terlewat bila run lebih telat dari jendela segar (M5 20 mnt, M15 60 mnt). Akar masalah = jadwal cron GitHub (`*/5` tidak dijamin; ditunda/dijatuhkan, terutama di :00/:15/:30/:45). BELUM terbukti dari log Actions pengguna (belum dilihat): minta daftar waktu run di tab Actions sekitar 19:10-19:30 WIB.
- Perbaikan: mode loop (`LOOP_MIN`, bawaan 50 untuk run terjadwal; 0 untuk push/manual), cron `4-59/10`, `cancel-in-progress` hanya untuk non-jadwal, jeda awal adaptif (`LOOP_LAG_S` 40, `LOOP_RETRY_S` 40, maks 6 percobaan per candle), log diagnosis `describeLast`. Simulasi loop: sinyal terkirim sekitar 20-40 dtk setelah candle tutup; Twelve sekitar 590-670 permintaan/hari untuk 4 TF (batas 700).
- Belum diuji di GitHub sungguhan (perilaku antrean concurrency, durasi run 50 menit, run "Cancelled" abu-abu). Cek log run terjadwal pertama: harus ada "mode loop 50 menit" dan "--- periksa" tiap candle.
- Risiko diketahui: bila jatah Twelve (TD_BUDGET 700) habis, jatuh ke Yahoo GC=F (harga beda puluhan dolar). Idealnya hidupkan EA MT5 agar Twelve tidak terpakai.

## v16 (5 Des 2026): pair NAS100
- index.html: pilihan pair (XAUUSD/NAS100), nama simbol MT5 lewat ?nas=. crt_engine.js: YAHOO_SYM NAS100 = [NQ=F] saja; TD_SYM tanpa NAS100; opts.mt5Map; TD_SYMBOL hanya untuk XAUUSD. crt_notify.mjs: TARGETS bawaan 8 target, env MT5_MAP. Workflow: tambah baris MT5_MAP. 30 tes.
- Belum diverifikasi: apakah sinyal-xauusd.vercel.app/EA mengirim candle NAS100 dan apa nama simbol broker. Belum ada backtest NAS100 (butuh data M5 NAS100 dari MT5).

## v17 (5 Des 2026)
- Temuan dari layar pengguna: sinyal-xauusd.vercel.app membalas "Instrumen atau timeframe tidak dikenal" untuk NAS100 -> aplikasi Vercel (kode tidak ada di zip) perlu diubah agar menerima NAS100, dan EA harus mengirim candlenya. Bug index.html: kartu/chart pair sebelumnya tetap tampil saat muat gagal; sudah diperbaiki.

## v18 (5 Des 2026)
- SinyalMT5.mq5 (dari pengguna) mengirim dua instrumen dengan kunci "XAUUSD" dan "NASDAQ" ke POST /api/mt5; broker symbol diatur di input EA (SimbolXAU, SimbolNAS). Maka permintaan baca harus symbol=NASDAQ: MT5_KEY di crt_engine.js memetakan NAS100 -> NASDAQ. Belum diverifikasi: /api/candles?symbol=NASDAQ di Vercel (kode Vercel tidak ada di zip). Catatan v16 tentang MT5_MAP/?nas= untuk nama broker keliru.

## v19 (5 Des 2026)
- Laporan pengguna (screenshot ntfy): XAUUSD M30 SHORT SNIPER @3758.68 dan SL HIT 3769.96 masuk bersamaan pukul 02.50; pola sama sehari sebelumnya (entry 3634.21 / SL 3650.24). Diagnosis: sinyal terdeteksi terlambat (>=1 candle). collect() sekarang membuang sinyal yang sudah selesai saat pertama terlihat dan menandai sinyal telat. Penyebab keterlambatan BELUM diketahui: minta log Actions sekitar jam candle sinyal (baris "Mulai", "--- periksa", "sinyal terakhir"). Ide: tambah catatan pada log bila sumber data M30 selalu cadangan.

## v20 (5 Des 2026): pair BTCUSD
- Permintaan pengguna: tambah BTCUSD ke aplikasi sinyal, EA SinyalMT5, dan CRT. crt_engine.js: YAHOO_SYM.BTCUSD = ["BTC-USD"]; TD_SYM tanpa BTCUSD (hemat jatah Twelve); MT5_KEY tanpa pemetaan (EA v1.10 mengirim kunci "BTCUSD"). index.html: tombol ketiga. crt_notify.mjs: TARGETS bawaan 12. 34 tes.
- Belum diverifikasi: nama simbol broker untuk Bitcoin (input SimbolBTC di EA), spread/lot BTC di broker pengguna, perilaku mesin CRT pada data BTC (tidak ada backtest; data seed hanya XAUUSD).

## Update 23 Des 2026 (v36)
Vercel dijeda. Halaman CRT disajikan server sinyal di VPS (/crt/, sinyal v19.62); notifier membaca Secret MT5_URL. Belum diuji di VPS.
