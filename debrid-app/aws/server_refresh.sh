#!/usr/bin/env bash
# Daily metadata refresh, run ON the EC2 server (cron as ubuntu).
#
# Scrapes every source straight into the live SQLite
# (/opt/javstreamio/debrid-app/data/titles.sqlite), fills genres for new JAV
# titles from JavBus, and bumps data/addon-version.txt so Stremio refetches.
# Nothing is committed or deployed: the running app reads the same file, so
# new titles appear as soon as the SQLite writes land.
#
# Install:  crontab -e  ->  0 22 * * * /opt/javstreamio/debrid-app/aws/server_refresh.sh
set -uo pipefail

ROOT=/opt/javstreamio
PYTHON=${PYTHON:-$HOME/venv/bin/python}
LOG=${LOG:-$HOME/refresh.log}
DB="$ROOT/debrid-app/data/titles.sqlite"
VERSION_FILE="$ROOT/debrid-app/data/addon-version.txt"
BACKUPS=$HOME/backups

exec 9>/tmp/javstreamio-refresh.lock
if ! flock -n 9; then
  echo "refresh already running; exiting" >>"$LOG"
  exit 0
fi

cd "$ROOT"
export PYTHONUNBUFFERED=1
# sehuatang is behind Cloudflare, which blocks headless Chromium from the EC2
# IP. Run a real (headed) Chromium inside a virtual display instead.
export SCRAPE_HEADED=1
XVFB="xvfb-run -a"
{
  echo "=== server refresh $(date -u '+%F %T') UTC ==="

  # One rolling backup per day (keep 3) before touching the live DB.
  mkdir -p "$BACKUPS"
  $PYTHON - "$DB" "$BACKUPS/titles-$(date -u +%Y%m%d).sqlite" <<'PY'
import sqlite3, sys
src = sqlite3.connect(sys.argv[1])
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
dst.close(); src.close()
print("backup ->", sys.argv[2])
PY
  ls -1t "$BACKUPS"/titles-*.sqlite 2>/dev/null | tail -n +4 | xargs -r rm -f

  BEFORE=$($PYTHON addon/count_titles.py "$DB")

  step() {
    local label=$1
    shift
    echo "--- $label ---"
    timeout 2h "$@" || echo "!! $label exited with $?"
  }

  step "hentai.tv new series + episodes" $XVFB $PYTHON addon/scrape_hentaitv.py --incremental
  step "sehuatang forum 103 (censored / uncensored / western / others)" $XVFB $PYTHON addon/build_addon.py --scrape-sqlite
  step "sehuatang no-subtitle (forum 37 + forum 36 typeid 672)" $XVFB $PYTHON addon/scrape_nosub.py
  step "sehuatang forum 107 (korea / hongkong / japan / cat3)" $XVFB $PYTHON addon/build_addon.py --scrape-hk
  step "JavBus genres for new JAV titles" $PYTHON addon/build_addon.py --javbus --limit 1500

  AFTER=$($PYTHON addon/count_titles.py "$DB")
  ADDED=$((AFTER - BEFORE))
  echo "titles.sqlite rows: $BEFORE -> $AFTER ($ADDED new)"

  if [ "$ADDED" -gt 0 ]; then
    CUR=$(cat "$VERSION_FILE" 2>/dev/null || true)
    BASE=$(grep -oE 'ADDON_VERSION = "[0-9]+\.[0-9]+\.[0-9]+"' debrid-app/lib/version.js | grep -oE '[0-9]+\.[0-9]+\.[0-9]+')
    NEXT=$($PYTHON - "$BASE" "${CUR:-}" <<'PY'
import sys
def parse(v):
    try:
        a, b, c = (int(x) for x in v.strip().split("."))
        return (a, b, c)
    except Exception:
        return None
base, cur = parse(sys.argv[1]), parse(sys.argv[2])
top = max(x for x in (base, cur) if x)
print("%d.%d.%d" % (top[0], top[1], top[2] + 1))
PY
)
    echo "$NEXT" >"$VERSION_FILE"
    echo "addon version -> $NEXT (served via data/addon-version.txt)"
  else
    echo "no new titles; version unchanged"
  fi
  echo "=== done $(date -u '+%F %T') UTC ==="
} >>"$LOG" 2>&1
