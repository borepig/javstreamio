import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CANDIDATES = [
  path.join(HERE, "../data/titles.sqlite"),
  path.join(process.cwd(), "data", "titles.sqlite"),
];

export function resolveSqlitePath() {
  return CANDIDATES.find((file) => existsSync(file)) || "";
}

export const DEFAULT_SQLITE = resolveSqlitePath() || CANDIDATES[0];

export function searchText({ id, name, cast, genres } = {}) {
  const parts = [id, name, ...(cast || []), ...(genres || [])].filter(Boolean).map(String);
  const joined = parts.join(" ").toLowerCase();
  const hyphenless = joined.replace(/-/g, "");
  const compact = joined.replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, "");
  return `${joined} ${hyphenless} ${compact}`.trim();
}

export function searchTokens(query) {
  return String(query || "")
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/%/g, ""))
    .filter(Boolean);
}

export function openTitlesDb(source = DEFAULT_SQLITE) {
  if (source && typeof source === "object" && typeof source.prepare === "function") {
    return source;
  }
  const file = String(source || DEFAULT_SQLITE);
  const db = new DatabaseSync(file, { readOnly: true });
  const cols = db.prepare("PRAGMA table_info(titles)").all().map((c) => c.name);
  if (cols.includes("meta_rank")) {
    META_RANK = "meta_rank";
  }
  return db;
}

