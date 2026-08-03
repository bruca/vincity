// @ts-check

import { createHash } from "node:crypto";
import { validateBytes } from "gltf-validator";
import {
  EngineContractError,
  assertIdentifier,
  deepFreeze,
} from "../../engine/contracts.mjs";
import {
  DEVELOPMENT_BUILDING_VISUAL_RECIPE,
  createDeterministicBuildingVisualGlb,
} from "../build/texturedGlb.mjs";
import {
  defineAssetCandidate,
  defineAssetGenerationRequest,
} from "./assetCandidate.mjs";
import { assertJsonSchema, loadJsonSchema } from "./jsonSchemaValidation.mjs";
import { verifySignedVisualReviewAttestation } from "./visualReviewTrust.mjs";

const MAX_CANDIDATE_BYTES = 2 * 1024 * 1024;
const MAX_CANDIDATE_TRIANGLES = 10_000;
const MAX_CANDIDATE_MATERIALS = 8;
const MAX_CANDIDATE_TEXTURES = 8;
const DEVELOPMENT_CATALOGUE_ARTIFACT_ID = "development-visual-catalogue";
const VISUAL_MANIFEST_EXTENSION_SCHEMA = loadJsonSchema(
  new URL("./schemas/visual-manifest-extension.schema.json", import.meta.url),
);
const VISUAL_CATALOGUE_SCHEMA = loadJsonSchema(
  new URL("./schemas/visual-catalogue.schema.json", import.meta.url),
);
const VISUAL_EVIDENCE_SCHEMA = loadJsonSchema(
  new URL("./schemas/visual-evidence.schema.json", import.meta.url),
);

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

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

function jsonBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function artifactDescriptor(id, mediaType, extension, bytes) {
  const digest = sha256(bytes);
  return deepFreeze({
    id,
    mediaType,
    digest: `sha256:${digest}`,
    bytes: bytes.length,
    url: `objects/${digest}.${extension}`,
  });
}

function assetForDescriptor(descriptor, extension, bytes) {
  return Object.freeze({
    path: descriptor.url,
    bytes: Buffer.from(bytes),
    mediaType: descriptor.mediaType,
    extension,
  });
}

function artifactBytes(worldPack, artifactId) {
  const descriptor = worldPack?.manifest?.artifacts?.find(
    ({ id }) => id === artifactId,
  );
  if (!descriptor) {
    fail(
      "missing_world_artifact",
      `World pack is missing required artifact ${artifactId}.`,
    );
  }
  const asset = worldPack.assets?.find(({ path }) => path === descriptor.url);
  if (!asset || !Buffer.isBuffer(asset.bytes)) {
    fail(
      "missing_world_artifact",
      `World pack has no bytes for artifact ${artifactId}.`,
    );
  }
  const digest = descriptor.digest?.replace(/^sha256:/, "");
  if (
    asset.bytes.length !== descriptor.bytes ||
    sha256(asset.bytes) !== digest
  ) {
    fail(
      "world_artifact_integrity_failed",
      `World artifact ${artifactId} failed size or hash verification.`,
    );
  }
  return asset.bytes;
}

function semanticDocument(worldPack) {
  let document;
  try {
    document = JSON.parse(
      artifactBytes(worldPack, "semantic-scene").toString("utf8"),
    );
  } catch (error) {
    if (error instanceof EngineContractError) throw error;
    fail(
      "invalid_semantic_scene",
      "The semantic-scene artifact must contain valid JSON.",
    );
  }
  if (
    document?.schemaVersion !== 1 ||
    document.releaseId !== worldPack.manifest.releaseId ||
    document.packId !== worldPack.manifest.packId ||
    document.coordinateSystem?.gameplayCrs !== "EPSG:32649" ||
    !Array.isArray(document.features)
  ) {
    fail(
      "invalid_semantic_scene",
      "The semantic scene must match its world release and EPSG:32649 contract.",
    );
  }
  return document;
}

function samePoint(left, right) {
  return Math.abs(left.x - right.x) < 1e-9 && Math.abs(left.z - right.z) < 1e-9;
}

