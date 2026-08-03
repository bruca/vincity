const test = require("node:test");
const assert = require("node:assert/strict");

const {
  baseWorldPack,
  clone,
  kartaViewApiItem,
  sha256,
  syntheticStreetJpeg,
} = require("./helpers/licensedStreetImageryFixtures");

const FEATURE_ID = "osm-way-776833646-building";
const REVIEWED_AT = "2026-08-02T12:00:00Z";

function assertContractError(action, code) {
  assert.throws(action, (error) => {
    assert.equal(error.name, "EngineContractError");
    assert.equal(error.code, code);
    return true;
  });
}

async function assertAsyncContractError(action, code) {
  await assert.rejects(action, (error) => {
    assert.equal(error.name, "EngineContractError");
    assert.equal(error.code, code);
    return true;
  });
}

function glbJson(bytesInput) {
  const bytes = Buffer.from(bytesInput);
  assert.equal(bytes.readUInt32LE(0), 0x46546c67);
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a);
  const jsonLength = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"));
}

async function fixture() {
  const worldPack = await baseWorldPack();
  const imageBytes = syntheticStreetJpeg();
  const image = {
    bytes: imageBytes,
    mediaType: "image/jpeg",
    sha256: sha256(imageBytes),
  };
  const { analyzeLicensedStreetImage } =
    await import("../src/world/generation/streetImageAnalysis.mjs");
  const descriptor = analyzeLicensedStreetImage({
    bytes: image.bytes,
    sha256: image.sha256,
  });
  const assignment = {
    featureId: FEATURE_ID,
    observation: {
      providerId: "kartaview",
      itemId: "42001",
      sourceRegistryId: "kartaview-street-imagery",
      capturedAt: "2026-08-01T12:00:00Z",
      observedAt: REVIEWED_AT,
      providerBlurred: true,
    },
  };
  const { createKartaViewBuildingObservation } =
    await import("../src/world/generation/licensedBuildingCandidateWorker.mjs");
  const observation = createKartaViewBuildingObservation({
    worldPack,
    assignment,
    image,
    descriptor,
    reviewedAt: REVIEWED_AT,
  });
  return {
    assignment,
    descriptor,
    image,
    imageBytes,
    observation,
    worldPack,
  };
}

test("licensed building observations are exact, source-bound quarantine records", async () => {
  const {
    defineLicensedBuildingObservation,
    licensedBuildingObservationSha256,
  } = await import("../src/world/generation/licensedBuildingObservation.mjs");
  const { observation } = await fixture();
  const defined = defineLicensedBuildingObservation(clone(observation));

  assert.deepEqual(defined, observation);
  assert.notEqual(defined, observation);
  assert.equal(Object.isFrozen(defined), true);
  assert.equal(Object.isFrozen(defined.source), true);
  assert.equal(defined.source.sourceRegistryId, "kartaview-street-imagery");
  assert.equal(defined.source.providerId, "kartaview");
  assert.equal(defined.source.capturedAt, "2026-08-01T12:00:00Z");
  assert.equal(defined.source.observedAt, REVIEWED_AT);
  assert.equal(defined.source.licenseId, "CC-BY-SA-4.0");
  assert.equal(
    defined.source.licenseUrl,
    "https://creativecommons.org/licenses/by-sa/4.0/",
  );
  assert.equal(defined.source.termsUrl, "https://kartaview.org/terms");
  assert.equal(defined.source.attribution, "© Grab and KartaView Contributors");
  assert.equal(defined.image.mediaType, "image/jpeg");
  assert.equal(defined.image.sha256, defined.descriptor.sourceImageSha256);
  assert.deepEqual(defined.permissions, {
    commercialUse: true,
    modify: true,
    redistribute: true,
    offlineCache: true,
    generatorUse: true,
  });
  assert.deepEqual(defined.privacy, {
    providerBlurred: true,
    faces: "review",
    licensePlates: "review",
    sensitiveDetails: "review",
  });
  assert.deepEqual(defined.review, {
    status: "admitted-for-quarantine",
    reviewerId: "vincity-kartaview-source-policy-v1",
    reviewedAt: REVIEWED_AT,
  });
  assert.equal(
    licensedBuildingObservationSha256(defined),
    licensedBuildingObservationSha256(clone(defined)),
  );
});

