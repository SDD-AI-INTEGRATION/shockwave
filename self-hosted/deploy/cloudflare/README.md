# Shockwave PMO dengan Cloudflare Quick Tunnel

Cloudflare menerbitkan URL sementara `https://nama-acak.trycloudflare.com`; domain dan akun Cloudflare tidak diperlukan. URL berubah saat tunnel dibuat ulang. Quick Tunnel ditujukan untuk testing dan development, mendukung maksimal 200 permintaan aktif, serta tidak mendukung Server-Sent Events. Siapa pun yang mengetahui URL dapat membuka aplikasi. [Dokumentasi Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

Kubernetes menjalankan `cloudflared` sebagai pod dan meneruskan traffic ke frontend Compose pada `http://host.docker.internal:8080`. Port aplikasi Windows tetap terikat ke `127.0.0.1`.

## Menjalankan tunnel

```powershell
Set-Location "$env:LOCALAPPDATA\ShockwavePMO"
kubectl --context docker-desktop apply -f .\deploy\cloudflare\cloudflared.yaml
kubectl --context docker-desktop -n shockwave-cloudflare rollout status deployment/cloudflared --timeout=120s
kubectl --context docker-desktop -n shockwave-cloudflare logs deployment/cloudflared --tail=40
```

Salin URL `trycloudflare.com` dari log. Supaya login dan cookie memakai origin HTTPS publik yang benar, ubah `.env` di `%LOCALAPPDATA%\ShockwavePMO`:

```dotenv
APP_ORIGIN=https://nama-acak.trycloudflare.com
APP_ORIGINS=
COOKIE_SECURE=true
LAN_HTTP=false
WEB_BIND=127.0.0.1
WEB_PORT=8080
```

Ganti hostname contoh dengan URL dari log. Terapkan tanpa membangun ulang image:

```powershell
docker compose -f compose.production.yaml up -d --no-build --wait backend frontend
```

Uji URL HTTPS dan login akun PMO yang sudah ada. Jika pod dibuat ulang, periksa URL baru lalu perbarui `APP_ORIGIN` di `.env` sebelum menerapkan ulang layanan.

## Status dan pengelolaan tunnel

```powershell
kubectl --context docker-desktop -n shockwave-cloudflare get deployment,pods
kubectl --context docker-desktop -n shockwave-cloudflare logs deployment/cloudflared --tail=60
kubectl --context docker-desktop -n shockwave-cloudflare scale deployment/cloudflared --replicas=0
kubectl --context docker-desktop -n shockwave-cloudflare scale deployment/cloudflared --replicas=1
```

Docker Compose, komputer, dan Kubernetes harus tetap berjalan. Jika URL menghasilkan `502`, periksa `/api/ready` dan log pod. Cloudflare memerlukan koneksi keluar port `7844` TCP atau UDP. [Pemecahan masalah Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/troubleshooting/)

## Kembali ke alamat lokal

Atur `APP_ORIGIN=http://localhost:8080`, `APP_ORIGINS=`, dan `COOKIE_SECURE=false` di `.env`. Jalankan kembali `docker compose -f compose.production.yaml up -d --no-build --wait backend frontend`.