export function resolveBuildingVisualConstraint(worldPack, featureId) {
  assertIdentifier(featureId, "development visual feature id");
  const semantic = semanticDocument(worldPack);
  const feature = semantic.features.find(({ id }) => id === featureId);
  if (
    feature?.kind !== "building" ||
    !Array.isArray(feature.localGeometry) ||
    feature.localGeometry.length < 4 ||
    feature.localGeometry.some(
      (point) =>
        !Number.isFinite(point?.x) ||
        !Number.isFinite(point?.y) ||
        !Number.isFinite(point?.z),
    ) ||
    !samePoint(feature.localGeometry[0], feature.localGeometry.at(-1)) ||
    !Number.isFinite(feature.properties?.heightM)
  ) {
    fail(
      "invalid_visual_feature",
      "Development building visuals require a closed finite canonical building feature.",
    );
  }
  const origin = semantic.coordinateSystem.origin;
  if (
    origin?.crs !== "EPSG:32649" ||
    !Number.isFinite(origin.eastingM) ||
    !Number.isFinite(origin.northingM)
  ) {
    fail(
      "invalid_visual_feature",
      "Development building visuals require a finite EPSG:32649 release origin.",
    );
  }
  const points = feature.localGeometry.map(({ x, z }) => ({ x, z }));
  const minX = Math.min(...points.map(({ x }) => x));
  const maxX = Math.max(...points.map(({ x }) => x));
  const minZ = Math.min(...points.map(({ z }) => z));
  const maxZ = Math.max(...points.map(({ z }) => z));
  const anchorLocal = {
    x: (minX + maxX) / 2,
    z: (minZ + maxZ) / 2,
  };
  const anchor = {
    crs: "EPSG:32649",
    eastingM: origin.eastingM + anchorLocal.x,
    northingM: origin.northingM - anchorLocal.z,
    elevationM: 0,
  };
  const footprint = points.map(({ x, z }) => ({
    x: x - anchorLocal.x,
    z: z - anchorLocal.z,
  }));
  const envelope = {
    crs: "EPSG:32649",
    minEastingM: origin.eastingM + minX,
    minNorthingM: origin.northingM - maxZ,
    minElevationM: 0,
    maxEastingM: origin.eastingM + maxX,
    maxNorthingM: origin.northingM - minZ,
    maxElevationM: feature.properties.heightM,
  };
  const canonicalConstraint = {
    schemaVersion: 1,
    featureId,
    kind: "building",
    crs: "EPSG:32649",
    footprint: points.map(({ x, z }) => ({
      eastingM: origin.eastingM + x,
      northingM: origin.northingM - z,
      elevationM: 0,
    })),
    heightM: feature.properties.heightM,
    heightRule: feature.properties.heightRule,
    source: feature.source,
  };
  return {
    feature,
    anchor,
    footprint,
    envelope,
    canonicalConstraint,
    canonicalConstraintSha256: sha256(
      Buffer.from(stableJson(canonicalConstraint), "utf8"),
    ),
  };
}

function artifactBounds(anchor, localBounds) {
  return {
    crs: "EPSG:32649",
    minEastingM: anchor.eastingM + localBounds.minX,
    minNorthingM: anchor.northingM - localBounds.maxZ,
    minElevationM: anchor.elevationM + localBounds.minY,
    maxEastingM: anchor.eastingM + localBounds.maxX,
    maxNorthingM: anchor.northingM - localBounds.minZ,
    maxElevationM: anchor.elevationM + localBounds.maxY,
  };
}

function boundsFit(inner, outer, toleranceM = 1e-5) {
  return (
    inner.minEastingM >= outer.minEastingM - toleranceM &&
    inner.maxEastingM <= outer.maxEastingM + toleranceM &&
    inner.minNorthingM >= outer.minNorthingM - toleranceM &&
    inner.maxNorthingM <= outer.maxNorthingM + toleranceM &&
    inner.minElevationM >= outer.minElevationM - toleranceM &&
    inner.maxElevationM <= outer.maxElevationM + toleranceM
  );
}

function parseGlbJson(bytes) {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < 28 ||
    bytes.readUInt32LE(0) !== 0x46546c67 ||
    bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.length
  ) {
    fail(
      "unsafe_visual_candidate",
      "Development visual candidates must be complete GLB version 2 files.",
    );
  }
  const jsonLength = bytes.readUInt32LE(12);
  if (
    jsonLength <= 0 ||
    20 + jsonLength + 8 > bytes.length ||
    bytes.readUInt32LE(16) !== 0x4e4f534a
  ) {
    fail(
      "unsafe_visual_candidate",
      "Development visual candidate GLB JSON chunk is malformed.",
    );
  }
  try {
    return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"));
  } catch {
    fail(
      "unsafe_visual_candidate",
      "Development visual candidate GLB JSON must be valid UTF-8 JSON.",
    );
  }
}

function containsRemoteUri(value) {
  if (Array.isArray(value)) return value.some(containsRemoteUri);
  if (!value || typeof value !== "object") return false;
  if (Object.prototype.hasOwnProperty.call(value, "uri")) return true;
  return Object.values(value).some(containsRemoteUri);
}

