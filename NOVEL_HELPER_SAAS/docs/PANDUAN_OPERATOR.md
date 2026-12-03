# Panduan operator — Novel Helper SaaS

Untuk Owner dan Admin. Semua waktu memakai UTC.

## 1. Owner pertama (sekali saja, di server tepercaya)

```bash
php artisan owner:bootstrap owner@domain-anda --name="Nama Owner"
```

- Perintah ini hanya berjalan bila **belum ada Owner**. Bila sudah ada, perintah menolak.
- Password sementara tampil **satu kali**. Simpan di password manager.
- Login di `/login`, ganti password (wajib), lalu buka `/admin`. Anda akan diarahkan ke `/mfa/setup`. Pindai QR atau ketik secret ke aplikasi authenticator (TOTP), lalu masukkan kode.
- Owner atau Admin tambahan dibuat oleh Owner di **/admin → Users → Buat akun**. Pendaftaran publik selalu menghasilkan role `user`.

## 2. Panel /admin

| Menu | Isi | Admin | Owner |
|---|---|---|---|
| Ringkasan | Jumlah akun, Premium aktif, order menunggu | ✔ | ✔ |
| Users | Cari/filter (role, status, Premium aktif; suspended tidak dihitung Premium) | ✔ | ✔ |
| Antrean Pembayaran | Order pending/klarifikasi; setujui, tolak, minta klarifikasi | ✔ | ✔ |
| Riwayat Premium | Grant: sumber, mulai, akhir, dicabut | ✔ | ✔ |
| Audit | Log append-only (tanpa email/password) | ✔ | ✔ |

Izin per aksi:
- **Admin** boleh membuat akun `user`, reset password user, suspend/unsuspend user, hard delete user, dan memproses pembayaran.
- **Hanya Owner** yang boleh membuat/mengubah staf, mengubah role, mencabut atau memberi Premium manual, memberi izin uji studio staf (0–30 hari), serta suspend/hard delete staf.
- Tidak ada yang boleh bertindak atas dirinya sendiri. Owner aktif terakhir tidak dapat disuspend, diturunkan atau dihapus.

Setiap aksi sensitif meminta **reautentikasi** (password + kode TOTP) bila reautentikasi terakhir lebih dari 10 menit yang lalu.

## 3. Pembayaran manual (transfer bank)

Status saat ini: **ditutup**. `PAYMENTS_ENABLED=false` dan `PAYMENT_PROFILE=NONE`. Lihat §7.

Alur bila sudah dibuka:
1. Pelanggan (email terverifikasi) memilih rekening dan membuat order. Order menyimpan snapshot rekening, nominal, mata uang, versi paket, versi kebijakan dan durasi.
2. Pelanggan mentransfer **persis** sejumlah nominal itu, lalu menekan **Saya sudah bayar**. Langkah ini hanya mengubah status menjadi pending dan **tidak** memberi Premium.
3. Admin membuka order di Antrean Pembayaran dan **memeriksa mutasi rekening tujuan** di internet banking/aplikasi bank. Screenshot dari pelanggan bukan bukti.
4. Admin mengisi form persetujuan:
   - ID transaksi mutasi;
   - nominal dan mata uang yang benar-benar diterima;
   - waktu dana masuk (UTC);
   - centang "sudah memeriksa mutasi".

   Sistem menolak bila nominal, mata uang atau tanggal tidak cocok, atau bila ID transaksi yang sama sudah dipakai untuk order lain.
5. Bila disetujui, grant dibuat secara atomik. Perpanjangan dimulai dari waktu yang lebih akhir antara sekarang dan akhir Premium yang masih berjalan.
6. Bila tidak cocok, pilih **Minta klarifikasi** (pesan untuk pelanggan) atau **Tolak** (alasan). Kelebihan/kekurangan bayar dan refund mengikuti kebijakan D03, yang **belum ditetapkan**. Jangan menjanjikan refund apa pun sebelum kebijakan itu disahkan.

Kontak WhatsApp profil DYNANCA_CANON (MURSOFI, MALVIN) tampil di halaman Bantuan bila `PAYMENT_PROFILE=DYNANCA_CANON`, walaupun pembayaran masih ditutup. Biarkan `NONE` sampai D02 diputuskan.

