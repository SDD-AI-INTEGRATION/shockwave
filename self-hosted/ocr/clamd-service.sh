#!/bin/sh
set -eu
# The packaged Debian configuration may include a local socket or daemonize.
cat > /tmp/shockwave-clamd.conf <<'CONF'
Foreground yes
TCPSocket 3310
DatabaseDirectory /var/lib/clamav
StreamMaxLength 32M
MaxThreads 2
LogTime yes
CONF
cat > /tmp/shockwave-freshclam.conf <<'CONF'
DatabaseDirectory /var/lib/clamav
Checks 12
CONF
if [ -n "${CLAMAV_MIRROR:-}" ]; then
  printf 'PrivateMirror %s\n' "$CLAMAV_MIRROR" >> /tmp/shockwave-freshclam.conf
else
  echo 'DatabaseMirror database.clamav.net' >> /tmp/shockwave-freshclam.conf
fi
if ! ls /var/lib/clamav/daily.c?d >/dev/null 2>&1; then
  freshclam --config-file=/tmp/shockwave-freshclam.conf
fi
freshclam --daemon --config-file=/tmp/shockwave-freshclam.conf
exec clamd --config-file=/tmp/shockwave-clamd.conf
