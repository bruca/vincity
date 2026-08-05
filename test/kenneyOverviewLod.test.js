const assert = require("node:assert/strict");
const test = require("node:test");

let approachOverviewPresentationScale;
let defaults;
let overviewPresentationScaleForRadius;
let presentOverviewBounds;
let presentOverviewPoint;
let restoreOverviewPoint;

test.before(async () => {
  ({
    approachOverviewPresentationScale,
    OVERVIEW_PRESENTATION_LOD_DEFAULTS: defaults,
    overviewPresentationScaleForRadius,
    presentOverviewBounds,
    presentOverviewPoint,
    restoreOverviewPoint,
  } = await import("../src/client/overviewPresentationLod.mjs"));
});

test("the complete city layout becomes compact as the overview zooms out", () => {
  assert.equal(overviewPresentationScaleForRadius(80), 1);
  assert.equal(overviewPresentationScaleForRadius(defaults.nearRadiusM), 1);
  assert.equal(
    overviewPresentationScaleForRadius(defaults.farRadiusM),
    defaults.minimumScale,
  );
  assert.equal(
    overviewPresentationScaleForRadius(1_600),
    defaults.minimumScale,
  );

  const focused = overviewPresentationScaleForRadius(135);
  const home = overviewPresentationScaleForRadius(56 * 8);
  const distant = overviewPresentationScaleForRadius(900);
  assert.ok(focused > 0.99);
  assert.ok(home > 0.45 && home < 0.52);
  assert.ok(distant < 0.26);
  assert.ok(focused > home && home > distant);
});

test("overview presentation scaling approaches its target smoothly", () => {
  const first = approachOverviewPresentationScale({
    currentScale: 1,
    targetScale: 0.24,
    deltaSeconds: 1 / 60,
  });
  const later = approachOverviewPresentationScale({
    currentScale: first,
    targetScale: 0.24,
    deltaSeconds: 1 / 60,
  });
  assert.ok(first < 1 && first > 0.24);
  assert.ok(later < first && later > 0.24);
  assert.equal(
    approachOverviewPresentationScale({
      currentScale: 0.5,
      targetScale: 0.5,
      deltaSeconds: 0,
    }),
    0.5,
  );
});

test("overview presentation scaling rejects invalid values", () => {
  assert.throws(
    () => overviewPresentationScaleForRadius(Number.NaN),
    /positive/,
  );
  assert.throws(
    () =>
      approachOverviewPresentationScale({
        currentScale: 1,
        targetScale: 0,
        deltaSeconds: 1 / 60,
      }),
    /positive/,
  );
  assert.throws(
    () =>
      approachOverviewPresentationScale({
        currentScale: 1,
        targetScale: 0.5,
        deltaSeconds: -1,
      }),
    /non-negative/,
  );
});

test("overview presentation compacts and restores points and bounds", () => {
  const presentation = { focus: { x: 100, y: 0, z: -50 }, scale: 0.4 };
  const canonical = { x: 160, y: 25, z: 20 };
  const presented = presentOverviewPoint(canonical, presentation);
  assert.deepEqual(presented, { x: 124, y: 10, z: -22 });
  assert.deepEqual(restoreOverviewPoint(presented, presentation), canonical);
  assert.deepEqual(
    presentOverviewBounds(
      { minX: 0, maxX: 200, minZ: -150, maxZ: 50 },
      presentation,
    ),
    { minX: 60, maxX: 140, minZ: -90, maxZ: -10 },
  );
});
