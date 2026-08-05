const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const CONTRIBUTION_ID = "01J".padEnd(26, "0");

async function serve(t) {
  const { createApp } = await import("../src/server/app.mjs");
  const server = createApp({
    staticRoot: "/tmp/vincity-does-not-exist",
    sessionIdFactory: () => {
      throw new Error("retired routes must not create a session");
    },
  }).listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  return `http://127.0.0.1:${server.address().port}`;
}

async function assertRetired(response) {
  assert.equal(response.status, 410);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("set-cookie"), null);
  assert.match(response.headers.get("content-type"), /^application\/json\b/i);
  assert.deepEqual(await response.json(), {
    error: {
      code: "creator_contributions_retired",
      message: "Photo contribution uploads are no longer accepted.",
    },
  });
}

test("retired Creator contribution routes return a no-store compatibility tombstone", async (t) => {
  const baseUrl = await serve(t);
  const requests = [
    ["POST", "/api/v1/creator-contributions"],
    ["GET", `/api/v1/creator-contributions/${CONTRIBUTION_ID}`],
    ["PUT", `/api/v1/creator-contributions/${CONTRIBUTION_ID}/source-image`],
    ["POST", `/api/v1/creator-contributions/${CONTRIBUTION_ID}/submit`],
    ["DELETE", `/api/v1/creator-contributions/${CONTRIBUTION_ID}`],
    ["PATCH", "/api/v1/creator-contributions/future/legacy-route"],
  ];

  for (const [method, pathname] of requests) {
    const response = await fetch(`${baseUrl}${pathname}`, { method });
    await assertRetired(response);
  }
});

test("Creator tombstones run before JSON and image body parsing", async (t) => {
  const baseUrl = await serve(t);
  const malformed = await fetch(`${baseUrl}/api/v1/creator-contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  await assertRetired(malformed);

  const oversizedJson = await fetch(`${baseUrl}/api/v1/creator-contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ legacyPhotoMetadata: "x".repeat(70 * 1024) }),
  });
  await assertRetired(oversizedJson);

  const legacyImage = await fetch(
    `${baseUrl}/api/v1/creator-contributions/${CONTRIBUTION_ID}/source-image`,
    {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: Buffer.alloc(70 * 1024, 0xff),
    },
  );
  await assertRetired(legacyImage);

  const nearbyRoute = await fetch(`${baseUrl}/api/v1/creator-contribution`);
  assert.equal(nearbyRoute.status, 404);
  assert.equal((await nearbyRoute.json()).error.code, "api_not_found");

  const similarlyPrefixedRoute = await fetch(
    `${baseUrl}/api/v1/creator-contributions-archive`,
  );
  assert.equal(similarlyPrefixedRoute.status, 404);
  assert.equal(
    (await similarlyPrefixedRoute.json()).error.code,
    "api_not_found",
  );
});
