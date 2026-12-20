# Hak akses dan integrasi Shockwave

## Grup PMO

Pilih grup pengguna dari **Administrasi → Grup hak akses**. Admin memakai role **admin**. Untuk Staff PMO dan Manajer PMO, pilih role dasar **pm**, tetapkan grupnya, lalu masukkan pengguna ke proyek yang relevan. Migrasi membuat kedua grup awal. Akun lama mengikuti role yang sudah dimiliki sampai Admin menugaskan grup.

| Fitur | Admin | Staff PMO | Manajer PMO |
| --- | --- | --- | --- |
| Pengguna, role, grup, dan audit sistem | Kelola | — | — |
| SIMPRO dan impor massal proyek | Konfigurasi akses, pratinjau, terapkan | — | — |
| Proyek dan dashboard | Semua proyek | Buat proyek dan kelola data proyek yang ditugaskan | Kelola proyek yang ditugaskan dan tinjau kesehatan portofolionya |
| WBS, timeline, laporan mingguan, Log Book | Semua proyek | Isi progres, laporan, kendala, dan lampiran | Tinjau, kelola data, dan tetapkan baseline proyek yang ditugaskan |
| Rapat Korporat | Kelola dan finalisasi | Buat draf dan isi tinjauan | Tinjau dan finalisasi rapat dalam lingkup proyek |
| Risiko, penunjukan PM, Notulen, templat BAST | Kelola semua proyek | Buat dan perbarui draf proyek | Tinjau dan kelola dokumen proyek, termasuk menerbitkan surat PM |
| Dokumen dan OCR | Unggah dan verifikasi | Unggah serta baca dokumen proyek | Tinjau dan verifikasi hasil OCR proyek |
| Persetujuan, Change Request, penutupan | Kelola dan ambil keputusan | Siapkan draf, checklist, dan ajukan persetujuan yang tersedia | Putuskan persetujuan dan ajukan penutupan proyek dalam lingkupnya |
| Keuangan, termin, invoice, pembayaran | Kelola seluruh portofolio | — | Kelola keuangan proyek yang ditugaskan sesuai alur persetujuan |
| Asisten PMO dan ekspor | Gunakan sesuai hak menu | Gunakan sesuai hak menu dan proyek | Gunakan sesuai hak menu dan proyek |
| Dokumen Lesson Learned | Kelola dan terbitkan | Siapkan draf dan terbitkan di proyek yang ditugaskan | Kelola dan terbitkan di proyek yang ditugaskan |
| Google SSO dan passkey | Atur integrasi dan kelola passkey sendiri | Masuk dan kelola passkey sendiri | Masuk dan kelola passkey sendiri |

Grup kustom menentukan menu, izin kelola, serta izin persetujuan. Role dasar dan penugasan proyek juga diperiksa oleh API. Izin pengajuan dan keputusan berbeda. Pengaju tidak bisa menyetujui pengajuannya sendiri dan satu orang tidak bisa memutuskan kedua tahap.

## Google dan passkey

1. Tetapkan `APP_ORIGIN` ke origin HTTPS perusahaan, misalnya `https://shockwave.example.com`. Untuk Compose HTTPS, gunakan `COOKIE_SECURE=true` dan `LOCAL_HTTP=false`.
2. Di Google Cloud buat OAuth client jenis **Web application** untuk Google Workspace perusahaan. Daftarkan callback persis `https://shockwave.example.com/api/auth/google/callback`.
3. Isi `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, dan `GOOGLE_WORKSPACE_DOMAIN` pada konfigurasi privat server. Setelah backend dimulai ulang, tombol Google tampil di login. Hanya akun Google Workspace terverifikasi dengan email yang cocok dengan akun Shockwave aktif yang dapat masuk.
4. Akun yang wajib mengganti kata sandi sementara menyelesaikan langkah itu terlebih dahulu. Untuk passkey, masuk dengan kata sandi sekali, lalu buka **Pengaturan → Personal → Passkey → Tambah passkey**; beri nama perangkat, masukkan kata sandi saat ini, dan konfirmasi Windows Hello / Face ID / Touch ID pada browser. Pengguna selanjutnya dapat memilih **Masuk dengan passkey** pada halaman login.
5. Verifikasi bahwa `APP_ORIGIN=https://shockwave.sdd.co.id` menggunakan sertifikat TLS yang **dipercaya browser** dan `COOKIE_SECURE=true`. WebAuthn tidak dapat dipakai dari alamat IP HTTP biasa atau origin berbeda. RP ID mengikuti hostname origin; mengubah domain dapat membuat passkey lama tidak berlaku.
6. Pengguna dapat mendaftarkan hingga sepuluh passkey dan menghapusnya sendiri dari bagian Passkey (konfirmasi kata sandi wajib). Data biometrik dan PIN tetap berada pada autentikator/OS perangkat; database Shockwave hanya menyimpan kredensial WebAuthn public key dan metadata. Pertahankan login password sebagai fallback, terutama untuk pemulihan perangkat yang hilang. Jangan mengizinkan pendaftaran passkey tanpa sesi akun aktif.
7. **UAT sebelum production:** Login password, registrasi perangkat pertama, login passkey setelah logout, login setelah perangkat/credential tidak dikenali (harus ditolak), akun yang dinonaktifkan, challenge kedaluwarsa/replay, penghapusan credential, dan browser tanpa WebAuthn. Gunakan admin, Staff PMO dan Manager PMO; semua harus tetap mengikuti RBAC yang sama.

