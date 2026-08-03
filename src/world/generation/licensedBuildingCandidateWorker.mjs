// @ts-check

import { createHash } from "node:crypto";
import { validateBytes } from "gltf-validator";
import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";
import { KARTAVIEW_SOURCE_POLICY } from "../acquisition/kartaViewImagery.mjs";
import {
  LICENSED_IMAGERY_BUILDING_VISUAL_RECIPE,
  createLicensedImageryBuildingVisualGlb,
} from "../build/texturedGlb.mjs";
import {
  defineLicensedBuildingObservation,
  licensedBuildingObservationSha256,
} from "./licensedBuildingObservation.mjs";
import { resolveBuildingVisualConstraint } from "./developmentVisualPreview.mjs";
import {
  defineFoundryJob,
  defineFoundryProviderManifest,
  foundryProviderManifestSha256,
  runFoundryJob,
} from "./foundryWorker.mjs";

const MAX_CANDIDATE_BYTES = 2 * 1024 * 1024;

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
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

const PROVIDER_RECIPE = deepFreeze({
  schemaVersion: 1,
  recipe: LICENSED_IMAGERY_BUILDING_VISUAL_RECIPE,
  descriptorContract: "generic-facade-visual-cues@1",
  decoder: "jpeg-js@0.4.4-acquisition-stage-only",
  behavior:
    "Generate a generic GLB overlay inside the canonical building envelope from muted palette and coarse rhythm cues only; embed no source pixels, names, logos, coordinates, or URLs.",
});
const PROVIDER_RECIPE_SHA256 = sha256(
  Buffer.from(stableJson(PROVIDER_RECIPE), "utf8"),
);

export const LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST =
  defineFoundryProviderManifest({
    schemaVersion: 1,
    providerId: "vincity-licensed-building-visual",
    enabled: true,
    audit: {
      status: "approved",
      decisionId: "licensed-building-visual-provider-v1",
      reviewerId: "vincity-maintainers",
      reviewedAt: "2026-08-02T00:00:00Z",
    },
    generator: {
      kind: "procedural",
      modelId: null,
      version: LICENSED_IMAGERY_BUILDING_VISUAL_RECIPE.version,
    },
    supplyChain: {
      codeRevision: `sha256:${PROVIDER_RECIPE_SHA256}`,
      checkpointSha256: null,
      checkpointLicenseId: null,
      dependencyLockSha256: null,
      sbomSha256: null,
    },
    execution: {
      kind: "in-process",
      networkAccess: false,
      shellAccess: false,
      maxDurationMs: 15_000,
    },
    output: {
      artifactKind: "licensed-building-visual-glb",
      mediaType: "model/gltf-binary",
      maxBytes: MAX_CANDIDATE_BYTES,
      license: {
        id: "CC-BY-SA-4.0",
        rightsReviewed: true,
        commercialUse: true,
        modify: true,
        redistribute: true,
        offlineCache: true,
      },
    },
  });

export const LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST_SHA256 =
  foundryProviderManifestSha256(LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST);

function artifactBinding(worldPack, observation) {
  const constraint = resolveBuildingVisualConstraint(
    worldPack,
    observation.featureId,
  );
  if (
    observation.worldReleaseId !== worldPack.manifest.releaseId ||
    observation.packId !== worldPack.manifest.packId ||
    observation.canonicalConstraintSha256 !==
      constraint.canonicalConstraintSha256
  ) {
    fail(
      "building_observation_target_mismatch",
      "The licensed image observation does not match the immutable building constraint.",
    );
  }
  return constraint;
}

function createRequest({ observation, constraint }) {
  const identity = sha256(
    `${observation.observationId}:${observation.featureId}:${observation.descriptor.descriptorSha256}`,
  ).slice(0, 24);
  const sourceRecordSha256 = sha256(
    Buffer.from(stableJson(observation.source), "utf8"),
  );
  return {
    identity,
    request: {
      schemaVersion: 1,
      requestId: `generic-building-visual-${identity}`,
      envelope: constraint.envelope,
      assetKind: "generic-building-visual",
      brief:
        "Create a generic unbranded building overlay using muted colour and coarse facade rhythm cues only.",
      contentPolicy: {
        generic: true,
        branded: false,
        exactReplica: false,
      },
      inputRights: [
        {
          inputId: "canonical-building-constraint-v1",
          sha256: constraint.canonicalConstraintSha256,
          rightsBasis: "licensed",
          licenseId: "ODbL-1.0",
          rightsReviewed: true,
          generatorUseAllowed: true,
        },
        {
          inputId: `licensed-image-${identity}`,
          sha256: observation.image.sha256,
          rightsBasis: "licensed",
          licenseId: observation.source.licenseId,
          rightsReviewed: true,
          generatorUseAllowed: true,
        },
        {
          inputId: `visual-cues-${identity}`,
          sha256: observation.descriptor.descriptorSha256,
          rightsBasis: "licensed",
          licenseId: observation.source.licenseId,
          rightsReviewed: true,
          generatorUseAllowed: true,
        },
        {
          inputId: `imagery-source-${identity}`,
          sha256: sourceRecordSha256,
          rightsBasis: "licensed",
          licenseId: observation.source.licenseId,
          rightsReviewed: true,
          generatorUseAllowed: true,
        },
        {
          inputId: "licensed-building-visual-recipe-v1",
          sha256: PROVIDER_RECIPE_SHA256,
          rightsBasis: "owned",
          licenseId: "MIT",
          rightsReviewed: true,
          generatorUseAllowed: true,
        },
      ],
    },
  };
}

