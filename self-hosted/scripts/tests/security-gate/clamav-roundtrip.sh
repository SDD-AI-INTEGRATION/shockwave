#!/usr/bin/env bash
# Synthetic signatures only. The production daemon still uses freshclam.
set -Eeuo pipefail
[[ "${CI:-}" == true && "${COMPOSE_PROJECT_NAME:-}" == sw-capacity ]] || {
  echo 'Refusing non-capacity deployment' >&2; exit 1;
}
container=sw-capacity-clamav-fixture
cleanup() { docker rm -f "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker compose run -d --no-deps --use-aliases --name "$container" clamav sh -ec '
  mkdir -p /tmp/sw-signatures
  marker="Shockwave CI harmless signature marker -- not malicious."
  printf "%s" "$marker" > /tmp/sw-marker
  hash=$(md5sum /tmp/sw-marker | cut -d" " -f1)
  size=$(wc -c < /tmp/sw-marker)
  printf "%s:%d:Shockwave.CI.Synthetic\n" "$hash" "$size" > /tmp/sw-signatures/fixture.hdb
  printf "%s\n" "Foreground yes" "TCPSocket 3310" "TCPAddr 0.0.0.0" "DatabaseDirectory /tmp/sw-signatures" "StreamMaxLength 32M" "MaxThreads 2" > /tmp/sw-clamd.conf
  exec clamd --config-file=/tmp/sw-clamd.conf
'
docker compose exec -T -e CLAMAV_ENABLED=true ocr python - <<'PY'
from pathlib import Path
from tempfile import TemporaryDirectory
import time
from worker import check_file, ScannerUnavailable
with TemporaryDirectory() as directory:
    clean = Path(directory) / 'clean.txt'
    flagged = Path(directory) / 'fixture.txt'
    clean.write_bytes(b'An ordinary synthetic file for the Shockwave CI scanner.')
    flagged.write_bytes(b'Shockwave CI harmless signature marker -- not malicious.')
    for attempt in range(60):
        try:
            assert check_file(clean) is True, 'Clean fixture incorrectly flagged'
            assert check_file(flagged) is False, 'Synthetic signature was not detected'
            break
        except ScannerUnavailable:
            if attempt == 59:
                raise
            time.sleep(1)
    print('OCR worker accepted clean input and rejected a synthetic signature via INSTREAM')
PY
