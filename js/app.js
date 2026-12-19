import {
  canonicalLiftName,
  isUnmappedTrail,
  mergeLiftRows,
  mergeTrailRows,
  normalizeName,
} from "./match.js";
import {
  defaultFilters,
  liftPassesFilters,
  sortItems,
  summarize,
  trailPassesFilters,
} from "./filter.js";

const DIFF_LABEL = {
  easier: "Easier",
  more_difficult: "More Difficult",
  most_difficult: "Most Difficult",
  expert: "Expert Only",
};
const DIFF_COLOR = {
  easier: "#16a34a",
  more_difficult: "#2563eb",
  most_difficult: "#111827",
  expert: "#7c3aed",
};

const state = {
  filters: defaultFilters(),
  lifts: [],
  trails: [],
  geojson: null,
  meta: null,
  selected: null,
  map: null,
};

const els = {
  summary: document.getElementById("summary"),
  list: document.getElementById("list"),
  card: document.getElementById("card"),
  search: document.getElementById("search"),
  sort: document.getElementById("sort"),
  drawerToggle: document.getElementById("drawerToggle"),
  drawerClose: document.getElementById("drawerClose"),
};

function statusLabel(status) {
  if (status === "open") return "Open";
  if (status === "on-hold") return "On Hold";
  return "Closed";
}

function formatUpdated(value) {
  return String(value || "")
    .replace(/\s+,/g, ",")
    .replace(/,\s*December\s+\d{1,2},\s+\d{4}/, "")
    .trim();
}

