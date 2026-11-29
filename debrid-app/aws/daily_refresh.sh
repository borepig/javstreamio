#!/usr/bin/env bash
# Daily metadata refresh for JAVSTREAMIO.
#
# Runs every category's incremental scraper (hentai.tv, sehuatang forum 103
# + forum 107 / cat3), and when new titles land in the live SQLite it bumps the addon
# version (so Stremio refetches), commits, pushes, and redeploys to EC2.
# Meant to be run from the dev machine's crontab (07:00 daily).
set -uo pipefail

ROOT=/home/joe/Projects/JAVSTREAMIO
LOG="$ROOT/.daily_refresh.log"
SSH_KEY=/home/joe/.ssh/javstremio-key.pem
EC2="ssh -i $SSH_KEY ubuntu@184.196.196.42"
# Cron resolves bare `python3` to /usr/bin/python3 (system Python, no bs4).
# Pin the miniconda interpreter, which has bs4/beautifulsoup4 installed.
PYTHON=/home/joe/miniconda3/bin/python3

cd "$ROOT"
{
  echo "=== daily refresh $(date '+%F %T') ==="

  BEFORE=$($PYTHON addon/count_titles.py)

  echo "--- hnt: new series + new episodes (hentai.tv -> 'hentai') ---"
  $PYTHON addon/scrape_hentaitv.py --incremental

  echo "--- jav-censored / jav-uncensored / western / others (sehuatang forum 103) ---"
  $PYTHON addon/build_addon.py --scrape-sqlite

  echo "--- jav censored/uncensored no-subtitle (forum 37 + forum 36 typeid 672) ---"
  $PYTHON addon/scrape_nosub.py

  echo "--- korea / hongkong / western / japan / france / japan-photo / cat3-others (sehuatang forum 107) ---"
  $PYTHON addon/build_addon.py --scrape-hk

  AFTER=$($PYTHON addon/count_titles.py)
  ADDED=$((AFTER - BEFORE))
  echo "titles.sqlite rows: $BEFORE -> $AFTER ($ADDED new)"

  if [ "$ADDED" -le 0 ]; then
    echo "no new titles; skipping commit/deploy"
    exit 0
  fi

  # Bump the addon version so Stremio refetches catalogs.
  CUR=$(grep -oE 'ADDON_VERSION = "[0-9]+\.[0-9]+\.[0-9]+"' debrid-app/lib/version.js | grep -oE '[0-9]+\.[0-9]+\.[0-9]+')
  MAJ=${CUR%%.*}
  REST=${CUR#*.}
  MIN=${REST%%.*}
  PAT=${REST#*.}
  NEXT="$MAJ.$MIN.$((PAT + 1))"
  echo "bumping $CUR -> $NEXT"
  sed -i "s/ADDON_VERSION = \"$CUR\"/ADDON_VERSION = \"$NEXT\"/" debrid-app/lib/version.js
  sed -i "s/^VERSION = \"$CUR\"/VERSION = \"$NEXT\"/" addon/build_addon.py
  $PYTHON - "$CUR" "$NEXT" <<'PY'
import json, sys
cur, nxt = sys.argv[1], sys.argv[2]
p = "addon/manifest.json"
m = json.load(open(p))
m["version"] = nxt
m["description"] = f"Stremio JAV Database Addon {nxt}. This is only a metadata scraper."
json.dump(m, open(p, "w"), indent=2, ensure_ascii=False)
PY

  # Local DB is in WAL journal mode: fold the WAL into the base file so the
  # copy sent to EC2 actually contains the new writes.
  $PYTHON - <<'PY'
import sqlite3
con = sqlite3.connect("debrid-app/data/titles.sqlite")
print("wal_checkpoint:", con.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone())
con.close()
PY

  # titles.sqlite is over GitHub's 100MB limit. Committing it makes the
  # push fail, and the old `git reset --hard` then put the previous
  # database back on the server (NOW PRINTING covers included).
  git add data/forum-103-all.jsonl data/forum-107-all.jsonl \
          addon/build_addon.py addon/scrape_nosub.py addon/manifest.json debrid-app/lib/version.js \
          debrid-app/lib/addon-data.js debrid-app/app/page.js debrid-app/app/api/covers/route.js \
          debrid-app/aws/daily_refresh.sh addon/probe_posters.py tests/test_now_printing.py \
          tests/test_nosub_catalog.py
  git commit -m "daily: +$ADDED titles (hnt + JAV + cat3); bump $NEXT" || echo "nothing to commit"
  # Publish from origin/main. `git push origin main` also sends an older
  # local commit whose titles.sqlite is over GitHub's 100MB limit, so the
  # whole push is rejected and the server never gets the version bump.
  echo "--- EC2 deploy ---"
  git fetch origin
  rm -rf /tmp/jav-publish
  git worktree add --detach /tmp/jav-publish origin/main
  git archive HEAD data/forum-103-all.jsonl data/forum-107-all.jsonl \
      addon/build_addon.py addon/scrape_nosub.py addon/manifest.json debrid-app/lib/version.js \
      debrid-app/lib/addon-data.js debrid-app/app/page.js debrid-app/app/api/covers/route.js \
      debrid-app/aws/daily_refresh.sh addon/probe_posters.py tests/test_now_printing.py \
      tests/test_nosub_catalog.py \
    | tar -C /tmp/jav-publish -x
  git -C /tmp/jav-publish add data/forum-103-all.jsonl data/forum-107-all.jsonl \
      addon/build_addon.py addon/scrape_nosub.py addon/manifest.json debrid-app/lib/version.js \
      debrid-app/lib/addon-data.js debrid-app/app/page.js debrid-app/app/api/covers/route.js \
      debrid-app/aws/daily_refresh.sh addon/probe_posters.py tests/test_now_printing.py \
      tests/test_nosub_catalog.py
  if git -C /tmp/jav-publish diff --cached --quiet; then
    echo "nothing to publish"
  elif git -C /tmp/jav-publish commit -m "daily: +$ADDED titles (hnt + JAV + cat3); bump $NEXT" \
      && git -C /tmp/jav-publish push origin HEAD:main; then
    $EC2 "cd /opt/javstreamio && git fetch origin && git pull --ff-only origin main && DOMAIN=javstremio.ddns.net sudo bash ./debrid-app/aws/deploy.sh"
  else
    echo "push failed; leaving the server checkout in place"
  fi
  git worktree remove --force /tmp/jav-publish || true
  echo "--- copy titles.sqlite (not via git) ---"
  scp -i "$SSH_KEY" -o StrictHostKeyChecking=yes debrid-app/data/titles.sqlite ubuntu@184.196.196.42:/tmp/titles.sqlite
  $EC2 "sudo pm2 stop javstreamio-debrid && sudo rm -f /opt/javstreamio/debrid-app/data/titles.sqlite-wal /opt/javstreamio/debrid-app/data/titles.sqlite-shm && sudo mv /tmp/titles.sqlite /opt/javstreamio/debrid-app/data/titles.sqlite && cd /opt/javstreamio/debrid-app && sudo pm2 start aws/pm2.ecosystem.json"
  echo "=== done: $ADDED new titles live at https://javstremio.ddns.net (version $NEXT) ==="
} 2>&1 | tee -a "$LOG"