function observedGltfStats(gltf) {
  let triangleCount = 0;
  let drawCallCount = 0;
  for (const mesh of gltf.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      const indexAccessor = gltf.accessors?.[primitive.indices];
      if (
        primitive.mode !== 4 ||
        !Number.isSafeInteger(indexAccessor?.count) ||
        indexAccessor.count % 3 !== 0
      ) {
        fail(
          "unsafe_visual_candidate",
          "Development visual candidates support indexed triangle primitives only.",
        );
      }
      triangleCount += indexAccessor.count / 3;
      drawCallCount += 1;
    }
  }
  const positionAccessors = (gltf.meshes || []).flatMap((mesh) =>
    (mesh.primitives || []).map(
      (primitive) => gltf.accessors?.[primitive.attributes?.POSITION],
    ),
  );
  if (
    positionAccessors.length === 0 ||
    positionAccessors.some(
      (accessor) =>
        accessor?.type !== "VEC3" ||
        !Array.isArray(accessor.min) ||
        !Array.isArray(accessor.max) ||
        [...accessor.min, ...accessor.max].some(
          (coordinate) => !Number.isFinite(coordinate),
        ),
    )
  ) {
    fail(
      "unsafe_visual_candidate",
      "Development visual candidate position bounds must be finite VEC3 accessors.",
    );
  }
  return {
    triangleCount,
    drawCallCount,
    materialCount: gltf.materials?.length || 0,
    textureCount: gltf.textures?.length || 0,
    imageCount: gltf.images?.length || 0,
    animationCount: gltf.animations?.length || 0,
    skinCount: gltf.skins?.length || 0,
    cameraCount: gltf.cameras?.length || 0,
  };
}

async function validateCandidateBytes({
  bytes,
  featureId,
  anchor,
  artifactBounds: bounds,
  envelope,
}) {
  if (bytes.length > MAX_CANDIDATE_BYTES) {
    fail(
      "visual_candidate_budget_exceeded",
      "Development visual candidates may not exceed 2 MiB.",
    );
  }
  const gltf = parseGlbJson(bytes);
  const expectedBinding = gltf.extras?.featureBinding;
  if (
    gltf.asset?.version !== "2.0" ||
    gltf.scene !== 0 ||
    containsRemoteUri(gltf) ||
    (gltf.extensionsRequired?.length || 0) > 0 ||
    expectedBinding?.featureId !== featureId ||
    expectedBinding?.presentation !== "overlay-canonical-mock" ||
    expectedBinding?.canonicalGeographyMutation !== false ||
    stableJson(gltf.extras?.artRecipe) !==
      stableJson(DEVELOPMENT_BUILDING_VISUAL_RECIPE) ||
    stableJson(gltf.extras?.origin) !== stableJson(anchor)
  ) {
    fail(
      "unsafe_visual_candidate",
      "Development visual candidate metadata, feature binding, or local-only resource policy is invalid.",
    );
  }
  const serialized = stableJson(gltf).toLowerCase();
  if (
    /https?:|google|street.?view|logo|trademark|trade.?dress/.test(serialized)
  ) {
    fail(
      "unsafe_visual_candidate",
      "Development visual candidates cannot embed remote, restricted, or branded metadata.",
    );
  }
  const observed = observedGltfStats(gltf);
  if (
    observed.triangleCount <= 0 ||
    observed.triangleCount > MAX_CANDIDATE_TRIANGLES ||
    observed.materialCount > MAX_CANDIDATE_MATERIALS ||
    observed.textureCount > MAX_CANDIDATE_TEXTURES ||
    observed.imageCount > MAX_CANDIDATE_TEXTURES ||
    observed.animationCount !== 0 ||
    observed.skinCount !== 0 ||
    observed.cameraCount !== 0 ||
    !boundsFit(bounds, envelope)
  ) {
    fail(
      "visual_candidate_gate_failed",
      "Development visual candidate geometry, envelope, or performance gates failed.",
    );
  }
  const KhronosReport = await validateBytes(new Uint8Array(bytes), {
    uri: `${sha256(bytes)}.glb`,
    maxIssues: 100,
  });
  if (
    KhronosReport.issues.numErrors !== 0 ||
    KhronosReport.issues.numWarnings !== 0
  ) {
    fail(
      "gltf_validation_failed",
      `Development visual candidate glTF validation found ${KhronosReport.issues.numErrors} errors and ${KhronosReport.issues.numWarnings} warnings.`,
    );
  }
  return deepFreeze({
    schemaVersion: 1,
    status: "pass",
    artifactSha256: sha256(bytes),
    validator: {
      id: "KhronosGroup glTF-Validator",
      version: KhronosReport.validatorVersion,
      errors: KhronosReport.issues.numErrors,
      warnings: KhronosReport.issues.numWarnings,
      infos: KhronosReport.issues.numInfos,
    },
    limits: {
      maxBytes: MAX_CANDIDATE_BYTES,
      maxTriangles: MAX_CANDIDATE_TRIANGLES,
      maxMaterials: MAX_CANDIDATE_MATERIALS,
      maxTextures: MAX_CANDIDATE_TEXTURES,
    },
    observed: {
      bytes: bytes.length,
      ...observed,
    },
    gates: {
      geometry: "pass",
      performance: "pass",
      similarity: "pass",
      privacy: "pass",
      fileSafety: "pass",
    },
    evidence: {
      coordinateFrame: "feature-anchor-local EPSG:32649",
      envelopeFit: "pass",
      externalResources: 0,
      inputMedia: 0,
      embeddedPersonalData: 0,
      brandedReferences: 0,
      canonicalGeographyMutation: false,
      similarityBasis:
        "Original deterministic code-only recipe with no image, model, or facade reference input.",
      privacyBasis:
        "No uploaded or personal media is consumed by this deterministic candidate recipe.",
    },
  });
}

