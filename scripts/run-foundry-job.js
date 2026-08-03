#!/usr/bin/env node
"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const jobsRoot = path.join(projectRoot, "data", "foundry", "jobs");
const defaultJobPath = path.join(
  jobsRoot,
  "deterministic-generic-street-prop.json",
);
const quarantineRoot = path.join(
  projectRoot,
  "data",
  "generated",
  "private",
  "foundry-quarantine",
);
const MAX_JOB_BYTES = 256 * 1024;

class FoundryCliError extends Error {
  constructor(code, message, options = undefined) {
    super(message, options);
    this.name = "FoundryCliError";
    this.code = code;
  }
}

function isContained(root, candidate) {
  const relative = path.relative(root, candidate);
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

async function ensurePlainChild(parentRealPath, directory) {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const information = await fs.lstat(directory);
  if (!information.isDirectory() || information.isSymbolicLink()) {
    throw new FoundryCliError(
      "unsafe_quarantine_path",
      "Foundry quarantine directories must not be symbolic links.",
    );
  }
  const resolved = await fs.realpath(directory);
  if (!isContained(parentRealPath, resolved)) {
    throw new FoundryCliError(
      "unsafe_quarantine_path",
      "Foundry quarantine storage resolved outside its private root.",
    );
  }
  return resolved;
}

async function preparePrivateQuarantineRoot() {
  const rootRealPath = await fs.realpath(projectRoot);
  const dataRealPath = await ensurePlainChild(
    rootRealPath,
    path.join(projectRoot, "data"),
  );
  const generatedRealPath = await ensurePlainChild(
    dataRealPath,
    path.join(projectRoot, "data", "generated"),
  );
  const privateRealPath = await ensurePlainChild(
    generatedRealPath,
    path.join(projectRoot, "data", "generated", "private"),
  );
  const quarantineRealPath = await ensurePlainChild(
    privateRealPath,
    quarantineRoot,
  );
  if (quarantineRealPath !== (await fs.realpath(quarantineRoot))) {
    throw new FoundryCliError(
      "unsafe_quarantine_path",
      "Foundry quarantine path verification failed.",
    );
  }
  return quarantineRoot;
}

async function readJob(jobArgument) {
  const rootInformation = await fs.lstat(jobsRoot);
  if (!rootInformation.isDirectory() || rootInformation.isSymbolicLink()) {
    throw new FoundryCliError(
      "unsafe_foundry_job_path",
      "Foundry job root must be a plain repository directory.",
    );
  }
  const jobsRootRealPath = await fs.realpath(jobsRoot);
  const candidatePath = jobArgument
    ? path.resolve(projectRoot, jobArgument)
    : defaultJobPath;
  if (
    path.extname(candidatePath) !== ".json" ||
    !isContained(jobsRoot, candidatePath)
  ) {
    throw new FoundryCliError(
      "unsafe_foundry_job_path",
      "Foundry jobs must be JSON files below data/foundry/jobs.",
    );
  }
  const information = await fs.lstat(candidatePath);
  if (
    !information.isFile() ||
    information.isSymbolicLink() ||
    information.size <= 0 ||
    information.size > MAX_JOB_BYTES
  ) {
    throw new FoundryCliError(
      "invalid_foundry_job_file",
      "Foundry job files must be regular JSON files no larger than 256 KiB.",
    );
  }
  const resolved = await fs.realpath(candidatePath);
  if (!isContained(jobsRootRealPath, resolved)) {
    throw new FoundryCliError(
      "unsafe_foundry_job_path",
      "Foundry job path escaped data/foundry/jobs.",
    );
  }
  const serialized = await fs.readFile(resolved, "utf8");
  try {
    return JSON.parse(serialized);
  } catch (error) {
    throw new FoundryCliError(
      "invalid_foundry_job_json",
      "Foundry job file is not valid JSON.",
      { cause: error },
    );
  }
}

function publicFailure(error) {
  const safeCodes = new Set([
    "invalid_foundry_job_file",
    "invalid_foundry_job_json",
    "unsafe_foundry_job_path",
    "unsafe_quarantine_path",
  ]);
  const code =
    typeof error?.code === "string" &&
    (/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(error.code) ||
      safeCodes.has(error.code))
      ? error.code
      : "foundry_job_failed";
  return {
    service: "world-builder",
    event: "foundry_job_failed",
    outcome: "failure",
    code,
    message: safeCodes.has(code)
      ? error.message
      : "Foundry job failed closed; inspect private operator diagnostics.",
  };
}

function successOutput(result) {
  return {
    service: "world-builder",
    event: "foundry_candidate_quarantined",
    outcome: "success",
    jobId: result.jobId,
    candidateId: result.candidateId,
    requestId: result.requestId,
    providerId: result.provenance.generator.providerId,
    providerManifestSha256: result.provenance.providerManifestSha256,
    quarantineId: result.quarantine.quarantineId,
    artifactSha256: result.artifact.sha256,
    artifactBytes: result.artifact.bytes,
    approvalStatus: result.approval.status,
    publicationStatus: result.publication.status,
  };
}

async function executeJob(jobInput, rootDirectory) {
  const [worker, storage] = await Promise.all([
    import("../src/world/generation/foundryWorker.mjs"),
    import("../src/world/storage/filesystemFoundryQuarantine.mjs"),
  ]);
  const job = worker.defineFoundryJob(jobInput);
  const provider = worker.createDeterministicFoundryProvider();
  const quarantine = storage.createFilesystemFoundryQuarantine({
    rootDirectory,
  });
  return worker.runFoundryJob({
    job,
    providers: [provider],
    quarantine,
  });
}

async function run(jobArgument = undefined) {
  const jobInput = await readJob(jobArgument);
  const rootDirectory = await preparePrivateQuarantineRoot();
  const result = await executeJob(jobInput, rootDirectory);
  console.log(JSON.stringify(successOutput(result)));
  return result;
}

if (require.main === module) {
  const execution =
    process.argv.length > 3
      ? Promise.reject(
          new FoundryCliError(
            "invalid_foundry_arguments",
            "Provide at most one Foundry job JSON path.",
          ),
        )
      : run(process.argv[2]);
  execution.catch((error) => {
    console.error(JSON.stringify(publicFailure(error)));
    process.exitCode = 1;
  });
}

module.exports = {
  MAX_JOB_BYTES,
  defaultJobPath,
  executeJob,
  jobsRoot,
  preparePrivateQuarantineRoot,
  publicFailure,
  quarantineRoot,
  readJob,
  run,
  successOutput,
};
