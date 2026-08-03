const test = require("node:test");
const assert = require("node:assert/strict");

const sha256 = (character) => character.repeat(64);

function envelope(overrides = {}) {
  return {
    crs: "EPSG:32649",
    minEastingM: 520_000,
    minNorthingM: 1_353_000,
    minElevationM: 0,
    maxEastingM: 520_020,
    maxNorthingM: 1_353_020,
    maxElevationM: 12,
    ...overrides,
  };
}

function inputRights(overrides = {}) {
  return {
    inputId: "generic-cafe-brief-v1",
    sha256: sha256("a"),
    rightsBasis: "owned",
    licenseId: "project-original",
    rightsReviewed: true,
    generatorUseAllowed: true,
    ...overrides,
  };
}

function request(overrides = {}) {
  return {
    schemaVersion: 1,
    requestId: "generic-cafe-prop-request",
    envelope: envelope(),
    assetKind: "generic-street-prop",
    brief:
      "Create a generic unbranded café planter with locally appropriate flowers.",
    contentPolicy: {
      generic: true,
      branded: false,
      exactReplica: false,
    },
    inputRights: [inputRights()],
    ...overrides,
  };
}

function candidate(requestInput = request(), overrides = {}) {
  return {
    schemaVersion: 1,
    candidateId: "generic-cafe-prop-candidate",
    requestId: requestInput.requestId,
    generator: {
      kind: "ai",
      providerId: "reviewed-provider-id",
      modelId: "reviewed-model-id",
      version: "2026-08-02",
    },
    promptOrRecipeSha256: sha256("b"),
    inputRights: requestInput.inputRights.map((rights) => ({ ...rights })),
    outputLicense: {
      id: "project-original",
      rightsReviewed: true,
      commercialUse: true,
      modify: true,
      redistribute: true,
      offlineCache: true,
    },
    seed: "foundry-test-seed-0001",
    artifact: {
      mediaType: "model/gltf-binary",
      sha256: sha256("c"),
      bytes: 8_192,
      bounds: envelope({
        minEastingM: 520_004,
        minNorthingM: 1_353_004,
        maxEastingM: 520_008,
        maxNorthingM: 1_353_008,
        maxElevationM: 3,
      }),
    },
    validation: {
      geometry: "pass",
      performance: "pass",
      similarity: "review",
      privacy: "pass",
      fileSafety: "pass",
    },
    approval: {
      status: "pending",
      reviewerId: null,
      reviewedAt: null,
      approvedSha256: null,
      notes: "Awaiting rights, similarity, privacy, and quality review.",
    },
    ...overrides,
  };
}

function assertContractError(action, code) {
  assert.throws(action, (error) => {
    assert.equal(error.name, "EngineContractError");
    assert.equal(error.code, code);
    return true;
  });
}

test("Foundry requests are immutable generic UTM contracts", async () => {
  const { defineAssetGenerationRequest } =
    await import("../src/world/generation/assetCandidate.mjs");
  const input = request();
  const defined = defineAssetGenerationRequest(input);

  assert.deepEqual(defined, input);
  assert.notEqual(defined, input);
  assert.equal(Object.isFrozen(defined), true);
  assert.equal(Object.isFrozen(defined.envelope), true);
  assert.equal(Object.isFrozen(defined.inputRights[0]), true);
  input.brief = "mutated";
  input.envelope.maxEastingM = 999_999;
  assert.match(defined.brief, /café planter/);
  assert.equal(defined.envelope.maxEastingM, 520_020);
});