## Templat BAST dan lampiran Asisten

**BAST** memiliki satu draf per jenis per proyek. Pilih **BAST Pekerjaan**, **Laporan Monitoring PDN**, atau **Pernyataan Verifikasi PDN**. Masing-masing mempunyai input, data contoh dan pratinjau, serta ekspor Word, Excel, dan PDF. Jika dokumen akan dipakai untuk termin, unggah hasil yang disahkan ke **Dokumen & OCR** untuk verifikasi seperti dokumen proyek lainnya.

**Asisten PMO** membaca teks dari PDF, DOCX, XLSX, TXT, MD, dan CSV. Maksimal tiga berkas per pertanyaan dan 5 MB per berkas. Untuk PDF pindai, jalankan OCR dahulu. Asisten bisa mengambil kutipan relevan secara lokal. Bila OpenAI dikonfigurasi, pengguna dapat memilih untuk mengirim teks lampiran bagi pertanyaan tersebut. Lampiran percakapan diproses tanpa membuat arsip dokumen proyek.

## SIMPRO

Konektor membaca satu respons JSON melalui HTTPS GET. Tim Infra mengisi endpoint dan skema yang dikonfirmasi pemilik SIMPRO pada `.env` privat server. Selama endpoint kosong, Administrasi menampilkan **Belum dikonfigurasi**.

| Pengaturan | Isi |
| --- | --- |
| `SIMPRO_PROJECTS_URL` | URL HTTPS endpoint daftar proyek |
| `SIMPRO_ACCESS_TOKEN` | Token Bearer bila endpoint membutuhkannya |
| `SIMPRO_RECORDS_PATH` | Lokasi array, misalnya `data.projects`. Kosong jika array di root |
| `SIMPRO_FIELD_MAP` | JSON yang memetakan nama field Shockwave ke lokasi field SIMPRO |
| `SIMPRO_STATUS_MAP` | JSON yang memetakan status sumber ke `planning`, `active`, `at_risk`, atau `completed` |

Contoh pemetaan untuk uji konfigurasi.

```dotenv
SIMPRO_RECORDS_PATH=data.projects
SIMPRO_FIELD_MAP='{"code":"projectCode","name":"projectName","customer":"client.name","start_date":"dates.start","end_date":"dates.end","pillar":"category"}'
SIMPRO_STATUS_MAP='{"Running":"active","Closed":"completed"}'
```

Kode, nama, pelanggan, dan tanggal mulai/selesai wajib tersedia. Konektor menerima hingga 500 proyek dan 2 MB per respons. Admin membuka **Administrasi → Sinkronisasi SIMPRO** untuk meninjau proyek baru, tautan ke proyek dengan kode sama, dan perubahan metadata sebelum menerapkan. Setelah ditautkan, pembaruan dibatasi pada nama, pelanggan, pilar, dan subpilar. Jika data berubah sejak pratinjau, Admin membuat pratinjau baru.

Kontrak, progres, dokumen, dan riwayat proyek yang sudah ada tetap dikelola di Shockwave. Konektor tidak mengarsipkan proyek dari respons yang hilang. Untuk API dengan autentikasi atau paginasi lain, konfirmasikan kontraknya dengan pemilik SIMPRO sebelum menghubungkan produksi.
