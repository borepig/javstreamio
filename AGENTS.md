# JAVSTREAMIO agent notes

## Stremio `/meta` response shape (do not regress)

Stremio Web "No metadata was found!" / "No videos found for this meta!" after a
catalog click means `/meta/{type}/{id}.json` did not deserialize as
`ResourceResponse.Meta`. Catalog can still work.

**Correct** (what Cinemeta and stremio-core expect):

```json
{ "meta": { "id": "jav:WAAA-629", "type": "movie", "name": "..." } }
```

**Wrong** (both fail; both were shipped):

```json
{ "id": "jav:WAAA-629", "type": "movie", "name": "..." }
{ "meta": [ { "id": "jav:WAAA-629", "type": "movie" } ] }
```

- Catalog: `{ "metas": [ ... ] }` (array).
- Meta: `{ "meta": { ... } }` (**object**, not array).
- Stream: `{ "streams": [ ... ] }` (array).
- Do not copy `protocol.md`'s `/meta` example that wraps `meta` in an array.
  Ground truth is a live Cinemeta response, e.g.
  `https://v3-cinemeta.strem.io/meta/movie/tt1254207.json`.
- Movies should set `meta.behaviorHints.defaultVideoId` to the same id so
  Stremio Web does not fall back to Season 0 / Episode 1.
- `released` MUST be RFC3339 (`2026-05-06T00:00:00.000Z`), not a date-only
  string. stremio-core parses it as `DateTime`; `2026-05-06` fails and the
  client still shows "No metadata was found!" even when `{ "meta": ... }`
  wrapping is correct. Catalog items omit `released`, which is why the
  board works and the detail page does not.
- Builder: `addon/build_addon.py` `as_meta_resource()`.
- Proxy: `debrid-app/lib/addon-data.js` `normalizeMetaBody()`.
- Regression: `python3 tests/test_meta_protocol.py`.
- After a protocol change, bump `addon/manifest.json` version so Stremio refetches.
- Poster URLs from `tu.djhdhs.us` are Cloudflare-hotlink-protected (403 without
  `Referer: https://sehuatang.org/`). Do not send those to Stremio. Use public
  DMM covers instead (`dmm_poster()` / `dmmPoster()`): catalog `poster` is
  `{code}ps.jpg`, detail `background` is `{code}pl.jpg`. JavDB covers on
  `jdbstatic.com` are the fallback when there is no DMM code. The Vercel
  proxy rewrites leftover forum posters to those public hosts so Stremio
  fetches images directly and the Vercel site does not store or host covers.
  Catalogs are `jav-censored`, `jav-uncensored`, `western`, and `others`.
  JAV `/meta` descriptions come from JavDB cache (cast, genres, maker, runtime,
  rating) plus jav321 official titles and the forum blurb. Do not apply JavDB
  rows whose 番號 does not match the title number.
- `/stream` with `?service=torbox&token=` must POST the magnet to Torbox
  `createtorrent` (multipart), keep `torrent_id` on `DUPLICATE_ITEM` / `mylist`,
  and return a `/play?service=torbox&token=&torrent_id=&file_id=` URL. `/play`
  GETs `requestdl` **without** `redirect`/`zip_link`, then **302**s to the CDN
  file URL. Do not give Stremio `requestdl?redirect=true` (307) or a zip — the
  player will not start the video. `/play` HEAD must not resolve Torbox (200
  video/mp4 only) or the second title 502s before GET. `bingeGroup` is per
  infoHash. On `ACTIVE_LIMIT`, pause a seeding/active torrent and retry create.
- Real-Debrid uses `https://api.real-debrid.com/rest/1.0` with form-urlencoded
  `addMagnet` → `selectFiles` → `unrestrict/link`, then the `download` field
  (not `link`). `/play` 302s that URL. Instant-availability is gone; do not call it.
- AllDebrid: `POST /v4/magnet/upload` (`magnets[]`) → `/v4.1/magnet/status` until
  Ready → `/v4/magnet/files` → `/v4/link/unlock`. Bearer token, not `/v4/magnet`.
