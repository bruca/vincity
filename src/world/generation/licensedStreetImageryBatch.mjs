// @ts-check

import { createHash } from "node:crypto";
import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";
import {
  discoverKartaViewImagery,
  downloadKartaViewJpeg,
} from "../acquisition/kartaViewImagery.mjs";
import { matchStreetImageryToBuildings } from "../acquisition/streetImageryMatching.mjs";
import { analyzeLicensedStreetImage } from "./streetImageAnalysis.mjs";
import {
  createKartaViewBuildingObservation,
  runLicensedBuildingCandidate,
} from "./licensedBuildingCandidateWorker.mjs";

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function semanticScene(worldPack) {
  const descriptor = worldPack?.manifest?.artifacts?.find(
    ({ id }) => id === "semantic-scene",
  );
  const asset = worldPack?.assets?.find(({ path }) => path === descriptor?.url);
  if (!descriptor || !asset || !Buffer.isBuffer(asset.bytes)) {
    fail(
      "missing_street_imagery_world",
      "The imagery worker requires semantic-scene bytes.",
    );
  }
  const expectedSha256 = descriptor.digest?.replace(/^sha256:/, "");
  if (
    asset.bytes.length !== descriptor.bytes ||
    createHash("sha256").update(asset.bytes).digest("hex") !== expectedSha256
  ) {
    fail(
      "street_imagery_world_integrity_failed",
      "The semantic scene failed integrity validation.",
    );
  }
  let scene;
  try {
    scene = JSON.parse(asset.bytes.toString("utf8"));
  } catch {
    fail(
      "invalid_street_imagery_world",
      "The semantic scene is not valid JSON.",
    );
  }
  return scene;
}

function publicFailure(error, assignment) {
  return deepFreeze({
    featureId: assignment.featureId,
    observationId: `kartaview-observation-${assignment.observation.itemId}`,
    code:
      typeof error?.code === "string" && /^[a-z0-9_]{3,80}$/.test(error.code)
        ? error.code
        : "street_imagery_candidate_failed",
  });
}

/**
 * Discover, match, reduce, and quarantine licensed building candidates. This
 * finite batch never mutates a world release and returns no image bytes/URLs.
 */
export async function runKartaViewBuildingBatch({
  worldPack,
  fetchImpl,
  quarantine,
  observedAt,
  seedPrefix = "nha-trang-kartaview-v1",
  maximumDiscoveryItems = 25,
  maximumCandidates = 8,
}) {
  if (
    !worldPack?.manifest ||
    !Array.isArray(worldPack.manifest.bounds?.values) ||
    !quarantine ||
    typeof quarantine.putCandidate !== "function" ||
    typeof seedPrefix !== "string" ||
    !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(seedPrefix) ||
    !Number.isSafeInteger(maximumCandidates) ||
    maximumCandidates < 1 ||
    maximumCandidates > 16
  ) {
    fail(
      "invalid_street_imagery_batch",
      "The street-imagery batch configuration is invalid.",
    );
  }
  const discovery = await discoverKartaViewImagery({
    fetchImpl,
    bounds: worldPack.manifest.bounds.values,
    observedAt,
    maximumItems: maximumDiscoveryItems,
  });
  const match = matchStreetImageryToBuildings({
    semanticScene: semanticScene(worldPack),
    observations: discovery.observations,
  });
  const assignments = match.assignments.slice(0, maximumCandidates);
  const candidates = [];
  const failures = [];
  for (const assignment of assignments) {
    try {
      const image = await downloadKartaViewJpeg({
        fetchImpl,
        observation: assignment.observation,
      });
      const descriptor = analyzeLicensedStreetImage({
        bytes: image.bytes,
        sha256: image.sha256,
      });
      const observation = createKartaViewBuildingObservation({
        worldPack,
        assignment,
        image,
        descriptor,
        reviewedAt: observedAt,
      });
      const candidate = await runLicensedBuildingCandidate({
        worldPack,
        observation,
        seed: `${seedPrefix}-${assignment.observation.itemId}`,
        quarantine,
      });
      candidates.push(candidate);
    } catch (error) {
      failures.push(publicFailure(error, assignment));
    }
  }
  const status =
    assignments.length === 0
      ? "no-licensed-imagery-match"
      : failures.length === 0
        ? "candidates-quarantined"
        : candidates.length > 0
          ? "partial-failure"
          : "failed";
  return deepFreeze({
    schemaVersion: 1,
    status,
    worldReleaseId: worldPack.manifest.releaseId,
    packId: worldPack.manifest.packId,
    providerId: discovery.providerId,
    observedAt,
    coverage: {
      queriedItems: discovery.queriedItems,
      admittedItems: discovery.admittedItems,
      matchedBuildings: match.assignments.length,
      attemptedCandidates: assignments.length,
      quarantinedCandidates: candidates.length,
      failedCandidates: failures.length,
    },
    candidates,
    failures,
    approval: "not-granted",
    publication: "not-published",
  });
}
