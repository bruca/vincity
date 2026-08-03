const test = require("node:test");
const assert = require("node:assert/strict");

const CONTRIBUTION_ID = "01J".padEnd(26, "0");

function input(assetKind = "building", overrides = {}) {
  return {
    assetKind,
    target:
      assetKind === "building"
        ? {
            worldReleaseId: "nha-trang-core-v1",
            featureId: "osm-way-123-building",
          }
        : { worldReleaseId: null, featureId: null },
    style: "modern",
    palette: {
      primary: "#e8e1d3",
      secondary: "#277d75",
      accent: "#e3a44b",
    },
    publicCredit: true,
    displayName: "  Nguyễn An  ",
    rightsBasis: "uploader-owned",
    portraitSubject: assetKind === "avatar" ? "self" : null,
    attestations: {
      adultSubjectConsent: assetKind === "avatar",
      noMinorsDepicted: true,
      noOtherRecognizablePeople: true,
      capturedFromPublicPlace: assetKind === "building",
      uploaderOwnsOrControlsPhoto: true,
      generatorUseAllowed: true,
      projectUseAllowed: true,
      noPropertyOwnershipClaim: true,
    },
    ...overrides,
  };
}

function image(contents = "safe re-encoded image", type = "image/webp") {
  const blob = new Blob([contents], { type });
  return {
    blob,
    mediaType: type,
    bytes: blob.size,
    widthPx: 640,
    heightPx: 480,
  };
}

function assertCode(operation, code) {
  assert.throws(operation, (error) => {
    assert.equal(error?.code, code);
    return true;
  });
}

test("creator requests derive exact rights and immutable generic policy", async () => {
  const {
    CREATOR_PALETTES,
    createCreatorContributionRequest,
    validateCreatorContributionWire,
  } = await import("../src/client/creatorContributions.mjs");

  const building = createCreatorContributionRequest(input("building"));
  assert.deepEqual(building, {
    schemaVersion: 1,
    assetKind: "building",
    target: {
      worldReleaseId: "nha-trang-core-v1",
      featureId: "osm-way-123-building",
    },
    customization: {
      style: "modern",
      palette: {
        primary: "#E8E1D3",
        secondary: "#277D75",
        accent: "#E3A44B",
      },
    },
    attribution: { publicCredit: true, displayName: "Nguyễn An" },
    contentPolicy: {
      genericInterpretation: true,
      exactReplica: false,
      brandedMarks: false,
    },
    rights: {
      sourceKind: "building-exterior",
      rightsBasis: "uploader-owned",
      depictedPerson: "none",
      adultSubjectConsent: false,
      noMinorsDepicted: true,
      noOtherRecognizablePeople: true,
      capturedFromPublicPlace: true,
      uploaderOwnsOrControlsPhoto: true,
      generatorUseAllowed: true,
      projectUseAllowed: true,
      noPropertyOwnershipClaim: true,
    },
  });
  assert.equal(Object.isFrozen(building), true);
  assert.deepEqual(validateCreatorContributionWire(building), building);
  assert.equal(Object.isFrozen(CREATOR_PALETTES.coastal), true);
});

test("avatar, animal, pet, and tree requests use narrowly scoped rights", async () => {
  const { createCreatorContributionRequest } =
    await import("../src/client/creatorContributions.mjs");
  const self = createCreatorContributionRequest(input("avatar"));
  assert.equal(self.rights.sourceKind, "selfie");
  assert.equal(self.rights.depictedPerson, "self");
  assert.equal(self.rights.adultSubjectConsent, true);
  assert.equal(self.rights.capturedFromPublicPlace, false);

  const adult = createCreatorContributionRequest(
    input("avatar", {
      portraitSubject: "consenting-adult",
      rightsBasis: "uploader-owned",
    }),
  );
  assert.equal(adult.rights.sourceKind, "authorized-adult-portrait");
  assert.equal(adult.rights.depictedPerson, "consenting-adult");
  assert.equal(adult.rights.rightsBasis, "authorized");

  for (const kind of ["pet", "animal"]) {
    const contribution = createCreatorContributionRequest(input(kind));
    assert.equal(contribution.rights.sourceKind, "animal-photo");
    assert.equal(contribution.rights.depictedPerson, "none");
  }
  assert.equal(
    createCreatorContributionRequest(input("tree")).rights.sourceKind,
    "tree-photo",
  );

  const privateContribution = createCreatorContributionRequest(
    input("pet", { publicCredit: false, displayName: null }),
  );
  assert.deepEqual(privateContribution.attribution, {
    publicCredit: false,
    displayName: null,
  });
});

