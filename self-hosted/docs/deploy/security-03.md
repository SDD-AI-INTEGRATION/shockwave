# Fase 3 · Asisten dan akun

| Temuan | Sebelum | Perubahan dan bukti |
|---|---|---|
| Pemakaian AI | Tidak ada anggaran harian | PostgreSQL mencatat reservasi per hari WIB dalam transaksi untuk semua pengguna dan pengguna bersangkutan. Uji backend memeriksa HTTP 429, pesan kuota dan rollback reservasi. |
| Privasi | Teks lampiran dikirim sesuai opsi persetujuan | Data dan pertanyaan di-serialize sebagai JSON. Redaksi input dan jawaban provider untuk pola NIK, rekening berlabel, token dan password. Tes memeriksa isi request, keluaran serta penolakan akses proyek milik pengguna lain. Pendeteksian berbasis pola memerlukan uji dokumen nyata yang disamarkan. |
| Admin | Sesi password, Google atau passkey | ADMIN_REQUIRE_MFA=true menerima passkey dengan user verification, menolak sesi password lama dan melindungi passkey admin terakhir. Tes membuktikan penolakan password dan sesi lama serta akses nonadmin. |

Backend berhasil dibangun dan 43 tes lulus di PostgreSQL. AI_USER_REQUESTS_PER_DAY=150, AI_GLOBAL_REQUESTS_PER_DAY=5000, AI_USER_TOKENS_PER_DAY=1000000, AI_GLOBAL_TOKENS_PER_DAY=20000000. Reservasi menggunakan ukuran byte, overhead dan batas keluaran. Setelah respons provider, jumlah disesuaikan dengan usage aktual. Jika provider gagal atau proses mati, reservasi tetap dihitung secara konservatif sampai hari berikutnya. ASSISTANT_AI=off tetap tersedia. ADMIN_REQUIRE_MFA=false.

Upgrade normal hanya menambah tabel usage dan kolom sesi. Sebelum mengaktifkan MFA, gunakan browser dengan sertifikat dan origin yang mendukung WebAuthn. Daftarkan dua passkey untuk setiap admin, verifikasi login dengan keduanya di profil browser baru, dan pertahankan akses konsol server milik Infra. Periksa opsi passkey pada origin HTTPS perusahaan; dukungan pada IP literal tergantung browser. Aktifkan ADMIN_REQUIRE_MFA=true hanya setelah bukti login tersebut. Periksa 429 dan tombol login, akses Proyek serta Tanya Asisten dengan dua akun.

Pemulihan melalui konsol Debian yang dikelola Infra: atur ADMIN_REQUIRE_MFA=false pada env deployment, recreate hanya backend menggunakan revisi, nama project dan kedua file Compose yang sama seperti updater, lalu masuk dengan metode pemulihan yang sudah dimiliki. Cabut passkey yang hilang, daftarkan pengganti, uji dua sesi baru dan aktifkan kembali kebijakan. Perubahan nilai env membutuhkan recreate. Jangan menghapus tabel passkeys atau mereset seluruh database. Rollback kode dengan revert dan deploy, biarkan kolom/tabel aditif. Verifikasi /api/health, /api/ready dan audit assistant.tokens.*.
