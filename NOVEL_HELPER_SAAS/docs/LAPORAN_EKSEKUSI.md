# Laporan eksekusi — Novel Helper 3.1.0 → SaaS Laravel Cloud

Laporan kandidat Premium satu klik (5 Desember 2026) tersedia di `LAPORAN.md` pada akar paket ZIP. Hasil terkini per gerbang tersimpan di `docs/PREMIUM_SATU_KLIK_34.csv`. Bagian berikut merupakan catatan eksekusi historis.

Tanggal: 2026-12-03 (UTC) · Branch `saas/laravel-cloud` · Commit kode yang diuji: `0e09509`
Kontrak: `dynanca_saas_v1_1.md` (SHA-256 `77377535…805930`)

## Status akhir

| Gerbang | Status | Alasan |
|---|---|---|
| CODE_READY | **YA** | Seluruh fitur kontrak diimplementasikan dan diuji lokal |
| ARTIFACT_READY | **YA** | ZIP berisi source, build, migrasi, tes, laporan, SHA-256 dan panduan; tanpa secret |
| STAGING_VERIFIED | **NOT_RUN** | Deploy staging memerlukan izin eksplisit, dan izin itu belum diberikan |
| PAID_LAUNCH_READY | **HOLD** | D01–D06 belum diputuskan, staging belum ada, CI MySQL belum dijalankan |

## Yang dibangun

1. **Portal Laravel 13** (Blade, tanpa Vite). Halaman:
   - daftar, login email+password, lupa/reset password, verifikasi email, logout;
   - `/account` (tetap terbuka walau email belum terverifikasi), pricing, bantuan, terms/privasi/kebijakan pembayaran (berstatus DRAF);
   - dwibahasa ID/EN.
2. **Peran dan status**: user/admin/owner; active/suspended; MFA TOTP wajib untuk staf; reautentikasi untuk aksi sensitif; `owner:bootstrap` sekali pakai; password sementara sekali tampil dan wajib diganti.
3. **/admin** dengan menu Ringkasan, Users, Antrean Pembayaran, Riwayat Premium dan Audit (append-only). Izin mengikuti matriks kontrak; Owner terakhir dan diri sendiri dilindungi.
4. **Suspend**: satu transaksi terkunci (revoke semua grant → Free → sesi berakhir → stamp diputar → audit). **Unsuspend** tetap Free. **Hard delete**: email diketik, alasan, password+TOTP; data dipseudonimkan untuk retensi.
5. **Pembayaran manual**:
   - order dengan snapshot dibuat sebelum transfer;
   - "Saya sudah bayar" hanya menjadikan order pending;
   - approval butuh settlement nyata dengan nominal/mata uang/tanggal yang cocok, atomik dan idempoten;
   - satu transfer tidak bisa membayar dua order; perpanjangan dari max(now, akhir).

   Profil DYNANCA_CANON disalin persis tetapi **tidak aktif**. `PAYMENTS_ENABLED=false` adalah default, dan durasi **tidak** ditebak.