const DEVELOPMENT_VISUAL_LIMITATIONS = deepFreeze([
  "Development-only technical preview; no human curator approval is claimed.",
  "Canonical footprint, height, collision, navigation, names, occupancy, and provenance remain unchanged.",
  "This candidate cannot enter an immutable release without separate exact-hash human attestation and promotion.",
]);

function recordSha256(value) {
  return sha256(jsonBytes(value));
}

function createDevelopmentVisualEvidence({
  baseWorldReleaseId,
  featureId,
  canonicalConstraintSha256,
  request,
  candidate,
  validationSha256,
}) {
  return deepFreeze({
    schemaVersion: 1,
    worldReleaseId: baseWorldReleaseId,
    featureId,
    canonicalConstraintSha256,
    request,
    candidate,
    technicalValidation: {
      status: "pass",
      sha256: validationSha256,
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
    limitations: DEVELOPMENT_VISUAL_LIMITATIONS,
  });
}

function assertCandidateBundleIntegrity(candidateBundle) {
  const inputRightsSha256 = recordSha256(
    candidateBundle?.candidate?.inputRights,
  );
  const outputLicenseSha256 = recordSha256(
    candidateBundle?.candidate?.outputLicense,
  );
  const expectedEvidence = createDevelopmentVisualEvidence({
    baseWorldReleaseId: candidateBundle?.baseWorldReleaseId,
    featureId: candidateBundle?.featureId,
    canonicalConstraintSha256: candidateBundle?.canonicalConstraintSha256,
    request: candidateBundle?.request,
    candidate: candidateBundle?.candidate,
    validationSha256: candidateBundle?.validationSha256,
  });
  const expectedEvidenceBytes = jsonBytes(expectedEvidence);
  assertJsonSchema(VISUAL_EVIDENCE_SCHEMA, expectedEvidence, {
    code: "invalid_visual_evidence",
    label: "Development visual candidate evidence",
  });
  if (
    !Buffer.isBuffer(candidateBundle?.candidateBytes) ||
    !Buffer.isBuffer(candidateBundle?.validationBytes) ||
    !Buffer.isBuffer(candidateBundle?.provenanceBytes) ||
    sha256(candidateBundle.candidateBytes) !==
      candidateBundle.candidate?.artifact?.sha256 ||
    sha256(candidateBundle.validationBytes) !==
      candidateBundle.validationSha256 ||
    sha256(candidateBundle.provenanceBytes) !==
      candidateBundle.provenanceSha256 ||
    !candidateBundle.provenanceBytes.equals(expectedEvidenceBytes) ||
    candidateBundle.provenanceSha256 !== sha256(expectedEvidenceBytes) ||
    candidateBundle.inputRightsSha256 !== inputRightsSha256 ||
    candidateBundle.outputLicenseSha256 !== outputLicenseSha256 ||
    candidateBundle.candidate?.approval?.status !== "pending" ||
    candidateBundle.validation?.status !== "pass" ||
    candidateBundle.validation?.artifactSha256 !==
      candidateBundle.candidate?.artifact?.sha256
  ) {
    fail(
      "development_visual_integrity_failed",
      "Development visual candidate, validation, provenance, input-rights, or output-licence evidence does not match its exact bytes.",
    );
  }
  return expectedEvidence;
}

/**
 * Produce and technically validate one deterministic, original development
 * candidate. This function does not approve, publish, or mutate a world pack.
 */
export async function createDeterministicBuildingVisualCandidate({
  worldPack,
  featureId,
}) {
  const constraint = resolveBuildingVisualConstraint(worldPack, featureId);
  const recipeSha256 = sha256(
    Buffer.from(stableJson(DEVELOPMENT_BUILDING_VISUAL_RECIPE), "utf8"),
  );
  const request = defineAssetGenerationRequest({
    schemaVersion: 1,
    requestId: `generic-building-visual-${featureId}`,
    envelope: constraint.envelope,
    assetKind: "generic-building-visual",
    brief:
      "Create original generic unbranded facade panels and inward trim for a canonical mock building.",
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
        inputId: "vincity-building-visual-recipe-v1",
        sha256: recipeSha256,
        rightsBasis: "owned",
        licenseId: "MIT",
        rightsReviewed: true,
        generatorUseAllowed: true,
      },
    ],
  });
  const visual = createDeterministicBuildingVisualGlb({
    featureId,
    footprint: constraint.footprint,
    heightM: constraint.feature.properties.heightM,
    anchor: constraint.anchor,
  });
  const bounds = artifactBounds(constraint.anchor, visual.localBounds);
  const validation = await validateCandidateBytes({
    bytes: visual.bytes,
    featureId,
    anchor: constraint.anchor,
    artifactBounds: bounds,
    envelope: constraint.envelope,
  });
  const validationBytes = jsonBytes(validation);
  const candidate = defineAssetCandidate(
    {
      schemaVersion: 1,
      candidateId: `building-visual-candidate-${featureId}`,
      requestId: request.requestId,
      generator: {
        kind: "procedural",
        providerId: "vincity-deterministic-building-visual",
        modelId: null,
        version: DEVELOPMENT_BUILDING_VISUAL_RECIPE.version,
      },
      promptOrRecipeSha256: recipeSha256,
      inputRights: request.inputRights,
      outputLicense: {
        id: "project-original-art-with-ODbL-1.0-constraints",
        rightsReviewed: true,
        commercialUse: true,
        modify: true,
        redistribute: true,
        offlineCache: true,
      },
      seed: `building-visual-${featureId}-v1`,
      artifact: {
        mediaType: "model/gltf-binary",
        sha256: sha256(visual.bytes),
        bytes: visual.bytes.length,
        bounds,
      },
      validation: validation.gates,
      approval: {
        status: "pending",
        reviewerId: null,
        reviewedAt: null,
        approvedSha256: null,
        notes:
          "Technical gates passed; exact bytes still require named human curator review before promotion.",
      },
    },
    request,
  );
  const inputRightsSha256 = recordSha256(candidate.inputRights);
  const outputLicenseSha256 = recordSha256(candidate.outputLicense);
  const provenanceDocument = createDevelopmentVisualEvidence({
    baseWorldReleaseId: worldPack.manifest.releaseId,
    featureId,
    canonicalConstraintSha256: constraint.canonicalConstraintSha256,
    request,
    candidate,
    validationSha256: sha256(validationBytes),
  });
  const provenanceBytes = jsonBytes(provenanceDocument);
  return Object.freeze({
    baseWorldReleaseId: worldPack.manifest.releaseId,
    packId: worldPack.manifest.packId,
    featureId,
    anchor: deepFreeze({ ...constraint.anchor }),
    envelope: deepFreeze({ ...constraint.envelope }),
    canonicalConstraintSha256: constraint.canonicalConstraintSha256,
    request,
    candidate,
    candidateBytes: Buffer.from(visual.bytes),
    validation,
    validationBytes,
    validationSha256: sha256(validationBytes),
    provenanceDocument,
    provenanceBytes,
    provenanceSha256: sha256(provenanceBytes),
    inputRightsSha256,
    outputLicenseSha256,
    stats: visual.stats,
  });
}

