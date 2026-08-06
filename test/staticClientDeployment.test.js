const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const VALID_WEB_MANIFEST = `${JSON.stringify(
  {
    name: "Vincity — Nha Trang",
    short_name: "Vincity",
    start_url: "./",
    scope: "./",
    display: "standalone",
  },
  null,
  2,
)}\n`;
const JAVASCRIPT_REFERENCE = "./assets/index-abcdefgh.js";
const STYLESHEET_REFERENCE = "./assets/vincity-abcdefgh.css";
const DEPLOYMENT_REVISION = "a".repeat(40);
const REQUIRED_SHELL_URLS = [
  "./",
  "./THIRD_PARTY_SOFTWARE_LICENSES.md",
  "./THIRD_PARTY_SOFTWARE_NOTICES.md",
  "./asset-manifest.json",
  JAVASCRIPT_REFERENCE,
  STYLESHEET_REFERENCE,
  "./index.html",
  "./manifest.webmanifest",
];

function writeFile(root, relativePath, contents) {
  const filename = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, contents);
}

function validIndex({
  scriptReference = JAVASCRIPT_REFERENCE,
  stylesheetReference = STYLESHEET_REFERENCE,
} = {}) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta name="vincity-deploy-revision" content="${DEPLOYMENT_REVISION}" />
    <link rel="manifest" href="./manifest.webmanifest" />
    <link rel="stylesheet" href="${stylesheetReference}" />
    <script type="module" src="${scriptReference}"></script>
  </head>
  <body><main id="app"></main></body>