test("licensed building observations reject policy, privacy, and integrity drift", async () => {
  const { defineLicensedBuildingObservation } =
    await import("../src/world/generation/licensedBuildingObservation.mjs");
  const { observation } = await fixture();
  const changed = (change) => {
    const value = clone(observation);
    change(value);
    return value;
  };

  const cases = [
    [
      changed((value) => {
        value.source.providerId = "other-provider";
      }),
      "unsupported_building_observation_source",
    ],
    [
      changed((value) => {
        value.source.sourceRegistryId = "kartaview-item-42001";
      }),
      "unsupported_building_observation_source",
    ],
    [
      changed((value) => {
        value.source.termsUrl = "https://maps.google.com/terms";
      }),
      "restricted_building_observation_source",
    ],
    [
      changed((value) => {
        value.source.attribution = "KartaView";
      }),
      "unsupported_building_observation_source",
    ],
    [
      changed((value) => {
        value.source.licenseId = "etalab-2.0";
      }),
      "unapproved_building_observation_license",
    ],
    [
      changed((value) => {
        value.source.capturedAt = "2026-08-03T12:00:00Z";
      }),
      "invalid_building_observation",
    ],
    [
      changed((value) => {
        value.source.observedAt = "2026-08-03T12:00:00Z";
      }),
      "unapproved_building_observation",
    ],
    [
      changed((value) => {
        value.permissions.generatorUse = false;
      }),
      "unapproved_building_observation_permissions",
    ],
    [
      changed((value) => {
        value.privacy.faces = "pass";
      }),
      "invalid_building_observation_privacy",
    ],
    [
      changed((value) => {
        value.descriptor.descriptorSha256 = "b".repeat(64);
      }),
      "building_observation_descriptor_mismatch",
    ],
    [
      changed((value) => {
        value.unexpected = true;
      }),
      "invalid_building_observation",
    ],
  ];

  for (const [input, code] of cases) {
    assertContractError(() => defineLicensedBuildingObservation(input), code);
  }
});

