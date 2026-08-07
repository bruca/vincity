const { test, expect } = require("@playwright/test");

test.use({ serviceWorkers: "block" });

test("top-down movement follows the character and the compact map dock restores it", async ({
  page,
}) => {
  test.slow();
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.goto("./");

  const world = page.locator("#world");
  const canvas = page.locator("#world-canvas");
  const locatePlayer = page.locator("#locate-player-button");
  const overviewButton = page.locator("#overview-button");
  const streetButton = page.locator("#street-button");

  await expect(world).toHaveAttribute("data-world-state", "ready", {
    timeout: 75_000,
  });
  await expect(canvas).toHaveAttribute("data-camera-mode", "overview");
  await expect(locatePlayer).toBeVisible();
  await expect(overviewButton).toBeHidden();
  await expect(streetButton).toBeVisible();
  await expect(page.locator("#world-summary")).toBeHidden();

  const chrome = await page.evaluate(() => {
    const panel = getComputedStyle(document.querySelector(".game-panel"));
    const summary = getComputedStyle(document.querySelector("#world-summary"));
    return {
      panelBackground: panel.backgroundColor,
      panelShadow: panel.boxShadow,
      summaryDisplay: summary.display,
    };
  });
  expect(chrome.panelBackground).toBe("rgba(0, 0, 0, 0)");
  expect(chrome.panelShadow).toBe("none");
  expect(chrome.summaryDisplay).toBe("none");

  const start = await canvas.evaluate((element) => ({
    eastingM: Number(element.dataset.playerEastingM),
    northingM: Number(element.dataset.playerNorthingM),
  }));

  const touchPad = page.locator("#overview-movement-controls");
  const usesTouchControls = (await touchPad.isVisible()) === true;
  if (usesTouchControls) {
    const forward = touchPad.locator('[data-touch-movement="forward"]');
    await forward.dispatchEvent("pointerdown", {
      pointerId: 71,
      pointerType: "touch",
      isPrimary: true,
      button: 0,
      buttons: 1,
    });
  } else {
    await canvas.focus();
    await page.keyboard.down("w");
  }

  try {
    await expect
      .poll(
        async () => {
          const current = await canvas.evaluate((element) => ({
            eastingM: Number(element.dataset.playerEastingM),
            northingM: Number(element.dataset.playerNorthingM),
          }));
          return Math.hypot(
            current.eastingM - start.eastingM,
            current.northingM - start.northingM,
          );
        },
        { timeout: 75_000 },
      )
      .toBeGreaterThan(0.2);
  } finally {
    if (usesTouchControls) {
      await touchPad
        .locator('[data-touch-movement="forward"]')
        .dispatchEvent("pointerup", {
          pointerId: 71,
          pointerType: "touch",
          isPrimary: true,
          button: 0,
          buttons: 0,
        });
    } else {
      await page.keyboard.up("w");
    }
  }
  await expect(canvas).toHaveAttribute("data-overview-follow-state", "player");

  await streetButton.click();
  await expect(canvas).toHaveAttribute("data-camera-mode", "street");
  await expect(streetButton).toBeHidden();
  await expect(overviewButton).toBeVisible();

  await locatePlayer.dblclick();
  await expect(canvas).toHaveAttribute("data-camera-mode", "overview");
  await expect(canvas).toHaveAttribute(
    "data-overview-interaction",
    "player-focus",
  );
  await expect(canvas).toHaveAttribute("data-overview-follow-state", "player");
  await expect
    .poll(async () =>
      Number(await canvas.getAttribute("data-overview-radius-m")),
    )
    .toBeCloseTo(96, 0);
  await expect(overviewButton).toBeHidden();
  await expect(streetButton).toBeVisible();

  const beforePointRun = await canvas.evaluate((element) => ({
    eastingM: Number(element.dataset.playerEastingM),
    northingM: Number(element.dataset.playerNorthingM),
  }));
  const box = await canvas.boundingBox();
  const offsets = await page.evaluate(() => {
    const element = document.querySelector("#world-canvas");
    const rectangle = element.getBoundingClientRect();
    const candidates = [];
    for (const yRatio of [0.45, 0.55, 0.65, 0.75, 0.85]) {
      for (const xRatio of [0.1, 0.3, 0.5, 0.7, 0.9]) {
        const target = document.elementFromPoint(
          rectangle.left + rectangle.width * xRatio,
          rectangle.top + rectangle.height * yRatio,
        );
        if (target === element) candidates.push([xRatio, yRatio]);
      }
    }
    return candidates;
  });
  expect(offsets.length).toBeGreaterThan(0);
  let pointRunStarted = false;
  const pointRunAttempts = [];
  for (const [xRatio, yRatio] of offsets) {
    const clientX = box.x + box.width * xRatio;
    const clientY = box.y + box.height * yRatio;
    if ((await touchPad.isVisible()) === true) {
      await canvas.dispatchEvent("pointerdown", {
        pointerId: 90,
        pointerType: "touch",
        isPrimary: true,
        clientX,
        clientY,
        button: 0,
      });
      await canvas.dispatchEvent("pointerup", {
        pointerId: 90,
        pointerType: "touch",
        isPrimary: true,
        clientX,
        clientY,
        button: 0,
      });
    } else {
      await page.mouse.click(clientX, clientY);
    }
    await page.waitForTimeout(450);
    pointRunStarted =
      (await canvas.getAttribute("data-point-run-state")) === "running";
    pointRunAttempts.push({
      xRatio,
      yRatio,
      action: await canvas.getAttribute("data-last-tap-action"),
      state: await canvas.getAttribute("data-point-run-state"),
      movement: await canvas.getAttribute("data-movement-state"),
      waypoints: await canvas.getAttribute("data-point-run-waypoint-count"),
    });
    if (pointRunStarted) break;
  }
  expect(pointRunStarted, JSON.stringify(pointRunAttempts)).toBe(true);
  await expect
    .poll(async () => {
      const current = await canvas.evaluate((element) => ({
        eastingM: Number(element.dataset.playerEastingM),
        northingM: Number(element.dataset.playerNorthingM),
      }));
      return Math.hypot(
        current.eastingM - beforePointRun.eastingM,
        current.northingM - beforePointRun.northingM,
      );
    })
    .toBeGreaterThan(0.5);
  await canvas.focus();
  await page.keyboard.press("a");
  await expect(canvas).toHaveAttribute("data-point-run-state", "manual-input");
});