test("creator form validation rejects unsafe targets, palettes, and rights", async () => {
  const { createCreatorContributionRequest } =
    await import("../src/client/creatorContributions.mjs");
  const invalid = [
    [null, "invalid_creator_contribution"],
    [input("vehicle"), "invalid_creator_asset_kind"],
    [input("building", { style: "photocopy" }), "invalid_creator_style"],
    [
      input("building", { rightsBasis: "found-online" }),
      "invalid_creator_rights",
    ],
    [
      input("building", {
        target: { worldReleaseId: "nha-trang-core-v1", featureId: null },
      }),
      "invalid_creator_target",
    ],
    [
      input("building", {
        target: {
          worldReleaseId: "nha-trang core",
          featureId: "osm-way-123-building",
        },
      }),
      "invalid_creator_target",
    ],
    [
      input("building", {
        target: { worldReleaseId: null, featureId: null },
      }),
      "creator_target_required",
    ],
    [
      input("building", {
        palette: { primary: "red", secondary: "#FFFFFF", accent: "#000000" },
      }),
      "invalid_creator_palette",
    ],
    [
      input("building", {
        palette: { primary: "#FFFFFF", secondary: "#000000" },
      }),
      "invalid_creator_palette",
    ],
    [
      input("building", { publicCredit: false, displayName: "Unexpected" }),
      "invalid_creator_attribution",
    ],
    [input("building", { displayName: " " }), "invalid_creator_attribution"],
    [
      input("building", { displayName: "x".repeat(65) }),
      "invalid_creator_attribution",
    ],
    [
      input("avatar", { portraitSubject: "stranger" }),
      "invalid_portrait_subject",
    ],
  ];
  for (const [value, code] of invalid) {
    assertCode(() => createCreatorContributionRequest(value), code);
  }

  for (const key of [
    "uploaderOwnsOrControlsPhoto",
    "noMinorsDepicted",
    "noOtherRecognizablePeople",
    "generatorUseAllowed",
    "projectUseAllowed",
    "noPropertyOwnershipClaim",
    "capturedFromPublicPlace",
  ]) {
    const value = input("building");
    value.attestations = { ...value.attestations, [key]: false };
    assertCode(
      () => createCreatorContributionRequest(value),
      "creator_consent_required",
    );
  }
  const avatar = input("avatar");
  avatar.attestations = {
    ...avatar.attestations,
    adultSubjectConsent: false,
  };
  assertCode(
    () => createCreatorContributionRequest(avatar),
    "creator_consent_required",
  );
});

test("wire validation fails closed on extra or inconsistent fields", async () => {
  const { createCreatorContributionRequest, validateCreatorContributionWire } =
    await import("../src/client/creatorContributions.mjs");
  const valid = createCreatorContributionRequest(input("building"));
  const cases = [
    { ...structuredClone(valid), extra: true },
    { ...structuredClone(valid), schemaVersion: 2 },
    {
      ...structuredClone(valid),
      customization: {
        style: "modern",
        palette: valid.customization.palette,
        extra: true,
      },
    },
    {
      ...structuredClone(valid),
      attribution: { publicCredit: "yes", displayName: "Nguyễn An" },
    },
    {
      ...structuredClone(valid),
      contentPolicy: { ...valid.contentPolicy, exactReplica: true },
    },
    {
      ...structuredClone(valid),
      rights: { ...valid.rights, sourceKind: "tree-photo" },
    },
  ];
  for (const value of cases) {
    assertCode(
      () => validateCreatorContributionWire(value),
      "invalid_creator_contribution",
    );
  }
});

