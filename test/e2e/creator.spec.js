const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

test.use({ serviceWorkers: "block" });

const CONTRIBUTION_ID = "01J".padEnd(26, "0");
const HOST_BUILDING_ID = "osm-way-1472130256-building";

async function samplePng(page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 32;
    const context = canvas.getContext("2d");
    context.fillStyle = "#277d75";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#e8e1d3";
    context.fillRect(4, 4, 20, 18);
    return canvas.toDataURL("image/png").split(",")[1];
  });
}

test("a place label opens its host building and produces three honest 3D choices", async ({
  page,
}) => {
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  let creatorAvailable = false;
  const requests = [];
  await page.route("**/api/v1/creator-contributions**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!creatorAvailable) {
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: "{}",
      });
      return;
    }
    requests.push({
      method: request.method(),
      pathname: url.pathname,
      contentType: request.headers()["content-type"],
      body: request.method() === "POST" ? request.postData() : null,
    });
    const status = url.pathname.endsWith("/submit")
      ? "queued"
      : "awaiting-upload";
    await route.fulfill({
      status: url.pathname.endsWith("/submit")
        ? 202
        : request.method() === "POST"
          ? 201
          : 200,
      contentType: "application/json",
      body: JSON.stringify({
        contribution: { contributionId: CONTRIBUTION_ID, status },
      }),
    });
  });

  await page.goto("./");
  await expect(page.locator("#status")).toContainText(
    "Generated downtown pack ready",
    { timeout: 15_000 },
  );

  const compact = page.viewportSize().width < 520;
  const placeButton = compact
    ? page.locator(".world-label--place:visible").first()
    : page.getByRole("button", {
        name: "Customize the mock building at McDonald's",
      });
  await expect(placeButton).toBeVisible();
  const selectedPlaceName = (await placeButton.textContent()).trim();
  await placeButton.focus();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "Create a 3D building" });
  const canvas = page.locator("#world-canvas");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#creator-target-name")).toContainText(
    `${selectedPlaceName} · mapped place observation`,
  );
  await expect(dialog).toContainText("not a verified storefront or logo");
  const selectedHostBuildingId = await canvas.getAttribute(
    "data-selected-building-feature-id",
  );
  expect(selectedHostBuildingId).toMatch(/^osm-way-\d+-building$/);
  if (!compact) {
    expect(selectedPlaceName).toBe("McDonald's");
    expect(selectedHostBuildingId).toBe(HOST_BUILDING_ID);
  }
  await expect(canvas).toHaveAttribute(
    "data-creator-selected-building-id",
    selectedHostBuildingId,
  );

  await dialog.locator("#creator-image").setInputFiles({
    name: "building.png",
    mimeType: "image/png",
    buffer: Buffer.from(await samplePng(page), "base64"),
  });
  await dialog.locator("#creator-rights-confirmation").check();
  const generate = dialog.getByRole("button", { name: "Create 3 mockups" });
  await expect(generate).toBeEnabled();
  await generate.click();

  const cards = dialog.locator(".creator-sample-card");
  await expect(cards).toHaveCount(3);
  await expect(dialog.locator("#creator-image-status")).toContainText(
    "Sanitized photo",
  );
  await expect(dialog).toContainText("not an AI reconstruction");
  await expect(dialog).toContainText("Nothing is approved or published");

  await dialog
    .getByRole("button", { name: "Use Coastal modern 3D mockup" })
    .click();
  await expect(canvas).toHaveAttribute(
    "data-creator-active-sample-id",
    /modern-/,
  );
  await expect(canvas).toHaveAttribute(
    "data-overview-interaction",
    "building-focus",
  );
  await expect(dialog.locator("#creator-sample-status")).toContainText(
    "saved in IndexedDB",
  );
  await expect(dialog.locator("#creator-retry-button")).toContainText("(1)");
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.includes("creator")),
    ),
  ).toEqual([]);

  creatorAvailable = true;
  await dialog.locator("#creator-retry-button").click();
  await expect(dialog.locator("#creator-status")).toContainText(
    "1 saved proposal sent for review",
  );
  expect(requests.map(({ method }) => method)).toEqual(["POST", "PUT", "POST"]);
  const metadata = JSON.parse(requests[0].body);
  expect(metadata).toMatchObject({
    schemaVersion: 1,
    assetKind: "building",
    target: {
      worldReleaseId: "nha-trang-core-v1",
      featureId: selectedHostBuildingId,
    },
    customization: { style: "modern" },
    attribution: { publicCredit: false, displayName: null },
    contentPolicy: {
      genericInterpretation: true,
      exactReplica: false,
      brandedMarks: false,
    },
    rights: {
      sourceKind: "building-exterior",
      depictedPerson: "none",
      capturedFromPublicPlace: true,
    },
  });
  expect(requests[1].contentType).toBe("image/webp");
  expect(JSON.parse(requests[2].body)).toEqual({ schemaVersion: 1 });

  const accessibility = await new AxeBuilder({ page })
    .include("#creator-dialog")
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test("the English building drawer explains how to select a target", async ({
  page,
}) => {
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.goto("./");
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-state",
    "ready",
    { timeout: 15_000 },
  );
  await page.getByRole("button", { name: "Customize a building" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a 3D building" });
  await expect(dialog).toContainText("No building selected");
  await expect(dialog).toContainText(
    "click a building or a visible place sign",
  );
  await expect(
    dialog.getByRole("button", { name: "Create 3 mockups" }),
  ).toBeDisabled();
});
