const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");

const MANIFEST_URL =
  "https://vincity.test/game/worlds/nha-trang-preview/manifest.json";
const BASE_URL = "https://vincity.test/game/?world=northwest";
const SPECIFICATIONS = Object.freeze([
  ["semantic-scene", "scene.json"],
  ["navigation-preview", "navigation.json"],
  ["collision", "collision.json"],
  ["world-tile-index", "tiles.json"],
]);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function fixture() {
  const bytesByUrl = new Map();
  const artifacts = SPECIFICATIONS.map(([id, extension]) => {
    const bytes = Buffer.from(JSON.stringify({ id }), "utf8");
    const digest = sha256(bytes);
    const url = `objects/${digest}.${extension}`;
    bytesByUrl.set(new URL(url, MANIFEST_URL).href, bytes);
    return {
      id,
      mediaType: "application/json",
      digest: `sha256:${digest}`,
      bytes: bytes.length,
      url,
    };
  });
  return { manifest: { artifacts }, bytesByUrl };
}

async function loadingModule() {
  return import("../src/client/worldArtifactLoading.mjs");
}

test("required world artifacts validate completely before bounded fetches begin", async () => {
  const { fetchVerifiedRequiredWorldArtifacts } = await loadingModule();
  const input = fixture();
  const calls = [];
  const result = await fetchVerifiedRequiredWorldArtifacts({
    manifest: input.manifest,
    manifestUrl: MANIFEST_URL,
    baseUrl: BASE_URL,
    cryptoImpl: webcrypto,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return new Response(input.bytesByUrl.get(url), { status: 200 });
    },
  });

  assert.deepEqual(
    Object.keys(result),
    SPECIFICATIONS.map(([id]) => id),
  );
  assert.equal(calls.length, SPECIFICATIONS.length);
  assert.equal(
    calls.every(
      ({ url, options }) =>
        url.startsWith(
          "https://vincity.test/game/worlds/nha-trang-preview/objects/",
        ) &&
        options.cache === "force-cache" &&
        options.credentials === "same-origin" &&
        options.redirect === "error",
    ),
    true,
  );
});

test("malformed required descriptors issue zero requests", async (t) => {
  const {
    REQUIRED_WORLD_ARTIFACT_LIMITS,
    fetchVerifiedRequiredWorldArtifacts,
  } = await loadingModule();
  const cases = [
    {
      name: "missing required ID",
      mutate(manifest) {
        manifest.artifacts = manifest.artifacts.filter(
          ({ id }) => id !== "semantic-scene",
        );
      },
    },
    {
      name: "duplicate required ID",
      mutate(manifest) {
        manifest.artifacts.push({ ...manifest.artifacts[0] });
      },
    },
    {
      name: "wrong media type",
      mutate(manifest) {
        manifest.artifacts[0].mediaType = "text/html";
      },
    },
    {
      name: "zero declared bytes",
      mutate(manifest) {
        manifest.artifacts[0].bytes = 0;
      },
    },
    {
      name: "oversized declared bytes",
      mutate(manifest) {
        manifest.artifacts[0].bytes =
          REQUIRED_WORLD_ARTIFACT_LIMITS.maximumBytes + 1;
      },
    },
    {
      name: "invalid digest",
      mutate(manifest) {
        manifest.artifacts[0].digest = "sha256:not-a-digest";
      },
    },
    {
      name: "URL digest mismatch",
      mutate(manifest) {
        manifest.artifacts[0].url = `objects/${"f".repeat(64)}.scene.json`;
      },
    },
    {
      name: "late absolute external URL",
      mutate(manifest) {
        const last = manifest.artifacts.at(-1);
        last.url = `https://attacker.invalid/${last.url}`;
      },
    },
    {
      name: "URL query",
      mutate(manifest) {
        manifest.artifacts[0].url += "?private=1";
      },
    },
    {
      name: "URL fragment",
      mutate(manifest) {
        manifest.artifacts[0].url += "#private";
      },
    },
    {
      name: "URL credentials",
      mutate(manifest) {
        manifest.artifacts[0].url = `https://reviewer:secret@vincity.test/${manifest.artifacts[0].url}`;
      },
    },
  ];

  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      const input = fixture();
      scenario.mutate(input.manifest);
      let fetchCount = 0;
      await assert.rejects(
        fetchVerifiedRequiredWorldArtifacts({
          manifest: input.manifest,
          manifestUrl: MANIFEST_URL,
          baseUrl: BASE_URL,
          cryptoImpl: webcrypto,
          fetchImpl: async () => {
            fetchCount += 1;
            throw new Error("A malformed descriptor reached the fetch port.");
          },
        }),
      );
      assert.equal(fetchCount, 0);
    });
  }
});

test("unsafe manifest addresses issue zero requests", async () => {
  const { fetchVerifiedRequiredWorldArtifacts } = await loadingModule();
  for (const manifestUrl of [
    "https://attacker.invalid/worlds/preview/manifest.json",
    `${MANIFEST_URL}?candidate=private`,
    `${MANIFEST_URL}#private`,
    "https://reviewer:secret@vincity.test/worlds/preview/manifest.json",
  ]) {
    let fetchCount = 0;
    await assert.rejects(
      fetchVerifiedRequiredWorldArtifacts({
        manifest: fixture().manifest,
        manifestUrl,
        baseUrl: BASE_URL,
        cryptoImpl: webcrypto,
        fetchImpl: async () => {
          fetchCount += 1;
          throw new Error("An unsafe manifest reached the fetch port.");
        },
      }),
      /same-origin pack manifest/,
    );
    assert.equal(fetchCount, 0);
  }
});

test("oversized and truncated responses fail within the declared allocation", async (t) => {
  const { fetchVerifiedRequiredWorldArtifacts } = await loadingModule();
  for (const scenario of [
    {
      name: "oversized response",
      bytesFor(bytes) {
        return Buffer.concat([bytes, Buffer.from("x")]);
      },
    },
    {
      name: "truncated response",
      bytesFor(bytes) {
        return bytes.subarray(0, bytes.length - 1);
      },
    },
  ]) {
    await t.test(scenario.name, async () => {
      const input = fixture();
      const firstUrl = new URL(input.manifest.artifacts[0].url, MANIFEST_URL)
        .href;
      await assert.rejects(
        fetchVerifiedRequiredWorldArtifacts({
          manifest: input.manifest,
          manifestUrl: MANIFEST_URL,
          baseUrl: BASE_URL,
          cryptoImpl: webcrypto,
          fetchImpl: async (url) => {
            const bytes = input.bytesByUrl.get(url);
            return new Response(
              url === firstUrl ? scenario.bytesFor(bytes) : bytes,
              { status: 200 },
            );
          },
        }),
        /byte-size check/,
      );
    });
  }
});