test("source image and resize boundaries are explicit", async () => {
  const {
    CREATOR_CONTRIBUTION_LIMITS,
    fitCreatorImageDimensions,
    validateCreatorSourceImage,
  } = await import("../src/client/creatorContributions.mjs");
  const source = new Blob(["jpeg"], { type: "image/jpeg" });
  assert.equal(validateCreatorSourceImage(source), source);
  assert.deepEqual(fitCreatorImageDimensions(4000, 2000), {
    widthPx: 2048,
    heightPx: 1024,
  });
  assert.deepEqual(fitCreatorImageDimensions(320, 240), {
    widthPx: 320,
    heightPx: 240,
  });
  assert.equal(
    CREATOR_CONTRIBUTION_LIMITS.maxUploadImageBytes,
    8 * 1024 * 1024,
  );
  assert.equal(CREATOR_CONTRIBUTION_LIMITS.maxDisplayNameLength, 64);

  for (const value of [
    null,
    { type: "image/gif", size: 1, arrayBuffer() {} },
    { type: "image/png", size: 0, arrayBuffer() {} },
    {
      type: "image/png",
      size: CREATOR_CONTRIBUTION_LIMITS.maxSourceImageBytes + 1,
      arrayBuffer() {},
    },
  ]) {
    assertCode(
      () => validateCreatorSourceImage(value),
      "invalid_creator_image",
    );
  }
  for (const dimensions of [
    [0, 1],
    [1, Number.POSITIVE_INFINITY],
    [Number.NaN, 2],
  ]) {
    assertCode(
      () => fitCreatorImageDimensions(...dimensions),
      "invalid_creator_image",
    );
  }
});

test("local draft IDs are ULIDs and local records retain bounded Blobs", async () => {
  const {
    createCreatorContributionRequest,
    createCreatorDraftId,
    createLocalCreatorDraft,
  } = await import("../src/client/creatorContributions.mjs");
  const cryptoImpl = {
    getRandomValues(bytes) {
      bytes.forEach((_, index) => {
        bytes[index] = index;
      });
      return bytes;
    },
  };
  const id = createCreatorDraftId({ nowMs: 0, cryptoImpl });
  assert.equal(id, "00000000000123456789ABCDEF");
  assert.match(id, /^[0-9A-HJKMNP-TV-Z]{26}$/);
  const contribution = createCreatorContributionRequest(input("building"));
  const record = createLocalCreatorDraft({
    id,
    createdAt: "2026-08-02T12:00:00.000Z",
    remoteContributionId: CONTRIBUTION_ID,
    contribution,
    image: image(),
  });
  assert.equal(record.image.blob instanceof Blob, true);
  assert.equal(record.remoteContributionId, CONTRIBUTION_ID);
  assert.equal(Object.isFrozen(record), true);

  assertCode(
    () => createCreatorDraftId({ nowMs: -1, cryptoImpl }),
    "creator_draft_id_unavailable",
  );
  assertCode(
    () => createCreatorDraftId({ nowMs: 1, cryptoImpl: {} }),
    "creator_draft_id_unavailable",
  );
  for (const overrides of [
    { id: "not-ulid" },
    { createdAt: "tomorrow" },
    { remoteContributionId: "unsafe-id" },
    { image: { ...image(), mediaType: "image/gif" } },
    { image: { ...image(), widthPx: 4096 } },
  ]) {
    const expectedCode =
      overrides.id || overrides.createdAt
        ? "invalid_local_creator_draft"
        : overrides.remoteContributionId
          ? "invalid_creator_contribution_id"
          : "invalid_prepared_creator_image";
    assertCode(
      () =>
        createLocalCreatorDraft({
          id,
          createdAt: "2026-08-02T12:00:00.000Z",
          contribution,
          image: image(),
          remoteContributionId: null,
          ...overrides,
        }),
      expectedCode,
    );
  }
});

function jsonResponse(contribution, status = 200) {
  return new Response(JSON.stringify({ contribution }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("creator API sends metadata, raw bytes, and queue requests in order", async () => {
  const { createCreatorContributionApi, createCreatorContributionRequest } =
    await import("../src/client/creatorContributions.mjs");
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init });
    if (url.endsWith("/source-image")) {
      return jsonResponse({
        contributionId: CONTRIBUTION_ID,
        status: "awaiting-upload",
      });
    }
    if (url.endsWith("/submit")) {
      return jsonResponse(
        { contributionId: CONTRIBUTION_ID, status: "queued" },
        202,
      );
    }
    return jsonResponse(
      { contributionId: CONTRIBUTION_ID, status: "awaiting-upload" },
      201,
    );
  };
  const api = createCreatorContributionApi({
    fetchImpl,
    endpoint: "https://vincity.test/api/v1/creator-contributions/",
  });
  const contribution = createCreatorContributionRequest(input("building"));
  const prepared = image();
  const result = await api.submit(contribution, prepared);

  assert.equal(result.status, "queued");
  assert.deepEqual(
    requests.map(({ init }) => init.method),
    ["POST", "PUT", "POST"],
  );
  assert.equal(
    requests[0].url,
    "https://vincity.test/api/v1/creator-contributions",
  );
  assert.deepEqual(JSON.parse(requests[0].init.body), contribution);
  assert.equal(requests[1].init.body, prepared.blob);
  assert.equal(requests[1].init.headers["Content-Type"], "image/webp");
  assert.deepEqual(JSON.parse(requests[2].init.body), { schemaVersion: 1 });
  assert.equal(
    requests.every(({ init }) => !Object.hasOwn(init, "remoteContributionId")),
    true,
  );
});

