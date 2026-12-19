export function normalizeName(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[\u2019\u2018`]/g, "'")
    .replace(/\|/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9']+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const TRAIL_ALIASES = {
  "upper valley": "u valley",
  "lower valley": "l valley",
  "burton's cutoff": "burton's",
  "bobcat chute": "bobcat shoot",
  "victoria connector": "connector",
  "1900 road": "1 900 road",
  "2200 road": "2 200 road",
  "10th mountain division glades": "10th mt division glades",
  "wilmington trail": "the wilmington trail",
};

export const LIFT_ALIASES = {
  "coyote carpet": "coyote cruiser",
  "lookout mountain": "lookout mountain triple",
};

export const UNMAPPED_TRAILS = new Set([
  "fox island",
  "high country road",
  "tollhouse",
  "pipe dream",
]);

export function canonicalLiftName(name) {
  const key = normalizeName(name);
  if (key.startsWith("cloudsplitter gondola")) return "Cloudsplitter Gondola";
  return String(name || "").trim();
}

export function trailOsmKeys(officialName) {
  const key = normalizeName(officialName);
  if (key === "the slides") {
    return [1, 2, 3, 4, 5, 6, 7].map((n) => `slide ${n}`);
  }
  const keys = [key];
  if (TRAIL_ALIASES[key]) keys.push(TRAIL_ALIASES[key]);
  return keys;
}

export function liftOsmKey(officialName) {
  const key = normalizeName(canonicalLiftName(officialName));
  return LIFT_ALIASES[key] || key;
}

export function isUnmappedTrail(name) {
  return UNMAPPED_TRAILS.has(normalizeName(name));
}

export function mergeTrailRows(rows) {
  const byName = new Map();
  for (const row of rows) {
    const key = normalizeName(row.name);
    const prev = byName.get(key);
    if (!prev) {
      byName.set(key, {
        ...row,
        areas: [row.area],
      });
      continue;
    }
    if (row.area && !prev.areas.includes(row.area)) prev.areas.push(row.area);
    if (row.status === "open") prev.status = "open";
    else if (row.status === "on-hold" && prev.status !== "open") prev.status = "on-hold";
    prev.groomed = prev.groomed || row.groomed;
    prev.snowmaking = prev.snowmaking || row.snowmaking;
    prev.glades = prev.glades || row.glades;
    prev.freestyle = prev.freestyle || row.freestyle;
    prev.moguls = prev.moguls || row.moguls;
    if (!prev.difficulty && row.difficulty) prev.difficulty = row.difficulty;
    if (prev.area === "Terrain Parks" && row.area !== "Terrain Parks") prev.area = row.area;
  }
  return [...byName.values()];
}

export function mergeLiftRows(rows) {
  const byName = new Map();
  for (const row of rows) {
    const name = canonicalLiftName(row.name);
    const key = normalizeName(name);
    const prev = byName.get(key);
    if (!prev) {
      byName.set(key, { ...row, name });
      continue;
    }
    if (row.status === "open") prev.status = "open";
    else if (row.status === "on-hold" && prev.status !== "open") prev.status = "on-hold";
    if (!prev.hours && row.hours) prev.hours = row.hours;
  }
  return [...byName.values()];
}
