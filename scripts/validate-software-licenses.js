#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const defaultPolicyPath = path.join(
  projectRoot,
  "software-license-policy.json",
);
const defaultLockfilePath = path.join(projectRoot, "package-lock.json");
const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9.+-]*$/;

function plainRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value, expected) {
  if (!plainRecord(value)) return false;
  const actual = Object.keys(value).sort();
  const sortedExpected = [...expected].sort();
  return (
    actual.length === sortedExpected.length &&
    actual.every((key, index) => key === sortedExpected[index])
  );
}

function parseJsonFile(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`);
  }
}

function validatePolicy(input) {
  if (
    !exactKeys(input, [
      "schemaVersion",
      "policyId",
      "requiredHostedServices",
      "allowedLicenseIds",
    ]) ||
    input.schemaVersion !== 1 ||
    input.policyId !== "foss-no-required-paid-service-v1" ||
    !Array.isArray(input.requiredHostedServices) ||
    input.requiredHostedServices.length !== 0 ||
    !exactKeys(input.allowedLicenseIds, ["runtime", "development"])
  ) {
    throw new Error(
      "Software license policy is malformed or permits a required hosted service.",
    );
  }
  const allowedLicenseIds = {};
  for (const scope of ["runtime", "development"]) {
    const allowed = input.allowedLicenseIds[scope];
    if (
      !Array.isArray(allowed) ||
      allowed.length === 0 ||
      allowed.some(
        (license, index) =>
          typeof license !== "string" ||
          !identifierPattern.test(license) ||
          (index > 0 && allowed[index - 1].localeCompare(license) >= 0),
      )
    ) {
      throw new Error(
        `Software license policy ${scope} IDs must be unique, sorted SPDX identifiers.`,
      );
    }
    allowedLicenseIds[scope] = Object.freeze([...allowed]);
  }
  const development = new Set(allowedLicenseIds.development);
  const missingInDevelopment = allowedLicenseIds.runtime.filter(
    (license) => !development.has(license),
  );
  if (missingInDevelopment.length > 0) {
    throw new Error(
      "Every allowed runtime license must also be allowed during development.",
    );
  }
  return Object.freeze({
    policyId: input.policyId,
    allowedLicenseIds: Object.freeze(allowedLicenseIds),
  });
}

function packageName(location) {
  const marker = "node_modules/";
  const index = location.lastIndexOf(marker);
  return index < 0 ? location : location.slice(index + marker.length);
}

function validateLockfile(input, policyInput) {
  const policy = validatePolicy(policyInput);
  if (
    !plainRecord(input) ||
    input.lockfileVersion !== 3 ||
    !plainRecord(input.packages) ||
    !plainRecord(input.packages[""])
  ) {
    throw new Error("package-lock.json must use npm lockfile version 3.");
  }
  const allowed = Object.freeze({
    runtime: new Set(policy.allowedLicenseIds.runtime),
    development: new Set(policy.allowedLicenseIds.development),
  });
  const counts = { runtime: new Map(), development: new Map() };
  const problems = [];
  let packageCount = 0;
  for (const [location, metadata] of Object.entries(input.packages)) {
    if (!location.startsWith("node_modules/")) continue;
    packageCount += 1;
    const name = packageName(location);
    const version = metadata?.version;
    const license = metadata?.license;
    const scope = metadata?.dev === true ? "development" : "runtime";
    if (typeof version !== "string" || version.length === 0) {
      problems.push(`${name} has no locked version`);
      continue;
    }
    if (typeof license !== "string" || license.length === 0) {
      problems.push(`${name}@${version} has no SPDX license`);
      continue;
    }
    if (!allowed[scope].has(license)) {
      problems.push(
        `${name}@${version} uses unapproved ${scope} license ${license}`,
      );
      continue;
    }
    counts[scope].set(license, (counts[scope].get(license) || 0) + 1);
  }
  if (packageCount === 0) {
    problems.push("package-lock.json contains no installed packages");
  }
  if (input.packages[""].license !== "MIT") {
    problems.push("the Vincity root package must remain MIT licensed");
  }
  if (problems.length > 0) {
    throw new Error(
      `Software license validation failed:\n- ${problems.join("\n- ")}`,
    );
  }
  return Object.freeze({
    packageCount,
    policyId: policy.policyId,
    licenseCounts: Object.freeze(
      Object.fromEntries(
        Object.entries(counts).map(([scope, scopeCounts]) => [
          scope,
          Object.freeze(
            Object.fromEntries(
              [...scopeCounts].sort(([left], [right]) =>
                left.localeCompare(right),
              ),
            ),
          ),
        ]),
      ),
    ),
  });
}

function validateInstalledPackages(input, installationRoot = projectRoot) {
  const packages = input?.packages;
  if (!plainRecord(packages)) {
    throw new Error("Cannot validate installed packages without a lockfile.");
  }
  const nodeModulesRoot = path.resolve(installationRoot, "node_modules");
  const problems = [];
  let installedPackageCount = 0;
  let skippedOptionalPackageCount = 0;
  for (const [location, metadata] of Object.entries(packages)) {
    if (!location.startsWith("node_modules/")) continue;
    const packageRoot = path.resolve(installationRoot, location);
    if (!packageRoot.startsWith(`${nodeModulesRoot}${path.sep}`)) {
      problems.push(`${location} resolves outside node_modules`);
      continue;
    }
    const manifestPath = path.join(packageRoot, "package.json");
    if (!fs.existsSync(manifestPath)) {
      if (metadata?.optional === true) {
        skippedOptionalPackageCount += 1;
      } else {
        problems.push(`${packageName(location)} is not installed`);
      }
      continue;
    }
    installedPackageCount += 1;
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    } catch {
      problems.push(`${packageName(location)} has an unreadable manifest`);
      continue;
    }
    const expectedName = packageName(location);
    if (
      manifest.name !== expectedName ||
      manifest.version !== metadata.version ||
      manifest.license !== metadata.license
    ) {
      problems.push(
        `${expectedName}@${metadata.version} installed identity or license differs from package-lock.json`,
      );
      continue;
    }
    if (metadata.dev !== true) {
      const noticeFiles = fs
        .readdirSync(packageRoot)
        .filter((entry) =>
          /^(?:licen[cs]e|copying|notice)(?:\.|$)/i.test(entry),
        );
      if (noticeFiles.length === 0) {
        problems.push(
          `${expectedName}@${metadata.version} ships no license file`,
        );
      }
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `Installed software validation failed:\n- ${problems.join("\n- ")}`,
    );
  }
  return Object.freeze({
    installedPackageCount,
    skippedOptionalPackageCount,
  });
}

function validateFiles(
  policyPath = defaultPolicyPath,
  lockfilePath = defaultLockfilePath,
) {
  const lockfile = parseJsonFile(lockfilePath, "package-lock.json");
  const lockResult = validateLockfile(
    lockfile,
    parseJsonFile(policyPath, "software-license-policy.json"),
  );
  return Object.freeze({
    ...lockResult,
    ...validateInstalledPackages(lockfile),
  });
}

if (require.main === module) {
  const result = validateFiles();
  const scopeSummaries = Object.entries(result.licenseCounts).map(
    ([scope, counts]) =>
      `${scope} ${Object.entries(counts)
        .map(([license, count]) => `${license}:${count}`)
        .join(", ")}`,
  );
  console.log(
    `Validated ${result.packageCount} locked free/open-source packages and ${result.installedPackageCount} installed manifests (${scopeSummaries.join("; ")}).`,
  );
}

module.exports = {
  validateFiles,
  validateInstalledPackages,
  validateLockfile,
  validatePolicy,
};