test("creator API resumes local drafts without duplicating completed jobs", async () => {
  const { createCreatorContributionApi, createCreatorContributionRequest } =
    await import("../src/client/creatorContributions.mjs");
  const contribution = createCreatorContributionRequest(input("building"));
  const requests = [];
  let status = "queued";
  const api = createCreatorContributionApi({
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      if (init.method === "GET") {
        return jsonResponse({ contributionId: CONTRIBUTION_ID, status });
      }
      if (url.endsWith("source-image")) {
        return jsonResponse({
          contributionId: CONTRIBUTION_ID,
          status: "awaiting-upload",
        });
      }
      return jsonResponse(
        { contributionId: CONTRIBUTION_ID, status: "queued" },
        202,
      );
    },
  });
  assert.equal(
    (await api.submit(contribution, image(), CONTRIBUTION_ID)).status,
    "queued",
  );
  assert.deepEqual(
    requests.map(({ init }) => init.method),
    ["GET"],
  );

  requests.length = 0;
  status = "awaiting-upload";
  await api.submit(contribution, image(), CONTRIBUTION_ID);
  assert.deepEqual(
    requests.map(({ init }) => init.method),
    ["GET", "PUT", "POST"],
  );

  status = "failed";
  await assert.rejects(
    () => api.submit(contribution, image(), CONTRIBUTION_ID),
    {
      code: "creator_generation_failed",
      remoteContributionId: CONTRIBUTION_ID,
    },
  );
});

test("creator API recreates a draft whose in-memory server record expired", async () => {
  const { createCreatorContributionApi, createCreatorContributionRequest } =
    await import("../src/client/creatorContributions.mjs");
  const requests = [];
  const api = createCreatorContributionApi({
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      if (init.method === "GET") return new Response(null, { status: 404 });
      if (url === "/api/v1/creator-contributions") {
        return jsonResponse(
          {
            contributionId: CONTRIBUTION_ID,
            status: "awaiting-upload",
          },
          201,
        );
      }
      if (url.endsWith("/source-image")) {
        return jsonResponse({
          contributionId: CONTRIBUTION_ID,
          status: "awaiting-upload",
        });
      }
      return jsonResponse(
        { contributionId: CONTRIBUTION_ID, status: "queued" },
        202,
      );
    },
  });
  const result = await api.submit(
    createCreatorContributionRequest(input("building")),
    image(),
    CONTRIBUTION_ID,
  );
  assert.equal(result.status, "queued");
  assert.deepEqual(
    requests.map(({ url, init }) => [url, init.method]),
    [
      [`/api/v1/creator-contributions/${CONTRIBUTION_ID}`, "GET"],
      ["/api/v1/creator-contributions", "POST"],
      [`/api/v1/creator-contributions/${CONTRIBUTION_ID}/source-image`, "PUT"],
      [`/api/v1/creator-contributions/${CONTRIBUTION_ID}/submit`, "POST"],
    ],
  );
});

test("creator API permits local fallback only for transport or missing routes", async () => {
  const { createCreatorContributionApi, createCreatorContributionRequest } =
    await import("../src/client/creatorContributions.mjs");
  const contribution = createCreatorContributionRequest(input("building"));
  const unavailable = createCreatorContributionApi({
    fetchImpl: async () => {
      throw new TypeError("offline");
    },
  });
  await assert.rejects(
    () => unavailable.submit(contribution, image()),
    (error) =>
      error.code === "creator_api_unavailable" && error.fallbackAllowed,
  );

  for (const status of [404, 405, 501]) {
    const missing = createCreatorContributionApi({
      fetchImpl: async () => new Response(null, { status }),
    });
    await assert.rejects(
      () => missing.submit(contribution, image()),
      (error) =>
        error.code === "creator_api_unavailable" && error.fallbackAllowed,
    );
  }
  const broken = createCreatorContributionApi({
    fetchImpl: async () => new Response(null, { status: 503 }),
  });
  await assert.rejects(
    () => broken.submit(contribution, image()),
    (error) => error.code === "creator_api_failed" && !error.fallbackAllowed,
  );
});

