const test = require("node:test");
const assert = require("node:assert/strict");

async function policyModule() {
  return import("../src/client/developmentBrowserCachePolicy.mjs");
}

test("development clients clear app caches while production builds retain offline registration", async () => {
  const { resolveBrowserCacheStartupAction } = await policyModule();

  assert.equal(
    resolveBrowserCacheStartupAction({
      isViteDevelopment: true,
      isCuratorReview: false,
    }),
    "clear-development",
  );
  assert.equal(
    resolveBrowserCacheStartupAction({
      isViteDevelopment: false,
      isOptimizedDevelopmentPreview: true,
      isCuratorReview: false,
    }),
    "clear-development",
  );
  assert.equal(
    resolveBrowserCacheStartupAction({
      isViteDevelopment: false,
      isOptimizedDevelopmentPreview: false,
      isCuratorReview: false,
    }),
    "register-offline-shell",
  );
  assert.equal(
    resolveBrowserCacheStartupAction({
      isViteDevelopment: true,
      isCuratorReview: true,
    }),
    "none",
  );
  assert.equal(
    resolveBrowserCacheStartupAction({
      isViteDevelopment: false,
      isOptimizedDevelopmentPreview: true,
      isCuratorReview: true,
    }),
    "none",
  );
});

test("development cleanup selects only versioned Vincity shell and runtime caches", async () => {
  const { selectVincityApplicationCacheNames } = await policyModule();

  assert.deepEqual(
    selectVincityApplicationCacheNames([
      "vincity-shell-v1",
      "vincity-runtime-v1",
      "vincity-shell-v2-development",
      "vincity-runtime-v12-a1b2c3",
      "vincity-shell-v2-development",
      "vincity-world-pack-v1-ready",
      "vincity-world-pack-v1-partial",
      "vincity-shell",
      "vincity-runtime-v0",
      "another-app-cache",
      null,
    ]),
    [
      "vincity-shell-v1",
      "vincity-runtime-v1",
      "vincity-shell-v2-development",
      "vincity-runtime-v12-a1b2c3",
    ],
  );
});

test("development cleanup selects only the Vincity worker controlling this page", async () => {
  const { selectVincityServiceWorkerRegistrations } = await policyModule();
  const worker = (scriptURL) => ({ scriptURL });
  const registrations = [
    {
      scope: "https://vincity.test/game/",
      active: worker("https://vincity.test/game/sw.js?old-build"),
    },
    {
      scope: "https://vincity.test/game/",
      active: worker("https://vincity.test/game/other-worker.js"),
    },
    {
      scope: "https://vincity.test/admin/",
      active: worker("https://vincity.test/admin/sw.js"),
    },
    {
      scope: "https://other.test/game/",
      active: worker("https://other.test/game/sw.js"),
    },
    { scope: "not a URL", active: worker("not a URL") },
  ];

  assert.deepEqual(
    selectVincityServiceWorkerRegistrations(
      registrations,
      "https://vincity.test/game/?world=northwest",
    ),
    [registrations[0]],
  );
  assert.deepEqual(
    selectVincityServiceWorkerRegistrations(registrations, "not a URL"),
    [],
  );
});

test("Vite development refuses to move Vincity to a different port", async () => {
  const viteConfig = await import("../vite.config.mjs");
  const resolved = viteConfig.default({
    command: "serve",
    mode: "development-preview",
  });

  assert.equal(resolved.server.strictPort, true);
});
