const test = require("node:test");
const assert = require("node:assert/strict");

const CONTRIBUTION_ID = "01J".padEnd(26, "0");
const SECOND_CONTRIBUTION_ID = "01J".padEnd(25, "0") + "1";
const CANDIDATE_ID = "01J".padEnd(25, "0") + "2";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = Buffer.from("RIFF\x04\x00\x00\x00WEBP", "binary");

function request() {
  return {
    schemaVersion: 1,
    assetKind: "building",
    target: {
      worldReleaseId: "nha-trang-core-v1",
      featureId: "osm-way-123-building",
    },
    customization: {
      style: "retro",
      palette: {
        primary: "#112233",
        secondary: "#445566",
        accent: "#778899",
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
  };
}

function createManualQueue() {
  const tasks = [];
  return {
    enqueue(task) {
      tasks.push(task);
    },
    async runNext() {
      const task = tasks.shift();
      if (task) await task();
    },
    get length() {
      return tasks.length;
    },
  };
}

function createClock() {
  let second = 0;
  return () => `2026-08-02T12:00:${String(second++).padStart(2, "0")}.000Z`;
}

test("image inspection allowlists media, size, signature, and SHA-256", async () => {
  const { inspectCreatorSourceImage } =
    await import("../src/server/creatorContributionService.mjs");
  for (const [mediaType, bytes] of [
    ["image/jpeg", JPEG],
    ["image/png", PNG],
    ["image/webp", WEBP],
  ]) {
    const result = inspectCreatorSourceImage(mediaType, bytes);
    assert.equal(result.ok, true);
    assert.equal(result.metadata.mediaType, mediaType);
    assert.equal(result.metadata.bytes, bytes.length);
    assert.match(result.metadata.sha256, /^[a-f0-9]{64}$/);
  }
  for (const [mediaType, bytes, code] of [
    ["image/gif", Buffer.from("GIF89a"), "unsupported_creator_image_type"],
    ["image/png", JPEG, "creator_image_signature_mismatch"],
    ["image/jpeg", Buffer.alloc(0), "invalid_creator_image"],
    ["image/jpeg", "not-a-buffer", "invalid_creator_image"],
  ]) {
    const result = inspectCreatorSourceImage(mediaType, bytes);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, code);
  }
  const oversized = inspectCreatorSourceImage(
    "image/jpeg",
    Buffer.alloc(8 * 1024 * 1024 + 1, 0xff),
  );
  assert.equal(oversized.httpStatus, 413);
  assert.equal(oversized.error.code, "creator_image_too_large");
});

test("service queues an isolated mock plan and stops at human review", async () => {
  const { createCreatorContributionService } =
    await import("../src/server/creatorContributionService.mjs");
  const queue = createManualQueue();
  const service = createCreatorContributionService({
    queue,
    clock: createClock(),
    contributionIdFactory: () => CONTRIBUTION_ID,
    candidateIdFactory: () => CANDIDATE_ID,
  });
  const created = service.create("session-a", request());
  assert.equal(created.ok, true);
  assert.equal(created.contribution.status, "awaiting-upload");
  assert.equal(created.contribution.contributionId, CONTRIBUTION_ID);

  const attached = service.attachSourceImage(
    "session-a",
    CONTRIBUTION_ID,
    "image/jpeg",
    JPEG,
  );
  assert.equal(attached.ok, true);
  assert.equal(attached.contribution.sourceImage.bytes, JPEG.length);
  assert.equal("sourceBytes" in attached.contribution, false);

  const submitted = service.submit("session-a", CONTRIBUTION_ID, {
    schemaVersion: 1,
  });
  assert.equal(submitted.ok, true);
  assert.equal(submitted.contribution.status, "queued");
  assert.equal(queue.length, 1);
  const duplicate = service.submit("session-a", CONTRIBUTION_ID, {
    schemaVersion: 1,
  });
  assert.equal(duplicate.ok, true);
  assert.equal(queue.length, 1);

  await queue.runNext();
  const complete = service.get("session-a", CONTRIBUTION_ID);
  assert.equal(complete.contribution.status, "needs-review");
  assert.equal(complete.contribution.candidate.candidateId, CANDIDATE_ID);
  assert.equal(
    complete.contribution.candidate.generator.providerId,
    "vincity-local-mock",
  );
  assert.equal(complete.contribution.candidate.generator.modelId, null);
  assert.equal(
    complete.contribution.candidate.validation.canonicalGeography,
    "pass",
  );
  assert.equal(complete.contribution.candidate.validation.privacy, "review");
  assert.equal(complete.contribution.candidate.review.status, "pending");
  assert.equal(
    complete.contribution.candidate.publication.status,
    "not-published",
  );

  const hidden = service.get("session-b", CONTRIBUTION_ID);
  assert.equal(hidden.httpStatus, 404);
  assert.equal(
    service.attachSourceImage("session-b", CONTRIBUTION_ID, "image/jpeg", JPEG)
      .httpStatus,
    404,
  );
  assert.equal(service.delete("session-b", CONTRIBUTION_ID).httpStatus, 404);
  assert.equal(service.delete("session-a", CONTRIBUTION_ID).ok, true);
  assert.equal(service.get("session-a", CONTRIBUTION_ID).httpStatus, 404);
});

test("mock planner is deterministic and never emits geography or publication authority", async () => {
  const { createDeterministicCreatorMockPlanner } =
    await import("../src/server/creatorMockPlanner.mjs");
  const planner = createDeterministicCreatorMockPlanner();
  const contribution = {
    assetKind: "building",
    target: request().target,
    customization: request().customization,
    sourceImage: { sha256: "a".repeat(64) },
  };
  const first = await planner.plan({
    candidateId: CONTRIBUTION_ID,
    contribution,
  });
  const second = await planner.plan({
    candidateId: CANDIDATE_ID,
    contribution,
  });
  assert.equal(first.plan.sha256, second.plan.sha256);
  assert.equal(first.plan.bytes, second.plan.bytes);
  assert.equal(first.promptOrRecipeSha256, second.promptOrRecipeSha256);
  assert.notEqual(first.candidateId, second.candidateId);
  assert.equal(first.publication.worldReleaseId, null);
  assert.equal(first.validation.canonicalGeography, "pass");
  assert.equal("coordinates" in first, false);
});

test("service returns bounded failures for invalid workflow and adapter failures", async () => {
  const { createCreatorContributionService } =
    await import("../src/server/creatorContributionService.mjs");
  const queue = createManualQueue();
  const ids = [CONTRIBUTION_ID, SECOND_CONTRIBUTION_ID];
  const service = createCreatorContributionService({
    queue,
    clock: createClock(),
    contributionIdFactory: () => ids.shift(),
    candidateIdFactory: () => CANDIDATE_ID,
    planner: {
      async plan() {
        throw new Error("private adapter detail");
      },
    },
  });
  assert.equal(service.create("session-a", {}).httpStatus, 400);
  const created = service.create("session-a", request());
  const id = created.contribution.contributionId;
  assert.equal(
    service.submit("session-a", id, { schemaVersion: 1 }).error.code,
    "source_image_required",
  );
  assert.equal(
    service.submit("session-a", id, { schemaVersion: 1, extra: true })
      .httpStatus,
    400,
  );
  assert.equal(
    service.attachSourceImage("session-a", id, "image/png", JPEG).error.code,
    "creator_image_signature_mismatch",
  );
  assert.equal(
    service.attachSourceImage("session-a", id, "image/gif", JPEG).httpStatus,
    415,
  );
  assert.equal(
    service.attachSourceImage("session-a", "bad-id", "image/jpeg", JPEG)
      .httpStatus,
    404,
  );
  assert.equal(service.get("session-a", "bad-id").httpStatus, 404);
  assert.equal(service.delete("session-a", "bad-id").httpStatus, 404);

  service.attachSourceImage("session-a", id, "image/jpeg", JPEG);
  service.submit("session-a", id, { schemaVersion: 1 });
  assert.equal(
    service.attachSourceImage("session-a", id, "image/jpeg", JPEG).httpStatus,
    409,
  );
  await queue.runNext();
  const failed = service.get("session-a", id).contribution;
  assert.equal(failed.status, "failed");
  assert.deepEqual(failed.failure, { code: "generation_adapter_failed" });

  const throwingQueueService = createCreatorContributionService({
    queue: {
      enqueue() {
        throw new Error("queue offline");
      },
    },
    clock: createClock(),
    contributionIdFactory: () => SECOND_CONTRIBUTION_ID,
  });
  throwingQueueService.create("session-a", request());
  throwingQueueService.attachSourceImage(
    "session-a",
    SECOND_CONTRIBUTION_ID,
    "image/jpeg",
    JPEG,
  );
  const unavailable = throwingQueueService.submit(
    "session-a",
    SECOND_CONTRIBUTION_ID,
    { schemaVersion: 1 },
  );
  assert.equal(unavailable.httpStatus, 503);
  assert.equal(unavailable.error.code, "creator_queue_unavailable");
  assert.equal(
    throwingQueueService.get("session-a", SECOND_CONTRIBUTION_ID).contribution
      .status,
    "failed",
  );
});

test("memory quarantine copies bytes, enforces quotas, and deletes session data", async () => {
  const { createMemoryCreatorContributionStore } =
    await import("../src/server/creatorContributionStore.mjs");
  const store = createMemoryCreatorContributionStore({
    maxRecordsPerSession: 1,
    maxBytesPerSession: 8,
    maxTotalBytes: 8,
  });
  const state = { schemaVersion: 1, contributionId: CONTRIBUTION_ID };
  assert.equal(store.create("session-a", CONTRIBUTION_ID, state).ok, true);
  assert.equal(
    store.create("session-a", SECOND_CONTRIBUTION_ID, state).code,
    "contribution_quota_exceeded",
  );
  assert.equal(
    store.create("session-a", CONTRIBUTION_ID, state).code,
    "contribution_id_conflict",
  );
  assert.equal(
    store.create("session-b", CONTRIBUTION_ID, state).code,
    "contribution_id_conflict",
  );
  assert.equal(store.get("session-b", CONTRIBUTION_ID), undefined);
  assert.equal(store.set("session-b", CONTRIBUTION_ID, state), false);
  assert.equal(
    store.putSource("session-b", CONTRIBUTION_ID, JPEG, state).code,
    "contribution_not_found",
  );

  const source = Buffer.from(JPEG);
  assert.equal(
    store.putSource("session-a", CONTRIBUTION_ID, source, state).ok,
    true,
  );
  source.fill(0);
  const loaded = store.getSource("session-a", CONTRIBUTION_ID);
  assert.deepEqual(loaded, JPEG);
  loaded.fill(0);
  assert.deepEqual(store.getSource("session-a", CONTRIBUTION_ID), JPEG);
  assert.equal(
    store.putSource("session-a", CONTRIBUTION_ID, Buffer.alloc(9), state).code,
    "quarantine_quota_exceeded",
  );
  assert.equal(store.delete("session-b", CONTRIBUTION_ID), false);
  assert.equal(store.delete("session-a", CONTRIBUTION_ID), true);
  assert.equal(store.getSource("session-a", CONTRIBUTION_ID), undefined);
});

test("ULID generation validates injected clock and random source", async () => {
  const { createUlid } = await import("../src/server/ulid.mjs");
  const id = createUlid({
    now: () => 1_659_446_400_000,
    randomBytesFactory: () => Buffer.alloc(10, 1),
  });
  assert.match(id, /^[0-9A-HJKMNP-TV-Z]{26}$/);
  assert.equal(
    createUlid({
      now: () => 1_659_446_400_000,
      randomBytesFactory: () => Buffer.alloc(10, 1),
    }),
    id,
  );
  assert.throws(() => createUlid({ now: () => -1 }), /invalid timestamp/);
  assert.throws(
    () =>
      createUlid({
        randomBytesFactory: () => Buffer.alloc(9),
      }),
    /exactly 10 bytes/,
  );
});

test("memory task queue preserves order and contains task failures", async () => {
  const { createMemoryCreatorContributionQueue } =
    await import("../src/server/creatorContributionQueue.mjs");
  const scheduled = [];
  const queue = createMemoryCreatorContributionQueue({
    schedule(run) {
      scheduled.push(run);
    },
  });
  const observed = [];
  queue.enqueue(async () => {
    observed.push("first");
  });
  queue.enqueue(async () => {
    observed.push("second");
    throw new Error("private task error");
  });
  queue.enqueue(() => {
    observed.push("third");
  });
  assert.equal(scheduled.length, 1);
  const drained = queue.drain();
  scheduled.shift()();
  await drained;
  assert.deepEqual(observed, ["first", "second", "third"]);
  await queue.drain();
  assert.throws(() => queue.enqueue(null), /must be a function/);
});

test("deleting a queued contribution prevents later planning", async () => {
  const { createCreatorContributionService } =
    await import("../src/server/creatorContributionService.mjs");
  const queue = createManualQueue();
  let planCalls = 0;
  const service = createCreatorContributionService({
    queue,
    clock: createClock(),
    contributionIdFactory: () => CONTRIBUTION_ID,
    planner: {
      async plan() {
        planCalls += 1;
        throw new Error("must not run");
      },
    },
  });
  service.create("session-a", request());
  service.attachSourceImage("session-a", CONTRIBUTION_ID, "image/jpeg", JPEG);
  service.submit("session-a", CONTRIBUTION_ID, { schemaVersion: 1 });
  assert.equal(service.delete("session-a", CONTRIBUTION_ID).ok, true);
  await queue.runNext();
  assert.equal(planCalls, 0);
  assert.equal(service.get("session-a", CONTRIBUTION_ID).httpStatus, 404);
});
