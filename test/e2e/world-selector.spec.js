const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

test.use({ serviceWorkers: "block" });

test("the development selector loads v2 without touching the v1 Solo save", async ({
  page,
}) => {
  const playerStateRequests = [];
  await page.route("**/api/v1/player-state", (route) => {
    playerStateRequests.push(route.request().method());
    return route.fulfill({
      status: 404,
      contentType: "application/json",
      body: "{}",
    });
  });

  await page.goto("./");
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-state",
    "ready",
    { timeout: 15_000 },
  );
  // Let the initial v1 checkpoint debounce settle before installing the
  // byte-for-byte sentinel used to detect cross-release writes.
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    localStorage.setItem(
      "vincity.solo-realm.save.v1",
      "v1-save-must-remain-byte-identical",
    ),
  );
  await page.waitForTimeout(350);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("vincity.solo-realm.save.v1"),
    ),
  ).toBe("v1-save-must-remain-byte-identical");
  const requestsBeforeSwitch = playerStateRequests.length;

  const selector = page.locator("#development-world-selector");
  await expect(selector).toBeVisible();
  await page
    .getByLabel("Development world")
    .selectOption({ value: "northwest" });
  await page.getByRole("button", { name: "Load preview" }).click();

  await expect(page).toHaveURL(/\?world=northwest$/);
  const world = page.locator("#world");
  await expect(world).toHaveAttribute("data-world-state", "ready", {
    timeout: 15_000,
  });
  await expect(world).toHaveAttribute(
    "data-world-release-id",
    "nha-trang-core-v2",
  );
  await expect(world).toHaveAttribute(
    "data-world-pack-id",
    "nha-trang-downtown-northwest-preview",
  );
  await expect(world).toHaveAttribute("data-world-selection", "northwest");
  await expect(world).toHaveAttribute("data-world-persistence", "temporary");
  await expect(page.locator("#status")).toContainText(
    "Generated downtown + northwest preview ready: 65 buildings, 12 named roads.",
  );
  await expect(page.getByLabel("Loaded world details")).toContainText(
    "24 data tiles",
  );
  await expect(page.locator("[data-world-street-directory]")).toContainText(
    "Nguyễn Thiện Thuật",
  );
  await page.getByRole("button", { name: "Street 3D" }).click();
  await page.waitForTimeout(350);
  expect(playerStateRequests).toHaveLength(requestsBeforeSwitch);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("vincity.solo-realm.save.v1"),
    ),
  ).toBe("v1-save-must-remain-byte-identical");

  const accessibility = await new AxeBuilder({ page })
    .include("#development-world-selector")
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test("unknown development world values fail closed without URL fetches", async ({
  page,
}) => {
  const requestedUrls = [];
  page.on("request", (request) => requestedUrls.push(request.url()));
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );

  await page.goto("./?world=https%3A%2F%2Fattacker.invalid%2Fmanifest.json");
  const world = page.locator("#world");
  await expect(world).toHaveAttribute("data-world-state", "ready", {
    timeout: 15_000,
  });
  await expect(world).toHaveAttribute(
    "data-world-release-id",
    "nha-trang-core-v1",
  );
  await expect(world).toHaveAttribute("data-world-selection", "downtown");
  expect(
    requestedUrls.some((url) => url.startsWith("https://attacker.invalid")),
  ).toBe(false);
});
