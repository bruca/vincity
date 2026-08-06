const { test, expect } = require("@playwright/test");

test.use({ serviceWorkers: "block" });

test("normal play exposes neither building information nor pending visuals", async ({
  page,
}) => {
  test.slow();
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  const developmentVisualRequests = [];
  page.on("request", (request) => {
    if (/development-visual|pending-visual|creator/.test(request.url())) {
      developmentVisualRequests.push(request.url());
    }
  });

  await page.goto("./?world=downtown");
  const canvas = page.locator("#world-canvas");
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-state",
    "ready",
    { timeout: 75_000 },
  );
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-release-id",
    "nha-trang-downtown-v3",
  );
  await expect(canvas).toHaveAttribute(
    "data-kenney-building-replacement-mode",
    "streamed-per-tile",
  );
  await expect(canvas).toHaveAttribute(
    "data-kenney-building-presentation-error-count",
    "0",
  );
  await expect(canvas).toHaveAttribute(
    "data-development-visual-state",
    "unavailable",
  );
  await expect(page.locator("#building-info-button")).toHaveCount(0);
  await expect(page.locator("#building-info-dialog")).toHaveCount(0);
  await expect(page.locator("#curator-preview-button")).toBeHidden();
  expect(developmentVisualRequests).toEqual([]);
});
