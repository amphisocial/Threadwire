#!/usr/bin/env bash
# Redeploy for the monorepo layout (apps/{home,delivery,workforce,requirements,doc}).
# Backend unchanged (systemd threadwire-api). Front-ends are independent app
# folders sharing install via npm workspaces; each is served by PM2.
#
#   bash ~/threadwire-app/redeploy-multi.sh            # backend + all apps
#   bash ~/threadwire-app/redeploy-multi.sh workforce  # ONE product only
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
APP=/opt/threadwire
ENVFILE="$APP/backend/.env"
ONLY="${1:-all}"   # all | home | delivery | workforce | requirements | doc

if [ "$ONLY" = "all" ]; then
  echo "== backend =="
  sudo cp -r "$SRC/backend/app/." "$APP/backend/app/"
  sudo cp "$SRC/backend/requirements.txt" "$APP/backend/"
  sudo chown -R ec2-user:ec2-user "$APP/backend"
  "$APP/backend/.venv/bin/pip" install -q -r "$APP/backend/requirements.txt"

  echo "== migrations (idempotent) =="
  DBURL="$(grep -E '^DATABASE_URL=' "$ENVFILE" | cut -d= -f2-)"
  for m in "$SRC"/db/migrations/*.sql; do
    echo "  applying $(basename "$m")"; psql "$DBURL" -f "$m" >/dev/null
  done

  echo "== restart api =="
  sudo systemctl restart threadwire-api
  # The API takes a few seconds to come up; wait up to 60 seconds for it.
  echo -n "  health: "
  for i in $(seq 1 30); do
    if curl -sf localhost:8000/api/health; then echo; break; fi
    if [ "$i" = 30 ]; then echo "API did not answer after 60 seconds"; exit 1; fi
    sleep 2
  done
fi

echo "== frontend source (apps + root workspace) =="
sudo cp -r "$SRC/apps/." "$APP/apps/"
sudo cp "$SRC/package.json" "$APP/package.json"
sudo cp "$SRC/ecosystem.config.js" "$APP/ecosystem.config.js"
sudo cp "$SRC/static-server.js" "$APP/static-server.js"
sudo chown -R ec2-user:ec2-user "$APP/apps" "$APP/package.json" "$APP/ecosystem.config.js" "$APP/static-server.js"

cd "$APP"
export NODE_OPTIONS=--max-old-space-size=900
# Node's io_uring file reads hang in this server's kernel: the build stops
# with its io_uring thread stuck in the kernel and never finishes (seen on
# Dec 20 and Jan 2). Use the ordinary thread-pool file reads instead.
export UV_USE_IO_URING=0
npm install --no-audit --no-fund   # workspace-aware; hoists shared deps

# startOrRestart: starts services on first run, restarts them thereafter.
if [ "$ONLY" = "all" ]; then
  npm run build --workspaces
  pm2 startOrRestart "$APP/ecosystem.config.js"
elif [ "$ONLY" = "doc" ]; then
  npm run build -w @threadwire/doc
  pm2 startOrRestart "$APP/ecosystem.config.js" --only tw-doc,tw-doc-api
else
  npm run build -w "@threadwire/$ONLY"
  pm2 startOrRestart "$APP/ecosystem.config.js" --only "tw-$ONLY"
fi

pm2 save

# doc.threadwire.ai: adds its own nginx file once (never edits the existing
# threadwire one) and asks certbot for its certificate once DNS points here.
# A problem here is reported but doesn't fail the rest of the deploy.
if [ "$ONLY" = "all" ] || [ "$ONLY" = "doc" ]; then
  echo "== doc.threadwire.ai =="
  bash "$SRC/deploy/setup-doc-subdomain.sh" || echo "  WARNING: doc.threadwire.ai setup didn't finish; see the lines above."
fi
echo "== done — hard-refresh the affected host(s) =="