- Premiumize: `/play` calls `POST /api/transfer/directdl?apikey=&src=magnet`.
- Debrid-Link: `POST /api/v2/seedbox/add` then `/seedbox/list` `downloadUrl`.
- Stream rows: `name` is the left badge (`Torbox\n5.19G`), `description` is the
  right detail. Torrent fallback MUST be `{ infoHash }` — never `{ url: "magnet:..." }`.
  Stremio Web cannot play magnets; stremio-core drops non-http `url` values.

## Live SQLite JavDB enrich (Qwen: do this next)

The live addon is **SQLite**, not the static `addon/meta/*.json` files.
Stremio reads `debrid-app/data/titles.sqlite` on Vercel
(`https://javstremio.vercel.app`). Catalog order is `posted_at DESC`
(newest first). Do **not** rebuild or re-sort so old titles appear first.

### Job (resume-safe)

```bash
# cache only (no network)
python3 addon/build_addon.py --enrich-sqlite --no-javdb

# missing JAV titles, newest first, writes each row as it succeeds
JAVDB_DELAY=2.5 python3 addon/build_addon.py --enrich-sqlite
```

Optional browser cookie if 403 continues:
`JAVDB_COOKIE='over18=1; locale=en; <paste cf_clearance from a real javdb.com session>'`.

- `--enrich-sqlite` updates live SQLite in place. Skip rows that already have
  `genres`. Merge forum actress + JavDB cast (do not replace and drop 宝生みさと).
- Do **not** run `--sqlite-only` for this job. That rebuilds from scrape and
  can drop poster-probe flags (`dmm_missing` / `fourhoi_missing`).
- `--no-javdb` still **applies** `addon/.javdb_cache.json`. It only skips network.
- On HTTP 403/429 use **exponential backoff** (15s, 30s, 60s, … cap 300s) and
  keep fetching. Do **not** abort the job. A 200 resets the streak. A title
  that still fails is skipped; the next title continues. Failed titles are
  not cached, so a later resume retries them.
- After a useful batch: bump `0.4.39` → next in `addon/build_addon.py`,
  `addon/manifest.json`, `debrid-app/lib/version.js`, then
  `cd debrid-app && npx vercel --prod --yes`. Local fills are invisible until
  that deploy.

### State as of 2026-10-31 (0.4.39 live)

- SQLite: 41,458 titles (34,054 censored / 2,600 uncensored / 1,943 western /
  2,861 others).
- JAV with genres after cache apply: **25,998 / 36,654**. Missing ~**10,656**.
- Cache apply wrote 26,028 rows; forum-cast merge restored 15,144 actress names.
- Network pass then wrote **~75** more locally (last success `jav:ssis-181`)
  and was paused on a JavDB 403 streak (`soe-*`). Those 75 are **not** on
  Vercel yet — deploy after you have more, or deploy now to ship them.
- Cache: `addon/.javdb_cache.json` (~28k). jav321 cache is small; do not
  depend on it.
- Live catalog first page must stay JUR-093, IPZZ-948, IPZZ-920, …
- Prove: `python3 tests/test_meta_protocol.py` and
  `cd debrid-app && node --test lib/addon-data.test.js lib/titles-db.test.js`.
- Live check: `/manifest.json` version, `/catalog/movie/jav-censored.json`
  first ids, `/meta/movie/jav:JUR-093.json` still has 宝生みさと + genres.

## Daily refresh runs on the server (2026-12-01)

EC2 (`t3.small`, 30 GB) runs `debrid-app/aws/server_refresh.sh` from the ubuntu
crontab at 22:00 UTC. It scrapes hentai.tv, sehuatang forums 103 / 107 and the
no-subtitle forums straight into the live `debrid-app/data/titles.sqlite`, then
fills JavBus genres and bumps `debrid-app/data/addon-version.txt` (served by
`effectiveAddonVersion()` in `addon-data.js`). No git push or deploy is needed.

- sehuatang blocks headless Chromium from the EC2 IP, so scrapers run headed
  under `xvfb-run` with `SCRAPE_HEADED=1` (`scrape.py`).
- Log: `~/refresh.log` on the server. Daily DB backups: `~/backups/` (keep 3).
- Do not run `daily_refresh.sh` locally any more (its cron was removed); it would
  overwrite the server DB with a stale copy.
- `data/keys.sqlite` (paid keys) lives only on the server. Never copy it over.
