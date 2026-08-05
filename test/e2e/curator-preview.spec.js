const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

const projectRoot = path.resolve(__dirname, "../..");
const packRoot = path.join(
  projectRoot,
  "data/generated/curator-preview/public/worlds/nha-trang-downtown-northwest-preview",
);
const SOLO_SAVE_KEY = "vincity.solo-realm.save.v1";
const CONTROL_SETTINGS_KEY = "vincity.controls.v1";
const MANIFEST_ROUTE =
  "**/worlds/nha-trang-downtown-northwest-preview/manifest.json";

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readCuratorClosure() {
  const manifestPath = path.join(packRoot, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      "Stage one redacted v2 candidate with world:stage:curator-preview before running the curator-review E2E suite.",
    );
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const catalogueDescriptor = manifest.artifacts.find(
    ({ id }) => id === manifest.curatorVisualPreview?.catalogueArtifactId,
  );
  const catalogue = JSON.parse(
    fs.readFileSync(path.join(packRoot, catalogueDescriptor.url), "utf8"),
  );
  const catalogueBytes = fs.readFileSync(
    path.join(packRoot, catalogueDescriptor.url),
  );
  const entry = catalogue.entries[0];
  const model = manifest.artifacts.find(({ id }) => id === entry.artifactId);
  const inspection = manifest.artifacts.find(
    ({ id }) => id === entry.inspectionArtifactId,
  );
  return {
    catalogue,
    catalogueBytes,
    catalogueDescriptor,
    entry,
    inspection,
    manifest,
    model,
  };
}

function requireCuratorProject(testInfo) {
  test.skip(
    testInfo.project.name !== "curator-chromium",
    "The isolated curator closure is exercised by test:e2e:curator-review.",
  );
}

async function installCapabilityAudit(page) {
  await page.addInitScript(
    ({ controlSettingsKey, soloSaveKey }) => {
      window.localStorage.setItem(soloSaveKey, "curator-review-sentinel");
      const audit = {
        storage: [],
        indexedDbOpen: [],
        cacheApi: [],
        serviceWorkerRegister: [],
        creatorApi: [],
        playerApi: [],
        hookFailures: [],
      };
      Object.defineProperty(window, "__vincityCuratorCapabilityAudit", {
        value: audit,
      });

      function replaceMethod(target, name, record) {
        const original = target?.[name];
        if (typeof original !== "function") return;
        const replacement = function auditedMethod(...args) {
          record(...args);
          return Reflect.apply(original, this, args);
        };
        try {
          Object.defineProperty(target, name, {
            configurable: true,
            writable: true,
            value: replacement,
          });
          if (target[name] !== replacement) audit.hookFailures.push(name);
        } catch {
          audit.hookFailures.push(name);
        }
      }

      for (const method of ["getItem", "setItem", "removeItem"]) {
        replaceMethod(Storage.prototype, method, (key) => {
          audit.storage.push({ method, key: String(key) });
        });
      }
      if (window.indexedDB) {
        replaceMethod(
          Object.getPrototypeOf(window.indexedDB),
          "open",
          (name) => {
            audit.indexedDbOpen.push(String(name));
          },
        );
      }
      if (window.caches) {
        const cachePrototype = Object.getPrototypeOf(window.caches);
        for (const method of ["open", "match", "has", "delete", "keys"]) {
          replaceMethod(cachePrototype, method, () => {
            audit.cacheApi.push(method);
          });
        }
      }
      if ("serviceWorker" in navigator) {
        replaceMethod(
          Object.getPrototypeOf(navigator.serviceWorker),
          "register",
          (url) => audit.serviceWorkerRegister.push(String(url)),
        );
      }
      replaceMethod(window, "fetch", (input) => {
        const rawUrl = input instanceof Request ? input.url : String(input);
        const pathname = new URL(rawUrl, window.location.href).pathname;
        if (pathname.startsWith("/api/v1/creator")) {
          audit.creatorApi.push(pathname);
        }
        if (pathname === "/api/v1/player-state") {
          audit.playerApi.push(pathname);
        }
      });

      // Control bindings are local UI settings, not realm state. They are the
      // only localStorage key this isolated mode is permitted to touch.
      Object.defineProperty(window, "__vincityAllowedCuratorStorageKey", {
        value: controlSettingsKey,
      });
    },
    {
      controlSettingsKey: CONTROL_SETTINGS_KEY,
      soloSaveKey: SOLO_SAVE_KEY,
    },
  );
}