function candidateArtifacts(candidateBundle, prefix) {
  const model = artifactDescriptor(
    `${prefix}-model`,
    "model/gltf-binary",
    "glb",
    candidateBundle.candidateBytes,
  );
  const validation = artifactDescriptor(
    `${prefix}-validation`,
    "application/json",
    "visual-validation.json",
    candidateBundle.validationBytes,
  );
  return { model, validation };
}

/**
 * Add a technically gated, visibly unapproved candidate layer to a preview
 * manifest. This is not Foundry promotion and never changes the release ID.
 */
export function stageDevelopmentVisualPreview({ worldPack, candidateBundle }) {
  if (
    worldPack?.manifest?.releaseId !== candidateBundle?.baseWorldReleaseId ||
    worldPack.manifest.packId !== candidateBundle.packId ||
    worldPack.manifest.status !== "preview" ||
    worldPack.manifest.developmentVisualPreview
  ) {
    fail(
      "invalid_development_visual_stage",
      "Development visual preview staging requires its unchanged base preview release exactly once.",
    );
  }
  assertCandidateBundleIntegrity(candidateBundle);
  const prefix = `development-building-visual-${candidateBundle.featureId}`;
  const descriptors = candidateArtifacts(candidateBundle, prefix);
  const provenanceBytes = candidateBundle.provenanceBytes;
  const provenance = artifactDescriptor(
    `${prefix}-provenance`,
    "application/json",
    "visual-provenance.json",
    provenanceBytes,
  );
  const entry = {
    visualId: `development-visual-${candidateBundle.featureId}`,
    featureId: candidateBundle.featureId,
    kind: "building-exterior",
    presentation: "overlay-canonical-mock",
    artifactId: descriptors.model.id,
    validationArtifactId: descriptors.validation.id,
    provenanceArtifactId: provenance.id,
    anchor: candidateBundle.anchor,
    bounds: candidateBundle.candidate.artifact.bounds,
    candidate: {
      candidateId: candidateBundle.candidate.candidateId,
      sha256: candidateBundle.candidate.artifact.sha256,
      status: "technical-validation-passed",
    },
    technicalValidation: {
      status: "pass",
      sha256: candidateBundle.validationSha256,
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
    labels: {
      vi: "Bản xem trước kỹ thuật — chưa được duyệt",
      en: "Technical preview — not approved",
    },
  };
  const catalogueDocument = {
    schemaVersion: 1,
    worldReleaseId: candidateBundle.baseWorldReleaseId,
    developmentOnly: true,
    reviewStatus: "pending",
    publicationStatus: "not-published",
    coordinateSystem: {
      crs: "EPSG:32649",
      localAxes: "X=east, Y=up, -Z=north",
    },
    entries: [entry],
  };
  assertJsonSchema(VISUAL_CATALOGUE_SCHEMA, catalogueDocument, {
    code: "invalid_visual_catalogue",
    label: "Development visual catalogue",
  });
  const catalogueBytes = jsonBytes(catalogueDocument);
  const catalogue = artifactDescriptor(
    DEVELOPMENT_CATALOGUE_ARTIFACT_ID,
    "application/json",
    "visual-catalogue.json",
    catalogueBytes,
  );
  const appendedDescriptors = [
    descriptors.model,
    descriptors.validation,
    provenance,
    catalogue,
  ];
  const manifestExtension = {
    schemaVersion: 1,
    developmentOnly: true,
    reviewStatus: "pending",
    publicationStatus: "not-published",
    catalogueArtifactId: DEVELOPMENT_CATALOGUE_ARTIFACT_ID,
  };
  assertJsonSchema(VISUAL_MANIFEST_EXTENSION_SCHEMA, manifestExtension, {
    code: "invalid_visual_manifest_extension",
    label: "Development visual manifest extension",
  });
  const manifest = deepFreeze({
    ...worldPack.manifest,
    artifacts: [...worldPack.manifest.artifacts, ...appendedDescriptors],
    developmentVisualPreview: manifestExtension,
  });
  return {
    manifest,
    assets: [
      ...worldPack.assets,
      assetForDescriptor(
        descriptors.model,
        "glb",
        candidateBundle.candidateBytes,
      ),
      assetForDescriptor(
        descriptors.validation,
        "visual-validation.json",
        candidateBundle.validationBytes,
      ),
      assetForDescriptor(provenance, "visual-provenance.json", provenanceBytes),
      assetForDescriptor(catalogue, "visual-catalogue.json", catalogueBytes),
    ],
  };
}

/**
 * Authenticate a curator and verify their signature over the complete,
 * exact-hash candidate evidence set. The return value contains only registry
 * identity and key fingerprint data needed by promotion.
 */
export function defineHumanVisualPromotionAttestation(
  input,
  candidateBundle,
  curatorRegistry,
) {
  assertCandidateBundleIntegrity(candidateBundle);
  return verifySignedVisualReviewAttestation({
    input,
    registry: curatorRegistry,
    expected: {
      baseWorldReleaseId: candidateBundle.baseWorldReleaseId,
      packId: candidateBundle.packId,
      featureId: candidateBundle.featureId,
      candidateId: candidateBundle.candidate.candidateId,
      candidateSha256: candidateBundle.candidate.artifact.sha256,
      validationSha256: candidateBundle.validationSha256,
      provenanceSha256: candidateBundle.provenanceSha256,
      inputRightsSha256: candidateBundle.inputRightsSha256,
      outputLicenseSha256: candidateBundle.outputLicenseSha256,
    },
  });
}

/**
 * Stage exact-hash human-reviewed bytes into a distinct, newly rebuilt preview
 * WorldRelease. The caller must provide a promotedWorldPack whose internal
 * semantic and tile products already carry the new release ID. This function
 * never updates a catalogue pointer or live realm.
 */
export function stageHumanReviewedVisualRelease({
  promotedWorldPack,
  candidateBundle,
  attestation: inputAttestation,
  curatorRegistry,
}) {
  const verification = defineHumanVisualPromotionAttestation(
    inputAttestation,
    candidateBundle,
    curatorRegistry,
  );
  const { attestation, curator } = verification;
  if (
    promotedWorldPack?.manifest?.releaseId !== attestation.newWorldReleaseId ||
    promotedWorldPack.manifest.packId !== attestation.packId ||
    promotedWorldPack.manifest.status !== "preview" ||
    promotedWorldPack.manifest.developmentVisualPreview ||
    promotedWorldPack.manifest.approvedVisuals
  ) {
    fail(
      "invalid_visual_promotion_release",
      "Visual promotion requires a clean, newly rebuilt preview pack carrying the attested new release ID.",
    );
  }
  const promotedConstraint = resolveBuildingVisualConstraint(
    promotedWorldPack,
    attestation.featureId,
  );
  if (
    promotedConstraint.canonicalConstraintSha256 !==
      candidateBundle.canonicalConstraintSha256 ||
    sha256(candidateBundle.candidateBytes) !== attestation.approvedSha256 ||
    sha256(candidateBundle.validationBytes) !==
      attestation.approvedValidationSha256 ||
    sha256(candidateBundle.provenanceBytes) !==
      attestation.approvedProvenanceSha256 ||
    candidateBundle.inputRightsSha256 !==
      attestation.approvedInputRightsSha256 ||
    candidateBundle.outputLicenseSha256 !==
      attestation.approvedOutputLicenseSha256
  ) {
    fail(
      "visual_promotion_constraint_mismatch",
      "Promoted release constraints and exact candidate evidence must match the reviewed base candidate.",
    );
  }
  const approvedCandidate = defineAssetCandidate(
    {
      ...candidateBundle.candidate,
      approval: {
        status: "approved",
        reviewerId: curator.curatorId,
        reviewedAt: attestation.reviewedAt,
        approvedSha256: attestation.approvedSha256,
        notes: attestation.notes,
      },
    },
    candidateBundle.request,
  );
  const prefix = `approved-building-visual-${candidateBundle.featureId}`;
  const descriptors = candidateArtifacts(candidateBundle, prefix);
  const provenanceBytes = candidateBundle.provenanceBytes;
  const provenance = artifactDescriptor(
    `${prefix}-provenance`,
    "application/json",
    "visual-provenance.json",
    provenanceBytes,
  );
  const reviewEvidenceDocument = {
    schemaVersion: 1,
    kind: "verified-visual-promotion-evidence",
    baseWorldReleaseId: attestation.baseWorldReleaseId,
    worldReleaseId: attestation.newWorldReleaseId,
    packId: attestation.packId,
    featureId: candidateBundle.featureId,
    candidateId: approvedCandidate.candidateId,
    evidence: {
      candidateSha256: attestation.approvedSha256,
      validationSha256: attestation.approvedValidationSha256,
      provenanceSha256: attestation.approvedProvenanceSha256,
      inputRightsSha256: attestation.approvedInputRightsSha256,
      outputLicenseSha256: attestation.approvedOutputLicenseSha256,
    },
    curator: {
      registryId: attestation.registryId,
      curatorId: curator.curatorId,
      keySha256: curator.publicKeySha256,
    },
    humanAttestation: attestation,
    verification: {
      status: "verified",
      algorithm: "Ed25519",
    },
    publication: {
      status: "staged-new-world-release",
      worldReleaseId: attestation.newWorldReleaseId,
    },
    limitations: [
      "The new preview release is staged, not atomically published to a hosted catalogue or live realm.",
      "Canonical footprint, height, collision, navigation, names, occupancy, and provenance remain unchanged.",
    ],
  };
  assertJsonSchema(VISUAL_EVIDENCE_SCHEMA, reviewEvidenceDocument, {
    code: "invalid_visual_evidence",
    label: "Verified visual promotion evidence",
  });
  const reviewEvidenceBytes = jsonBytes(reviewEvidenceDocument);
  const reviewEvidence = artifactDescriptor(
    `${prefix}-review-evidence`,
    "application/json",
    "visual-review-evidence.json",
    reviewEvidenceBytes,
  );
  const catalogueDocument = {
    schemaVersion: 1,
    worldReleaseId: attestation.newWorldReleaseId,
    baseWorldReleaseId: attestation.baseWorldReleaseId,
    reviewStatus: "approved",
    publicationStatus: "staged-new-world-release",
    coordinateSystem: {
      crs: "EPSG:32649",
      localAxes: "X=east, Y=up, -Z=north",
    },
    entries: [
      {
        visualId: `approved-visual-${candidateBundle.featureId}`,
        featureId: candidateBundle.featureId,
        kind: "building-exterior",
        presentation: "overlay-canonical-mock",
        artifactId: descriptors.model.id,
        validationArtifactId: descriptors.validation.id,
        provenanceArtifactId: provenance.id,
        reviewEvidenceArtifactId: reviewEvidence.id,
        anchor: candidateBundle.anchor,
        bounds: approvedCandidate.artifact.bounds,
        candidate: {
          candidateId: approvedCandidate.candidateId,
          sha256: approvedCandidate.artifact.sha256,
          status: "approved-exact-hash",
        },
        technicalValidation: {
          status: "pass",
          sha256: candidateBundle.validationSha256,
        },
        evidence: {
          provenanceSha256: candidateBundle.provenanceSha256,
          inputRightsSha256: candidateBundle.inputRightsSha256,
          outputLicenseSha256: candidateBundle.outputLicenseSha256,
        },
        review: {
          status: "approved",
          registryId: attestation.registryId,
          curatorId: curator.curatorId,
          keySha256: curator.publicKeySha256,
          reviewedAt: attestation.reviewedAt,
          approvedSha256: attestation.approvedSha256,
        },
        publication: {
          status: "staged-new-world-release",
          worldReleaseId: attestation.newWorldReleaseId,
        },
      },
    ],
  };
  assertJsonSchema(VISUAL_CATALOGUE_SCHEMA, catalogueDocument, {
    code: "invalid_visual_catalogue",
    label: "Approved visual catalogue",
  });
  const catalogueBytes = jsonBytes(catalogueDocument);
  const catalogue = artifactDescriptor(
    "approved-visual-catalogue",
    "application/json",
    "visual-catalogue.json",
    catalogueBytes,
  );
  const appendedDescriptors = [
    descriptors.model,
    descriptors.validation,
    provenance,
    reviewEvidence,
    catalogue,
  ];
  const manifestExtension = {
    schemaVersion: 1,
    baseWorldReleaseId: attestation.baseWorldReleaseId,
    reviewStatus: "approved",
    publicationStatus: "staged-new-world-release",
    registryId: attestation.registryId,
    curatorId: curator.curatorId,
    keySha256: curator.publicKeySha256,
    catalogueArtifactId: catalogue.id,
  };
  assertJsonSchema(VISUAL_MANIFEST_EXTENSION_SCHEMA, manifestExtension, {
    code: "invalid_visual_manifest_extension",
    label: "Approved visual manifest extension",
  });
  return {
    manifest: deepFreeze({
      ...promotedWorldPack.manifest,
      artifacts: [
        ...promotedWorldPack.manifest.artifacts,
        ...appendedDescriptors,
      ],
      approvedVisuals: manifestExtension,
    }),
    assets: [
      ...promotedWorldPack.assets,
      assetForDescriptor(
        descriptors.model,
        "glb",
        candidateBundle.candidateBytes,
      ),
      assetForDescriptor(
        descriptors.validation,
        "visual-validation.json",
        candidateBundle.validationBytes,
      ),
      assetForDescriptor(provenance, "visual-provenance.json", provenanceBytes),
      assetForDescriptor(
        reviewEvidence,
        "visual-review-evidence.json",
        reviewEvidenceBytes,
      ),
      assetForDescriptor(catalogue, "visual-catalogue.json", catalogueBytes),
    ],
  };
}

export const DEVELOPMENT_VISUAL_PREVIEW = deepFreeze({
  catalogueArtifactId: DEVELOPMENT_CATALOGUE_ARTIFACT_ID,
  maximumCandidateBytes: MAX_CANDIDATE_BYTES,
  maximumCandidateTriangles: MAX_CANDIDATE_TRIANGLES,
});
