"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  syntheticStreetJpeg,
  sha256,
} = require("./helpers/licensedStreetImageryFixtures");

const projectRoot = path.resolve(__dirname, "..");
const generatedRoot = path.join(projectRoot, "data", "generated");
fs.mkdirSync(generatedRoot, { recursive: true });
const temporaryRoot = fs.mkdtempSync(
  path.join(generatedRoot, ".curator-preview-test-"),
);
fs.chmodSync(temporaryRoot, 0o700);
test.after(() => fs.rmSync(temporaryRoot, { recursive: true, force: true }));

const v2JobPath = path.join(
  projectRoot,
  "data/world/nha-trang-core-v2/jobs/downtown-northwest-preview.json",
);
const featureId = "overture-d1b159f3-65aa-4b15-8f4a-94338be7ffc6-building";
const sourceItemId = "2628689702";
const observedAt = "2026-08-03T01:43:58Z";
const capturedAt = "2025-07-29T03:39:19Z";
let fixturePromise;

async function fixture() {
  if (!fixturePromise) {
    fixturePromise = (async () => {
      const [
        { buildWorldPack, defineWorldBuildJob },
        analysis,
        worker,
        storage,
      ] = await Promise.all([
        import("../src/world/build/worldBuilder.mjs"),
        import("../src/world/generation/streetImageAnalysis.mjs"),
        import("../src/world/generation/licensedBuildingCandidateWorker.mjs"),
        import("../src/world/storage/filesystemFoundryQuarantine.mjs"),
      ]);
      const job = defineWorldBuildJob(
        JSON.parse(fs.readFileSync(v2JobPath, "utf8")),
      );
      const worldPack = buildWorldPack({
        job,
        sourceBytes: fs.readFileSync(path.join(projectRoot, job.source.path)),
        buildingSourceBytes: job.buildingSource
          ? fs.readFileSync(path.join(projectRoot, job.buildingSource.path))
          : null,
      });
      const imageBytes = syntheticStreetJpeg();
      const image = {
        bytes: imageBytes,
        mediaType: "image/jpeg",
        sha256: sha256(imageBytes),
      };
      const descriptor = analysis.analyzeLicensedStreetImage({
        bytes: image.bytes,
        sha256: image.sha256,
      });
      const observation = worker.createKartaViewBuildingObservation({
        worldPack,
        assignment: {
          featureId,
          observation: {
            providerId: "kartaview",
            sourceRegistryId: "kartaview-street-imagery",
            itemId: sourceItemId,
            capturedAt,
            observedAt,
            providerBlurred: true,
          },
        },
        image,
        descriptor,
        reviewedAt: observedAt,
      });
      const quarantineRoot = path.join(temporaryRoot, "quarantine");
      const quarantine = storage.createFilesystemFoundryQuarantine({
        rootDirectory: quarantineRoot,
      });
      const generated = await worker.runLicensedBuildingCandidate({
        worldPack,
        observation,
        seed: `nha-trang-kartaview-v1-${sourceItemId}`,
        quarantine,
      });
      const quarantineId = generated.candidate.quarantine.quarantineId;
      const quarantineCandidate = await storage.readFilesystemFoundryCandidate({
        rootDirectory: quarantineRoot,
        quarantineId,
      });
      return {
        descriptor,
        image,
        observation,
        quarantineCandidate,
        quarantineId,
        quarantineRoot,
        worldPack,
      };
    })();
  }
  return fixturePromise;
}

function assetBytes(worldPack, artifactId) {
  const descriptor = worldPack.manifest.artifacts.find(
    ({ id }) => id === artifactId,
  );
  assert.ok(descriptor, `missing ${artifactId}`);
  const asset = worldPack.assets.find(
    ({ path: value }) => value === descriptor.url,
  );
  assert.ok(asset, `missing bytes for ${artifactId}`);
  assert.equal(asset.bytes.length, descriptor.bytes);
  assert.equal(sha256(asset.bytes), descriptor.digest.slice("sha256:".length));
  return asset.bytes;
}

function glbJson(bytes) {
  assert.equal(bytes.readUInt32LE(0), 0x46546c67);
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString("utf8"));
}

