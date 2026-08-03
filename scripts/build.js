#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { validateFiles } = require("./validate-software-licenses");

const projectRoot = path.resolve(__dirname, "..");
const outputDirectory = path.join(projectRoot, "dist");
const intermediateDirectory = path.join(projectRoot, ".build");

function clean() {
  fs.rmSync(outputDirectory, { force: true, recursive: true });
  fs.rmSync(intermediateDirectory, { force: true, recursive: true });
}

function copy(relativePath, destination = relativePath) {
  fs.cpSync(
    path.join(projectRoot, relativePath),
    path.join(outputDirectory, destination),
    { recursive: true },
  );
}

function commitSha() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: projectRoot,
      encoding: "utf8",
    }).trim();
  } catch {
    return "unknown";
  }
}

clean();
if (process.argv.includes("--clean")) {
  console.log("Removed generated build directories.");
  process.exit(0);
}

validateFiles();

execFileSync(
  process.execPath,
  [path.join(projectRoot, "scripts", "build-world.js")],
  {
    cwd: projectRoot,
    stdio: "inherit",
  },
);
execFileSync(
  process.execPath,
  [path.join(projectRoot, "scripts", "prepare-client-public.js")],
  { cwd: projectRoot, stdio: "inherit" },
);
execFileSync(
  process.execPath,
  [path.join(projectRoot, "node_modules", "vite", "bin", "vite.js"), "build"],
  { cwd: projectRoot, stdio: "inherit" },
);

fs.mkdirSync(outputDirectory, { recursive: true });
copy(".build/client", "public");
for (const entry of [
  "src",
  "package.json",
  "package-lock.json",
  "README.md",
  "LICENSE",
  "THIRD_PARTY_DATA.md",
  "software-license-policy.json",
  "docs/software-policy.md",
]) {
  copy(entry);
}
copy(
  "src/client/public/THIRD_PARTY_SOFTWARE_NOTICES.md",
  "THIRD_PARTY_SOFTWARE_NOTICES.md",
);
copy(
  ".build/client/THIRD_PARTY_SOFTWARE_LICENSES.md",
  "THIRD_PARTY_SOFTWARE_LICENSES.md",
);
fs.writeFileSync(
  path.join(outputDirectory, "BUILD_INFO.json"),
  `${JSON.stringify({ commit: commitSha(), createdAt: new Date().toISOString() }, null, 2)}\n`,
);
console.log("Created deployable dist directory.");
