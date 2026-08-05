const test = require("node:test");
const assert = require("node:assert/strict");

async function overviewModule() {
  return import("../src/client/overviewNavigation.mjs");
}

const BOUNDS = Object.freeze({ minX: -100, maxX: 100, minZ: -80, maxZ: 80 });
const LIMITS = Object.freeze({ minRadiusM: 35, maxRadiusM: 900 });

test("overview bounds convert canonical UTM tiles into the Babylon local frame", async () => {
  const { createOverviewBounds } = await overviewModule();
  const bounds = createOverviewBounds({
    coordinateSystem: {
      crs: "EPSG:32649",
      origin: {
        crs: "EPSG:32649",
        eastingM: 303_873,
        northingM: 1_353_830,
      },
    },
    tiles: [
      {
        bounds: {
          crs: "EPSG:32649",
          minEastingM: 303_744,
          maxEastingM: 303_872,
          minNorthingM: 1_353_728,
          maxNorthingM: 1_353_856,
        },
      },
      {
        bounds: {
          crs: "EPSG:32649",
          minEastingM: 303_872,
          maxEastingM: 304_000,
          minNorthingM: 1_353_600,
          maxNorthingM: 1_353_728,
        },
      },
    ],
  });
  assert.deepEqual(bounds, {
    minX: -129,
    maxX: 127,
    minZ: -26,
    maxZ: 230,
  });
  assert.equal(Object.isFrozen(bounds), true);
});

test("overview zoom preserves the selected ground anchor and respects limits", async () => {
  const { zoomOverviewTowardAnchor } = await overviewModule();
  const zoomed = zoomOverviewTowardAnchor({
    target: { x: 0, z: 0 },
    radiusM: 100,
    anchor: { x: 80, z: -40 },
    zoomFactor: 0.5,
    bounds: BOUNDS,
    ...LIMITS,
  });
  assert.deepEqual(zoomed, {
    target: { x: 40, z: -20 },
    radiusM: 50,
  });
  assert.equal(Object.isFrozen(zoomed), true);
  assert.equal(Object.isFrozen(zoomed.target), true);

  assert.deepEqual(
    zoomOverviewTowardAnchor({
      target: { x: 95, z: 75 },
      radiusM: 40,
      anchor: { x: 1_000, z: 1_000 },
      zoomFactor: 0.1,
      bounds: BOUNDS,
      ...LIMITS,
    }),
    { target: { x: 100, z: 80 }, radiusM: 35 },
  );
});

test("double focus centers a bounded anchor and clamps its new radius", async () => {
  const { focusOverviewAtAnchor } = await overviewModule();
  assert.deepEqual(
    focusOverviewAtAnchor({
      radiusM: 70,
      anchor: { x: -500, z: 30 },
      zoomFactor: 0.25,
      bounds: BOUNDS,
      ...LIMITS,
    }),
    { target: { x: -100, z: 30 }, radiusM: 35 },
  );
  assert.throws(
    () =>
      focusOverviewAtAnchor({
        radiusM: 70,
        anchor: null,
        zoomFactor: 0.5,
        bounds: BOUNDS,
        ...LIMITS,
      }),
    TypeError,
  );
});

test("one-finger pan keeps the touched ground point under the finger", async () => {
  const { panOverviewBetweenAnchors } = await overviewModule();
  const panned = panOverviewBetweenAnchors({
    target: { x: 10, z: -5 },
    radiusM: 120,
    previousAnchor: { x: 30, z: 20 },
    currentAnchor: { x: 18, z: 32 },
    bounds: BOUNDS,
    ...LIMITS,
  });
  assert.deepEqual(panned, {
    target: { x: 22, z: -17 },
    radiusM: 120,
  });
  assert.deepEqual(
    panOverviewBetweenAnchors({
      target: { x: 99, z: 79 },
      radiusM: 120,
      previousAnchor: { x: 80, z: 70 },
      currentAnchor: { x: -80, z: -70 },
      bounds: BOUNDS,
      ...LIMITS,
    }),
    { target: { x: 100, z: 80 }, radiusM: 120 },
  );
});

test("ground rays resolve the pointer plane and safely fall back at the horizon", async () => {
  const { groundAnchorFromRay } = await overviewModule();
  assert.deepEqual(
    groundAnchorFromRay({
      origin: { x: 0, y: 100, z: 0 },
      direction: { x: 1, y: -2, z: -1 },
      fallbackDistanceM: 200,
      bounds: BOUNDS,
    }),
    { x: 50, z: -50 },
  );
  assert.deepEqual(
    groundAnchorFromRay({
      origin: { x: 90, y: 100, z: 70 },
      direction: { x: 2, y: 0.1, z: 1 },
      fallbackDistanceM: 200,
      bounds: BOUNDS,
    }),
    { x: 100, z: 80 },
  );
  assert.throws(
    () =>
      groundAnchorFromRay({
        origin: { x: 0, y: 1, z: 0 },
        direction: { x: 0, y: 0, z: 0 },
        fallbackDistanceM: 1,
        bounds: BOUNDS,
      }),
    TypeError,
  );
});

test("wheel, pinch, and double-tap helpers normalize browser input", async () => {
  const {
    isOverviewDoubleTap,
    pinchOverviewZoomFactor,
    wheelOverviewZoomFactor,
  } = await overviewModule();
  assert.ok(wheelOverviewZoomFactor(-100) < 1);
  assert.ok(Math.abs(wheelOverviewZoomFactor(-120) - 0.9) < 0.01);
  assert.ok(wheelOverviewZoomFactor(4, 1) > 1);
  assert.equal(wheelOverviewZoomFactor(0), 1);
  assert.equal(pinchOverviewZoomFactor(100, 200), 0.5);
  assert.equal(pinchOverviewZoomFactor(200, 100), 2);
  assert.equal(
    isOverviewDoubleTap(
      { x: 10, y: 20, timeMs: 100 },
      { x: 22, y: 28, timeMs: 400 },
    ),
    true,
  );
  assert.equal(
    isOverviewDoubleTap(
      { x: 10, y: 20, timeMs: 100 },
      { x: 50, y: 20, timeMs: 200 },
    ),
    false,
  );
  assert.equal(isOverviewDoubleTap(null, null), false);
  assert.throws(() => pinchOverviewZoomFactor(0, 10), TypeError);
  assert.throws(() => wheelOverviewZoomFactor(10, 9), TypeError);
});

test("overview state rejects malformed bounds, tiles, and radii", async () => {
  const { clampOverviewState, createOverviewBounds, zoomOverviewTowardAnchor } =
    await overviewModule();
  assert.throws(() => createOverviewBounds(null), TypeError);
  assert.throws(
    () =>
      createOverviewBounds({
        coordinateSystem: {
          crs: "EPSG:32649",
          origin: {
            crs: "EPSG:32649",
            eastingM: 1,
            northingM: 1,
          },
        },
        tiles: [{ bounds: { crs: "EPSG:32649" } }],
      }),
    TypeError,
  );
  assert.throws(
    () =>
      clampOverviewState({
        target: { x: 0, z: 0 },
        radiusM: Number.NaN,
        bounds: BOUNDS,
        ...LIMITS,
      }),
    TypeError,
  );
  assert.throws(
    () =>
      zoomOverviewTowardAnchor({
        target: { x: 0, z: 0 },
        radiusM: 100,
        anchor: { x: 0, z: 0 },
        zoomFactor: -1,
        bounds: BOUNDS,
        ...LIMITS,
      }),
    TypeError,
  );
});
