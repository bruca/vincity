const test = require("node:test");
const assert = require("node:assert/strict");

const RECIPE = Object.freeze({
  id: "compact-city-builder-massing",
  version: "1.0.0",
  seed: "style-fixture-seed",
});
const DIORAMA_RECIPE = Object.freeze({
  id: "compact-city-diorama",
  version: "1.0.0",
  seed: "diorama-style-fixture-seed",
});

function feature(id, properties = {}) {
  return {
    id,
    properties: {
      building: "yes",
      category: null,
      roofShape: null,
      ...properties,
    },
  };
}

function mockProfile({
  area = 320,
  eastWest = 20,
  northSouth = 16,
  height = 9.6,
} = {}) {
  return {
    massing: {
      footprintAreaM2: area,
      eastWestSpanM: eastWest,
      northSouthSpanM: northSouth,
      heightM: height,
    },
  };
}

test("city-builder profiles are deterministic, metric, and recipe-driven", async () => {
  const { createCityBuilderVisualProfile } =
    await import("../src/world/build/cityBuilderBuildingStyle.mjs");
  const input = {
    feature: feature("osm-way-42-building", {
      building: "hotel",
      category: "tourism:hotel",
      roofShape: "flat",
    }),
    mockProfile: mockProfile({
      area: 1_800,
      eastWest: 52,
      northSouth: 35,
      height: 102.4,
    }),
    recipe: RECIPE,
  };
  const first = createCityBuilderVisualProfile(input);
  const second = createCityBuilderVisualProfile(structuredClone(input));
  assert.deepEqual(first, second);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(first.styleFamily, "compact-low-poly-city-builder");
  assert.equal(first.formArchetype, "tower");
  assert.equal(first.useArchetype, "hospitality");
  assert.equal(first.roof.style, "flat-parapet");
  assert.equal(first.roof.basis, "source-roof-shape");
  assert.deepEqual(first.metricContract, {
    crs: "EPSG:32649-local",
    renderUnits: "metres",
    metresPerRenderUnit: 1,
    horizontalScale: 1,
    verticalScale: 1,
    canonicalFootprintMutation: false,
    canonicalHeightMutation: false,
  });

  const changedSeed = createCityBuilderVisualProfile({
    ...input,
    recipe: { ...RECIPE, seed: "different-style-fixture-seed" },
  });
  assert.notEqual(changedSeed.recipe.variantKey, first.recipe.variantKey);
  assert.equal(changedSeed.formArchetype, first.formArchetype);
  assert.deepEqual(changedSeed.metricContract, first.metricContract);
});

test("city-builder form and use archetypes follow bounded metric rules", async () => {
  const { createCityBuilderVisualProfile } =
    await import("../src/world/build/cityBuilderBuildingStyle.mjs");
  const classify = (id, properties, massing) =>
    createCityBuilderVisualProfile({
      feature: feature(id, properties),
      mockProfile: mockProfile(massing),
      recipe: RECIPE,
    });

  assert.equal(
    classify("canopy", { building: "roof" }, { height: 3.2 }).formArchetype,
    "canopy",
  );
  assert.equal(
    classify("slab", {}, { area: 1_700, eastWest: 50, northSouth: 34 })
      .formArchetype,
    "large-slab",
  );
  assert.equal(
    classify("row", {}, { area: 220, eastWest: 24, northSouth: 8 })
      .formArchetype,
    "rowhouse",
  );
  assert.equal(
    classify(
      "low",
      {},
      { area: 180, eastWest: 15, northSouth: 12, height: 6.4 },
    ).formArchetype,
    "lowrise",
  );
  assert.equal(
    classify("shop", { category: "shop:convenience" }, {}).useArchetype,
    "retail",
  );
  assert.equal(
    classify("civic", { category: "amenity:conference_centre" }, {})
      .useArchetype,
    "civic",
  );
});

test("diorama profiles add flat modeled-window rhythm without scaling canonical massing", async () => {
  const { CITY_BUILDER_STYLE_RULES, createCityBuilderVisualProfile } =
    await import("../src/world/build/cityBuilderBuildingStyle.mjs");
  const profile = createCityBuilderVisualProfile({
    feature: feature("diorama-tower", {
      building: "commercial",
      category: "shop:department_store",
    }),
    mockProfile: mockProfile({
      area: 1_800,
      eastWest: 52,
      northSouth: 35,
      height: 38.4,
    }),
    recipe: DIORAMA_RECIPE,
  });

  assert.equal(profile.styleFamily, "compact-low-poly-city-diorama");
  assert.equal(profile.presentationProfile, "flat-diorama");
  assert.equal(profile.facade.modeledWindows, true);
  assert.equal(profile.facade.maximumWindowRows, 10);
  assert.equal(profile.facade.maximumWindowColumns, 6);
  assert.ok(profile.facade.maximumFloorBands > 0);
  assert.ok(profile.facade.maximumBays > 0);
  assert.equal(profile.metricContract.metresPerRenderUnit, 1);
  assert.equal(profile.metricContract.horizontalScale, 1);
  assert.equal(profile.metricContract.verticalScale, 1);
  assert.equal(profile.metricContract.canonicalFootprintMutation, false);
  assert.equal(profile.metricContract.canonicalHeightMutation, false);
  assert.ok(
    CITY_BUILDER_STYLE_RULES.supportedRecipes.includes(
      "compact-city-diorama@1.0.0",
    ),
  );
});

test("unknown build recipes and invalid massing fail explicitly", async () => {
  const { createCityBuilderVisualProfile, resolveCityBuilderRecipe } =
    await import("../src/world/build/cityBuilderBuildingStyle.mjs");
  assert.throws(
    () =>
      resolveCityBuilderRecipe({
        id: "unknown-massing",
        version: "1.0.0",
        seed: "fixture-seed",
      }),
    { code: "unsupported_world_build_recipe" },
  );
  assert.throws(
    () =>
      createCityBuilderVisualProfile({
        feature: feature("invalid"),
        mockProfile: mockProfile({ area: 0 }),
        recipe: RECIPE,
      }),
    { code: "invalid_city_builder_style" },
  );
});
