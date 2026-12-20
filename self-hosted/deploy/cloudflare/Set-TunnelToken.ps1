$ErrorActionPreference = 'Stop'
$kubeContext = 'docker-desktop'
$namespace = 'shockwave-cloudflare'

$secureToken = Read-Host 'Tempel token Cloudflare Tunnel (hanya nilai token)' -AsSecureString
$token = [Net.NetworkCredential]::new('', $secureToken).Password.Trim()
try {
    if ($token -notmatch '^eyJ[A-Za-z0-9+/=_-]+$') {
        throw 'Salin hanya nilai token dari dashboard Cloudflare, tanpa perintah Docker.'
    }

    $secret = @{
        apiVersion = 'v1'
        kind = 'Secret'
        metadata = @{ name = 'cloudflared-tunnel'; namespace = $namespace }
        type = 'Opaque'
        data = @{ token = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($token)) }
    } | ConvertTo-Json -Depth 4 -Compress

    $secret | kubectl --context $kubeContext apply --server-side --field-manager=shockwave-cloudflared -f -
    if ($LASTEXITCODE -ne 0) { throw 'Gagal menyimpan token di Kubernetes Secret.' }
} finally {
    Remove-Variable token, secret -ErrorAction SilentlyContinue
    $secureToken.Dispose()
}
