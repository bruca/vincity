const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

test.use({ serviceWorkers: "block" });

test("the unrelated development candidate never appears in the photo workflow", async ({
  page,
}) => {
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  const requestedUrls = [];
  page.on("request", (request) => requestedUrls.push(request.url()));

  await page.goto("./");
  const canvas = page.locator("#world-canvas");
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-state",
    "ready",
    { timeout: 15_000 },
  );
  await expect(canvas).toHaveAttribute(
    "data-development-visual-state",
    "empty",
  );

  const artifacts = await page.evaluate(async () => {
    const manifestResponse = await fetch(
      "./worlds/nha-trang-downtown-preview/manifest.json",
      { cache: "no-cache" },
    );
    const manifest = await manifestResponse.json();
    const catalogueArtifact = manifest.artifacts.find(
      ({ id }) => id === manifest.developmentVisualPreview.catalogueArtifactId,
    );
    const catalogueResponse = await fetch(
      new URL(catalogueArtifact.url, manifestResponse.url),
      { cache: "force-cache" },
    );
    const catalogue = await catalogueResponse.json();
    const entry = catalogue.entries[0];
    const absoluteArtifactUrl = (artifactId) =>
      new URL(
        manifest.artifacts.find(({ id }) => id === artifactId).url,
        manifestResponse.url,
      ).href;
    return {
      modelUrl: absoluteArtifactUrl(entry.artifactId),
      validationUrl: absoluteArtifactUrl(entry.validationArtifactId),
      provenanceUrl: absoluteArtifactUrl(entry.provenanceArtifactId),
    };
  });

  await page.getByRole("button", { name: "Customize a building" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a 3D building" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#creator-development-preview")).toHaveCount(0);
  await expect(dialog).not.toContainText("technical candidate");
  await expect(dialog).toContainText("Nothing has been uploaded yet");
  for (const url of [
    artifacts.modelUrl,
    artifacts.validationUrl,
    artifacts.provenanceUrl,
  ]) {
    expect(requestedUrls).not.toContain(url);
  }

  const accessibility = await new AxeBuilder({ page })
    .include("#creator-dialog")
    .analyze();
  expect(accessibility.violations).toEqual([]);
});