test("request shape, coordinate frame, kind, and brief fail closed", async () => {
  const { defineAssetGenerationRequest } =
    await import("../src/world/generation/assetCandidate.mjs");
  const invalidCases = [
    [null, "invalid_asset_generation_request"],
    [request({ schemaVersion: 2 }), "unsupported_asset_generation_schema"],
    [
      { ...request(), provider: "forbidden" },
      "invalid_asset_generation_request",
    ],
    [request({ requestId: "Invalid id" }), "invalid_identifier"],
    [request({ envelope: null }), "invalid_asset_envelope"],
    [
      request({ envelope: { ...envelope(), extra: true } }),
      "invalid_asset_envelope",
    ],
    [
      request({ envelope: envelope({ crs: "EPSG:4326" }) }),
      "invalid_asset_envelope",
    ],
    [
      request({ envelope: envelope({ minEastingM: "520000" }) }),
      "invalid_asset_envelope",
    ],
    [
      request({ envelope: envelope({ minEastingM: 520_020 }) }),
      "invalid_asset_envelope",
    ],
    [
      request({ envelope: envelope({ minNorthingM: 1_353_020 }) }),
      "invalid_asset_envelope",
    ],
    [
      request({ envelope: envelope({ minElevationM: 12 }) }),
      "invalid_asset_envelope",
    ],
    [request({ assetKind: "storefront" }), "non_generic_asset_request"],
    [request({ brief: "short" }), "invalid_asset_brief"],
    [request({ brief: ` ${request().brief}` }), "invalid_asset_brief"],
    [
      request({ brief: "Generic cafe\u0301 planter for a street." }),
      "invalid_asset_brief",
    ],
    [request({ brief: "x".repeat(1_001) }), "invalid_asset_brief"],
  ];
  for (const [input, code] of invalidCases) {
    assertContractError(() => defineAssetGenerationRequest(input), code);
  }
});

test("request content policy rejects branding and exact replicas", async () => {
  const { defineAssetGenerationRequest } =
    await import("../src/world/generation/assetCandidate.mjs");
  assertContractError(
    () => defineAssetGenerationRequest(request({ contentPolicy: null })),
    "invalid_content_policy",
  );
  assertContractError(
    () =>
      defineAssetGenerationRequest(
        request({ contentPolicy: { ...request().contentPolicy, extra: true } }),
      ),
    "invalid_content_policy",
  );
  for (const contentPolicy of [
    { generic: false, branded: false, exactReplica: false },
    { generic: true, branded: true, exactReplica: false },
    { generic: true, branded: false, exactReplica: true },
  ]) {
    assertContractError(
      () => defineAssetGenerationRequest(request({ contentPolicy })),
      "prohibited_asset_request",
    );
  }
  for (const brief of [
    "Create a branded café planter for this location.",
    "Make an exact replica of the photographed planter.",
    "Create a copy of a famous storefront planter.",
    "Include the logo and trademark on the planter.",
    "Match the photographed trade dress exactly in every detail.",
  ]) {
    assertContractError(
      () => defineAssetGenerationRequest(request({ brief })),
      "prohibited_asset_request",
    );
  }
});

test("input rights require traceable approved hashes and generator use", async () => {
  const { defineAssetGenerationRequest } =
    await import("../src/world/generation/assetCandidate.mjs");
  for (const inputRightsValue of [null, []]) {
    assertContractError(
      () =>
        defineAssetGenerationRequest(
          request({ inputRights: inputRightsValue }),
        ),
      "invalid_input_rights",
    );
  }
  for (const rights of [
    null,
    { ...inputRights(), extra: true },
    inputRights({ rightsBasis: "public" }),
    inputRights({ licenseId: "unknown" }),
  ]) {
    assertContractError(
      () => defineAssetGenerationRequest(request({ inputRights: [rights] })),
      "invalid_input_rights",
    );
  }
  for (const sha256Value of ["bad", "A".repeat(64), "0".repeat(64)]) {
    assertContractError(
      () =>
        defineAssetGenerationRequest(
          request({ inputRights: [inputRights({ sha256: sha256Value })] }),
        ),
      "invalid_input_digest",
    );
  }
  for (const rights of [
    inputRights({ inputId: "google-street-view" }),
    inputRights({ rightsReviewed: false }),
    inputRights({ generatorUseAllowed: false }),
  ]) {
    assertContractError(
      () => defineAssetGenerationRequest(request({ inputRights: [rights] })),
      "unreviewed_input_rights",
    );
  }
  assertContractError(
    () =>
      defineAssetGenerationRequest(
        request({ inputRights: [inputRights(), inputRights()] }),
      ),
    "duplicate_input_rights",
  );
});

test("candidates retain provider-neutral Foundry provenance immutably", async () => {
  const { defineAssetCandidate } =
    await import("../src/world/generation/assetCandidate.mjs");
  const requestInput = request();
  const input = candidate(requestInput);
  const defined = defineAssetCandidate(input, requestInput);
  assert.deepEqual(defined, input);
  assert.notEqual(defined, input);
  assert.equal(Object.isFrozen(defined), true);
  assert.equal(Object.isFrozen(defined.generator), true);
  assert.equal(Object.isFrozen(defined.artifact.bounds), true);
  input.generator.providerId = "mutated";
  assert.equal(defined.generator.providerId, "reviewed-provider-id");

  const proceduralInput = candidate(requestInput, {
    generator: {
      kind: "procedural",
      providerId: "internal-building-kit",
      modelId: null,
      version: "1.2.3",
    },
  });
  assert.equal(
    defineAssetCandidate(proceduralInput, requestInput).generator.modelId,
    null,
  );
});

