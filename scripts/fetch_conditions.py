#!/usr/bin/env python3
"""Parse Whiteface live lift and trail conditions into data/status.json."""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from html import unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT = ROOT / "data" / "status.json"
CONDITIONS_URL = "https://whiteface.com/mountain/conditions/"

ROW_START_RE = re.compile(
    r'<div class="conditions-data-row (?P<kind>lifts|trails)-row">'
)
AREA_RE = re.compile(
    r'<header class="trails-mountain-area-header".*?<h3>(?P<area>.*?)</h3>',
    re.S,
)
UPDATED_RE = re.compile(
    r'<span class="last-update">\s*<span class="hidden">Updated:\s*</span>\s*(?P<updated>.*?)</span>',
    re.S,
)
TAG_RE = re.compile(r"<[^>]+>")
WHITESPACE_RE = re.compile(r"\s+")


def clean_text(value: str) -> str:
    text = unescape(TAG_RE.sub(" ", value or ""))
    return WHITESPACE_RE.sub(" ", text).strip()


def icon_title(block: str) -> str:
    match = re.search(r'title="([^"]+)"', block)
    if match:
        return unescape(match.group(1)).strip()
    match = re.search(r'alt="([^"]+)"', block)
    return unescape(match.group(1)).strip() if match else ""


def parse_status(block: str) -> str:
    blob = block.lower()
    if "on hold" in blob or "on-hold" in blob or "icon-on-hold" in blob:
        return "on-hold"
    if "closed" in blob or "icon-closed" in blob:
        return "closed"
    if "open" in blob or "icon-open" in blob:
        return "open"
    return "closed"


def parse_lift_type(block: str) -> str:
    title = icon_title(block).lower()
    src = block.lower()
    mapping = (
        ("gondola", "Gondola"),
        ("quad", "Quad"),
        ("triple", "Triple"),
        ("double", "Double"),
        ("surface", "Surface Lift"),
    )
    for needle, label in mapping:
        if needle in title or needle in src:
            return label
    return clean_text(block)


def parse_difficulty(block: str) -> str:
    blob = f"{icon_title(block)} {block}".lower()
    if "expert" in blob:
        return "expert"
    if "most difficult" in blob or "most-difficult" in blob:
        return "most_difficult"
    if "more difficult" in blob or "more-difficult" in blob:
        return "more_difficult"
    if "easier" in blob:
        return "easier"
    return ""


def parse_trail_flags(block: str) -> dict[str, bool]:
    blob = block.lower()
    return {
        "groomed": "groomed" in blob,
        "snowmaking": "snowmaking" in blob,
        "glades": "glades" in blob,
        "freestyle": "freestyle" in blob,
        "moguls": "moguls" in blob,
    }


def inner(block: str, class_name: str) -> str:
    match = re.search(
        rf'<div class="[^"]*{re.escape(class_name)}[^"]*">(.*?)</div>',
        block,
        re.S,
    )
    return match.group(1) if match else ""


def parse_lift_row(body: str) -> dict:
    return {
        "name": clean_text(inner(body, "lift-name") or inner(body, "data-name")),
        "type": parse_lift_type(inner(body, "lift-type") or inner(body, "data-type")),
        "status": parse_status(inner(body, "lift-icon") or inner(body, "data-icon")),
        "hours": clean_text(inner(body, "lift-time") or inner(body, "data-last")),
    }


def parse_trail_row(body: str, area: str) -> dict:
    flags = parse_trail_flags(inner(body, "trail-time") or inner(body, "data-last"))
    row = {
        "name": clean_text(inner(body, "trail-name") or inner(body, "data-name")),
        "area": area,
        "difficulty": parse_difficulty(inner(body, "trail-type") or inner(body, "data-type")),
        "status": parse_status(inner(body, "trail-icon") or inner(body, "data-icon")),
    }
    row.update(flags)
    return row


def iter_rows(html: str):
    for match in ROW_START_RE.finditer(html):
        start = match.end()
        depth = 1
        i = start
        while i < len(html) and depth:
            next_open = html.find("<div", i)
            next_close = html.find("</div>", i)
            if next_close == -1:
                break
            if next_open != -1 and next_open < next_close:
                depth += 1
                i = next_open + 4
            else:
                depth -= 1
                i = next_close + 6
        body = html[start : i - 6]
        yield match.group("kind"), body, match.start()


def parse_updated(html: str) -> str:
    match = UPDATED_RE.search(html)
    if not match:
        return ""
    return clean_text(match.group("updated")).strip(" ,")


def parse_conditions(html: str) -> dict:
    lifts = []
    for kind, body, _ in iter_rows(html):
        if kind != "lifts":
            continue
        row = parse_lift_row(body)
        if row["name"]:
            lifts.append(row)

    trails = []
    trails_html = html
    report_at = html.find("trails-report")
    if report_at != -1:
        trails_html = html[report_at:]
    area = ""
    tokens = sorted(
        [("area", m.start(), m) for m in AREA_RE.finditer(trails_html)]
        + [("row", start, (kind, body)) for kind, body, start in iter_rows(trails_html)],
        key=lambda item: item[1],
    )
    for kind, _, payload in tokens:
        if kind == "area":
            area = clean_text(payload.group("area"))
            continue
        row_kind, body = payload
        if row_kind != "trails":
            continue
        row = parse_trail_row(body, area)
        if row["name"]:
            trails.append(row)

    if not lifts or not trails:
        raise ValueError("Could not parse lift and trail rows from conditions HTML")

    return {
        "source": CONDITIONS_URL,
        "updated": parse_updated(html),
        "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "lifts": lifts,
        "trails": trails,
    }


def fetch_live_html(url: str = CONDITIONS_URL) -> str:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise SystemExit("Playwright is required to fetch live conditions") from exc

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(
            user_agent=(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/131.0.0.0 Safari/537.36"
            )
        )
        page.goto(url, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_selector("div.conditions-data-row.lifts-row", timeout=45000)
        html = page.content()
        browser.close()
        return html


def write_status(payload: dict, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def comparable(payload: dict) -> dict:
    clone = dict(payload)
    clone.pop("fetched_at", None)
    return clone


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--html", type=Path, help="Parse a saved conditions HTML file")
    ap.add_argument("--fetch", action="store_true", help="Fetch live conditions with Playwright")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = ap.parse_args(argv)

    if args.fetch:
        html = fetch_live_html()
    elif args.html:
        html = args.html.read_text(encoding="utf-8", errors="replace")
    else:
        fixture = ROOT / "tests" / "fixtures" / "chrome.html"
        html = fixture.read_text(encoding="utf-8", errors="replace")

    payload = parse_conditions(html)
    if args.out.exists():
        try:
            previous = json.loads(args.out.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            previous = None
        if previous and comparable(previous) == comparable(payload):
            payload["fetched_at"] = previous.get("fetched_at", payload["fetched_at"])

    write_status(payload, args.out)
    open_lifts = sum(1 for row in payload["lifts"] if row["status"] == "open")
    open_trails = len({row["name"] for row in payload["trails"] if row["status"] == "open"})
    print(
        f"Wrote {args.out} · {open_lifts} open lift rows · "
        f"{open_trails} unique open trails · updated {payload['updated']}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
