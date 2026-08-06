const { test, expect } = require("@playwright/test");

test.use({ serviceWorkers: "block" });

test("normal play has no building-information interface or asset selection", async ({
  page,
}) => {
  test.slow();
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.goto("./?world=downtown");

  const world = page.locator("#world");
  const canvas = page.locator("#world-canvas");
  await expect(world).toHaveAttribute("data-world-state", "ready", {
    timeout: 75_000,
  });
  await expect(world).toHaveAttribute(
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
  await expect(page.locator("#building-info-button")).toHaveCount(0);
  await expect(page.locator("#building-info-dialog")).toHaveCount(0);

  const placeLabel = page.locator(".world-label--place:visible").first();
  await expect(placeLabel).toBeVisible();
  await expect(placeLabel).toHaveJSProperty("tagName", "SPAN");

  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.55);
  await expect(canvas).not.toHaveAttribute("data-last-tap-action", "asset");
  await expect(canvas).not.toHaveAttribute(
    "data-selected-world-asset-id",
    /.+/,
  );
  await expect(canvas).not.toHaveAttribute(
    "data-selected-building-feature-id",
    /.+/,
  );
});
