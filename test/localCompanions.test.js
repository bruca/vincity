const test = require("node:test");
const assert = require("node:assert/strict");

test("local companions roam deterministically within a bounded player radius", async () => {
  const { localCompanionPoses } =
    await import("../src/game/localCompanions.mjs");
  const player = { x: 12, y: 0.1, z: -8, headingRad: Math.PI / 3 };
  const first = localCompanionPoses({ player, elapsedSeconds: 4.25 });
  const again = localCompanionPoses({ player, elapsedSeconds: 4.25 });

  assert.deepEqual(first, again);
  assert.deepEqual(
    first.map(({ id }) => id),
    ["dog", "cat"],
  );
  for (const pose of first) {
    assert.ok(Math.hypot(pose.x - player.x, pose.z - player.z) < 3.6);
    assert.ok(pose.headingRad >= 0 && pose.headingRad < Math.PI * 2);
    assert.equal(Object.isFrozen(pose), true);
  }
  assert.equal(Object.isFrozen(first), true);
  assert.deepEqual(player, {
    x: 12,
    y: 0.1,
    z: -8,
    headingRad: Math.PI / 3,
  });
});

test("local companion roaming rejects non-finite inputs", async () => {
  const { localCompanionPoses } =
    await import("../src/game/localCompanions.mjs");
  for (const input of [
    { player: null, elapsedSeconds: 0 },
    {
      player: { x: 0, y: 0, z: 0, headingRad: Number.NaN },
      elapsedSeconds: 0,
    },
    {
      player: { x: 0, y: 0, z: 0, headingRad: 0 },
      elapsedSeconds: Number.POSITIVE_INFINITY,
    },
  ]) {
    assert.throws(() => localCompanionPoses(input), TypeError);
  }
});
