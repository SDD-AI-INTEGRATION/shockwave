# Fase 1 · frontend dan ketersediaan

| Temuan | Sebelum | Perubahan dan verifikasi |
|---|---|---|
| CSP | script inline diizinkan | HTML Vite memakai script eksternal. Next menggunakan nonce per permintaan untuk halaman dinamis. Chromium memeriksa header, HTML, kejadian CSP, login, Proyek, Operasional dan enam ekspor BAST. |
| Gaya | inline style di komponen dan editor | style-src tetap mengizinkan inline untuk gaya dinamis dan tata letak ekspor. |
| Laju | sebagian login dibatasi | middleware memeriksa peer frontend, IP dan ID pengguna lintas sesi. Limit per menit per proses. Ekspor yang berlangsung sepenuhnya di browser tidak memanggil backend. |
| Dokumen OCR | magic bytes dan batas 20 MiB | serialisasi kuota per transaksi sebelum menulis objek, termasuk versi lama yang masih disimpan. Import tetap maksimal 200 baris. Kuota ruang dan jumlah unggahan menghitung objek OCR dan lampiran Log Book bersama. Menyimpan ulang teks tanpa mengubah file tidak memakai kuota jumlah file. |
| Container dan nginx | PostgreSQL tanpa no-new-privileges | no-new-privileges serta batas CPU, RAM dan PID diterapkan. Pengukuran memakai runner dengan cgroup tiap container terpisah. |

Konfigurasi opsional tercantum di .env.example. CSP_REPORT_ONLY=false. RATE_IP_PER_MIN=2400, RATE_USER_PER_MIN=600, RATE_AUTH_PER_MIN=120, RATE_ASSISTANT_PER_MIN=30, RATE_IMPORT_PER_MIN=15, RATE_UPLOAD_PER_MIN=120, RATE_EXPORT_PER_MIN=60. UPLOAD_MAX_BYTES=20971520, UPLOAD_FILES_PER_HOUR=120, UPLOAD_PROJECT_BYTES=10737418240, UPLOAD_GLOBAL_BYTES=107374182400, OCR_QUEUE_LIMIT=1000. TRUSTED_FRONTEND_HOST di Compose menunjuk service frontend. Port Next harus hanya dijangkau dari nginx tepercaya.

### Pengukuran dan batas Compose

[Uji kapasitas Docker](https://github.com/SDD-AI-INTEGRATION/shockwave/actions/runs/47605662404) memproses workbook 65 proyek sintetis, ekspor BAST PDF, PDF berlapis teks lewat antrean OCR dan ketiga operasi bersamaan. Sampel docker stats menunjukkan puncak berikut. CPU 100% mewakili satu core. Ekspor dirender di browser. Pembacaan periodik dapat melewatkan lonjakan singkat.

| Service | RAM / CPU / PID terukur | Batas RAM / CPU / PID | Heap Node |
| --- | --- | --- | --- |
| Backend | 147,5 MiB / 26,8% / 23 | 1 GiB / 2 / 256 | 640 MiB |
| Frontend | 121,9 MiB / 18,9% / 27 | 768 MiB / 2 / 192 | 448 MiB |
| Database | 43,7 MiB / 12,2% / 13 | 2 GiB / 2 / 256 | — |

Batas menyisakan memori untuk buffer unggahan, proses native dan koneksi serentak. PostgreSQL diberi ruang tambahan untuk working set data. Nilai di .env.example berlaku otomatis. Jika diperlukan, Infra dapat menyesuaikan {DATABASE,BACKEND,FRONTEND}_MEM_LIMIT, _CPU_LIMIT dan _PIDS_LIMIT. BACKEND_HEAP_MB dan FRONTEND_HEAP_MB harus lebih kecil dari batas memori container. Untuk rollback batas saja, kembalikan nilai yang sudah terbukti pada host tersebut lalu recreate release. Beban model OCR citra, ClamAV beserta signature nyata dan profil pengguna SDD memerlukan uji di staging.

Upgrade melalui updater biasa setelah review. Rollback melalui revert commit dan deploy revisi baru, lalu verifikasi login dan halaman Proyek. Migrasi aditif 008-logbook-quota menghitung ukuran lampiran lama. Saat rollback biarkan kolom tambahan tetap ada. Pemeriksaan server: docker compose config --quiet dengan env dan override deployment; curl --cacert CA-SDD.pem -sSI https://10.12.6.50/ dan /fase-1/operations.html. Uji login Google/passkey, lima menu PMO, impor, BAST, upload, asisten, dua klien LAN dan respons 429/Retry-After. Dokumentasi nginx berada di nginx-lan.md.
