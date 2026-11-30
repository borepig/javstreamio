#!/usr/bin/env python3
"""Fill the no-subtitle JAV catalogs from sehuatang.

JAV Uncensored (No subtitle): forum 36, typeid 672 (无码破解).
JAV Censored (No subtitle): forum 37 (亚洲有码原创). A code already stored
in jav-censored is left there. When a code is already used by another
category, the no-subtitle row is stored as jav:CODE~ns so the existing
magnet stays put.
"""
from __future__ import annotations

import argparse
import fcntl
import json
import re
import sqlite3
import sys
import time
from pathlib import Path

from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "addon"))
sys.path.insert(0, str(ROOT))

from build_addon import (  # noqa: E402
    TITLES_SQLITE,
    build_title,
    info_hash,
    load_bundled_overlay,
    overlay_title,
    title_to_sqlite_row,
)
from probe_posters import flag_stubs  # noqa: E402
from scrape import Site, looks_blocked, movie_record, parse_forum  # noqa: E402

NOSUB_SUFFIX = "~ns"
CENSORED = "jav-censored-nosub"
UNCENSORED = "jav-uncensored-nosub"
CODE_RE = re.compile(r"(?i)^([A-Z]{2,10})[-_](\d{2,6})$")
PAGE_RE = re.compile(r"(?:page=|forum-\d+-)(\d+)")
LOCK_PATH = Path("/tmp/jav-nosub.lock")

FEEDS = (
    {
        "category": UNCENSORED,
        "jsonl": ROOT / "data" / "forum-36-typeid-672.jsonl",
        "first": "https://sehuatang.org/forum.php?mod=forumdisplay&fid=36&filter=typeid&typeid=672",
        "page": lambda n: (
            "https://sehuatang.org/forum.php?mod=forumdisplay&fid=36"
            f"&filter=typeid&typeid=672&page={n}"
        ),
    },
    {
        "category": CENSORED,
        "jsonl": ROOT / "data" / "forum-37-all.jsonl",
        "first": "https://sehuatang.org/forum-37-1.html",
        "page": lambda n: f"https://sehuatang.org/forum-37-{n}.html",
    },
)


def jav_number_key(value: str) -> str:
    text = str(value or "").strip()
    text = re.sub(r"(?i)^jav:", "", text)
    text = re.sub(r"(?i)~ns$", "", text)
    match = CODE_RE.match(text)
    if not match:
        return ""
    return f"{match.group(1).upper()}-{match.group(2)}"


def choose_nosub_id(
    titleno: str,
    category: str,
    ids_lower: set[str],
    categories_by_key: dict[str, set[str]],
) -> str:
    """Id for a no-subtitle row, or "" when the row must not be inserted."""
    key = jav_number_key(titleno)
    if not key:
        return ""
    have = categories_by_key.get(key, set())
    if category in have:
        return ""
    if category == CENSORED and "jav-censored" in have:
        return ""
    base = "jav:" + titleno.strip()
    if base.lower() not in ids_lower:
        return base
    alt = base + NOSUB_SUFFIX
    if alt.lower() not in ids_lower:
        return alt
    return ""


def load_done(path: Path) -> set[str]:
    done: set[str] = set()
    if not path.exists():
        return done
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        try:
            done.add(json.loads(line)["url"])
        except (json.JSONDecodeError, KeyError, TypeError):
            continue
    return done


def load_state(path: Path) -> dict:
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and int(data.get("next_page") or 1) >= 1:
                return {"next_page": int(data["next_page"])}
        except (json.JSONDecodeError, TypeError, ValueError):
            pass
    return {"next_page": 1}


def save_state(path: Path, state: dict) -> None:
    path.write_text(json.dumps(state), encoding="utf-8")


def last_page(html: str) -> int:
    soup = BeautifulSoup(html, "html.parser")
    tail = soup.select_one("a.last")
    href = (tail.get("href") if tail else "") or ""
    nums = [int(n) for n in PAGE_RE.findall(href)]
    return max(nums) if nums else 1


def load_index(conn: sqlite3.Connection) -> tuple[set[str], dict[str, set[str]]]:
    ids: set[str] = set()
    by_key: dict[str, set[str]] = {}
    for title_id, category in conn.execute("SELECT id, category FROM titles"):
        ids.add(str(title_id).lower())
        key = jav_number_key(title_id)
        if key:
            by_key.setdefault(key, set()).add(category)
    return ids, by_key


