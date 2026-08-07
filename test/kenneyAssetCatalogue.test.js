const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const BASE_URL = "https://vincity.test/game/";
const PUBLIC_ROOT = path.resolve(__dirname, "../src/client/public");

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function catalogueModule() {
  return import("../src/client/kenneyAssetCatalogue.mjs");
}

function registryFile(declaration) {
  return path.join(
    PUBLIC_ROOT,
    declaration.rootPath.slice("./".length),
    declaration.registryPath,
  );
}

function registryUrl(declaration) {
  return new URL(`${declaration.rootPath}${declaration.registryPath}`, BASE_URL)
    .href;
}

function responseWithUrl(bytes, url = "", headers = undefined) {
  const response = new Response(bytes, { status: 200, headers });
  if (!url) return response;
  return {
    ok: response.ok,
    status: response.status,
    headers: response.headers,
    body: response.body,
    url,
  };
}

function fixtureDeclaration(registry, namespace = "fixture") {
  const bytes = Buffer.from(JSON.stringify(registry), "utf8");
  return {
    bytes,
    declaration: {
      namespace,
      rootPath: `./vendor/kenney/${namespace}/`,
      registryPath: "asset-registry.json",
      registryId: registry.registryId,
      mediaType: "application/json",
      bytes: bytes.byteLength,
      sha256: sha256(bytes),
    },
  };
}

async function loadFixture(registry) {
  const { loadVerifiedKenneyAssetCatalogue } = await catalogueModule();
  const fixture = fixtureDeclaration(registry);
  return loadVerifiedKenneyAssetCatalogue({
    baseUrl: BASE_URL,
    cryptoImpl: webcrypto,
    registryDeclarations: [fixture.declaration],
    fetchImpl: async (url, options) => {
      assert.equal(url, registryUrl(fixture.declaration));
      assert.deepEqual(options, {
        cache: "no-cache",
        credentials: "same-origin",
        redirect: "error",
      });
      return responseWithUrl(fixture.bytes);
    },
  });
}

test("the runtime catalogue verifies and namespaces all pinned Kenney registries", async () => {
  const { loadVerifiedKenneyAssetCatalogue, PINNED_KENNEY_REGISTRIES } =
    await catalogueModule();
  const bytesByUrl = new Map();
  for (const declaration of PINNED_KENNEY_REGISTRIES) {
    const bytes = fs.readFileSync(registryFile(declaration));
    assert.equal(bytes.byteLength, declaration.bytes);
    assert.equal(sha256(bytes), declaration.sha256);
    bytesByUrl.set(registryUrl(declaration), bytes);
  }

  const calls = [];
  const catalogue = await loadVerifiedKenneyAssetCatalogue({
    baseUrl: BASE_URL,
    cryptoImpl: webcrypto,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return responseWithUrl(bytesByUrl.get(url));
    },
  });

  assert.equal(catalogue.schemaVersion, 1);
  assert.equal(catalogue.idConvention, "namespace:sourceAssetId");
  assert.equal(catalogue.registries.length, 12);
  assert.equal(catalogue.assets.length, 126);
  assert.equal(
    catalogue.assets.filter(
      ({ mediaType }) => mediaType === "model/gltf-binary",
    ).length,
    105,
  );
  assert.equal(
    catalogue.assets.filter(({ mediaType }) => mediaType === "image/png")
      .length,
    21,
  );
  assert.deepEqual(
    catalogue.registries.map(({ namespace }) => namespace),
    [
      "starter",
      "commercial",
      "industrial",
      "suburban",
      "roads",
      "cars",
      "modular",
      "retro",
      "nature",
      "skybox",
      "pets",
      "characters",
    ],
  );
  assert.deepEqual(catalogue.assetsById["skybox:skybox-day"].pixelDimensions, {
    width: 4_096,
    height: 2_048,
    bitDepth: 8,
    colorType: "indexed",
  });
  assert.deepEqual(catalogue.assetsById["pets:animal-dog"].dependencies, [
    "pets:colormap",
  ]);
  assert.deepEqual(catalogue.assetsById["cars:sedan"].dependencies, [
    "cars:colormap",
  ]);
  assert.deepEqual(catalogue.assetsById["cars:kart-oobi"].dependencies, [
    "cars:colormap",
  ]);
  assert.deepEqual(catalogue.assetsById["characters:variant-a"].dependencies, [
    "characters:colormap",
  ]);
  assert.deepEqual(
    catalogue.assetsById["commercial:commercial-building-i"].dependencies,
    ["commercial:commercial-colormap"],
  );
  assert.deepEqual(
    catalogue.boundsById["industrial:industrial-building-a"],
    catalogue.assetsById["industrial:industrial-building-a"].bounds,
  );
  assert.equal(catalogue.boundsById["starter:colormap"], null);
  assert.equal(
    catalogue.assetsById["roads:road-straight"].sourceAssetId,
    "road-straight",
  );
  assert.notEqual(
    catalogue.assetsById["roads:road-straight"],
    catalogue.assetsById["starter:road-straight"],
  );
  assert.equal(catalogue.aliasesById["road-straight"], "starter:road-straight");
  assert.equal(
    catalogue.assetsById["starter:building-small-a"].url,
    "https://vincity.test/game/vendor/kenney/starter-kit-city-builder/models/building-small-a.glb",
  );
  assert.equal(
    calls.every(
      ({ url, options }) =>
        url.startsWith("https://vincity.test/game/vendor/kenney/") &&
        options.cache === "no-cache" &&
        options.credentials === "same-origin" &&
        options.redirect === "error",
    ),
    true,
  );

  const model = catalogue.assetsById["commercial:commercial-building-i"];
  assert.equal(Object.isFrozen(catalogue), true);
  assert.equal(Object.isFrozen(catalogue.assets), true);
  assert.equal(Object.isFrozen(catalogue.assetsById), true);
  assert.equal(Object.isFrozen(catalogue.aliasesById), true);
  assert.equal(Object.isFrozen(model), true);
  assert.equal(Object.isFrozen(model.dependencies), true);
  assert.equal(Object.isFrozen(model.bounds), true);
  assert.equal(Object.isFrozen(model.bounds.min), true);
});

