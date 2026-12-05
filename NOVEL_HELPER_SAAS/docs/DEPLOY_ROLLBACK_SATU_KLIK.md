# Deploy dan rollback Premium satu klik

Kandidat 5 Desember 2026. Root aplikasi Cloud adalah `NOVEL_HELPER_SAAS/`. Panduan ini berlaku untuk deployment yang kelak diotorisasi pemilik. Bukti dalam paket dihasilkan di lingkungan lokal terisolasi.

## Menyiapkan rilis

1. Dari akar ZIP, periksa `sha256sum -c SHA256SUMS.txt`. Cocokkan commit asal `409c4ca74a9049b8885c121d2bfa7620dbc0d558` dengan riwayat repo yang akan menerima patch. Jika ada perubahan baru, rekonsiliasi dahulu di branch kandidat.
2. Catat SHA deployment yang sedang melayani staging. Simpan backup MySQL yang dapat dipulihkan dan bandingkan jumlah order, settlement, grant serta audit. Pertahankan APP_KEY, akun, sesi dan konfigurasi pembayaran environment yang telah berjalan.
3. Gunakan build yang sudah dipakai aplikasi. Bila menginstal dari source lengkap, jalankan di root Laravel.

```sh
composer install --no-dev --optimize-autoloader --no-interaction
(cd studio-source && npm ci && npm run build)
php artisan studio:install
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

4. Pada tahap deploy jalankan `php artisan migrate --force`. Satu migrasi additive menambah kolom nullable `orders.approval_mode`. Histori lama memakai relasi settlement yang sudah ada. Hindari penggantian APP_KEY, pembuatan Owner, pengisian seed dan reset database pada environment aktif.
5. Jalankan QA34 menggunakan akun dan order sintetis yang terisolasi. Catat deployment ID dan SHA yang melayani URL. Pada desktop dan ponsel, simpan screenshot sebelum/sesudah, satu POST dengan CSRF, waktu akhir, satu grant, satu audit serta tier pelanggan pada sesi yang sama. Pastikan order riil dan Owner lama tetap utuh.

## Rollback

Jika deployment gagal sebelum fitur dipakai, redeploy versi sebelumnya dan biarkan kolom nullable terpasang. Setelah ada persetujuan baru, rollback kode juga harus mempertahankan kolom, nilai keputusan, audit dan seluruh grant. Migrasi menolak menghapus kolom bila sudah berisi keputusan. Pertahankan aktivasi yang sudah tercatat.

Build baseline dapat membaca kedua jenis order di schema yang sama. Template baseline memakai kalimat verifikasi bank untuk semua order approved. Jika rollback kode diperlukan setelah ada keputusan manual, sertakan perubahan kompatibilitas tampilan dari `BUKTI/rollback-tampilan.patch` pada baseline sebelum membuka halaman pelanggan kembali. Patch itu hanya menetralkan satu pesan dan tidak membutuhkan migrasi. Cadangan database dipakai untuk pemulihan insiden nyata dengan rekonsiliasi transaksi setelah waktu backup. Rincian latihan pemulihan lokal ada di `BUKTI/history-rollback.log`.

## Menjalankan ulang pengujian lokal

Gunakan PHP yang sesuai composer.lock, Node sesuai studio-source/package.json, serta database uji yang boleh dikosongkan. Pengujian konkurensi menginisialisasi ulang database uji. Dari root Laravel:

```sh
composer install --no-interaction
(cd studio-source && npm ci && npm run typecheck && npm test && npm run build)
php artisan studio:install
php vendor/bin/phpunit
(cd tests/Browser && npm ci && npx playwright install chromium && npx playwright test)
(cd studio-source && npx playwright test)
```

Untuk MySQL 8.4, atur DB_HOST, DB_PORT, DB_DATABASE, DB_USERNAME dan DB_PASSWORD ke instance lokal sekali pakai. Lalu jalankan `DB_CONNECTION=mysql RACE_DB_CONNECTION=mysql php vendor/bin/phpunit`. Browser portal memakai SQLite serta SMTP loopback sendiri. `NOVEL_HELPER_CHROMIUM` dapat diarahkan ke Chromium lokal yang kompatibel.
