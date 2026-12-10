# Fase 2 · database dan dokumen

| Temuan | Sebelum | Sesudah |
|---|---|---|
| Kredensial | migrator, backend dan OCR memakai akun sama | DATABASE_URL pemilik untuk migrasi, RUNTIME_DATABASE_URL dan OCR_DATABASE_URL opsional untuk koneksi runtime. Untuk instalasi lama, log menandai fallback. |
| Dokumen untuk OCR | langsung masuk antrean | INSTREAM sebelum queue, pemeriksaan lagi sebelum ekstraksi; sampel positif disimpan dengan status failed dan scan_state=infected. API berkas menolak akses. Gangguan scanner menahan unggahan dan worker mengembalikan job untuk dicoba lagi. |
| Cookie | Compose mengisi false | COOKIE_SECURE=true. Pengujian HTTP lokal membutuhkan pilihan false dan APP_ORIGIN HTTP secara eksplisit. Override HTTPS SDD tetap berlaku. |
| Kesiapan | health updater | /api/ready memeriksa koneksi, role dan PING scanner. /api/health tetap digunakan updater. |

CLAMAV_ENABLED=true di Compose. CLAMAV_MIRROR kosong memakai database.clamav.net melalui freshclam. Izinkan DNS dan HTTPS keluar atau siapkan mirror internal dengan daily/main/bytecode. Engine menggunakan image Alpine ClamAV terpisah dari worker Python/glibc; updater membangun dan memberi tag kedua image pada revisi yang sama. Signature menggunakan volume cache `clamav_signatures_alpine` baru, tanpa menghapus volume signature lama; mirror tetap dapat dikonfigurasi. Pasang updater baru sebelum deploy. Port 3310 hanya di jaringan container. Signature pertama dapat memerlukan waktu beberapa menit. Selama waktu itu /api/ready dan unggahan menampilkan kondisi belum siap. CLAMAV_ENABLED=false menonaktifkan pemeriksaan di backend dan OCR; backend mencatat audit dan peringatan ketika dinyalakan kembali dengan flag tersebut. CLAMAV_HOST=clamav dan CLAMAV_PORT=3310 adalah nilai internal backend.

Upgrade kompatibilitas: jalankan release dengan env lama. Verifikasi /api/health dan /api/ready. Setelah migrasi 008, jalankan sebagai pemilik shockwave dari checkout revisi yang sama:

```bash
docker exec -i shockwave-sdd-database-1 psql -U shockwave -d shockwave < self-hosted/scripts/database-roles.sql
docker exec -i shockwave-sdd-database-1 psql -U shockwave -d shockwave < self-hosted/scripts/verify-runtime-role.sql
docker exec -it shockwave-sdd-database-1 psql -U shockwave -d shockwave
```

Dalam psql, gunakan perintah interaktif `\password shockwave_runtime` dan `\password shockwave_ocr`. Simpan kredensial di pengelola secret Infra. Role baru tidak memiliki password sampai langkah ini. Role scripts ditujukan untuk database khusus Shockwave; hak TEMP publik dicabut. Periksa anggota role dan kepemilikan objek jika nama role sudah ada. Dalam maintenance window, operator dapat menambahkan RUNTIME_DATABASE_URL dan OCR_DATABASE_URL ke env deployment dengan format postgresql://USER:PASSWORD_URL_ENCODED@database:5432/shockwave. Pertahankan POSTGRES_PASSWORD untuk pg_dump dan migrasi. Recreate backend dan OCR menggunakan project, env, revision dan file Compose yang sama dengan updater. Uji upload dan pemrosesan PDF sampai needs_review. Backup tetap dilakukan dengan role pemilik.

Rollback pemisahan role: hapus dua override URL opsional, recreate backend dan OCR; biarkan kolom dan role aditif tetap tersedia. Sebelum rollback kode pemindaian, pisahkan objek yang ditandai infected ke penyimpanan karantina offline karena kode sebelumnya tidak memahami scan_state. Verifikasi marker per object dan simpan backup; jangan menghapus volume. Uji manual di staging: signature aktif, sampel uji resmi EICAR, penolakan unduh/retry file karantina, putus scanner dan pastikan job tidak diekstrak, kemudian uji backup pg_dump pemilik.
