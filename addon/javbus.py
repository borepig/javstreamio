"""JAV metadata from javbus.com when JavDB is blocked.

One page per code. The age gate is the `dv=1` cookie. Results are cached,
including misses, so a resume does not repeat lookups.
"""
from __future__ import annotations

import atexit
import json
import os
import re
import time
from pathlib import Path

import requests
from bs4 import BeautifulSoup

JAVBUS = "https://www.javbus.com"
CACHE_FILE = Path(__file__).resolve().parent / ".javbus_cache.json"
DELAY = float(os.environ.get("JAVBUS_DELAY", "0.35"))
_SESSION: requests.Session | None = None
_CACHE: dict | None = None
_UNSAVED = 0
_CODE_RE = re.compile(r"(?i)^([A-Z]{2,10})-(\d{2,6})$")


def _session() -> requests.Session:
    global _SESSION
    if _SESSION is None:
        _SESSION = requests.Session()
        _SESSION.headers["User-Agent"] = (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
        )
        _SESSION.cookies.set("dv", "1", domain="javbus.com", path="/")
    return _SESSION


def _load_cache() -> dict:
    global _CACHE
    if _CACHE is None:
        if CACHE_FILE.exists():
            try:
                _CACHE = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                _CACHE = {}
        else:
            _CACHE = {}
    return _CACHE


def _save_cache(cache: dict) -> None:
    global _UNSAVED
    CACHE_FILE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    _UNSAVED = 0


def _remember(code: str, value: dict) -> None:
    global _UNSAVED
    cache = _load_cache()
    cache[code] = value
    _UNSAVED += 1
    if _UNSAVED >= 25:
        _save_cache(cache)


def _flush_cache() -> None:
    if _CACHE is not None and _UNSAVED:
        _save_cache(_CACHE)


atexit.register(_flush_cache)


def canonical_code(number: str) -> str:
    text = str(number or "").strip()
    text = re.sub(r"(?i)^jav:", "", text)
    text = re.sub(r"(?i)~ns$", "", text)
    match = _CODE_RE.match(text)
    if not match:
        return ""
    return f"{match.group(1).upper()}-{match.group(2)}"


def parse_javbus_html(html: str, code: str) -> dict | None:
    soup = BeautifulSoup(html or "", "html.parser")
    info = soup.select_one("div.info")
    if info is None:
        return None
    ident = info.select_one("span[style*='CC0000']")
    number = ident.get_text(strip=True) if ident else code
    if not number:
        return None
    genres: list[str] = []
    for anchor in info.select("span.genre a"):
        name = anchor.get_text(strip=True)
        if name and name not in genres:
            genres.append(name)
    cast: list[str] = []
    for anchor in info.select(".star-name a"):
        name = anchor.get_text(strip=True)
        if name and name not in cast:
            cast.append(name)
    fields: dict = {"number": number, "genres": genres, "cast": cast}
    for paragraph in info.select("p"):
        header = paragraph.select_one("span.header")
        label = header.get_text(" ", strip=True).rstrip(":：") if header else ""
        value = paragraph.get_text(" ", strip=True)
        if label and value.startswith(label):
            value = value[len(label):].lstrip(":： ").strip()
        if not value:
            continue
        if label == "發行日期":
            fields["released"] = value[:10]
        elif label == "長度":
            minutes = re.search(r"(\d+)", value)
            if minutes:
                fields["runtime"] = f"{minutes.group(1)} min"
        elif label == "導演":
            fields["director"] = value
        elif label == "製作商":
            fields["maker"] = value
        elif label == "發行商":
            fields["distributor"] = value
        elif label == "系列":
            fields["series"] = value
    heading = soup.select_one("h3")
    if heading:
        title = heading.get_text(" ", strip=True)
        title = re.sub(rf"(?i)^{re.escape(number)}\s*", "", title).strip()
        if title:
            fields["title"] = title
            fields["summary"] = title
    if not fields.get("genres") and not fields.get("title"):
        return None
    return fields


def _get(url: str) -> tuple[int, str]:
    try:
        response = _session().get(url, timeout=20, allow_redirects=True)
    except requests.RequestException as exc:
        print(f"javbus: GET {url} failed: {exc}", flush=True)
        return 0, ""
    if response.status_code == 200 and "div class=\"info\"" not in response.text and "div class='info'" not in response.text:
        # Age gate or an unexpected page. Treat it as a block, not a miss.
        if "driver-verify" in response.url:
            return 403, ""
    return response.status_code, response.text


def javbus_meta(number: str, allow_network: bool = True) -> dict | None:
    code = canonical_code(number)
    if not code:
        return None
    cache = _load_cache()
    cached = cache.get(code)
    if isinstance(cached, dict):
        if cached.get("miss"):
            return None
        return cached
    if not allow_network:
        return None
    status = 0
    html = ""
    for path in (f"{JAVBUS}/{code}", f"{JAVBUS}/uncensored/{code}"):
        status, html = _get(path)
        if status == 200 and html:
            fields = parse_javbus_html(html, code)
            time.sleep(DELAY)
            if fields:
                _remember(code, fields)
                return fields
            break
        if status in (403, 429):
            print(f"javbus: HTTP {status} {path}", flush=True)
            time.sleep(20)
            status, html = _get(path)
            if status == 200 and html:
                fields = parse_javbus_html(html, code)
                time.sleep(DELAY)
                if fields:
                    _remember(code, fields)
                    return fields
            return None
        time.sleep(DELAY)
    _remember(code, {"miss": True})
    return None