// Idempotent schema upgrade: add the precomputed `meta_rank` column (1 = bare
// row, 0 = enriched row) and the catalog index so queryCatalog / isInFreeSet
// are served from the index instead of a full-table scan.
export function migrateTitlesDb(file) {
  const db = new DatabaseSync(String(file || DEFAULT_SQLITE));
  const cols = db.prepare("PRAGMA table_info(titles)").all().map((c) => c.name);
  if (!cols.includes("meta_rank")) {
    db.exec("ALTER TABLE titles ADD COLUMN meta_rank INTEGER DEFAULT 0");
    db.exec(
      `UPDATE titles SET meta_rank = 1
       WHERE (genres_json IS NULL OR genres_json IN ('', '[]'))
          AND (description IS NULL OR description = '')`,
    );
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_titles_cat_rank ON titles (category, meta_rank, posted_at, id)");
  // hnt series queries filter/join on (category, series_key, episode_num) —
  // without it the hnt series catalog page took ~14s (correlated subqueries).
  if (cols.includes("series_key") && cols.includes("episode_num")) {
    db.exec("CREATE INDEX IF NOT EXISTS idx_titles_cat_series ON titles (category, series_key, episode_num)");
  }
  db.close();
}

function parseJsonArray(raw) {
  try {
    const value = JSON.parse(raw || "[]");
    return Array.isArray(value) ? value.filter(Boolean) : [];
  } catch {
    return [];
  }
}

// hnt rows are Sukebei/Nyaa hentai collections: served as Stremio *series*
// (TV-show style, one series per collection with an episode list), while
// every other category stays "movie".
export function titleType(category) {
  return String(category || "").startsWith("hentai") ? "series" : "movie";
}

function plausibleFilmYear(value) {
  const year = Number(String(value || "").slice(0, 4));
  return year >= 1960 && year <= 2018 ? String(year) : "";
}

// HK Cat III rows stored the forum post year (2026) in release_info, which
// Stremio shows under the title. Prefer the film year already on the row.
export function hongkongRelease(row) {
  const fromReleased = plausibleFilmYear(row.released);
  if (fromReleased) return fromReleased;
  const text = `${row.name || ""} ${row.description || ""}`;
  for (const token of text.match(/(?:19|20)\d{2}/g) || []) {
    const year = plausibleFilmYear(token);
    if (year) return year;
  }
  return "";
}

// Traditional characters that actually show up in the HK titles, plus a few
// common ones, folded to simplified so 鴨王 and 鸭王 are the same film.
const HK_TRAD = "財媽獸門時宮個殺驚艷屬裝祕慾綺麗邊緣釵紅牆維亞號惡夢滿遲齋譚續鑑當愛姦隸潔鵰樓會檔紐遊戲極樂導櫻裏灣萊廣記鱷婦應貨偉瘋嬌設粵語難廠換癮連瑣傾國龍無碼軍課場週觀黨風燒來電視頻鴛鴦雙採強壓鍾緹掛簡級虜銀蓮鬥頭塵俠陣職與實錄屍團寶權攝訪談靈雲賭盜機誘響書經潤發擊帥傳鐵貼戀騙鴨滅慘種學攪東現陳錦楊貴陽獄謝華曉吳纏馴戰刪減奪絕殘複懷總詩燈籠鑒產圓隱黃變雛兒後臺裡隻並麼乾餘衝髮麵佈於";
const HK_SIMP = "财妈兽门时宫个杀惊艳属装秘欲绮丽边缘钗红墙维亚号恶梦满迟斋谭续鉴当爱奸隶洁雕楼会档纽游戏极乐导樱里湾莱广记鳄妇应货伟疯娇设粤语难厂换瘾连琐倾国龙无码军课场周观党风烧来电视频鸳鸯双采强压钟缇挂简级虏银莲斗头尘侠阵职与实录尸团宝权摄访谈灵云赌盗机诱响书经润发击帅传铁贴恋骗鸭灭惨种学搅东现陈锦杨贵阳狱谢华晓吴缠驯战删减夺绝残复怀总诗灯笼鉴产圆隐黄变雏儿后台里只并么干余冲发面布于";

function simplifyTitle(text) {
  let out = "";
  for (const ch of String(text || "")) {
    const i = HK_TRAD.indexOf(ch);
    out += i >= 0 ? HK_SIMP[i] : ch;
  }
  return out;
}

// Forum thread title with the year, subtitles, and quality tags removed.
export function hongkongFilmKey(name) {
  let q = simplifyTitle(name);
  q = q.replace(/\(.*?\)|（.*?）|\[.*?\]|【.*?】/g, " ");
  q = q.replace(/中文字幕|国语版|粤语版|完整版|未删减|修复版|蓝光|高清|字幕|国语|粤语|中字|无码|无遮|最新/g, " ");
  q = q.replace(/\d{4}年\d{1,2}月\d{1,2}日/g, " ");
  q = q.replace(/(?:19|20)\d{2}/g, " ");
  q = q.replace(/[234][DdKk]|720[Pp]|1080[Pp]/g, " ");
  // Drop leftover date digits (12月5日) but keep a title number such as 金瓶梅2.
  // A trailing 1 is the first cut of the same film (金瓶梅1), not a sequel.
  let key = q.replace(/[^\u4e00-\u9fff0-9]/g, "").replace(/\d{2,}/g, "").replace(/版/g, "").replace(/1$/, "");
  if (key.length >= 1) return key;
  key = q.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/\d{2,}/g, "");
  return key.length >= 3 ? key : "";
}

// Largest size written on the thread title, in bytes. 1.85G beats 936M.
export function fileBytes(name) {
  let best = 0;
  for (const match of String(name || "").matchAll(/(\d+(?:\.\d+)?)\s*(GB|MB|KB|G|M|K)(?![A-Za-z])/gi)) {
    const n = Number(match[1]);
    if (!Number.isFinite(n)) continue;
    const unit = match[2].toUpperCase();
    // [MP4/2012MB] is a release year glued to the unit, not a 2GB file.
    if (unit.startsWith("M") && Number.isInteger(n) && n >= 1960 && n <= 2030) continue;
    const mult = unit.startsWith("G") ? 1073741824 : unit.startsWith("M") ? 1048576 : 1024;
    best = Math.max(best, Math.round(n * mult));
  }
  return best;
}

