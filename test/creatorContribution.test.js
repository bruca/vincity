const test = require("node:test");
const assert = require("node:assert/strict");

const CONTRIBUTION_ID = "01J".padEnd(26, "0");
const CANDIDATE_ID = "01J".padEnd(25, "0") + "1";
const RECORDED_AT = "2026-08-02T12:00:00.000Z";
const SHA = "a".repeat(64);

function rightsFor(assetKind, overrides = {}) {
  const values = {
    building: {
      sourceKind: "building-exterior",
      rightsBasis: "uploader-owned",
      depictedPerson: "none",
      adultSubjectConsent: false,
      capturedFromPublicPlace: true,
    },
    avatar: {
      sourceKind: "selfie",
      rightsBasis: "uploader-owned",
      depictedPerson: "self",
      adultSubjectConsent: true,
      capturedFromPublicPlace: false,
    },
    pet: {
      sourceKind: "animal-photo",
      rightsBasis: "uploader-owned",
      depictedPerson: "none",
      adultSubjectConsent: false,
      capturedFromPublicPlace: false,
    },
    animal: {
      sourceKind: "animal-photo",
      rightsBasis: "uploader-owned",
      depictedPerson: "none",
      adultSubjectConsent: false,
      capturedFromPublicPlace: true,
    },
    tree: {
      sourceKind: "tree-photo",
      rightsBasis: "uploader-owned",
      depictedPerson: "none",
      adultSubjectConsent: false,
      capturedFromPublicPlace: true,
    },
  }[assetKind];
  return {
    ...values,
    noMinorsDepicted: true,
    noOtherRecognizablePeople: true,
    uploaderOwnsOrControlsPhoto: true,
    generatorUseAllowed: true,
    projectUseAllowed: true,
    noPropertyOwnershipClaim: true,
    ...overrides,
  };
}

function createRequest(assetKind = "building", overrides = {}) {
  const target =
    assetKind === "building"
      ? {
          worldReleaseId: "nha-trang-core-v1",
          featureId: "osm-way-123-building",
        }
      : { worldReleaseId: null, featureId: null };
  return {
    schemaVersion: 1,
    assetKind,
    target,
    customization: {
      style: "modern",
      palette: {
        primary: "#aabbcc",
        secondary: "#334455",
        accent: "#FFAA00",
      },
    },
    attribution: { publicCredit: true, displayName: "Nguyễn An" },
    contentPolicy: {
      genericInterpretation: true,
      exactReplica: false,
      brandedMarks: false,
    },
    rights: rightsFor(assetKind),
    ...overrides,
  };
}

function sourceImage() {
  return { mediaType: "image/jpeg", bytes: 6, sha256: SHA };
}

