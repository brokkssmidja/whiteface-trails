import { normalizeName } from "./match.js";

export const DIFFICULTY_ORDER = {
  easier: 0,
  more_difficult: 1,
  most_difficult: 2,
  expert: 3,
};

export function defaultFilters() {
  return {
    openOnly: false,
    groomed: false,
    difficulties: {
      easier: true,
      more_difficult: true,
      most_difficult: true,
      expert: true,
    },
    query: "",
    sort: "area",
  };
}

export function trailPassesFilters(trail, filters) {
  if (filters.openOnly && trail.status !== "open") return false;
  if (filters.groomed && !trail.groomed) return false;
  if (trail.difficulty && filters.difficulties[trail.difficulty] === false) return false;
  const q = normalizeName(filters.query);
  if (q) {
    const hay = normalizeName(`${trail.name} ${trail.area} ${(trail.areas || []).join(" ")}`);
    if (!hay.includes(q)) return false;
  }
  return true;
}

export function liftPassesFilters(lift, filters) {
  if (filters.openOnly && lift.status !== "open") return false;
  const q = normalizeName(filters.query);
  if (q && !normalizeName(`${lift.name} ${lift.type || ""}`).includes(q)) return false;
  return true;
}

export function sortItems(items, sort, kind) {
  const copy = [...items];
  const statusRank = { open: 0, "on-hold": 1, closed: 2 };
  copy.sort((a, b) => {
    if (sort === "open") {
      const d = (statusRank[a.status] ?? 9) - (statusRank[b.status] ?? 9);
      if (d) return d;
    } else if (sort === "difficulty" && kind === "trail") {
      const d = (DIFFICULTY_ORDER[a.difficulty] ?? 9) - (DIFFICULTY_ORDER[b.difficulty] ?? 9);
      if (d) return d;
    } else if (sort === "area" && kind === "trail") {
      const d = String(a.area || "").localeCompare(String(b.area || ""));
      if (d) return d;
    }
    return String(a.name).localeCompare(String(b.name));
  });
  return copy;
}

export function summarize(lifts, trails) {
  const openLifts = lifts.filter((row) => row.status === "open").length;
  const openTrails = trails.filter((row) => row.status === "open").length;
  return {
    openLifts,
    liftCount: lifts.length,
    openTrails,
    trailCount: trails.length,
  };
}
