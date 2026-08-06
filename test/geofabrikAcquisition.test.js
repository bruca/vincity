const test = require("node:test");
const assert = require("node:assert/strict");

const {
  assembleOuterRings,
  isRelevantRelation,
} = require("../scripts/acquire-geofabrik-osm");

test("Geofabrik acquisition assembles a bounded multipolygon outer ring", () => {
  const ways = new Map([
    [10, { refs: [1, 2, 3] }],
    [11, { refs: [1, 4, 3] }],
  ]);
  const members = [
    { type: "way", ref: 10, role: "outer" },
    { type: "way", ref: 11, role: "outer" },
    { type: "way", ref: 12, role: "inner" },
  ];

  assert.deepEqual(assembleOuterRings(members, ways), [[1, 2, 3, 4, 1]]);
  assert.deepEqual(assembleOuterRings([...members].reverse(), ways), [
    [1, 4, 3, 2, 1],
  ]);
});

test("Geofabrik acquisition admits only relevant multipolygon relations", () => {
  assert.equal(
    isRelevantRelation({
      type: "multipolygon",
      building: "yes",
      name: "Chợ Đầm",
    }),
    true,
  );
  assert.equal(
    isRelevantRelation({ type: "multipolygon", leisure: "park" }),
    true,
  );
  assert.equal(isRelevantRelation({ type: "route", route: "bus" }), false);
  assert.equal(isRelevantRelation({ type: "multipolygon" }), false);
});