function candidate(overrides = {}) {
  return {
    schemaVersion: 1,
    candidateId: CANDIDATE_ID,
    candidateType: "mock-generation-plan",
    generator: {
      kind: "procedural",
      providerId: "vincity-local-mock",
      modelId: null,
      version: "1.0.0",
    },
    sourceImageSha256: SHA,
    promptOrRecipeSha256: "b".repeat(64),
    plan: {
      mediaType: "application/vnd.vincity.creator-plan+json",
      sha256: "c".repeat(64),
      bytes: 512,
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
    publication: { status: "not-published", worldReleaseId: null },
    ...overrides,
  };
}

test("creator contribution schemas are exact and rights-aware", async () => {
  const {
    CREATOR_CONTRIBUTION_CREATE_SCHEMA,
    CREATOR_CONTRIBUTION_RECORD_SCHEMA,
    CREATOR_CONTRIBUTION_SUBMIT_SCHEMA,
    validateCreatorContributionCreate,
    validateCreatorContributionSubmit,
  } = await import("../src/game/creatorContribution.mjs");

  assert.equal(CREATOR_CONTRIBUTION_CREATE_SCHEMA.additionalProperties, false);
  assert.equal(CREATOR_CONTRIBUTION_RECORD_SCHEMA.additionalProperties, false);
  assert.deepEqual(CREATOR_CONTRIBUTION_RECORD_SCHEMA.properties.status.enum, [
    "awaiting-upload",
    "queued",
    "generating",
    "needs-review",
    "failed",
  ]);
  assert.equal(CREATOR_CONTRIBUTION_SUBMIT_SCHEMA.additionalProperties, false);
  assert.equal(Object.isFrozen(CREATOR_CONTRIBUTION_CREATE_SCHEMA), true);

  for (const assetKind of ["building", "avatar", "pet", "animal", "tree"]) {
    const input = createRequest(assetKind);
    const result = validateCreatorContributionCreate(input);
    assert.equal(result.ok, true, assetKind);
    assert.deepEqual(result.value.customization.palette, {
      primary: "#AABBCC",
      secondary: "#334455",
      accent: "#FFAA00",
    });
    assert.equal(Object.isFrozen(result.value.rights), true);
    assert.equal(input.customization.palette.primary, "#aabbcc");
  }

  const authorizedPortrait = createRequest("avatar", {
    rights: rightsFor("avatar", {
      sourceKind: "authorized-adult-portrait",
      rightsBasis: "authorized",
      depictedPerson: "consenting-adult",
    }),
  });
  assert.equal(validateCreatorContributionCreate(authorizedPortrait).ok, true);
  assert.equal(
    validateCreatorContributionCreate(
      createRequest("tree", {
        attribution: { publicCredit: false, displayName: null },
      }),
    ).ok,
    true,
  );
  assert.equal(
    validateCreatorContributionSubmit({ schemaVersion: 1 }).ok,
    true,
  );
  assert.equal(
    validateCreatorContributionSubmit({ schemaVersion: 1, extra: true }).ok,
    false,
  );
});

test("metadata rejects shape, text, policy, target, palette, and consent violations", async () => {
  const { validateCreatorContributionCreate } =
    await import("../src/game/creatorContribution.mjs");
  const cyclic = createRequest();
  cyclic.self = cyclic;
  const invalid = [
    null,
    cyclic,
    { ...createRequest(), schemaVersion: 2 },
    { ...createRequest(), extra: true },
    createRequest("building", {
      target: { worldReleaseId: null, featureId: null },
    }),
    createRequest("tree", {
      target: { worldReleaseId: "nha-trang-core-v1", featureId: null },
    }),
    createRequest("tree", {
      target: { worldReleaseId: "../bad", featureId: "tree" },
    }),
    createRequest("building", {
      customization: {
        ...createRequest().customization,
        style: "photoreal-copy",
      },
    }),
    createRequest("building", {
      customization: {
        style: "modern",
        palette: { primary: "red", secondary: "#334455", accent: "#FFAA00" },
      },
    }),
    createRequest("building", {
      attribution: { publicCredit: true, displayName: " James " },
    }),
    createRequest("building", {
      attribution: { publicCredit: false, displayName: "James" },
    }),
    createRequest("building", {
      attribution: { publicCredit: true, displayName: "Cafe\u202eJames" },
    }),
    createRequest("building", {
      contentPolicy: {
        genericInterpretation: true,
        exactReplica: true,
        brandedMarks: false,
      },
    }),
    createRequest("building", {
      rights: rightsFor("building", { capturedFromPublicPlace: false }),
    }),
    createRequest("building", {
      rights: rightsFor("building", { noMinorsDepicted: false }),
    }),
    createRequest("avatar", {
      rights: rightsFor("avatar", { adultSubjectConsent: false }),
    }),
    createRequest("avatar", {
      rights: rightsFor("avatar", {
        sourceKind: "authorized-adult-portrait",
        rightsBasis: "uploader-owned",
        depictedPerson: "consenting-adult",
      }),
    }),
    createRequest("pet", {
      rights: rightsFor("pet", { sourceKind: "selfie" }),
    }),
    createRequest("tree", {
      rights: rightsFor("tree", { adultSubjectConsent: true }),
    }),
  ];
  for (const input of invalid) {
    const result = validateCreatorContributionCreate(input);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "invalid_creator_contribution");
  }
});

