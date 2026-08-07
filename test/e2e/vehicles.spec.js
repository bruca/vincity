const { test, expect } = require("@playwright/test");

test.use({ serviceWorkers: "block" });

const FLEET_TARGETS = [
  {
    kind: "car",
    label: "Compact car",
    vehicleId: "downtown-preview-car-v1",
    cameraEyeHeightM: "1.28",
    cameraForwardOffsetM: "2.00",
    checkpoint: {
      crs: "EPSG:32649",
      eastingM: 304_133.1049519198,
      northingM: 1_352_447.9116217778,
      elevationM: 0.12,
      headingRad: 2.6979179794311,
      spawnId: "downtown-walking-spawn-v1",
      spawnVersion: 1,
    },
  },
  {
    kind: "bus",
    label: "City bus",
    vehicleId: "downtown-preview-bus-v1",
    cameraEyeHeightM: "2.35",
    cameraForwardOffsetM: "4.55",
    checkpoint: {
      crs: "EPSG:32649",
      eastingM: 303_902.7799519198,
      northingM: 1_352_524.4116217778,
      elevationM: 0.12,
      headingRad: 0.45818433994617164,
      spawnId: "downtown-walking-spawn-v1",
      spawnVersion: 1,
    },
  },
];

function soloFleetStateAt(checkpoint) {
  return {
    schemaVersion: 4,
    realm: "solo",
    worldReleaseId: "nha-trang-downtown-v3",
    view: {
      mode: "street",
      center: {
        crs: "EPSG:4326",
        longitude: 109.19585,
        latitude: 12.24155,
      },
      zoom: 18,
      bearing: 0,
      pitch: 68,
    },
    player: {
      position: {
        crs: "EPSG:4326",
        longitude: 109.19585,
        latitude: 12.24155,
      },
      transport: "walking",
      checkpoint,
      vehicleFleetCheckpoint: null,
    },
    claimedParcelIds: [],
  };
}

async function playerPosition(canvas) {
  return canvas.evaluate((element) => ({
    eastingM: Number(element.dataset.playerEastingM),
    northingM: Number(element.dataset.playerNorthingM),
  }));
}

for (const target of FLEET_TARGETS) {
  test(`${target.kind} can be entered, driven, stopped, and exited`, async ({
    page,
  }, testInfo) => {
    const usesTouchControls = testInfo.project.name === "mobile-chromium";
    await page.route("**/api/v1/player-state", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body:
          route.request().method() === "GET"
            ? JSON.stringify({ state: soloFleetStateAt(target.checkpoint) })
            : "{}",
      }),
    );
    await page.goto("./?world=downtown");
    await expect(page.locator("#world")).toHaveAttribute(
      "data-world-state",
      "ready",
      { timeout: 15_000 },
    );
    const canvas = page.locator("#world-canvas");
    await expect(canvas).toHaveAttribute("data-camera-mode", "street");
    await expect(canvas).toHaveAttribute(
      "data-nearest-vehicle-id",
      target.vehicleId,
    );
    await expect(page.locator("#nearest-vehicle-hint")).toContainText(
      target.label,
    );

    const enterExitButton = page.locator("#vehicle-touch-enter-exit");
    const forwardButton = page.locator("#vehicle-touch-forward");
    const brakeButton = page.locator("#vehicle-touch-brake-reverse");
    if (usesTouchControls) {
      await expect(page.locator("#vehicle-touch-controls")).toBeVisible();
      await enterExitButton.click();
    } else {
      await canvas.focus();
      await page.keyboard.press("e");
    }
    await expect(canvas).toHaveAttribute("data-transport", target.kind);
    await expect(canvas).toHaveAttribute("data-transport-kind", target.kind);
    await expect(canvas).toHaveAttribute("data-vehicle-id", target.vehicleId);
    await expect(canvas).toHaveAttribute(
      "data-active-vehicle-id",
      target.vehicleId,
    );
    await expect(canvas).toHaveAttribute(
      "data-camera-eye-height-m",
      target.cameraEyeHeightM,
    );
    await expect(canvas).toHaveAttribute(
      "data-camera-forward-offset-m",
      target.cameraForwardOffsetM,
    );
    await expect(page.locator("#transport-state")).toContainText(target.label);

    const beforeDrive = await playerPosition(canvas);
    if (usesTouchControls) {
      await forwardButton.dispatchEvent("pointerdown", {
        pointerId: 71,
        pointerType: "touch",
        button: 0,
        buttons: 1,
        isPrimary: true,
      });
    } else {
      await page.keyboard.down("w");
    }
    try {
      await expect
        .poll(async () => {
          const afterDrive = await playerPosition(canvas);
          return Math.hypot(
            afterDrive.eastingM - beforeDrive.eastingM,
            afterDrive.northingM - beforeDrive.northingM,
          );
        })
        .toBeGreaterThan(0.15);
    } finally {
      if (usesTouchControls) {
        await forwardButton.dispatchEvent("pointerup", {
          pointerId: 71,
          pointerType: "touch",
          button: 0,
          buttons: 0,
          isPrimary: true,
        });
      } else {
        await page.keyboard.up("w");
      }
    }

    if (usesTouchControls) {
      await brakeButton.dispatchEvent("pointerdown", {
        pointerId: 72,
        pointerType: "touch",
        button: 0,
        buttons: 1,
        isPrimary: true,
      });
    } else {
      await page.keyboard.down("s");
    }
    try {
      await expect
        .poll(async () =>
          Math.abs(Number(await canvas.getAttribute("data-vehicle-speed-mps"))),
        )
        .toBeLessThan(0.05);
    } finally {
      if (usesTouchControls) {
        await brakeButton.dispatchEvent("pointerup", {
          pointerId: 72,
          pointerType: "touch",
          button: 0,
          buttons: 0,
          isPrimary: true,
        });
      } else {
        await page.keyboard.up("s");
      }
    }
    await expect(canvas).toHaveAttribute("data-vehicle-speed-mps", "0.00");

    const beforeExit = await playerPosition(canvas);
    if (usesTouchControls) await enterExitButton.click();
    else await page.keyboard.press("e");
    await expect(canvas).toHaveAttribute("data-transport", "walking");
    await expect(canvas).not.toHaveAttribute(
      "data-vehicle-id",
      target.vehicleId,
    );
    await expect(canvas).not.toHaveAttribute("data-active-vehicle-id");
    await expect
      .poll(async () => {
        const afterExit = await playerPosition(canvas);
        return Math.hypot(
          afterExit.eastingM - beforeExit.eastingM,
          afterExit.northingM - beforeExit.northingM,
        );
      })
      .toBeGreaterThan(0.2);
  });
}
