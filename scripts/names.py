"""Official Whiteface names and OSM aliases."""

from __future__ import annotations

import re
import unicodedata

TRAIL_ALIASES = {
    "upper valley": "u valley",
    "lower valley": "l valley",
    "burton's cutoff": "burton's",
    "bobcat chute": "bobcat shoot",
    "victoria connector": "connector",
    "1900 road": "1 900 road",
    "2200 road": "2 200 road",
    "10th mountain division glades": "10th mt division glades",
    "wilmington trail": "the wilmington trail",
}

LIFT_ALIASES = {
    "coyote carpet": "coyote cruiser",
    "lookout mountain": "lookout mountain triple",
    "cloudsplitter gondola ride winter": "cloudsplitter gondola",
    "cloudsplitter gondola ride | winter": "cloudsplitter gondola",
}

UNMAPPED_TRAILS = {
    "fox island",
    "high country road",
    "tollhouse",
    "pipe dream",
}

SLIDE_OSM_NAMES = [f"Slide {i}" for i in range(1, 8)]

DIFFICULTY_FROM_ICON = {
    "easier": "easier",
    "more difficult": "more_difficult",
    "most difficult": "most_difficult",
    "expert only": "expert",
}

OSM_DIFFICULTY = {
    "novice": "easier",
    "easy": "easier",
    "intermediate": "more_difficult",
    "advanced": "most_difficult",
    "expert": "expert",
    "extreme": "expert",
}


def normalize_name(value: str) -> str:
    text = unicodedata.normalize("NFKC", value or "")
    text = text.replace("\u2019", "'").replace("\u2018", "'").replace("`", "'")
    text = text.replace("|", " ")
    text = text.lower()
    text = re.sub(r"[^a-z0-9']+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def trail_osm_keys(official_name: str) -> list[str]:
    key = normalize_name(official_name)
    if key == "the slides":
        return [normalize_name(name) for name in SLIDE_OSM_NAMES]
    alias = TRAIL_ALIASES.get(key)
    keys = [key]
    if alias:
        keys.append(alias)
    return keys


def lift_osm_key(official_name: str) -> str:
    key = normalize_name(official_name)
    return LIFT_ALIASES.get(key, key)


def canonical_lift_name(name: str) -> str:
    key = normalize_name(name)
    if key.startswith("cloudsplitter gondola"):
        return "Cloudsplitter Gondola"
    return name.strip()
