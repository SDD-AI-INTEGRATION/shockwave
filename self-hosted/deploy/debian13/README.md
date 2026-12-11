# Deploy Shockwave PMO di server SDD

Panduan ini memakai **Debian GNU/Linux 13 (trixie)**, Docker Engine dan Compose v2, serta shell `root`. Server yang dituju `10.12.6.50`. Ganti contoh `shockwave.example.com` dengan domain resmi perusahaan. Gunakan domain HTTPS yang sama dari LAN dan internet supaya login, Google SSO, dan passkey memakai origin yang konsisten.

## 1. Masuk ke server dan siapkan jaringan

Dari LAN atau VPN kantor:

```bash
ssh sdd@10.12.6.50
cat /etc/os-release
```

Jalankan langkah instalasi dalam shell `root`. Dari akun `sdd`, gunakan `sudo -i` jika sudo tersedia, atau masuk sebagai root lewat konsol VM.

Jika port 22 masih ditolak, periksa dari konsol VM. Jalankan `apt install openssh-server`, lalu `systemctl enable --now ssh`. Minta Infra membuka TCP 22 dari subnet administrasi atau VPN. Untuk pengguna, sediakan DNS internal yang mengarah ke IP privat atau reverse proxy internal. Arahkan DNS publik ke reverse proxy publik atau NAT perusahaan yang meneruskan HTTPS ke server. Jika TLS diterminasi di proxy Infra, gunakan pengaturan proxy Infra pada langkah 5. Gunakan `APP_ORIGIN` yang sama di kedua jalur.

## 2. Pasang Docker dan paket pendukung

Jalankan dari shell `root` di server. Jika sesi SSH masih memakai akun `sdd`, masuk ke shell root dengan `sudo -i`. Gunakan repositori Docker untuk Debian `trixie`.

```bash
if [ -f /etc/apt/sources.list.d/docker.list ] &&
   grep -Eq '^[[:space:]]*deb .*download\.docker\.com/linux/(ubuntu|debian)' /etc/apt/sources.list.d/docker.list; then
  mv /etc/apt/sources.list.d/docker.list /etc/apt/sources.list.d/docker.list.disabled
fi
apt-get update
apt-get install -y ca-certificates curl git gnupg openssl unzip nginx nano tzdata
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
cat > /etc/apt/sources.list.d/docker.sources <<EOF_DOCKER
Types: deb
URIs: https://download.docker.com/linux/debian
Suites: trixie
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF_DOCKER
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
docker compose version
```

Host memakai Docker untuk Node, PostgreSQL, Python OCR dan ClamAV. Server perlu akses keluar ke GitHub, Docker Hub, `cgr.dev`, `packages.wolfi.dev`, mirror paket Alpine, registri npm/Python saat build, penyedia model OCR saat pertama dipakai, serta mirror signature ClamAV yang disetujui. Akses ke Google, OpenAI, atau SIMPRO mengikuti integrasi yang diaktifkan.

## 3. Pasang paket deploy dan ambil sumber

Jalankan di shell root pada server.

```bash
install -d -m 0700 /opt/shockwave /etc/shockwave
git clone --branch main --single-branch https://github.com/SDD-AI-INTEGRATION/shockwave.git /opt/shockwave/repo
git -C /opt/shockwave/repo log -1 --oneline
test -f /opt/shockwave/repo/self-hosted/compose.production.yaml
```

Untuk repo privat, gunakan deploy key GitHub **read-only** untuk root dan clone lewat URL `git@github.com:SDD-AI-INTEGRATION/shockwave.git`. Konfirmasi fingerprint GitHub yang resmi dan pastikan `GIT_TERMINAL_PROMPT=0 git -C /opt/shockwave/repo ls-remote origin refs/heads/main` berjalan tanpa prompt. Simpan kredensial di luar repo.

```bash
cd /opt/shockwave/repo/self-hosted/deploy/debian13
install -m 0755 shockwave-update /usr/local/sbin/shockwave-update
install -m 0644 shockwave-update.service shockwave-update.timer /etc/systemd/system/
install -m 0644 compose.https.yaml /etc/shockwave/compose.https.yaml
```

### Upgrade updater pada server yang sudah berjalan

Untuk rilis dengan image ClamAV terpisah, **wajib pasang updater baru sebelum deployment**, termasuk sebelum timer otomatis berikutnya. Updater lama hanya membangun backend dan OCR. Updater baru membangun ketiga image; volume database/dokumen dan jadwal timer tetap sama. Signature scanner Alpine memakai volume cache baru `clamav_signatures_alpine` agar UID/GID Debian lama tidak menyebabkan kegagalan akses. Volume signature lama tidak dihapus. Pastikan mirror signature dapat dijangkau dan verifikasi `/api/ready` serta upload PDF bersih setelah rilis. Jangan menonaktifkan ClamAV untuk melewati pemeriksaan kesiapan.

