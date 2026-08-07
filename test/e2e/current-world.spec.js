const { test, expect } = require("@playwright/test");

test.use({ serviceWorkers: "block" });

test("the browser opens only v3 and migrates a retired Solo save", async ({
  page,
}) => {
  test.slow();
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );
  await page.addInitScript(() => {
    localStorage.setItem(
      "vincity.solo-realm.save.v1",
      JSON.stringify({
        schemaVersion: 1,
        state: {
          schemaVersion: 2,
          realm: "solo",
          worldReleaseId: "nha-trang-core-v1",
          view: {
            mode: "street",
            center: { crs: "EPSG:4326", longitude: 109.1975, latitude: 12.24 },
            zoom: 18,
            bearing: 12,
            pitch: 68,
          },
          player: {
            position: {
              crs: "EPSG:4326",
              longitude: 109.1975,
              latitude: 12.24,
            },
            transport: "walking",
            checkpoint: null,
            vehicleFleetCheckpoint: null,
          },
          claimedParcelIds: ["retired-parcel"],
        },
      }),
    );
  });

  await page.goto("./?world=downtown");
  const world = page.locator("#world");
  await expect(world).toHaveAttribute("data-world-state", "ready", {
    timeout: 75_000,
  });
  await expect(world).toHaveAttribute(
    "data-world-release-id",
    "nha-trang-downtown-v3",
  );
  await expect(world).toHaveAttribute(
    "data-world-pack-id",
    "nha-trang-downtown-corridor-preview",
  );
  await expect(world).toHaveAttribute("data-world-selection", "nha-trang");
  await expect(world).toHaveAttribute("data-world-persistence", "realm-save");
  await expect(page.locator("#development-world-selector")).toHaveCount(0);
  await expect(page.locator("#status")).toContainText(
    "Nha Trang v3 downtown corridor ready: 30307 buildings",
  );

  const migrated = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("vincity.solo-realm.save.v1")),
  );
  expect(migrated.state.schemaVersion).toBe(4);
  expect(migrated.state.worldReleaseId).toBe("nha-trang-downtown-v3");
  expect(migrated.state.claimedParcelIds).toEqual([]);
  expect(migrated.state.player.checkpoint).toMatchObject({
    crs: "EPSG:32649",
    spawnVersion: 1,
  });
  expect(migrated.state.player.transport).toBe("walking");
  const canvas = page.locator("#world-canvas");
  await expect(canvas).toHaveAttribute("data-kenney-city-kit-state", "ready");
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
          "data-kenney-streamed-building-instance-count",
        ),
      ),
    )
    .toBeGreaterThan(0);
  await expect
    .poll(async () =>
      Number(
        await canvas.getAttribute(
          "data-kenney-streamed-building-feature-count",
        ),
      ),
    )
    .toBeGreaterThan(0);
  await expect(canvas).toHaveAttribute("data-first-city-frame-state", "ready");
  await expect(canvas).toHaveAttribute("data-kenney-sky-state", "ready");
  await expect(canvas).toHaveAttribute("data-kenney-actor-state", "ready");
  await expect(canvas).toHaveAttribute("data-kenney-player-state", "ready");
  await expect(canvas).toHaveAttribute("data-scenic-backdrop-state", "ready");
  await expect(canvas).toHaveAttribute(
    "data-scenic-sea-state",
    "presentation-only",
  );
  await expect(canvas).toHaveAttribute("data-scenic-mountain-count", "0");
  await expect(canvas).toHaveAttribute("data-scenic-geographic-truth", "false");
  await expect(canvas).toHaveAttribute("data-kenney-player-count", "1");
  await expect(canvas).toHaveAttribute("data-kenney-companion-count", "0");
  await expect(canvas).toHaveAttribute(
    "data-vehicle-presentation-policy",
    "registered-assets-only",
  );
  await expect(canvas).toHaveAttribute(
    "data-generated-vehicle-mesh-count",
    "0",
  );
  await expect(canvas).toHaveAttribute(
    "data-kenney-drivable-car-asset-backed",
    "true",
  );
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-startup-count",
    "2",
  );
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-startup-resident-count",
    "2",
  );
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-resident-limit",
    "64",
  );
  await expect(canvas).toHaveAttribute(
    "data-shadow-strategy",
    "disabled-flicker-free",
  );
  await expect(canvas).toHaveAttribute("data-shadow-cascade-count", "0");
  await expect(canvas).toHaveAttribute("data-shadow-stabilized", "false");
  await expect(canvas).toHaveAttribute("data-shadow-filter", "none");
  await expect(canvas).toHaveAttribute(
    "data-building-shadow-state",
    "disabled",
  );
  await expect(canvas).toHaveAttribute("data-shadow-camera-mode", "street");
  await expect(canvas).toHaveAttribute(
    "data-kenney-sky-visibility",
    "street-background",
  );
  await expect(canvas).toHaveAttribute(
    "data-kenney-tabletop-surface-state",
    "hidden-street",
  );
  await expect(canvas).toHaveAttribute(
    "data-kenney-tabletop-surface-top-m",
    "0.02",
  );
  await expect(canvas).toHaveAttribute(
    "data-player-presentation-scale",
    "0.72",
  );
  await expect(canvas).toHaveAttribute("data-shadow-motion-state", "disabled");
  await expect(canvas).toHaveAttribute("data-shadow-darkness", "1.00");
  await page.keyboard.down("KeyW");
  await expect(canvas).toHaveAttribute("data-shadow-motion-state", "disabled");
  await expect(canvas).toHaveAttribute("data-shadow-darkness", "1.00");
  await page.keyboard.up("KeyW");
  await expect(canvas).toHaveAttribute("data-shadow-motion-state", "disabled");
  await expect(canvas).toHaveAttribute("data-shadow-darkness", "1.00");
  await expect(canvas).toHaveAttribute("data-ambient-traffic-state", "ready");
  await expect(canvas).toHaveAttribute("data-ambient-traffic-count", "51");
  await expect(canvas).toHaveAttribute(
    "data-ambient-traffic-requested-count",
    "51",
  );
  await expect(canvas).toHaveAttribute(
    "data-ambient-traffic-failed-count",
    "0",
  );
  await expect(canvas).toHaveAttribute(
    "data-ambient-traffic-failed-model-count",
    "0",
  );
  await expect(canvas).toHaveAttribute(
    "data-kenney-drivable-car-state",
    "ready",
  );
  await expect(canvas).toHaveAttribute(
    "data-kenney-optional-actor-failure-count",
    "0",
  );
  await expect(canvas).toHaveAttribute(
    "data-ambient-traffic-small-vehicle-count",
    "31",
  );
  await expect(canvas).toHaveAttribute("data-ambient-traffic-car-count", "20");
  await expect(canvas).toHaveAttribute(
    "data-overview-presentation-lod",
    "camera-distance-layout",
  );
  await expect(canvas).toHaveAttribute(
    "data-overview-presentation-scope",
    "complete-city-layout",
  );
  await page.locator("#overview-button").click();
  await expect(canvas).toHaveAttribute("data-camera-mode", "overview");
  await expect(canvas).toHaveAttribute(
    "data-kenney-sky-visibility",
    "hidden-overview",
  );
  await expect(canvas).toHaveAttribute(
    "data-kenney-tabletop-surface-state",
    "overview-depth-separated",
  );
  await expect(canvas).toHaveAttribute(
    "data-kenney-building-presentation-error-count",
    "0",
  );
  await expect
    .poll(async () =>
      Number(
        await canvas.getAttribute(
          "data-kenney-streamed-building-instance-count",
        ),
      ),
    )
    .toBeGreaterThan(0);
  await expect(page.locator(".world-label--player")).toHaveCount(0);

  const initialScale = Number(
    await canvas.getAttribute("data-overview-presentation-target-scale"),
  );
  expect(initialScale).toBeGreaterThan(0.45);
  expect(initialScale).toBeLessThan(0.52);
  await canvas.dispatchEvent("wheel", {
    clientX: 200,
    clientY: 200,
    deltaMode: 0,
    deltaY: 240,
  });
  await expect
    .poll(async () =>
      Number(
        await canvas.getAttribute("data-overview-presentation-target-scale"),
      ),
    )
    .toBeLessThan(initialScale - 0.05);
  const distantScale = Number(
    await canvas.getAttribute("data-overview-presentation-target-scale"),
  );
  await canvas.dispatchEvent("wheel", {
    clientX: 200,
    clientY: 200,
    deltaMode: 0,
    deltaY: -240,
  });
  await expect
    .poll(async () =>
      Number(
        await canvas.getAttribute("data-overview-presentation-target-scale"),
      ),
    )
    .toBeGreaterThan(distantScale + 0.05);
  // Wheel input deliberately normalizes each event to avoid trackpad spikes.
  // Exercise repeated real-world notches until the camera reaches its widest
  // supported corridor view instead of relying on one synthetic giant delta.
  for (let step = 0; step < 8; step += 1) {
    await canvas.dispatchEvent("wheel", {
      clientX: 200,
      clientY: 200,
      deltaMode: 0,
      deltaY: 240,
    });
  }
  await expect
    .poll(async () =>
      Number(await canvas.getAttribute("data-overview-radius-m")),
    )
    .toBe(1_600);
  await expect(canvas).toHaveAttribute(
    "data-world-streaming-skipped-count",
    "0",
  );
});

test("a retired world query cannot reactivate v1 or fetch an external URL", async ({
  page,
}) => {
  test.slow();
  const requestedUrls = [];
  page.on("request", (request) => requestedUrls.push(request.url()));
  await page.route("**/api/v1/player-state", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );

  await page.goto("./?world=https%3A%2F%2Fattacker.invalid%2Fmanifest.json");
  const world = page.locator("#world");
  await expect(world).toHaveAttribute("data-world-state", "ready", {
    timeout: 75_000,
  });
  await expect(world).toHaveAttribute(
    "data-world-release-id",
    "nha-trang-downtown-v3",
  );
  expect(
    requestedUrls.some((url) => url.startsWith("https://attacker.invalid")),
  ).toBe(false);
});