async function loadJson(path) {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load ${path}`);
  return res.json();
}

function indexStatus() {
  const trails = new Map(state.trails.map((row) => [normalizeName(row.name), row]));
  const lifts = new Map(state.lifts.map((row) => [normalizeName(row.name), row]));
  return { trails, lifts };
}

function enrichGeojson() {
  const { trails, lifts } = indexStatus();
  for (const feature of state.geojson.features) {
    const props = feature.properties;
    if (props.kind === "trail" || props.kind === "trail-label") {
      const row = trails.get(normalizeName(props.official || props.name));
      props.status = row?.status || "closed";
      props.difficulty = row?.difficulty || props.difficulty || "more_difficult";
      props.groomed = !!row?.groomed;
      props.area = row?.area || "";
      props.open = props.status === "open" ? 1 : 0;
    } else if (props.kind === "lift" || props.kind === "lift-label") {
      const row = lifts.get(normalizeName(props.name));
      props.status = row?.status || "closed";
      props.open = props.status === "open" ? 1 : 0;
      props.hold = props.status === "on-hold" ? 1 : 0;
    }
  }
}

function trailFilterExpr() {
  const f = state.filters;
  const expr = ["all", ["==", ["get", "kind"], "trail"]];
  if (f.openOnly) expr.push(["==", ["get", "status"], "open"]);
  if (f.groomed) expr.push(["==", ["get", "groomed"], true]);
  const diffs = Object.entries(f.difficulties).filter(([, on]) => on).map(([key]) => key);
  if (diffs.length < 4) expr.push(["in", ["get", "difficulty"], ["literal", diffs]]);
  return expr;
}

function liftFilterExpr() {
  const expr = ["all", ["==", ["get", "kind"], "lift"]];
  if (state.filters.openOnly) expr.push(["==", ["get", "status"], "open"]);
  return expr;
}

function applyMapFilters() {
  const map = state.map;
  if (!map || !map.getSource("whiteface")) return;
  map.getSource("whiteface").setData(state.geojson);
  const trailFilter = trailFilterExpr();
  const liftFilter = liftFilterExpr();
  for (const id of ["trail-closed", "trail-open-casing", "trail-open", "trail-expert", "trail-label"]) {
    if (!map.getLayer(id)) continue;
    if (id === "trail-closed") {
      map.setFilter(id, ["all", trailFilter, ["!=", ["get", "status"], "open"]]);
    } else if (id === "trail-expert") {
      map.setFilter(id, ["all", trailFilter, ["==", ["get", "status"], "open"], ["==", ["get", "difficulty"], "expert"]]);
    } else if (id === "trail-open" || id === "trail-open-casing") {
      map.setFilter(id, ["all", trailFilter, ["==", ["get", "status"], "open"], ["!=", ["get", "difficulty"], "expert"]]);
    } else {
      map.setFilter(id, trailFilter);
    }
  }
  for (const id of ["lift-closed", "lift-open", "lift-hold", "lift-label"]) {
    if (!map.getLayer(id)) continue;
    if (id === "lift-closed") map.setFilter(id, ["all", liftFilter, ["==", ["get", "status"], "closed"]]);
    else if (id === "lift-open") map.setFilter(id, ["all", liftFilter, ["==", ["get", "status"], "open"]]);
    else if (id === "lift-hold") map.setFilter(id, ["all", liftFilter, ["==", ["get", "status"], "on-hold"]]);
    else map.setFilter(id, liftFilter);
  }
}

function addLayers(map) {
  map.addSource("whiteface", { type: "geojson", data: state.geojson });

  map.addLayer({
    id: "trail-closed",
    type: "line",
    source: "whiteface",
    filter: ["all", ["==", ["get", "kind"], "trail"], ["!=", ["get", "status"], "open"]],
    paint: {
      "line-color": "#9ca3af",
      "line-width": 1.4,
      "line-opacity": 0.55,
      "line-dasharray": [1.4, 1.6],
    },
  });
  map.addLayer({
    id: "trail-open-casing",
    type: "line",
    source: "whiteface",
    filter: ["all", ["==", ["get", "kind"], "trail"], ["==", ["get", "status"], "open"], ["!=", ["get", "difficulty"], "expert"]],
    paint: { "line-color": "#ffffff", "line-width": 6.5, "line-opacity": 0.95 },
  });
  map.addLayer({
    id: "trail-open",
    type: "line",
    source: "whiteface",
    filter: ["all", ["==", ["get", "kind"], "trail"], ["==", ["get", "status"], "open"], ["!=", ["get", "difficulty"], "expert"]],
    paint: {
      "line-color": [
        "match",
        ["get", "difficulty"],
        "easier", DIFF_COLOR.easier,
        "more_difficult", DIFF_COLOR.more_difficult,
        "most_difficult", DIFF_COLOR.most_difficult,
        "#2563eb",
      ],
      "line-width": 3.6,
    },
  });
  map.addLayer({
    id: "trail-expert",
    type: "line",
    source: "whiteface",
    filter: ["all", ["==", ["get", "kind"], "trail"], ["==", ["get", "status"], "open"], ["==", ["get", "difficulty"], "expert"]],
    paint: {
      "line-color": "#7c3aed",
      "line-width": 2.2,
      "line-gap-width": 2.2,
    },
  });
  map.addLayer({
    id: "lift-closed",
    type: "line",
    source: "whiteface",
    filter: ["all", ["==", ["get", "kind"], "lift"], ["==", ["get", "status"], "closed"]],
    paint: {
      "line-color": "#9ca3af",
      "line-width": 1.6,
      "line-opacity": 0.5,
      "line-dasharray": [1.2, 1.4],
    },
  });
  map.addLayer({
    id: "lift-open",
    type: "line",
    source: "whiteface",
    filter: ["all", ["==", ["get", "kind"], "lift"], ["==", ["get", "status"], "open"]],
    paint: { "line-color": "#ea580c", "line-width": 4.2 },
  });
  map.addLayer({
    id: "lift-hold",
    type: "line",
    source: "whiteface",
    filter: ["all", ["==", ["get", "kind"], "lift"], ["==", ["get", "status"], "on-hold"]],
    paint: { "line-color": "#f59e0b", "line-width": 4 },
  });
  map.addLayer({
    id: "trail-label",
    type: "symbol",
    source: "whiteface",
    minzoom: 13.5,
    filter: ["==", ["get", "kind"], "trail-label"],
    layout: {
      "text-field": ["get", "name"],
      "text-size": 11,
      "text-font": ["Open Sans Regular", "Noto Sans Regular"],
      "text-offset": [0, 0.6],
      "text-optional": true,
    },
    paint: {
      "text-color": "#1f2937",
      "text-halo-color": "#ffffff",
      "text-halo-width": 1.4,
    },
  });
  map.addLayer({
    id: "lift-label",
    type: "symbol",
    source: "whiteface",
    minzoom: 13.3,
    filter: ["==", ["get", "kind"], "lift-label"],
    layout: {
      "text-field": ["concat", "▲ ", ["get", "name"]],
      "text-size": 12,
      "text-font": ["Montserrat SemiBold", "Open Sans Bold", "Noto Sans Regular"],
      "text-optional": true,
    },
    paint: {
      "text-color": "#9a3412",
      "text-halo-color": "#ffffff",
      "text-halo-width": 1.5,
    },
  });
  map.addLayer({
    id: "landmark-label",
    type: "symbol",
    source: "whiteface",
    filter: ["==", ["get", "kind"], "landmark"],
    layout: {
      "text-field": ["get", "name"],
      "text-size": 12,
      "text-font": ["Montserrat SemiBold", "Open Sans Bold", "Noto Sans Regular"],
      "text-offset": [0, -0.8],
      "text-allow-overlap": true,
    },
    paint: {
      "text-color": "#0b3d5c",
      "text-halo-color": "#ffffff",
      "text-halo-width": 1.6,
    },
  });
  map.addLayer({
    id: "highlight",
    type: "line",
    source: "whiteface",
    filter: ["==", ["get", "id"], ""],
    paint: { "line-color": "#facc15", "line-width": 8, "line-opacity": 0.85 },
  });
}

function featureBounds(name, kind) {
  const coords = [];
  for (const feature of state.geojson.features) {
    if (feature.properties.kind !== kind) continue;
    const featureName = kind === "trail" ? feature.properties.name : feature.properties.name;
    if (normalizeName(featureName) !== normalizeName(name) && !(kind === "trail" && name === "The Slides" && feature.properties.name === "The Slides")) {
      continue;
    }
    if (kind === "trail" && feature.properties.name !== name) continue;
    coords.push(...feature.geometry.coordinates);
  }
  if (!coords.length) return null;
  const lons = coords.map((pt) => pt[0]);
  const lats = coords.map((pt) => pt[1]);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}

function showCard(item, kind) {
  const badges = [];
  badges.push(`<span class="badge ${item.status}">${statusLabel(item.status)}</span>`);
  if (kind === "trail" && item.difficulty) {
    badges.push(`<span class="badge ${item.difficulty}">${DIFF_LABEL[item.difficulty] || item.difficulty}</span>`);
  }
  if (item.groomed) badges.push(`<span class="badge">Groomed</span>`);
  if (item.snowmaking) badges.push(`<span class="badge">Snowmaking</span>`);
  if (item.glades) badges.push(`<span class="badge">Glades</span>`);
  if (item.freestyle) badges.push(`<span class="badge">Freestyle</span>`);
  if (kind === "trail" && isUnmappedTrail(item.name)) badges.push(`<span class="badge">Unmapped</span>`);
  const meta = kind === "lift"
    ? `${item.type || "Lift"}${item.hours ? " · " + item.hours : ""}`
    : (item.areas || [item.area]).filter(Boolean).join(" · ");
  els.card.hidden = false;
  els.card.innerHTML = `
    <button class="close" type="button" aria-label="Close">×</button>
    <h2>${item.name}</h2>
    <div class="meta">${meta}</div>
    <div class="badges">${badges.join("")}</div>
  `;
  els.card.querySelector(".close").onclick = () => {
    els.card.hidden = true;
  };
}

function highlight(name, kind) {
  state.selected = { name, kind };
  const ids = state.geojson.features
    .filter((f) => f.properties.kind === kind && f.properties.name === name)
    .map((f) => f.properties.id);
  if (state.map?.getLayer("highlight")) {
    state.map.setFilter("highlight", ids.length ? ["in", ["get", "id"], ["literal", ids]] : ["==", ["get", "id"], ""]);
  }
  renderList();
}

function selectItem(item, kind, { fly = true, closeDrawer = false } = {}) {
  highlight(item.name, kind);
  showCard(item, kind);
  if (fly && state.map) {
    const bounds = featureBounds(item.name, kind);
    if (bounds) {
      state.map.fitBounds(bounds, {
        padding: 70,
        maxZoom: 15.2,
        bearing: state.meta.bearing,
        duration: 700,
      });
    }
  }
  if (closeDrawer) document.body.classList.remove("drawer-open");
}

function renderSummary(updated) {
  const counts = summarize(state.lifts, state.trails);
  els.summary.textContent = `${counts.openLifts}/${counts.liftCount} lifts · ${counts.openTrails}/${counts.trailCount} trails · Updated ${formatUpdated(updated)}`;
}

function rowButton(item, kind) {
  const selected = state.selected && state.selected.kind === kind && state.selected.name === item.name;
  const mark = kind === "lift" ? "lift" : item.difficulty || "more_difficult";
  const unmapped = kind === "trail" && isUnmappedTrail(item.name) ? `<span class="unmapped">Unmapped</span>` : "";
  const sub = kind === "lift" ? (item.hours || item.type || "") : (item.area || "");
  return `<button type="button" class="row${selected ? " selected" : ""}" data-kind="${kind}" data-name="${item.name.replace(/"/g, "&quot;")}">
    <span class="mark ${mark}"></span>
    <span><span class="name">${item.name}${unmapped}</span><span class="sub">${sub}</span></span>
    <span class="tag ${item.status}">${statusLabel(item.status)}</span>
  </button>`;
}

function renderList() {
  const filters = state.filters;
  const lifts = sortItems(state.lifts.filter((row) => liftPassesFilters(row, filters)), filters.sort, "lift");
  const trails = sortItems(state.trails.filter((row) => trailPassesFilters(row, filters)), filters.sort, "trail");
  const parts = [];
  if (lifts.length) {
    parts.push(`<div class="group">Lifts</div>`);
    parts.push(...lifts.map((row) => rowButton(row, "lift")));
  }
  if (filters.sort === "area") {
    const groups = new Map();
    for (const trail of trails) {
      const key = trail.area || "Trails";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(trail);
    }
    for (const [area, rows] of groups) {
      parts.push(`<div class="group">${area}</div>`);
      parts.push(...rows.map((row) => rowButton(row, "trail")));
    }
  } else if (trails.length) {
    parts.push(`<div class="group">Trails</div>`);
    parts.push(...trails.map((row) => rowButton(row, "trail")));
  }
  els.list.innerHTML = parts.join("") || `<div class="group">No matches</div>`;
}

function resetOrientation() {
  if (!state.map || !state.meta) return;
  const bounds = state.meta.bounds;
  state.map.fitBounds(
    [
      [bounds[0], bounds[1]],
      [bounds[2], bounds[3]],
    ],
    {
      padding: window.innerWidth < 900 ? 16 : 36,
      bearing: state.meta.bearing,
      duration: 500,
    },
  );
}

function bindUi() {
  document.getElementById("filters").addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.dataset.filter) {
      const key = btn.dataset.filter;
      state.filters[key] = !state.filters[key];
      btn.classList.toggle("on", state.filters[key]);
    } else if (btn.dataset.diff) {
      const key = btn.dataset.diff;
      state.filters.difficulties[key] = !state.filters.difficulties[key];
      btn.classList.toggle("on", state.filters.difficulties[key]);
    }
    applyMapFilters();
    renderList();
  });
  document.querySelectorAll(".pill.diff").forEach((btn) => btn.classList.add("on"));

  els.search.addEventListener("input", () => {
    state.filters.query = els.search.value;
    renderList();
  });
  els.sort.addEventListener("change", () => {
    state.filters.sort = els.sort.value;
    renderList();
  });
  els.list.addEventListener("click", (event) => {
    const btn = event.target.closest(".row");
    if (!btn) return;
    const kind = btn.dataset.kind;
    const name = btn.dataset.name;
    const item = (kind === "lift" ? state.lifts : state.trails).find((row) => row.name === name);
    if (item) selectItem(item, kind, { closeDrawer: window.innerWidth < 900 });
  });
  els.drawerToggle.addEventListener("click", () => document.body.classList.add("drawer-open"));
  els.drawerClose.addEventListener("click", () => document.body.classList.remove("drawer-open"));
}

function bindMapClicks(map) {
  const layers = ["trail-open", "trail-expert", "trail-closed", "lift-open", "lift-hold", "lift-closed"];
  map.on("click", (event) => {
    const hits = map.queryRenderedFeatures(event.point, { layers });
    if (!hits.length) return;
    const props = hits[0].properties;
    const kind = props.kind;
    const item = (kind === "lift" ? state.lifts : state.trails).find((row) => row.name === props.name);
    if (item) selectItem(item, kind, { fly: false });
  });
  for (const layer of layers) {
    map.on("mouseenter", layer, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", layer, () => {
      map.getCanvas().style.cursor = "";
    });
  }
}

async function refreshStatus() {
  const status = await loadJson("./data/status.json");
  state.lifts = mergeLiftRows(status.lifts || []);
  state.trails = mergeTrailRows(status.trails || []);
  renderSummary(status.updated);
  if (state.geojson) {
    enrichGeojson();
    applyMapFilters();
  }
  renderList();
}

async function main() {
  bindUi();
  const [geojson, meta] = await Promise.all([
    loadJson("./data/whiteface-osm.geojson"),
    loadJson("./data/map-meta.json"),
    refreshStatus(),
  ]);
  state.geojson = geojson;
  state.meta = meta;
  enrichGeojson();

  const map = new maplibregl.Map({
    container: "map",
    style: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
    center: meta.center,
    zoom: meta.zoom,
    bearing: meta.bearing,
    pitch: 0,
    attributionControl: true,
  });
  state.map = map;
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: false, showCompass: true }), "top-right");
  map.on("load", () => {
    addLayers(map);
    applyMapFilters();
    resetOrientation();
    bindMapClicks(map);
    const compass = document.querySelector(".maplibregl-ctrl-compass");
    if (compass) {
      compass.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        resetOrientation();
      }, true);
    }
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
  setInterval(() => {
    refreshStatus().catch(() => {});
  }, 5 * 60 * 1000);
}

main().catch((err) => {
  els.summary.textContent = "Status unavailable";
  console.error(err);
});