// Hosts that still returned a real sehuatang cover when checked from the
// live server (longest side at least 250px, not the 291×324 QR card).
const PROPER_POSTER_HOSTS = new Set([
  "65.media.tumblr.com",
  "66.media.tumblr.com",
  "b23.10xpmg.com",
  "b23.pic2607a.cc",
  "b23.pic2607v.cc",
  "b23.pid505st.cc",
  "dmtinc.cl",
  "ecx.images-amazon.com",
  "i1002.photobucket.com",
  "image-1.verycd.com",
  "image-4.verycd.com",
  "image-6.verycd.com",
  "image-7.verycd.com",
  "img03.taobaocdn.com",
  "img114.imageshimage.com",
  "img116.imageshimage.com",
  "img117.imageshimage.com",
  "img13.pplive.com",
  "img159.imageshimage.com",
  "img160.imageshimage.com",
  "img161.imageshimage.com",
  "img162.imageshimage.com",
  "img162.picshick.com",
  "img163.imageshimage.com",
  "img165.imagetwist.com",
  "img27.imageshimage.com",
  "img28.picshick.com",
  "img29.imageshimage.com",
  "img30.imageshimage.com",
  "img30.imagexport.com",
  "img32.imagetwist.com",
  "img61.imagetwist.com",
  "img63.imageshimage.com",
  "img64.imageshimage.com",
  "img65.imageshimage.com",
  "img66.imageshimage.com",
  "img67.imageshimage.com",
  "p1.ssl.qhmsg.com",
  "pic.baike.soso.com",
  "rarelust.com",
  "s1.ax1x.com",
  "s19.postimg.cc",
  "s6d3.turboimg.net",
  "thumbsnap.com",
  "upic.me",
  "upload.cc",
  "www.imgccc.com",
  "www.mediafire.com",
  "www.postimage.org",
]);

function properCat3Poster(row) {
  try {
    const host = new URL(String(row.forum_poster || "")).hostname.toLowerCase();
    return PROPER_POSTER_HOSTS.has(host);
  } catch {
    return false;
  }
}

function realHongkongPoster(row) {
  const poster = String(row.poster || "");
  return poster.startsWith("http") && !/javstremio\.ddns\.net/i.test(poster);
}

// One row per film. A real poster wins over a generated card; the biggest
// file wins inside that group.
function betterHongkongCopy(a, b) {
  const ar = realHongkongPoster(a);
  const br = realHongkongPoster(b);
  if (ar !== br) return ar ? a : b;
  const as = fileBytes(a.name);
  const bs = fileBytes(b.name);
  if (as !== bs) return as > bs ? a : b;
  if ((a.posted_at || "") !== (b.posted_at || "")) return (a.posted_at || "") > (b.posted_at || "") ? a : b;
  return String(a.id) > String(b.id) ? a : b;
}

function dedupeHongkong(rows) {
  const best = new Map();
  for (const row of rows) {
    const key = hongkongFilmKey(row.name) || row.id;
    const prev = best.get(key);
    if (!prev || betterHongkongCopy(row, prev) === row) best.set(key, row);
  }
  return [...best.values()];
}

// Same film name, one row. A cover that still loads beats a larger copy
// whose image is gone. A name that is only a file size does not match.
function betterCat3Copy(a, b) {
  const ar = properCat3Poster(a);
  const br = properCat3Poster(b);
  if (ar !== br) return ar ? a : b;
  const as = fileBytes(a.name);
  const bs = fileBytes(b.name);
  if (as !== bs) return as > bs ? a : b;
  if ((a.posted_at || "") !== (b.posted_at || "")) return (a.posted_at || "") > (b.posted_at || "") ? a : b;
  return String(a.id) > String(b.id) ? a : b;
}

function dedupeCat3(rows) {
  const best = new Map();
  for (const row of rows) {
    const key = hongkongFilmKey(row.name) || row.id;
    const prev = best.get(key);
    if (!prev || betterCat3Copy(row, prev) === row) best.set(key, row);
  }
  return [...best.values()];
}