Setelah PR versi Sites masuk ke `main`, jalankan sekali sebagai root. Updater ini mengambil `workspace-app` dan `self-hosted` pada commit yang sama. Docker memakai Compose v2.17 atau lebih baru dengan BuildKit untuk membangun aset Sites dari source tersebut.

```bash
(
  set -eu
  git -C /opt/shockwave/repo fetch --no-tags origin refs/heads/main
  sw_script=$(mktemp)
  trap 'rm -f "$sw_script"' EXIT
  git -C /opt/shockwave/repo show FETCH_HEAD:self-hosted/deploy/debian13/shockwave-update > "$sw_script"
  bash -n "$sw_script"
  install -m 0755 "$sw_script" /usr/local/sbin/shockwave-update
)
# Setelah memeriksa CI/CodeQL/security gate dan mendapat persetujuan rilis:
systemctl start shockwave-update.service
journalctl -u shockwave-update.service -n 80 --no-pager
```

Untuk rilis manual yang sudah disetujui pada SHA tertentu, gunakan `/usr/local/sbin/shockwave-update --expect-revision SHA_40_KARAKTER` sebagai root. Jika main berubah, updater berhenti sebelum build dan perubahan container. Jadwal timer tidak berubah. Pastikan timer tidak berjalan bersamaan dengan pemasangan updater; lock updater melindungi proses deployment, bukan penggantian file installer.

Updater memeriksa `/api/health` dan kemudian `/api/ready` melalui frontend, menunggu kesiapan ClamAV paling lama lima menit. Scanner yang dinonaktifkan, respons tidak valid, dan kegagalan readiness tidak boleh menandai revisi baru sebagai berhasil. Jika kegagalan terjadi setelah container diganti, marker `pending` tetap ada; ini bukan rollback otomatis. Periksa log dan lakukan prosedur pemulihan bersama Infra. Jangan hapus marker atau nonaktifkan scanner hanya agar status hijau.

## 4. Buat konfigurasi produksi dan jalankan aplikasi

Langkah ini untuk instalasi pertama. Pertahankan password database yang ada jika server sudah punya data.

```bash
install -m 0600 /opt/shockwave/repo/self-hosted/deploy/production.env.example /etc/shockwave/production.env
sh -c 'sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 32)/" /etc/shockwave/production.env'
nano /etc/shockwave/production.env
```

Isi nilai ini di file. Biarkan password acak yang sudah dibuat.

```dotenv
WEB_BIND=127.0.0.1
WEB_PORT=8080
APP_ORIGIN=https://shockwave.example.com
APP_ORIGINS=
LAN_HTTP=false
```

Untuk Google SSO, isi `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, dan `GOOGLE_WORKSPACE_DOMAIN`. Di OAuth client Google daftarkan `https://shockwave.example.com/api/auth/google/callback` dan buat akun pengguna dengan email Google Workspace yang sama di Shockwave. OpenAI bisa diaktifkan lewat `OPENAI_API_KEY`. Biarkan konfigurasi SIMPRO kosong sampai endpoint dan formatnya dikonfirmasi.

Buat kunci backup sekali dan simpan salinannya di password manager perusahaan:

```bash
sh -c 'umask 077; set -C; openssl rand -hex 32 > /etc/shockwave/backup.passphrase'
systemctl daemon-reload
systemctl start shockwave-update.service
journalctl -u shockwave-update.service -n 80 --no-pager
cat /var/lib/shockwave/current
curl -fsS http://127.0.0.1:8080/api/health
```

Build dan unduhan pertama bisa memakan beberapa menit. Layanan menjalankan migrasi sebelum API dinyatakan sehat. Revisi yang berhasil dicatat pada `/var/lib/shockwave/current`.

## 5. Aktifkan HTTPS dan periksa dari dua jaringan

Jika Nginx ada di server Shockwave, gunakan konfigurasi contoh berikut:

```bash
install -m 0644 /opt/shockwave/repo/self-hosted/deploy/debian13/nginx-shockwave.conf /etc/nginx/sites-available/shockwave.conf
nano /etc/nginx/sites-available/shockwave.conf
ln -s /etc/nginx/sites-available/shockwave.conf /etc/nginx/sites-enabled/shockwave.conf
nginx -t
systemctl enable --now nginx
systemctl reload nginx
```

