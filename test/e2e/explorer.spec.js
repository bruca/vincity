const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

test.use({ serviceWorkers: "block" });

test("explorer exposes local-first camera controls", async ({ page }) => {
  test.slow();
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Vincity" })).toBeVisible();
  await expect(page.locator("#status")).toContainText(
    "Nha Trang v3 downtown corridor ready: 30307 buildings",
    { timeout: 75_000 },
  );
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-state",
    "ready",
  );
  await expect(page.locator("#world")).toHaveAttribute("aria-busy", "false");
  await expect(page.getByLabel("Loaded world details")).toBeHidden();
  await expect(page.locator(".attribution")).toContainText(
    "Map data © OpenStreetMap contributors",
  );
  const streetDirectory = page.locator("[data-world-street-directory]");
  await expect(streetDirectory).toContainText("Trần Phú");
  await expect(streetDirectory).toContainText("Hùng Vương");
  await expect(
    page.getByRole("heading", {
      name: "Loaded Nha Trang map directory",
      includeHidden: true,
    }),
  ).toBeAttached();
  const roadLabels = page.locator('[data-label-kind="road"]');
  expect(await roadLabels.count()).toBeGreaterThanOrEqual(4);
  const sourceRoadNames = await streetDirectory.locator("li").allTextContents();
  const renderedRoadNames = await roadLabels.allTextContents();
  expect(renderedRoadNames.sort()).toEqual(sourceRoadNames.sort());
  expect(
    await roadLabels.evaluateAll((labels) =>
      labels.every((label) => label.children.length === 0),
    ),
  ).toBe(true);
  await expect
    .poll(() =>
      roadLabels.evaluateAll(
        (labels) => labels.filter((label) => !label.hidden).length,
      ),
    )
    .toBeGreaterThan(0);
  await expect
    .poll(() =>
      page
        .locator('[data-label-kind="place"]')
        .evaluateAll(
          (labels) => labels.filter((label) => !label.hidden).length,
        ),
    )
    .toBeGreaterThan(0);
  const compactOverview = page.viewportSize().width < 520;
  expect(
    await roadLabels.evaluateAll(
      (labels) => labels.filter((label) => !label.hidden).length,
    ),
  ).toBeLessThanOrEqual(compactOverview ? 3 : 6);
  expect(
    await page
      .locator('[data-label-kind="place"]')
      .evaluateAll((labels) => labels.filter((label) => !label.hidden).length),
  ).toBeLessThanOrEqual(compactOverview ? 4 : 5);
  const overlayOrder = await page.evaluate(() => ({
    panel: Number.parseInt(
      getComputedStyle(document.querySelector(".game-panel")).zIndex,
      10,
    ),
    labels: Number.parseInt(
      getComputedStyle(document.querySelector("[data-world-label-layer]"))
        .zIndex,
      10,
    ),
  }));
  expect(overlayOrder.panel).toBeGreaterThan(overlayOrder.labels);
  const canvas = page.locator("#world-canvas");
  await expect(canvas).toHaveAttribute("data-camera-mode", "overview");
  await expect(canvas).toHaveAttribute("data-world-tile-id", /^utm49n-s512-/);
  await expect(canvas).toHaveAttribute("data-world-streaming-state", "ready", {
    timeout: 75_000,
  });
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-active-lod",
    "street-lod0",
  );
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-resident-count",
    /^(?:[1-9]|[1-5][0-9]|6[0-4])$/,
  );
  await expect(canvas).toHaveAttribute("data-kenney-city-kit-state", "ready");
  await expect(canvas).toHaveAttribute("data-kenney-city-kit-mode", "overview");
  await expect(canvas).toHaveAttribute(
    "data-kenney-building-replacement-mode",
    "streamed-per-tile",
  );
  await expect(canvas).toHaveAttribute(
    "data-kenney-building-presentation-error-count",
    "0",
  );
  await expect
    .poll(async () =>
      Number(
        await canvas.getAttribute(
          "data-kenney-streamed-building-feature-count",
        ),
      ),
    )
    .toBeGreaterThan(0);
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-pending-count",
    "0",
  );
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-focus-tile-id",
    /^utm49n-s512-/,
  );

  await page
    .getByRole("button", { name: /Download downtown for offline play/ })
    .click();
  await expect(page.locator("#offline-pack-status")).toContainText(
    "The offline pack could not be downloaded",
    { timeout: 30_000 },
  );
  await expect(page.locator("#offline-pack-status")).toContainText(
    "at most 67108864 bytes",
  );

  const street = page.locator("#street-button");
  await street.focus();
  await page.keyboard.press("Enter");
  await expect(street).toHaveAttribute("aria-pressed", "true");
  await expect(canvas).toHaveAttribute("data-camera-mode", "street");
  await expect(canvas).toHaveAttribute("data-kenney-city-kit-mode", "street");
  await expect(canvas).toHaveAttribute("data-kenney-city-kit-state", "ready");
  await expect(canvas).toHaveAttribute("data-world-streaming-mode", "street");
  await expect
    .poll(
      () =>
        canvas.evaluate((element) => {
          const focusTileId = element.dataset.worldStreamingFocusTileId;
          const residentTileIds = (
            element.dataset.worldStreamingTileIds || ""
          ).split(",");
          return (
            residentTileIds.includes(focusTileId) &&
            Number(element.dataset.worldStreamingPendingCount) === 0 &&
            Number(element.dataset.worldStreamingResidentCount) <= 5
          );
        }),
      { timeout: 75_000 },
    )
    .toBe(true);
  await expect(page.getByLabel("Street 3D exploration controls")).toBeVisible();
  await expect(page.getByLabel("Loaded world details")).toBeHidden();
  await expect(page.locator("#nearby-road")).toContainText("Trần Phú");

  await canvas.focus();
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(500);
  await page.keyboard.up("KeyW");
  await expect(canvas).toHaveAttribute(
    "data-nearest-vehicle-can-enter",
    "true",
  );
  await page.keyboard.press("KeyE");
  await expect(canvas).toHaveAttribute("data-transport", "scooter");
  await expect(page.locator("#transport-state")).toContainText("Scooter");
  const scooterEasting = Number(
    await canvas.getAttribute("data-player-easting-m"),
  );
  const scooterNorthing = Number(
    await canvas.getAttribute("data-player-northing-m"),
  );
  await page.keyboard.down("w");
  await page.waitForTimeout(500);
  await page.keyboard.up("w");
  await expect
    .poll(async () => {
      const easting = Number(
        await canvas.getAttribute("data-player-easting-m"),
      );
      const northing = Number(
        await canvas.getAttribute("data-player-northing-m"),
      );
      return Math.hypot(easting - scooterEasting, northing - scooterNorthing);
    })
    .toBeGreaterThan(0.15);
  await page.keyboard.down("s");
  await expect
    .poll(async () =>
      Math.abs(Number(await canvas.getAttribute("data-scooter-speed-mps"))),
    )
    .toBeLessThan(0.15);
  await page.keyboard.up("s");
  await page.keyboard.press("e");
  await expect(canvas).toHaveAttribute("data-transport", "walking");

  await page.getByRole("button", { name: /Reset position/ }).click();
  const spawnEasting = Number(
    await canvas.getAttribute("data-player-easting-m"),
  );
  const spawnNorthing = Number(
    await canvas.getAttribute("data-player-northing-m"),
  );
  await page.keyboard.down("w");
  await page.waitForTimeout(350);
  await page.keyboard.up("w");
  await expect
    .poll(async () => {
      const easting = Number(
        await canvas.getAttribute("data-player-easting-m"),
      );
      const northing = Number(
        await canvas.getAttribute("data-player-northing-m"),
      );
      return Math.hypot(easting - spawnEasting, northing - spawnNorthing);
    })
    .toBeGreaterThan(0.15);
  await page.getByRole("button", { name: /Reset position/ }).click();
  await expect
    .poll(async () =>
      Number(await canvas.getAttribute("data-player-easting-m")),
    )
    .toBeCloseTo(spawnEasting, 1);
  await expect
    .poll(async () =>
      Number(await canvas.getAttribute("data-player-northing-m")),
    )
    .toBeCloseTo(spawnNorthing, 1);
  await expect(page.locator("[data-world-label-layer]")).toHaveAttribute(
    "data-camera-mode",
    "street",
  );
  await expect
    .poll(() =>
      roadLabels.evaluateAll(
        (labels) => labels.filter((label) => !label.hidden).length,
      ),
    )
    .toBeGreaterThan(0);

  const results = await new AxeBuilder({ page })
    .exclude("#world-canvas")
    .analyze();
  expect(results.violations).toEqual([]);
});

