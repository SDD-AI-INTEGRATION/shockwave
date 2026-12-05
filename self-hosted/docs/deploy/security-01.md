# Fase 1 · frontend dan ketersediaan

| Temuan | Sebelum | Perubahan dan verifikasi |
|---|---|---|
| CSP | script inline diizinkan | HTML Vite memakai script eksternal. Next menggunakan nonce per permintaan untuk halaman dinamis. Chromium memeriksa header, HTML, kejadian CSP, login, Proyek, Operasional dan enam ekspor BAST. |
| Gaya | inline style di komponen dan editor | style-src tetap mengizinkan inline untuk gaya dinamis dan tata letak ekspor. |
| Laju | sebagian login dibatasi | middleware memeriksa peer frontend, IP dan ID pengguna lintas sesi. Limit per menit per proses. Ekspor yang berlangsung sepenuhnya di browser tidak memanggil backend. |
| Dokumen OCR | magic bytes dan batas 20 MiB | serialisasi kuota per transaksi sebelum menulis objek, termasuk versi lama yang masih disimpan. Import tetap maksimal 200 baris. Kuota ruang dan jumlah unggahan menghitung objek OCR dan lampiran Log Book bersama. Menyimpan ulang teks tanpa mengubah file tidak memakai kuota jumlah file. |
| Container dan nginx | PostgreSQL tanpa no-new-privileges | pengaturan ditambahkan. Benchmark belum lengkap. Docker pada runner menunjukkan metrik cgroup yang sama untuk ketiga container dan kehabisan disk saat membuat container OCR. Jangan memakai angka tersebut untuk menetapkan batas produksi. |

Konfigurasi opsional tercantum di .env.example. CSP_REPORT_ONLY=false. RATE_IP_PER_MIN=2400, RATE_USER_PER_MIN=600, RATE_AUTH_PER_MIN=120, RATE_ASSISTANT_PER_MIN=30, RATE_IMPORT_PER_MIN=15, RATE_UPLOAD_PER_MIN=120, RATE_EXPORT_PER_MIN=60. UPLOAD_MAX_BYTES=20971520, UPLOAD_FILES_PER_HOUR=120, UPLOAD_PROJECT_BYTES=10737418240, UPLOAD_GLOBAL_BYTES=107374182400, OCR_QUEUE_LIMIT=1000. TRUSTED_FRONTEND_HOST di Compose menunjuk service frontend. Port Next harus hanya dijangkau dari nginx tepercaya.

Sebelum merge, jalankan docker stats pada host uji dengan cgroup terpisah saat impor 65 baris, ekspor BAST, OCR dan saat ketiganya bersamaan. Catat puncak memori, CPU dan PIDs setiap layanan termasuk client-side rendering di browser. Tetapkan headroom setelah data representatif tersedia.

Upgrade melalui updater biasa setelah review. Rollback melalui revert commit dan deploy revisi baru, lalu verifikasi login dan halaman Proyek. Migrasi aditif 008-logbook-quota menghitung ukuran lampiran lama. Saat rollback biarkan kolom tambahan tetap ada. Pemeriksaan server: docker compose config --quiet dengan env dan override deployment; curl --cacert CA-SDD.pem -sSI https://10.12.6.50/ dan /fase-1/operations.html. Uji login Google/passkey, lima menu PMO, impor, BAST, upload, asisten, dua klien LAN dan respons 429/Retry-After. Dokumentasi nginx berada di nginx-lan.md.
