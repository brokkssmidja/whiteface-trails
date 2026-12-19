#!/usr/bin/env python3
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from fetch_conditions import parse_conditions  # noqa: E402
from names import canonical_lift_name, normalize_name, trail_osm_keys  # noqa: E402

FIXTURE = ROOT / "tests" / "fixtures" / "chrome.html"


class FetchConditionsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.payload = parse_conditions(FIXTURE.read_text(encoding="utf-8"))

    def test_updated_timestamp(self):
        self.assertEqual(self.payload["updated"], "6:04 AM , December 19, 2026")

    def test_lift_rows(self):
        lifts = self.payload["lifts"]
        self.assertEqual(len(lifts), 12)
        by_name = {row["name"]: row for row in lifts}
        self.assertEqual(by_name["Face Lift"]["status"], "open")
        self.assertEqual(by_name["Summit Quad"]["status"], "open")
        self.assertEqual(by_name["Cloudsplitter Gondola"]["status"], "open")
        self.assertEqual(by_name["Cub Carpet"]["status"], "closed")
        self.assertEqual(by_name["Face Lift"]["hours"], "08:30 AM - 04:00 PM")
        self.assertEqual(by_name["Face Lift"]["type"], "Quad")
        self.assertEqual(by_name["Cloudsplitter Gondola"]["type"], "Gondola")

    def test_unique_open_counts_ignore_header(self):
        open_lifts = {
            canonical_lift_name(row["name"])
            for row in self.payload["lifts"]
            if row["status"] == "open"
        }
        open_trails = {row["name"] for row in self.payload["trails"] if row["status"] == "open"}
        unique_trails = {row["name"] for row in self.payload["trails"]}
        self.assertEqual(open_lifts, {"Face Lift", "Summit Quad", "Cloudsplitter Gondola"})
        self.assertEqual(len(open_trails), 12)
        self.assertEqual(len(unique_trails), 100)
        self.assertIn("Boreen", open_trails)
        self.assertIn("Mixing Bowl", open_trails)

    def test_trail_fields(self):
        trails = {(row["area"], row["name"]): row for row in self.payload["trails"]}
        boreen = trails[("Main Valley Area", "Boreen")]
        self.assertEqual(boreen["status"], "open")
        self.assertEqual(boreen["difficulty"], "easier")
        self.assertTrue(boreen["groomed"])
        broadway = trails[("Main Valley Area", "Broadway")]
        self.assertEqual(broadway["difficulty"], "more_difficult")
        easy = trails[("Main Valley Area", "Easy Street")]
        self.assertTrue(easy["snowmaking"])
        slides = trails[("Glades and Slides", "The Slides")]
        self.assertTrue(slides["glades"])
        self.assertEqual(slides["difficulty"], "expert")

    def test_areas_present(self):
        areas = {row["area"] for row in self.payload["trails"]}
        self.assertEqual(
            areas,
            {
                "Main Valley Area",
                "Lower Mountain",
                "Bear Den Mountain",
                "Little Whiteface",
                "Lookout Mountain",
                "Whiteface Summit",
                "Terrain Parks",
                "Glades and Slides",
            },
        )


class NameMatchingTests(unittest.TestCase):
    def test_alias_table(self):
        self.assertEqual(trail_osm_keys("Upper Valley"), ["upper valley", "u valley"])
        self.assertEqual(trail_osm_keys("Burton’s Cutoff")[-1], "burton's")
        self.assertEqual(trail_osm_keys("The Slides"), [f"slide {i}" for i in range(1, 8)])
        self.assertEqual(normalize_name("Ilmar’s Alley"), "ilmar's alley")

    def test_geojson_coverage(self):
        geo = json.loads((ROOT / "data" / "whiteface-osm.geojson").read_text(encoding="utf-8"))
        meta = json.loads((ROOT / "data" / "map-meta.json").read_text(encoding="utf-8"))
        lifts = [f for f in geo["features"] if f["properties"]["kind"] == "lift"]
        trails = [f for f in geo["features"] if f["properties"]["kind"] == "trail"]
        self.assertEqual(len(lifts), 11)
        self.assertEqual(len(trails), 102)
        self.assertEqual(
            meta["unmapped_trails"],
            ["Fox Island", "High Country Road", "Tollhouse", "Pipe Dream"],
        )
        slides = [f["properties"]["osm_name"] for f in trails if f["properties"]["name"] == "The Slides"]
        self.assertEqual(sorted(slides), [f"Slide {i}" for i in range(1, 8)])
        self.assertAlmostEqual(meta["bearing"], 315.0, places=1)


if __name__ == "__main__":
    unittest.main()
