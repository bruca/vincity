const test = require("node:test");
const assert = require("node:assert/strict");

function navigation() {
  const nodes = Array.from({ length: 10 }, (_, index) => ({
    id: `node-${index}`,
    x: index * 40,
    z: index % 2 === 0 ? 0 : 25,
  }));
  return {
    roadGraph: {
      nodes,
      edges: nodes.slice(1).map((node, index) => ({
        id: `edge-${index}`,
        from: nodes[index].id,
        to: node.id,
        roadFeatureId: `road-${index}`,
        widthM: index === 0 ? 4 : 8,
        lengthM: Math.hypot(node.x - nodes[index].x, node.z - nodes[index].z),
        access: { vehicle: index !== 1 },
      })),
    },
  };
}

test("ambient traffic routes and poses are bounded and deterministic", async () => {
  const { ambientTrafficPoses, createAmbientTrafficRoutes } =
    await import("../src/game/ambientTraffic.mjs");
  const world = navigation();
  const routes = createAmbientTrafficRoutes(world, {
    vehicleCount: 6,
    seed: "fixture",
  });
  assert.equal(routes.length, 6);
  assert.deepEqual(
    routes,
    createAmbientTrafficRoutes(structuredClone(world), {
      vehicleCount: 6,
      seed: "fixture",
    }),
  );
  assert.equal(Object.isFrozen(routes), true);
  assert.equal(
    routes.every(({ speedMps }) => speedMps >= 4.5),
    true,
  );
  assert.equal(
    routes.every(
      (route, index) =>
        route.id === `ambient-traffic-${String(index + 1).padStart(2, "0")}` &&
        ["small-vehicle", "car"].includes(route.trafficKind) &&
        !Object.hasOwn(route, "assetId") &&
        !Object.hasOwn(route, "modelId"),
    ),
    true,
  );
  assert.equal(
    routes.filter(({ trafficKind }) => trafficKind === "small-vehicle").length,
    4,
  );
  assert.equal(
    routes.filter(({ trafficKind }) => trafficKind === "car").length,
    2,
  );

  const first = ambientTrafficPoses(routes, 12.5);
  const again = ambientTrafficPoses(routes, 12.5);
  assert.deepEqual(first, again);
  assert.equal(first.length, routes.length);
  assert.equal(
    first.every(
      (pose) =>
        [pose.x, pose.y, pose.z, pose.headingRad, pose.speedMps].every(
          Number.isFinite,
        ) &&
        pose.headingRad >= 0 &&
        pose.headingRad < Math.PI * 2 &&
        ["small-vehicle", "car"].includes(pose.trafficKind) &&
        !Object.hasOwn(pose, "assetId") &&
        !Object.hasOwn(pose, "modelId"),
    ),
    true,
  );
  assert.equal(Object.isFrozen(first), true);
});

test("the asset-neutral Nha Trang roster favors stylized small vehicles", async () => {
  const { NHA_TRANG_AMBIENT_TRAFFIC_PROFILE, createAmbientTrafficRoster } =
    await import("../src/game/ambientTraffic.mjs");
  const roster = createAmbientTrafficRoster({
    vehicleCount: 8,
    seed: "fixture",
  });
  assert.deepEqual(
    roster,
    createAmbientTrafficRoster({ vehicleCount: 8, seed: "fixture" }),
  );
  assert.equal(roster.profileId, NHA_TRANG_AMBIENT_TRAFFIC_PROFILE.id);
  assert.deepEqual(roster.policy, {
    authority: "none",
    collision: "none",
    persistence: "none",
    geographicTruth: false,
  });
  assert.equal(roster.entries.length, 8);
  assert.equal(
    roster.entries.filter(({ kind }) => kind === "small-vehicle").length,
    5,
  );
  assert.equal(roster.entries.filter(({ kind }) => kind === "car").length, 3);
  assert.equal(
    roster.entries.every(
      (entry, index) =>
        entry.id === `ambient-traffic-${String(index + 1).padStart(2, "0")}` &&
        ["small-vehicle", "car"].includes(entry.kind) &&
        !Object.hasOwn(entry, "assetId") &&
        !Object.hasOwn(entry, "modelId"),
    ),
    true,
  );
  assert.equal(Object.isFrozen(roster), true);
  assert.equal(Object.isFrozen(roster.entries), true);
  assert.equal(Object.isFrozen(roster.entries[0]), true);

  const expanded = createAmbientTrafficRoster({
    vehicleCount: 51,
    seed: "expanded-fixture",
  });
  assert.equal(
    expanded.entries.filter(({ kind }) => kind === "small-vehicle").length,
    31,
  );
  assert.equal(
    expanded.entries.filter(({ kind }) => kind === "car").length,
    20,
  );
});

test("ambient traffic rejects malformed inputs", async () => {
  const {
    AMBIENT_TRAFFIC_LIMITS,
    ambientTrafficPoses,
    createAmbientTrafficRoster,
    createAmbientTrafficRoutes,
  } = await import("../src/game/ambientTraffic.mjs");
  assert.throws(() => createAmbientTrafficRoutes(null), TypeError);
  assert.throws(
    () =>
      createAmbientTrafficRoutes(navigation(), {
        vehicleCount: AMBIENT_TRAFFIC_LIMITS.maximumVehicles + 1,
      }),
    TypeError,
  );
  assert.throws(
    () =>
      createAmbientTrafficRoster({
        vehicleCount: AMBIENT_TRAFFIC_LIMITS.maximumVehicles + 1,
      }),
    TypeError,
  );
  assert.throws(
    () =>
      createAmbientTrafficRoster({
        profile: {
          schemaVersion: 1,
          id: "invalid",
          weights: [
            { kind: "small-vehicle", weight: 3 },
            { kind: "small-vehicle", weight: 2 },
          ],
        },
      }),
    TypeError,
  );
  assert.throws(() => ambientTrafficPoses([], -1), TypeError);
  assert.throws(() => ambientTrafficPoses([{ id: "broken" }], 1), TypeError);
});