test("a world-asset failure stays visible and leaves solo saving available", async ({
  page,
}) => {
  test.slow();
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.route("**/*.glb", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/problem+json",
      body: JSON.stringify({ title: "Preview asset unavailable" }),
    }),
  );
  await page.goto("./?world=downtown");
  await expect(page.locator("#status")).toContainText("3D world unavailable", {
    timeout: 75_000,
  });
  await expect(page.locator("#status")).toContainText("Solo Realm");
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-state",
    "error",
  );
});

test("local control remapping drives the generated street world", async ({
  page,
}) => {
  test.slow();
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.goto("./");
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-state",
    "ready",
    { timeout: 75_000 },
  );
  await page.getByRole("button", { name: "Change controls" }).click();
  await page.locator('[data-control-action="forward"]').click();
  await page.keyboard.press("i");
  await expect(page.locator("#controls-status")).toContainText(
    "New control saved",
  );
  await expect(page.locator('[data-control-action="forward"]')).toHaveText("I");
  await page.getByRole("button", { name: "Close" }).click();

  await page.locator("#street-button").click();
  const canvas = page.locator("#world-canvas");
  await expect(canvas).toHaveAttribute("data-camera-mode", "street");
  await expect(canvas).toHaveAttribute("data-world-streaming-state", "ready", {
    timeout: 75_000,
  });
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-pending-count",
    "0",
  );
  await expect(canvas).not.toHaveAttribute("data-world-traversal-gate-state");
  const startEasting = Number(
    await canvas.getAttribute("data-player-easting-m"),
  );
  const startNorthing = Number(
    await canvas.getAttribute("data-player-northing-m"),
  );
  await page.keyboard.down("i");
  await page.waitForTimeout(350);
  await page.keyboard.up("i");
  await expect
    .poll(async () => {
      const easting = Number(
        await canvas.getAttribute("data-player-easting-m"),
      );
      const northing = Number(
        await canvas.getAttribute("data-player-northing-m"),
      );
      return Math.hypot(easting - startEasting, northing - startNorthing);
    })
    .toBeGreaterThan(0.15);
});

