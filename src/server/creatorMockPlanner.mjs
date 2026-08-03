// @ts-check

import { createHash } from "node:crypto";
import { deepFreeze } from "../engine/contracts.mjs";

const MOCK_GENERATOR = deepFreeze({
  kind: "procedural",
  providerId: "vincity-local-mock",
  modelId: null,
  version: "1.0.0",
});

function stableJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

const RECIPE_SHA256 = sha256(
  stableJson({
    recipeId: "creator-mock-plan",
    recipeVersion: MOCK_GENERATOR.version,
    behavior:
      "Describe a generic envelope-bound candidate without generating media or changing canonical geography.",
  }),
);

/**
 * Provider-neutral deterministic intake preview. It intentionally emits only a
 * content-addressed generation plan. A reviewed model adapter can later replace
 * this port in the world-builder workload. Core API intake never runs model
 * inference, and release promotion remains a separate world-builder action.
 */
export function createDeterministicCreatorMockPlanner() {
  return Object.freeze({
    async plan({ candidateId, contribution }) {
      const planDocument = {
        schemaVersion: 1,
        recipeId: "creator-mock-plan",
        recipeVersion: MOCK_GENERATOR.version,
        assetKind: contribution.assetKind,
        target: { ...contribution.target },
        style: contribution.customization.style,
        palette: { ...contribution.customization.palette },
        genericInterpretation: true,
        canonicalGeographyMutation: false,
        sourceImageSha256: contribution.sourceImage.sha256,
      };
      const planBytes = Buffer.from(stableJson(planDocument), "utf8");
      return deepFreeze({
        schemaVersion: 1,
        candidateId,
        candidateType: "mock-generation-plan",
        generator: { ...MOCK_GENERATOR },
        sourceImageSha256: contribution.sourceImage.sha256,
        promptOrRecipeSha256: RECIPE_SHA256,
        plan: {
          mediaType: "application/vnd.vincity.creator-plan+json",
          sha256: sha256(planBytes),
          bytes: planBytes.length,
        },
        validation: {
          canonicalGeography: "pass",
          fileSafety: "review",
          geometry: "review",
          performance: "review",
          privacy: "review",
          rights: "review",
          similarity: "review",
        },
        review: {
          status: "pending",
          reviewerId: null,
          reviewedAt: null,
          approvedSha256: null,
        },
        publication: {
          status: "not-published",
          worldReleaseId: null,
        },
      });
    },
  });
}