function privateValues(value) {
  const influence = glbJson(value.quarantineCandidate.artifactBytes).extras
    .visualInfluence;
  return [
    value.quarantineId,
    value.quarantineCandidate.record.jobId,
    value.quarantineCandidate.record.candidateId,
    value.quarantineCandidate.record.requestId,
    value.quarantineCandidate.record.artifact.sha256,
    value.quarantineCandidate.record.provenance.seed,
    influence.observationId,
    influence.observationSha256,
    influence.sourceItemId,
    influence.capturedAt,
    influence.observedAt,
    influence.sourceImageSha256,
    influence.descriptorSha256,
  ];
}

test("digest-only quarantine reads recheck exact private record and object bytes", async () => {
  const value = await fixture();
  const { readFilesystemFoundryCandidate } =
    await import("../src/world/storage/filesystemFoundryQuarantine.mjs");
  const reread = await readFilesystemFoundryCandidate({
    rootDirectory: value.quarantineRoot,
    quarantineId: value.quarantineId,
  });
  assert.equal(reread.quarantineId, value.quarantineId);
  assert.equal(reread.record.artifact.sha256, sha256(reread.artifactBytes));
  assert.equal(reread.record.artifact.bytes, reread.artifactBytes.length);
  assert.deepEqual(Object.keys(reread).sort(), [
    "artifactBytes",
    "quarantineId",
    "record",
    "schemaVersion",
  ]);
  assert.equal(
    JSON.stringify(reread.record).includes(value.quarantineRoot),
    false,
  );

  await assert.rejects(
    readFilesystemFoundryCandidate({
      rootDirectory: value.quarantineRoot,
      quarantineId: `foundry-${"A".repeat(64)}`,
    }),
    { code: "invalid_quarantine_id" },
  );
  await assert.rejects(
    readFilesystemFoundryCandidate({
      rootDirectory: value.quarantineRoot,
      quarantineId: `foundry-${"f".repeat(64)}`,
    }),
    { code: "quarantine_candidate_not_found" },
  );
  fs.chmodSync(value.quarantineRoot, 0o755);
  await assert.rejects(
    readFilesystemFoundryCandidate({
      rootDirectory: value.quarantineRoot,
      quarantineId: value.quarantineId,
    }),
    { code: "insecure_quarantine_permissions" },
  );
  fs.chmodSync(value.quarantineRoot, 0o700);
});

test("licensed curator preview deterministically redacts and rebinds the v2 GLB", async () => {
  const value = await fixture();
  const { stageLicensedCuratorVisualPreview } =
    await import("../src/world/generation/licensedCuratorPreview.mjs");
  const first = await stageLicensedCuratorVisualPreview({
    worldPack: value.worldPack,
    quarantineCandidate: value.quarantineCandidate,
  });
  const second = await stageLicensedCuratorVisualPreview({
    worldPack: value.worldPack,
    quarantineCandidate: value.quarantineCandidate,
  });
  assert.deepEqual(first.summary, second.summary);
  assert.deepEqual(first.manifest.curatorVisualPreview, {
    schemaVersion: 1,
    developmentOnly: true,
    inspectionOnly: true,
    reviewStatus: "pending",
    publicationStatus: "not-published",
    catalogueArtifactId: "curator-visual-catalogue",
  });
  const catalogue = JSON.parse(
    assetBytes(first, "curator-visual-catalogue").toString("utf8"),
  );
  assert.equal(catalogue.worldReleaseId, "nha-trang-core-v2");
  assert.equal(catalogue.packId, "nha-trang-downtown-northwest-preview");
  assert.equal(catalogue.entries.length, 1);
  const entry = catalogue.entries[0];
  assert.equal(entry.featureId, featureId);
  assert.equal(entry.candidate.status, "inspection-only");
  assert.match(entry.candidate.candidateId, /^curator-preview-/);
  assert.deepEqual(entry.gates, {
    geometry: "pass",
    performance: "pass",
    fileSafety: "pass",
    privacy: "review",
    rights: "review",
    similarity: "review",
  });
  const normalizedBytes = assetBytes(first, entry.artifactId);
  assert.notEqual(
    sha256(normalizedBytes),
    value.quarantineCandidate.record.artifact.sha256,
  );
  assert.deepEqual(normalizedBytes, assetBytes(second, entry.artifactId));
  const normalizedJson = glbJson(normalizedBytes);
  assert.deepEqual(normalizedJson.extras.visualInfluence, {
    kind: "licensed-street-imagery-derived-generic-cues",
    sourceRegistryId: "kartaview-street-imagery",
    providerId: "kartaview",
    licenseId: "CC-BY-SA-4.0",
    attribution: "© Grab and KartaView Contributors",
    inputMode: "muted-palette-and-coarse-rhythm-only",
    sourcePixelsEmbedded: false,
    exactFacadeReconstruction: false,
    privateSourceMetadataEmbedded: false,
  });
  assert.deepEqual(normalizedJson.extras.curatorPreview, {
    developmentOnly: true,
    inspectionOnly: true,
    reviewStatus: "pending",
    publicationStatus: "not-published",
    normalization: {
      id: "licensed-curator-preview-redaction",
      version: "1.0.0",
    },
  });
  const inspection = JSON.parse(
    assetBytes(first, entry.inspectionArtifactId).toString("utf8"),
  );
  assert.equal(inspection.artifactSha256, entry.candidate.sha256);
  assert.deepEqual(inspection.gates, entry.gates);
  assert.equal(inspection.evidence.privateSourceMetadataEmbedded, false);
  assert.equal(inspection.evidence.sourcePixelsEmbedded, false);
  assert.equal(inspection.review.status, "pending");
  assert.equal(inspection.publication.status, "not-published");

  const publicBytes = Buffer.concat([
    normalizedBytes,
    assetBytes(first, entry.inspectionArtifactId),
    assetBytes(first, "curator-visual-catalogue"),
    Buffer.from(JSON.stringify(first.manifest), "utf8"),
  ]).toString("latin1");
  for (const privateValue of privateValues(value)) {
    assert.equal(publicBytes.includes(privateValue), false, privateValue);
  }
  assert.doesNotMatch(
    JSON.stringify(normalizedJson),
    /sourceItemId|sourceImageSha256|descriptorSha256|observationId|capturedAt|observedAt|quarantineId|foundry-/i,
  );
});