test("street movement follows camera forward and Shift sprints deterministically", async ({
  page,
}) => {
  test.slow();
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.goto("./");
  await expect(page.locator("#status")).toContainText(
    "Nha Trang v3 downtown corridor ready: 30307 buildings",
    { timeout: 75_000 },
  );
  await page.locator("#street-button").click();
  const canvas = page.locator("#world-canvas");
  await expect(canvas).toHaveAttribute("data-camera-forward-local-x", /^-?\d/);
  await expect(canvas).toHaveAttribute("data-camera-forward-local-z", /^-?\d/);

  const snapshot = () =>
    canvas.evaluate((element) => ({
      eastingM: Number(element.dataset.playerEastingM),
      northingM: Number(element.dataset.playerNorthingM),
      headingRad: Number(element.dataset.playerHeadingRad),
      cameraForwardX: Number(element.dataset.cameraForwardLocalX),
      cameraForwardZ: Number(element.dataset.cameraForwardLocalZ),
    }));
  const localDisplacement = (start, end) => ({
    x: end.eastingM - start.eastingM,
    z: -(end.northingM - start.northingM),
  });
  const distance = (vector) => Math.hypot(vector.x, vector.z);
  const directionDot = (vector, forward) =>
    (vector.x * forward.x + vector.z * forward.z) / distance(vector);
  const signedHeadingDelta = (start, end) =>
    Math.atan2(Math.sin(end - start), Math.cos(end - start));
  const reset = async () => {
    await page.locator("#reset-player-button").click();
    await page.waitForTimeout(100);
  };
  const hold = async (key, durationMs, modifier = null) => {
    if (modifier) await page.keyboard.down(modifier);
    await page.keyboard.down(key);
    await page.waitForTimeout(durationMs);
    await page.keyboard.up(key);
    if (modifier) await page.keyboard.up(modifier);
    await page.waitForTimeout(100);
  };

  await reset();
  const forwardStart = await snapshot();
  await hold("w", 350);
  const forwardEnd = await snapshot();
  const forwardDelta = localDisplacement(forwardStart, forwardEnd);
  expect(
    directionDot(forwardDelta, {
      x: forwardStart.cameraForwardX,
      z: forwardStart.cameraForwardZ,
    }),
  ).toBeGreaterThanOrEqual(0.98);
  await page.waitForTimeout(250);
  expect(
    distance(localDisplacement(forwardEnd, await snapshot())),
  ).toBeLessThan(0.03);

  await reset();
  const backwardStart = await snapshot();
  await hold("s", 350);
  const backwardDelta = localDisplacement(backwardStart, await snapshot());
  expect(
    directionDot(backwardDelta, {
      x: backwardStart.cameraForwardX,
      z: backwardStart.cameraForwardZ,
    }),
  ).toBeLessThanOrEqual(-0.98);

  await reset();
  const rightStart = await snapshot();
  await hold("d", 250);
  expect(
    signedHeadingDelta(rightStart.headingRad, (await snapshot()).headingRad),
  ).toBeGreaterThan(0.05);

  await reset();
  const leftStart = await snapshot();
  await hold("a", 250);
  expect(
    signedHeadingDelta(leftStart.headingRad, (await snapshot()).headingRad),
  ).toBeLessThan(-0.05);

  await reset();
  const walkStart = await snapshot();
  await hold("w", 350);
  const walkDistance = distance(localDisplacement(walkStart, await snapshot()));
  await reset();
  const sprintStart = await snapshot();
  await hold("w", 350, "Shift");
  const sprintDistance = distance(
    localDisplacement(sprintStart, await snapshot()),
  );
  expect(sprintDistance).toBeGreaterThan(walkDistance * 2);
});