test("creator API validates adapters, responses, identifiers, and images", async () => {
  const { createCreatorContributionApi, createCreatorContributionRequest } =
    await import("../src/client/creatorContributions.mjs");
  const contribution = createCreatorContributionRequest(input("building"));
  assertCode(
    () => createCreatorContributionApi({ fetchImpl: null }),
    "creator_api_unavailable",
  );

  for (const response of [
    new Response("not-json", { status: 200 }),
    jsonResponse({ contributionId: CONTRIBUTION_ID, status: "approved" }),
    jsonResponse({ status: "queued" }),
  ]) {
    const api = createCreatorContributionApi({
      fetchImpl: async () => response,
    });
    await assert.rejects(() => api.create(contribution), {
      code: "invalid_creator_api_response",
    });
  }

  const api = createCreatorContributionApi({
    fetchImpl: async () =>
      jsonResponse({
        contributionId: CONTRIBUTION_ID,
        status: "awaiting-upload",
      }),
  });
  await assert.rejects(() => api.upload("unsafe-id", image()), {
    code: "invalid_creator_contribution_id",
  });
  await assert.rejects(
    () => api.upload(CONTRIBUTION_ID, { ...image(), bytes: 999 }),
    { code: "invalid_prepared_creator_image" },
  );
});

function memoryIndexedDb() {
  const values = new Map();
  let hasStore = false;
  const database = {
    objectStoreNames: { contains: () => hasStore },
    createObjectStore() {
      hasStore = true;
    },
    transaction() {
      const transaction = {
        error: null,
        abort() {
          transaction.onabort?.();
        },
        objectStore() {
          const complete = (request, result) => {
            queueMicrotask(() => {
              request.result = result;
              request.onsuccess?.();
              queueMicrotask(() => transaction.oncomplete?.());
            });
            return request;
          };
          return {
            get(id) {
              return complete({}, values.get(id));
            },
            getAll() {
              return complete({}, [...values.values()]);
            },
            put(record) {
              values.set(record.id, record);
              return complete({}, record.id);
            },
            delete(id) {
              values.delete(id);
              return complete({}, undefined);
            },
          };
        },
      };
      return transaction;
    },
  };
  return {
    values,
    indexedDb: {
      open() {
        const request = {};
        queueMicrotask(() => {
          request.result = database;
          request.onupgradeneeded?.();
          request.onsuccess?.();
        });
        return request;
      },
    },
  };
}

test("IndexedDB creator drafts commit, sort, read, and delete Blob records", async () => {
  const {
    createCreatorContributionRequest,
    createIndexedDbCreatorDraftStore,
    createLocalCreatorDraft,
  } = await import("../src/client/creatorContributions.mjs");
  const memory = memoryIndexedDb();
  const store = createIndexedDbCreatorDraftStore(memory.indexedDb);
  const contribution = createCreatorContributionRequest(input("building"));
  const records = [
    createLocalCreatorDraft({
      id: "00000000000000000000000002",
      createdAt: "2026-08-02T12:00:01.000Z",
      contribution,
      image: image("two"),
    }),
    createLocalCreatorDraft({
      id: "00000000000000000000000001",
      createdAt: "2026-08-02T12:00:00.000Z",
      contribution,
      image: image("one"),
    }),
  ];
  await store.put(records[0]);
  await store.put(records[1]);
  assert.equal((await store.get(records[0].id)).id, records[0].id);
  assert.deepEqual(
    (await store.list()).map(({ id }) => id),
    [records[1].id, records[0].id],
  );
  await store.delete(records[0].id);
  assert.equal(await store.get(records[0].id), null);
});

test("IndexedDB creator adapter fails closed on missing or corrupt storage", async () => {
  const { createIndexedDbCreatorDraftStore } =
    await import("../src/client/creatorContributions.mjs");
  assertCode(
    () => createIndexedDbCreatorDraftStore(null),
    "creator_draft_store_unavailable",
  );
  const memory = memoryIndexedDb();
  memory.values.set("bad", { schemaVersion: 2, id: "bad" });
  const store = createIndexedDbCreatorDraftStore(memory.indexedDb);
  await assert.rejects(() => store.list(), {
    code: "invalid_local_creator_draft",
  });
});