test("licensed curator preview fails closed on record, byte, target, and lifecycle drift", async () => {
  const value = await fixture();
  const { stageLicensedCuratorVisualPreview } =
    await import("../src/world/generation/licensedCuratorPreview.mjs");
  const changedRecord = JSON.parse(
    JSON.stringify(value.quarantineCandidate.record),
  );
  changedRecord.provenance.inputRights[0].sha256 = "a".repeat(64);
  await assert.rejects(
    stageLicensedCuratorVisualPreview({
      worldPack: value.worldPack,
      quarantineCandidate: {
        ...value.quarantineCandidate,
        record: changedRecord,
      },
    }),
    { code: "curator_preview_record_binding_failed" },
  );

  const changedBytes = Buffer.from(value.quarantineCandidate.artifactBytes);
  changedBytes[changedBytes.length - 1] ^= 0xff;
  await assert.rejects(
    stageLicensedCuratorVisualPreview({
      worldPack: value.worldPack,
      quarantineCandidate: {
        ...value.quarantineCandidate,
        artifactBytes: changedBytes,
      },
    }),
    { code: "curator_preview_record_binding_failed" },
  );

  const { baseWorldPack } = require("./helpers/licensedStreetImageryFixtures");
  await assert.rejects(
    stageLicensedCuratorVisualPreview({
      worldPack: await baseWorldPack(),
      quarantineCandidate: value.quarantineCandidate,
    }),
    { code: "invalid_curator_preview_stage" },
  );
  await assert.rejects(
    stageLicensedCuratorVisualPreview({
      worldPack: {
        ...value.worldPack,
        manifest: {
          ...value.worldPack.manifest,
          curatorVisualPreview: { developmentOnly: true },
        },
      },
      quarantineCandidate: value.quarantineCandidate,
    }),
    { code: "invalid_curator_preview_stage" },
  );
});

