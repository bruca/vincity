// @ts-check

import { deepFreeze } from "../engine/contracts.mjs";

const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/;
const COLOR_PATTERN = /^#[0-9A-F]{6}$/;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;

function channel(hex, offset) {
  return Number.parseInt(hex.slice(offset, offset + 2), 16);
}

function hexColor(red, green, blue) {
  return `#${[red, green, blue]
    .map((value) =>
      Math.max(0, Math.min(255, Math.round(value)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`.toUpperCase();
}

function mix(left, right, rightWeight) {
  const weight = Math.max(0, Math.min(1, rightWeight));
  return hexColor(
    channel(left, 1) * (1 - weight) + channel(right, 1) * weight,
    channel(left, 3) * (1 - weight) + channel(right, 3) * weight,
    channel(left, 5) * (1 - weight) + channel(right, 5) * weight,
  );
}

function requireInput(input) {
  if (
    !input ||
    typeof input !== "object" ||
    !IDENTIFIER_PATTERN.test(input.target?.worldReleaseId || "") ||
    !IDENTIFIER_PATTERN.test(input.target?.featureId || "") ||
    !SHA256_PATTERN.test(input.sourceImageSha256 || "") ||
    !COLOR_PATTERN.test(input.sourceColor || "")
  ) {
    throw new TypeError(
      "A valid building target and sanitized photo are required.",
    );
  }
}

/**
 * Build three renderer-neutral, deterministic Solo preview recipes. The photo
 * contributes a locally sampled colour only; geometry remains procedural and
 * is resolved against the immutable semantic building envelope by the adapter.
 */
export function createBuildingPreviewSet(input) {
  requireInput(input);
  const sourceColor = input.sourceColor;
  const suffix = input.sourceImageSha256.slice(7, 19);
  const samples = [
    {
      sampleId: `original-${suffix}`,
      variantId: "original",
      style: "original",
      label: "Photo palette",
      description:
        "Light plaster, window bays, and an accent sampled from your photo.",
      recipeId: "building-photo-palette-v1",
      palette: {
        primary: mix(sourceColor, "#F5F0E5", 0.78),
        secondary: mix(sourceColor, "#18352D", 0.62),
        accent: sourceColor,
      },
      facade: { columns: 5, rows: 3, trim: "slim", canopy: "flat" },
    },
    {
      sampleId: `modern-${suffix}`,
      variantId: "modern",
      style: "modern",
      label: "Coastal modern",
      description: "Pale concrete, deep glass, and a clean shaded canopy.",
      recipeId: "building-coastal-modern-v1",
      palette: {
        primary: "#E7EBE8",
        secondary: mix(sourceColor, "#234A44", 0.68),
        accent: "#D27C42",
      },
      facade: { columns: 7, rows: 4, trim: "grid", canopy: "blade" },
    },
    {
      sampleId: `retro-${suffix}`,
      variantId: "retro",
      style: "retro",
      label: "Nha Trang retro",
      description: "Warm plaster, darker trim, and a shaded street-level band.",
      recipeId: "building-nha-trang-retro-v1",
      palette: {
        primary: mix(sourceColor, "#D9B38C", 0.82),
        secondary: "#704536",
        accent: mix(sourceColor, "#2F6E68", 0.72),
      },
      facade: { columns: 4, rows: 2, trim: "heavy", canopy: "striped" },
    },
  ];
  return deepFreeze({
    schemaVersion: 1,
    scope: "solo-local-preview",
    sampleSetId: `local-${suffix}`,
    target: {
      worldReleaseId: input.target.worldReleaseId,
      featureId: input.target.featureId,
    },
    reference: {
      sourceImageSha256: input.sourceImageSha256,
      use: "palette-only",
    },
    generator: {
      kind: "procedural",
      providerId: "vincity-browser-building-sampler",
      modelId: null,
      version: "1.0.0",
    },
    samples,
    review: { status: "not-submitted" },
    publication: { status: "not-published" },
  });
}

export function buildingPreviewSample(previewSet, sampleId) {
  if (
    previewSet?.schemaVersion !== 1 ||
    previewSet.scope !== "solo-local-preview" ||
    typeof sampleId !== "string"
  ) {
    return null;
  }
  return (
    previewSet.samples?.find((sample) => sample.sampleId === sampleId) || null
  );
}
