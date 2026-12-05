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

Setelah staf masuk dan menyelesaikan MFA panel, sesi itu berlaku untuk menyetujui permintaan Premium. Untuk menolak, meminta klarifikasi, mengubah akun dan tindakan sensitif lain, aturan reautentikasi 10 menit tetap berlaku.

## 3. Menyetujui permintaan Premium

1. Buka **Antrean Premium**. Cari referensi pelanggan dan cocokkan tujuan, nominal serta mata uang dengan dana masuk yang Anda lihat sendiri di rekening. Jika belum cocok, pilih **Minta klarifikasi** atau **Tolak** dan berikan alasan.
2. Untuk menyetujui, klik **Setujui** satu kali di baris antrean atau detail order. Halaman menampilkan tanggal dan jam akhir Premium dalam UTC. Pelanggan dapat membuka Studio dengan sesi yang sedang dipakai. Tombol ini juga berfungsi dengan keyboard dan saat JavaScript dimatikan.
3. Hanya permintaan yang sudah diklaim pelanggan dan berstatus menunggu atau klarifikasi yang dapat disetujui. Akun pelanggan dan staf harus aktif. Staf tidak dapat menyetujui permintaan sendiri. Klik **Saya sudah bayar** oleh pelanggan hanya mengirim pemberitahuan untuk staf.
4. Sistem memakai data paket, durasi, rekening dan nominal yang tersimpan saat order dibuat. Sisa masa aktif tetap milik pelanggan. Masa perpanjangan dimulai dari akhir periode Premium sebelumnya jika waktu tersebut masih di masa depan.
5. Riwayat order mencatat staf, waktu server, keputusan manual dan grant. Klik berulang pada order yang sama hanya menghasilkan satu persetujuan. Karena alur ini tidak mencatat nomor referensi mutasi bank, aplikasi tidak dapat mendeteksi otomatis jika satu transfer dipakai untuk dua order berbeda. Cocokkan referensi order dengan catatan bank Anda saat meninjau antrean.

Pengaturan pembuatan order dan pilihan rekening mengikuti konfigurasi environment milik pemilik aplikasi. Contoh bawaan paket menempatkan pembayaran sungguhan dalam keadaan nonaktif.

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
