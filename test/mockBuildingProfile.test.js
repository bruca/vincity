const test = require("node:test");
const assert = require("node:assert/strict");

test("building mock profiles preserve scale and label invented interiors", async () => {
  const { createMockBuildingProfile, MOCK_BUILDING_RULES } =
    await import("../src/world/build/mockBuildingProfile.mjs");
  const profile = createMockBuildingProfile(
    {
      localGeometry: [
        { x: 0, z: 0 },
        { x: 12, z: 0 },
        { x: 12, z: 8 },
        { x: 0, z: 8 },
        { x: 0, z: 0 },
      ],
      properties: {
        building: "hotel",
        category: "tourism:hotel",
        heightM: 19.2,
        heightRule: "hotel-default-6-levels-v1",
      },
    },
    [
      {
        featureId: "place-1",
        name: "Khách sạn Mẫu",
        nameEn: "Sample Hotel",
        category: "tourism:hotel",
        relationship: "source-place-anchor-within-footprint",
      },
    ],
  );
  assert.deepEqual(profile.massing, {
    footprintAreaM2: 96,
    eastWestSpanM: 12,
    northSouthSpanM: 8,
    heightM: 19.2,
    footprintBasis: "source-projected-footprint",
    heightBasis: "category-default-height",
    heightAdjustment: null,
  });
  assert.equal(profile.interior.templateId, "generic-hotel-lobby-v1");
  assert.equal(profile.interior.levelCount, 6);
  assert.equal(profile.interior.status, "unverified-procedural-mock");
  assert.equal(profile.placeAnchors[0].name, "Khách sạn Mẫu");
  assert.equal(Object.isFrozen(profile), true);
  assert.equal(MOCK_BUILDING_RULES.floorHeightM, 3.2);
});

test("footprint tests include edges and exclude nearby anchors", async () => {
  const { pointIsInsideFootprint } =
    await import("../src/world/build/mockBuildingProfile.mjs");
  const footprint = [
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 10 },
    { x: 0, z: 10 },
    { x: 0, z: 0 },
  ];
  assert.equal(pointIsInsideFootprint({ x: 5, z: 5 }, footprint), true);
  assert.equal(pointIsInsideFootprint({ x: 10, z: 5 }, footprint), true);
  assert.equal(pointIsInsideFootprint({ x: 11, z: 5 }, footprint), false);
});

test("building mock profiles keep capped OSM dimensions sourced and disclose each cap", async () => {
  const { createMockBuildingProfile } =
    await import("../src/world/build/mockBuildingProfile.mjs");
  const footprint = [
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 10 },
    { x: 0, z: 10 },
    { x: 0, z: 0 },
  ];
  const heightProfile = createMockBuildingProfile({
    localGeometry: footprint,
    properties: {
      heightM: 180,
      sourceHeightM: 240,
      heightRule: "osm-height-capped-180m",
      buildingLevels: 8,
      sourceBuildingLevels: 8,
      buildingLevelsRule: "osm-building-levels",
    },
  });
  assert.equal(heightProfile.massing.heightBasis, "source-height");
  assert.equal(heightProfile.massing.heightAdjustment, "capped-at-180m");
  assert.equal(heightProfile.interior.levelCountBasis, "source-level-count");
  assert.match(heightProfile.limitations[0], /mapped source height \(240 m\)/i);
  assert.match(heightProfile.limitations[0], /180 m limit/i);

  const levelsProfile = createMockBuildingProfile({
    localGeometry: footprint,
    properties: {
      heightM: 180,
      sourceHeightM: null,
      heightRule: "building-levels-3-2m-capped-180m-v1",
      buildingLevels: 256,
      sourceBuildingLevels: 300,
      buildingLevelsRule: "osm-building-levels-capped-256",
    },
  });
  assert.equal(
    levelsProfile.massing.heightBasis,
    "source-level-count-with-3.2m-rule",
  );
  assert.equal(levelsProfile.massing.heightAdjustment, "capped-at-180m");
  assert.equal(levelsProfile.interior.levelCount, 56);
  assert.equal(levelsProfile.interior.levelCountBasis, "source-level-count");
  assert.equal(
    levelsProfile.interior.levelCountAdjustment,
    "source-evidence-capped-at-256-levels",
  );
  assert.match(levelsProfile.limitations[0], /level count \(300\)/i);
  assert.match(levelsProfile.limitations[0], /256-level evidence limit/i);
  assert.match(levelsProfile.limitations[1], /height calculated/i);
  assert.match(levelsProfile.limitations[1], /capped/i);
});

test("building mock profiles reject unusable geometry", async () => {
  const { createMockBuildingProfile } =
    await import("../src/world/build/mockBuildingProfile.mjs");
  assert.throws(
    () =>
      createMockBuildingProfile({
        localGeometry: [{ x: 0, z: 0 }],
        properties: { heightM: 9.6 },
      }),
    { code: "invalid_mock_building" },
  );
});