</html>`;
}

function createStaticFixture(t) {
  const temporaryRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "vincity-static-client-test-"),
  );
  t.after(() => fs.rmSync(temporaryRoot, { force: true, recursive: true }));
  const outputRoot = path.join(temporaryRoot, "client");
  const sourceManifestPath = path.join(temporaryRoot, "source.webmanifest");
  fs.mkdirSync(outputRoot);
  fs.writeFileSync(sourceManifestPath, VALID_WEB_MANIFEST);
  writeFile(outputRoot, "index.html", validIndex());
  writeFile(outputRoot, "manifest.webmanifest", VALID_WEB_MANIFEST);
  writeFile(
    outputRoot,
    "asset-manifest.json",
    JSON.stringify({
      "index.html": {
        file: JAVASCRIPT_REFERENCE.slice(2),
        css: [STYLESHEET_REFERENCE.slice(2)],
        isEntry: true,
      },
    }),
  );
  writeFile(
    outputRoot,
    "sw.js",
    `const BUILT_SHELL_URLS = ${JSON.stringify(REQUIRED_SHELL_URLS)};\nconst BUILT_SHELL_VERSION = "0123456789abcdefabcd";`,
  );
  writeFile(outputRoot, JAVASCRIPT_REFERENCE.slice(2), "export {};\n");
  writeFile(outputRoot, STYLESHEET_REFERENCE.slice(2), "body {}\n");
  writeFile(outputRoot, "THIRD_PARTY_SOFTWARE_LICENSES.md", "# Licences\n");
  writeFile(outputRoot, "THIRD_PARTY_SOFTWARE_NOTICES.md", "# Notices\n");
  return { outputRoot, sourceManifestPath };
}

function response(url, body, status = 200) {
  const result = new Response(body, { status });
  Object.defineProperty(result, "url", { value: url.href });
  return result;
}

function deploymentFetch({ rawIndex = false, initialFailures = 0 } = {}) {
  let calls = 0;
  const worker = `const BUILT_SHELL_URLS = ${JSON.stringify(REQUIRED_SHELL_URLS)};\nconst BUILT_SHELL_VERSION = "0123456789abcdefabcd";`;
  const assetManifest = JSON.stringify({
    "index.html": {
      file: JAVASCRIPT_REFERENCE.slice(2),
      css: [STYLESHEET_REFERENCE.slice(2)],
      isEntry: true,
    },
  });
  const bodies = new Map([
    [
      "/vincity/",
      rawIndex
        ? '<script type="module" src="/src/client/app.mjs"></script>'
        : validIndex(),
    ],
    ["/vincity/manifest.webmanifest", VALID_WEB_MANIFEST],
    ["/vincity/sw.js", worker],
    ["/vincity/asset-manifest.json", assetManifest],
    ["/vincity/assets/index-abcdefgh.js", "export {};\n"],
    ["/vincity/assets/vincity-abcdefgh.css", "body {}\n"],
    [
      "/vincity/worlds/nha-trang-downtown-corridor-preview/manifest.json",
      JSON.stringify({
        releaseId: "nha-trang-downtown-v3",
        packId: "nha-trang-downtown-corridor-preview",
        artifacts: [{ id: "semantic" }],
      }),
    ],
  ]);
  return async (input) => {
    calls += 1;
    const url = new URL(input);
    if (calls <= initialFailures) return response(url, "missing", 404);
    const body = bodies.get(url.pathname);
    return body === undefined
      ? response(url, "missing", 404)
      : response(url, body);
  };
}

test("static client validator accepts a complete subpath-safe artifact", async (t) => {
  const { validateStaticClientOutput } =
    await import("../scripts/validate-static-client.mjs");
  const fixture = createStaticFixture(t);

  const result = validateStaticClientOutput(fixture);

  assert.equal(result.javascriptEntry, JAVASCRIPT_REFERENCE);
  assert.equal(result.shellFileCount, REQUIRED_SHELL_URLS.length);
  assert.equal(result.assetFileCount, 2);
  assert.equal(result.deploymentRevision, DEPLOYMENT_REVISION);
});

test("static client validator rejects a missing or changed web manifest", async (t) => {
  const { validateStaticClientOutput } =
    await import("../scripts/validate-static-client.mjs");
  const fixture = createStaticFixture(t);
  fs.rmSync(path.join(fixture.outputRoot, "manifest.webmanifest"));
  assert.throws(
    () => validateStaticClientOutput(fixture),
    /manifest\.webmanifest/,
  );

  writeFile(
    fixture.outputRoot,
    "manifest.webmanifest",
    VALID_WEB_MANIFEST.replace('"scope": "./"', '"scope": "/"'),
  );
  assert.throws(
    () => validateStaticClientOutput(fixture),
    /does not match the reviewed source manifest/,
  );
});

test("static client validator rejects raw source HTML and root-absolute assets", async (t) => {
  const { validateStaticClientOutput } =
    await import("../scripts/validate-static-client.mjs");
  const fixture = createStaticFixture(t);
  writeFile(
    fixture.outputRoot,
    "index.html",
    '<link rel="manifest" href="./manifest.webmanifest"><script type="module" src="/src/client/app.mjs"></script>',
  );
  assert.throws(
    () => validateStaticClientOutput(fixture),
    /raw \/src\/client\/app\.mjs/,
  );

  writeFile(
    fixture.outputRoot,
    "index.html",
    validIndex({ stylesheetReference: "/assets/vincity-abcdefgh.css" }),
  );
  assert.throws(
    () => validateStaticClientOutput(fixture),
    /breaks the deployment base path/,
  );
});

test("static client validator checks every service-worker shell file", async (t) => {
  const { validateStaticClientOutput } =
    await import("../scripts/validate-static-client.mjs");
  const fixture = createStaticFixture(t);
  fs.rmSync(path.join(fixture.outputRoot, STYLESHEET_REFERENCE.slice(2)));

  assert.throws(
    () => validateStaticClientOutput(fixture),
    /vincity-abcdefgh\.css|ENOENT/,
  );
});

test("static client validator requires emitted assets in the worker closure", async (t) => {
  const { validateStaticClientOutput } =
    await import("../scripts/validate-static-client.mjs");
  const fixture = createStaticFixture(t);
  writeFile(
    fixture.outputRoot,
    "sw.js",
    `const BUILT_SHELL_URLS = ${JSON.stringify(
      REQUIRED_SHELL_URLS.filter(
        (reference) => reference !== JAVASCRIPT_REFERENCE,
      ),
    )};\nconst BUILT_SHELL_VERSION = "0123456789abcdefabcd";`,
  );

  assert.throws(
    () => validateStaticClientOutput(fixture),
    /missing emitted asset.*index-abcdefgh\.js/,
  );
});

test("Pages smoke validates the deployed PWA and current world entry", async () => {
  const { inspectPagesDeployment } =
    await import("../scripts/verify-pages-deployment.mjs");

  const result = await inspectPagesDeployment({
    baseUrl: "https://bruca.github.io/vincity/",
    fetchImpl: deploymentFetch(),
    revision: DEPLOYMENT_REVISION,
  });

  assert.equal(result.baseUrl, "https://bruca.github.io/vincity/");
  assert.equal(result.javascriptEntry, JAVASCRIPT_REFERENCE);
});

test("Pages smoke rejects the repository source index", async () => {
  const { inspectPagesDeployment } =
    await import("../scripts/verify-pages-deployment.mjs");

  await assert.rejects(
    inspectPagesDeployment({
      baseUrl: "https://bruca.github.io/vincity/",
      fetchImpl: deploymentFetch({ rawIndex: true }),
      revision: DEPLOYMENT_REVISION,
    }),
    /raw \/src\/client\/app\.mjs/,
  );
});

test("Pages smoke rejects a deployment from a different revision", async () => {
  const { inspectPagesDeployment } =
    await import("../scripts/verify-pages-deployment.mjs");

  await assert.rejects(
    inspectPagesDeployment({
      baseUrl: "https://bruca.github.io/vincity/",
      fetchImpl: deploymentFetch(),
      revision: "b".repeat(40),
    }),
    /revision.*does not match/,
  );
});

test("Pages smoke retries a bounded transient deployment miss", async () => {
  const { verifyPagesDeployment } =
    await import("../scripts/verify-pages-deployment.mjs");
  const warnings = [];

  const result = await verifyPagesDeployment({
    baseUrl: "https://bruca.github.io/vincity/",
    fetchImpl: deploymentFetch({ initialFailures: 1 }),
    revision: DEPLOYMENT_REVISION,
    attempts: 2,
    retryDelayMs: 0,
    logger: {
      warn(message) {
        warnings.push(message);
      },
    },
  });

  assert.equal(result.javascriptEntry, JAVASCRIPT_REFERENCE);
  assert.equal(warnings.length, 1);
});
