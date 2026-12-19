#!/usr/bin/env python3
"""Build Whiteface lift/trail GeoJSON from OpenStreetMap XML."""

from __future__ import annotations

import json
import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from names import (  # noqa: E402
    OSM_DIFFICULTY,
    lift_osm_key,
    normalize_name,
    trail_osm_keys,
)

OSM_PATH = ROOT / "data" / "source" / "map.osm"
OUT_PATH = ROOT / "data" / "whiteface-osm.geojson"
META_PATH = ROOT / "data" / "map-meta.json"

AERIALWAYS = {"chair_lift", "gondola", "magic_carpet", "cable_car", "mixed_lift"}
LANDMARKS = {
    "Whiteface Mountain": "Summit",
    "Little Whiteface Mountain": "Little Whiteface",
    "Lookout Mountain": "Lookout",
    "Bear Den Mountain": "Bear Den",
}


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dlon = math.radians(lon2 - lon1)
    y = math.sin(dlon) * math.cos(phi2)
    x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(dlon)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def line_coords(nds: list[str], nodes: dict[str, tuple[float, float]]) -> list[list[float]]:
    coords = []
    for ref in nds:
        if ref in nodes:
            lat, lon = nodes[ref]
            coords.append([lon, lat])
    return coords


def centroid(coords: list[list[float]]) -> list[float]:
    if not coords:
        return [0.0, 0.0]
    lon = sum(pt[0] for pt in coords) / len(coords)
    lat = sum(pt[1] for pt in coords) / len(coords)
    return [lon, lat]


def parse_osm(path: Path) -> tuple[dict, list, list, dict]:
    nodes: dict[str, tuple[float, float]] = {}
    node_tags: dict[str, dict[str, str]] = {}
    ways: list[dict] = []
    for event, elem in ET.iterparse(path, events=("end",)):
        if elem.tag == "node":
            nodes[elem.attrib["id"]] = (float(elem.attrib["lat"]), float(elem.attrib["lon"]))
            tags = {t.attrib["k"]: t.attrib["v"] for t in elem.findall("tag")}
            if tags:
                node_tags[elem.attrib["id"]] = tags
            elem.clear()
        elif elem.tag == "way":
            tags = {t.attrib["k"]: t.attrib["v"] for t in elem.findall("tag")}
            nds = [n.attrib["ref"] for n in elem.findall("nd")]
            ways.append({"id": elem.attrib["id"], "nds": nds, "tags": tags})
            elem.clear()
    return nodes, ways, node_tags


def way_centroid(way: dict, nodes: dict[str, tuple[float, float]]) -> tuple[float, float] | None:
    pts = [nodes[ref] for ref in way["nds"] if ref in nodes]
    if not pts:
        return None
    lat = sum(p[0] for p in pts) / len(pts)
    lon = sum(p[1] for p in pts) / len(pts)
    return lat, lon


