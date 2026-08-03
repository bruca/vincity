const test = require("node:test");
const assert = require("node:assert/strict");

const {
  kartaViewApiItem,
  sha256,
  syntheticStreetJpeg,
} = require("./helpers/licensedStreetImageryFixtures");

const BOUNDS = [109.195, 12.239, 109.199, 12.2425];
const OBSERVED_AT = "2026-08-02T12:00:00Z";

function discoveryResponse(items) {
  return new Response(
    JSON.stringify({
      status: { apiCode: 600 },
      result: { data: items },
    }),
    {
      status: 200,
      headers: { "content-type": "application/json" },
    },
  );
}

async function assertAsyncContractError(action, code) {
  await assert.rejects(action, (error) => {
    assert.equal(error.name, "EngineContractError");
    assert.equal(error.code, code);
    return true;
  });
}

test("KartaView discovery builds a bounded request and admits only reviewed public imagery", async () => {
  const {
    KARTAVIEW_SOURCE_POLICY,
    createKartaViewDiscoveryUrl,
    discoverKartaViewImagery,
  } = await import("../src/world/acquisition/kartaViewImagery.mjs");

  const discoveryUrl = new URL(createKartaViewDiscoveryUrl(BOUNDS, 3));
  assert.equal(discoveryUrl.origin, KARTAVIEW_SOURCE_POLICY.apiOrigin);
  assert.equal(discoveryUrl.pathname, "/2.0/photo/");
  assert.equal(discoveryUrl.searchParams.get("itemsPerPage"), "3");
  assert.equal(discoveryUrl.searchParams.get("page"), "1");
  assert.equal(discoveryUrl.searchParams.get("join"), "sequence");
  assert.ok(Number(discoveryUrl.searchParams.get("radius")) >= 100);
  assert.ok(Number(discoveryUrl.searchParams.get("radius")) <= 2_000);

  const requests = [];
  const result = await discoverKartaViewImagery({
    bounds: BOUNDS,
    observedAt: OBSERVED_AT,
    maximumItems: 3,
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return discoveryResponse([
        kartaViewApiItem({ id: "42002", heading: 45 }),
        kartaViewApiItem({ id: "42001", heading: 90 }),
        kartaViewApiItem({ id: "42003", countryCode: "TH" }),
      ]);
    },
  });

  assert.equal(requests.length, 1);
  assert.equal(requests[0].init.method, "GET");
  assert.equal(requests[0].init.redirect, "error");
  assert.equal(requests[0].init.headers.accept, "application/json");
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.providerId, "kartaview");
  assert.equal(result.observedAt, OBSERVED_AT);
  assert.deepEqual(result.bounds, BOUNDS);
  assert.equal(result.queriedItems, 3);
  assert.equal(result.admittedItems, 2);
  assert.deepEqual(
    result.observations.map(({ itemId }) => itemId),
    ["42001", "42002"],
  );
  const observation = result.observations[0];
  assert.equal(observation.capturedAt, "2026-08-01T12:00:00Z");
  assert.equal(observation.observedAt, OBSERVED_AT);
  assert.deepEqual(observation.position, {
    crs: "EPSG:4326",
    longitude: 109.197,
    latitude: 12.24075,
  });
  assert.equal(observation.providerBlurred, true);
  assert.equal(observation.sourceRegistryId, "kartaview-street-imagery");
  assert.equal(observation.asset.mediaType, "image/jpeg");
  assert.equal(
    new URL(observation.asset.url).origin,
    KARTAVIEW_SOURCE_POLICY.imageOrigin,
  );
  assert.deepEqual(observation.license, {
    id: "CC-BY-SA-4.0",
    url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution: "© Grab and KartaView Contributors",
    termsUrl: "https://kartaview.org/terms",
  });
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(observation.position), true);

  assert.throws(() => createKartaViewDiscoveryUrl([0, 0, 1, 1]), {
    code: "invalid_street_imagery_bounds",
  });
  assert.throws(() => createKartaViewDiscoveryUrl(BOUNDS, 0), {
    code: "invalid_street_imagery_limit",
  });
});

test("KartaView download verifies origin, media type, bounds, and JPEG identity", async () => {
  const { discoverKartaViewImagery, downloadKartaViewJpeg } =
    await import("../src/world/acquisition/kartaViewImagery.mjs");
  const discovery = await discoverKartaViewImagery({
    bounds: BOUNDS,
    observedAt: OBSERVED_AT,
    maximumItems: 1,
    fetchImpl: async () => discoveryResponse([kartaViewApiItem()]),
  });
  const [observation] = discovery.observations;
  const jpeg = syntheticStreetJpeg();
  const requests = [];
  const image = await downloadKartaViewJpeg({
    observation,
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return new Response(jpeg, {
        status: 200,
        headers: {
          "content-type": "image/jpeg; charset=binary",
          "content-length": String(jpeg.length),
        },
      });
    },
  });

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, observation.asset.url);
  assert.equal(requests[0].init.redirect, "error");
  assert.equal(image.mediaType, "image/jpeg");
  assert.equal(image.sha256, sha256(jpeg));
  assert.deepEqual(image.bytes, jpeg);
  assert.deepEqual(Object.keys(image).sort(), ["bytes", "mediaType", "sha256"]);
  assert.equal("url" in image, false);

  await assertAsyncContractError(
    () =>
      downloadKartaViewJpeg({
        observation: {
          ...observation,
          asset: {
            mediaType: "image/jpeg",
            url: "https://example.invalid/foreign.jpg",
          },
        },
        fetchImpl: async () => {
          throw new Error("must not fetch");
        },
      }),
    "restricted_street_imagery_asset",
  );
  await assertAsyncContractError(
    () =>
      downloadKartaViewJpeg({
        observation,
        fetchImpl: async () =>
          new Response(jpeg, {
            status: 200,
            headers: { "content-type": "image/png" },
          }),
      }),
    "invalid_street_imagery_response",
  );
  await assertAsyncContractError(
    () =>
      downloadKartaViewJpeg({
        observation,
        fetchImpl: async () =>
          new Response(Buffer.from("not-a-jpeg"), {
            status: 200,
            headers: { "content-type": "image/jpeg" },
          }),
      }),
    "invalid_street_imagery_response",
  );
});

