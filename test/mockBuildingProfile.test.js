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