test("candidate identity and generator metadata must be complete and pinned", async () => {
  const { defineAssetCandidate } =
    await import("../src/world/generation/assetCandidate.mjs");
  const requestInput = request();
  const invalidCases = [
    [null, "invalid_asset_candidate"],
    [
      candidate(requestInput, { schemaVersion: 2 }),
      "unsupported_asset_candidate_schema",
    ],
    [{ ...candidate(requestInput), extra: true }, "invalid_asset_candidate"],
    [
      candidate(requestInput, { candidateId: "Invalid id" }),
      "invalid_identifier",
    ],
    [
      candidate(requestInput, { requestId: "other-request" }),
      "candidate_request_mismatch",
    ],
  ];
  for (const [input, code] of invalidCases) {
    assertContractError(() => defineAssetCandidate(input, requestInput), code);
  }

  const generator = candidate(requestInput).generator;
  for (const value of [
    null,
    { ...generator, endpoint: "https://provider.invalid" },
    { ...generator, kind: "unknown" },
    { ...generator, providerId: "" },
    { ...generator, modelId: "unknown" },
    { ...generator, version: "latest" },
    { ...generator, version: "x".repeat(129) },
    { ...generator, kind: "procedural", modelId: "must-be-null" },
  ]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, { generator: value }),
          requestInput,
        ),
      "invalid_generator_metadata",
    );
  }
  for (const [field, value, code] of [
    ["promptOrRecipeSha256", "bad", "invalid_recipe_hash"],
    ["promptOrRecipeSha256", "0".repeat(64), "invalid_recipe_hash"],
    ["seed", "latest", "invalid_generation_seed"],
  ]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, { [field]: value }),
          requestInput,
        ),
      code,
    );
  }
});

test("candidate rights and output licence stay bound to the request", async () => {
  const { defineAssetCandidate } =
    await import("../src/world/generation/assetCandidate.mjs");
  const requestInput = request();
  assertContractError(
    () =>
      defineAssetCandidate(
        candidate(requestInput, {
          inputRights: [inputRights({ inputId: "different-input" })],
        }),
        requestInput,
      ),
    "candidate_input_rights_mismatch",
  );

  const outputLicense = candidate(requestInput).outputLicense;
  for (const value of [
    null,
    { ...outputLicense, providerTerm: true },
    { ...outputLicense, id: "unknown" },
    { ...outputLicense, rightsReviewed: false },
    { ...outputLicense, commercialUse: false },
    { ...outputLicense, modify: false },
    { ...outputLicense, redistribute: false },
    { ...outputLicense, offlineCache: false },
  ]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, { outputLicense: value }),
          requestInput,
        ),
      "invalid_output_license",
    );
  }
});

test("candidate artifacts require safe content-addressed bytes inside the envelope", async () => {
  const { defineAssetCandidate } =
    await import("../src/world/generation/assetCandidate.mjs");
  const requestInput = request();
  const artifact = candidate(requestInput).artifact;
  for (const value of [
    null,
    { ...artifact, url: "https://provider.invalid" },
  ]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, { artifact: value }),
          requestInput,
        ),
      "invalid_candidate_artifact",
    );
  }
  for (const mediaType of ["image/svg+xml", "text/html", "MODEL/GLTF-BINARY"]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, { artifact: { ...artifact, mediaType } }),
          requestInput,
        ),
      "unsupported_output_media_type",
    );
  }
  for (const sha256Value of ["bad", "0".repeat(64)]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, {
            artifact: { ...artifact, sha256: sha256Value },
          }),
          requestInput,
        ),
      "invalid_artifact_hash",
    );
  }
  for (const bytes of [0, 1.5, 64 * 1024 * 1024 + 1]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, { artifact: { ...artifact, bytes } }),
          requestInput,
        ),
      "invalid_candidate_artifact",
    );
  }
  for (const outside of [
    { minEastingM: 519_999 },
    { maxEastingM: 520_021 },
    { minNorthingM: 1_352_999 },
    { maxNorthingM: 1_353_021 },
    { minElevationM: -1 },
    { maxElevationM: 13 },
  ]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, {
            artifact: { ...artifact, bounds: envelope(outside) },
          }),
          requestInput,
        ),
      "candidate_outside_request_envelope",
    );
  }
  assert.deepEqual(
    defineAssetCandidate(
      candidate(requestInput, {
        artifact: { ...artifact, bounds: envelope() },
      }),
      requestInput,
    ).artifact.bounds,
    requestInput.envelope,
  );
});

