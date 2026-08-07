#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const { validatePolicy } = require("./validate-software-licenses");

const workflowRoot = path.resolve(__dirname, "..", ".github", "workflows");
const REQUIRED_WORKFLOWS = Object.freeze([
  "ci.yml",
  "codeql.yml",
  "issue-to-pr.yml",
  "pages.yml",
  "release.yml",
]);
const FULL_SHA_ACTION =
  /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*@[0-9a-f]{40}$/;
const softwarePolicy = validatePolicy(
  JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, "..", "software-license-policy.json"),
      "utf8",
    ),
  ),
);
const packageScripts = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "..", "package.json"), "utf8"),
).scripts;
const REQUIRED_VERIFY_SCRIPT =
  "npm run format:check && npm run lint && npm run validate:licenses && npm run validate:data && npm run validate:skills && npm run validate:workflows && npm run test:coverage && npm run test:integration";
const REQUIRED_VERIFIED_CLIENT_SCRIPT =
  "npm run validate:licenses && node scripts/prepare-client-public.js && vite build";

function commaSeparatedValues(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right));
}

function parseWorkflow(file) {
  const absolutePath = path.join(workflowRoot, file);
  const source = fs.readFileSync(absolutePath, "utf8");
  let workflow;
  try {
    workflow = YAML.parse(source);
  } catch (error) {
    throw new Error(`${file} contains invalid YAML: ${error.message}`);
  }
  return { source, workflow };
}

function effectivePermissions(workflow, job) {
  return job.permissions ?? workflow.permissions;
}

function assertReadOnlyPermissions(permissions, label) {
  if (!permissions || permissions.contents !== "read") {
    throw new Error(`${label} must grant contents: read.`);
  }
  for (const [permission, access] of Object.entries(permissions)) {
    if (permission !== "contents" && access === "write") {
      throw new Error(`${label} unexpectedly grants ${permission}: write.`);
    }
  }
}

if (!fs.existsSync(workflowRoot)) {
  throw new Error("The .github/workflows directory is required.");
}

const workflowFiles = fs
  .readdirSync(workflowRoot)
  .filter((file) => /\.ya?ml$/.test(file))
  .sort();
for (const required of REQUIRED_WORKFLOWS) {
  if (!workflowFiles.includes(required)) {
    throw new Error(`Missing required workflow: ${required}`);
  }
}