test("registry bytes are bounded and hashed before JSON parsing", async (t) => {
  const { loadVerifiedKenneyAssetCatalogue, PINNED_KENNEY_REGISTRIES } =
    await catalogueModule();
  const declaration = PINNED_KENNEY_REGISTRIES[0];
  const original = fs.readFileSync(registryFile(declaration));

  await t.test("same-size tampering", async () => {
    const tampered = Buffer.from(original);
    tampered[tampered.length - 1] =
      tampered[tampered.length - 1] === 0x0a ? 0x20 : 0x0a;
    await assert.rejects(
      loadVerifiedKenneyAssetCatalogue({
        baseUrl: BASE_URL,
        cryptoImpl: webcrypto,
        registryDeclarations: [declaration],
        fetchImpl: async () => responseWithUrl(tampered),
      }),
      /failed its SHA-256 check/,
    );
  });

  await t.test(
    "compressed transfer length describes encoded bytes",
    async () => {
      const catalogue = await loadVerifiedKenneyAssetCatalogue({
        baseUrl: BASE_URL,
        cryptoImpl: webcrypto,
        registryDeclarations: [declaration],
        fetchImpl: async () =>
          responseWithUrl(original, "", {
            "content-encoding": "gzip",
            "content-length": "2513",
          }),
      });

      assert.equal(catalogue.registries[0].registryId, declaration.registryId);
    },
  );

  await t.test(
    "decoded bytes remain valid when a cache strips encoding metadata",
    async () => {
      const catalogue = await loadVerifiedKenneyAssetCatalogue({
        baseUrl: BASE_URL,
        cryptoImpl: webcrypto,
        registryDeclarations: [declaration],
        fetchImpl: async () =>
          responseWithUrl(original, "", {
            "content-length": "2513",
          }),
      });

      assert.equal(catalogue.registries[0].registryId, declaration.registryId);
    },
  );

  for (const scenario of [
    {
      name: "truncated stream",
      bytes: original.subarray(0, original.length - 1),
    },
    {
      name: "oversized stream",
      bytes: Buffer.concat([original, Buffer.from("x")]),
    },
  ]) {
    await t.test(scenario.name, async () => {
      await assert.rejects(
        loadVerifiedKenneyAssetCatalogue({
          baseUrl: BASE_URL,
          cryptoImpl: webcrypto,
          registryDeclarations: [declaration],
          fetchImpl: async () => responseWithUrl(scenario.bytes),
        }),
        /failed its byte-size check/,
      );
    });
  }

  await t.test("hash-valid invalid JSON", async () => {
    const bytes = Buffer.from("{not-json", "utf8");
    const invalidDeclaration = {
      ...declaration,
      bytes: bytes.byteLength,
      sha256: sha256(bytes),
    };
    await assert.rejects(
      loadVerifiedKenneyAssetCatalogue({
        baseUrl: BASE_URL,
        cryptoImpl: webcrypto,
        registryDeclarations: [invalidDeclaration],
        fetchImpl: async () => responseWithUrl(bytes),
      }),
      /not valid UTF-8 JSON/,
    );
  });
});

