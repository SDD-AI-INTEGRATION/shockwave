# UAT - Tanya Asisten: Export Laporan PDF / Excel / Word

## Tujuan dan sumber data
Export harus menghasilkan berkas yang benar-benar diunduh, bukan jawaban teks GPT. Semua laporan mengambil data ulang dari backend melalui endpoint `GET /api/assistant/report?kind=...`, menggunakan `workflowScope` dan izin akun pada saat ekspor. Angka tidak boleh dihitung hanya dari sampel retrieval 16 proyek. Tidak ada nilai kontrak, tagihan, atau nominal Finance dalam laporan ini.

## Kasus yang didukung
| Jenis | Kriteria |
|---|---|
| Seluruh proyek | Semua proyek yang diizinkan bagi akun |
| Proyek aktif | Status aktif/in progress/ongoing |
| Proyek selesai | Status completed/selesai |
| Proyek terhambat | Proyek aktif melewati target akhir atau indikator RAG merah jika hak akses risiko diberikan |
| Risiko tinggi | Proyek dengan risiko tinggi terbuka; hanya akun berizin Risiko |
| Progres 0% | Proyek aktif dengan progres tercatat nol |
| Tenggat 30 hari | Proyek aktif yang akan mencapai target dalam 0-30 hari |
| Tanpa laporan terbaru | Proyek aktif tanpa tanggal laporan terbaru; memerlukan akses Operasional |
| Proyek spesifik | Kode proyek terotorisasi dalam bentuk Cxxx-xxxxxxxxx |

## Langkah acceptance
1. Masuk dengan akun Admin, buka Tanya Asisten. Di dropdown **Laporan** pilih **Proyek terhambat / terlambat**, klik **Ekspor laporan > PDF (.pdf)**. File harus terunduh, dapat dibuka, memiliki tanggal WIB, jumlah proyek sesuai scope, kode proyek dan catatan tiap proyek.
2. Ulangi skenario yang sama dengan **Excel (.xlsx)** dan **Word (.docx)**. Pastikan XLSX memiliki heading dan seluruh baris, DOCX dapat dibuka, dan PDF terdiri dari halaman yang diperlukan tanpa baris terpotong.
3. Uji prompt: `Tolong buatkan ringkasan seluruh proyek terhambat dan buatkan PDF-nya`. File otomatis terunduh. Kirim `mana PDF-nya?` sebagai follow-up. Asisten mengunduh ulang laporan yang dimaksud, bukan mencari PDF proyek di Dokumen.
4. Untuk jumlah portofolio, pilih **Seluruh proyek** dan periksa bahwa `scope_count` dan jumlah data cocok dengan database menggunakan akun sama, bukan 16 contoh GPT.
5. Uji masing-masing jenis laporan lain: aktif, selesai, progres 0%, risiko tinggi, tenggat 30 hari, tanpa laporan terbaru, dan satu kode proyek spesifik.
6. Gunakan Staff PMO, Manager PMO, Finance/Admin dan akun tanpa akses Risiko. Laporan Staff hanya memuat proyek yang diberikan; yang tidak memiliki akses Risiko tidak boleh menerima data high-risk.
7. Uji kode proyek di luar scope dengan `GET /api/assistant/report?kind=project&code=C999-999999999`. Harus menghasilkan laporan kosong atau penolakan generik; tidak boleh memuat data proyek.
8. Uji `kind=unknown` (HTTP 400); user tanpa izin Asisten (HTTP 403); sesi tidak login (HTTP 401). Pastikan response `Cache-Control: private, no-store`.
9. Uji proyeksi data Finance; laporan ini **tidak boleh menampilkan nilai kontrak dari field yang belum direkonsiliasi**.
10. Lakukan regresi pada fitur streaming AI, ringkasan proyek, notulen (MOM), upload lampiran, dan filter dashboard.

## Kriteria lulus
- Semua format menghasilkan berkas non-kosong yang terbuka dengan benar.
- Angka, status, filter dan jumlah proyek pada file cocok dengan data backend untuk akun yang sama.
- Tidak ada kebocoran proyek antar-user maupun nilai Finance yang belum diverifikasi.
- Security gate, CodeQL, browser smoke, dan capacity drill hijau.
- Rollout baru dilakukan setelah UAT owner PMO menyetujui.

## Batasan
- PDF/Excel/Word dibuat browser dari data JSON backend; histori file tidak dipersistenkan oleh server.
- Penjelasan keterlambatan adalah indikator berdasarkan data, bukan root cause yang sudah diverifikasi.
- Export nominal Finance memerlukan rekonsiliasi terpisah; tidak diaktifkan.
- Untuk report type proyek spesifik, file dibuat berdasarkan kode proyek terotorisasi, bukan pilihan identitas dari model.