test("licensed building worker deterministically quarantines a canonical GLB candidate", async () => {
  const {
    LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST,
    LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST_SHA256,
    prepareLicensedBuildingCandidateJob,
    runLicensedBuildingCandidate,
  } =
    await import("../src/world/generation/licensedBuildingCandidateWorker.mjs");
  const { imageBytes, observation, worldPack } = await fixture();
  const prepared = prepareLicensedBuildingCandidateJob({
    worldPack,
    observation,
    seed: "licensed-building-seed",
  });

  assert.equal(LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST.enabled, true);
  assert.equal(
    LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST.generator.kind,
    "procedural",
  );
  assert.equal(
    LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST.generator.modelId,
    null,
  );
  assert.equal(
    LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST.output.license.id,
    "CC-BY-SA-4.0",
  );
  assert.equal(
    prepared.job.provider.manifestSha256,
    LICENSED_BUILDING_VISUAL_PROVIDER_MANIFEST_SHA256,
  );
  assert.deepEqual(prepared.job.request.envelope, prepared.constraint.envelope);
  assert.deepEqual(
    prepared.job.request.inputRights.map(({ licenseId }) => licenseId),
    ["ODbL-1.0", "CC-BY-SA-4.0", "CC-BY-SA-4.0", "CC-BY-SA-4.0", "MIT"],
  );

  const records = [];
  const quarantine = {
    putCandidate(record) {
      records.push(record);
      return {
        schemaVersion: 1,
        quarantineId: "quarantine-licensed-building",
        sha256: record.artifact.sha256,
        bytes: record.artifact.bytes.byteLength,
      };
    },
  };
  const first = await runLicensedBuildingCandidate({
    worldPack,
    observation,
    seed: "licensed-building-seed",
    quarantine,
  });
  const second = await runLicensedBuildingCandidate({
    worldPack,
    observation,
    seed: "licensed-building-seed",
    quarantine,
  });

  assert.deepEqual(first, second);
  assert.equal(first.status, "quarantined");
  assert.equal(first.binding.worldReleaseId, worldPack.manifest.releaseId);
  assert.equal(first.binding.packId, worldPack.manifest.packId);
  assert.equal(first.binding.featureId, FEATURE_ID);
  assert.equal(first.binding.observationId, observation.observationId);
  assert.equal(first.binding.observationSha256, prepared.observationSha256);
  assert.equal(first.binding.sourceRegistryId, "kartaview-street-imagery");
  assert.equal(first.binding.sourceItemId, observation.source.itemId);
  assert.equal(first.binding.capturedAt, observation.source.capturedAt);
  assert.equal(first.binding.observedAt, observation.source.observedAt);
  assert.equal(first.binding.sourceImageSha256, observation.image.sha256);
  assert.equal(
    first.binding.descriptorSha256,
    observation.descriptor.descriptorSha256,
  );
  assert.equal(first.binding.licenseId, "CC-BY-SA-4.0");
  assert.equal(
    first.candidate.artifact.artifactKind,
    "licensed-building-visual-glb",
  );
  assert.equal(first.candidate.artifact.mediaType, "model/gltf-binary");
  assert.equal(first.candidate.approval.status, "pending");
  assert.equal(first.candidate.publication.status, "not-published");
  assert.equal(first.candidate.validation.privacy, "review");
  assert.equal(first.candidate.provenance.generator.kind, "procedural");
  assert.equal(first.candidate.provenance.generator.modelId, null);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(Object.isFrozen(first.binding), true);
  assert.equal(records.length, 2);
  assert.equal(records[0].artifact.sha256, records[1].artifact.sha256);
  assert.deepEqual(records[0].artifact.bytes, records[1].artifact.bytes);

  const bytes = Buffer.from(records[0].artifact.bytes);
  const document = glbJson(bytes);
  assert.deepEqual(document.extras.featureBinding, {
    featureId: FEATURE_ID,
    presentation: "overlay-canonical-mock",
    canonicalGeographyMutation: false,
  });
  assert.equal(
    document.extras.visualInfluence.kind,
    "licensed-street-imagery-descriptor",
  );
  assert.equal(
    document.extras.visualInfluence.descriptorSha256,
    observation.descriptor.descriptorSha256,
  );
  assert.equal(
    document.extras.visualInfluence.observationSha256,
    prepared.observationSha256,
  );
  assert.equal(
    document.extras.visualInfluence.sourceItemId,
    observation.source.itemId,
  );
  assert.equal(
    document.extras.visualInfluence.capturedAt,
    observation.source.capturedAt,
  );
  assert.equal(
    document.extras.visualInfluence.observedAt,
    observation.source.observedAt,
  );
  assert.equal(
    document.extras.visualInfluence.sourceImageSha256,
    observation.image.sha256,
  );
  assert.equal(
    document.extras.visualInfluence.sourceRegistryId,
    "kartaview-street-imagery",
  );
  assert.equal(document.extras.visualInfluence.providerId, "kartaview");
  assert.equal(document.extras.visualInfluence.licenseId, "CC-BY-SA-4.0");
  assert.equal(document.extras.visualInfluence.sourcePixelsEmbedded, false);
  assert.equal(
    document.extras.visualInfluence.exactFacadeReconstruction,
    false,
  );
  assert.equal(
    Buffer.from(JSON.stringify(document)).includes(imageBytes),
    false,
  );
  assert.equal(JSON.stringify(document).includes("https://"), false);
});

test("licensed building jobs reject target drift and provider request drift", async () => {
  const {
    createKartaViewBuildingObservation,
    prepareLicensedBuildingCandidateJob,
  } =
    await import("../src/world/generation/licensedBuildingCandidateWorker.mjs");
  const { assignment, descriptor, image, observation, worldPack } =
    await fixture();

  const targetDrift = clone(observation);
  targetDrift.canonicalConstraintSha256 = "b".repeat(64);
  assertContractError(
    () =>
      prepareLicensedBuildingCandidateJob({
        worldPack,
        observation: targetDrift,
        seed: "licensed-building-seed",
      }),
    "building_observation_target_mismatch",
  );
  assertContractError(
    () =>
      prepareLicensedBuildingCandidateJob({
        worldPack,
        observation,
        seed: "short",
      }),
    "invalid_licensed_building_seed",
  );
  assertContractError(
    () =>
      createKartaViewBuildingObservation({
        worldPack,
        assignment: { ...assignment, featureId: undefined },
        image,
        descriptor,
        reviewedAt: REVIEWED_AT,
      }),
    "invalid_kartaview_building_observation",
  );

  const prepared = prepareLicensedBuildingCandidateJob({
    worldPack,
    observation,
    seed: "licensed-building-seed",
  });
  await assertAsyncContractError(
    () =>
      prepared.provider.generate({
        request: {
          ...prepared.job.request,
          brief: "A changed, unreviewed request.",
        },
        seed: prepared.job.seed,
      }),
    "licensed_building_provider_binding_failed",
  );
});

