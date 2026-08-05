const assert = require("node:assert/strict");
const test = require("node:test");

test("Street uses a smaller cosmetic player without changing overview scale", async () => {
  const { STREET_PLAYER_PRESENTATION_SCALE, playerPresentationScaleForMode } =
    await import("../src/client/motionPresentation.mjs");

  assert.equal(playerPresentationScaleForMode("overview"), 1);
  assert.equal(
    playerPresentationScaleForMode("street"),
    STREET_PLAYER_PRESENTATION_SCALE,
  );
  assert.throws(
    () => playerPresentationScaleForMode("cinematic"),
    /known camera mode/,
  );
});

test("live shadows stay disabled for every valid movement state", async () => {
  const { DISABLED_SHADOW_DARKNESS, shadowPresentationForMotion } =
    await import("../src/client/motionPresentation.mjs");

  for (const transport of ["walking", "scooter", "car", "bus"]) {
    for (const motion of ["stopped", "turning", "walking", "sprinting"]) {
      assert.deepEqual(shadowPresentationForMotion({ transport, motion }), {
        state: "disabled",
        darkness: DISABLED_SHADOW_DARKNESS,
      });
    }
  }
  assert.throws(
    () => shadowPresentationForMotion({ transport: "walking", motion: "fly" }),
    /valid player motion/,
  );
});
