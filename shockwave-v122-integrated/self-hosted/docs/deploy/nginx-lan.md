# nginx host pada SDD

Letakkan zona di konteks `http` dan gunakan alamat klien yang terhubung ke nginx sebagai kunci. Contoh ini mengasumsikan IP 10.12.6.50 menerima koneksi langsung dan frontend hanya dipublikasikan di loopback.

```nginx
limit_req_zone $binary_remote_addr zone=shock_api:10m rate=30r/s;
limit_conn_zone $binary_remote_addr zone=shock_conn:10m;

server {
    listen 80;
    server_name 10.12.6.50;
    return 308 https://10.12.6.50$request_uri;
}
server {
    listen 443 ssl;
    server_name 10.12.6.50;
    # Pertahankan ssl_certificate dan ssl_certificate_key milik host ini.
    client_max_body_size 25m;
    client_body_timeout 60s;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy same-origin always;
    limit_conn shock_conn 80;
    limit_req_status 429;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
        limit_req zone=shock_api burst=120 nodelay;
    }
}
```

CSP dikirim frontend. Terapkan HSTS untuk nama domain setelah seluruh klien mempercayai sertifikat dan HTTPS telah diuji. Mulai dengan `add_header Strict-Transport-Security "max-age=300" always;` dan perpanjang sesuai kebijakan Infra. Browser tidak menerapkan HSTS pada literal IP. Uji `nginx -t` sebelum reload. Rollback nginx dengan mengembalikan konfigurasi sebelumnya lalu uji syntax dan reload.