6. **Gerbang /studio/**:
   - setiap byte (HTML, JS, worker, SW, manifest, ikon) dilayani controller dari direktori privat dengan allowlist dan hash;
   - 401/403 `text/plain no-store` untuk aset yang ditolak, redirect hanya untuk navigasi dokumen;
   - hanya path kanonis yang dilayani; HEAD/Range/304/query/host lain diuji; CSP editor terpisah dari CSP portal.
7. **Adapter SW minimal** (scope tetap `/studio/`):
   - precache mengirim cookie (same-origin);
   - respons no-store ditolak;
   - navigasi online selalu lewat gerbang server; offline jatuh ke salinan lokal.
8. **Anti-inspect tiga lapis**: gerbang server, hardening build (installer menolak `.map`/dotfile/hash tidak cocok) dan guard ringan default aktif yang fail-open. Shortcut, clipboard dan editor tidak terganggu (diuji guard on vs off).
9. **Privasi**: naskah, Notes dan revisi tetap di IndexedDB. Tidak ada endpoint naskah. Logout, suspend dan expiry tidak menghapus data lokal.

Perubahan pada source Novel Helper: **8 file** (adapter SW, copy privasi, default guard, meta, tes). Detail ada di `docs/DIFF_STUDIO_VS_BASELINE_3.1.0.patch`. Lockfile identik dengan 3.1.0, dan mesin editor, vault, backup serta Notes tidak diubah.

## Bug yang ditemukan dan diperbaiki selama eksekusi

| Temuan | Akibat bila lolos | Perbaikan | Bukti |
|---|---|---|---|
| SW membangun ulang request navigasi dengan objek init, sehingga 302 gerbang ke /login diikuti dan dibaca sebagai 200 "diizinkan" | **Akun suspended/Free dengan cache hangat tetap membuka editor saat online** | SW meneruskan request asli (redirect manual); 401/403 menjadi redirect portal; redirect yang diikuti tidak pernah dianggap izin | E2E journey langkah suspend; `saas-gate.test.ts` (2 tes baru) |
| Request yang diteruskan SW datang tanpa `Sec-Fetch-Mode: navigate`, sehingga pengguna melihat halaman "Authentication required" mentah | UX buruk (tanpa kebocoran) | SW mengubah 401/403 menjadi redirect; gerbang juga mengenali `Sec-Fetch-Dest: document` | StudioGateTest S19 |
| `STUDIO_DIST_PATH=` kosong (seperti di `.env.example`) menghasilkan target kosong pada `studio:install` | Install gagal / path salah | Nilai kosong berarti default; target kosong ditolak | build + install log |
| Alias `assets%2F…` dilayani ke Premium | Celah alias | Pemeriksaan path kanonis → 404 | StudioGateTest S22 |

## Hasil pengujian (commit `0e09509`)

| Suite | Hasil | Log |
|---|---|---|
| PHPUnit (SQLite memory + SQLite file untuk race 6 proses paralel) | **60/60 lulus**, 798 assertion | `evidence/portal/phpunit-testdox.log` |
| Browser journey portal + studio (Chromium, server PHP nyata) | **8/8 lulus** | `evidence/portal/e2e-journey.log` |
| Studio typecheck / build | lulus / lulus (tanpa .map) | `evidence/studio/saas-*-final.log` |
| Studio unit (vitest) | **288 lulus, 1 skip** (baseline 277+1; +11 tes SW) | `evidence/studio/saas-unit-final.log` |
| Studio E2E asli (Playwright) | 44 lulus, 13 gagal. **13 kegagalan yang sama juga terjadi pada source 3.1.0 yang tidak diubah** di mesin ini; tidak ada regresi | `evidence/studio/e2e-failure-comparison.txt` |
| Integritas input / baseline | ZIP sumber dan kontrak cocok; 226 file source cocok | `evidence/integrity.log` |

Matriks 46 skenario: `docs/MATRIKS_UJI_HASIL.csv`, berisi **42 PASS, 1 BLOCKED (S34), 3 NOT_RUN (S40, S41, S42)**. Beberapa PASS mencatat sub-bagian yang belum dijalankan (misalnya screen reader pada S38, edge CDN pada S22). Status temuan: `docs/STATUS_TEMUAN_NHSA.csv`.

## Batasan lingkungan (dilaporkan apa adanya)

- **MySQL lokal diblokir.** Menjalankan binary MySQL 8.4 yang diunduh ditolak oleh pemeriksaan izin di lingkungan ini, dan saya tidak mencoba mengakalinya. Karena itu suite PHP dan race berjalan di SQLite: penulisan diserialkan, dan setiap retry adalah transaksi baru. Row lock InnoDB **belum** terbukti. `.github/workflows/ci.yml` (MySQL 8.4 + `RACE_DB_CONNECTION=mysql`) sudah disiapkan tetapi **belum dijalankan**.
- **13 tes E2E studio** (file handle nyata / tab crash / OPFS) gagal di Windows ini dengan "Target page, context or browser has been closed". Kegagalan yang sama terjadi pada baseline, sehingga S34 dicatat BLOCKED. Jalankan ulang di CI Linux.
- PHP 8.3 tidak mendukung `BEGIN IMMEDIATE` SQLite di Laravel (butuh 8.4). Hal ini tidak relevan untuk produksi, yang memakai MySQL/Postgres.
- Paket pengarahan ZIP sudah tidak ada di Downloads saat verifikasi ulang; salinan ekstraknya diverifikasi 13/13 terhadap `SHA256SUMS.txt` miliknya sendiri.

## Keputusan bisnis yang masih diperlukan (tidak saya tebak)

| ID | Keputusan | Kondisi di kode sekarang |
|---|---|---|
| D01 | Durasi Premium | `PREMIUM_DURATION_DAYS` kosong → checkout tertutup. Angka 30 hanya ada di fixture tes/staging dan diberi label |
| D02 | Rekening DYNANCA_CANON dipakai untuk Novel Helper? | Disalin persis, tidak aktif (`PAYMENT_PROFILE=NONE`) |
| D03 | Harga final, biaya transfer/pajak, refund, identitas usaha, SLA review | Terms/kebijakan berstatus DRAF dengan "BELUM DITETAPKAN"; harga mengikuti nominal profil kontrak |
| D04 | Model offline A (salinan lokal tetap jalan) vs B (online-only) | Perilaku sekarang secara de facto adalah Model A: server menolak pengiriman/pembaruan, salinan offline tetap jalan. Terms tidak mengklaim revoke mutlak. Core offline tidak diubah |
| D05 | Origin/URL final dan nasib versi statis Cloudflare lama | Dirancang untuk satu origin `/studio/`; SOP backup/impor antar-origin ada di panduan operator |
| D06 | Pengirim email nyata, kontak operasional, prosedur pemulihan MFA | Mailer log/sandbox; reset MFA belum tersedia di panel |

## Langkah berikutnya yang perlu izin Anda

1. Push ke GitHub agar CI berjalan di MySQL 8.4 dan menjalankan ulang 13 tes E2E studio di Linux.
2. Izin deploy **staging** Laravel Cloud (profil SYNTHETIC_TEST, mailer sandbox) untuk S40–S42.
3. Keputusan D01–D06. Setelah itu baru pertimbangkan membuka pembayaran nyata (lihat `PANDUAN_OPERATOR.md` §7).
