#!/usr/bin/env node
const { spawn, spawnSync } = require("node:child_process");
const path = require("node:path");
const {
  ensureLoopbackPortAvailable,
  resolveDevelopmentClientMode,
} = require("./development-client-mode.js");

const projectRoot = path.resolve(__dirname, "..");
const apiPort = process.env.VINCITY_API_PORT || "3001";
const webPort = process.env.VINCITY_WEB_PORT || "3000";
const useHotModuleServer = process.argv.includes("--hot");
const viteBin = path.join(
  projectRoot,
  "node_modules",
  "vite",
  "bin",
  "vite.js",
);
const clientMode = resolveDevelopmentClientMode({
  viteBin,
  webPort,
  hot: useHotModuleServer,
});
const children = [];
let stopping = false;

function start(command, args, env) {
  const child = spawn(command, args, {
    cwd: projectRoot,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  children.push(child);
  return child;
}

function stop(signal = "SIGTERM") {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (!child.killed) child.kill(signal);
}

async function main() {
  if (apiPort === webPort) {
    throw new Error("The Vincity API and browser ports must be different.");
  }
  await Promise.all([
    ensureLoopbackPortAvailable({ port: webPort, label: "Browser" }),
    ensureLoopbackPortAvailable({ port: apiPort, label: "API" }),
  ]);

  const worldBuild = spawnSync(
    process.execPath,
    [path.join(projectRoot, "scripts", "build-development-worlds.js")],
    { cwd: projectRoot, stdio: "inherit" },
  );
  if (worldBuild.status !== 0) {
    throw new Error(
      `The development world build exited with status ${worldBuild.status ?? 1}.`,
    );
  }

  // Babylon's renderer is intentionally split into renderer-independent
  // source modules. Serving those modules directly is useful while editing the
  // renderer, but a cold HTTP/1.1 browser has to traverse hundreds of
  // transformed Babylon chunks before it can draw the city. The normal play
  // command therefore uses the same optimized development build exercised by
  // Playwright. Keep the Vite module server as an explicit opt-in for renderer
  // work where HMR matters more than first-load latency.
  if (!useHotModuleServer) {
    const clientBuild = spawnSync(process.execPath, clientMode.buildArguments, {
      cwd: projectRoot,
      stdio: "inherit",
    });
    if (clientBuild.status !== 0) {
      throw new Error(
        `The development client build exited with status ${clientBuild.status ?? 1}.`,
      );
    }
  }

  const api = start(process.execPath, ["src/server/server.mjs"], {
    PORT: apiPort,
  });
  const client = start(process.execPath, clientMode.serveArguments, {
    VINCITY_API_PORT: apiPort,
    VINCITY_WEB_PORT: webPort,
  });

  for (const child of [api, client]) {
    child.on("exit", (code, signal) => {
      if (!stopping) {
        stop();
        process.exitCode = signal ? 1 : (code ?? 1);
      }
    });
  }
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

void main().catch((error) => {
  console.error(`Vincity development startup failed: ${error.message}`);
  process.exitCode = 1;
});