Sesuaikan hostname dan path sertifikat serta private key dengan milik perusahaan sebelum `nginx -t`. Buka port 443 dari jalur pengguna yang disetujui dan port 80 bila dipakai untuk redirect ke HTTPS. PostgreSQL, backend, dan OCR berada di jaringan Docker. Jika proxy perusahaan berada di mesin lain, bind `WEB_BIND` ke IP privat server dan batasi TCP 8080 agar hanya dapat diakses proxy tersebut. Atur proxy untuk mempertahankan Host, mengirim `X-Forwarded-Proto: https`, dan menerima request setidaknya 21 MB. Pakai opsi bind ini sejak langkah 4.

Dari LAN, lalu ulangi dari jaringan eksternal:

```bash
curl -fsS https://shockwave.example.com/api/health
```

## 6. Buat admin pertama dan uji dari browser

Jalankan blok ini di Bash pada server. Nilai password dibaca tanpa echo dan dikirim lewat stdin.

```bash
set +x
read -r -p 'Email admin: ' sw_email
read -r -p 'Nama admin: ' sw_name
read -r -s -p 'Password admin (minimal 12 karakter): ' sw_password
printf '\n'
sw_rev=$(cat /var/lib/shockwave/current)
printf '%s\n' "$sw_email" "$sw_name" "$sw_password" |
  env SHOCKWAVE_REVISION="$sw_rev" docker compose -p shockwave-sdd \
    --env-file /etc/shockwave/production.env \
    -f "/opt/shockwave/releases/$sw_rev/self-hosted/compose.production.yaml" \
    -f /etc/shockwave/compose.https.yaml exec -T backend sh -ec '
      IFS= read -r ADMIN_EMAIL
      IFS= read -r ADMIN_NAME
      IFS= read -r ADMIN_PASSWORD
      export ADMIN_EMAIL ADMIN_NAME ADMIN_PASSWORD
      exec node /app/backend/dist/create-admin.js
    '
unset sw_email sw_name sw_password sw_rev
```

Buka domain HTTPS dan masuk dengan akun tersebut. Buat pengguna Staff PMO dan Manajer PMO, tetapkan grup dan proyek, lalu cek akses masing-masing. Uji satu unggahan PDF dan tunggu hasil OCR. Bila Google SSO diaktifkan, lakukan login dengan akun perusahaan dan uji pendaftaran serta login passkey. Gunakan data uji sebelum memasukkan data operasional.

## 7. Aktifkan update Jumat pukul 17.00 WIB

Setelah uji login dan unggah berhasil:

```bash
systemd-analyze calendar 'Fri *-*-* 17:00:00 Asia/Jakarta'
systemctl daemon-reload
systemctl enable --now shockwave-update.timer
systemctl list-timers --all shockwave-update.timer
```

Timer berjalan setiap Jumat pukul 17.00 WIB, sama dengan 10.00 UTC. Jika server mati pada jam itu, pembaruan dilewati sampai Jumat berikutnya. Cek log atau mulai update manual menggunakan:

```bash
journalctl -u shockwave-update.service -n 100 --no-pager
systemctl start shockwave-update.service
```

Updater mengambil `main` yang sudah digabung di GitHub. Jika direktori `self-hosted` sama dengan revisi aktif, proses selesai tanpa mengganti container. Saat ada perubahan, updater membangun image dengan tag commit, lalu mencadangkan database dan dokumen dalam format terenkripsi sebelum mengganti container. Volume memakai nama proyek Compose yang sama sehingga data tetap dipakai. Saat mengganti container bisa terjadi jeda layanan singkat.

Backup berada di `/var/lib/shockwave/backups/`. Simpan salinan di media lain, catat kunci di password manager, dan atur retensi backup serta image bersama Infra. Backup memakai GPG dan dapat diverifikasi dengan `sha256sum -c SHA256SUMS` dari folder backup. Uji pemulihan di instance terpisah sebelum go-live.

## Jika update gagal

Periksa `journalctl` dan `/var/lib/shockwave/pending`. Kegagalan saat fetch, build atau backup terjadi sebelum container diganti. Jika gagal ketika startup atau health check, file `pending` menahan update berikutnya untuk pemeriksaan operator karena migrasi database mungkin sudah berlangsung. Catat revisi di `current` dan `pending`. Setelah penyebab ditangani, validasi kompatibilitas database dan aplikasi sebelum melepas penahan atau memulihkan backup. Untuk penghentian scheduler sementara gunakan `systemctl disable --now shockwave-update.timer`.