test("curator preview CLI has no defaults and stages an isolated content-addressed closure", async () => {
  const value = await fixture();
  const cli = require("../scripts/stage-curator-preview");
  const builder = await import("../src/world/build/worldBuilder.mjs");
  const { stageLicensedCuratorVisualPreview } =
    await import("../src/world/generation/licensedCuratorPreview.mjs");
  assert.throws(() => cli.parseArguments([]), {
    code: "invalid_curator_preview_arguments",
  });
  assert.throws(
    () => cli.parseArguments([path.relative(projectRoot, v2JobPath)]),
    { code: "invalid_curator_preview_arguments" },
  );
  assert.throws(
    () => cli.parseArguments([path.relative(projectRoot, v2JobPath), "bad"]),
    { code: "invalid_curator_preview_quarantine_id" },
  );
  assert.equal(
    cli.assertCheckedV2Job(path.relative(projectRoot, v2JobPath)),
    v2JobPath,
  );
  assert.throws(
    () =>
      cli.assertCheckedV2Job(
        "data/world/nha-trang-core-v1/jobs/downtown-preview.json",
      ),
    { code: "curator_preview_requires_v2_job" },
  );
  const safeFailure = cli.publicFailure(
    new Error(`private ${value.quarantineId} ${sourceItemId}`),
  );
  assert.equal(JSON.stringify(safeFailure).includes(value.quarantineId), false);
  assert.equal(JSON.stringify(safeFailure).includes(sourceItemId), false);

  const result = await stageLicensedCuratorVisualPreview({
    worldPack: value.worldPack,
    quarantineCandidate: value.quarantineCandidate,
  });
  const publicRoot = path.join(temporaryRoot, "public");
  fs.mkdirSync(path.join(publicRoot, "worlds", "stale-pack"), {
    recursive: true,
  });
  fs.writeFileSync(path.join(publicRoot, "stale.txt"), "must disappear\n");
  const staged = await cli.stageValidatedClosure(
    result,
    builder.serializeWorldManifest,
    builder.sha256,
    { publicRoot, copyPublicAssetsImpl() {} },
  );
  const packRoot = path.join(
    publicRoot,
    "worlds",
    "nha-trang-downtown-northwest-preview",
  );
  assert.equal(staged.packRoot, packRoot);
  const manifestBytes = fs.readFileSync(path.join(packRoot, "manifest.json"));
  assert.equal(builder.sha256(manifestBytes), staged.manifestSha256);
  assert.deepEqual(
    manifestBytes,
    fs.readFileSync(
      path.join(packRoot, "manifests", `${staged.manifestSha256}.json`),
    ),
  );
  const manifest = JSON.parse(manifestBytes);
  assert.deepEqual(
    manifest.curatorVisualPreview,
    result.manifest.curatorVisualPreview,
  );
  for (const descriptor of manifest.artifacts) {
    const destination = path.join(packRoot, descriptor.url);
    assert.equal(fs.lstatSync(destination).isFile(), true);
    assert.equal(fs.lstatSync(destination).isSymbolicLink(), false);
    const bytes = fs.readFileSync(destination);
    assert.equal(bytes.length, descriptor.bytes);
    assert.equal(sha256(bytes), descriptor.digest.slice("sha256:".length));
  }
  const allNames = fs.readdirSync(packRoot, { recursive: true }).join("\n");
  assert.doesNotMatch(allNames, /records|quarantine|foundry|private/);
  assert.equal(
    fs.existsSync(
      path.join(publicRoot, "worlds", "nha-trang-downtown-preview"),
    ),
    false,
  );
  assert.equal(
    fs.existsSync(path.join(publicRoot, "worlds", "stale-pack")),
    false,
  );
  assert.equal(fs.existsSync(path.join(publicRoot, "stale.txt")), false);
  fs.writeFileSync(path.join(publicRoot, "current-root.txt"), "preserve me\n");
  await assert.rejects(
    cli.stageValidatedClosure(
      result,
      builder.serializeWorldManifest,
      builder.sha256,
      {
        publicRoot,
        copyPublicAssetsImpl() {
          throw new Error("simulated static asset failure");
        },
      },
    ),
    /simulated static asset failure/,
  );
  assert.equal(
    fs.readFileSync(path.join(publicRoot, "current-root.txt"), "utf8"),
    "preserve me\n",
  );
  assert.equal(
    fs.existsSync(
      path.join(
        path.dirname(publicRoot),
        `.${path.basename(publicRoot)}.stage-${process.pid}`,
      ),
    ),
    false,
  );
  const packageJson = JSON.parse(
    fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"),
  );
  assert.match(
    packageJson.scripts["world:stage:curator-preview"],
    /stage-curator-preview\.js/,
  );
  assert.doesNotMatch(packageJson.scripts["build:client"], /curator/i);
});
