# CI dan pemulihan untuk Shockwave SDD

| Pemeriksaan | Sebelum | Sesudah |
| --- | --- | --- |
| Pull request | Build, tes PostgreSQL, CodeQL | Ditambah audit dua lockfile npm (high/critical), Gitleaks untuk commit PR, Trivy untuk image aplikasi dan OCR/ClamAV, serta uji restore. Gate gagal jika salah satu job gagal. |
| Proteksi main | Ruleset aktif mewajibkan CodeQL dan code quality | Setelah workflow tersedia di main, admin menambahkan required status check **Shockwave security gate** dari GitHub Actions pada ruleset **Shockwave - Main Protection**. Pertahankan semua aturan saat ini. Pastikan check muncul pada PR berikutnya sebelum mengandalkannya. |
| Backup | Updater membuat dua arsip GPG dan SHA256SUMS | Restore memverifikasi kedua arsip, me-restore ke PostgreSQL 18 baru dengan network none, membandingkan jumlah baris setiap tabel public dengan isi dump dan SHA-256 setiap objek dengan metadata PostgreSQL. |
| Retensi | Penghapusan manual | Dry-run bawaan, umur 90 hari. Backup lengkap terbaru dipertahankan. |

### Uji dan penggunaan di server

Di host pemulihan dengan Docker, PostgreSQL image postgres:18.7-bookworm, Bash, Python 3.11+, GNU coreutils dan GnuPG, jalankan dari root checkout. Pastikan tersedia disk sementara yang cukup untuk satu database hasil restore. Fixture memerlukan OpenSSL.

```sh
self-hosted/scripts/tests/restore-roundtrip
sudo self-hosted/scripts/restore-debian-backup
sudo python3 self-hosted/scripts/prune-debian-backups.py
```

Skrip restore hanya membaca backup lokal updater dan passphrase. Container database sementara memiliki volume sendiri dan dihapus saat skrip keluar. Untuk backup yang disalin ke host pemulihan gunakan BACKUP_ROOT (default /var/lib/shockwave/backups) dan BACKUP_KEY_FILE (default /etc/shockwave/backup.passphrase). Verifikasi ini mencakup dokumen volume lokal. Bila S3 dipakai, siapkan salinan objek yang sesuai lebih dahulu. Jalankan retensi dengan --apply hanya setelah daftar dry-run ditinjau dan salinan terpisah teruji. Hapus hanya backup kedaluwarsa. Penghapusan membutuhkan salinan eksternal untuk dipulihkan.

### Pemeriksaan riwayat dan tindakan pemilik

Mirror berisi 46 commit reachable pada saat pemeriksaan. Gitleaks 8.28.0 dengan --log-opts=--all dan --redact=100 melaporkan 29 commit yang diperiksa scanner, satu temuan. Di commit 48a0085d887c, preview-v71/tests/lesson-learned-review.cjs baris 58 memuat nilai password fixture. Pastikan nilai itu tidak dipakai akun aktif. Jika digunakan ulang, ganti pada setiap akun terkait. Nilai sengaja tidak dicantumkan. Semua versi packages/shared/review.json pada snapshot mirror (termasuk nama folder lama) mengarah ke blob yang sama. Panjang passwordDigest adalah nol. Pemeriksaan riwayat terjangkau tidak mencakup rahasia di percakapan atau workspace pengguna.

Pemilik harus mencabut PAT yang pernah dibagikan di chat melalui GitHub Settings → Developer settings → Personal access tokens, serta mengganti kata sandi SSH sdd dan akun reviewer jika masih berlaku. Pastikan tersedia sesi admin/pemulihan sebelum rotasi dan uji login baru. Gunakan ssh deploy key untuk fetch otomatis.

### Menyiapkan repository private

Sebelum mengubah visibility, gunakan akun OS yang benar-benar menjalankan updater. Perintah di bawah mengasumsikan service berjalan sebagai root (periksa systemctl cat shockwave-update.service). Buat key baru dengan nama unik, daftarkan hanya file .pub di Settings → Deploy keys dan biarkan Allow write access kosong. Simpan private key di host.

```sh
install -d -m 700 /root/.ssh
test ! -e /root/.ssh/shockwave_deploy && ssh-keygen -q -t ed25519 -N '' -f /root/.ssh/shockwave_deploy
cat /root/.ssh/shockwave_deploy.pub
```

Verifikasi fingerprint host GitHub dari dokumentasi resmi melalui saluran tepercaya sebelum menambahkannya ke known_hosts. Uji akses read-only saat repository masih public, lalu ubah origin updater.

```sh
(
  set -eu
  repo=/opt/shockwave/repo
  ssh_cmd='ssh -i /root/.ssh/shockwave_deploy -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes'
  remote=git@github.com:SDD-AI-INTEGRATION/shockwave.git
  git -c core.sshCommand="$ssh_cmd" ls-remote --exit-code "$remote" refs/heads/main
  git -C "$repo" config --local core.sshCommand "$ssh_cmd"
  git -C "$repo" remote set-url origin "$remote"
  git -C "$repo" fetch --no-tags origin refs/heads/main
)
```

Setelah fetch sukses, admin dapat mengubah visibility di GitHub dan mengulangi fetch yang sama. Periksa ketersediaan Actions, code scanning dan ruleset sesuai paket organisasi untuk repo private. Timer Rabu/Jumat 17.00 WIB tetap memakai checkout dan origin tersebut. Verifikasi dengan systemctl list-timers --all shockwave-update.timer. Kegagalan fetch perlu ditangani sebelum jadwal berikutnya.

### Upgrade dan rollback

Fase ini tidak memerlukan perubahan production.env, Compose, updater, maupun aplikasi. Untuk membatalkan workflow, lepaskan hanya required check baru bila sudah aktif, lalu revert commit fase 4 lewat PR. Untuk mengembalikan origin lama, pastikan akun updater dapat fetch dari URL lama pada visibility saat itu sebelum git remote set-url origin dan mengembalikan konfigurasi lokal core.sshCommand ke nilai sebelumnya.

### Hasil pemindaian image

GitHub Actions run [47605440112](https://github.com/SDD-AI-INTEGRATION/shockwave/actions/runs/47605440112) memindai image setelah pembaruan paket Debian, npm di runtime dan dependensi Python. Angka berikut menghitung pasangan paket dan temuan dari artefak Trivy.

| Image | High | Critical | Critical yang masih dilaporkan pada Debian Bookworm |
| --- | ---: | ---: | --- |
| Aplikasi | 36 | 1 | zlib1g CVE-2023-45853 |
| OCR dan ClamAV | 146 | 4 | zlib1g CVE-2023-45853, libglib2.0-0 CVE-2026-58016, libsqlite3-0 CVE-2025-7458, libxml2 CVE-2026-6653 |

Pada snapshot scanner itu, kolom FixedVersion untuk keempat CVE critical kosong. Untuk zlib, status distribusi tercatat will_not_fix, untuk GLib dan libxml2 fix_deferred, dan untuk SQLite affected. Status scanner belum membuktikan apakah jalur yang terdampak dapat dicapai dari Shockwave. Periksa advisori distribusi dan kompatibilitas image dasar pengganti sebelum rollout. Gate tetap gagal untuk temuan high/critical.