function parseGlbJson(bytes) {
  if (
    bytes.length < 28 ||
    bytes.readUInt32LE(0) !== 0x46546c67 ||
    bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.length ||
    bytes.readUInt32LE(16) !== 0x4e4f534a
  ) {
    fail(
      "unsafe_licensed_building_candidate",
      "The generated building candidate is not a complete GLB 2 file.",
    );
  }
  const jsonLength = bytes.readUInt32LE(12);
  try {
    return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"));
  } catch {
    fail(
      "unsafe_licensed_building_candidate",
      "The generated building GLB metadata is invalid.",
    );
  }
}

function containsUri(value) {
  if (Array.isArray(value)) return value.some(containsUri);
  if (!value || typeof value !== "object") return false;
  if (Object.hasOwn(value, "uri")) return true;
  return Object.values(value).some(containsUri);
}

async function validateGeneratedVisual(bytes, observation, constraint) {
  if (bytes.length === 0 || bytes.length > MAX_CANDIDATE_BYTES) {
    fail(
      "licensed_building_candidate_budget_exceeded",
      "The building GLB exceeds its reviewed byte budget.",
    );
  }
  const gltf = parseGlbJson(bytes);
  const influence = gltf.extras?.visualInfluence;
  if (
    gltf.asset?.version !== "2.0" ||
    containsUri(gltf) ||
    gltf.extras?.featureBinding?.featureId !== observation.featureId ||
    gltf.extras.featureBinding.canonicalGeographyMutation !== false ||
    influence?.observationId !== observation.observationId ||
    influence?.observationSha256 !==
      licensedBuildingObservationSha256(observation) ||
    influence?.sourceItemId !== observation.source.itemId ||
    influence?.capturedAt !== observation.source.capturedAt ||
    influence?.observedAt !== observation.source.observedAt ||
    influence?.sourceImageSha256 !== observation.image.sha256 ||
    influence?.descriptorSha256 !== observation.descriptor.descriptorSha256 ||
    influence?.sourcePixelsEmbedded !== false ||
    influence?.exactFacadeReconstruction !== false ||
    stableJson(gltf.extras?.origin) !== stableJson(constraint.anchor)
  ) {
    fail(
      "unsafe_licensed_building_candidate",
      "The generated building GLB is not bound to its non-reconstructive canonical inputs.",
    );
  }
  const report = await validateBytes(new Uint8Array(bytes), {
    uri: `${sha256(bytes)}.glb`,
    maxIssues: 100,
  });
  if (report.issues.numErrors !== 0 || report.issues.numWarnings !== 0) {
    fail(
      "licensed_building_gltf_validation_failed",
      "The generated building GLB failed Khronos validation.",
    );
  }
}

export function createLicensedBuildingVisualProvider({
  observation: observationInput,
  constraint,
  request: expectedRequest,
}) {
  const observation = defineLicensedBuildingObservation(observationInput);
  return Object.freeze({
    manifest: LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST,
    async generate({ request, seed }) {
      if (
        stableJson(request) !== stableJson(expectedRequest) ||
        typeof seed !== "string" ||
        seed.length < 8
      ) {
        fail(
          "licensed_building_provider_binding_failed",
          "The provider input differs from its reviewed job binding.",
        );
      }
      const visual = createLicensedImageryBuildingVisualGlb({
        featureId: observation.featureId,
        footprint: constraint.footprint,
        heightM: constraint.feature.properties.heightM,
        anchor: constraint.anchor,
        visualProfile: observation.descriptor,
        source: {
          observationId: observation.observationId,
          observationSha256: licensedBuildingObservationSha256(observation),
          itemId: observation.source.itemId,
          capturedAt: observation.source.capturedAt,
          observedAt: observation.source.observedAt,
          sourceImageSha256: observation.image.sha256,
          descriptorSha256: observation.descriptor.descriptorSha256,
          sourceRegistryId: observation.source.sourceRegistryId,
          providerId: observation.source.providerId,
          licenseId: observation.source.licenseId,
          attribution: observation.source.attribution,
        },
      });
      await validateGeneratedVisual(visual.bytes, observation, constraint);
      return {
        promptOrRecipeSha256: PROVIDER_RECIPE_SHA256,
        bytes: visual.bytes,
      };
    },
  });
}

