const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const SESSION_A = "00000000-0000-4000-8000-000000000011";
const SESSION_B = "00000000-0000-4000-8000-000000000012";
const CONTRIBUTION_ID = "01J".padEnd(26, "0");
const CANDIDATE_ID = "01J".padEnd(25, "0") + "1";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00]);

function request() {
  return {
    schemaVersion: 1,
    assetKind: "building",
    target: {
      worldReleaseId: "nha-trang-core-v1",
      featureId: "osm-way-123-building",
    },
    customization: {
      style: "modern",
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

function manualQueue() {
  const tasks = [];
  return {
    enqueue(task) {
      tasks.push(task);
    },
    async runAll() {
      while (tasks.length) await tasks.shift()();
    },
  };
}

async function serve(t) {
  const [{ createApp }, { createCreatorContributionService }] =
    await Promise.all([
      import("../src/server/app.mjs"),
      import("../src/server/creatorContributionService.mjs"),
    ]);
  const queue = manualQueue();
  const ids = [SESSION_A, SESSION_B];
  let second = 0;
  const creatorContributionService = createCreatorContributionService({
    queue,
    clock: () => `2026-08-02T12:00:${String(second++).padStart(2, "0")}.000Z`,
    contributionIdFactory: () => CONTRIBUTION_ID,
    candidateIdFactory: () => CANDIDATE_ID,
  });
  const server = createApp({
    staticRoot: "/tmp/vincity-does-not-exist",
    creatorContributionService,
    sessionIdFactory: () => ids.shift(),
  }).listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    queue,
  };
}

function cookie(response) {
  return response.headers.get("set-cookie").split(";", 1)[0];
}

async function responseJson(response) {
  assert.match(response.headers.get("content-type"), /^application\/json\b/i);
  return response.json();
}

test("creator contribution HTTP workflow is asynchronous, isolated, and deletable", async (t) => {
  const { baseUrl, queue } = await serve(t);
  const createdResponse = await fetch(
    `${baseUrl}/api/v1/creator-contributions`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request()),
    },
  );
  assert.equal(createdResponse.status, 201);
  assert.equal(
    createdResponse.headers.get("cache-control"),
    "private, no-store",
  );
  const session = cookie(createdResponse);
  const created = (await responseJson(createdResponse)).contribution;
  assert.equal(created.status, "awaiting-upload");

  const hidden = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}`,
  );
  assert.equal(hidden.status, 404);
  assert.equal(
    (await responseJson(hidden)).error.code,
    "creator_contribution_not_found",
  );

  const uploadedResponse = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}/source-image`,
    {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg", Cookie: session },
      body: JPEG,
    },
  );
  assert.equal(uploadedResponse.status, 200);
  const uploaded = (await responseJson(uploadedResponse)).contribution;
  assert.equal(uploaded.sourceImage.mediaType, "image/jpeg");
  assert.equal(uploaded.sourceImage.bytes, JPEG.length);

  const submittedResponse = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}/submit`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: session },
      body: JSON.stringify({ schemaVersion: 1 }),
    },
  );
  assert.equal(submittedResponse.status, 202);
  assert.equal(
    (await responseJson(submittedResponse)).contribution.status,
    "queued",
  );

  await queue.runAll();
  const ready = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}`,
    { headers: { Cookie: session } },
  );
  const contribution = (await responseJson(ready)).contribution;
  assert.equal(contribution.status, "needs-review");
  assert.equal(contribution.candidate.review.status, "pending");
  assert.equal(contribution.candidate.publication.status, "not-published");

  const deleted = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}`,
    { method: "DELETE", headers: { Cookie: session } },
  );
  assert.equal(deleted.status, 204);
  assert.equal(await deleted.text(), "");
  const gone = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}`,
    { headers: { Cookie: session } },
  );
  assert.equal(gone.status, 404);
});

test("creator HTTP boundary rejects invalid JSON, media, signatures, state, and size", async (t) => {
  const { baseUrl } = await serve(t);
  const wrongCreateType = await fetch(
    `${baseUrl}/api/v1/creator-contributions`,
    { method: "POST", body: "not-json" },
  );
  assert.equal(wrongCreateType.status, 415);

  const invalidCreate = await fetch(`${baseUrl}/api/v1/creator-contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...request(), unexpected: true }),
  });
  assert.equal(invalidCreate.status, 400);
  assert.equal(
    (await responseJson(invalidCreate)).error.code,
    "invalid_creator_contribution",
  );

  const createdResponse = await fetch(
    `${baseUrl}/api/v1/creator-contributions`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request()),
    },
  );
  const session = cookie(createdResponse);

  const missingImage = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}/submit`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: session },
      body: JSON.stringify({ schemaVersion: 1 }),
    },
  );
  assert.equal(missingImage.status, 409);
  assert.equal(
    (await responseJson(missingImage)).error.code,
    "source_image_required",
  );

  const wrongImageType = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}/source-image`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream", Cookie: session },
      body: JPEG,
    },
  );
  assert.equal(wrongImageType.status, 415);

  const mismatch = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}/source-image`,
    {
      method: "PUT",
      headers: { "Content-Type": "image/png", Cookie: session },
      body: JPEG,
    },
  );
  assert.equal(mismatch.status, 400);
  assert.equal(
    (await responseJson(mismatch)).error.code,
    "creator_image_signature_mismatch",
  );

  const oversizedBytes = Buffer.alloc(8 * 1024 * 1024 + 1, 0xff);
  const oversized = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}/source-image`,
    {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg", Cookie: session },
      body: oversizedBytes,
    },
  );
  assert.equal(oversized.status, 413);
  assert.equal((await responseJson(oversized)).error.code, "payload_too_large");

  const invalidSubmit = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}/submit`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: session },
      body: JSON.stringify({ schemaVersion: 2 }),
    },
  );
  assert.equal(invalidSubmit.status, 400);
  assert.equal(
    (await responseJson(invalidSubmit)).error.code,
    "invalid_creator_contribution_submit",
  );

  const invalidId = await fetch(
    `${baseUrl}/api/v1/creator-contributions/not-an-id`,
    { headers: { Cookie: session } },
  );
  assert.equal(invalidId.status, 404);
});
