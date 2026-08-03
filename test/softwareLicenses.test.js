const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  validateFiles,
  validateInstalledPackages,
  validateLockfile,
  validatePolicy,
} = require("../scripts/validate-software-licenses");

const policy = JSON.parse(
  fs.readFileSync("software-license-policy.json", "utf8"),
);

function fixtureLock(license = "MIT") {
  return {
    lockfileVersion: 3,
    packages: {
      "": { license: "MIT" },
      "node_modules/example": { version: "1.2.3", license },
    },
  };
}

function withInstalledFixture(metadata, manifest, licenseText, action) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vincity-licenses-"));
  const packageRoot = path.join(root, "node_modules", "example");
  fs.mkdirSync(packageRoot, { recursive: true });
  fs.writeFileSync(
    path.join(packageRoot, "package.json"),
    JSON.stringify(manifest),
  );
  if (licenseText !== null) {
    fs.writeFileSync(path.join(packageRoot, "LICENSE"), licenseText);
  }
  try {
    action(root, {
      lockfileVersion: 3,
      packages: {
        "": { license: "MIT" },
        "node_modules/example": metadata,
      },
    });
  } finally {
    fs.rmSync(root, { force: true, recursive: true });
  }
}

function packageTotal(licenseCounts) {
  return Object.values(licenseCounts).reduce(
    (total, counts) =>
      total + Object.values(counts).reduce((sum, count) => sum + count, 0),
    0,
  );
}

test("the complete locked dependency tree uses reviewed free/open-source licenses", () => {
  const result = validateFiles();

  assert.ok(result.packageCount > 0);
  assert.equal(packageTotal(result.licenseCounts), result.packageCount);
  assert.ok(result.installedPackageCount > 0);
  assert.equal(
    result.installedPackageCount + result.skippedOptionalPackageCount,
    result.packageCount,
  );
  assert.equal(result.policyId, "foss-no-required-paid-service-v1");
  assert.equal(result.licenseCounts.runtime["MPL-2.0"], undefined);
  assert.ok(result.licenseCounts.development["MPL-2.0"] > 0);
});

test("license validation fails closed for missing and unapproved metadata", () => {
  assert.throws(() => validateLockfile(fixtureLock(null), policy), {
    message: /has no SPDX license/,
  });
  assert.throws(() => validateLockfile(fixtureLock("BUSL-1.1"), policy), {
    message: /uses unapproved runtime license BUSL-1\.1/,
  });
  assert.throws(
    () =>
      validateLockfile(
        { lockfileVersion: 2, packages: fixtureLock().packages },
        policy,
      ),
    { message: /lockfile version 3/ },
  );
});

test("the policy cannot require a hosted service or hide duplicate licenses", () => {
  assert.throws(
    () => validatePolicy({ ...policy, requiredHostedServices: ["paid-api"] }),
    { message: /permits a required hosted service/ },
  );
  assert.throws(
    () =>
      validatePolicy({
        ...policy,
        allowedLicenseIds: {
          ...policy.allowedLicenseIds,
          runtime: ["MIT", "MIT"],
        },
      }),
    { message: /unique, sorted SPDX identifiers/ },
  );
  assert.throws(
    () =>
      validatePolicy({
        ...policy,
        allowedLicenseIds: {
          runtime: ["MIT", "MPL-2.0"],
          development: ["MIT"],
        },
      }),
    { message: /runtime license must also be allowed/ },
  );
});

test("MPL remains development-only unless the reviewed runtime policy changes", () => {
  const developmentLock = fixtureLock("MPL-2.0");
  developmentLock.packages["node_modules/example"].dev = true;

  assert.doesNotThrow(() => validateLockfile(developmentLock, policy));
  assert.throws(() => validateLockfile(fixtureLock("MPL-2.0"), policy), {
    message: /unapproved runtime license MPL-2\.0/,
  });
});

test("installed runtime packages match the lock and retain license material", () => {
  const metadata = { version: "1.2.3", license: "MIT" };
  const manifest = { name: "example", version: "1.2.3", license: "MIT" };

  withInstalledFixture(metadata, manifest, "MIT text", (root, lockfile) => {
    assert.deepEqual(validateInstalledPackages(lockfile, root), {
      installedPackageCount: 1,
      skippedOptionalPackageCount: 0,
    });
  });
  withInstalledFixture(metadata, manifest, null, (root, lockfile) => {
    assert.throws(() => validateInstalledPackages(lockfile, root), {
      message: /ships no license file/,
    });
  });
  withInstalledFixture(
    metadata,
    { ...manifest, license: "BUSL-1.1" },
    "text",
    (root, lockfile) => {
      assert.throws(() => validateInstalledPackages(lockfile, root), {
        message: /differs from package-lock\.json/,
      });
    },
  );
});

test("only platform-optional packages may be absent from an installation", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vincity-licenses-"));
  const packageEntry = { version: "1.2.3", license: "MIT" };
  const lockfile = {
    lockfileVersion: 3,
    packages: {
      "": { license: "MIT" },
      "node_modules/example": packageEntry,
    },
  };
  try {
    assert.throws(() => validateInstalledPackages(lockfile, root), {
      message: /example is not installed/,
    });
    assert.deepEqual(
      validateInstalledPackages(
        {
          ...lockfile,
          packages: {
            ...lockfile.packages,
            "node_modules/example": { ...packageEntry, optional: true },
          },
        },
        root,
      ),
      { installedPackageCount: 0, skippedOptionalPackageCount: 1 },
    );
  } finally {
    fs.rmSync(root, { force: true, recursive: true });
  }
});