function compareHongkong(a, b) {
  const group = (realHongkongPoster(a) ? 0 : 1) - (realHongkongPoster(b) ? 0 : 1);
  if (group) return group;
  const ay = hongkongRelease(a);
  const by = hongkongRelease(b);
  if (ay !== by) return ay < by ? 1 : -1;
  if ((a.posted_at || "") !== (b.posted_at || "")) return (a.posted_at || "") < (b.posted_at || "") ? 1 : -1;
  return String(a.id) < String(b.id) ? 1 : -1;
}

export function mapTitleRow(row) {
  if (!row) return null;
  const hkYear = row.category === "hongkong" ? hongkongRelease(row) : "";
  const storedInfo = String(row.release_info || "");
  const storedInfoIsForum = /^\d{4}$/.test(storedInfo) && Number(storedInfo) >= 2019;
  const item = {
    id: row.id,
    type: titleType(row.category),
    name: row.name,
    description: row.description || "",
    releaseInfo: hkYear || (row.category === "hongkong" && storedInfoIsForum ? "" : storedInfo),
    runtime: row.runtime || "",
    infoHash: row.info_hash || "",
    magnet: row.magnet || "",
    category: row.category || "",
  };
  if (row.stream_url) item.streamUrl = row.stream_url;
  if (row.lulu_token) item.luluToken = row.lulu_token;
  if (hkYear) {
    item.released = plausibleFilmYear(row.released)
      ? row.released
      : `${hkYear}-01-01T00:00:00.000Z`;
  } else if (row.released && !(row.category === "hongkong" && !plausibleFilmYear(row.released))) {
    item.released = row.released;
  }
  if (row.poster) item.poster = row.poster;
  if (row.background) item.background = row.background;
  if (row.forum_poster) item.forumPoster = row.forum_poster;
  if (row.dmm_missing) item.dmmMissing = true;
  if (row.fourhoi_missing) item.fourhoiMissing = true;
  const cast = parseJsonArray(row.cast_json);
  if (cast.length) item.cast = cast;
  const genres = parseJsonArray(row.genres_json);
  if (genres.length) item.genres = genres;
  if (row.director) item.director = row.director;
  if (row.imdb_rating) item.imdbRating = row.imdb_rating;
  return item;
}

// Rows with metadata (non-empty genres or description) rank 0 (front);
// bare rows rank 1 (back). Within a rank, newest first. When the live DB
// has the precomputed `meta_rank` column (added by scripts/migrate-meta-rank.mjs),
// ORDER BY can be served from the (category, meta_rank, posted_at, id) index
// instead of scanning every row with the CASE expression (34k+ rows = ~3s/page
// on the t3.micro).
let META_RANK = `CASE WHEN (genres_json IS NULL OR genres_json IN ('', '[]')) AND (description IS NULL OR description = '') THEN 1 ELSE 0 END`;

