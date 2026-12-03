# Panduan build, deploy dan rollback — Laravel Cloud

> Status: **belum pernah dideploy**. Staging dan produksi memerlukan izin eksplisit Owner.
> Dokumen ini menjelaskan cara melakukannya. Dokumen ini bukan bukti bahwa deploy sudah dilakukan.

## 1. Bentuk aplikasi

| Bagian | Lokasi | Catatan |
|---|---|---|
| Portal Laravel 13 (PHP 8.3) | root repo | Blade + CSS/JS polos di `public/`; tidak ada Vite/npm untuk portal |
| Source editor Novel Helper 3.1.0 | `studio-source/` | Proyek npm sendiri dengan `package-lock.json` sendiri; tidak digabung dengan Laravel |
| Build editor yang dilayani | `studio-dist/` (privat, **di luar** `public/`) | Diisi `php artisan studio:install`; setiap byte dilayani lewat `StudioController` |
| Uji browser portal | `tests/Browser/` | Proyek npm sendiri (Playwright) |

Database: MySQL/Postgres terkelola Laravel Cloud, satu database untuk website ini. Session dan cache memakai driver `database`.

## 2. Perintah build (Laravel Cloud → Environment → Build commands)

```bash
composer install --no-dev --optimize-autoloader --no-interaction
cd studio-source && npm ci && npm run build && cd ..
php artisan studio:install
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

`studio:install` akan menolak build bila salah satu kondisi ini terjadi:
- ada `.map`, dotfile atau file env;
- hash file berbeda dengan manifest precache service worker;
- `_headers` tidak memuat CSP;
- target berada di dalam `public/`.

Jika install ditolak, build gagal dan versi lama tetap dipakai.

## 3. Perintah deploy

```bash
php artisan migrate --force
```

Jalankan hanya di environment yang sudah diizinkan. Migrasi bersifat additive: membuat tabel baru dan tidak menghapus data.

**Jangan pernah** memakai `migrate:fresh`, `db:wipe`, `key:generate` (pada environment yang sudah berisi data) atau seeder demo di staging/produksi. `APP_KEY` dibuat **satu kali** per environment lalu tidak diubah lagi. Key ini dipakai untuk enkripsi secret MFA, session terenkripsi dan pseudonim hard delete.

## 4. Variabel environment

Templat: `deploy/env.staging.example` dan `deploy/env.production.example`. Secret hanya diisi di dashboard Cloud, tidak pernah di repo atau ZIP.

| Variabel | Default | Arti |
|---|---|---|
| `PAYMENTS_ENABLED` | `false` | Saklar uang nyata. Di produksi checkout tetap tertutup bila profil sintetis, `PAYMENTS_OWNER_APPROVAL_REF` kosong, durasi kosong atau versi kebijakan `UNSET` |
| `PAYMENT_PROFILE` | `NONE` | `DYNANCA_CANON` (data kontrak), `SYNTHETIC_TEST` (staging/tes; ditolak di produksi) atau `NONE` |
| `PREMIUM_DURATION_DAYS` | kosong | **D01 belum diputuskan.** Kosong berarti checkout tertutup |
| `PREMIUM_PLAN_VERSION`, `PAYMENT_POLICY_VERSION` | `UNSET` | Dibekukan ke dalam snapshot order |
| `PAYMENTS_OWNER_APPROVAL_REF` | kosong | Referensi persetujuan tertulis Owner (D01–D03, D06) |
| `TRUSTED_HOSTS` | kosong | Wajib diisi host final di staging/produksi, agar host lain ditolak |
| `SESSION_SECURE_COOKIE` | — | `true` di staging/produksi |
| `STUDIO_DIST_PATH` | `studio-dist` | Opsional. Nilai kosong juga berarti default |
| `STAFF_REAUTH_MINUTES` | `10` | Jendela reautentikasi untuk aksi sensitif |

## 5. Pemeriksaan setelah deploy (smoke test staging)

Contoh berikut memakai `curl` dengan host staging. Hasil yang diharapkan:

1. `GET /` → 200, ada header `Content-Security-Policy` dengan `form-action 'self'`.
2. `GET /studio/assets/<file>.js` tanpa cookie → **401** `text/plain` dengan `no-store`, bukan 200 halaman login.
3. Login sebagai akun Free, lalu `GET /studio/` → redirect ke `/account/upgrade?from=studio`. Permintaan aset → **403**.
4. Akun Premium sintetis → `/studio/` membuka editor. Aset dilayani dengan `private, no-cache`, `Vary: Cookie` dan CSP editor (`form-action 'none'`).
5. `GET /studio/assets%2F…`, `/studio//index.html` dan `/studio/x.js.map` → 404.
6. Host lain → ditolak (karena `TRUSTED_HOSTS`).
7. `php artisan about` menunjukkan `APP_ENV` benar, debug mati dan cache aktif.

Rekam commit SHA, isi `studio-dist/.studio-manifest.json` (versi + hash), URL dan output migrasi sebagai bukti S41.

## 6. Rollback

**Kode.** Redeploy commit sebelumnya dari dashboard Laravel Cloud. Build-nya menjalankan `studio:install` dari source versi tersebut. `studio:install` juga menyimpan `studio-dist.previous` pada server yang sama (dipakai bila filesystem dipertahankan).

**Migrasi.** Semua migrasi di versi ini membuat tabel baru. Rollback kode tidak memerlukan rollback skema. Jangan jalankan `migrate:rollback` di produksi tanpa backup terbaru dan persetujuan Owner, karena perintah itu menghapus tabel beserta isinya (order, settlement, grant, audit).

**Backup database.** Aktifkan backup otomatis database di Laravel Cloud sebelum paid launch. Latihan restore (S42) belum dilakukan.

**Service worker dan JS lama di browser pengguna.**
- SW editor hanya ber-scope `/studio/` dan tidak mengontrol portal.
- Setelah rollback, browser memeriksa `sw.js` (`updateViaCache: 'none'`). Versi lain dipasang bila byte-nya berbeda. Tab yang sedang terbuka tetap memakai chunk lamanya sampai di-reload.
- Cache versi lama dihapus SW saat aktivasi bila tidak ada tab editor yang terbuka, tetapi **IndexedDB (naskah, Notes, revisi) tidak pernah dihapus** oleh logout, suspend, expiry, deploy maupun rollback.
- Bila build yang di-rollback memiliki skema data lokal yang lebih lama, aturan kompatibilitas Novel Helper 3.1.0 berlaku: backup v1/v2 tetap dapat diimpor. Pengguna dianjurkan mengekspor backup sebelum perubahan versi besar.

## 7. CI

`.github/workflows/ci.yml` menjalankan:
- seluruh suite PHP **di MySQL 8.4**, termasuk race multi-proses dengan row lock InnoDB;
- typecheck, unit dan build editor.

Workflow ini **belum pernah dijalankan**: repo belum di-push ke GitHub, dan menjalankan MySQL lokal diblokir di lingkungan eksekusi ini.
