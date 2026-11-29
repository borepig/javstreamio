import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { FREE_CATALOG_SIZE, canBrowseFree, isInFreeSet, openTitlesDb, queryCatalog, querySeriesList, querySeriesMeta, queryTitle, searchText, seriesDisplayName } from "./titles-db.js";

function createTitlesSchema(db) {
  db.exec(`
    CREATE TABLE titles (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      release_info TEXT DEFAULT '',
      released TEXT DEFAULT '',
      runtime TEXT DEFAULT '',
      poster TEXT DEFAULT '',
      background TEXT DEFAULT '',
      forum_poster TEXT DEFAULT '',
      dmm_missing INTEGER DEFAULT 0,
      fourhoi_missing INTEGER DEFAULT 0,
      cast_json TEXT DEFAULT '[]',
      genres_json TEXT DEFAULT '[]',
      director TEXT DEFAULT '',
      imdb_rating TEXT DEFAULT '',
      info_hash TEXT DEFAULT '',
      magnet TEXT DEFAULT '',
      posted_at TEXT DEFAULT '',
      search_text TEXT DEFAULT ''
    );
  `);
}

function memoryDb() {
  const db = new DatabaseSync(":memory:");
  createTitlesSchema(db);
  const insert = db.prepare(`
    INSERT INTO titles (id, category, name, description, cast_json, genres_json, info_hash, posted_at, search_text)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  // JUR-093: enriched (JavDB meta) — genres present → meta-first group.
  insert.run("jav:JUR-093", "jav-censored", "JUR-093 無名の原石妻", "JavDB meta", '["宝生みさと"]', '["AV","Romance"]', "aaa", "2026-09-23", searchText({
    id: "jav:JUR-093",
    name: "JUR-093 無名の原石妻",
    cast: ["宝生みさと"],
  }));
  // WAAA-629: no genres, no description → back of the catalog.
  insert.run("jav:WAAA-629", "jav-censored", "WAAA-629 something", "", '["田中"]', "[]", "bbb", "2026-08-01", searchText({
    id: "jav:WAAA-629",
    name: "WAAA-629 something",
    cast: ["田中"],
  }));
  // ABF-389: has a description (no genres) → counts as meta.
  insert.run("jav:ABF-389", "jav-censored", "ABF-389 prestige", "Prestige meta", "[]", "[]", "ccc", "2026-07-01", searchText({
    id: "jav:ABF-389",
    name: "ABF-389 prestige",
    cast: [],
  }));
  insert.run("jav:thread-1", "western", "Innocent High", "", '["Cadence Carter"]', "[]", "ddd", "2026-10-29", searchText({
    id: "jav:thread-1",
    name: "Innocent High",
    cast: ["Cadence Carter"],
  }));
  return openTitlesDb(db);
}

test("searchText folds codes so WAAA 629 matches WAAA-629", () => {
  const text = searchText({ id: "jav:WAAA-629", name: "WAAA-629 title", cast: ["田中"] });
  assert.match(text, /waaa-629/);
  assert.match(text, /waaa629/);
  assert.match(text, /田中/);
});

test("japan-photo is ordered by movie number, newest first", () => {
  const db = memoryDb();
  const insert = db.prepare(`
    INSERT INTO titles (id, category, name, posted_at, search_text)
    VALUES (?, 'japan-photo', ?, ?, '')
  `);
  // Older code posted later on the forum. Number order must still win.
  insert.run("hk:cat3-old", "REBD-472 Noa", "2026-11-20");
  insert.run("hk:cat3-new", "REBD-473 Karen", "2020-01-01");
  insert.run("hk:cat3-top", "REBD-902 Akane", "");
  insert.run("hk:cat3-shop", "TSBS-81022 間宮夕貴", "2026-11-01");
  insert.run("hk:cat3-plain", "銀白色的青春", "2026-11-16");
  const ids = queryCatalog(db, { catalogId: "japan-photo", page: 10 }).map((row) => row.id);
  assert.deepEqual(ids, [
    "hk:cat3-top",
    "hk:cat3-new",
    "hk:cat3-old",
    "hk:cat3-shop",
    "hk:cat3-plain",
  ]);
});

test("japan lists sehuatang covers before generated cards", () => {
  const db = memoryDb();
  const insert = db.prepare(`
    INSERT INTO titles (id, category, name, poster, forum_poster, posted_at, search_text)
    VALUES (?, 'japan', ?, ?, ?, ?, '')
  `);
  insert.run("hk:cat3-ai", "生成", "https://javstremio.ddns.net/posters/japancat3/hk:cat3-ai.jpg", "", "2026-11-20");
  insert.run("hk:cat3-dead", "花俏处女", "https://javstremio.ddns.net/posters/japancat3/hk:cat3-dead.jpg", "https://img6.uploadhouse.com/a.jpg", "2026-11-28");
  insert.run("hk:cat3-real", "夜又临", "https://javstremio.ddns.net/posters/japancat3/hk:cat3-real.jpg", "https://www.imgccc.com/a.jpg", "2026-06-01");
  insert.run("hk:cat3-newer", "纯真时代", "https://javstremio.ddns.net/posters/japancat3/hk:cat3-newer.jpg", "https://b23.pid505st.cc/a.png", "2026-11-01");
  const ids = queryCatalog(db, { catalogId: "japan", page: 10 }).map((row) => row.id);
  assert.deepEqual(ids, ["hk:cat3-newer", "hk:cat3-real", "hk:cat3-dead", "hk:cat3-ai"]);
});

test("korea lists sehuatang covers before generated cards", () => {
  const db = memoryDb();
  const insert = db.prepare(`
    INSERT INTO titles (id, category, name, poster, forum_poster, posted_at, search_text)
    VALUES (?, 'korea', ?, ?, ?, ?, '')
  `);
  insert.run("hk:cat3-ai", "生成", "https://javstremio.ddns.net/posters/hkcat3/hk:cat3-ai.jpg", "", "2026-11-20");
  insert.run("hk:cat3-dead", "新员工", "https://javstremio.ddns.net/posters/hkcat3/hk:cat3-dead.jpg", "https://b23.07pbc.cc/a.jpg", "2026-11-28");
  insert.run("hk:cat3-real", "下女", "https://b23.pid505st.cc/a.png", "https://b23.pid505st.cc/a.png", "2026-06-01");
  const ids = queryCatalog(db, { catalogId: "korea", page: 10 }).map((row) => row.id);
  assert.deepEqual(ids, ["hk:cat3-real", "hk:cat3-dead", "hk:cat3-ai"]);
});

test("a niupic link is not a real cover", () => {
  const db = memoryDb();
  const insert = db.prepare(`
    INSERT INTO titles (id, category, name, forum_poster, posted_at, search_text)
    VALUES (?, 'korea', ?, ?, ?, '')
  `);
  insert.run("hk:cat3-niu", "谎言 [AVI/1G]", "http://i.niupic.com/images/2017/08/30/2vEWUf.jpg", "2026-11-28");
  insert.run("hk:cat3-real", "谎言 [MP4/1.2G]", "https://b23.pid505st.cc/a.png", "2026-06-01");
  insert.run("hk:cat3-other", "下女", "https://www.imgccc.com/a.jpg", "2026-05-01");
  assert.deepEqual(
    queryCatalog(db, { catalogId: "korea", page: 10 }).map((row) => row.id),
    ["hk:cat3-real", "hk:cat3-other"],
  );
});

test("france and cat3-others list real covers first and keep one name", () => {
  const db = memoryDb();
  const insert = db.prepare(`
    INSERT INTO titles (id, category, name, forum_poster, posted_at, search_text)
    VALUES (?, ?, ?, ?, ?, '')
  `);
  insert.run("hk:cat3-fr-ai", "france", "生成", "", "2026-05-01");
  insert.run("hk:cat3-fr-dead", "france", "死链", "https://img6.uploadhouse.com/a.jpg", "2026-11-27");
  insert.run("hk:cat3-fr-real", "france", "真封面", "https://upload.cc/a.jpg", "2026-06-01");
  insert.run("hk:cat3-fr-dup", "france", "真封面 [MKV/3GB]", "https://b23.07pbc.cc/a.jpg", "2026-11-01");
  insert.run("hk:cat3-ot-real", "cat3-others", "其他", "https://www.imgccc.com/a.jpg", "2026-05-01");
  insert.run("hk:cat3-ot-ai", "cat3-others", "卡片", "", "2026-11-20");
  assert.deepEqual(
    queryCatalog(db, { catalogId: "france", page: 10 }).map((row) => row.id),
    ["hk:cat3-fr-real", "hk:cat3-fr-dead", "hk:cat3-fr-ai"],
  );
  assert.deepEqual(
    queryCatalog(db, { catalogId: "cat3-others", page: 10 }).map((row) => row.id),
    ["hk:cat3-ot-real", "hk:cat3-ot-ai"],
  );
});

test("japan and korea keep one copy of the same film name", () => {
  const db = memoryDb();
  const insert = db.prepare(`
    INSERT INTO titles (id, category, name, forum_poster, posted_at, search_text)
    VALUES (?, ?, ?, ?, ?, '')
  `);
  insert.run("hk:cat3-small", "japan", "禁忌 [MP4/1.02GB]", "https://b23.pid505st.cc/a.png", "2026-06-01");
  insert.run("hk:cat3-big", "japan", "禁忌 [MKV/3GB]", "https://img6.uploadhouse.com/a.jpg", "2026-11-01");
  insert.run("hk:cat3-other", "japan", "女之穴 [MP4/1.5GB]", "https://www.imgccc.com/a.jpg", "2026-05-01");
  insert.run("hk:cat3-blank1", "korea", "[MP4/1.2GB]", "", "2026-01-01");
  insert.run("hk:cat3-blank2", "korea", "[MP4/1.2GB]", "", "2026-02-01");
  assert.deepEqual(
    queryCatalog(db, { catalogId: "japan", page: 10 }).map((row) => row.id),
    ["hk:cat3-small", "hk:cat3-other"],
  );
  assert.deepEqual(
    queryCatalog(db, { catalogId: "korea", page: 10 }).map((row) => row.id),
    ["hk:cat3-blank2", "hk:cat3-blank1"],
  );
});

test("queryCatalog puts metadata titles first, bare titles last", () => {
  const db = memoryDb();
  const first = queryCatalog(db, { catalogId: "jav-censored", skip: 0, page: 2 });
  // Rank-0 rows (JUR-093 09-23, ABF-389 07-01) come before rank-1 rows.
  assert.deepEqual(first.map((row) => row.id), ["jav:JUR-093", "jav:ABF-389"]);
  const next = queryCatalog(db, { catalogId: "jav-censored", skip: 2, page: 2 });
  assert.deepEqual(next.map((row) => row.id), ["jav:WAAA-629"]);
  const found = queryCatalog(db, { catalogId: "jav-censored", search: "WAAA 629" });
  assert.deepEqual(found.map((row) => row.id), ["jav:WAAA-629"]);
  const cast = queryCatalog(db, { catalogId: "jav-censored", search: "宝生みさと" });
  assert.deepEqual(cast.map((row) => row.id), ["jav:JUR-093"]);
  const western = queryCatalog(db, { catalogId: "western", search: "cadence" });
  assert.deepEqual(western.map((row) => row.id), ["jav:thread-1"]);
});

test("hongkong keeps the biggest copy and lists real posters first", () => {
  const db = memoryDb();
  db.exec(`
    INSERT INTO titles (id, category, name, cast_json, released, posted_at, poster, search_text)
    VALUES
      ('hk:cat3-old', 'hongkong', '爱奴', '["何莉莉"]', '1972-01-01T00:00:00.000Z', '2026-11-01', 'https://bkimg.cdn.bcebos.com/old.jpg', ''),
      ('hk:cat3-new', 'hongkong', '肉蒲团', '["叶山豪"]', '2011-01-01T00:00:00.000Z', '2020-01-01', 'https://bkimg.cdn.bcebos.com/new.jpg', ''),
      ('hk:cat3-gigolo-small', 'hongkong', '鸭王(袁嘉敏)[rmvb/1.02GB/BT]', '["袁嘉敏"]', '2015-01-01T00:00:00.000Z', '2026-11-02', 'https://bkimg.cdn.bcebos.com/gigolo.jpg', ''),
      ('hk:cat3-gigolo-ai', 'hongkong', '鴨王.The Gigolo [MKV/3GB]', '["袁嘉敏"]', '2015-01-01T00:00:00.000Z', '2026-11-03', 'https://javstremio.ddns.net/posters/hkcat3/hk:cat3-gigolo-ai.jpg', ''),
      ('hk:cat3-gigolo-big', 'hongkong', '鸭王(2015) [MKV/1.85G]', '["袁嘉敏"]', '2015-01-01T00:00:00.000Z', '2026-11-04', 'https://bkimg.cdn.bcebos.com/gigolo-big.jpg', ''),
      ('hk:cat3-gen', 'hongkong', '生成新', '["童宁"]', '2016-01-01T00:00:00.000Z', '2026-11-21', 'https://javstremio.ddns.net/posters/hkcat3/hk:cat3-gen.jpg', ''),
      ('hk:cat3-sequel', 'hongkong', '金瓶梅2爱的奴隶 [MKV/1.2G]', '[]', '2009-01-01T00:00:00.000Z', '2026-11-05', 'https://bkimg.cdn.bcebos.com/sequel.jpg', ''),
      ('hk:cat3-original', 'hongkong', '金瓶梅 [MKV/900M]', '[]', '2008-01-01T00:00:00.000Z', '2026-11-06', 'https://bkimg.cdn.bcebos.com/original.jpg', '')
  `);
  assert.deepEqual(
    queryCatalog(db, { catalogId: "hongkong", page: 10 }).map((row) => row.id),
    [
      "hk:cat3-gigolo-big",
      "hk:cat3-new",
      "hk:cat3-sequel",
      "hk:cat3-original",
      "hk:cat3-old",
      "hk:cat3-gen",
    ],
  );
});

test("hongkong shows the film year instead of the 2026 forum year", () => {
  const db = memoryDb();
  db.exec(`
    INSERT INTO titles (id, category, name, description, release_info, released, posted_at, search_text)
    VALUES
      ('hk:cat3-1', 'hongkong', '兼差女郎', '于1994年在中国香港上映', '2026', '1994-01-01T00:00:00.000Z', '2026-11-16', ''),
      ('hk:cat3-2', 'hongkong', '越轨之狼1994', '', '2026', '', '2026-11-08', ''),
      ('hk:cat3-3', 'hongkong', '孽欲邪杀', '', '2026', '2026-11-08T00:00:00.000Z', '2026-11-08', '')
  `);
  const dated = queryTitle(db, "hk:cat3-1");
  assert.equal(dated.releaseInfo, "1994");
  assert.equal(dated.released, "1994-01-01T00:00:00.000Z");
  const named = queryTitle(db, "hk:cat3-2");
  assert.equal(named.releaseInfo, "1994");
  assert.equal(named.released, "1994-01-01T00:00:00.000Z");
  const unknown = queryTitle(db, "hk:cat3-3");
  assert.equal(unknown.releaseInfo, "");
  assert.equal(unknown.released, undefined);
});

test("queryTitle returns one mapped row", () => {
  const db = memoryDb();
  const item = queryTitle(db, "jav:JUR-093");
  assert.equal(item.id, "jav:JUR-093");
  assert.deepEqual(item.cast, ["宝生みさと"]);
  assert.equal(item.infoHash, "aaa");
  assert.equal(queryTitle(db, "jav:missing"), null);
});

function freeSetDb() {
  const db = new DatabaseSync(":memory:");
  createTitlesSchema(db);
  const insert = db.prepare(`INSERT INTO titles (id, category, name, description, genres_json, posted_at, search_text) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const dates = [
    "2026-11-03", "2026-11-02", "2026-11-01", "2026-10-31", "2026-10-30",
    "2026-10-29", "2026-10-28", "2026-10-27", "2026-10-26", "2026-10-25",
    "2026-10-24", "2026-10-23", "2026-10-22", "2026-10-21", "2026-10-20",
    "2026-10-19", "2026-10-18", "2026-10-17", "2026-10-16", "2026-10-15",
  ];
  for (let i = 0; i < 20; i++) {
    const n = String(i + 1).padStart(3, "0");
    // TST-001 (i=0, newest) is the only meta row (genres present) → rank 0,
    // so it sorts first even though it is also the newest. The remaining
    // no-meta rows (rank 1) fill positions 2..N newest-first.
    const genres = i === 0 ? '["Drama"]' : "[]";
    insert.run(`jav:TST-${n}`, "jav-censored", `TST-${n}`, "", genres, dates[i], `tst ${n}`);
  }
  return openTitlesDb(db);
}

test("isInFreeSet: meta rows first, then newest FREE_CATALOG_SIZE in the free set", () => {
  const db = freeSetDb();
  for (let i = 1; i <= FREE_CATALOG_SIZE; i++) {
    const n = String(i).padStart(3, "0");
    assert.equal(isInFreeSet(db, `jav:TST-${n}`), true, `TST-${n} should be in free set`);
  }
  for (let i = FREE_CATALOG_SIZE + 1; i <= 20; i++) {
    const n = String(i).padStart(3, "0");
    assert.equal(isInFreeSet(db, `jav:TST-${n}`), false, `TST-${n} should be outside free set`);
  }
  assert.equal(isInFreeSet(db, "jav:missing"), false);
  assert.equal(canBrowseFree(db, "jav:TST-020"), true);
  assert.equal(canBrowseFree(db, "jav:missing"), false);
  db.prepare(`INSERT INTO titles (id, category, name, posted_at) VALUES (?, ?, ?, ?)`).run(
    "hk:cat3-1",
    "hongkong",
    "Locked",
    "2026-11-03",
  );
  assert.equal(canBrowseFree(db, "hk:cat3-1"), false);
  assert.equal(isInFreeSet(db, "hk:cat3-1"), false);
});

function hntSeriesDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE titles (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      poster TEXT DEFAULT '',
      background TEXT DEFAULT '',
      runtime TEXT DEFAULT '',
      info_hash TEXT DEFAULT '',
      stream_url TEXT DEFAULT '',
      series_key TEXT DEFAULT '',
      episode_num INTEGER DEFAULT 0,
      posted_at TEXT DEFAULT '',
      release_info TEXT DEFAULT '',
      imdb_rating TEXT DEFAULT '',
      genres_json TEXT DEFAULT '',
      released TEXT DEFAULT ''
    );
  `);
  const insert = db.prepare(`
    INSERT INTO titles (id, category, name, description, poster, series_key, episode_num, posted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  // Multi-episode series with noisy raw names:
  insert.run("hnt:nyaa-4742254", "hentai-uncensored",
    "[geckyzz] My Matchmaking Partner Is My Student - S01 (...) [BATCH]", "An anime series.", "https://example.com/p1.jpg",
    "my-matchmaking-partner-is-my-student", 1, "2026-11-08");
  insert.run("hnt:nyaa-4742255", "hentai-uncensored",
    "[geckyzz] My Matchmaking Partner Is My Student - S02 (...)", "", "",
    "my-matchmaking-partner-is-my-student", 2, "2026-11-08");
  insert.run("hnt:nyaa-4742256", "hentai-uncensored",
    "[geckyzz] My Matchmaking Partner Is My Student - S03 (...)", "", "",
    "my-matchmaking-partner-is-my-student", 3, "2026-11-08");
  // Solo series (single episode) keeps its raw name.
  insert.run("hnt:nyaa-4700001", "hentai-censored",
    "[HentaiHub] Some Solo Release 720p", "", "", "solo-4700001", 1, "2026-11-01");
  return db;
}

test("seriesDisplayName derives a clean title from the slug", () => {
  assert.equal(seriesDisplayName("my-matchmaking-partner-is-my-student"), "My Matchmaking Partner Is My Student");
  // Quality tokens that survive in slugs are dropped.
  assert.equal(seriesDisplayName("ichigo-aika-strawberry-elegy-audio-eng-sub"), "Ichigo Aika Strawberry Elegy");
  assert.equal(seriesDisplayName("solo-4700001"), "Solo 4700001");
  assert.equal(seriesDisplayName(""), "");
});

test("querySeriesList returns clean series names with episode counts", () => {
  const db = hntSeriesDb();
  const series = querySeriesList(db, { category: "hentai-uncensored", limit: 10 });
  assert.equal(series.length, 1);
  assert.equal(series[0].seriesKey, "my-matchmaking-partner-is-my-student");
  assert.equal(series[0].name, "My Matchmaking Partner Is My Student");
  assert.equal(series[0].epCount, 3);
  assert.match(series[0].poster, /p1\.jpg$/);
  const censored = querySeriesList(db, { category: "hentai-censored", limit: 10 });
  assert.equal(censored.length, 1);
  assert.equal(censored[0].name, "[HentaiHub] Some Solo Release 720p");
});

test("querySeriesList: search scans the full set (deep series still found)", () => {
  // Regression: the old code ran LIMIT/OFFSET first, then filtered the page,
  // so a series ranked beyond the first `limit` was invisible to search.
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE titles (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      poster TEXT DEFAULT '',
      series_key TEXT DEFAULT '',
      episode_num INTEGER DEFAULT 0,
      posted_at TEXT DEFAULT ''
    );
  `);
  const insert = db.prepare(
    `INSERT INTO titles (id, category, name, series_key, episode_num, posted_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const N = 100;
  for (let i = 1; i <= N; i++) {
    // newest first: i=1 is the most recent. sister-breeder is the oldest -> deep.
    const date = `2026-${String(11 - Math.floor(i / 20)).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`;
    insert.run(`hnt:series-${i}`, "hentai", `Series ${i}`, `series-${i}`, 0, date);
  }
  insert.run("hnt:sister-breeder", "hentai", "Sister Breeder", "sister-breeder", 0, "2025-01-01");
  insert.run("hnt:sister-breeder:1", "hentai", "Sister Breeder Episode 1", "sister-breeder", 1, "2025-01-01");

  // sister-breeder is ranked last (oldest), far past the default limit of 80.
  const hit = querySeriesList(db, { category: "hentai", limit: 80, offset: 0, search: "Sister Breeder" });
  assert.equal(hit.length, 1);
  assert.equal(hit[0].seriesKey, "sister-breeder");

  // A search token not present anywhere returns nothing.
  const none = querySeriesList(db, { category: "hentai", limit: 80, offset: 0, search: "Zorblatt" });
  assert.equal(none.length, 0);

  // No search still paginates: first page has 80 (not the deep series).
  const page = querySeriesList(db, { category: "hentai", limit: 80, offset: 0 });
  assert.equal(page.length, 80);
  assert.ok(!page.some((s) => s.seriesKey === "sister-breeder"));
});

test("querySeriesMeta orders episodes s01..sN; multi-episode series omit defaultVideoId", () => {
  const db = hntSeriesDb();
  const meta = querySeriesMeta(db, "my-matchmaking-partner-is-my-student");
  assert.equal(meta.type, "series");
  assert.equal(meta.name, "My Matchmaking Partner Is My Student");
  assert.deepEqual(meta.videos.map((e) => e.title), ["Episode 1", "Episode 2", "Episode 3"]);
  // Multi-episode series omit defaultVideoId so the client renders the
  // episode grid (all episodes + posters) instead of auto-opening S1E1.
  assert.equal(meta.behaviorHints.defaultVideoId, undefined);
  assert.equal(meta.behaviorHints.hasScheduledVideos, false);
});

test("querySeriesMeta: solo series keeps its raw release name", () => {
  const db = hntSeriesDb();
  const meta = querySeriesMeta(db, "solo-4700001");
  assert.equal(meta.name, "[HentaiHub] Some Solo Release 720p");
  assert.equal(meta.videos.length, 1);
  // Solo (single-episode) series keep defaultVideoId so the lone episode
  // plays directly (no grid needed).
  assert.equal(meta.behaviorHints.defaultVideoId, "hnt:solo-4700001:1");
  assert.equal(querySeriesMeta(db, "no-such-series"), null);
});

test("querySeriesMeta: fanart (background) falls back to the series poster", () => {
  const db = hntSeriesDb();
  const meta = querySeriesMeta(db, "my-matchmaking-partner-is-my-student");
  // No row carries a background, so the series poster is used as fanart.
  assert.equal(meta.background, "https://example.com/p1.jpg");
  assert.equal(meta.poster, "https://example.com/p1.jpg");
});

test("querySeriesMeta excludes the series row (episode_num = 0) from episodes", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE titles (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      poster TEXT DEFAULT '',
      background TEXT DEFAULT '',
      runtime TEXT DEFAULT '',
      info_hash TEXT DEFAULT '',
      stream_url TEXT DEFAULT '',
      series_key TEXT DEFAULT '',
      episode_num INTEGER DEFAULT 0,
      posted_at TEXT DEFAULT '',
      release_info TEXT DEFAULT '',
      imdb_rating TEXT DEFAULT '',
      genres_json TEXT DEFAULT '',
      released TEXT DEFAULT ''
    );
  `);
  const insert = db.prepare(`
    INSERT INTO titles (id, category, name, description, poster, series_key, episode_num, posted_at, release_info, imdb_rating, genres_json, released)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insert.run("hnt:sister-breeder", "hentai", "Sister Breeder", "A series.", "https://hentai.tv/uploads/ep1.jpg", "sister-breeder", 0, "2026-11-11",
    "Brand: T Rex • Quality: 1080p • Rating: 9.7 • Year: 2025 • Language: English • Released: 2025-10-03", "9.7", JSON.stringify(["Big Boobs", "Blow Job"]), "2025-10-03T00:00:00.000Z");
  insert.run("hnt:sister-breeder:1", "hentai", "Sister Breeder Episode 1", "Episode 1 synopsis.", "https://hentai.tv/uploads/ep1h.jpg", "sister-breeder", 1, "2026-11-11",
    "Brand: T Rex • Quality: 1080p • Rating: 9.7 • Year: 2025 • Language: English • Released: 2025-10-03", "9.7", JSON.stringify(["Big Boobs", "Blow Job"]), "2025-10-04T00:00:00.000Z");
  insert.run("hnt:sister-breeder:2", "hentai", "Sister Breeder Episode 2", "Episode 2 synopsis.", "https://hentai.tv/uploads/ep2h.jpg", "sister-breeder", 2, "2026-11-11",
    "Brand: T Rex • Quality: 1080p • Rating: 9.7 • Year: 2025 • Language: English • Released: 2025-10-03", "9.7", JSON.stringify(["Big Boobs", "Blow Job"]), "2025-10-05T00:00:00.000Z");
  const meta = querySeriesMeta(db, "sister-breeder");
  assert.deepEqual(meta.videos.map((e) => e.title), ["Episode 1", "Episode 2"]);
  // Two episodes = multi-episode series -> defaultVideoId omitted.
  assert.equal(meta.behaviorHints.defaultVideoId, undefined);
  assert.equal(meta.poster, "https://hentai.tv/uploads/ep1.jpg");
  // Synopsis-only description: the brand/quality/rating/year/language/release
  // date line must NOT be in the summary (rating -> imdbRating, release
  // date -> released, per the stremio Meta model).
  assert.equal(meta.description, "A series.");
  assert.equal(meta.imdbRating, "9.7");
  assert.deepEqual(meta.genres, ["Big Boobs", "Blow Job"]);
  // Release date lives in the dedicated `released` field (RFC3339), not text.
  assert.equal(meta.released, "2025-10-03T00:00:00.000Z");
  // Per-episode synopsis + per-episode poster.
  assert.deepEqual(meta.videos.map((v) => v.overview), ["Episode 1 synopsis.", "Episode 2 synopsis."]);
  assert.deepEqual(meta.videos.map((v) => v.thumbnail),
    ["https://hentai.tv/uploads/ep1h.jpg", "https://hentai.tv/uploads/ep2h.jpg"]);
  assert.deepEqual(meta.videos.map((v) => v.released),
    ["2025-10-04T00:00:00.000Z", "2025-10-05T00:00:00.000Z"]);
  assert.deepEqual(meta.videos[0].genres, ["Big Boobs", "Blow Job"]);
});

function hntPagingDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE titles (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      poster TEXT DEFAULT '',
      background TEXT DEFAULT '',
      runtime TEXT DEFAULT '',
      info_hash TEXT DEFAULT '',
      stream_url TEXT DEFAULT '',
      series_key TEXT DEFAULT '',
      episode_num INTEGER DEFAULT 0,
      posted_at TEXT DEFAULT ''
    );
  `);
  const insert = db.prepare(`
    INSERT INTO titles (id, category, name, series_key, episode_num, posted_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insert.run("hnt:nyaa-1", "hentai-censored", "Series A - E01", "series-a", 1, "2026-11-05");
  insert.run("hnt:nyaa-2", "hentai-censored", "Series B - E01", "series-b", 1, "2026-11-06");
  insert.run("hnt:nyaa-3", "hentai-censored", "Series C - E01", "series-c", 1, "2026-11-07");
  return db;
}

test("querySeriesList: SQL OFFSET pages past the first limit (no empty pages)", () => {
  const db = hntPagingDb();
  const page1 = querySeriesList(db, { category: "hentai-censored", limit: 2, offset: 0 });
  // posted_at DESC, series_key ASC: C (11-07) then B (11-06) fill page 1.
  assert.deepEqual(page1.map((r) => r.seriesKey), ["series-c", "series-b"]);
  const page2 = querySeriesList(db, { category: "hentai-censored", limit: 2, offset: 2 });
  assert.deepEqual(page2.map((r) => r.seriesKey), ["series-a"]);
  const beyond = querySeriesList(db, { category: "hentai-censored", limit: 2, offset: 4 });
  assert.equal(beyond.length, 0);
});
