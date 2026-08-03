const test = require("node:test");
const assert = require("node:assert/strict");

function road({ id, name, highway = "residential", points, widthRule }) {
  return {
    id,
    kind: "road",
    localGeometry: points,
    properties: {
      name,
      highway,
      widthM: 6,
      widthRule: widthRule || "road-class-width-v1",
    },
  };
}

test("navigation graph deterministically connects shared road coordinates", async () => {
  const { createNavigationGraph } =
    await import("../src/world/build/navigationGraph.mjs");
  const features = [
    road({
      id: "osm-way-1-road",
      name: "Trần Phú",
      points: [
        { x: -10, z: 0 },
        { x: 0, z: 0 },
        { x: 10, z: 0 },
      ],
    }),
    road({
      id: "osm-way-2-road",
      name: "Lê Thánh Tôn",
      highway: "footway",
      points: [
        { x: 0, z: -10 },
        { x: 0.01, z: 0.01 },
        { x: 0, z: 10 },
      ],
    }),
  ];
  const first = createNavigationGraph(features);
  const second = createNavigationGraph(features);

  assert.deepEqual(first, second);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(first.counts.nodes, 5);
  assert.equal(first.counts.edges, 4);
  assert.equal(first.counts.pedestrianEdges, 4);
  assert.equal(first.counts.vehicleEdges, 2);
  const shared = first.nodes.find(({ x, z }) => x === 0 && z === 0);
  assert.equal(first.adjacency[shared.id].length, 4);
  assert.equal(first.safeSpawns.length, 1);
  assert.equal(first.safeSpawns[0].roadName, "Trần Phú");
  assert.equal(first.safeSpawns[0].confidence, "procedural");
  assert.ok(Number.isFinite(first.safeSpawns[0].headingRad));
  assert.equal(first.vehicleSpawns.length, 3);
  assert.deepEqual(
    first.vehicleSpawns.map(({ vehicleKind }) => vehicleKind),
    ["scooter", "car", "bus"],
  );
  assert.equal(
    new Set(first.vehicleSpawns.map(({ vehicleId }) => vehicleId)).size,
    first.vehicleSpawns.length,
  );
  assert.equal(first.vehicleSpawns[0].roadName, "Trần Phú");
  assert.ok(
    Math.hypot(
      first.vehicleSpawns[0].position.x - first.safeSpawns[0].position.x,
      first.vehicleSpawns[0].position.z - first.safeSpawns[0].position.z,
    ) <= 2.4,
  );
});

test("navigation graph exposes access and inference without inventing lanes", async () => {
  const { createNavigationGraph, NAVIGATION_GRAPH_LIMITS } =
    await import("../src/world/build/navigationGraph.mjs");
  const graph = createNavigationGraph([
    road({
      id: "osm-way-3-road",
      name: null,
      highway: "motorway",
      widthRule: "osm-width",
      points: [
        { x: 20, z: 20 },
        { x: 30, z: 20 },
      ],
    }),
  ]);
  assert.deepEqual(graph.edges[0].access, {
    pedestrian: false,
    vehicle: true,
  });
  assert.equal(graph.edges[0].confidence, "sourced");
  assert.equal(graph.safeSpawns.length, 0);
  assert.equal(graph.vehicleSpawns.length, 3);
  assert.deepEqual(
    graph.vehicleSpawns.map(({ vehicleKind }) => vehicleKind),
    ["scooter", "car", "bus"],
  );
  assert.equal(NAVIGATION_GRAPH_LIMITS.nodePrecisionM, 0.05);
});

test("navigation graph rejects malformed and oversized inputs", async () => {
  const { createNavigationGraph, NAVIGATION_GRAPH_LIMITS } =
    await import("../src/world/build/navigationGraph.mjs");
  assert.throws(() => createNavigationGraph(null), {
    code: "invalid_navigation_features",
  });
  assert.throws(
    () =>
      createNavigationGraph([
        {
          id: "broken-road",
          kind: "road",
          localGeometry: [
            { x: 0, z: 0 },
            { x: Number.NaN, z: 1 },
          ],
          properties: {},
        },
      ]),
    { code: "invalid_navigation_road" },
  );
  assert.throws(
    () =>
      createNavigationGraph(
        Array.from(
          { length: NAVIGATION_GRAPH_LIMITS.maxRoadFeatures + 1 },
          (_, index) => ({
            id: `road-${index}`,
            kind: "road",
            localGeometry: [
              { x: index, z: 0 },
              { x: index + 1, z: 0 },
            ],
            properties: {},
          }),
        ),
      ),
    { code: "navigation_budget_exceeded" },
  );
});