export function queryCatalog(db, { catalogId, skip = 0, page = 80, search = "", genre = "", year = "" } = {}) {
  const category = String(catalogId || "").replace(/\.json$/, "");
  const tokens = searchTokens(search);
  let sql = "SELECT * FROM titles WHERE category = ?";
  const params = [category];
  for (const token of tokens) {
    sql += " AND search_text LIKE ?";
    params.push(`%${token}%`);
  }
  // Genre filter: exact quoted match inside the genres_json array
  // (e.g. '["美乳","熟女"]' matches '"美乳"').
  const genreParam = String(genre || "").trim();
  if (genreParam) {
    sql += " AND instr(lower(genres_json), lower(?)) > 0";
    params.push(`"${genreParam}"`);
  }
  // Year filter: rows carry the year in `released` (RFC3339 or date-only)
  // or, when released is empty, in release_info (bare years like "2024").
  const yearParam = String(year || "").trim();
  if (yearParam) {
    sql += " AND (substr(released, 1, 4) = ? OR (released IN ('', NULL) AND release_info = ?))";
    params.push(yearParam, yearParam);
  }
  // Japan Photo numbers increase as the title gets newer (REBD-473 before
  // REBD-472). Forum posted_at does not follow that. 1–999 covers the
  // REbecca / OAE sequence; 4–5 digit shop codes (TSBS-81022) follow it,
  // and titles with no code stay last.
  // HK Cat III is small enough to fold in memory: one row per film, real
  // posters before the generated cards, newest film year first.
  if (category === "hongkong") {
    const start = Number(skip) || 0;
    const limit = Number(page) || 80;
    return dedupeHongkong(db.prepare(sql).all(...params))
      .sort(compareHongkong)
      .slice(start, start + limit)
      .map(mapTitleRow);
  }
  // Japan, Korea, France, and the other Cat III catalogs: a post image
  // that still loads comes first. A stored link is not enough — dead hosts,
  // the 291×324 QR card, and the generated card all sort after the covers
  // that still open. One row per film name.
  if (category === "japan" || category === "korea" || category === "france" || category === "cat3-others") {
    const start = Number(skip) || 0;
    const limit = Number(page) || 80;
    return dedupeCat3(db.prepare(sql).all(...params))
      .sort((a, b) => {
        const group = (properCat3Poster(a) ? 0 : 1) - (properCat3Poster(b) ? 0 : 1);
        if (group) return group;
        if ((a.posted_at || "") !== (b.posted_at || "")) return (a.posted_at || "") < (b.posted_at || "") ? 1 : -1;
        return String(a.id) < String(b.id) ? 1 : -1;
      })
      .slice(start, start + limit)
      .map(mapTitleRow);
  }
  const order = category === "japan-photo"
    ? `CASE WHEN CAST(substr(name, instr(name, '-') + 1) AS INTEGER) BETWEEN 1 AND 999
            THEN CAST(substr(name, instr(name, '-') + 1) AS INTEGER) ELSE -1 END DESC,
       CASE WHEN CAST(substr(name, instr(name, '-') + 1) AS INTEGER) > 999
            THEN CAST(substr(name, instr(name, '-') + 1) AS INTEGER) ELSE -1 END DESC,
       posted_at DESC, id DESC`
    : `${META_RANK}, posted_at DESC, id DESC`;
  sql += ` ORDER BY ${order} LIMIT ? OFFSET ?`;
  params.push(Number(page) || 80, Number(skip) || 0);
  return db.prepare(sql).all(...params).map(mapTitleRow);
}

export function queryTitle(db, id) {
  const want = decodeURIComponent(String(id || "").replace(/\.json$/, ""));
  const row = db.prepare("SELECT * FROM titles WHERE id = ?").get(want);
  return mapTitleRow(row);
}

// Free playback window: the newest N titles per free category actually play.
// Free users can browse the rest of those categories; opening an older title
// returns the premium-notice clip instead of a debrid stream.
export const FREE_CATALOG_SIZE = 15;

// Paid-only categories: never part of the free tier — free users get an
// empty catalog and 404 meta for these.
export const PAID_ONLY_CATEGORIES = [
  "hentai",
  "hongkong",
  "korea",
  "western",
  "japan",
  "france",
  "japan-photo",
  "cat3-others",
  // korean, chinese stay paused: re-add their names here when
  // their metadata sources are vetted and redone.
];

// A free user may open this title's page. Paid-only categories stay hidden.
export function canBrowseFree(db, id) {
  const want = decodeURIComponent(String(id || "").replace(/\.json$/, ""));
  const row = db.prepare("SELECT category FROM titles WHERE id = ?").get(want);
  if (!row) return false;
  return !PAID_ONLY_CATEGORIES.includes(row.category);
}