async function matchingScene() {
  const { localizeWgs84, projectBoundsCenter } =
    await import("../src/world/build/projection.mjs");
  const origin = projectBoundsCenter(BOUNDS);
  const cameraCoordinate = [109.197, 12.24075];
  const camera = localizeWgs84(cameraCoordinate, origin);
  const rectangle = (minX, minZ, maxX, maxZ) => [
    { x: minX, y: 0, z: minZ },
    { x: maxX, y: 0, z: minZ },
    { x: maxX, y: 0, z: maxZ },
    { x: minX, y: 0, z: maxZ },
    { x: minX, y: 0, z: minZ },
  ];
  return {
    cameraCoordinate,
    scene: {
      schemaVersion: 1,
      releaseId: "synthetic-street-imagery-release",
      packId: "synthetic-street-imagery-pack",
      coordinateSystem: {
        sourceCrs: "EPSG:4326",
        gameplayCrs: "EPSG:32649",
        origin,
      },
      features: [
        {
          id: "building-east",
          kind: "building",
          localGeometry: rectangle(
            camera.x + 15,
            camera.z - 5,
            camera.x + 25,
            camera.z + 5,
          ),
        },
        {
          id: "building-north",
          kind: "building",
          localGeometry: rectangle(
            camera.x - 5,
            camera.z - 25,
            camera.x + 5,
            camera.z - 15,
          ),
        },
        {
          id: "not-a-building",
          kind: "place",
          localGeometry: { x: camera.x, y: 0, z: camera.z },
        },
      ],
    },
  };
}

function matchObservation(cameraCoordinate, overrides = {}) {
  return {
    providerId: "kartaview",
    itemId: "42001",
    position: {
      crs: "EPSG:4326",
      longitude: cameraCoordinate[0],
      latitude: cameraCoordinate[1],
    },
    headingDeg: 0,
    fieldOfViewDeg: 90,
    ...overrides,
  };
}

test("street imagery matching respects view direction and keeps one deterministic proposal per building", async () => {
  const { matchStreetImageryToBuildings } =
    await import("../src/world/acquisition/streetImageryMatching.mjs");
  const { cameraCoordinate, scene } = await matchingScene();
  const result = matchStreetImageryToBuildings({
    semanticScene: scene,
    observations: [
      matchObservation(cameraCoordinate, { itemId: "42002", headingDeg: 0 }),
      matchObservation(cameraCoordinate, { itemId: "42001", headingDeg: 0 }),
      matchObservation(cameraCoordinate, { itemId: "42003", headingDeg: 90 }),
      matchObservation(cameraCoordinate, { itemId: "42004", headingDeg: 180 }),
    ],
  });

  assert.equal(result.status, "review-proposals");
  assert.equal(result.worldReleaseId, scene.releaseId);
  assert.equal(result.packId, scene.packId);
  assert.equal(result.assignments.length, 2);
  assert.deepEqual(
    result.assignments.map(({ featureId }) => featureId),
    ["building-east", "building-north"],
  );
  const north = result.assignments.find(
    ({ featureId }) => featureId === "building-north",
  );
  const east = result.assignments.find(
    ({ featureId }) => featureId === "building-east",
  );
  assert.equal(north.observation.itemId, "42001");
  assert.equal(east.observation.itemId, "42003");
  assert.ok(north.distanceM >= 14 && north.distanceM <= 16);
  assert.ok(east.distanceM >= 14 && east.distanceM <= 16);
  assert.ok(north.viewDeltaDeg < 0.01);
  assert.ok(east.viewDeltaDeg < 0.01);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.assignments[0].cameraLocal), true);
});

test("street imagery matching reports source gaps instead of inventing assignments", async () => {
  const { matchStreetImageryToBuildings } =
    await import("../src/world/acquisition/streetImageryMatching.mjs");
  const { cameraCoordinate, scene } = await matchingScene();
  const result = matchStreetImageryToBuildings({
    semanticScene: scene,
    observations: [
      matchObservation(cameraCoordinate, {
        itemId: "away-facing",
        headingDeg: 180,
      }),
    ],
  });

  assert.equal(result.status, "no-licensed-imagery-match");
  assert.deepEqual(result.assignments, []);
  assert.throws(
    () =>
      matchStreetImageryToBuildings({
        semanticScene: scene,
        observations: [{}],
      }),
    { code: "invalid_street_imagery_match" },
  );
  assert.throws(
    () =>
      matchStreetImageryToBuildings({
        semanticScene: scene,
        observations: [],
        maximumDistanceM: 101,
      }),
    { code: "invalid_street_imagery_match" },
  );
});
