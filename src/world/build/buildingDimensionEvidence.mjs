// @ts-check

export const BUILDING_DIMENSION_LIMITS = Object.freeze({
  normalizedHeightM: 180,
  normalizedSourceLevels: 256,
});

const SOURCED_HEIGHT_RULES = new Set([
  "osm-height",
  "osm-height-capped-180m",
  "overture-height",
  "overture-height-capped-180m",
]);
const SOURCED_LEVEL_COUNT_RULES = new Set([
  "osm-building-levels",
  "osm-building-levels-capped-256",
  "overture-num-floors",
  "overture-num-floors-capped-256",
]);

/**
 * Classify normalized building rules without treating a safety cap as loss of
 * source provenance. Capping remains a separate, explicit fact.
 *
 * @param {object} properties
 */
export function classifyBuildingDimensionEvidence(properties = {}) {
  const heightRule =
    typeof properties.heightRule === "string" ? properties.heightRule : "";
  const buildingLevelsRule =
    typeof properties.buildingLevelsRule === "string"
      ? properties.buildingLevelsRule
      : "";
  return Object.freeze({
    hasSourcedHeight: SOURCED_HEIGHT_RULES.has(heightRule),
    hasCappedSourcedHeight: [
      "osm-height-capped-180m",
      "overture-height-capped-180m",
    ].includes(heightRule),
    hasSourcedLevelCount: SOURCED_LEVEL_COUNT_RULES.has(buildingLevelsRule),
    hasCappedSourcedLevelCount: [
      "osm-building-levels-capped-256",
      "overture-num-floors-capped-256",
    ].includes(buildingLevelsRule),
    heightDerivedFromSourcedLevels:
      heightRule.startsWith("building-levels-") ||
      heightRule.startsWith("overture-num-floors-"),
    hasCappedLevelDerivedHeight:
      heightRule === "building-levels-3-2m-capped-180m-v1" ||
      heightRule === "overture-num-floors-3-2m-capped-180m-v1",
  });
}