for (const file of workflowFiles) {
  const { source, workflow } = parseWorkflow(file);
  if (!workflow?.name || !workflow?.on || !workflow?.jobs) {
    throw new Error(`${file} must define name, on, and jobs.`);
  }
  if (!workflow.permissions || workflow.permissions === "write-all") {
    throw new Error(`${file} must declare minimal top-level permissions.`);
  }
  if (!workflow.concurrency) {
    throw new Error(`${file} must declare concurrency behavior.`);
  }
  if (/\bpull_request_target\b/.test(source)) {
    throw new Error(`${file} may not use pull_request_target.`);
  }
  if (/\bnpm install\b/.test(source)) {
    throw new Error(`${file} must use npm ci.`);
  }
  if (/\|\|\s*true/.test(source)) {
    throw new Error(`${file} must not hide command failures.`);
  }
  for (const [jobName, job] of Object.entries(workflow.jobs)) {
    if (!job["timeout-minutes"]) {
      throw new Error(`${file}:${jobName} needs timeout-minutes.`);
    }
    const permissions = effectivePermissions(workflow, job);
    if (!permissions || permissions === "write-all") {
      throw new Error(`${file}:${jobName} needs explicit minimal permissions.`);
    }
    for (const step of job.steps || []) {
      if (step.uses && !FULL_SHA_ACTION.test(step.uses)) {
        throw new Error(
          `${file}:${jobName} must pin ${step.uses} to a full commit SHA.`,
        );
      }
      if (typeof step.run === "string" && /\$\{\{\s*secrets\./.test(step.run)) {
        throw new Error(
          `${file}:${jobName} interpolates a secret into shell source.`,
        );
      }
      if (
        typeof step.run === "string" &&
        /\$\{\{\s*github\.event\.(?:issue|pull_request)\.(?:title|body)/.test(
          step.run,
        )
      ) {
        throw new Error(
          `${file}:${jobName} interpolates untrusted event text into shell source.`,
        );
      }
    }

    const usesCodeql = job.steps?.some((step) =>
      step.uses?.startsWith("github/codeql-action/"),
    );
    if (usesCodeql) {
      if (job.if !== "vars.VINCITY_CODEQL_ENABLED == 'true'") {
        throw new Error(
          `${file}:${jobName} must require VINCITY_CODEQL_ENABLED.`,
        );
      }
      for (const [permission, access] of Object.entries({
        actions: "read",
        contents: "read",
        "security-events": "write",
      })) {
        if (permissions[permission] !== access) {
          throw new Error(
            `${file}:${jobName} must grant ${permission}: ${access}.`,
          );
        }
      }
    }

    const configuresPages = job.steps?.some((step) =>
      step.uses?.startsWith("actions/configure-pages@"),
    );
    if (
      configuresPages &&
      (permissions.contents !== "read" || permissions.pages !== "read")
    ) {
      throw new Error(
        `${file}:${jobName} needs contents/pages read permissions.`,
      );
    }
  }
}

const issueWorkflow = parseWorkflow("issue-to-pr.yml").workflow;
const { authorize, generate, validate, publish } = issueWorkflow.jobs;
if (!authorize || !generate || !validate || !publish) {
  throw new Error(
    "issue-to-pr.yml must separate authorize, generate, validate, and publish jobs.",
  );
}
if (
  generate.needs !== "authorize" ||
  validate.needs !== "generate" ||
  publish.needs !== "validate"
) {
  throw new Error(
    "issue-to-pr.yml jobs must form an authorize/generate/validate/publish chain.",
  );
}

if (generate.if !== "vars.VINCITY_METERED_AI_ENABLED == 'true'") {
  throw new Error(
    "issue-to-pr.yml:generate must require explicit VINCITY_METERED_AI_ENABLED opt-in.",
  );
}
assertReadOnlyPermissions(
  effectivePermissions(issueWorkflow, generate),
  "issue-to-pr.yml:generate",
);
assertReadOnlyPermissions(
  effectivePermissions(issueWorkflow, validate),
  "issue-to-pr.yml:validate",
);
if (
  publish.permissions?.contents !== "write" ||
  publish.permissions?.issues !== "write" ||
  publish.permissions?.["pull-requests"] !== "write"
) {
  throw new Error(
    "issue-to-pr.yml:publish needs only the permissions required to publish a PR.",
  );
}
if (
  validate.steps.some((step) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  )
) {
  throw new Error(
    "issue-to-pr.yml:validate must not re-upload artifacts after generated code runs.",
  );
}
const publishDownload = publish.steps.find((step) =>
  step.uses?.startsWith("actions/download-artifact@"),
);
if (publishDownload?.with?.name !== "generated-agent-change") {
  throw new Error(
    "issue-to-pr.yml:publish must re-download the immutable original generated artifact.",
  );
}
if (
  !JSON.stringify(generate.env || generate.steps).includes("OPENAI_API_KEY")
) {
  throw new Error("issue-to-pr.yml:generate must receive OPENAI_API_KEY.");
}
if (
  JSON.stringify(validate).includes("OPENAI_API_KEY") ||
  JSON.stringify(publish).includes("OPENAI_API_KEY")
) {
  throw new Error("The OpenAI secret may exist only in the generation job.");
}

const ciWorkflow = parseWorkflow("ci.yml").workflow;
const ciQuality = ciWorkflow.jobs?.quality;
const ciQualityCommands = (ciQuality?.steps || [])
  .map(({ run }) => (typeof run === "string" ? run.trim() : null))
  .filter(Boolean);
const requiredCiQualityCommands = [
  "npm ci",
  "npm run verify",
  "npm run build",
  "shellcheck scripts/*.sh",
  "bash scripts/run-actionlint.sh",
  "npm audit --omit=dev --audit-level=high",
];
if (
  !ciQuality ||
  ciQuality["timeout-minutes"] < 30 ||
  JSON.stringify(ciQualityCommands) !==
    JSON.stringify(requiredCiQualityCommands)
) {
  throw new Error(
    "ci.yml:quality must retain installation, verification, deployable packaging, shell, workflow, and production-audit gates in separate steps under a 30-minute city-scale timeout.",
  );
}

const ciBrowser = ciWorkflow.jobs?.browser;
const ciBrowserProjects = ciBrowser?.strategy?.matrix?.project;
const ciBrowserCommand = ciBrowser?.steps?.find(
  ({ run }) => run === "npm run test:e2e -- --project=${{ matrix.project }}",
);
if (
  !ciBrowser ||
  ciBrowser["timeout-minutes"] < 30 ||
  ciBrowser.strategy?.["fail-fast"] !== false ||
  JSON.stringify(ciBrowserProjects) !==
    JSON.stringify(["chromium", "mobile-chromium"]) ||
  !ciBrowserCommand
) {
  throw new Error(
    "ci.yml:browser must run the complete desktop/mobile project matrix on separate bounded runners.",
  );
}

const dependencyReview = ciWorkflow.jobs["dependency-review"];
const dependencyReviewStep = dependencyReview?.steps?.find((step) =>
  step.uses?.startsWith("actions/dependency-review-action@"),
);
const policyLicenses = [
  ...new Set(Object.values(softwarePolicy.allowedLicenseIds).flat()),
].sort((left, right) => left.localeCompare(right));
if (
  !dependencyReviewStep ||
  JSON.stringify(
    commaSeparatedValues(dependencyReviewStep.with?.["allow-licenses"]),
  ) !== JSON.stringify(policyLicenses) ||
  JSON.stringify(
    commaSeparatedValues(dependencyReviewStep.with?.["fail-on-scopes"]),
  ) !== JSON.stringify(["development", "runtime", "unknown"])
) {
  throw new Error(
    "ci.yml dependency review must enforce every software-policy license across all scopes.",
  );
}

const pagesWorkflow = parseWorkflow("pages.yml").workflow;
const pagesBuild = pagesWorkflow.jobs?.build;
const pagesBuildCommands = (pagesBuild?.steps || [])
  .map(({ run }) => (typeof run === "string" ? run.trim() : null))
  .filter(Boolean);
const requiredPagesBuildCommands = [
  "npm run verify",
  "npm run world:build",
  "npm run build:client:from-verified-world",
  "npm run validate:static-client",
];
const pagesDeploy = pagesWorkflow.jobs?.deploy;
const pagesSmoke = pagesWorkflow.jobs?.smoke;
const pagesPackageStep = pagesBuild?.steps?.find(
  ({ run }) => run === "npm run build:client:from-verified-world",
);
const pagesSmokeStep = pagesSmoke?.steps?.find(
  ({ run }) => run === "node scripts/verify-pages-deployment.mjs",
);
const pagesSmokeNode = pagesSmoke?.steps?.find((step) =>
  step.uses?.startsWith("actions/setup-node@"),
);
if (
  packageScripts?.verify !== REQUIRED_VERIFY_SCRIPT ||
  packageScripts?.test !== "npm run test:unit && npm run test:integration" ||
  packageScripts?.["test:unit"] !== "node --test test/*.test.js" ||
  packageScripts?.["test:integration"] !==
    "node --test test/integration/*.test.js" ||
  packageScripts?.check !== "npm run verify && npm run build" ||
  packageScripts?.["validate:static-client"] !==
    "node scripts/validate-static-client.mjs" ||
  packageScripts?.["build:client"] !==
    "npm run world:build && npm run build:client:from-verified-world" ||
  packageScripts?.["build:client:from-verified-world"] !==
    REQUIRED_VERIFIED_CLIENT_SCRIPT ||
  !pagesBuild ||
  pagesBuild["timeout-minutes"] < 30 ||
  requiredPagesBuildCommands.some(
    (command, index) => pagesBuildCommands[index + 1] !== command,
  ) ||
  pagesBuildCommands.length !== requiredPagesBuildCommands.length + 1 ||
  pagesBuildCommands[0] !== "npm ci" ||
  pagesPackageStep?.env?.VINCITY_DEPLOY_REVISION !== "${{ github.sha }}" ||
  pagesPackageStep?.env?.VITE_VINCITY_LOCAL_ONLY !== "true" ||
  pagesDeploy?.needs !== "build" ||
  pagesDeploy?.outputs?.page_url !==
    "${{ steps.deployment.outputs.page_url }}" ||
  pagesSmoke?.needs !== "deploy" ||
  pagesSmoke?.["timeout-minutes"] < 5 ||
  String(pagesSmokeNode?.with?.["node-version"]) !== "24" ||
  pagesSmokeStep?.env?.PAGES_URL !== "${{ needs.deploy.outputs.page_url }}" ||
  pagesSmokeStep?.env?.VINCITY_DEPLOY_REVISION !== "${{ github.sha }}" ||
  pagesWorkflow.concurrency?.group !== "pages" ||
  pagesWorkflow.concurrency?.["cancel-in-progress"] !== false
) {
  throw new Error(
    "The package scripts and pages.yml must retain the full verification gate, build v3 exactly once, validate the static artifact, deploy it, and smoke-test the reported Pages URL under the pinned Node major.",
  );
}

console.log(`Validated ${workflowFiles.length} GitHub Actions workflows.`);