test("overview wheel and corner double-click focus stay bounded and observable", async ({
  page,
}) => {
  test.slow();
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.goto("./");
  await expect(page.locator("#status")).toContainText(
    "Nha Trang v3 downtown corridor ready: 30307 buildings",
    { timeout: 75_000 },
  );
  const canvas = page.locator("#world-canvas");
  await expect(canvas).toHaveAttribute("data-camera-mode", "overview");
  await expect(canvas).toHaveAttribute("data-overview-radius-m", /\d/);

  const before = await canvas.evaluate((element) => ({
    radiusM: Number(element.dataset.overviewRadiusM),
    targetX: Number(element.dataset.overviewTargetXM),
    targetZ: Number(element.dataset.overviewTargetZM),
  }));
  await canvas.evaluate((element) => {
    window.__vincityOverviewEvents = [];
    element.addEventListener("vincity:overview-camera-change", (event) => {
      window.__vincityOverviewEvents.push(event.detail);
    });
    const bounds = element.getBoundingClientRect();
    element.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: bounds.left + bounds.width * 0.82,
        clientY: bounds.top + bounds.height * 0.72,
        deltaY: -180,
      }),
    );
  });
  await expect(canvas).toHaveAttribute("data-overview-interaction", "wheel");
  const wheel = await canvas.evaluate((element) => ({
    radiusM: Number(element.dataset.overviewRadiusM),
    targetX: Number(element.dataset.overviewTargetXM),
    targetZ: Number(element.dataset.overviewTargetZM),
    sequence: Number(element.dataset.overviewInteractionSequence),
  }));
  expect(wheel.radiusM).toBeLessThan(before.radiusM);
  expect(
    Math.hypot(wheel.targetX - before.targetX, wheel.targetZ - before.targetZ),
  ).toBeGreaterThan(0.1);
  expect(wheel.sequence).toBe(1);

  await canvas.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    element.dispatchEvent(
      new MouseEvent("dblclick", {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: bounds.left + bounds.width * 0.92,
        clientY: bounds.top + bounds.height * 0.88,
      }),
    );
  });
  await expect(canvas).toHaveAttribute(
    "data-overview-interaction",
    "double-click",
  );
  const focused = await canvas.evaluate((element) => ({
    radiusM: Number(element.dataset.overviewRadiusM),
    minRadiusM: Number(element.dataset.overviewMinRadiusM),
    maxRadiusM: Number(element.dataset.overviewMaxRadiusM),
    targetX: Number(element.dataset.overviewTargetXM),
    targetZ: Number(element.dataset.overviewTargetZM),
    minX: Number(element.dataset.overviewMinXM),
    maxX: Number(element.dataset.overviewMaxXM),
    minZ: Number(element.dataset.overviewMinZM),
    maxZ: Number(element.dataset.overviewMaxZM),
    sequence: Number(element.dataset.overviewInteractionSequence),
  }));
  expect(focused.radiusM).toBeLessThan(wheel.radiusM);
  expect(focused.radiusM).toBeGreaterThanOrEqual(focused.minRadiusM);
  expect(focused.radiusM).toBeLessThanOrEqual(focused.maxRadiusM);
  expect(focused.targetX).toBeGreaterThanOrEqual(focused.minX);
  expect(focused.targetX).toBeLessThanOrEqual(focused.maxX);
  expect(focused.targetZ).toBeGreaterThanOrEqual(focused.minZ);
  expect(focused.targetZ).toBeLessThanOrEqual(focused.maxZ);
  expect(focused.sequence).toBe(2);
  expect(
    await page.evaluate(() => window.__vincityOverviewEvents),
  ).toMatchObject([
    { schemaVersion: 1, sequence: 1, interaction: "wheel" },
    { schemaVersion: 1, sequence: 2, interaction: "double-click" },
  ]);

  await page.locator("#street-button").click();
  await canvas.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    element.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: bounds.left + bounds.width / 2,
        clientY: bounds.top + bounds.height / 2,
        deltaY: -200,
      }),
    );
  });
  await expect(canvas).toHaveAttribute(
    "data-overview-interaction-sequence",
    "2",
  );
  await expect(canvas).toHaveAttribute("data-camera-mode", "street");
});

