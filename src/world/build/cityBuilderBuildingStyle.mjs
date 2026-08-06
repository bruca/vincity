// @ts-check

import {
  EngineContractError,
  assertIdentifier,
  assertVersion,
  deepFreeze,
} from "../../engine/contracts.mjs";

const SUPPORTED_RECIPES = Object.freeze({
  "textured-city-massing@2.0.0": Object.freeze({
    styleFamily: "coastal-low-poly-city",
    presentationProfile: "textured-coastal",
    artRecipe: Object.freeze({
      id: "vincity-coastal-streetscape",
      version: "2.0.0",
      generator: "deterministic-procedural",
    }),
  }),
  "compact-city-builder-massing@1.0.0": Object.freeze({
    styleFamily: "compact-low-poly-city-builder",
    presentationProfile: "compact-city-builder",
    artRecipe: Object.freeze({
      id: "vincity-compact-city-builder",
      version: "1.0.0",
      generator: "deterministic-procedural",
    }),
  }),
  "compact-city-diorama@1.0.0": Object.freeze({
    styleFamily: "compact-low-poly-city-diorama",
    presentationProfile: "flat-diorama",
    artRecipe: Object.freeze({
      id: "vincity-compact-city-diorama",
      version: "1.0.0",
      generator: "deterministic-procedural",
    }),
  }),
  "downtown-corridor-streaming@1.0.0": Object.freeze({
    styleFamily: "compact-low-poly-city-diorama",
    presentationProfile: "flat-diorama",
    cityScale: true,
    simplifiedBuildingShells: true,
    wholePackGlb: false,
    semanticBuildingLimit: 4_096,
    artRecipe: Object.freeze({
      id: "vincity-downtown-corridor",
      version: "1.0.0",
      generator: "deterministic-procedural",
    }),
  }),
});

const HOSPITALITY_CATEGORIES = new Set([
  "amenity:bar",
  "amenity:cafe",
  "amenity:fast_food",
  "amenity:restaurant",
  "shop:cafe",
  "tourism:guest_house",
  "tourism:hotel",
  "tourism:hostel",
]);

const CIVIC_CATEGORIES = new Set([
  "amenity:conference_centre",
  "amenity:community_centre",
  "amenity:library",
  "amenity:place_of_worship",
  "amenity:school",
  "amenity:townhall",
]);

const PALETTES_BY_USE = Object.freeze({
  hospitality: Object.freeze(["sea-glass", "sunset", "sandstone"]),
  retail: Object.freeze(["sunset", "ochre", "sea-glass"]),
  civic: Object.freeze(["sandstone", "ochre"]),
  commercial: Object.freeze(["sea-glass", "blue-stone", "sandstone"]),
  generic: Object.freeze([
    "sandstone",
    "sunset",
    "sea-glass",
    "ochre",
    "blue-stone",
  ]),
});

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function finitePositive(value) {
  return Number.isFinite(value) && value > 0;
}