function recordRequests(page) {
  const urls = [];
  page.on("request", (request) => urls.push(request.url()));
  return Object.freeze({
    urls,
    count(pathSuffix) {
      return urls.filter((url) => new URL(url).pathname.endsWith(pathSuffix))
        .length;
    },
  });
}

async function expectNoForbiddenCapabilities(page) {
  const audit = await page.evaluate(
    (soloSaveKey) => ({
      ...window.__vincityCuratorCapabilityAudit,
      soloSaveValue: localStorage[soloSaveKey],
    }),
    SOLO_SAVE_KEY,
  );
  expect(audit.hookFailures).toEqual([]);
  expect(audit.indexedDbOpen).toEqual([]);
  expect(audit.cacheApi).toEqual([]);
  expect(audit.serviceWorkerRegister).toEqual([]);
  expect(audit.creatorApi).toEqual([]);
  expect(audit.playerApi).toEqual([]);
  expect(audit.storage.filter(({ key }) => key === SOLO_SAVE_KEY)).toEqual([]);
  expect(audit.storage.every(({ key }) => key === CONTROL_SETTINGS_KEY)).toBe(
    true,
  );
  expect(audit.soloSaveValue).toBe("curator-review-sentinel");
}

async function expectCuratorStartupFailure(page, closure, requests, message) {
  await page.goto("./?world=downtown");
  const world = page.locator("#world");
  const canvas = page.locator("#world-canvas");
  await expect(world).toHaveAttribute("data-world-state", "error", {
    timeout: 20_000,
  });
  await expect(world).toHaveAttribute("aria-busy", "false");
  await expect(page.locator("#status")).toContainText("3D world unavailable");
  await expect(page.locator("#status")).toContainText(message);
  await expect(canvas).toHaveAttribute("data-curator-visual-state", "error");
  await expect(page.locator("#curator-preview-button")).toBeHidden();
  expect(requests.count(`/${closure.inspection.url}`)).toBe(0);
  expect(requests.count(`/${closure.model.url}`)).toBe(0);
  await expectNoForbiddenCapabilities(page);
}

test("curator review stays ephemeral and fetches the model only after Preview", async ({
  page,
}, testInfo) => {
  requireCuratorProject(testInfo);
  const closure = readCuratorClosure();
  const requests = recordRequests(page);
  await installCapabilityAudit(page);

  await page.goto("./?world=downtown");
  const world = page.locator("#world");
  const canvas = page.locator("#world-canvas");
  await expect(world).toHaveAttribute("data-world-state", "ready", {
    timeout: 20_000,
  });
  await expect(world).toHaveAttribute(
    "data-world-release-id",
    "nha-trang-core-v2",
  );
  await expect(world).toHaveAttribute(
    "data-world-pack-id",
    "nha-trang-downtown-northwest-preview",
  );
  await expect(world).toHaveAttribute(
    "data-world-persistence",
    "curator-session",
  );
  await expect(page.locator("#offline-pack-button")).toBeHidden();
  await expect(page.locator("#building-info-button")).toHaveCount(0);
  await expect(page.locator("#development-world-selector")).toHaveCount(0);
  await expect(canvas).toHaveAttribute("data-curator-visual-state", "ready");

  const modelPath = `/${closure.model.url}`;
  const inspectionPath = `/${closure.inspection.url}`;
  expect(requests.count(modelPath)).toBe(0);
  expect(requests.count(inspectionPath)).toBe(0);

  await page.getByRole("button", { name: "Inspect pending visual" }).click();
  const dialog = page.getByRole("dialog", { name: "Pending building visual" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("privacy, rights, and similarity");
  await expect(dialog).toContainText("Pending and not published");
  await expect(dialog).toContainText("© Grab and KartaView Contributors");
  await expect(
    dialog.getByRole("link", { name: "CC BY-SA 4.0" }),
  ).toHaveAttribute("href", "https://creativecommons.org/licenses/by-sa/4.0/");
  await expect(dialog).toContainText(
    "colours muted and private metadata redacted",
  );
  expect(requests.count(modelPath)).toBe(0);
  expect(requests.count(inspectionPath)).toBe(0);

  await dialog.getByRole("button", { name: "Preview candidate" }).click();
  await expect(canvas).toHaveAttribute("data-curator-visual-state", "visible", {
    timeout: 15_000,
  });
  await expect(dialog.locator("#curator-preview-status")).toContainText(
    "inspection only",
  );
  expect(requests.count(inspectionPath)).toBe(1);
  expect(requests.count(modelPath)).toBe(1);

  const accessibility = await new AxeBuilder({ page })
    .include("#curator-preview-dialog")
    .analyze();
  expect(accessibility.violations).toEqual([]);

  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(canvas).toHaveAttribute("data-curator-visual-state", "ready");
  await expectNoForbiddenCapabilities(page);
  expect(
    await page.evaluate(async () =>
      "serviceWorker" in navigator
        ? (await navigator.serviceWorker.getRegistrations()).length
        : 0,
    ),
  ).toBe(0);
  expect(
    requests.urls.filter((url) => url.includes("/api/v1/player-state")),
  ).toEqual([]);
});

test("curator review fails visibly when the catalogue descriptor is missing", async ({
  page,
}, testInfo) => {
  requireCuratorProject(testInfo);
  const closure = readCuratorClosure();
  const requests = recordRequests(page);
  await installCapabilityAudit(page);
  const manifest = structuredClone(closure.manifest);
  manifest.artifacts = manifest.artifacts.filter(
    ({ id }) => id !== closure.catalogueDescriptor.id,
  );
  await page.route(MANIFEST_ROUTE, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(manifest),
    }),
  );

  await expectCuratorStartupFailure(
    page,
    closure,
    requests,
    "exactly one curator-visual-catalogue artifact",
  );
  expect(requests.count(`/${closure.catalogueDescriptor.url}`)).toBe(0);
});