/** Convert one reviewed KartaView match into a privacy-minimized job record. */
export function createKartaViewBuildingObservation({
  worldPack,
  assignment,
  image,
  descriptor,
  reviewedAt,
}) {
  if (
    assignment?.observation?.providerId !== "kartaview" ||
    assignment.featureId === undefined ||
    image?.mediaType !== "image/jpeg" ||
    image.sha256 !== descriptor?.sourceImageSha256
  ) {
    fail(
      "invalid_kartaview_building_observation",
      "A KartaView observation requires one matched canonical building and analyzed JPEG.",
    );
  }
  const constraint = resolveBuildingVisualConstraint(
    worldPack,
    assignment.featureId,
  );
  return defineLicensedBuildingObservation({
    schemaVersion: 1,
    observationId: `kartaview-observation-${assignment.observation.itemId}`,
    worldReleaseId: worldPack.manifest.releaseId,
    packId: worldPack.manifest.packId,
    featureId: assignment.featureId,
    canonicalConstraintSha256: constraint.canonicalConstraintSha256,
    source: {
      sourceRegistryId: assignment.observation.sourceRegistryId,
      providerId: "kartaview",
      itemId: assignment.observation.itemId,
      capturedAt: assignment.observation.capturedAt,
      observedAt: assignment.observation.observedAt,
      licenseId: KARTAVIEW_SOURCE_POLICY.licenseId,
      licenseUrl: KARTAVIEW_SOURCE_POLICY.licenseUrl,
      attribution: KARTAVIEW_SOURCE_POLICY.attribution,
      termsUrl: KARTAVIEW_SOURCE_POLICY.termsUrl,
    },
    image: {
      sha256: image.sha256,
      bytes: image.bytes.length,
      mediaType: image.mediaType,
    },
    descriptor,
    permissions: {
      commercialUse: true,
      modify: true,
      redistribute: true,
      offlineCache: true,
      generatorUse: true,
    },
    privacy: {
      providerBlurred: assignment.observation.providerBlurred,
      faces: "review",
      licensePlates: "review",
      sensitiveDetails: "review",
    },
    review: {
      status: "admitted-for-quarantine",
      reviewerId: "vincity-kartaview-source-policy-v1",
      reviewedAt,
    },
  });
}

/** Build a provider-bound job from a server-resolved canonical target. */
export function prepareLicensedBuildingCandidateJob({
  worldPack,
  observation: observationInput,
  seed,
}) {
  const observation = defineLicensedBuildingObservation(observationInput);
  const constraint = artifactBinding(worldPack, observation);
  if (typeof seed !== "string" || seed.length < 8 || seed.length > 128) {
    fail(
      "invalid_licensed_building_seed",
      "Licensed building jobs require an explicit bounded seed.",
    );
  }
  const { identity, request } = createRequest({ observation, constraint });
  const job = defineFoundryJob({
    schemaVersion: 1,
    jobId: `licensed-building-job-${identity}`,
    candidateId: `licensed-building-candidate-${identity}`,
    provider: {
      providerId: LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST.providerId,
      manifestSha256: LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST_SHA256,
    },
    request,
    seed,
  });
  return Object.freeze({
    job,
    provider: createLicensedBuildingVisualProvider({
      observation,
      constraint,
      request: job.request,
    }),
    observation,
    observationSha256: licensedBuildingObservationSha256(observation),
    constraint,
  });
}

/** Generate one private, pending, non-published building candidate. */
export async function runLicensedBuildingCandidate({
  worldPack,
  observation,
  seed,
  quarantine,
}) {
  const prepared = prepareLicensedBuildingCandidateJob({
    worldPack,
    observation,
    seed,
  });
  const result = await runFoundryJob({
    job: prepared.job,
    providers: [prepared.provider],
    quarantine,
  });
  return deepFreeze({
    schemaVersion: 1,
    status: result.status,
    binding: {
      worldReleaseId: prepared.observation.worldReleaseId,
      packId: prepared.observation.packId,
      featureId: prepared.observation.featureId,
      observationId: prepared.observation.observationId,
      observationSha256: prepared.observationSha256,
      canonicalConstraintSha256: prepared.observation.canonicalConstraintSha256,
      sourceRegistryId: prepared.observation.source.sourceRegistryId,
      sourceItemId: prepared.observation.source.itemId,
      capturedAt: prepared.observation.source.capturedAt,
      observedAt: prepared.observation.source.observedAt,
      sourceImageSha256: prepared.observation.image.sha256,
      descriptorSha256: prepared.observation.descriptor.descriptorSha256,
      licenseId: prepared.observation.source.licenseId,
      attribution: prepared.observation.source.attribution,
    },
    candidate: result,
  });
}
