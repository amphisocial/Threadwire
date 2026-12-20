#!/usr/bin/env bash
# One-time setup for doc.threadwire.ai, run by redeploy-multi.sh.
#
# What it touches, and nothing else:
#   - adds ONE new nginx file for doc.threadwire.ai (never edits the existing
#     threadwire nginx file, /opt/threadwire, or any other site)
#   - reloads nginx only if `nginx -t` passes; if it fails, the new file is
#     removed again so nginx keeps running exactly as before
#   - asks certbot for a doc.threadwire.ai certificate once DNS for
#     doc.threadwire.ai points at this server
#   - creates the vault folder ~/threadwire-doc-data (owner-only access)
#
# Safe to run on every deploy: each step is skipped once it's done.
set -uo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
HOST=doc.threadwire.ai
CONF_SRC="$SRC/deploy/nginx-doc.conf"

mkdir -p "$HOME/threadwire-doc-data" && chmod 700 "$HOME/threadwire-doc-data"

# Where this server's nginx reads site files from.
if grep -qs "sites-enabled" /etc/nginx/nginx.conf && [ -d /etc/nginx/sites-enabled ]; then
  TARGET=/etc/nginx/sites-available/threadwire-doc
  LINK=/etc/nginx/sites-enabled/threadwire-doc
else
  TARGET=/etc/nginx/conf.d/threadwire-doc.conf
  LINK=""
fi

if ! command -v nginx >/dev/null 2>&1; then
  echo "  nginx isn't installed here; skipping $HOST."
  exit 0
fi

# Another file already serving this name? Then leave nginx alone.
if sudo grep -rqs --exclude="$(basename "$TARGET")" "server_name[^;]*\b$HOST\b" /etc/nginx/; then
  echo "  $HOST is already set up in another nginx file; leaving nginx as it is."
elif [ -f "$TARGET" ]; then
  echo "  nginx file for $HOST is already installed ($TARGET)."
else
  echo "  adding $TARGET"
  sudo cp "$CONF_SRC" "$TARGET"
  [ -n "$LINK" ] && sudo ln -sf "$TARGET" "$LINK"
  if sudo nginx -t; then
    sudo systemctl reload nginx
    echo "  nginx reloaded with $HOST"
  else
    echo "  nginx -t failed; removing the new file so nginx stays as it was."
    [ -n "$LINK" ] && sudo rm -f "$LINK"
    sudo rm -f "$TARGET"
    exit 1
  fi
fi

# HTTPS, once DNS for doc.threadwire.ai points at this server.
if sudo test -d "/etc/letsencrypt/live/$HOST"; then
  echo "  certificate for $HOST already exists."
  exit 0
fi
MYIP="$(curl -s --max-time 5 https://checkip.amazonaws.com || true)"
DNSIP="$(getent ahostsv4 "$HOST" | awk 'NR==1{print $1}')"
if [ -z "$DNSIP" ]; then
  [ -n "$MYIP" ] || MYIP="this server's public IP"
  echo "  DNS for $HOST doesn't resolve yet. Add an A record:  $HOST  ->  $MYIP"
  echo "  (or a wildcard *.threadwire.ai record), then redeploy doc to get HTTPS."
  exit 0
fi
if [ -n "$MYIP" ] && [ "$DNSIP" != "$MYIP" ]; then
  echo "  $HOST points at $DNSIP, but this server is $MYIP. Fix the A record, then redeploy doc."
  exit 0
fi
if ! command -v certbot >/dev/null 2>&1; then
  echo "  certbot isn't installed; install it (sudo dnf install -y certbot python3-certbot-nginx) and redeploy doc."
  exit 0
fi
sudo certbot --nginx -d "$HOST" --non-interactive --redirect --keep-until-expiring \
  && echo "  HTTPS is on for $HOST" \
  || { echo "  certbot didn't finish for $HOST; the site still works over HTTP."; exit 1; }