## 4. Suspend, unsuspend, cabut/beri Premium

- **Suspend**: dalam satu transaksi, semua grant terbuka dicabut, tier menjadi Free, semua sesi diakhiri, security stamp diputar dan audit dicatat. Saat online, pengguna langsung ditolak di `/studio/`.
- **Unsuspend**: akun kembali aktif **tetap Free**. Premium hanya kembali melalui pembayaran baru yang disetujui, atau keputusan Owner "Beri Premium" (dicatat dengan alasan).
- Data naskah pengguna ada di perangkat mereka (IndexedDB). Suspend, logout dan expiry **tidak** menghapusnya, dan server memang tidak dapat menghapusnya.
- **Batas yang wajib dijelaskan kepada pelanggan**: salinan editor yang sudah tersimpan untuk offline tetap dapat dibuka **tanpa jaringan**. Server hanya menolak pengiriman dan pembaruan online. Kebijakan pemakaian offline (D04) belum ditetapkan.

## 5. Hard delete

`/admin → Users → Kelola → Hard delete`. Isi:
- email target diketik ulang;
- alasan;
- centang "permanen";
- password Anda dan kode TOTP.

Akibatnya:
- akun dan sesinya dihapus;
- order dan grant **dipertahankan untuk pembukuan** dengan pseudonim `subj_…` (HMAC dengan `APP_KEY`), tanpa email;
- audit mencatat siapa, kapan, alasan dan pseudonim.

Hard delete tidak menghapus file atau IndexedDB di perangkat pengguna. Beri tahu pengguna agar mengekspor backup bila perlu.

## 6. Dukungan pengguna

- **Lupa password**: pengguna memakai `/forgot-password`. Admin juga dapat melakukan reset password: password sementara tampil sekali, sesi lama diakhiri.
- **Satu browser dipakai bersama**: pustaka lokal terikat pada profil browser, bukan pada akun. Akun lain di profil yang sama dapat melihat naskah lokal yang sama. Sarankan profil browser terpisah.
- **Pindah domain/origin (D05)**: data lokal tidak ikut pindah. SOP: di origin lama, buka Novel Helper → *Export Novel Helper Backup* (.novelproject) → di origin baru, *Import Novel Helper Backup*. Lakukan sebelum origin lama ditutup.

## 7. Membuka pembayaran nyata (hanya setelah keputusan Owner)

Semua syarat berikut harus dipenuhi:
1. D01 durasi diputuskan → `PREMIUM_DURATION_DAYS`.
2. D02 rekening disetujui → `PAYMENT_PROFILE=DYNANCA_CANON`. Bila hanya sebagian rekening yang dipakai, ubah konfigurasi lewat commit yang di-review.
3. D03 harga/biaya/refund/Terms/Privacy disahkan → perbarui halaman, lalu set `PAYMENT_POLICY_VERSION` dan `PREMIUM_PLAN_VERSION`.
4. D06 email pengirim nyata dan kontak operasional siap.
5. `PAYMENTS_OWNER_APPROVAL_REF=<nomor/tautan persetujuan tertulis>` lalu `PAYMENTS_ENABLED=true`.
6. Lakukan uji staging (S41/S42) dan satu transaksi kecil yang diverifikasi manual.

## 8. Staging dan pemulihan

- Staging memakai `deploy/env.staging.example`: profil `SYNTHETIC_TEST` (rekening palsu yang jelas tertulis "bukan rekening nyata") dan mailer sandbox.
- Jangan pernah memakai data atau email pelanggan nyata di staging.
- Build, deploy dan rollback: lihat `docs/PANDUAN_DEPLOY_LARAVEL_CLOUD.md`.
- **Kehilangan akses MFA staf**: panel **belum** punya fitur reset MFA. Reset password oleh Owner tidak menghapus MFA. Pemulihan saat ini memerlukan akses server tepercaya (operasi database yang diaudit manual), dan prosedur resminya masih bagian dari keputusan D06. Dianjurkan ada dua Owner, masing-masing dengan MFA sendiri, dan secret cadangan disimpan aman.
