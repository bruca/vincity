const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const syncFs = require("node:fs");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

async function serve(t, options = {}) {
  const { createApp } = await import("../src/server/app.mjs");
  const server = createApp({
    staticRoot: "/tmp/vincity-does-not-exist",
    ...options,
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

function sessionCookie(response) {
  return response.headers.get("set-cookie").split(";", 1)[0];
}

async function assertJsonResponse(response, status, body) {
  assert.equal(response.status, status);
  assert.match(response.headers.get("content-type"), /^application\/json\b/i);
  assert.deepEqual(await response.json(), body);
}

async function createStaticFixture(t) {
  const staticRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "vincity-server-test-"),
  );
  const index = "<!doctype html><title>Vincity test shell</title>";
  await Promise.all([
    fs.writeFile(path.join(staticRoot, "index.html"), index),
    fs.writeFile(path.join(staticRoot, "asset.txt"), "static asset"),
  ]);
  t.after(() => fs.rm(staticRoot, { recursive: true, force: true }));
  return { index, staticRoot };
}

test("health and world manifest endpoints expose bounded public metadata", async (t) => {
  const baseUrl = await serve(t);
  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.headers.get("x-powered-by"), null);
  await assertJsonResponse(health, 200, {
    ok: true,
    service: "vincity-core-api",
    version: "0.1.0",
  });

  const manifest = await fetch(
    `${baseUrl}/api/v1/world-releases/nha-trang-core-v2/manifest`,
  );
  assert.equal(manifest.status, 200);
  assert.equal((await manifest.json()).release.status, "planned");
  const corridor = await fetch(
    `${baseUrl}/api/v1/world-releases/nha-trang-downtown-v3/manifest`,
  );
  assert.equal(corridor.status, 200);
  assert.deepEqual(
    (await corridor.json()).release.bounds,
    [109.179, 12.193, 109.22, 12.263],
  );
  const missing = await fetch(
    `${baseUrl}/api/v1/world-releases/missing/manifest`,
  );
  await assertJsonResponse(missing, 404, {
    error: {
      code: "world_release_not_found",
      message: "World release not found.",
    },
  });

  const unknownApiRoute = await fetch(`${baseUrl}/api/v1/unknown`);
  await assertJsonResponse(unknownApiRoute, 404, {
    error: { code: "api_not_found", message: "API route not found." },
  });

  const missingPage = await fetch(`${baseUrl}/missing-page`);
  assert.equal(missingPage.status, 404);
});

test("anonymous sessions isolate validated player state", async (t) => {
  const ids = [
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
  ];
  const baseUrl = await serve(t, { sessionIdFactory: () => ids.shift() });
  const first = await fetch(`${baseUrl}/api/v1/player-state`);
  const second = await fetch(`${baseUrl}/api/v1/player-state`);
  assert.match(first.headers.get("set-cookie"), /HttpOnly.*SameSite=Lax/i);
  const firstState = (await first.json()).state;
  const updated = {
    ...firstState,
    view: { ...firstState.view, mode: "street", pitch: 68 },
  };
  const saved = await fetch(`${baseUrl}/api/v1/player-state`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Cookie: sessionCookie(first),
    },
    body: JSON.stringify({ state: updated }),
  });
  await assertJsonResponse(saved, 200, { state: updated });

  const firstReloaded = await fetch(`${baseUrl}/api/v1/player-state`, {
    headers: { Cookie: sessionCookie(first) },
  });
  const secondReloaded = await fetch(`${baseUrl}/api/v1/player-state`, {
    headers: { Cookie: sessionCookie(second) },
  });
  assert.equal((await firstReloaded.json()).state.view.mode, "street");
  assert.equal((await secondReloaded.json()).state.view.mode, "overview");
});

test("state endpoint rejects media type, malformed JSON, and invalid shapes", async (t) => {
  const baseUrl = await serve(t);
  const wrongType = await fetch(`${baseUrl}/api/v1/player-state`, {
    method: "PUT",
    body: "state",
  });
  await assertJsonResponse(wrongType, 415, {
    error: {
      code: "unsupported_media_type",
      message: "Use application/json.",
    },
  });

  const malformed = await fetch(`${baseUrl}/api/v1/player-state`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  await assertJsonResponse(malformed, 400, {
    error: {
      code: "malformed_json",
      message: "Request body is not valid JSON.",
    },
  });

  const empty = await fetch(`${baseUrl}/api/v1/player-state`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: "",
  });
  await assertJsonResponse(empty, 400, {
    error: {
      code: "invalid_player_state",
      message: "Player state is invalid.",
    },
  });

  const invalid = await fetch(`${baseUrl}/api/v1/player-state`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ state: {} }),
  });
  await assertJsonResponse(invalid, 400, {
    error: {
      code: "invalid_player_state",
      message: "Player state is invalid.",
    },
  });

  const initial = await fetch(`${baseUrl}/api/v1/player-state`);
  const validState = (await initial.json()).state;
  const extraProperty = await fetch(`${baseUrl}/api/v1/player-state`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ state: validState, unexpected: true }),
  });
  await assertJsonResponse(extraProperty, 400, {
    error: {
      code: "invalid_player_state",
      message: "Player state is invalid.",
    },
  });

  const oversized = await fetch(`${baseUrl}/api/v1/player-state`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ state: "x".repeat(70 * 1024) }),
  });
  await assertJsonResponse(oversized, 413, {
    error: {
      code: "payload_too_large",
      message: "Request body is too large.",
    },
  });
});