test("contribution state transitions deterministically to review without publication", async () => {
  const {
    applyCreatorContributionDecision,
    createCreatorContributionState,
    decideCreatorContribution,
  } = await import("../src/game/creatorContribution.mjs");
  const created = createCreatorContributionState({
    contributionId: CONTRIBUTION_ID,
    request: createRequest(),
    recordedAt: RECORDED_AT,
  });
  assert.equal(created.ok, true);
  let state = created.state;
  assert.equal(state.status, "awaiting-upload");
  assert.equal(Object.isFrozen(state), true);

  const missing = decideCreatorContribution(state, {
    type: "submit",
    recordedAt: RECORDED_AT,
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "source_image_required");

  const attach = decideCreatorContribution(state, {
    type: "source-image-attached",
    sourceImage: sourceImage(),
    recordedAt: "2026-08-02T12:00:01.000Z",
  });
  assert.equal(attach.ok, true);
  state = applyCreatorContributionDecision(state, attach);
  assert.deepEqual(state.sourceImage, sourceImage());

  const queued = decideCreatorContribution(state, {
    type: "submit",
    recordedAt: "2026-08-02T12:00:02.000Z",
  });
  state = applyCreatorContributionDecision(state, queued);
  assert.equal(state.status, "queued");
  assert.deepEqual(
    decideCreatorContribution(state, {
      type: "submit",
      recordedAt: "2026-08-02T12:00:02.000Z",
    }).events,
    [],
  );

  const started = decideCreatorContribution(state, {
    type: "start-generation",
    recordedAt: "2026-08-02T12:00:03.000Z",
  });
  state = applyCreatorContributionDecision(state, started);
  assert.equal(state.status, "generating");

  const completed = decideCreatorContribution(state, {
    type: "complete-generation",
    candidate: candidate(),
    recordedAt: "2026-08-02T12:00:04.000Z",
  });
  assert.equal(completed.ok, true);
  state = applyCreatorContributionDecision(state, completed);
  assert.equal(state.status, "needs-review");
  assert.equal(state.candidate.validation.canonicalGeography, "pass");
  assert.equal(state.candidate.validation.privacy, "review");
  assert.equal(state.candidate.publication.status, "not-published");
  assert.equal(Object.isFrozen(state.candidate), true);
});

test("contribution decisions fail closed for invalid transitions and candidates", async () => {
  const {
    applyCreatorContributionDecision,
    createCreatorContributionState,
    decideCreatorContribution,
    evolveCreatorContribution,
  } = await import("../src/game/creatorContribution.mjs");
  assert.equal(
    createCreatorContributionState({
      contributionId: "not-a-ulid",
      request: createRequest(),
      recordedAt: RECORDED_AT,
    }).ok,
    false,
  );
  let state = createCreatorContributionState({
    contributionId: CONTRIBUTION_ID,
    request: createRequest(),
    recordedAt: RECORDED_AT,
  }).state;
  for (const command of [
    null,
    { type: "fly", recordedAt: RECORDED_AT },
    { type: "start-generation", recordedAt: RECORDED_AT },
    {
      type: "source-image-attached",
      sourceImage: { ...sourceImage(), bytes: 0 },
      recordedAt: RECORDED_AT,
    },
  ]) {
    assert.equal(decideCreatorContribution(state, command).ok, false);
  }

  state = applyCreatorContributionDecision(
    state,
    decideCreatorContribution(state, {
      type: "source-image-attached",
      sourceImage: sourceImage(),
      recordedAt: RECORDED_AT,
    }),
  );
  state = applyCreatorContributionDecision(
    state,
    decideCreatorContribution(state, {
      type: "submit",
      recordedAt: RECORDED_AT,
    }),
  );
  state = applyCreatorContributionDecision(
    state,
    decideCreatorContribution(state, {
      type: "start-generation",
      recordedAt: RECORDED_AT,
    }),
  );
  for (const invalidCandidate of [
    null,
    { ...candidate(), extra: true },
    candidate({ sourceImageSha256: "d".repeat(64) }),
    candidate({ publication: { status: "published", worldReleaseId: "v1" } }),
    candidate({
      validation: { ...candidate().validation, privacy: "pass" },
    }),
  ]) {
    assert.equal(
      decideCreatorContribution(state, {
        type: "complete-generation",
        candidate: invalidCandidate,
        recordedAt: RECORDED_AT,
      }).ok,
      false,
    );
  }
  const failed = decideCreatorContribution(state, {
    type: "fail-generation",
    code: "generation_adapter_failed",
    recordedAt: RECORDED_AT,
  });
  const failedState = applyCreatorContributionDecision(state, failed);
  assert.equal(failedState.status, "failed");
  assert.deepEqual(failedState.failure, { code: "generation_adapter_failed" });
  assert.equal(
    decideCreatorContribution(failedState, {
      type: "submit",
      recordedAt: RECORDED_AT,
    }).ok,
    false,
  );
  assert.throws(
    () => evolveCreatorContribution(state, { type: "unknown" }),
    /Unknown creator contribution event/,
  );
});