test("registry integrity bypasses one stale service-worker response and remains fail-closed", async (t) => {
  const { loadVerifiedKenneyAssetCatalogue, PINNED_KENNEY_REGISTRIES } =
    await catalogueModule();
  const declaration = PINNED_KENNEY_REGISTRIES[0];
  const current = fs.readFileSync(registryFile(declaration));
  const sameSizeTampering = Buffer.from(current);
  sameSizeTampering[sameSizeTampering.length - 1] ^= 1;

  for (const scenario of [
    {
      name: "truncated cached bytes",
      stale: current.subarray(0, current.length - 1),
    },
    { name: "same-size cached tampering", stale: sameSizeTampering },
  ]) {
    await t.test(scenario.name, async () => {
      const requests = [];
      const catalogue = await loadVerifiedKenneyAssetCatalogue({
        baseUrl: BASE_URL,
        cryptoImpl: webcrypto,
        registryDeclarations: [declaration],
        fetchImpl: async (url, options) => {
          requests.push({ url, options });
          return responseWithUrl(
            requests.length === 1 ? scenario.stale : current,
          );
        },
      });

      assert.equal(catalogue.registries[0].registryId, declaration.registryId);
      assert.deepEqual(
        requests.map(({ options }) => options),
        [
          {
            cache: "no-cache",
            credentials: "same-origin",
            redirect: "error",
          },
          {
            cache: "no-store",
            credentials: "same-origin",
            redirect: "error",
          },
        ],
      );
    });
  }

  await t.test("two invalid responses", async () => {
    let requestCount = 0;
    await assert.rejects(
      loadVerifiedKenneyAssetCatalogue({
        baseUrl: BASE_URL,
        cryptoImpl: webcrypto,
        registryDeclarations: [declaration],
        fetchImpl: async () => {
          requestCount += 1;
          return responseWithUrl(
            requestCount === 1
              ? current.subarray(0, current.length - 1)
              : sameSizeTampering,
          );
        },
      }),
      /failed its SHA-256 check/,
    );
    assert.equal(requestCount, 2);
  });

  await t.test("HTTP failure is not retried", async () => {
    let requestCount = 0;
    await assert.rejects(
      loadVerifiedKenneyAssetCatalogue({
        baseUrl: BASE_URL,
        cryptoImpl: webcrypto,
        registryDeclarations: [declaration],
        fetchImpl: async () => {
          requestCount += 1;
          return new Response(null, { status: 503 });
        },
      }),
      /returned 503/,
    );
    assert.equal(requestCount, 1);
  });
});

