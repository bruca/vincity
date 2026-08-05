const test = require("node:test");
const assert = require("node:assert/strict");

function graph() {
  return {
    nodes: [
      { id: "a", x: 0, z: 0 },
      { id: "b", x: 10, z: 0 },
      { id: "c", x: 10, z: 10 },
      { id: "blocked", x: 20, z: 0 },
    ],
    edges: [
      {
        id: "ab",
        from: "a",
        to: "b",
        lengthM: 10,
        access: { pedestrian: true },
      },
      {
        id: "bc",
        from: "b",
        to: "c",
        lengthM: 10,
        access: { pedestrian: true },
      },
      {
        id: "blocked-edge",
        from: "b",
        to: "blocked",
        lengthM: 10,
        access: { pedestrian: false },
      },
    ],
  };
}

test("point-run routing follows deterministic pedestrian waypoints", async () => {
  const { createPointRunRoute } = await import("../src/game/pointRun.mjs");
  const route = createPointRunRoute({
    start: { x: 0, z: 0 },
    target: { x: 11, z: 11 },
    roadGraph: graph(),
  });
  assert.deepEqual(route, {
    status: "ready",
    destination: { x: 10, z: 10 },
    waypoints: [
      { x: 10, z: 0 },
      { x: 10, z: 10 },
    ],
  });
  assert.equal(Object.isFrozen(route.waypoints), true);

  const disconnected = graph();
  disconnected.nodes.push({ id: "d", x: 30, z: 0 }, { id: "e", x: 40, z: 0 });
  disconnected.edges.push({
    id: "de",
    from: "d",
    to: "e",
    lengthM: 10,
    access: { pedestrian: true },
  });
  const reachableFallback = createPointRunRoute({
    start: { x: 0, z: 0 },
    target: { x: 35, z: 0 },
    roadGraph: disconnected,
  });
  assert.deepEqual(reachableFallback, {
    status: "ready",
    destination: { x: 10, z: 0 },
    waypoints: [{ x: 10, z: 0 }],
  });

  const noPedestrianEdges = graph();
  for (const edge of noPedestrianEdges.edges) {
    edge.access.pedestrian = false;
  }
  const unreachable = createPointRunRoute({
    start: { x: 0, z: 0 },
    target: { x: 10, z: 0 },
    roadGraph: noPedestrianEdges,
  });
  assert.deepEqual(unreachable, {
    status: "unreachable",
    destination: null,
    waypoints: [],
  });
});

test("point-run intent turns through the shortest angle before running", async () => {
  const { pointRunIntent } = await import("../src/game/pointRun.mjs");
  const rules = { fixedStepSeconds: 1 / 60, turnSpeedRadPerSecond: 2.6 };
  assert.deepEqual(
    pointRunIntent({
      pose: { x: 0, z: 0, headingRad: 0 },
      target: { x: 10, z: 0 },
      ...rules,
    }),
    { status: "turning", distanceM: 10, turnAxis: 1, runAxis: 0 },
  );
  assert.deepEqual(
    pointRunIntent({
      pose: { x: 0, z: 0, headingRad: Math.PI / 2 },
      target: { x: 10, z: 0 },
      ...rules,
    }),
    { status: "running", distanceM: 10, turnAxis: 0, runAxis: 1 },
  );
  assert.equal(
    pointRunIntent({
      pose: { x: 10, z: 0.2, headingRad: 0 },
      target: { x: 10, z: 0 },
      ...rules,
    }).status,
    "arrived",
  );
});

test("point-run rejects malformed or unbounded input", async () => {
  const { createPointRunRoute, pointRunIntent } =
    await import("../src/game/pointRun.mjs");
  assert.throws(
    () =>
      createPointRunRoute({
        start: { x: Number.NaN, z: 0 },
        target: { x: 0, z: 0 },
        roadGraph: graph(),
      }),
    TypeError,
  );
  assert.throws(
    () =>
      pointRunIntent({
        pose: { x: 0, z: 0, headingRad: 0 },
        target: null,
        fixedStepSeconds: 1 / 60,
        turnSpeedRadPerSecond: 2.6,
      }),
    TypeError,
  );
});