test("validation gates and human approval bind the exact artifact hash", async () => {
  const { defineAssetCandidate } =
    await import("../src/world/generation/assetCandidate.mjs");
  const requestInput = request();
  const validation = candidate(requestInput).validation;
  assertContractError(
    () =>
      defineAssetCandidate(
        candidate(requestInput, {
          validation: { ...validation, extra: "pass" },
        }),
        requestInput,
      ),
    "invalid_candidate_validation",
  );
  assertContractError(
    () =>
      defineAssetCandidate(
        candidate(requestInput, {
          validation: { ...validation, privacy: "unknown" },
        }),
        requestInput,
      ),
    "invalid_candidate_validation",
  );

  const approval = candidate(requestInput).approval;
  for (const value of [
    null,
    { ...approval, extra: true },
    { ...approval, status: "published" },
    { ...approval, notes: " " },
    { ...approval, reviewerId: "curator-one" },
    { ...approval, reviewedAt: "2026-08-02T12:00:00Z" },
    { ...approval, approvedSha256: sha256("c") },
  ]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, { approval: value }),
          requestInput,
        ),
      "invalid_candidate_approval",
    );
  }

  const approved = {
    status: "approved",
    reviewerId: "curator-one",
    reviewedAt: "2026-08-02T12:00:00Z",
    approvedSha256: sha256("c"),
    notes: null,
  };
  for (const value of [
    { ...approved, reviewerId: null },
    { ...approved, reviewerId: " unknown " },
    { ...approved, reviewerId: "x".repeat(129) },
    { ...approved, reviewedAt: null },
    { ...approved, reviewedAt: "2026-08-02T12:00:00+01:00" },
  ]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, { approval: value }),
          requestInput,
        ),
      "missing_human_approval",
    );
  }
  assertContractError(
    () =>
      defineAssetCandidate(
        candidate(requestInput, {
          approval: { ...approved, approvedSha256: sha256("d") },
        }),
        requestInput,
      ),
    "invalid_approved_hash",
  );
  assertContractError(
    () =>
      defineAssetCandidate(
        candidate(requestInput, {
          validation: { ...validation, fileSafety: "fail" },
          approval: approved,
        }),
        requestInput,
      ),
    "failed_candidate_validation",
  );
  assert.equal(
    defineAssetCandidate(
      candidate(requestInput, { approval: approved }),
      requestInput,
    ).approval.status,
    "approved",
  );
});

test("automated or human rejection remains non-approved and traceable", async () => {
  const { defineAssetCandidate } =
    await import("../src/world/generation/assetCandidate.mjs");
  const requestInput = request();
  const automatic = {
    status: "rejected",
    reviewerId: null,
    reviewedAt: null,
    approvedSha256: null,
    notes: "Automated file-safety gate rejected the candidate.",
  };
  assert.equal(
    defineAssetCandidate(
      candidate(requestInput, { approval: automatic }),
      requestInput,
    ).approval.status,
    "rejected",
  );
  for (const approval of [
    { ...automatic, notes: null },
    { ...automatic, approvedSha256: sha256("c") },
    { ...automatic, reviewerId: "curator-one" },
    { ...automatic, reviewedAt: "2026-08-02T12:00:00Z" },
    {
      ...automatic,
      reviewerId: " unknown ",
      reviewedAt: "2026-08-02T12:00:00Z",
    },
  ]) {
    assertContractError(
      () =>
        defineAssetCandidate(
          candidate(requestInput, { approval }),
          requestInput,
        ),
      "invalid_candidate_approval",
    );
  }
  const human = {
    ...automatic,
    reviewerId: "curator-one",
    reviewedAt: "2026-08-02T12:00:00.123Z",
  };
  assert.equal(
    defineAssetCandidate(
      candidate(requestInput, { approval: human }),
      requestInput,
    ).approval.reviewerId,
    "curator-one",
  );
});