test("registry and asset addresses cannot escape the application origin", async (t) => {
  const { loadVerifiedKenneyAssetCatalogue, PINNED_KENNEY_REGISTRIES } =
    await catalogueModule();
  const valid = structuredClone(PINNED_KENNEY_REGISTRIES[0]);
  const declarationCases = [
    {
      name: "external kit root",
      mutate(value) {
        value.rootPath = "https://attacker.invalid/kit/";
      },
    },
    {
      name: "parent traversal kit root",
      mutate(value) {
        value.rootPath = "../outside/";
      },
    },
    {
      name: "encoded path",
      mutate(value) {
        value.registryPath = "%2e%2e/asset-registry.json";
      },
    },
    {
      name: "query-bearing registry",
      mutate(value) {
        value.registryPath = "asset-registry.json?latest=true";
      },
    },
  ];

  for (const scenario of declarationCases) {
    await t.test(scenario.name, async () => {
      const declaration = structuredClone(valid);
      scenario.mutate(declaration);
      let fetchCount = 0;
      await assert.rejects(
        loadVerifiedKenneyAssetCatalogue({
          baseUrl: BASE_URL,
          cryptoImpl: webcrypto,
          registryDeclarations: [declaration],
          fetchImpl: async () => {
            fetchCount += 1;
            throw new Error("An unsafe declaration reached the fetch port.");
          },
        }),
        /safe relative path|same-origin|escaped/,
      );
      assert.equal(fetchCount, 0);
    });
  }

  await t.test("credential-bearing application URL", async () => {
    let fetchCount = 0;
    await assert.rejects(
      loadVerifiedKenneyAssetCatalogue({
        baseUrl: "https://player:secret@vincity.test/game/",
        cryptoImpl: webcrypto,
        registryDeclarations: [valid],
        fetchImpl: async () => {
          fetchCount += 1;
        },
      }),
      /credential-free HTTP base URL/,
    );
    assert.equal(fetchCount, 0);
  });

  await t.test("redirected registry response", async () => {
    const bytes = fs.readFileSync(registryFile(valid));
    await assert.rejects(
      loadVerifiedKenneyAssetCatalogue({
        baseUrl: BASE_URL,
        cryptoImpl: webcrypto,
        registryDeclarations: [valid],
        fetchImpl: async () =>
          responseWithUrl(bytes, "https://attacker.invalid/registry.json"),
      }),
      /redirected from its pinned URL/,
    );
  });
});

test("verified registries reject duplicate IDs, unsafe paths, and incompatible descriptors", async (t) => {
  const { PINNED_KENNEY_REGISTRIES } = await catalogueModule();
  const sourceRegistry = JSON.parse(
    fs.readFileSync(registryFile(PINNED_KENNEY_REGISTRIES[0]), "utf8"),
  );
  const cases = [
    {
      name: "duplicate asset ID",
      pattern: /repeats asset ID/,
      mutate(registry) {
        registry.assets[1].id = registry.assets[0].id;
      },
    },
    {
      name: "duplicate asset path",
      pattern: /repeats asset path/,
      mutate(registry) {
        registry.assets[1].path = registry.assets[0].path;
      },
    },
    {
      name: "traversal asset path",
      pattern: /safe relative path/,
      mutate(registry) {
        registry.assets[0].path = "../building.glb";
      },
    },
    {
      name: "external asset path",
      pattern: /safe relative path/,
      mutate(registry) {
        registry.assets[0].path = "https://attacker.invalid/building.glb";
      },
    },
    {
      name: "unsupported media type",
      pattern: /invalid runtime descriptor/,
      mutate(registry) {
        registry.assets[0].mediaType = "text/html";
      },
    },
    {
      name: "missing dependency",
      pattern: /missing or incompatible dependency/,
      mutate(registry) {
        registry.assets[0].dependencies = ["missing-texture"];
      },
    },
    {
      name: "model dependency",
      pattern: /missing or incompatible dependency/,
      mutate(registry) {
        registry.assets[0].dependencies = [registry.assets[1].id];
      },
    },
    {
      name: "malformed bounds",
      pattern: /malformed model-local bounds/,
      mutate(registry) {
        registry.assets[0].bounds.max[0] = registry.assets[0].bounds.min[0];
      },
    },
  ];

  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      const registry = structuredClone(sourceRegistry);
      scenario.mutate(registry);
      await assert.rejects(loadFixture(registry), scenario.pattern);
    });
  }
});

test("duplicate registry namespaces and IDs fail before any request", async (t) => {
  const { loadVerifiedKenneyAssetCatalogue, PINNED_KENNEY_REGISTRIES } =
    await catalogueModule();
  for (const field of ["namespace", "registryId", "rootPath"]) {
    await t.test(field, async () => {
      const declarations = structuredClone(
        PINNED_KENNEY_REGISTRIES.slice(0, 2),
      );
      declarations[1][field] = declarations[0][field];
      let fetchCount = 0;
      await assert.rejects(
        loadVerifiedKenneyAssetCatalogue({
          baseUrl: BASE_URL,
          cryptoImpl: webcrypto,
          registryDeclarations: declarations,
          fetchImpl: async () => {
            fetchCount += 1;
          },
        }),
        /duplicated/,
      );
      assert.equal(fetchCount, 0);
    });
  }
});