// Is this title inside the free (newest FREE_CATALOG_SIZE per category) set?
// Rank = number of same-category titles strictly ahead of it in the
// meta-first ordering used by queryCatalog (META_RANK, posted_at DESC, id DESC).
export function isInFreeSet(db, id) {
  const want = decodeURIComponent(String(id || "").replace(/\.json$/, ""));
  const row = db.prepare(`SELECT category, posted_at, id, ${META_RANK} AS rank FROM titles WHERE id = ?`).get(want);
  if (!row) return false;
  if (PAID_ONLY_CATEGORIES.includes(row.category)) return false;
  const { n } = db
    .prepare(
      `SELECT COUNT(*) AS n FROM titles t
       WHERE t.category = ?
         AND (${META_RANK} < ?
              OR (${META_RANK} = ? AND (t.posted_at > ? OR (t.posted_at = ? AND t.id > ?))))`,
    )
    .get(row.category, row.rank, row.rank, row.posted_at, row.posted_at, want);
  return n < FREE_CATALOG_SIZE;
}

// --- hnt series queries ----------------------------------------------------
// series_key / episode_num are filled by addon/group_hentai_series.py.
// Series id: "hnt:<series_key>"; episode id: "hnt:<series_key>:<episode_num>".

// Derive a clean display name from a slugified series_key:
// "my-matchmaking-partner-is-my-student" -> "My Matchmaking Partner Is My Student".
// Quality tokens that survive in the slug (audio/eng/sub/web/dl/...) are
// dropped so a series card doesn't read "… Audio Eng Sub".
const SERIES_NAME_STOP = new Set([
  "audio", "eng", "sub", "subs", "subbed", "dub", "dual", "vostfr", "final",
  "web", "dl", "hd", "h264", "h265", "avc", "x264", "aac", "flac",
  "1080p", "720p", "480p", "ov", "ova",
]);