def main() -> int:
    nodes, ways, node_tags = parse_osm(OSM_PATH)

    osm_trails: dict[str, list[dict]] = {}
    osm_lifts: dict[str, dict] = {}
    features: list[dict] = []

    for way in ways:
        tags = way["tags"]
        name = tags.get("name", "").strip()
        coords = line_coords(way["nds"], nodes)
        if len(coords) < 2:
            continue
        if tags.get("piste:type") == "downhill" and name:
            osm_trails.setdefault(normalize_name(name), []).append(
                {"way": way, "coords": coords, "name": name, "tags": tags}
            )
        elif tags.get("aerialway") in AERIALWAYS and name:
            osm_lifts[normalize_name(name)] = {
                "way": way,
                "coords": coords,
                "name": name,
                "tags": tags,
            }

    official = json.loads((ROOT / "data" / "official-names.json").read_text(encoding="utf-8"))

    matched_osm_trails: set[str] = set()
    for trail_name in official["trails"]:
        keys = trail_osm_keys(trail_name)
        hits = []
        for key in keys:
            hits.extend(osm_trails.get(key, []))
        if not hits:
            continue
        for hit in hits:
            matched_osm_trails.add(normalize_name(hit["name"]))
            tags = hit["tags"]
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "id": f"trail:{trail_name}:{hit['way']['id']}",
                        "kind": "trail",
                        "name": trail_name,
                        "osm_name": hit["name"],
                        "osm_id": int(hit["way"]["id"]),
                        "difficulty": OSM_DIFFICULTY.get(tags.get("piste:difficulty", ""), ""),
                        "mapped": True,
                    },
                    "geometry": {"type": "LineString", "coordinates": hit["coords"]},
                }
            )

    unmatched_official = [
        name
        for name in official["trails"]
        if not any(osm_trails.get(key) for key in trail_osm_keys(name))
    ]

    for lift_name in official["lifts"]:
        key = lift_osm_key(lift_name)
        hit = osm_lifts.get(key) or osm_lifts.get(normalize_name(lift_name))
        if not hit:
            raise SystemExit(f"Unmapped lift: {lift_name}")
        tags = hit["tags"]
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": f"lift:{lift_name}",
                    "kind": "lift",
                    "name": lift_name,
                    "osm_name": hit["name"],
                    "osm_id": int(hit["way"]["id"]),
                    "lift_type": tags.get("aerialway", ""),
                    "mapped": True,
                },
                "geometry": {"type": "LineString", "coordinates": hit["coords"]},
            }
        )
        mid = centroid(hit["coords"])
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": f"lift-label:{lift_name}",
                    "kind": "lift-label",
                    "name": lift_name,
                    "mapped": True,
                },
                "geometry": {"type": "Point", "coordinates": mid},
            }
        )

    # Trail label points at line midpoints.
    seen_labels: set[str] = set()
    for feat in list(features):
        if feat["properties"]["kind"] != "trail":
            continue
        label_key = feat["properties"]["name"]
        if label_key in seen_labels and label_key != "The Slides":
            continue
        if label_key == "The Slides":
            label_key = f"The Slides:{feat['properties']['osm_name']}"
        seen_labels.add(feat["properties"]["name"] if feat["properties"]["name"] != "The Slides" else label_key)
        coords = feat["geometry"]["coordinates"]
        mid = coords[len(coords) // 2]
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": f"trail-label:{feat['properties']['id']}",
                    "kind": "trail-label",
                    "name": feat["properties"]["name"]
                    if feat["properties"]["name"] != "The Slides"
                    else feat["properties"]["osm_name"],
                    "official": feat["properties"]["name"],
                    "mapped": True,
                },
                "geometry": {"type": "Point", "coordinates": mid},
            }
        )

    landmarks = {}
    for node_id, tags in node_tags.items():
        name = tags.get("name")
        if name in LANDMARKS and node_id in nodes:
            lat, lon = nodes[node_id]
            landmarks[LANDMARKS[name]] = (lat, lon)
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "id": f"landmark:{LANDMARKS[name]}",
                        "kind": "landmark",
                        "name": LANDMARKS[name],
                    },
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                }
            )

    for way in ways:
        tags = way["tags"]
        if tags.get("name") in {"Whiteface Base Lodge", "Bear Den Lodge"}:
            c = way_centroid(way, nodes)
            if not c:
                continue
            label = "Base Lodge" if tags["name"] == "Whiteface Base Lodge" else "Bear Den"
            if label == "Bear Den" and "Bear Den" in landmarks:
                # Keep a single Bear Den label at the lodge.
                landmarks["Bear Den Lodge"] = c
                features[:] = [
                    feat
                    for feat in features
                    if not (
                        feat["properties"].get("kind") == "landmark"
                        and feat["properties"].get("name") == "Bear Den"
                    )
                ]
                features.append(
                    {
                        "type": "Feature",
                        "properties": {
                            "id": "landmark:Bear Den Lodge",
                            "kind": "landmark",
                            "name": "Bear Den",
                        },
                        "geometry": {"type": "Point", "coordinates": [c[1], c[0]]},
                    }
                )
            else:
                landmarks[label] = c
                features.append(
                    {
                        "type": "Feature",
                        "properties": {
                            "id": f"landmark:{label}",
                            "kind": "landmark",
                            "name": label,
                        },
                        "geometry": {"type": "Point", "coordinates": [c[1], c[0]]},
                    }
                )

    line_coords_all = [
        pt
        for feat in features
        if feat["geometry"]["type"] == "LineString"
        for pt in feat["geometry"]["coordinates"]
    ]
    lons = [pt[0] for pt in line_coords_all]
    lats = [pt[1] for pt in line_coords_all]
    bounds = [min(lons), min(lats), max(lons), max(lats)]
    center = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]

    base = landmarks.get("Base Lodge", (44.3536759, -73.8615006))
    summit = landmarks.get("Summit", (44.3657845, -73.9029843))
    # 315° is northwest: summit, Little Whiteface, and Lookout sit at the top,
    # with Base Lodge and Bear Den at the bottom.
    bearing = 315.0

    collection = {
        "type": "FeatureCollection",
        "attribution": "© OpenStreetMap contributors",
        "features": features,
    }
    OUT_PATH.write_text(json.dumps(collection, ensure_ascii=False) + "\n", encoding="utf-8")

    meta = {
        "center": center,
        "bounds": bounds,
        "bearing": bearing,
        "zoom": 13.15,
        "pitch": 0,
        "unmapped_trails": unmatched_official,
        "trail_features": sum(1 for f in features if f["properties"]["kind"] == "trail"),
        "lift_features": sum(1 for f in features if f["properties"]["kind"] == "lift"),
        "attribution": "© OpenStreetMap contributors",
    }
    META_PATH.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")

    print(
        f"Wrote {OUT_PATH} · {meta['trail_features']} trail lines · "
        f"{meta['lift_features']} lifts · bearing {bearing} · unmapped {unmatched_official}"
    )
    extra = sorted(set(osm_trails) - matched_osm_trails)
    if extra:
        print("Unmatched OSM trail keys:", extra)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
