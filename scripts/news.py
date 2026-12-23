"""Collect dated, attributed links only. Editorial summaries live separately.
Run from the root with Python 3.11+ and no third-party packages.
"""
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree
from zoneinfo import ZoneInfo

ZONE = ZoneInfo("Europe/Amsterdam")
DATA = Path("src/data/official-news.json")
SOURCES = {
    "IND": "https://ind.nl/en/news",
    "Belastingdienst": "https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/berichten/nieuws/rss/nieuwsfeed_actueel_particulier.xml",
    "NS": "https://nieuws.ns.nl/feed/",
    "Statistics Netherlands": "https://www.cbs.nl/en-gb/rss-feeds/all-news-items",
    "The Hague International Centre": "https://www.thehagueinternationalcentre.nl/news",
}
# Broad enough for newcomers, narrow enough to exclude corporate press notices.
TOPICS = [
    ("Nigeria & West Africa", r"nigeria|ghana|west africa|lagos|abuja|accra"),
    ("Immigration", r"fees and required amounts|migran|residen(?:cy|ce)|permit|naturalis|citizenship|blue card|sponsor|visa|family reun|asylum|inburgering"),
    ("Housing", r"\brent\b|\brental|\btenan|house price|housing|home.owner|mortgage|huur"),
    ("Health & family", r"health insurance|zorgtoeslag|childcare|kindgebonden|kinderopvang|child benefit|school enrol"),
    ("Money & work", r"benefit|salary|salaries|tax\b|taxes|taxation|income|inflation|unemploy|job market|labour market|wages|arbeidskorting|toeslag|inkomen|loonbelasting|aangifte|business newsletter"),
    ("Travel", r"commut|public transport|timetable|treinkaart|treinreis nu|nachttrein|werkzaamheden|geen treinen|dienstregeling|treinverkeer|treintarief|spoorwerk"),
    ("Local life", r"expat|newcomer|internationals|city hall|upcoming changes|\bevents\b|festival|tradition|christmas|new year|dutch language|bank holiday"),
]


def topic_for(title):
    if re.search(r"unemployment|labour market", title, re.I):
        return "Money & work"
    for topic, pattern in TOPICS:
        if re.search(pattern, title, re.I):
            return topic


def approved(source, url):
    parts = urlsplit(url)
    return (parts.scheme == "https" and parts.netloc == urlsplit(SOURCES[source]).netloc
            and parts.path.startswith("/") and not re.search(r"[\s\\\x00-\x1f]", url))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def download(url):
    request = Request(url, headers={"User-Agent": "AllAboutNetherlands/1.0 (+https://allaboutnetherlands.nl/about/)"})
    with build_opener(NoRedirect).open(request, timeout=18) as response:
        payload = response.read(2_000_001)
    if len(payload) > 2_000_000:
        raise ValueError("Oversize listing")
    return payload


class Cards(HTMLParser):
    """Both the IND and The Hague publish article cards with a heading and time."""
    def __init__(self):
        super().__init__()
        self.entries = []
        self.card = None
        self.heading = False

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "article":
            self.card = {"title": "", "url": "", "date": ""}
            self.heading = False
        if self.card is not None:
            if tag == "h3":
                self.heading = True
            if tag == "a" and self.heading:
                self.card["url"] = values.get("href", "")
            if tag == "time":
                self.card["date"] = values.get("datetime", "")

    def handle_data(self, text):
        if self.card is not None and self.heading:
            self.card["title"] += text

    def handle_endtag(self, tag):
        if tag == "h3":
            self.heading = False
        if tag == "article" and self.card is not None:
            self.entries.append(self.card)
            self.card = None


def listing(payload):
    if b"<html" in payload[:500].lower() or payload.lstrip().lower().startswith(b"<!doctype html"):
        parser = Cards()
        parser.feed(payload.decode("utf-8-sig"))
        return parser.entries
    if re.search(br"<!DOCTYPE|<!ENTITY", payload, re.I):
        raise ValueError("Unexpected XML declaration")
    root = ElementTree.fromstring(payload)
    return [{"title": item.findtext("title"), "url": item.findtext("link"), "date": item.findtext("pubDate")}
            for item in root.findall("./channel/item")]


def local_day(raw):
    if re.match(r"^\d{4}-", raw):
        stamp = datetime.fromisoformat(raw)
    elif "," in raw:
        stamp = parsedate_to_datetime(re.sub(r"([+-]\d\d):(\d\d)$", r"\1\2", raw))
    else:
        stamp = datetime.strptime(raw, "%d %B %Y")
    return (stamp.astimezone(ZONE) if stamp.tzinfo else stamp).date()


def extract(source, payload, today):
    results = {}
    valid = 0
    for card in listing(payload):
        title = " ".join((card["title"] or "").split())
        link = (card["url"] or "").strip()
        if not title or len(title) > 190 or not link or re.search(r"[<>]|[\u202a-\u202e]", title):
            continue
        url = urljoin(SOURCES[source], link).split("#")[0]
        if not approved(source, url):
            continue
        try:
            day = local_day((card["date"] or "").strip())
        except (ValueError, TypeError, OverflowError):
            continue
        valid += 1
        topic = topic_for(title)
        if topic and date(2026, 11, 1) <= day <= today and (today - day).days <= 55:
            results[url] = dict(date=day.isoformat(), title=title, url=url, source=source, topic=topic)
    if not valid:
        raise ValueError("No valid dated records")
    return list(results.values())


def merge(previous, batches, today):
    if len(batches) < 3:
        raise RuntimeError("Too few sources responded. Keeping the last successful edition.")
    by_url = {item["url"]: item for item in previous["items"]}
    for batch in batches.values():
        for item in batch:
            existing = by_url.get(item["url"])
            if not existing or item["date"] >= existing["date"]:
                # Preserve the month of first publication if a publisher edits a headline.
                by_url[item["url"]] = dict(item, date=existing["date"] if existing else item["date"])
    items = sorted(by_url.values(), key=lambda row: (row["date"], row["url"]), reverse=True)
    checked = date.fromisoformat(previous["checked"])
    sources = sorted(batches)
    expired = any(checked <= date.fromisoformat(b["date"]) < today for b in
                  json.loads(Path("src/data/expat-briefs.json").read_text()) if b.get("date"))
    if (not expired and items == previous["items"] and sources == previous["sources"] and
            checked.strftime("%Y-%m") == today.strftime("%Y-%m") and today - checked < timedelta(days=7)):
        return previous
    return dict(checked=today.isoformat(), sources=sources, items=items)


def main():
    today = datetime.now(ZONE).date()
    def fetch(source):
        for attempt in range(2):
            try:
                return extract(source, download(SOURCES[source]), today)
            except Exception as error:
                if attempt:
                    print(f"::warning::{source} unavailable ({type(error).__name__}), keeping older links")
                    return None
                time.sleep(2)

    with ThreadPoolExecutor(max_workers=5) as pool:
        batches = {s: rows for s, rows in zip(SOURCES, pool.map(fetch, SOURCES)) if rows is not None}
    for s, rows in batches.items():
        print(f"{s} — {len(rows)} relevant notices")
    previous = json.loads(DATA.read_text()) if DATA.exists() else {"checked":"2000-01-01","sources":[],"items":[]}
    current = merge(previous, batches, today)
    if not current["items"]:
        sys.exit("No notices available")
    if current != previous:
        DATA.write_text(json.dumps(current, ensure_ascii=False, indent=2) + "\n")
    print(f"{len(current['items'])} notices in archive. Changed: {current != previous}")


if __name__ == "__main__":
    main()