test("cookie parsing ignores malformed segments and invalid session ids", async (t) => {
  const ids = [
    "00000000-0000-4000-8000-000000000003",
    "00000000-0000-4000-8000-000000000004",
  ];
  let factoryCalls = 0;
  const baseUrl = await serve(t, {
    sessionIdFactory: () => {
      factoryCalls += 1;
      return ids.shift();
    },
  });

  const malformed = await fetch(`${baseUrl}/api/v1/player-state`, {
    headers: {
      Cookie: "flag; =ignored; vincity_session=%E0%A4%A",
    },
  });
  assert.equal(malformed.status, 200);
  assert.equal(
    sessionCookie(malformed),
    "vincity_session=00000000-0000-4000-8000-000000000003",
  );
  const initialState = (await malformed.json()).state;

  const invalidId = await fetch(`${baseUrl}/api/v1/player-state`, {
    headers: { Cookie: "vincity_session=not-a-session-id" },
  });
  assert.equal(invalidId.status, 200);
  assert.equal(
    sessionCookie(invalidId),
    "vincity_session=00000000-0000-4000-8000-000000000004",
  );

  const resumed = await fetch(`${baseUrl}/api/v1/player-state`, {
    headers: {
      Cookie:
        "broken=%E0%A4%A; vincity_session=00000000-0000-4000-8000-000000000003",
    },
  });
  assert.equal(resumed.status, 200);
  assert.equal(resumed.headers.get("set-cookie"), null);
  assert.deepEqual((await resumed.json()).state, initialState);
  assert.equal(factoryCalls, 2);
});

test("invalid session factories return a bounded internal error", async (t) => {
  const baseUrl = await serve(t, {
    sessionIdFactory: () => "internal-invalid-session-id",
  });
  const response = await fetch(`${baseUrl}/api/v1/player-state`);
  await assertJsonResponse(response, 500, {
    error: {
      code: "internal_error",
      message: "An internal error occurred.",
    },
  });
  assert.equal(response.headers.get("set-cookie"), null);
});

test("production sessions set secure cookies", async (t) => {
  const baseUrl = await serve(t, {
    production: true,
    sessionIdFactory: () => "00000000-0000-4000-8000-000000000005",
  });
  const response = await fetch(`${baseUrl}/api/v1/player-state`);
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("set-cookie"),
    /Max-Age=2592000.*HttpOnly.*Secure.*SameSite=Lax/i,
  );
});

test("static assets and client routes use the configured fallback", async (t) => {
  const { createApp } = await import("../src/server/app.mjs");
  const defaultApp = createApp();
  assert.equal(defaultApp.get("x-powered-by"), false);

  const originalExistsSync = syncFs.existsSync;
  const publicIndexSuffix = path.join("public", "index.html");
  t.mock.method(syncFs, "existsSync", (candidate) => {
    if (String(candidate).endsWith(publicIndexSuffix)) return true;
    return originalExistsSync(candidate);
  });
  const publicRootApp = createApp();
  assert.equal(publicRootApp.get("x-powered-by"), false);

  const { index, staticRoot } = await createStaticFixture(t);
  const baseUrl = await serve(t, { staticRoot });

  const asset = await fetch(`${baseUrl}/asset.txt`);
  assert.equal(asset.status, 200);
  assert.equal(await asset.text(), "static asset");

  const clientRoute = await fetch(`${baseUrl}/downtown/parcel/example`);
  assert.equal(clientRoute.status, 200);
  assert.match(clientRoute.headers.get("content-type"), /^text\/html\b/i);
  assert.equal(await clientRoute.text(), index);

  const unsupportedMethod = await fetch(`${baseUrl}/downtown/parcel/example`, {
    method: "POST",
  });
  assert.equal(unsupportedMethod.status, 404);
});
