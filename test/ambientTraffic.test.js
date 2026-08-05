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
    routes.every(({ modelId }) =>
      ["cars:sedan", "cars:taxi", "cars:hatchback-sports"].includes(modelId),
    ),
    true,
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
        pose.headingRad < Math.PI * 2,
    ),
    true,
  );
  assert.equal(Object.isFrozen(first), true);
});

test("ambient traffic rejects malformed inputs", async () => {
  const {
    AMBIENT_TRAFFIC_LIMITS,
    ambientTrafficPoses,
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
  assert.throws(() => ambientTrafficPoses([], -1), TypeError);
  assert.throws(() => ambientTrafficPoses([{ id: "broken" }], 1), TypeError);
});