def remember(title_id: str, category: str, ids_lower: set[str], by_key: dict[str, set[str]]) -> None:
    ids_lower.add(title_id.lower())
    key = jav_number_key(title_id)
    if key:
        by_key.setdefault(key, set()).add(category)


def append_jsonl(path: Path, record: dict) -> None:
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(record, ensure_ascii=False) + "\n")


def insert_title(conn: sqlite3.Connection, title: dict) -> None:
    conn.execute(
        """
        INSERT OR REPLACE INTO titles (
          id, category, name, description, release_info, released, runtime,
          poster, background, forum_poster, dmm_missing, fourhoi_missing,
          cast_json, genres_json, director, imdb_rating, info_hash, magnet,
          posted_at, search_text, meta_rank
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        title_to_sqlite_row(title),
    )
    conn.commit()


def listing_html(site: Site, page_url: str, first_html: str) -> str:
    if first_html:
        return first_html
    fetched = site.fetch_many([page_url])[0]
    html = str(fetched.get("html") or "")
    if int(fetched.get("status") or 0) != 200 or looks_blocked(html):
        raise RuntimeError(f"blocked while reading {page_url}")
    if "normalthread_" not in html and 'class="s xst"' not in html:
        raise RuntimeError(f"forum page did not load: {page_url}")
    return html


def scrape_page(
    site: Site,
    page_url: str,
    first_html: str,
    category: str,
    jsonl: Path,
    done: set[str],
    ids_lower: set[str],
    by_key: dict[str, set[str]],
    conn: sqlite3.Connection,
    bundled: dict,
    added_ids: list[str],
) -> dict:
    html = listing_html(site, page_url, first_html)
    listing = parse_forum(html, page_url)
    threads = listing["threads"]
    pending = [thread for thread in threads if thread["url"] not in done]
    if threads and not pending:
        return {"listed": len(threads), "added": 0, "skipped": 0, "caught_up": True}
    added = 0
    skipped = 0
    for start in range(0, len(pending), 8):
        chunk = pending[start : start + 8]
        payloads = site.fetch_many([thread["url"] for thread in chunk])
        by_url = {str(item.get("url")): item for item in payloads}
        for thread in chunk:
            item = by_url.get(thread["url"]) or {}
            body = str(item.get("html") or "")
            status = int(item.get("status") or 0)
            if status != 200 or looks_blocked(body):
                raise RuntimeError(f"blocked while reading {thread['url']}")
            rec = movie_record(body, thread)
            if not rec or not (rec.get("magnet") or "").strip() or not info_hash(rec.get("magnet") or ""):
                append_jsonl(jsonl, {"url": thread["url"], "skip": "no-magnet"})
                done.add(thread["url"])
                skipped += 1
                continue
            chosen = choose_nosub_id(rec.get("titleno") or "", category, ids_lower, by_key)
            if not chosen:
                reason = "in-jav-censored" if category == CENSORED else "already-stored"
                append_jsonl(jsonl, {"url": thread["url"], "skip": reason, "titleno": rec.get("titleno") or ""})
                done.add(thread["url"])
                skipped += 1
                continue
            title = overlay_title(build_title(rec, use_javdb=False), bundled)
            title["id"] = chosen
            title["category"] = category
            title["posted_at"] = rec.get("posted_at") or title.get("released") or ""
            meta = dict(title.get("_meta") or {})
            meta["id"] = chosen
            title["_meta"] = meta
            insert_title(conn, title)
            append_jsonl(jsonl, rec)
            done.add(thread["url"])
            remember(chosen, category, ids_lower, by_key)
            added_ids.append(chosen)
            added += 1
    return {"listed": len(threads), "added": added, "skipped": skipped, "caught_up": False}


def reopen(site: Site | None, url: str) -> tuple[Site, str]:
    if site is not None:
        site.close()
    fresh = Site()
    html = fresh.open(url)
    if looks_blocked(html):
        fresh.close()
        raise RuntimeError("Age gate or Cloudflare check did not clear.")
    return fresh, html


def run_feed(
    site: Site | None,
    feed: dict,
    conn: sqlite3.Connection,
    ids_lower: set[str],
    by_key: dict[str, set[str]],
    bundled: dict,
    max_pages: int,
) -> tuple[Site, dict]:
    jsonl = feed["jsonl"]
    jsonl.parent.mkdir(parents=True, exist_ok=True)
    state_path = jsonl.with_suffix(".state.json")
    done = load_done(jsonl)
    state = load_state(state_path)
    site, first_html = reopen(site, feed["first"])
    last = last_page(first_html)
    end = last if max_pages <= 0 else min(last, max_pages)
    category = feed["category"]
    print(
        f"{category}: pages 1-{end} of {last}, resume at {state['next_page']}, {len(done)} threads saved",
        flush=True,
    )
    added_ids: list[str] = []
    pages_on_browser = 0
    added = 0
    skipped = 0

    def one_page(page_no: int, html: str) -> dict:
        nonlocal site, pages_on_browser
        if pages_on_browser >= 40:
            site, _html = reopen(site, feed["first"])
            pages_on_browser = 0
        page_url = feed["first"] if page_no == 1 else feed["page"](page_no)
        stats = scrape_page(
            site,
            page_url,
            html,
            category,
            jsonl,
            done,
            ids_lower,
            by_key,
            conn,
            bundled,
            added_ids,
        )
        pages_on_browser += 1
        return stats

    def page_with_retry(page_no: int, html: str) -> dict:
        nonlocal site
        last_error = ""
        for attempt in range(3):
            try:
                return one_page(page_no, html if attempt == 0 else "")
            except Exception as exc:
                last_error = str(exc)
                print(f"{category} page {page_no} failed ({exc}); reopening", file=sys.stderr, flush=True)
                time.sleep(5)
                site, _html = reopen(site, feed["first"])
        print(f"{category} skipping page {page_no} after repeated failures: {last_error}", file=sys.stderr, flush=True)
        return {"listed": 0, "added": 0, "skipped": 0, "caught_up": False}

    def note(page_no: int, stats: dict) -> None:
        nonlocal added, skipped
        added += stats["added"]
        skipped += stats["skipped"]
        print(
            f"{category} page {page_no}/{end}: listed={stats['listed']} added={stats['added']} skipped={stats['skipped']}",
            flush=True,
        )
        if len(added_ids) >= 200:
            try:
                stubs = flag_stubs(conn, added_ids)
                print(f"{category} now-printing posters flagged: {len(stubs)}", flush=True)
            except Exception as exc:
                print(f"{category} poster probe failed: {exc}", file=sys.stderr, flush=True)
            added_ids.clear()

    if state["next_page"] <= end:
        refresh_end = min(state["next_page"] - 1, end)
        for page_no in range(1, refresh_end + 1):
            stats = page_with_retry(page_no, first_html if page_no == 1 else "")
            note(page_no, stats)
            first_html = ""
            if stats["caught_up"]:
                break
        for page_no in range(max(state["next_page"], 1), end + 1):
            stats = page_with_retry(page_no, first_html if page_no == 1 else "")
            note(page_no, stats)
            first_html = ""
            state["next_page"] = page_no + 1
            save_state(state_path, state)
    else:
        for page_no in range(1, end + 1):
            stats = page_with_retry(page_no, first_html if page_no == 1 else "")
            note(page_no, stats)
            first_html = ""
            if stats["caught_up"]:
                print(f"{category} caught up at page {page_no}", flush=True)
                break
    if added_ids:
        try:
            stubs = flag_stubs(conn, added_ids)
            print(f"{category} now-printing posters flagged: {len(stubs)}", flush=True)
        except Exception as exc:
            print(f"{category} poster probe failed: {exc}", file=sys.stderr, flush=True)
    return site, {"category": category, "added": added, "skipped": skipped, "next_page": state["next_page"]}


def main() -> None:
    parser = argparse.ArgumentParser(description="Scrape sehuatang no-subtitle JAV into titles.sqlite")
    parser.add_argument("--pages", type=int, default=0, help="Max pages per forum (0 = all)")
    parser.add_argument(
        "--only",
        choices=(UNCENSORED, CENSORED),
        default="",
        help="Scrape one catalog",
    )
    args = parser.parse_args()
    LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    lock_handle = LOCK_PATH.open("a")
    try:
        fcntl.flock(lock_handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("nosub scrape already running")
        return
    feeds = [feed for feed in FEEDS if not args.only or feed["category"] == args.only]
    conn = sqlite3.connect(TITLES_SQLITE, timeout=120)
    conn.execute("PRAGMA busy_timeout=120000")
    ids_lower, by_key = load_index(conn)
    bundled = load_bundled_overlay()
    site: Site | None = None
    try:
        for feed in feeds:
            site, stats = run_feed(site, feed, conn, ids_lower, by_key, bundled, args.pages)
            print(
                f"{stats['category']}: added={stats['added']} skipped={stats['skipped']} next_page={stats['next_page']}",
                flush=True,
            )
    finally:
        if site is not None:
            site.close()
        conn.close()


if __name__ == "__main__":
    main()
