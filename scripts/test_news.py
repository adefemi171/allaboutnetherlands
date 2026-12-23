from datetime import date
import json
from pathlib import Path
import unittest

import news

TODAY = date(2026, 12, 24)
CARD = b"""<!DOCTYPE html><article><h3><a href="/en/news/fees"><span>Fees and required amounts for 2027</span></a></h3>
<time datetime="16 December 2026"></time></article>"""


class NewsTest(unittest.TestCase):
    def test_allowed_hosts_and_dates(self):
        rows = news.extract("IND", CARD + CARD, TODAY)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["url"], "https://ind.nl/en/news/fees")
        self.assertEqual(rows[0]["topic"], "Immigration")
        self.assertEqual(news.extract("IND", CARD, date(2026,12,1)), [])
        for url in ["https://ind.nl.example.com/news", "javascript:alert(1)", "//other.nl/link"]:
            self.assertFalse(news.approved("IND",url))
        with self.assertRaises(ValueError):
            news.extract("IND", b"<html>not an article</html>", TODAY)

    def test_rss_and_dutch_calendar(self):
        payload = b"""<rss><channel><item><title><![CDATA[Housing costs]]></title>
        <link>https://www.cbs.nl/en-gb/news/housing</link>
        <pubDate>Mon, 30 Nov 2026 23:30:00 +00:00</pubDate></item></channel></rss>"""
        self.assertEqual(news.extract("Statistics Netherlands",payload,TODAY)[0]["date"],"2026-12-01")
        with self.assertRaises(ValueError):
            news.listing(b'<!DOCTYPE rss [<!ENTITY x "x">]><rss>&x;</rss>')

    def test_archive_survives_failures_and_rollover(self):
        batches = {"IND": news.extract("IND", CARD,TODAY), "NS":[], "Belastingdienst":[]}
        empty = dict(checked="2026-12-23",sources=[],items=[])
        old = news.merge(empty,batches,TODAY)
        self.assertEqual(news.merge(old,batches,TODAY),old)
        self.assertEqual(news.merge(old,{k:[] for k in batches},date(2027,1,1))["items"],old["items"])
        with self.assertRaises(RuntimeError):
            news.merge(old,{"IND":[]},TODAY)

    def test_release(self):
        records = json.loads(news.DATA.read_text())
        self.assertGreaterEqual(len(records["sources"]),3)
        seen = set()
        for row in records["items"]:
            self.assertTrue(news.approved(row["source"],row["url"]))
            self.assertLessEqual(date.fromisoformat(row["date"]),date.fromisoformat(records["checked"]))
            self.assertNotIn(row["url"],seen)
            seen.add(row["url"])
        self.assertTrue(seen)
        ids = set()
        for brief in json.loads(Path("src/data/expat-briefs.json").read_text()):
            self.assertNotIn(brief["id"],ids)
            ids.add(brief["id"])
            self.assertTrue(brief["sources"])
            for label,url in brief["sources"]:
                self.assertTrue(label and url.startswith("https://"))
            if brief.get("guide"):
                self.assertTrue(Path("src/content/guides",brief["guide"]+".md").is_file())


if __name__ == "__main__":
    unittest.main()