test("overview pinch and double-tap focus work through touch pointer events", async ({
  page,
}) => {
  test.slow();
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.goto("./");
  await expect(page.locator("#world")).toHaveAttribute(
    "data-world-state",
    "ready",
    { timeout: 75_000 },
  );
  const canvas = page.locator("#world-canvas");
  const beforeRadius = Number(
    await canvas.getAttribute("data-overview-radius-m"),
  );
  const beforeAlpha = Number(
    await canvas.getAttribute("data-overview-alpha-rad"),
  );

  await canvas.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const event = (type, pointerId, clientX, clientY, buttons) =>
      element.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId,
          pointerType: "touch",
          isPrimary: pointerId === 41,
          button: type === "pointerup" ? 0 : -1,
          buttons,
          clientX,
          clientY,
        }),
      );
    const centerX = bounds.left + bounds.width * 0.72;
    const centerY = bounds.top + bounds.height * 0.68;
    event("pointerdown", 41, centerX - 30, centerY, 1);
    event("pointermove", 41, centerX - 20, centerY + 4, 1);
    event("pointerdown", 42, centerX + 30, centerY, 1);
    event("pointermove", 41, centerX - 60, centerY, 1);
    event("pointermove", 42, centerX + 60, centerY, 1);
    event("pointerup", 41, centerX - 60, centerY, 0);
    event("pointermove", 42, centerX + 66, centerY + 3, 1);
    event("pointerup", 42, centerX + 60, centerY, 0);
  });
  await expect(canvas).toHaveAttribute("data-overview-interaction", "pinch");
  expect(
    Number(await canvas.getAttribute("data-overview-radius-m")),
  ).toBeLessThan(beforeRadius);
  const afterAlpha = Number(
    await canvas.getAttribute("data-overview-alpha-rad"),
  );
  const wrappedAlphaDelta = Math.atan2(
    Math.sin(afterAlpha - beforeAlpha),
    Math.cos(afterAlpha - beforeAlpha),
  );
  expect(Math.abs(wrappedAlphaDelta)).toBeLessThanOrEqual((2 * Math.PI) / 180);

  const beforePan = await canvas.evaluate((element) => ({
    x: Number(element.dataset.overviewTargetXM),
    z: Number(element.dataset.overviewTargetZM),
  }));
  await canvas.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const startX = bounds.left + bounds.width * 0.56;
    const startY = bounds.top + bounds.height * 0.58;
    for (const [type, clientX, clientY, buttons] of [
      ["pointerdown", startX, startY, 1],
      ["pointermove", startX + 74, startY + 42, 1],
      ["pointerup", startX + 74, startY + 42, 0],
    ]) {
      element.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 47,
          pointerType: "touch",
          isPrimary: true,
          button: type === "pointerup" ? 0 : -1,
          buttons,
          clientX,
          clientY,
        }),
      );
    }
  });
  await expect(canvas).toHaveAttribute("data-overview-interaction", "pan");
  const afterPan = await canvas.evaluate((element) => ({
    x: Number(element.dataset.overviewTargetXM),
    z: Number(element.dataset.overviewTargetZM),
  }));
  expect(
    Math.hypot(afterPan.x - beforePan.x, afterPan.z - beforePan.z),
  ).toBeGreaterThan(0.25);

  await canvas.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const clientX = bounds.left + bounds.width * 0.12;
    const clientY = bounds.top + bounds.height * 0.84;
    for (const pointerId of [51, 52]) {
      element.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId,
          pointerType: "touch",
          isPrimary: true,
          button: 0,
          buttons: 1,
          clientX,
          clientY,
        }),
      );
      element.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          cancelable: true,
          pointerId,
          pointerType: "touch",
          isPrimary: true,
          button: 0,
          buttons: 0,
          clientX,
          clientY,
        }),
      );
    }
  });
  await expect(canvas).toHaveAttribute(
    "data-overview-interaction",
    "double-tap",
  );
  const bounded = await canvas.evaluate((element) => ({
    x: Number(element.dataset.overviewTargetXM),
    z: Number(element.dataset.overviewTargetZM),
    minX: Number(element.dataset.overviewMinXM),
    maxX: Number(element.dataset.overviewMaxXM),
    minZ: Number(element.dataset.overviewMinZM),
    maxZ: Number(element.dataset.overviewMaxZM),
  }));
  expect(bounded.x).toBeGreaterThanOrEqual(bounded.minX);
  expect(bounded.x).toBeLessThanOrEqual(bounded.maxX);
  expect(bounded.z).toBeGreaterThanOrEqual(bounded.minZ);
  expect(bounded.z).toBeLessThanOrEqual(bounded.maxZ);
});
