const test = require("node:test");
const assert = require("node:assert/strict");

const {
  sha256,
  syntheticStreetJpeg,
} = require("./helpers/licensedStreetImageryFixtures");

async function analyzer() {
  return import("../src/world/generation/streetImageAnalysis.mjs");
}

function assertContractError(action, code) {
  assert.throws(action, (error) => {
    assert.equal(error.name, "EngineContractError");
    assert.equal(error.code, code);
    return true;
  });
}

test("licensed JPEG analysis is deterministic, bounded, and non-reconstructive", async () => {
  const { analyzeLicensedStreetImage, STREET_IMAGE_ANALYSIS_LIMITS } =
    await analyzer();
  const bytes = syntheticStreetJpeg();
  const digest = sha256(bytes);

  const first = analyzeLicensedStreetImage({ bytes, sha256: digest });
  const second = analyzeLicensedStreetImage({
    bytes: Uint8Array.from(bytes),
    sha256: digest,
  });

  assert.deepEqual(first, second);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(Object.isFrozen(first.palette), true);
  assert.equal(first.schemaVersion, 1);
  assert.equal(first.kind, "generic-facade-visual-cues");
  assert.equal(first.sourceImageSha256, digest);
  assert.equal(first.analysis.id, "vincity-muted-street-image-cues");
  assert.equal(first.analysis.version, "1.0.0");
  assert.equal(first.analysis.sourceWidth, 96);
  assert.equal(first.analysis.sourceHeight, 72);
  assert.ok(first.analysis.sampledPixels >= 64);
  assert.ok(
    first.analysis.sampledPixels <=
      STREET_IMAGE_ANALYSIS_LIMITS.maximumSampleCount,
  );
  assert.equal(first.analysis.reconstructsSourcePixels, false);
  assert.equal(first.analysis.detectsGeometry, false);
  assert.equal(first.analysis.detectsBusinesses, false);
  assert.match(first.descriptorSha256, /^[a-f0-9]{64}$/);
  for (const color of Object.values(first.palette)) {
    assert.equal(color.length, 3);
    assert.equal(
      color.every(
        (channel) =>
          Number.isSafeInteger(channel) && channel >= 0 && channel <= 255,
      ),
      true,
    );
  }
  for (const cue of Object.values(first.facade)) {
    assert.ok(cue >= 0 && cue <= 1);
  }
  assert.deepEqual(Object.keys(first).sort(), [
    "analysis",
    "descriptorSha256",
    "facade",
    "kind",
    "palette",
    "schemaVersion",
    "sourceImageSha256",
  ]);
  assert.equal("bytes" in first, false);
  assert.equal("pixels" in first, false);
  assert.equal(JSON.stringify(first).includes("https://"), false);
});

test("licensed JPEG cues respond to visual content without returning source pixels", async () => {
  const { analyzeLicensedStreetImage } = await analyzer();
  const warmBytes = syntheticStreetJpeg();
  const coolBytes = syntheticStreetJpeg({
    facade: [75, 125, 174],
    accent: [209, 191, 137],
    openings: [25, 38, 55],
  });
  const warm = analyzeLicensedStreetImage({
    bytes: warmBytes,
    sha256: sha256(warmBytes),
  });
  const cool = analyzeLicensedStreetImage({
    bytes: coolBytes,
    sha256: sha256(coolBytes),
  });

  assert.notEqual(warm.descriptorSha256, cool.descriptorSha256);
  assert.notDeepEqual(warm.palette, cool.palette);
  assert.equal(Buffer.from(JSON.stringify(warm)).includes(warmBytes), false);
  assert.equal(Buffer.from(JSON.stringify(cool)).includes(coolBytes), false);
});

test("licensed JPEG analysis fails closed on untrusted bytes and digest mismatches", async () => {
  const { analyzeLicensedStreetImage } = await analyzer();
  const valid = syntheticStreetJpeg();

  const cases = [
    [
      () =>
        analyzeLicensedStreetImage({
          bytes: "not bytes",
          sha256: sha256(valid),
        }),
      "invalid_street_image",
    ],
    [
      () =>
        analyzeLicensedStreetImage({
          bytes: valid,
          sha256: "not-a-digest",
        }),
      "invalid_street_image_digest",
    ],
    [
      () =>
        analyzeLicensedStreetImage({
          bytes: valid,
          sha256: "a".repeat(64),
        }),
      "street_image_digest_mismatch",
    ],
    [
      () => {
        const incomplete = Buffer.from(valid);
        incomplete[incomplete.length - 1] = 0;
        analyzeLicensedStreetImage({
          bytes: incomplete,
          sha256: sha256(incomplete),
        });
      },
      "invalid_street_image",
    ],
    [
      () => {
        const fake = Buffer.from([0xff, 0xd8, 0, 0, 0xff, 0xd9]);
        analyzeLicensedStreetImage({ bytes: fake, sha256: sha256(fake) });
      },
      "street_image_decode_failed",
    ],
    [
      () => {
        const tooSmall = syntheticStreetJpeg({ width: 24, height: 24 });
        analyzeLicensedStreetImage({
          bytes: tooSmall,
          sha256: sha256(tooSmall),
        });
      },
      "street_image_decode_failed",
    ],
  ];

  for (const [action, code] of cases) assertContractError(action, code);
});