test("licensed imagery batch reports an explicit no-match source gap", async () => {
  const { runKartaViewBuildingBatch } =
    await import("../src/world/generation/licensedStreetImageryBatch.mjs");
  const worldPack = await baseWorldPack();
  let fetchCount = 0;
  const result = await runKartaViewBuildingBatch({
    worldPack,
    observedAt: REVIEWED_AT,
    fetchImpl: async () => {
      fetchCount += 1;
      return new Response(
        JSON.stringify({ status: { apiCode: 601 }, result: null }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
    quarantine: {
      putCandidate() {
        throw new Error("No-match batches must not write quarantine records.");
      },
    },
  });

  assert.equal(fetchCount, 1);
  assert.equal(result.status, "no-licensed-imagery-match");
  assert.equal(result.worldReleaseId, worldPack.manifest.releaseId);
  assert.equal(result.packId, worldPack.manifest.packId);
  assert.equal(result.providerId, "kartaview");
  assert.deepEqual(result.coverage, {
    queriedItems: 0,
    admittedItems: 0,
    matchedBuildings: 0,
    attemptedCandidates: 0,
    quarantinedCandidates: 0,
    failedCandidates: 0,
  });
  assert.deepEqual(result.candidates, []);
  assert.deepEqual(result.failures, []);
  assert.equal(result.approval, "not-granted");
  assert.equal(result.publication, "not-published");
  assert.equal(Object.isFrozen(result), true);
});

test("licensed imagery batch discovers, reduces, and quarantines one bounded candidate", async () => {
  const { runKartaViewBuildingBatch } =
    await import("../src/world/generation/licensedStreetImageryBatch.mjs");
  const worldPack = await baseWorldPack();
  const jpeg = syntheticStreetJpeg();
  const records = [];
  const requests = [];
  const result = await runKartaViewBuildingBatch({
    worldPack,
    observedAt: REVIEWED_AT,
    seedPrefix: "licensed-batch-test",
    maximumDiscoveryItems: 1,
    maximumCandidates: 1,
    fetchImpl: async (url) => {
      requests.push(url);
      if (new URL(url).hostname === "api.openstreetcam.org") {
        return new Response(
          JSON.stringify({
            status: { apiCode: 600 },
            result: {
              data: [
                kartaViewApiItem({
                  longitude: 109.19573,
                  latitude: 12.23909,
                  fieldOfView: 360,
                }),
              ],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(jpeg, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    },
    quarantine: {
      putCandidate(record) {
        records.push(record);
        return {
          schemaVersion: 1,
          quarantineId: "quarantine-batch-building",
          sha256: record.artifact.sha256,
          bytes: record.artifact.bytes.byteLength,
        };
      },
    },
  });

  assert.equal(requests.length, 2);
  assert.equal(records.length, 1);
  assert.equal(result.status, "candidates-quarantined");
  assert.deepEqual(result.coverage, {
    queriedItems: 1,
    admittedItems: 1,
    matchedBuildings: 1,
    attemptedCandidates: 1,
    quarantinedCandidates: 1,
    failedCandidates: 0,
  });
  assert.equal(result.candidates.length, 1);
  assert.deepEqual(result.failures, []);
  assert.equal(result.candidates[0].status, "quarantined");
  assert.equal(
    result.candidates[0].binding.sourceRegistryId,
    "kartaview-street-imagery",
  );
  assert.equal(result.approval, "not-granted");
  assert.equal(result.publication, "not-published");
  assert.equal("bytes" in result.candidates[0], false);
  assert.equal(JSON.stringify(result).includes("cdn.kartaview.org"), false);
});