export function seriesDisplayName(seriesKey) {
  const key = String(seriesKey || "").trim();
  if (!key) return "";
  return key
    .split("-")
    .filter((w) => w && !SERIES_NAME_STOP.has(w.toLowerCase()))
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function querySeriesList(db, { category, limit = 80, offset = 0, search = "", genre = "", year = "" } = {}) {
  const cat = String(category || "").replace(/\.json$/, "");
  const limitN = Number(limit) || 80;
  const offsetN = Number(offset) || 0;
  const searching = String(search || "").trim() !== "";
  const tokens = searchTokens(search);
  // Two-stage lookup: the old single query ran 3 correlated subqueries per
  // group (no index on series_key) -> ~14s per catalog page on the t3.micro.
  // Stage 1: series rows (cheap GROUP BY). Stage 2: one indexed IN() query
  // for the details of the selected series, aggregated in JS.
  // Without a search, SQL does the pagination (LIMIT/OFFSET). With a search,
  // the SQL must return EVERY series (no LIMIT) so the filter runs over the
  // full set; the page is then sliced in JS. Searching only the first page
  // (the old behavior) made deep series (e.g. Sister Breeder, ranked ~1568/1569)
  // invisible to search.
  // Genre/year filters match the series-level row (episode_num = 0), which
  // holds the series' own genres and release date. Resolve the matching
  // series_key list first (indexed, cheap), then constrain the stage-1
  // GROUP BY query with IN(...) — a correlated EXISTS inside the GROUP BY
  // query took ~72s on the live DB, so the two-step form keeps it fast.
  const genreParam = String(genre || "").trim();
  const yearParam = String(year || "").trim();
  let filterSql = "";
  const filterParams = [];
  if (genreParam || yearParam) {
    let keySql = "SELECT DISTINCT series_key FROM titles WHERE category = ? AND episode_num = 0";
    const keyParams = [cat];
    if (genreParam) {
      keySql += " AND instr(lower(genres_json), lower(?)) > 0";
      keyParams.push(`"${genreParam}"`);
    }
    if (yearParam) {
      keySql += " AND (substr(released, 1, 4) = ? OR (released IN ('', NULL) AND release_info = ?))";
      keyParams.push(yearParam, yearParam);
    }
    const keyRows = db.prepare(keySql).all(...keyParams);
    const keys = keyRows.map((r) => r.series_key);
    if (!keys.length) return [];
    const ph = keys.map(() => "?").join(", ");
    filterSql = ` AND t.series_key IN (${ph})`;
    filterParams.push(...keys);
  }
  let sql = `SELECT t.series_key AS series_key,
               COUNT(*) AS ep_count,
               MAX(t.posted_at) AS posted_at
       FROM titles t
       WHERE t.category = ? AND t.series_key != ''${filterSql}
       GROUP BY t.series_key
       ORDER BY posted_at DESC, t.series_key ASC`;
  const params = [cat, ...filterParams];
  if (!searching) {
    sql += "\n       LIMIT ? OFFSET ?";
    params.push(limitN, offsetN);
  }
  const seriesRows = db.prepare(sql).all(...params);
  if (!seriesRows.length) return [];
  // Search the full set by slug-derived name + id, then fetch details only
  // for the matched keys (keeps the detail IN() list small and under the
  // SQLite variable limit).
  let keys;
  if (searching) {
    const matched = [];
    for (const r of seriesRows) {
      const derived = r.series_key.startsWith("solo-") ? "" : seriesDisplayName(r.series_key);
      const name = derived || `hnt:${r.series_key}`;
      const hay = searchText({ id: `hnt:${r.seriesKey}`, name }).toLowerCase();
      if (tokens.length === 0 || tokens.every((t) => hay.includes(t))) {
        matched.push(r.series_key);
      }
    }
    if (!matched.length) return [];
    keys = matched;
  } else {
    keys = seriesRows.map((r) => r.series_key);
  }
  const ph = keys.map(() => "?").join(", ");
  const detail = db
    .prepare(
      `SELECT series_key, name, poster, description, episode_num
       FROM titles
       WHERE category = ? AND series_key IN (${ph})`,
    )
    .all(cat, ...keys);
  detail.sort((a, b) => (Number(a.episode_num) || 0) - (Number(b.episode_num) || 0));
  const byKey = new Map();
  for (const row of detail) {
    const agg = byKey.get(row.series_key) || { name: "", poster: "", description: "" };
    const name = String(row.name || "").trim();
    if (name.length > agg.name.length) agg.name = name;
    if (row.poster && !agg.poster) agg.poster = String(row.poster).trim();
    const desc = String(row.description || "").trim();
    if (desc.length > agg.description.length) agg.description = desc;
    byKey.set(row.series_key, agg);
  }
  const matchedSet = searching
    ? new Set(keys)
    : null;
  const page = seriesRows
    .filter((r) => !matchedSet || matchedSet.has(r.series_key))
    .map((r) => {
      const agg = byKey.get(r.series_key) || {};
      const derived = r.series_key.startsWith("solo-") ? "" : seriesDisplayName(r.series_key);
      return {
        seriesKey: r.series_key,
        // Clean display name from the slug; solo series keep their raw name.
        name: derived || agg.name || `hnt:${r.series_key}`,
        poster: agg.poster || "",
        description: agg.description || "",
        epCount: Number(r.ep_count) || 0,
      };
    });
  // When searching, the SQL returned all rows (no LIMIT) — slice the page in JS.
  return searching ? page.slice(offsetN, offsetN + limitN) : page;
}

// Video.released must be RFC3339 (stremio-core parses it as a DateTime);
// date-only strings would fail deserialization and drop the whole meta.
const RFC3339_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

export function querySeriesMeta(db, seriesKey) {
  const key = String(seriesKey || "").replace(/\.json$/, "");
  if (!key) return null;
  const rows = db
    .prepare(
      `SELECT id, name, description, poster, background, runtime, info_hash, stream_url, episode_num,
               release_info, imdb_rating, genres_json, released
       FROM titles WHERE series_key = ? AND category LIKE 'hentai%'
       ORDER BY episode_num ASC`
    )
    .all(key);
  if (!rows.length) return null;
  // Series name: a clean display name derived from the slug (hyphens ->
  // spaces, quality tokens dropped). Solo series (single episode) keep the
  // longest raw row name, which is more informative than "Solo 4742254".
  const longestRowName = rows.map((r) => r.name || "").sort((a, b) => b.length - a.length)[0];
  const name = key.startsWith("solo-")
    ? longestRowName || `hnt:${key}`
    : seriesDisplayName(key) || longestRowName || `hnt:${key}`;
  const poster = rows.find((r) => r.poster)?.poster || "";
  const background = rows.find((r) => r.background)?.background || poster;
  // The series row (episode_num = 0) holds series-level fields; its
  // description was copied from the episode 1 page by the scraper. Old hnt
  // series have no series row — fall back to the longest row description.
  const hasSeriesRow = rows.some((r) => Number(r.episode_num) === 0);
  const seriesRow = rows.find((r) => Number(r.episode_num) === 0) || rows[0];
  const longestDesc = rows.map((r) => r.description || "").sort((a, b) => b.length - a.length)[0];
  // Synopsis-only description (user instruction: brand/quality/rating/year/
  // language/release date are NOT summary text — they live in dedicated
  // stremio fields: rating -> imdbRating, release date -> released (RFC3339)).
  const baseDesc = hasSeriesRow ? (seriesRow.description || "") : longestDesc;
  const released = seriesRow?.released && RFC3339_RE.test(seriesRow.released) ? seriesRow.released : "";
  // The series row is not an episode — keep only real episodes (episode_num > 0).
  // stremio-core's MetaItem deserializes `videos` (the `episodes` key is
  // ignored), and each video must use the Video fields: title / thumbnail /
  // overview / season / episode / released (RFC3339).
  const videos = rows
    .filter((r) => Number(r.episode_num) > 0)
    .map((r) => {
      const video = {
        id: `hnt:${key}:${r.episode_num}`,
        type: "episode",
        title: `Episode ${r.episode_num}`,
        // Per-episode poster (the episode's own cover from the hentai.tv
        // episode page), falling back to the Sukebei thumbnail.
        thumbnail: r.poster || "",
        // Per-episode synopsis from the episode page's watch-desc block; the
        // summary changes per episode (user instruction).
        overview: r.description || "",
        season: 1,
        episode: Number(r.episode_num),
        runtime: r.runtime || "",
        genres: parseJsonArray(r.genres_json),
      };
      if (r.released && RFC3339_RE.test(r.released)) video.released = r.released;
      return video;
    });
  return {
    id: `hnt:${key}`,
    type: "series",
    name,
    description: baseDesc,
    poster,
    background,
    ...(released ? { released } : {}),
    imdbRating: seriesRow?.imdb_rating || "",
    genres: parseJsonArray(seriesRow?.genres_json),
    videos,
    behaviorHints: {
      // Solo (single-episode) series point the default video at that episode
      // so Stremio plays it directly. Multi-episode series omit defaultVideoId
      // so the client renders the episode grid (all episodes + posters)
      // instead of auto-opening S1E1.
      ...(videos.length === 1 && videos[0] ? { defaultVideoId: videos[0].id } : {}),
      hasScheduledVideos: false,
    },
  };
}

export function queryEpisodeByRef(db, refId) {
  const m = String(refId || "").replace(/\.json$/, "").match(/^hnt:([^:]+):(\d+)$/);
  if (!m) return null;
  return db
    .prepare("SELECT * FROM titles WHERE series_key = ? AND episode_num = ?")
    .get(m[1], Number(m[2]));
}
