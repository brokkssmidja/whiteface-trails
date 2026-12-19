import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalLiftName,
  isUnmappedTrail,
  mergeLiftRows,
  mergeTrailRows,
  normalizeName,
  trailOsmKeys,
} from "../js/match.js";
import {
  defaultFilters,
  liftPassesFilters,
  sortItems,
  summarize,
  trailPassesFilters,
} from "../js/filter.js";

test("normalizes apostrophes and aliases", () => {
  assert.equal(normalizeName("Ilmar’s Alley"), "ilmar's alley");
  assert.deepEqual(trailOsmKeys("Upper Valley"), ["upper valley", "u valley"]);
  assert.deepEqual(trailOsmKeys("The Slides"), [
    "slide 1",
    "slide 2",
    "slide 3",
    "slide 4",
    "slide 5",
    "slide 6",
    "slide 7",
  ]);
  assert.equal(canonicalLiftName("Cloudsplitter Gondola Ride | Winter"), "Cloudsplitter Gondola");
  assert.equal(isUnmappedTrail("Fox Island"), true);
  assert.equal(isUnmappedTrail("Boreen"), false);
});

test("merges duplicate trail and gondola rows", () => {
  const trails = mergeTrailRows([
    { name: "Mixing Bowl", area: "Lower Mountain", status: "open", groomed: false, snowmaking: false, glades: false, freestyle: false, moguls: false, difficulty: "easier" },
    { name: "Mixing Bowl", area: "Terrain Parks", status: "open", groomed: false, snowmaking: false, glades: false, freestyle: true, moguls: false, difficulty: "easier" },
  ]);
  assert.equal(trails.length, 1);
  assert.equal(trails[0].area, "Lower Mountain");
  assert.equal(trails[0].freestyle, true);

  const lifts = mergeLiftRows([
    { name: "Cloudsplitter Gondola", type: "Gondola", status: "open", hours: "09:00 AM - 03:30 PM" },
    { name: "Cloudsplitter Gondola Ride | Winter", type: "Gondola", status: "open", hours: "09:00 AM - 03:00 PM" },
    { name: "Face Lift", type: "Quad", status: "open", hours: "08:30 AM - 04:00 PM" },
  ]);
  assert.equal(lifts.length, 2);
  assert.deepEqual(summarize(lifts, trails), {
    openLifts: 2,
    liftCount: 2,
    openTrails: 1,
    trailCount: 1,
  });
});

test("filters open, groomed, difficulty, and search", () => {
  const filters = defaultFilters();
  const openGroomed = { name: "Boreen", area: "Main Valley Area", status: "open", groomed: true, difficulty: "easier" };
  const closedBlue = { name: "Broadway", area: "Main Valley Area", status: "closed", groomed: false, difficulty: "more_difficult" };
  assert.equal(trailPassesFilters(openGroomed, filters), true);
  filters.openOnly = true;
  assert.equal(trailPassesFilters(closedBlue, filters), false);
  filters.openOnly = false;
  filters.groomed = true;
  assert.equal(trailPassesFilters(closedBlue, filters), false);
  filters.groomed = false;
  filters.difficulties.easier = false;
  assert.equal(trailPassesFilters(openGroomed, filters), false);
  filters.difficulties.easier = true;
  filters.query = "bore";
  assert.equal(trailPassesFilters(openGroomed, filters), true);
  assert.equal(liftPassesFilters({ name: "Face Lift", type: "Quad", status: "open" }, { ...filters, query: "face" }), true);
});

test("sorts open items first", () => {
  const sorted = sortItems(
    [
      { name: "Closed", status: "closed" },
      { name: "Open", status: "open" },
    ],
    "open",
    "lift",
  );
  assert.equal(sorted[0].name, "Open");
});