test("curator review fails visibly when the catalogue request fails", async ({
  page,
}, testInfo) => {
  requireCuratorProject(testInfo);
  const closure = readCuratorClosure();
  const requests = recordRequests(page);
  await installCapabilityAudit(page);
  await page.route(`**/${closure.catalogueDescriptor.url}`, (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/problem+json",
      body: JSON.stringify({ title: "Unavailable" }),
    }),
  );

  await expectCuratorStartupFailure(
    page,
    closure,
    requests,
    "curator-visual-catalogue returned 503",
  );
  expect(requests.count(`/${closure.catalogueDescriptor.url}`)).toBe(1);
});

test("curator review fails visibly when the catalogue hash changes", async ({
  page,
}, testInfo) => {
  requireCuratorProject(testInfo);
  const closure = readCuratorClosure();
  const requests = recordRequests(page);
  await installCapabilityAudit(page);
  const changedBytes = Buffer.from(closure.catalogueBytes);
  const pendingOffset = changedBytes.indexOf(Buffer.from('"pending"'));
  if (pendingOffset < 0)
    throw new Error("Curator fixture is missing pending state.");
  changedBytes[pendingOffset + 1] = "P".charCodeAt(0);
  await page.route(`**/${closure.catalogueDescriptor.url}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: changedBytes,
    }),
  );

  await expectCuratorStartupFailure(
    page,
    closure,
    requests,
    "failed its SHA-256 check",
  );
  expect(requests.count(`/${closure.catalogueDescriptor.url}`)).toBe(1);
});

test("curator review fails visibly when a hash-valid catalogue has an unsupported shape", async ({
  page,
}, testInfo) => {
  requireCuratorProject(testInfo);
  const closure = readCuratorClosure();
  const requests = recordRequests(page);
  await installCapabilityAudit(page);
  const changedCatalogue = structuredClone(closure.catalogue);
  changedCatalogue.unexpectedAuthority = "none";
  const changedBytes = Buffer.from(
    `${JSON.stringify(changedCatalogue, null, 2)}\n`,
    "utf8",
  );
  const digest = sha256(changedBytes);
  const changedDescriptor = {
    ...closure.catalogueDescriptor,
    digest: `sha256:${digest}`,
    bytes: changedBytes.byteLength,
    url: `objects/${digest}.curator-catalogue.json`,
  };
  const changedManifest = structuredClone(closure.manifest);
  changedManifest.artifacts = changedManifest.artifacts.map((artifact) =>
    artifact.id === changedDescriptor.id ? changedDescriptor : artifact,
  );
  await page.route(MANIFEST_ROUTE, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(changedManifest),
    }),
  );
  await page.route(`**/${changedDescriptor.url}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: changedBytes,
    }),
  );

  await expectCuratorStartupFailure(
    page,
    closure,
    requests,
    "unsupported shape",
  );
  expect(requests.count(`/${changedDescriptor.url}`)).toBe(1);
});