/** Stable FNV-1a hash used only for procedural presentation choices. */
export function stableStyleHash(value) {
  if (typeof value !== "string" || value.length === 0) {
    fail(
      "invalid_city_builder_style",
      "Style hash inputs must be non-empty strings.",
    );
  }
  let result = 2166136261;
  for (const character of value) {
    result ^= character.codePointAt(0);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

/**
 * Resolve the bounded build recipe into renderer-facing art metadata. A build
 * may never carry a recipe identifier that the generator silently ignores.
 */
export function resolveCityBuilderRecipe(recipe) {
  if (!recipe || typeof recipe !== "object" || Array.isArray(recipe)) {
    fail("unsupported_world_build_recipe", "A world build recipe is required.");
  }
  assertIdentifier(recipe.id, "world build recipe id");
  assertVersion(recipe.version, "world build recipe version");
  assertIdentifier(recipe.seed, "world build seed");
  const resolved = SUPPORTED_RECIPES[`${recipe.id}@${recipe.version}`];
  if (!resolved) {
    fail(
      "unsupported_world_build_recipe",
      `World build recipe ${recipe.id}@${recipe.version} is not supported.`,
    );
  }
  return deepFreeze({
    id: recipe.id,
    version: recipe.version,
    seed: recipe.seed,
    styleFamily: resolved.styleFamily,
    presentationProfile: resolved.presentationProfile,
    cityScale: resolved.cityScale === true,
    simplifiedBuildingShells: resolved.simplifiedBuildingShells === true,
    wholePackGlb: resolved.wholePackGlb !== false,
    semanticBuildingLimit: resolved.semanticBuildingLimit ?? null,
    artRecipe: { ...resolved.artRecipe },
  });
}

function useArchetype(properties) {
  const category = properties.category || "";
  const building = properties.building || "";
  if (HOSPITALITY_CATEGORIES.has(category) || building === "hotel") {
    return "hospitality";
  }
  if (category.startsWith("shop:")) return "retail";
  if (CIVIC_CATEGORIES.has(category)) return "civic";
  if (building === "commercial") return "commercial";
  return "generic";
}

function formArchetype(properties, massing) {
  const spanM = Math.max(massing.eastWestSpanM, massing.northSouthSpanM);
  const narrowSpanM = Math.max(
    0.01,
    Math.min(massing.eastWestSpanM, massing.northSouthSpanM),
  );
  const aspectRatio = spanM / narrowSpanM;
  if (properties.building === "roof") return "canopy";
  if (massing.heightM >= 28) return "tower";
  if (massing.footprintAreaM2 >= 1_600 || spanM >= 65) return "large-slab";
  if (massing.footprintAreaM2 <= 450 && aspectRatio >= 1.8) {
    return "rowhouse";
  }
  if (massing.heightM <= 6.4 && massing.footprintAreaM2 <= 400) {
    return "lowrise";
  }
  return "compact-block";
}

function facadeProfile(form, use) {
  const storefront = ["hospitality", "retail", "commercial"].includes(use);
  if (form === "tower") {
    return { storefront, bayWidthM: 6, maximumFloorBands: 5, maximumBays: 3 };
  }
  if (form === "large-slab") {
    return { storefront, bayWidthM: 8, maximumFloorBands: 3, maximumBays: 4 };
  }
  if (form === "rowhouse") {
    return { storefront, bayWidthM: 4.2, maximumFloorBands: 2, maximumBays: 2 };
  }
  if (form === "lowrise") {
    return { storefront, bayWidthM: 4.8, maximumFloorBands: 1, maximumBays: 2 };
  }
  if (form === "canopy") {
    return {
      storefront: false,
      bayWidthM: 8,
      maximumFloorBands: 0,
      maximumBays: 0,
    };
  }
  return { storefront, bayWidthM: 5.4, maximumFloorBands: 3, maximumBays: 2 };
}

function dioramaFacadeProfile(form, use) {
  const base = facadeProfile(form, use);
  const windowLimits = {
    tower: { maximumWindowRows: 10, maximumWindowColumns: 6 },
    "large-slab": { maximumWindowRows: 6, maximumWindowColumns: 8 },
    rowhouse: { maximumWindowRows: 4, maximumWindowColumns: 4 },
    lowrise: { maximumWindowRows: 2, maximumWindowColumns: 4 },
    canopy: { maximumWindowRows: 0, maximumWindowColumns: 0 },
    "compact-block": { maximumWindowRows: 6, maximumWindowColumns: 6 },
  }[form];
  return {
    ...base,
    bayWidthM: Math.min(base.bayWidthM, 4.2),
    maximumFloorBands: Math.min(6, base.maximumFloorBands + 2),
    maximumBays: Math.min(6, base.maximumBays + 2),
    modeledWindows: form !== "canopy",
    ...windowLimits,
  };
}

function roofProfile(properties, form) {
  const sourceShape = properties.roofShape || null;
  if (form === "canopy") {
    return {
      style: "canopy-slab",
      sourceShape,
      basis: sourceShape ? "source-roof-shape" : "building-category-style",
    };
  }
  if (sourceShape === "flat") {
    return {
      style: "flat-parapet",
      sourceShape,
      basis: "source-roof-shape",
    };
  }
  if (["tower", "rowhouse", "lowrise"].includes(form)) {
    return {
      style: "stepped-flat",
      sourceShape,
      basis: sourceShape
        ? "procedural-placeholder-for-source-shape"
        : "procedural-form-style",
    };
  }
  return {
    style: "flat-parapet",
    sourceShape,
    basis: sourceShape
      ? "procedural-placeholder-for-source-shape"
      : "procedural-form-style",
  };
}

/**
 * Creates renderer-independent, deterministic presentation metadata from a
 * canonical building mock. None of these choices may change source geometry,
 * canonical height, collisions, names, occupancy, or provenance.
 */
export function createCityBuilderVisualProfile({
  feature,
  mockProfile,
  recipe,
}) {
  const resolvedRecipe = resolveCityBuilderRecipe(recipe);
  const properties = feature?.properties;
  const massing = mockProfile?.massing;
  if (
    typeof feature?.id !== "string" ||
    !properties ||
    typeof properties !== "object" ||
    !massing ||
    !finitePositive(massing.footprintAreaM2) ||
    !finitePositive(massing.eastWestSpanM) ||
    !finitePositive(massing.northSouthSpanM) ||
    !finitePositive(massing.heightM)
  ) {
    fail(
      "invalid_city_builder_style",
      "City-builder styles require a stable feature and positive canonical massing metrics.",
    );
  }
  const form = formArchetype(properties, massing);
  const use = useArchetype(properties);
  const identity = stableStyleHash(`${resolvedRecipe.seed}:${feature.id}`);
  const paletteChoices = PALETTES_BY_USE[use];
  const paletteId = paletteChoices[identity % paletteChoices.length];
  const baseFacade = facadeProfile(form, use);
  const facade =
    resolvedRecipe.id === "textured-city-massing"
      ? { ...baseFacade, maximumFloorBands: 0, maximumBays: 0 }
      : resolvedRecipe.presentationProfile === "flat-diorama"
        ? dioramaFacadeProfile(form, use)
        : baseFacade;
  return deepFreeze({
    schemaVersion: 1,
    styleFamily: resolvedRecipe.styleFamily,
    ...(resolvedRecipe.presentationProfile === "flat-diorama"
      ? { presentationProfile: resolvedRecipe.presentationProfile }
      : {}),
    recipe: {
      id: resolvedRecipe.id,
      version: resolvedRecipe.version,
      variantKey: identity.toString(16).padStart(8, "0"),
    },
    formArchetype: form,
    useArchetype: use,
    paletteId,
    variant: (identity >>> 8) % 4,
    roof: roofProfile(properties, form),
    facade,
    metricContract: {
      crs: "EPSG:32649-local",
      renderUnits: "metres",
      metresPerRenderUnit: 1,
      horizontalScale: 1,
      verticalScale: 1,
      canonicalFootprintMutation: false,
      canonicalHeightMutation: false,
    },
    truthBoundary:
      "Form, palette, facade, and roof treatment are procedural game presentation; footprint and labelled height basis remain canonical.",
  });
}

export const CITY_BUILDER_STYLE_RULES = deepFreeze({
  supportedRecipes: Object.keys(SUPPORTED_RECIPES).sort(),
  towerMinimumHeightM: 28,
  largeSlabMinimumAreaM2: 1_600,
  largeSlabMinimumSpanM: 65,
  rowhouseMaximumAreaM2: 450,
  rowhouseMinimumAspectRatio: 1.8,
  lowriseMaximumHeightM: 6.4,
  lowriseMaximumAreaM2: 400,
});
